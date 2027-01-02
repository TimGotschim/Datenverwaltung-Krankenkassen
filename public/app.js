'use strict';
(() => {
let D = null; // alle Daten vom Server
let view = 'start', cur = null;
const IPAD = window.KundenakteIPad || null; // gesetzt in der eigenständigen iPad-Version (ipad/)
const $ = (s, r = document) => r.querySelector(s);
const M = $('#main'), OV = $('#ov'), DLG = $('#dlg');

// --- Hilfen --------------------------------------------------------------------
const de = (s) => (s ? s.split('-').reverse().join('.') : '');
const eur = (n) => (n || 0).toLocaleString('de-AT', { style: 'currency', currency: 'EUR' });
const n2 = (v) => v.toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const T = () => D.heute;
const K = (id) => D.kunden.find((k) => k.id === Number(id)) || {};
const P = (id) => D.prod.find((p) => p.id === Number(id)) || {};
const KV = (id) => D.kv.find((x) => x.id === Number(id));
const RE = (id) => D.re.find((x) => x.id === Number(id));
const name = (k) => `${k.vn || ''} ${k.nn || ''}`.trim();
const adr = (k) => `${k.str}, ${k.plz} ${k.ort}`;
const summe = (pos, pct = 0) => {
  let net = 0, ust = 0;
  for (const x of pos) { const z = Math.round(x.preis * 100) * x.m; net += z; ust += Math.round(z * x.ust / 100); }
  const br = net + ust, sb = Math.round(br * pct / 100);
  return { net: net / 100, ust: ust / 100, br: br / 100, sb: sb / 100, kasse: (br - sb) / 100 };
};

let toastT;
function toast(msg, bad) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.classList.toggle('bad', !!bad); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 2500);
}

