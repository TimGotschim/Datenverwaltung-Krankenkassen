'use strict';
// Oberfläche der eigenständigen iPad-Version: Sperrbildschirm, Teilen (AirDrop), Einlesen, Sicherung.
// Alles andere kommt unverändert aus public/app.js.
const initSqlJs = require('sql.js/dist/sql-wasm-browser.js');
const { Tresor, MIN_PASSWORT } = require('./tresor');
const { speicherOeffnen } = require('./speicher');
const liste = require('./kundenliste');

const SPERRE_NACH = 10 * 60e3; // ohne Eingabe oder im Hintergrund
let h = null, tresor = null, neuesUpdate = null;
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const istIPad = () => 'standalone' in navigator && navigator.maxTouchPoints > 0;
const bytesVon = async (f) => new Uint8Array(await f.arrayBuffer());

// --- Teilen ------------------------------------------------------------------------
const TYP = { txt: 'text/plain', csv: 'text/csv', kabak: 'application/octet-stream' };
const alsDatei = (name, daten) => new File([daten], name, { type: TYP[name.split('.').pop()] || 'application/octet-stream' });

async function exportDatei(url) {
  const r = await tresor.anfrage('GET', url);
  if (r.status !== 200) throw new Error(r.body?.fehler || 'Export fehlgeschlagen.');
  return alsDatei(/filename="([^"]+)"/.exec(r.headers['content-disposition'])[1], r.body);
}

// true = weitergegeben, false = abgebrochen. Muss direkt aus einem Fingertipp aufgerufen werden.
async function teilen(datei) {
  if (navigator.canShare?.({ files: [datei] })) {
    try { await navigator.share({ files: [datei] }); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
      if (e.name !== 'NotAllowedError' && e.name !== 'DataError') throw e;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(datei); a.download = datei.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  return true;
}

function teilenKnopf(knopf, datei, danach) {
  knopf.onclick = async () => {
    knopf.disabled = true;
    try { if (await teilen(datei)) await danach?.(); } catch (e) { h.toast('Senden fehlgeschlagen: ' + e.message, true); }
    knopf.disabled = false;
  };
}

// Die Datei entsteht schon vor dem Tippen, weil Safari das Teilen-Menü nur direkt nach einem Tipp öffnet.
async function teilenVorbereiten(knopf, url) {
  knopf.disabled = true;
  try { teilenKnopf(knopf, await exportDatei(url)); knopf.disabled = false; } catch (e) { h.toast(e.message, true); }
}

async function dateiDialog(url) {
  let datei;
  try { datei = await exportDatei(url); } catch (e) { return h.toast(e.message, true); }
  h.open(`<h2 style="margin-bottom:8px">Datei ist bereit</h2><p>${h.esc(datei.name)}</p><p class="sub" style="font-size:14px">Im nächsten Fenster AirDrop und den Mac wählen, oder „In Dateien sichern“.</p>
  <div class="row" style="justify-content:flex-end"><button class="b" data-close>Schließen</button><button class="b p" id="tl">Per AirDrop senden</button></div>`);
  teilenKnopf(h.$('#tl', h.DLG), datei);
}

// --- Sperrbildschirm ---------------------------------------------------------------
const feld = (id, label, typ = 'text', extra = '') => `<div><label for="${id}">${label}</label><input id="${id}" type="${typ}" ${extra} required></div>`;
const BENUTZER = '<input type="text" name="username" autocomplete="username" value="Kundenakte" hidden>';
const PWFEHLT = 'Ohne dieses Passwort kommt niemand mehr an die Daten, auch wir nicht. Schreib es auf und bewahre es getrennt vom iPad auf.';

function formular(el, id, fn) {
  const f = h.$(id, el), err = h.$('.err', f), knopf = h.$('button.p', f);
  f.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = ''; knopf.disabled = true;
    try { await fn(); } catch (x) { err.textContent = x.message; }
    knopf.disabled = false;
  };
}

async function sperrbildschirm() {
  const el = h.$('#sperre');
  if (await tresor.vorhanden()) {
    el.innerHTML = `<h1>Kundenakte</h1><form id="fauf">${BENUTZER}${feld('a_pw', 'Passwort', 'password', 'autocomplete="current-password"')}<p class="err"></p><button class="b p">Entsperren</button></form>`;
    formular(el, '#fauf', async () => { await tresor.entsperren(h.$('#a_pw').value); el.innerHTML = ''; await offen(); });
    h.$('#a_pw').focus();
    return;
  }
  // Im normalen Safari-Tab kann das iPad die Daten nach einigen Tagen löschen. Darum erst installieren.
  if (istIPad() && !standalone()) {
    el.innerHTML = `<h1>Kundenakte installieren</h1><ol><li>In Safari auf <b>Teilen</b> tippen (Quadrat mit Pfeil nach oben).</li><li><b>Zum Home-Bildschirm</b> wählen und <b>Hinzufügen</b> tippen.</li><li>Safari schließen und die Kundenakte ab jetzt nur noch über das neue Symbol öffnen.</li></ol><p class="sub">Danach läuft sie ohne Internet, und die Daten bleiben auf diesem iPad.</p>`;
    return;
  }
  el.innerHTML = `<h1>Kundenakte einrichten</h1><p class="sub">Alle Daten bleiben verschlüsselt auf diesem Gerät.</p>
  <form id="fneu">${BENUTZER}${feld('n_name', 'Dein Name', 'text', 'autocomplete="off"')}${feld('n_pw', `Passwort (mind. ${MIN_PASSWORT} Zeichen)`, 'password', `autocomplete="new-password" minlength="${MIN_PASSWORT}"`)}${feld('n_pw2', 'Passwort wiederholen', 'password', 'autocomplete="new-password"')}
  <p class="sub" style="font-size:14px">${PWFEHLT}</p><p class="err"></p><button class="b p">Neu beginnen</button></form>
  <button class="b" id="zurueck">Aus einer Sicherung übernehmen</button>`;
  formular(el, '#fneu', async () => {
    if (h.$('#n_pw').value !== h.$('#n_pw2').value) throw new Error('Die Passwörter stimmen nicht überein.');
    await tresor.einrichten(h.$('#n_name').value, h.$('#n_pw').value); el.innerHTML = ''; await offen();
  });
  h.$('#zurueck').onclick = () => {
    el.innerHTML = `<h1>Sicherung übernehmen</h1><p class="sub">Eine .kabak-Datei vom iPad oder vom Haupt-PC im Salon.</p>${wiederherstellenForm()}<button class="b" id="zk">Zurück</button>`;
    wiederherstellenBinden(el, async () => { el.innerHTML = ''; await offen(); });
    h.$('#zk').onclick = sperrbildschirm;
  };
}

// Ohne accept-Filter, weil iPadOS die Endung .kabak nicht kennt und die Datei sonst grau wäre.
const wiederherstellenForm = () => `<form id="fwied">${feld('w_datei', 'Sicherungsdatei', 'file')}${feld('w_pw', 'Passwort dieser Sicherung', 'password', 'autocomplete="off"')}
  <p class="sub" style="font-size:14px">Mit diesem Passwort entsperrst du danach auch die App.</p><p class="err"></p><button class="b p">Sicherung übernehmen</button></form>`;
function wiederherstellenBinden(el, danach) {
  formular(el, '#fwied', async () => {
    const r = await tresor.wiederherstellen(await bytesVon(h.$('#w_datei', el).files[0]), h.$('#w_pw', el).value);
    await danach();
    h.toast(`Übernommen: ${r.kunden} Kunden, ${r.belege} KVs und Rechnungen`);
  });
}

async function offen() {
  aktiv = Date.now();
  navigator.storage?.persist?.().catch(() => {});
  await h.start();
}
async function sperren() { await tresor.sperren(); h.zeigeLogin(); }

// --- Automatisch sperren -----------------------------------------------------------
let aktiv = Date.now();
const abgelaufen = () => { if (tresor?.offen && Date.now() - aktiv > SPERRE_NACH) { sperren(); return true; } return false; };
for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, (e) => { if (abgelaufen()) { e.preventDefault(); e.stopPropagation(); } else aktiv = Date.now(); }, { capture: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) abgelaufen(); });
setInterval(abgelaufen, 15e3);