async function api(method, url, body) {
  if (IPAD) {
    const r = await IPAD.anfrage(method, url, body);
    if (r.status === 401) { zeigeLogin(); throw new Error('Nicht angemeldet'); }
    if (r.status >= 400) { const e = new Error(r.body.fehler); e.data = r.body; throw e; }
    return r.body;
  }
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: { 'X-Kundenakte': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/login') { zeigeLogin(); throw new Error('Nicht angemeldet'); }
  if (!r.ok) { const e = new Error(data.fehler || 'Fehler ' + r.status); e.data = data; throw e; }
  return data;
}
const laden = async () => { D = await api('GET', '/api/daten'); };
async function tun(fn) {
  try { const r = await fn(); await laden(); render(); return r; } catch (e) { if (e.message !== 'Nicht angemeldet') toast(e.message, true); throw e; }
}

// --- Anmeldung -------------------------------------------------------------------
function zeigeLogin() {
  $('#app').hidden = true; $('#login').hidden = false; close();
  if (IPAD) { D = null; M.innerHTML = DLG.innerHTML = $('#druck').innerHTML = ''; IPAD.sperrbildschirm(); } else $('#l_user').focus();
}
if (!IPAD) $('#flogin').onsubmit = async (e) => {
  e.preventDefault(); $('#l_err').textContent = '';
  try {
    await api('POST', '/api/login', { login: $('#l_user').value, passwort: $('#l_pw').value });
    $('#l_pw').value = ''; await start();
  } catch (err) { $('#l_err').textContent = err.message; }
};
$('#logout').onclick = async () => { if (IPAD) return IPAD.sperren(); await api('POST', '/api/logout').catch(() => {}); D = null; zeigeLogin(); };

// --- Ansichten -------------------------------------------------------------------
const kvTag = (s) => `<span class="tag ${s === 'bewilligt' ? 't-ok' : s === 'abgelehnt' ? 't-bad' : s === 'eingereicht' ? 't-warn' : ''}">${esc(s)}</span>`;
const reTag = (r) => `<span class="tag ${r.bezahlt ? 't-ok' : r.mahn ? 't-bad' : 't-warn'}">${r.bezahlt ? 'bezahlt' : r.mahn ? r.mahn + '. Mahnung' : 'offen'}</span> ${r.dev ? '<span class="tag t-acc">in Develtop</span>' : ''}`;

function erinList(items) {
  if (!items.length) return '<p class="empty">Keine offenen Erinnerungen.</p>';
  return '<ul class="list">' + items.map((e) => `<li><span class="d">${de(e.d)}</span><span class="grow"><span class="tag ${e.typ === 'Mahnung' || e.typ === 'Zahlung' ? 't-warn' : e.typ === 'Rückruf' ? 't-acc' : ''}">${esc(e.typ)}</span> ${esc(e.t)}${view !== 'kunde' ? `<br><a href="#kunde-${e.k}" data-k="${e.k}">${esc(name(K(e.k)))}</a> · ${esc(K(e.k).tel)}` : ''} ${e.d < T() ? '<span class="tag t-bad">überfällig</span>' : e.d === T() ? '<span class="tag t-warn">heute</span>' : ''}</span><button class="b s" data-done="${e.id}">Erledigt</button></li>`).join('') + '</ul>';
}

function vStart() {
  const due = D.erin.filter((e) => e.d <= addDays(T(), 7));
  const kvOff = D.kv.filter((k) => k.status === 'eingereicht');
  const kvBew = D.kv.filter((k) => k.status === 'bewilligt' && !D.re.some((r) => r.kv === k.id));
  const unpaid = D.re.filter((r) => !r.bezahlt);
  const reDev = D.re.filter((r) => !r.dev && r.kasse !== 'privat');
  return `<div class="top"><div><h1>Guten Tag, ${esc(D.ich.name)}</h1><p class="sub">${new Date(T() + 'T12:00').toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
  <div class="row"><button class="b" data-new="kunde">Neuer Kunde</button><button class="b p" data-new="kv">Neuer KV</button></div></div>
  ${IPAD ? IPAD.hinweis(D) : !D.sicherung.passwortGesetzt ? '<p class="card" style="border-color:var(--bad);margin-top:0"><b>Die Daten werden noch nicht gesichert.</b> Bitte unter <a href="#firma" data-v="firma">Einstellungen</a> ein Sicherungspasswort festlegen.</p>' : !D.sicherung.letzteOk || Date.now() - Date.parse(D.sicherung.letzteOk) > 2 * 864e5 ? '<p class="card" style="border-color:var(--warn);margin-top:0"><b>Die letzte Sicherung ist älter als 2 Tage.</b> Siehe <a href="#firma" data-v="firma">Einstellungen</a>.</p>' : ''}
  ${D.firma.iban ? '' : '<p class="card" style="border-color:var(--warn);margin-top:0"><b>Die Bankverbindung fehlt noch.</b> Bitte unter <a href="#firma" data-v="firma">Einstellungen</a> eintragen, sonst steht sie nicht auf Rechnungen.</p>'}
  <div class="kpis">
  <div class="kpi"><b>${D.erin.filter((e) => e.d <= T()).length}</b><span>Erinnerungen fällig</span></div>
  <div class="kpi"><b>${eur(unpaid.reduce((a, r) => a + summe(r.pos, r.pct).sb, 0))}</b><span>offen bei Kunden (${unpaid.length} Rechnungen)</span></div>
  <div class="kpi"><b>${kvOff.length}</b><span>KV warten auf Bewilligung</span></div>
  <div class="kpi"><b>${reDev.length}</b><span>Rechnungen noch nicht in Develtop</span></div></div>
  <div class="grid">
  <div class="card"><h3>Erinnerungen, nächste 7 Tage</h3>${erinList(due)}</div>
  <div class="card"><h3>Bewilligt, Rechnung erstellen</h3>${kvBew.length ? '<ul class="list">' + kvBew.map((k) => `<li><span class="grow"><b>${esc(k.nr)}</b> · ${esc(name(K(k.kunde)))}<br><span class="sub">bewilligt am ${de(k.bew)} · ${eur(summe(k.pos).br)}</span></span><button class="b s p" data-tore="${k.id}">In Rechnung</button></li>`).join('') + '</ul>' : '<p class="empty">Nichts offen.</p>'}
  <h3 style="margin-top:16px">Offene Zahlungen</h3>${unpaid.length ? '<ul class="list">' + unpaid.map((r) => `<li><span class="grow"><a href="#" data-re="${r.id}"><b>${esc(r.nr)}</b></a> · ${esc(name(K(r.kunde)))}<br><span class="sub">vom ${de(r.datum)} · Kunde zahlt ${eur(summe(r.pos, r.pct).sb)}</span></span>${reTag(r)}</li>`).join('') + '</ul>' : '<p class="empty">Alles bezahlt.</p>'}
  <h3 style="margin-top:16px">Warten auf die Kasse</h3>${kvOff.length ? '<ul class="list">' + kvOff.map((k) => `<li><span class="grow"><b>${esc(k.nr)}</b> · ${esc(name(K(k.kunde)))} · ${esc(k.kasse)}<br><span class="sub">eingereicht am ${de(k.eing)}</span></span><button class="b s" data-kv="${k.id}">Öffnen</button></li>`).join('') + '</ul>' : '<p class="empty">Nichts offen.</p>'}</div>
  </div>`;
}

function vKunden() {
  return `<div class="top"><div><h1>Kunden</h1><p class="sub">${D.kunden.length} Kunden</p></div><div class="row"><input class="search" id="q" placeholder="Name, Kasse, Vers.-Nr. suchen" aria-label="Suchen">${IPAD ? '<button class="b" id="kimp">Liste einlesen</button>' : ''}<a class="b" href="/api/export/kunden.csv">CSV-Export</a><button class="b p" data-new="kunde">Neuer Kunde</button></div></div>
  ${D.kunden.length ? `<table class="stack" id="kt"><thead><tr><th>Nr.</th><th>Name</th><th>Vers.-Nr.</th><th>Kasse</th><th>Telefon</th><th>Offen</th></tr></thead><tbody>${D.kunden.map((k) => {
    const o = D.erin.filter((e) => e.k === k.id).length;
    return `<tr class="click" data-k="${k.id}" data-s="${esc((k.nr + ' ' + name(k) + ' ' + k.kasse + ' ' + k.sv + ' ' + k.sv.replace(/\D/g, '') + ' ' + k.hvsv + ' ' + k.hvsv.replace(/\D/g, '')).toLowerCase())}"><td>${esc(k.nr)}</td><td><b>${esc(name(k))}</b>${k.hvsv ? ' <span class="tag t-acc">mitversichert</span>' : ''}</td><td>${esc(k.sv)}</td><td>${esc(k.kasse)}</td><td>${esc(k.tel)}</td><td>${o ? `<span class="tag t-warn">${o} Erinnerung${o > 1 ? 'en' : ''}</span>` : ''}</td></tr>`;
  }).join('')}</tbody></table>` : '<p class="empty">Noch keine Kunden. Leg den ersten mit „Neuer Kunde“ an.</p>'}`;
}

function vKunde() {
  const k = K(cur); if (!k.id) return '<p>Kunde nicht gefunden.</p>';
  const res = D.re.filter((r) => r.kunde === k.id).sort((a, b) => (a.datum < b.datum ? 1 : -1));
  const kvs = D.kv.filter((x) => x.kunde === k.id).sort((a, b) => (a.datum < b.datum ? 1 : -1));
  const bought = res.flatMap((r) => r.pos.map((x) => ({ r, x, p: P(x.p) })));
  const notes = D.notiz.filter((n) => n.k === k.id).reverse();
  const er = D.erin.filter((e) => e.k === k.id);
  return `<div class="top"><div><p class="sub" style="margin:0 0 4px"><a href="#kunden" data-v="kunden">Kunden</a> / ${esc(k.nr)}</p><h1>${esc(name(k))}</h1><p class="sub">${esc(k.kasse)} · ${k.geb ? 'geb. ' + de(k.geb) + ' · ' : ''}${esc(k.diag)}</p></div>
  <div class="row"><button class="b" data-edit="${k.id}">Bearbeiten</button><button class="b" data-newre="${k.id}">Neue Rechnung</button><button class="b p" data-newkv="${k.id}">Neuer KV</button></div></div>
  <div class="grid">
  <div class="card"><h3>Stammdaten</h3><dl>
  <dt>Vers.-Nr.</dt><dd><b>${esc(k.sv) || '–'}</b></dd><dt>Adresse</dt><dd>${esc(adr(k))}</dd><dt>Telefon</dt><dd>${esc(k.tel)}</dd>${k.email ? `<dt>E-Mail</dt><dd>${esc(k.email)}</dd>` : ''}<dt>Versicherung</dt><dd>${esc(k.kasse)} ${esc(k.bl)}</dd>
  <dt>Kopfumfang</dt><dd>${esc(k.kopf)}</dd><dt>Haarfarbe</dt><dd>${esc(k.farbe)}</dd></dl>
  <h3 style="margin-top:16px">Versicherter</h3>${k.hvsv ? `<p style="margin:0 0 6px"><span class="tag t-acc">mitversichert</span></p><dl><dt>Name</dt><dd>${esc(k.hvvn)} ${esc(k.hvnn)}</dd><dt>Vers.-Nr.</dt><dd><b>${esc(k.hvsv)}</b></dd><dt>Kategorie</dt><dd>${esc(k.kat)}</dd></dl>` : `<dl><dt>Selbst versichert</dt><dd>${esc(k.kat)}</dd></dl>`}</div>
  <div class="card"><h3>Erinnerungen</h3>${erinList(er)}
  <form class="f" id="fer" style="margin:12px 0 0"><div><label for="ery">Art</label><select id="ery">${D.codes.ETYP.map((t) => `<option>${t}</option>`).join('')}</select></div><div><label for="erd">Fällig am</label><input type="date" id="erd" value="${addDays(T(), 7)}"></div><div style="grid-column:1/-1"><label for="ert">Text</label><div class="row"><input id="ert" placeholder="z. B. Rückruf wegen Termin" style="flex:1;width:auto" required><button class="b s">Hinzufügen</button></div></div></form></div>
  </div>
  <div class="card" style="margin-top:18px"><h3>Gekaufte Produkte</h3>${bought.length ? `<table class="stack"><thead><tr><th>Datum</th><th>Produkt</th><th>Menge</th><th>Rechnung</th><th>Folgeversorgung ab</th></tr></thead><tbody>${bought.map((b) => `<tr><td>${de(b.r.ldat || b.r.datum)}</td><td>${esc(b.x.name)} (${esc(b.x.nr)})</td><td>${b.x.m}</td><td><a href="#" data-re="${b.r.id}">${esc(b.r.nr)}</a></td><td>${b.p.monate ? (() => { const f = addDays(b.r.ldat || b.r.datum, Math.round(b.p.monate * 30.4)); return de(f) + (f <= T() ? ' <span class="tag t-ok">jetzt möglich</span>' : ''); })() : '–'}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Noch nichts gekauft.</p>'}</div>
  <div class="grid" style="margin-top:18px">
  <div class="card"><h3>Kostenvoranschläge</h3>${kvs.length ? '<ul class="list">' + kvs.map((x) => `<li><span class="grow"><a href="#" data-kv="${x.id}"><b>${esc(x.nr)}</b></a> · ${de(x.datum)}<br><span class="sub">${esc(x.pos.map((p) => p.name).join(', '))}</span></span>${kvTag(x.status)}</li>`).join('') + '</ul>' : '<p class="empty">Keine.</p>'}
  <h3 style="margin-top:16px">Rechnungen</h3>${res.length ? '<ul class="list">' + res.map((r) => `<li><span class="grow"><a href="#" data-re="${r.id}"><b>${esc(r.nr)}</b></a> · ${de(r.datum)} · ${eur(summe(r.pos).br)}</span>${reTag(r)}</li>`).join('') + '</ul>' : '<p class="empty">Keine.</p>'}</div>
  <div class="card"><h3>Notizen</h3><form id="fno"><textarea id="not" rows="2" placeholder="Notiz zu ${esc(k.vn)} …" aria-label="Notiz" required></textarea><div class="row" style="justify-content:flex-end;margin-top:8px"><button class="b s p">Notiz speichern</button></div></form>
  <ul class="list">${notes.map((n) => `<li><span class="d">${de(n.d)}</span><span class="grow">${esc(n.t)}${n.von ? `<br><span class="sub" style="font-size:13px">${esc(n.von)}</span>` : ''}</span></li>`).join('')}</ul></div>
  </div>`;
}

function vKV() {
  return `<div class="top"><div><h1>Kostenvoranschläge</h1><p class="sub">Eigener Nummernkreis, getrennt von den Rechnungen</p></div><button class="b p" data-new="kv">Neuer KV</button></div>
  ${D.kv.length ? `<table class="stack"><thead><tr><th>Nr.</th><th>Datum</th><th>Kunde</th><th>Kasse</th><th class="num">Brutto</th><th class="num">Kostenanteil</th><th>Status</th></tr></thead><tbody>${D.kv.slice().reverse().map((x) => { const s = summe(x.pos, x.pct); return `<tr class="click" data-kv="${x.id}"><td><b>${esc(x.nr)}</b></td><td>${de(x.datum)}</td><td>${esc(name(K(x.kunde)))}</td><td>${esc(x.kasse)}</td><td class="num">${eur(s.br)}</td><td class="num">${eur(s.sb)}</td><td>${kvTag(x.status)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="empty">Noch keine Kostenvoranschläge.</p>'}`;
}

function vRE() {
  const n = D.re.filter((r) => !r.dev && r.kasse !== 'privat').length;
  return `<div class="top"><div><h1>Rechnungen</h1><p class="sub">Eigener Nummernkreis, mit oder ohne KV</p></div><div class="row"><button class="b" data-hh="1">Develtop-Importdatei (${n})</button><button class="b p" data-new="re">Neue Rechnung</button></div></div>
  ${D.re.length ? `<table class="stack"><thead><tr><th>Nr.</th><th>Datum</th><th>Kunde</th><th>Kasse</th><th class="num">Brutto</th><th class="num">Kunde zahlt</th><th>Status</th></tr></thead><tbody>${D.re.slice().reverse().map((r) => { const s = summe(r.pos, r.pct); return `<tr class="click" data-re="${r.id}"><td><b>${esc(r.nr)}</b>${r.kv ? '<br><span class="sub">aus ' + esc(KV(r.kv)?.nr) + '</span>' : ''}</td><td>${de(r.datum)}</td><td>${esc(name(K(r.kunde)))}</td><td>${esc(r.kasse)}</td><td class="num">${eur(s.br)}</td><td class="num">${eur(s.sb)}</td><td>${reTag(r)}</td></tr>`; }).join('')}</tbody></table>` : '<p class="empty">Noch keine Rechnungen.</p>'}`;
}

function vProd() {
  return `<div class="top"><div><h1>Produkte</h1><p class="sub">Katalog, Preise netto</p></div><button class="b p" data-new="prod">Neues Produkt</button></div>
  ${D.prod.length ? `<table class="stack"><thead><tr><th>Art.-Nr.</th><th>Bezeichnung</th><th>Kategorie</th><th class="num">Preis netto</th><th class="num">MwSt</th><th class="num">Tragedauer</th><th>Verr.-Art</th></tr></thead><tbody>${D.prod.map((p) => `<tr class="click" data-prod="${p.id}" ${p.aktiv ? '' : 'style="opacity:.5"'}><td>${esc(p.nr)}</td><td><b>${esc(p.name)}</b>${p.aktiv ? '' : ' (inaktiv)'}</td><td>${esc(p.kat)}</td><td class="num">${eur(p.preis)}</td><td class="num">${p.ust} %</td><td class="num">${p.monate ? p.monate + ' Mon.' : '–'}</td><td>${esc(D.codes.VART[p.vart])}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Noch keine Produkte. Leg zuerst deine Artikel an, dann kannst du KVs und Rechnungen schreiben.</p>'}`;
}

function vFirma() {
  const f = D.firma;
  const F = [['name', 'Firmenname'], ['str', 'Straße'], ['ort', 'PLZ Ort'], ['stadt', 'Ort für Datumszeile'], ['tel', 'Telefon'], ['uid', 'UID-Zeile'], ['fn', 'Firmenbuch-Zeile'], ['bank', 'Bank'], ['iban', 'IBAN'], ['bic', 'BIC'], ['zahlungsziel', 'Zahlungsziel (Tage)', 'number']];
  return `<div class="top"><div><h1>Einstellungen</h1><p class="sub">Briefkopf für KV, Rechnung und Zahlungserinnerung</p></div></div>
  <form id="ffirma" class="card"><div class="f">${F.map(([n, l, t]) => `<div><label for="f_${n}">${l}</label><input id="f_${n}" type="${t || 'text'}" value="${esc(f[n])}"></div>`).join('')}</div>
  <div class="row" style="justify-content:flex-end"><button class="b p">Speichern</button></div></form>
  <h2 style="margin:28px 0 12px">Sicherung</h2><div id="sich" class="card"><p class="empty">Lade …</p></div>`;
}

const zeit = (iso) => (iso ? new Date(iso).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' }) : '–');
async function ladeSicherung() {
  const el = $('#sich'); if (!el) return;
  if (IPAD) return IPAD.sicherungAnsicht(el, D);
  let s;
  try { s = await api('GET', '/api/sicherung'); } catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const alt = (iso) => !iso || Date.now() - Date.parse(iso) > 2 * 864e5;
  el.innerHTML = `${s.passwortGesetzt ? '' : '<p class="err" style="margin-top:0"><b>Noch kein Sicherungspasswort festgelegt. Ohne Passwort wird nicht gesichert.</b></p>'}
  <p style="margin-top:0">Die App sichert automatisch einmal am Tag, verschlüsselt, in alle erreichbaren Ordner. Eine angesteckte USB-Festplatte wird spätestens nach einer Stunde mitgesichert. Pro Ordner bleiben die letzten 30 Sicherungen.</p>
  <table class="stack"><thead><tr><th>Ordner</th><th>Status</th><th>Letzte erfolgreiche Sicherung</th><th class="num">Anzahl</th></tr></thead><tbody>${s.ueberZiel.map((z) => `<tr><td style="word-break:break-all">${esc(z.ziel)}${z.ziel === s.standard ? '<br><span class="sub" style="font-size:13px">auf diesem PC</span>' : ''}</td><td>${z.erreichbar ? '<span class="tag t-ok">erreichbar</span>' : '<span class="tag">nicht angesteckt</span>'}</td><td>${zeit(z.letzteOk)} ${z.erreichbar && alt(z.letzteOk) ? '<span class="tag t-warn">älter als 2 Tage</span>' : ''}</td><td class="num">${z.anzahl}</td></tr>`).join('')}</tbody></table>
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="b" id="spr">Sicherungen prüfen</button><button class="b p" id="sjetzt">Jetzt sichern</button></div>
  <div id="sres"></div>
  <form id="fsich" style="margin-top:18px"><div class="f">
  <div style="grid-column:1/-1"><label for="s_ziele">Zusätzliche Ordner, z. B. auf USB-Festplatten (einer pro Zeile)</label><textarea id="s_ziele" rows="3" placeholder="E:\\Kundenakte-Sicherung&#10;/Volumes/SICHERUNG1/Kundenakte">${esc(s.ziele.join('\n'))}</textarea>
  <p class="sub" style="font-size:13px;margin:4px 0 0">Den Ordner auf jeder Festplatte einmal anlegen. Fehlt der Ordner, weil die Platte nicht angesteckt ist, wird er übersprungen.</p></div>
  <div><label for="s_pw">${s.passwortGesetzt ? 'Neues Sicherungspasswort (leer lassen = unverändert)' : 'Sicherungspasswort (mind. 12 Zeichen)'}</label><input id="s_pw" type="password" autocomplete="new-password"></div>
  <div><label for="s_pw2">Passwort wiederholen</label><input id="s_pw2" type="password" autocomplete="new-password"></div></div>
  <p class="sub" style="font-size:14px">Ohne dieses Passwort lässt sich keine Sicherung mehr öffnen. Schreib es auf und bewahre es getrennt vom PC auf.</p>
  <p class="err" id="s_err"></p>
  <div class="row" style="justify-content:flex-end"><button class="b p">Sicherung einstellen</button></div></form>`;
  $('#sjetzt').onclick = async (e) => {
    e.target.disabled = true;
    try { const r = await api('POST', '/api/sicherung/jetzt'); const ok = r.ergebnisse.filter((x) => x.ok).length; toast(ok ? `Gesichert in ${ok} Ordner${ok > 1 ? 'n' : ''}` : (r.ergebnisse[0]?.fehler || 'Nichts gesichert'), !ok); } catch (err) { toast(err.message, true); }
    ladeSicherung();
  };
  $('#spr').onclick = async (e) => {
    e.target.disabled = true; $('#sres').innerHTML = '<p class="empty">Prüfe …</p>';
    try {
      const r = await api('POST', '/api/sicherung/pruefen');
      $('#sres').innerHTML = '<ul class="list">' + r.ergebnisse.map((x) => `<li><span class="grow" style="word-break:break-all">${esc(x.ziel)}<br><span class="sub" style="font-size:13px">${esc(x.datei || '')}</span></span>${x.ok ? `<span class="tag t-ok">lesbar: ${x.kunden} Kunden, ${x.belege} Belege</span>` : `<span class="tag t-bad">${esc(x.fehler || 'beschädigt')}</span>`}</li>`).join('') + '</ul>';
    } catch (err) { $('#sres').innerHTML = `<p class="err">${esc(err.message)}</p>`; }
    e.target.disabled = false;
  };
  $('#fsich').onsubmit = async (e) => {
    e.preventDefault(); $('#s_err').textContent = '';
    const pw = $('#s_pw').value, body = { ziele: $('#s_ziele').value.split(/\r?\n/) };
    if (pw || $('#s_pw2').value) { if (pw !== $('#s_pw2').value) { $('#s_err').textContent = 'Die Passwörter stimmen nicht überein.'; return; } body.passwort = pw; }
    try { await api('PUT', '/api/sicherung', body); toast('Gespeichert'); ladeSicherung(); } catch (err) { $('#s_err').textContent = err.message; }
  };
}

function render() {
  if (!D) return;
  document.querySelectorAll('nav button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === view || (view === 'kunde' && b.dataset.v === 'kunden')));
  M.innerHTML = { start: vStart, kunden: vKunden, kunde: vKunde, kv: vKV, re: vRE, prod: vProd, firma: vFirma }[view]();
  if (view === 'firma') ladeSicherung();
}
const go = (v, id) => { view = v; cur = id || null; const h = v === 'kunde' ? 'kunde-' + id : v; if (location.hash.slice(1) !== h) history.pushState(null, '', '#' + h); render(); window.scrollTo(0, 0); };

// --- Dialoge -----------------------------------------------------------------------
const open = (h) => { DLG.innerHTML = h; OV.classList.add('on'); const f = DLG.querySelector('input,select,textarea,button'); f && f.focus(); };
const close = () => OV.classList.remove('on');
const dots = 'border-bottom:1px dotted #555';

function paper(doc, type) {
  const k = K(doc.kunde), s = summe(doc.pos, doc.pct), F = D.firma;
  const title = { kv: 'Kostenvoranschlag', re: 'Rechnung', mahn: (doc.mahn || 1) + '. Zahlungserinnerung' }[type];
  const rows = doc.pos.map((x, i) => `<tr><td style="padding:3px 0">Pos.${i + 1} <span style="${dots}">${x.m > 1 ? x.m + ' × ' : ''}${esc(x.name)} (${esc(x.nr)})</span></td><td class="num" style="padding:3px 0"><span style="${dots}">${n2(x.preis * x.m)}</span></td></tr>`).join('');
  const kurz = F.name.replace(/\s+GmbH$/, '');
  return `<div class="paper" style="font-family:'Times New Roman',Georgia,serif;font-size:15px;line-height:1.45">
  <div style="text-align:center"><div style="font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:24px">${esc(kurz)}${kurz !== F.name ? ' <span style="font-weight:400;font-size:18px">GmbH</span>' : ''}</div><b>${esc(F.str)}<br>${esc(F.ort)}<br>${esc(F.tel)}</b></div>
  <div style="text-align:right;font-size:12px;margin-top:14px">${esc(F.uid)}<br>${esc(F.fn)}</div>
  <div class="row" style="justify-content:space-between;align-items:flex-start;margin-top:8px"><div>Name <span style="${dots}">${esc(name(k))}</span><br>Straße <span style="${dots}">${esc(k.str)}</span><br>PLZ/Ort <span style="${dots}">${esc(k.plz)} ${esc(k.ort)}</span></div><div>${esc(F.stadt)} am <span style="${dots}">${de(type === 'mahn' ? T() : doc.datum)}</span></div></div>
  <h2 style="text-align:center;font-family:'Times New Roman',serif;color:#14110f;text-decoration:underline;margin:26px 0 4px">${title}</h2>
  <div style="text-align:center;font-size:13px;margin-bottom:14px">Nr. ${esc(doc.nr)}${type !== 'kv' && doc.kv ? ' · zu ' + esc(KV(doc.kv)?.nr) : ''}${type !== 'kv' ? ' · Lieferdatum ' + de(doc.ldat || doc.datum) : ''}</div>
  <table style="max-width:460px;margin:0 auto">${rows}
  <tr><td colspan="2" style="border-top:1px solid #333;padding-top:10px">&nbsp;</td></tr>
  <tr><td>Netto</td><td class="num">${n2(s.net)}</td></tr><tr><td>+ MwSt.</td><td class="num">${n2(s.ust)}</td></tr>
  <tr><td colspan="2" style="border-top:1px solid #333"></td></tr><tr><td><b>Gesamt brutto</b></td><td class="num" style="border-bottom:3px double #333"><b>${n2(s.br)}</b></td></tr>
  ${doc.pct && doc.pct < 100 ? `<tr><td style="padding-top:12px">davon Kassenleistung ${esc(doc.kasse)}</td><td class="num" style="padding-top:12px">${n2(s.kasse)}</td></tr><tr><td>Kostenanteil ${doc.pct} %</td><td class="num">${n2(s.sb)}</td></tr>` : ''}</table>
  ${type === 'mahn' ? `<p style="margin-top:22px">Wir dürfen Sie freundlich daran erinnern, dass der Betrag von <b>€ ${n2(s.sb)}</b> aus unserer Rechnung ${esc(doc.nr)} vom ${de(doc.datum)} noch offen ist. Bitte überweisen Sie ihn innerhalb von ${Number(F.zahlungsziel) || 14} Tagen.</p>` : ''}
  ${type === 're' && doc.pct > 0 ? `<p style="margin-top:22px">Bitte überweisen Sie € ${n2(s.sb)} innerhalb von ${Number(F.zahlungsziel) || 14} Tagen.</p>` : ''}
  <p style="text-align:center;margin-top:36px">Hochachtungsvoll</p>
  <div style="text-align:center;font-family:Arial,sans-serif;font-size:12px;margin-top:18px">${F.iban ? `Bankverbindung: ${esc(F.bank)} · BIC: ${esc(F.bic)} · IBAN: ${esc(F.iban)}` : ''}</div>
  ${type !== 'mahn' && doc.kasse !== 'privat' ? '<p style="font-family:Arial,sans-serif;font-size:11px;color:#777;text-align:center;margin:10px 0 0">Beilage: Kopie des Verordnungsscheins</p>' : ''}</div>`;
}
const drucken = (html) => { $('#druck').innerHTML = html; window.print(); };

function verordBox(x) {
  return `<dl style="margin:14px 0"><dt>Kasse</dt><dd>${esc(x.kasse)}${x.pct ? ` · Kostenanteil ${x.pct} %` : ''}</dd><dt>Verordnung</dt><dd>${esc(x.verord || '–')} · ${de(x.vdat) || '–'}</dd><dt>Arzt</dt><dd>${esc(x.arzt || '–')} · VP-Nr. ${esc(x.vpnr || '–')}</dd><dt>Bewilligungs-Nr.</dt><dd>${esc(x.bwnr || '–')}</dd></dl>`;
}

function showKV(id) {
  const x = KV(id); if (!x) return;
  const re = D.re.find((r) => r.kv === x.id);
  open(`<div class="row" style="justify-content:space-between;margin-bottom:14px"><h2>${esc(x.nr)}</h2>${kvTag(x.status)}</div>${paper(x, 'kv')}${verordBox(x)}
  <div class="f"><div><label for="kst">Status</label><select id="kst">${D.codes.KV_STATUS.map((s) => `<option ${s === x.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div><div><label for="kbw">Bewilligungs-Nr.</label><input id="kbw" maxlength="8" value="${esc(x.bwnr)}"></div></div>
  <p class="sub" style="font-size:14px">Bei „eingereicht“ legt die App eine Erinnerung in 14 Tagen an.</p>
  <div class="row" style="justify-content:flex-end">${x.status === 'Entwurf' ? '<button class="b" id="kdel">Entwurf löschen</button>' : ''}<button class="b" data-close>Schließen</button><button class="b" id="kpr">Drucken</button>${x.status === 'bewilligt' && !re ? `<button class="b p" data-tore="${x.id}">In Rechnung übernehmen</button>` : ''}${re ? `<button class="b" data-re="${re.id}">Rechnung ${esc(re.nr)}</button>` : ''}</div>`);
  $('#kpr', DLG).onclick = () => drucken(paper(x, 'kv'));
  $('#kbw', DLG).onchange = (e) => tun(() => api('PATCH', '/api/belege/' + x.id, { bwnr: e.target.value })).then(() => toast('Gespeichert'));
  $('#kst', DLG).onchange = (e) => tun(() => api('PATCH', '/api/belege/' + x.id, { status: e.target.value })).then(() => showKV(id));
  const del = $('#kdel', DLG);
  if (del) del.onclick = () => { del.outerHTML = '<button class="b" id="kdel2" style="border-color:var(--bad);color:var(--bad)">Wirklich löschen</button>'; $('#kdel2', DLG).onclick = () => tun(() => api('DELETE', '/api/belege/' + x.id)).then(close); };
}

function showRE(id, mahn) {
  const r = RE(id); if (!r) return;
  open(`<div class="row" style="justify-content:space-between;margin-bottom:14px"><h2>${esc(r.nr)}</h2><span>${reTag(r)}</span></div>${D.firma.iban ? '' : '<p class="err" style="margin-top:0">Die Bankverbindung fehlt noch. Bitte zuerst unter Einstellungen eintragen, sonst steht sie nicht auf dem Ausdruck.</p>'}${paper(r, mahn ? 'mahn' : 're')}
  <div class="row" style="margin-top:16px;gap:20px"><label style="display:flex;gap:8px;align-items:center;margin:0;color:var(--ink);font-size:15px"><input type="checkbox" id="rb" style="width:20px;height:20px" ${r.bezahlt ? 'checked' : ''}> bezahlt${r.bezahlt_am ? ' am ' + de(r.bezahlt_am) : ''}</label>
  ${r.kasse !== 'privat' ? `<label style="display:flex;gap:8px;align-items:center;margin:0;color:var(--ink);font-size:15px"><input type="checkbox" id="rd" style="width:20px;height:20px" ${r.dev ? 'checked' : ''}> in Develtop übertragen</label>` : ''}</div>
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="b" data-close>Schließen</button><button class="b" id="rpr">Drucken</button>${!r.bezahlt && !mahn ? `<button class="b p" data-mahn="${r.id}">Zahlungserinnerung erstellen</button>` : ''}${mahn ? `<button class="b" data-re="${r.id}">Zur Rechnung</button>` : ''}</div>`);
  $('#rpr', DLG).onclick = () => drucken(paper(r, mahn ? 'mahn' : 're'));
  $('#rb', DLG).onchange = (e) => tun(() => api('PATCH', '/api/belege/' + r.id, { bezahlt: e.target.checked })).then(() => showRE(id, mahn));
  const rd = $('#rd', DLG); if (rd) rd.onchange = (e) => tun(() => api('PATCH', '/api/belege/' + r.id, { dev: e.target.checked })).then(() => showRE(id, mahn));
}

function docForm(type, kid) {
  const isKV = type === 'kv';
  const aktiv = D.prod.filter((p) => p.aktiv);
  if (!D.kunden.length) return toast('Bitte zuerst einen Kunden anlegen.', true);
  if (!aktiv.length) return toast('Bitte zuerst unter „Produkte“ einen Artikel anlegen.', true);
  const pos = [{ p: aktiv[0].id, m: 1 }];
  const k0 = K(kid) .id ? K(kid) : D.kunden[0];
  const posFull = () => pos.map((x) => { const p = P(x.p); return { ...x, preis: p.preis, ust: p.ust }; });
  const tot = () => { const s = summe(posFull(), +$('#dp', DLG).value || 0); $('#tot', DLG).innerHTML = `Netto ${eur(s.net)} · MwSt ${eur(s.ust)} · <b>Brutto ${eur(s.br)}</b> · Kunde zahlt ${eur(s.sb)}`; };
  const draw = () => { $('#pos', DLG).innerHTML = pos.map((x, i) => `<div class="row" style="margin-bottom:8px"><select data-i="${i}" class="pp" style="flex:1;width:auto" aria-label="Produkt">${aktiv.map((p) => `<option value="${p.id}" ${p.id === x.p ? 'selected' : ''}>${esc(p.name)} (${esc(p.nr)}) · ${eur(p.preis)} netto</option>`).join('')}</select><input type="number" min="1" value="${x.m}" data-i="${i}" class="pm" style="width:80px" aria-label="Menge"><button type="button" class="b s" data-rm="${i}" aria-label="Position entfernen">✕</button></div>`).join(''); tot(); };
  open(`<h2 style="margin-bottom:16px">${isKV ? 'Neuer Kostenvoranschlag' : 'Neue Rechnung'}</h2><form id="fd">
  <div class="f"><div><label for="dk">Kunde</label><select id="dk">${D.kunden.map((k) => `<option value="${k.id}" ${k.id === k0.id ? 'selected' : ''}>${esc(name(k))} (${esc(k.kasse)})</option>`).join('')}</select></div>
  <div><label for="dd">Datum</label><input type="date" id="dd" value="${T()}" required></div>
  <div><label for="dka">Abrechnen mit</label><select id="dka">${D.codes.KASSEN.map((c) => `<option ${c === k0.kasse ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
  <div><label for="dp">Kostenanteil Kunde (%)</label><input type="number" id="dp" min="0" max="100" value="${D.codes.ANTEIL[k0.kasse] ?? 10}"></div></div>
  <div class="f"><div><label for="dvd">Datum der Verordnung</label><input type="date" id="dvd"></div><div><label for="dvo">Verordnet</label><input id="dvo" placeholder="z. B. Echthaarperücke"></div><div><label for="dar">Arzt</label><input id="dar"></div><div><label for="dvp">VP-Nr. des Arztes</label><input id="dvp" maxlength="6"></div>
  ${isKV ? '' : '<div><label for="dbw">Bewilligungs-Nr.</label><input id="dbw" maxlength="8"></div><div><label for="dld">Lieferdatum</label><input type="date" id="dld"></div>'}</div>
  <label>Positionen</label><div id="pos"></div><button type="button" class="b s" id="addp">+ Position</button>
  <p id="tot" style="margin:14px 0"></p>
  <div class="row" style="justify-content:flex-end"><button type="button" class="b" data-close>Abbrechen</button><button class="b p">${isKV ? 'KV anlegen' : 'Rechnung anlegen'}</button></div></form>`);
  draw();
  $('#dk', DLG).onchange = (e) => { const c = K(e.target.value).kasse; $('#dka', DLG).value = c; $('#dp', DLG).value = D.codes.ANTEIL[c] ?? 10; tot(); };
  $('#dka', DLG).onchange = (e) => { $('#dp', DLG).value = D.codes.ANTEIL[e.target.value] ?? 10; tot(); };
  $('#dp', DLG).oninput = tot;
  $('#pos', DLG).oninput = (e) => { const i = +e.target.dataset.i; if (e.target.classList.contains('pp')) pos[i].p = +e.target.value; if (e.target.classList.contains('pm')) pos[i].m = Math.max(1, +e.target.value || 1); tot(); };
  $('#pos', DLG).onclick = (e) => { const i = e.target.dataset.rm; if (i !== undefined && pos.length > 1) { pos.splice(+i, 1); draw(); } };
  $('#addp', DLG).onclick = () => { pos.push({ p: aktiv[0].id, m: 1 }); draw(); };
  $('#fd', DLG).onsubmit = async (e) => {
    e.preventDefault();
    const v = (s) => ($(s, DLG) || {}).value || '';
    const body = { typ: isKV ? 'KV' : 'RE', kunde_id: +v('#dk'), datum: v('#dd'), kasse: v('#dka'), pct: +v('#dp') || 0, vdat: v('#dvd'), verord: v('#dvo'), arzt: v('#dar'), vpnr: v('#dvp'), bwnr: v('#dbw'), ldat: v('#dld'), positionen: pos.map((x) => ({ produkt_id: x.p, menge: x.m })) };
    const r = await tun(() => api('POST', '/api/belege', body));
    close(); go('kunde', body.kunde_id); isKV ? showKV(r.id) : showRE(r.id);
  };
}

function kundeForm(id) {
  const k = id ? K(id) : { kasse: 'ÖGK', bl: 'Niederösterreich' };
  const F = [['vn', 'Vorname', 'text', 1], ['nn', 'Nachname', 'text', 1], ['sv', 'Versicherungsnummer (Patient)'], ['geb', 'Geburtsdatum', 'date'], ['tel', 'Telefon', 'tel'], ['email', 'E-Mail', 'email'], ['str', 'Straße'], ['plz', 'PLZ'], ['ort', 'Ort'], ['diag', 'Diagnose'], ['kopf', 'Kopfumfang'], ['farbe', 'Haarfarbe / Wunsch']];
  const G = [['hvvn', 'Vorname'], ['hvnn', 'Zuname'], ['hvsv', 'Vers.-Nr. des Versicherten']];
  const inp = ([n, l, t, req]) => `<div><label for="k_${n}">${l}</label><input id="k_${n}" type="${t || 'text'}" value="${esc(k[n] || '')}" ${req ? 'required' : ''}></div>`;
  open(`<h2 style="margin-bottom:16px">${id ? 'Kunde bearbeiten' : 'Neuer Kunde'}</h2><form id="fk"><div class="f">${F.map(inp).join('')}
  <div><label for="k_kasse">Krankenkasse</label><select id="k_kasse">${D.codes.KASSEN.map((c) => `<option ${c === k.kasse ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
  <div><label for="k_bl">Landesstelle</label><select id="k_bl">${D.codes.BL.map((c) => `<option ${c === k.bl ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
  <h3 style="margin:8px 0 4px">Mitversichert?</h3><p class="sub" style="margin:0 0 10px;font-size:14px">Nur ausfüllen, wenn der Patient z. B. beim Ehepartner mitversichert ist. Dann steht hier der Versicherte, wie im Verordnungsschein und in Develtop.</p>
  <div class="f">${G.map(inp).join('')}
  <div><label for="k_kat">Kategorie des Versicherten</label><select id="k_kat">${D.codes.KAT.map((c) => `<option ${c === k.kat ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
  <p class="err" id="k_err"></p>
  <div class="row" style="justify-content:flex-end"><button type="button" class="b" data-close>Abbrechen</button><button class="b p">Speichern</button></div></form>`);
  $('#fk', DLG).onsubmit = async (e) => {
    e.preventDefault();
    const o = {};
    for (const [n] of F.concat(G)) o[n] = $('#k_' + n, DLG).value.trim();
    o.kasse = $('#k_kasse', DLG).value; o.bl = $('#k_bl', DLG).value; o.kat = $('#k_kat', DLG).value;
    try {
      const r = await api(id ? 'PUT' : 'POST', '/api/kunden' + (id ? '/' + id : ''), o);
      await laden(); close(); go('kunde', r.id);
    } catch (err) { $('#k_err', DLG).textContent = err.message; }
  };
}

function prodForm(id) {
  const p = id ? P(id) : { kat: 'Perücke', ust: 20, monate: 0, vart: '00', aktiv: true };
  open(`<h2 style="margin-bottom:16px">${id ? 'Produkt bearbeiten' : 'Neues Produkt'}</h2><form id="fp"><div class="f">
  <div><label for="p_nr">Art.-Nr. / Tarif-Nr.</label><input id="p_nr" maxlength="18" required value="${esc(p.nr || '')}"></div><div><label for="p_name">Bezeichnung</label><input id="p_name" required value="${esc(p.name || '')}"></div>
  <div><label for="p_kat">Kategorie</label><select id="p_kat">${['Perücke', 'Teilhaarteil', 'Tuch/Mütze', 'Pflege', 'Sonstiges'].map((c) => `<option ${c === p.kat ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
  <div><label for="p_preis">Preis netto (€)</label><input id="p_preis" type="number" step="0.01" min="0" required value="${p.preis ?? ''}"></div>
  <div><label for="p_ust">MwSt (%)</label><select id="p_ust">${[20, 10, 13, 0].map((c) => `<option ${c === p.ust ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
  <div><label for="p_mon">Tragedauer (Monate)</label><input id="p_mon" type="number" min="0" value="${p.monate}"></div>
  <div><label for="p_vart">Verrechnungsart</label><select id="p_vart">${Object.entries(D.codes.VART).map(([c, l]) => `<option value="${c}" ${c === p.vart ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  <div><label style="display:flex;gap:8px;align-items:center;margin-top:28px;color:var(--ink);font-size:15px"><input type="checkbox" id="p_aktiv" style="width:20px;height:20px" ${p.aktiv ? 'checked' : ''}> aktiv (in KV/Rechnung wählbar)</label></div></div>
  <p class="sub" style="font-size:14px">Preisänderungen gelten nur für neue Belege. Bestehende KVs und Rechnungen behalten ihre Preise.</p>
  <div class="row" style="justify-content:flex-end"><button type="button" class="b" data-close>Abbrechen</button><button class="b p">Speichern</button></div></form>`);
  $('#fp', DLG).onsubmit = async (e) => {
    e.preventDefault();
    const v = (n) => $('#p_' + n, DLG).value;
    const body = { nr: v('nr'), name: v('name'), kat: v('kat'), preis: +v('preis'), ust: +v('ust'), monate: +v('mon'), vart: v('vart'), aktiv: $('#p_aktiv', DLG).checked };
    await tun(() => api(id ? 'PUT' : 'POST', '/api/produkte' + (id ? '/' + id : ''), body)); close();
  };
}

async function showHH() {
  let d;
  try { d = await api('GET', '/api/export/develtop?format=vorschau'); } catch (e) {
    const liste = e.data?.belege?.length ? `\n\nBetroffen: ${e.data.belege.join(', ')}` : '';
    return open(`<h2 style="margin-bottom:8px">Importdatei für Develtop</h2><p>Die Datei kann noch nicht erstellt werden:</p><pre style="white-space:pre-wrap;background:var(--soft);padding:12px;border-radius:8px">${esc(e.message + liste)}</pre><div class="row" style="justify-content:flex-end"><button class="b" data-close>Schließen</button></div>`);
  }
  const n = d.belege.length;
  open(`<h2 style="margin-bottom:8px">Importdatei für Develtop</h2><p class="sub" style="margin-top:0">${n ? `${n} Kassenrechnung(en): ${esc(d.belege.map((b) => b.nr).join(', '))}. Format „Datenübernahme Abrechnungsservice HH“, Codes nach DHH 2.3.` : 'Alle Kassenrechnungen sind schon in Develtop.'}</p>
  ${n ? `<textarea rows="10" readonly style="font:12px/1.4 ui-monospace,Menlo,monospace;white-space:pre;overflow:auto">${esc(d.text)}</textarea>
  <ol style="font-size:15px;padding-left:20px"><li>${IPAD ? 'Datei per AirDrop an den Mac senden und dort in Develtop importieren.' : 'Datei herunterladen und in Develtop importieren.'}</li><li>Wenn der Import geklappt hat: „Als übertragen markieren“.</li></ol>` : ''}
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="b" data-close>Schließen</button>${n ? `${IPAD ? '<button class="b p" id="hhs">Per AirDrop senden</button>' : '<a class="b" href="/api/export/develtop">Datei herunterladen</a>'}<button class="b ${IPAD ? '' : 'p'}" id="mk">Als übertragen markieren</button>` : ''}</div>`);
  if (IPAD && n) await IPAD.teilenVorbereiten($('#hhs', DLG), '/api/export/develtop');
  const mk = $('#mk', DLG);
  if (mk) mk.onclick = () => tun(() => api('POST', '/api/export/develtop/uebertragen', { ids: d.belege.map((b) => b.id) })).then(() => { close(); toast('Als übertragen markiert'); });
}

if (IPAD) document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/api/"]');
  if (a) { e.preventDefault(); IPAD.dateiDialog(a.getAttribute('href')); }
  if (e.target.id === 'kimp') IPAD.importDialog();
});

// --- Ereignisse ------------------------------------------------------------------
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-v],[data-k],[data-kv],[data-re],[data-prod],[data-new],[data-newkv],[data-newre],[data-edit],[data-done],[data-tore],[data-close],[data-mahn],[data-hh]');
  if (!t || !D) return;
  if (t.tagName === 'A') e.preventDefault();
  const d = t.dataset;
  try {
    if (d.close !== undefined) return close();
    if (d.v) return go(d.v);
    if (d.k) { close(); return go('kunde', +d.k); }
    if (d.kv) return showKV(+d.kv);
    if (d.re) return showRE(+d.re);
    if (d.prod) return prodForm(+d.prod);
    if (d.mahn) { await tun(() => api('POST', `/api/belege/${d.mahn}/mahnung`)); return showRE(+d.mahn, true); }
    if (d.tore) { const r = await tun(() => api('POST', `/api/belege/${d.tore}/rechnung`)); return showRE(r.id); }
    if (d.hh) return showHH();
    if (d.newkv) return docForm('kv', +d.newkv);
    if (d.newre) return docForm('re', +d.newre);
    if (d.edit) return kundeForm(+d.edit);
    if (d.done) return tun(() => api('PATCH', '/api/erinnerungen/' + d.done, { erledigt: true }));
    if (d.new === 'kunde') return kundeForm();
    if (d.new === 'kv') return docForm('kv', cur);
    if (d.new === 're') return docForm('re', cur);
    if (d.new === 'prod') return prodForm();
  } catch { /* Meldung kam schon */ }
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'fno') { e.preventDefault(); const t = $('#not').value.trim(); if (t) tun(() => api('POST', '/api/notizen', { kunde_id: cur, text: t })).catch(() => {}); }
  if (e.target.id === 'fer') { e.preventDefault(); const t = $('#ert').value.trim(); if (t) tun(() => api('POST', '/api/erinnerungen', { kunde_id: cur, typ: $('#ery').value, faellig: $('#erd').value, text: t })).catch(() => {}); }
  if (e.target.id === 'ffirma') {
    e.preventDefault(); const o = {};
    for (const el of e.target.querySelectorAll('input')) o[el.id.slice(2)] = el.value;
    tun(() => api('PUT', '/api/firma', o)).then(() => toast('Gespeichert')).catch(() => {});
  }
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') { const q = e.target.value.toLowerCase(); document.querySelectorAll('#kt tbody tr').forEach((r) => { r.style.display = r.dataset.s.includes(q) ? '' : 'none'; }); } });
OV.addEventListener('click', (e) => { if (e.target === OV) close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
const fromHash = () => { const h = location.hash.slice(1); if (h.startsWith('kunde-')) { view = 'kunde'; cur = +h.slice(6); } else if (['start', 'kunden', 'kv', 're', 'prod', 'firma'].includes(h)) { view = h; cur = null; } else view = 'start'; render(); };
window.addEventListener('popstate', fromHash);

async function start() {
  try { await laden(); } catch { return; }
  $('#login').hidden = true; $('#app').hidden = false; $('#uname').textContent = D.ich.name;
  fromHash();
}
if (IPAD) IPAD.start({ $, esc, eur, zeit, api, open, close, toast, tun, start, zeigeLogin, DLG });
else start();
})();