// --- Kundenliste einlesen ------------------------------------------------------------
function importDialog() {
  h.open(`<h2 style="margin-bottom:8px">Kundenliste einlesen</h2><p class="sub" style="margin-top:0">Die Kundenliste in Develtop am Mac als CSV oder Excel (.xlsx) exportieren und per AirDrop ans iPad senden. Dort liegt sie in der App „Dateien“ unter „Downloads“.</p>
  <div><label for="i_datei">Datei auswählen</label><input id="i_datei" type="file"></div><p class="err" id="i_err"></p><div id="i_zu"></div>
  <div class="row" style="justify-content:flex-end"><button class="b" data-close>Abbrechen</button><button class="b p" id="i_ok" hidden>Einlesen</button></div>`);
  const $ = (s) => h.$(s, h.DLG);
  let d = null;
  $('#i_datei').onchange = async (e) => {
    $('#i_err').textContent = ''; $('#i_zu').innerHTML = ''; $('#i_ok').hidden = true;
    const f = e.target.files[0]; if (!f) return;
    try { d = liste.lesen(await bytesVon(f)); } catch (x) { $('#i_err').textContent = x.message; return; }
    $('#i_zu').innerHTML = `<p style="margin:14px 0 4px"><b>${d.zeilen.length} Zeilen gefunden.</b> Bitte prüfen, ob die Spalten richtig zugeordnet sind:</p><div class="zuord"><table><thead><tr><th>Spalte</th><th>Beispiel</th><th>wird übernommen als</th></tr></thead><tbody>${d.spalten.map((s, i) => `<tr><td>${h.esc(s.titel)}</td><td>${h.esc(s.beispiel)}</td><td><select data-sp="${i}" aria-label="Zuordnung ${h.esc(s.titel)}"><option value="">nicht übernehmen</option>${Object.entries(liste.FELDER).map(([k, l]) => `<option value="${k}" ${k === s.feld ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
    <p class="sub" style="font-size:14px">Kunden mit bekannter Versicherungsnummer werden nicht doppelt angelegt. Bei ihnen werden nur leere Felder ergänzt.</p>`;
    $('#i_ok').hidden = false;
  };
  $('#i_ok').onclick = async () => {
    const zu = [...h.DLG.querySelectorAll('[data-sp]')].map((s) => s.value);
    const doppelt = zu.find((f, i) => f && zu.indexOf(f) !== i);
    if (doppelt) { $('#i_err').textContent = `„${liste.FELDER[doppelt]}“ ist zwei Spalten zugeordnet.`; return; }
    if (!zu.includes('sv') || !(zu.includes('voll') || (zu.includes('nn') && zu.includes('vn')))) { $('#i_err').textContent = 'Name und Versicherungsnummer müssen zugeordnet sein.'; return; }
    $('#i_ok').disabled = true;
    let r;
    try { r = await h.tun(() => h.api('POST', '/api/kunden/import', { zeilen: liste.umwandeln(d, zu) })); } catch { $('#i_ok').disabled = false; return; }
    const block = (titel, l) => (l.length ? `<h3 style="margin-top:16px">${titel} (${l.length})</h3><ul class="list" style="max-height:30vh;overflow:auto">${l.map((x) => `<li><b>${h.esc(x.wer)}</b><span class="grow">${h.esc(x.text)}</span></li>`).join('')}</ul>` : '');
    h.open(`<h2 style="margin-bottom:8px">Liste eingelesen</h2><p>${r.neu} neu angelegt, ${r.ergaenzt} ergänzt, ${r.unveraendert} unverändert.</p>${block('Nicht übernommen', r.fehler)}${block('Bitte prüfen', r.hinweise)}
    <p class="sub" style="font-size:14px">Die Datei enthält Patientendaten. Lösch sie jetzt am besten in „Dateien“ und am Mac.</p><div class="row" style="justify-content:flex-end"><button class="b p" data-close>Fertig</button></div>`);
  };
}

// --- Sicherung -----------------------------------------------------------------------
const alt = (iso) => !iso || Date.now() - Date.parse(iso) > 2 * 864e5;
function hinweis(D) {
  const t = D.sicherung.letzteOk;
  if (!alt(t) || (!D.kunden.length && !D.prod.length)) return '';
  return `<p class="card warnung"><b>${t ? 'Die letzte Sicherung ist älter als 2 Tage.' : 'Diese Daten sind noch nie gesichert worden.'}</b> Geht das iPad verloren, sind sie weg. Jetzt unter <a href="#firma" data-v="firma">Einstellungen</a> sichern.</p>`;
}

async function sicherungAnsicht(el, D) {
  const t = D.sicherung.letzteOk;
  el.innerHTML = `<p style="margin-top:0">Die Daten liegen nur auf diesem iPad. Schick deshalb regelmäßig eine Sicherung an den Mac oder speichere sie auf einen USB-Stick. Die Datei ist mit deinem Passwort verschlüsselt.</p>
  <p>Letzte Sicherung: <b>${t ? h.zeit(t) : 'noch nie'}</b> ${alt(t) ? '<span class="tag t-warn">fällig</span>' : ''}</p>
  <div class="row" style="justify-content:flex-end"><button class="b p" id="s_teil" disabled>Sicherung senden oder speichern</button></div>
  <details style="margin-top:18px"><summary>Passwort ändern</summary><form id="fpw" style="margin-top:12px"><div class="f">${feld('p_alt', 'Bisheriges Passwort', 'password', 'autocomplete="current-password"')}${feld('p_neu', `Neues Passwort (mind. ${MIN_PASSWORT} Zeichen)`, 'password', 'autocomplete="new-password"')}${feld('p_neu2', 'Neues Passwort wiederholen', 'password', 'autocomplete="new-password"')}</div><p class="sub" style="font-size:14px">${PWFEHLT} Ältere Sicherungen behalten ihr altes Passwort.</p><p class="err"></p><button class="b p">Passwort ändern</button></form></details>
  <details style="margin-top:12px"><summary>Sicherung zurückspielen</summary><p class="err">Ersetzt alle Daten auf diesem iPad durch den Stand der Sicherung. Mach vorher eine aktuelle Sicherung.</p>${wiederherstellenForm()}</details>
  ${neuesUpdate ? '<p style="margin-bottom:0"><button class="b" id="upd">Neue Programmversion aktivieren</button></p>' : ''}`;
  formular(el, '#fpw', async () => {
    if (h.$('#p_neu').value !== h.$('#p_neu2').value) throw new Error('Die neuen Passwörter stimmen nicht überein.');
    await tresor.passwortAendern(h.$('#p_alt').value, h.$('#p_neu').value);
    h.toast('Passwort geändert. Bitte gleich eine neue Sicherung machen.'); sicherungAnsicht(el, D);
  });
  wiederherstellenBinden(el, () => h.start());
  const u = h.$('#upd', el); if (u) u.onclick = () => neuesUpdate.postMessage('aktivieren');
  const s = await tresor.sicherung();
  const knopf = h.$('#s_teil', el); if (!knopf) return;
  teilenKnopf(knopf, alsDatei(s.name, s.daten), async () => { await tresor.gesichert(); await h.start(); h.toast('Sicherung weitergegeben. Kontrolliere kurz, ob sie angekommen ist.'); });
  knopf.disabled = false;
}

// --- Start ------------------------------------------------------------------------------
async function updates() {
  if (!('serviceWorker' in navigator)) return;
  const hatte = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatte) location.reload(); });
  const reg = await navigator.serviceWorker.register('sw.js');
  const merken = () => { if (reg.waiting && hatte) neuesUpdate = reg.waiting; };
  merken();
  reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', merken));
}

window.KundenakteIPad = {
  anfrage: (m, u, b) => tresor.anfrage(m, u, b),
  sperrbildschirm: () => sperrbildschirm(), sperren, hinweis, sicherungAnsicht, teilenVorbereiten, dateiDialog, importDialog,
  async start(helfer) {
    h = helfer;
    updates().catch(() => {}); // offline oder nicht unterstützt: die App läuft trotzdem
    try {
      const [SQL, speicher] = await Promise.all([initSqlJs({ locateFile: () => 'sql-wasm-browser.wasm' }), speicherOeffnen()]);
      tresor = new Tresor(SQL, speicher);
      await sperrbildschirm();
    } catch (e) {
      h.$('#sperre').innerHTML = `<h1>Kundenakte</h1><p class="err">Die App kann nicht starten: ${h.esc(e.message)}</p><p>Ist das iPad auf iPadOS 17.5 oder neuer? Privates Surfen muss ausgeschaltet sein.</p>`;
    }
  },
};
