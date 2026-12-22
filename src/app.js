'use strict';
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const auth = require('./auth');
const codes = require('./codes');
const { summe } = require('./rechnen');
const hh = require('./hh');
const sicherung = require('./sicherung');
const net = require('node:net');

const heute = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna' }).format(new Date());
const plusTage = (iso, tage) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + tage)).toISOString().slice(0, 10);
};
const ziffern = (s) => String(s || '').replace(/\D/g, '');
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const FIRMA_STANDARD = {
  name: 'Frisör Gotschim GmbH', str: 'Klostergasse 3', ort: '3100 St. Pölten', stadt: 'St. Pölten',
  tel: '02742/352007', uid: 'UID ATU 19831001', fn: 'FN 102071f Landesgericht St. Pölten',
  bank: 'Raika St. Pölten', iban: 'AT21 3258 5000 0124 0126', bic: 'RLNWATWWOBG', zahlungsziel: 14,
};

// Nur Geräte aus dem eigenen Netz (und der PC selbst) dürfen zugreifen.
const LOKAL = new net.BlockList();
for (const [a, p] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]]) LOKAL.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]]) LOKAL.addSubnet(a, p, 'ipv6');
function istLokal(ip) {
  if (!ip) return false;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return LOKAL.check(v4[1], 'ipv4');
  return LOKAL.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
}

class Fehler extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

function createApp(db, { cookieSecure = 'auto', nurLokal = true, backupDir = null } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    if (nurLokal && !istLokal(req.socket.remoteAddress)) return res.status(403).type('text').send('Zugriff nur aus dem Netz des Geschäfts.');
    next();
  });

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  const log = (req, aktion, objekt = '') =>
    db.prepare('INSERT INTO protokoll (user_id, aktion, objekt) VALUES (?, ?, ?)').run(req.user?.id ?? null, aktion, String(objekt));

  const cookie = (req) => {
    const m = /(?:^|;\s*)ka_session=([^;]+)/.exec(req.headers.cookie || '');
    return m ? m[1] : null;
  };
  const setCookie = (res, token, maxAge) => {
    const secure = cookieSecure === 'auto' ? res.req.secure : cookieSecure;
    res.append('Set-Cookie', `ka_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
  };

  // --- Anmeldung -------------------------------------------------------------
  const versuche = new Map();
  app.post('/api/login', (req, res) => {
    const ip = req.ip;
    const v = versuche.get(ip) || { n: 0, bis: 0 };
    if (v.n >= 10 && v.bis > Date.now()) return res.status(429).json({ fehler: 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.' });
    const { login, passwort } = req.body || {};
    const u = db.prepare('SELECT * FROM users WHERE login = ?').get(String(login || ''));
    if (!u || !auth.pruefePasswort(String(passwort || ''), u.hash)) {
      versuche.set(ip, { n: v.n + 1, bis: Date.now() + 15 * 60e3 });
      return res.status(401).json({ fehler: 'Benutzername oder Passwort falsch.' });
    }
    versuche.delete(ip);
    setCookie(res, auth.sessionErstellen(db, u.id), auth.SESSION_TAGE * 86400);
    req.user = u;
    log(req, 'login');
    res.json({ name: u.name });
  });

  app.use('/api', (req, res, next) => {
    req.user = auth.sessionUser(db, cookie(req));
    if (!req.user) return res.status(401).json({ fehler: 'Nicht angemeldet.' });
    // CSRF-Schutz zusätzlich zu SameSite: Änderungen nur mit eigenem Header.
    if (req.method !== 'GET' && req.get('X-Kundenakte') !== '1') return res.status(403).json({ fehler: 'Ungültige Anfrage.' });
    next();
  });

  app.post('/api/logout', (req, res) => {
    auth.sessionLoeschen(db, cookie(req));
    setCookie(res, '', 0);
    res.json({ ok: true });
  });

  // --- Daten lesen -----------------------------------------------------------
  const firma = () => {
    const r = db.prepare("SELECT value FROM settings WHERE key = 'firma'").get();
    return { ...FIRMA_STANDARD, ...(r ? JSON.parse(r.value) : {}) };
  };

  const belegAusgabe = (b, pos) => ({
    id: b.id, typ: b.typ, nr: b.nr, kunde: b.kunde_id, datum: b.datum, kasse: b.kasse, pct: b.pct,
    vdat: b.vdat, verord: b.verord, arzt: b.arzt, vpnr: b.vpnr, bwnr: b.bwnr, status: b.status, eing: b.eing, bew: b.bew,
    kv: b.kv_id, ldat: b.ldat, bezahlt: !!b.bezahlt, bezahlt_am: b.bezahlt_am, dev: !!b.dev, mahn: b.mahn,
    pos: pos.map((p) => ({ p: p.produkt_id, nr: p.nr, name: p.name, m: p.menge, preis: p.preis_cent / 100, ust: p.ust, vart: p.vart })),
  });

  app.get('/api/daten', (req, res) => {
    const pos = db.prepare('SELECT * FROM positionen ORDER BY id').all();
    const posVon = new Map();
    for (const p of pos) (posVon.get(p.beleg_id) || posVon.set(p.beleg_id, []).get(p.beleg_id)).push(p);
    const belege = db.prepare('SELECT * FROM belege ORDER BY id').all().map((b) => belegAusgabe(b, posVon.get(b.id) || []));
    res.json({
      ich: req.user,
      heute: heute(),
      firma: firma(),
      sicherung: (() => { const e = sicherungEinstellungen(db); const t = Object.values(e.zielOk || {}).sort().at(-1) || null; return { passwortGesetzt: !!e.passwort, letzteOk: t }; })(),
      codes: { KASSEN: codes.KASSEN, ANTEIL: codes.ANTEIL, BL: codes.BL, KAT: Object.keys(codes.KAT), VART: codes.VART, ETYP: codes.ETYP, KV_STATUS: codes.KV_STATUS },
      kunden: db.prepare('SELECT * FROM kunden ORDER BY nn, vn').all(),
      prod: db.prepare('SELECT id, nr, name, kat, preis_cent, ust, monate, vart, aktiv FROM produkte ORDER BY kat, name').all()
        .map(({ preis_cent, ...p }) => ({ ...p, preis: preis_cent / 100, aktiv: !!p.aktiv })),
      kv: belege.filter((b) => b.typ === 'KV'),
      re: belege.filter((b) => b.typ === 'RE'),
      notiz: db.prepare('SELECT n.id, n.kunde_id AS k, n.datum AS d, n.text AS t, u.name AS von FROM notizen n LEFT JOIN users u ON u.id = n.user_id ORDER BY n.id').all(),
      erin: db.prepare('SELECT id, kunde_id AS k, beleg_id AS b, typ, faellig AS d, text AS t, erledigt AS ok FROM erinnerungen WHERE erledigt = 0 ORDER BY faellig').all()
        .map((e) => ({ ...e, ok: !!e.ok })),
    });
  });

  // --- Kunden ----------------------------------------------------------------
  const KUNDE_FELDER = ['vn', 'nn', 'geb', 'sv', 'tel', 'email', 'str', 'plz', 'ort', 'kasse', 'bl', 'kat', 'hvvn', 'hvnn', 'hvsv', 'diag', 'kopf', 'farbe'];
  const kundeDaten = (body) => {
    const o = {};
    for (const f of KUNDE_FELDER) o[f] = String(body?.[f] ?? '').trim().slice(0, 300);
    if (!o.vn || !o.nn) throw new Fehler(400, 'Vor- und Nachname sind Pflicht.');
    if (o.geb && !ISO.test(o.geb)) throw new Fehler(400, 'Geburtsdatum ungültig.');
    if (!codes.KASSEN.includes(o.kasse)) throw new Fehler(400, 'Unbekannte Kasse.');
    if (!codes.BL.includes(o.bl)) o.bl = 'Niederösterreich';
    if (!(o.kat in codes.KAT)) o.kat = Object.keys(codes.KAT)[0];
    for (const f of ['sv', 'hvsv']) {
      const z = ziffern(o[f]);
      if (z && z.length !== 10) throw new Fehler(400, 'Eine Versicherungsnummer hat 10 Ziffern.');
      o[f] = z ? `${z.slice(0, 4)} ${z.slice(4)}` : '';
    }
    if (o.kasse !== 'privat' && !o.sv) throw new Fehler(400, 'Versicherungsnummer des Patienten fehlt.');
    if (o.hvsv && (!o.hvvn || !o.hvnn)) throw new Fehler(400, 'Name des Versicherten fehlt.');
    return o;
  };
  const svFrei = (sv, id) => {
    if (!sv) return;
    const d = db.prepare('SELECT vn, nn FROM kunden WHERE sv = ? AND id <> ?').get(sv, id || 0);
    if (d) throw new Fehler(409, `Diese Versicherungsnummer gehört schon zu ${d.vn} ${d.nn}.`);
  };

  app.post('/api/kunden', (req, res) => {
    const o = kundeDaten(req.body);
    svFrei(o.sv);
    const max = db.prepare("SELECT MAX(CAST(substr(nr, 2) AS INTEGER)) m FROM kunden").get().m || 1000;
    const id = db.prepare(`INSERT INTO kunden (nr, ${KUNDE_FELDER.join(', ')}) VALUES (?, ${KUNDE_FELDER.map(() => '?').join(', ')})`)
      .run(`K${max + 1}`, ...KUNDE_FELDER.map((f) => o[f])).lastInsertRowid;
    log(req, 'kunde_neu', id);
    res.json({ id });
  });

  app.put('/api/kunden/:id', (req, res) => {
    const id = Number(req.params.id);
    const o = kundeDaten(req.body);
    svFrei(o.sv, id);
    const r = db.prepare(`UPDATE kunden SET ${KUNDE_FELDER.map((f) => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...KUNDE_FELDER.map((f) => o[f]), id);
    if (!r.changes) throw new Fehler(404, 'Kunde nicht gefunden.');
    log(req, 'kunde_aendern', id);
    res.json({ id });
  });

  // --- Produkte --------------------------------------------------------------
  const produktDaten = (b) => {
    const o = {
      nr: String(b?.nr || '').trim(), name: String(b?.name || '').trim(), kat: String(b?.kat || 'Perücke'),
      preis_cent: Math.round(Number(b?.preis) * 100), ust: Number(b?.ust ?? 20), monate: Math.max(0, Math.round(Number(b?.monate) || 0)),
      vart: String(b?.vart || '00'), aktiv: b?.aktiv === false ? 0 : 1,
    };
    if (!o.nr || !o.name) throw new Fehler(400, 'Artikelnummer und Bezeichnung sind Pflicht.');
    if (!Number.isFinite(o.preis_cent) || o.preis_cent < 0) throw new Fehler(400, 'Preis ungültig.');
    if (![0, 10, 13, 20].includes(o.ust)) throw new Fehler(400, 'MwSt-Satz ungültig.');
    if (!(o.vart in codes.VART)) throw new Fehler(400, 'Verrechnungsart ungültig.');
    return o;
  };
  app.post('/api/produkte', (req, res) => {
    const o = produktDaten(req.body);
    const id = db.prepare('INSERT INTO produkte (nr, name, kat, preis_cent, ust, monate, vart, aktiv) VALUES (@nr, @name, @kat, @preis_cent, @ust, @monate, @vart, @aktiv)').run(o).lastInsertRowid;
    log(req, 'produkt_neu', id);
    res.json({ id });
  });
  app.put('/api/produkte/:id', (req, res) => {
    const o = { ...produktDaten(req.body), id: Number(req.params.id) };
    const r = db.prepare('UPDATE produkte SET nr=@nr, name=@name, kat=@kat, preis_cent=@preis_cent, ust=@ust, monate=@monate, vart=@vart, aktiv=@aktiv WHERE id=@id').run(o);
    if (!r.changes) throw new Fehler(404, 'Produkt nicht gefunden.');
    log(req, 'produkt_aendern', o.id);
    res.json({ id: o.id });
  });

  // --- Belege (KV und Rechnung) ---------------------------------------------
  const naechsteNr = (typ, datum) => {
    const jahr = datum.slice(0, 4);
    const max = db.prepare("SELECT MAX(CAST(substr(nr, 9) AS INTEGER)) m FROM belege WHERE typ = ? AND substr(nr, 4, 4) = ?").get(typ, jahr).m || 0;
    return `${typ}-${jahr}-${String(max + 1).padStart(3, '0')}`;
  };
  const erinnerung = (kundeId, belegId, typ, faellig, text) =>
    db.prepare('INSERT INTO erinnerungen (kunde_id, beleg_id, typ, faellig, text) VALUES (?, ?, ?, ?, ?)').run(kundeId, belegId, typ, faellig, text);
  const zahlungsziel = () => Number(firma().zahlungsziel) || 14;

  const belegAnlegen = db.transaction((req, d) => {
    const nr = naechsteNr(d.typ, d.datum);
    const id = db.prepare(`INSERT INTO belege (typ, nr, kunde_id, datum, kasse, pct, vdat, verord, arzt, vpnr, kv_id, ldat, bwnr, bezahlt, created_by)
      VALUES (@typ, @nr, @kunde_id, @datum, @kasse, @pct, @vdat, @verord, @arzt, @vpnr, @kv_id, @ldat, @bwnr, @bezahlt, @uid)`)
      .run({ ...d, nr, uid: req.user.id }).lastInsertRowid;
    const ins = db.prepare('INSERT INTO positionen (beleg_id, produkt_id, nr, name, menge, preis_cent, ust, vart) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const p of d.positionen) ins.run(id, p.produkt_id, p.nr, p.name, p.menge, p.preis_cent, p.ust, p.vart);
    if (d.typ === 'RE' && d.pct > 0) erinnerung(d.kunde_id, id, 'Zahlung', plusTage(d.datum, zahlungsziel()), `Zahlung ${nr} prüfen`);
    log(req, d.typ === 'KV' ? 'kv_neu' : 'rechnung_neu', nr);
    return { id, nr };
  });

  app.post('/api/belege', (req, res) => {
    const b = req.body || {};
    const typ = b.typ === 'RE' ? 'RE' : 'KV';
    const kunde = db.prepare('SELECT * FROM kunden WHERE id = ?').get(Number(b.kunde_id));
    if (!kunde) throw new Fehler(400, 'Kunde fehlt.');
    const datum = ISO.test(b.datum) ? b.datum : heute();
    const kasse = codes.KASSEN.includes(b.kasse) ? b.kasse : kunde.kasse;
    const pct = Math.min(100, Math.max(0, Math.round(Number(b.pct ?? codes.ANTEIL[kasse] ?? 0))));
    const liste = Array.isArray(b.positionen) ? b.positionen : [];
    if (!liste.length) throw new Fehler(400, 'Mindestens eine Position nötig.');
    const positionen = liste.map((x) => {
      const p = db.prepare('SELECT * FROM produkte WHERE id = ?').get(Number(x.produkt_id));
      if (!p) throw new Fehler(400, 'Unbekanntes Produkt.');
      const menge = Math.max(1, Math.round(Number(x.menge) || 1));
      return { produkt_id: p.id, nr: p.nr, name: p.name, menge, preis_cent: p.preis_cent, ust: p.ust, vart: p.vart };
    });
    const s = (v) => String(v ?? '').trim().slice(0, 200);
    const r = belegAnlegen(req, {
      typ, kunde_id: kunde.id, datum, kasse, pct, positionen, kv_id: null,
      vdat: ISO.test(b.vdat) ? b.vdat : '', verord: s(b.verord), arzt: s(b.arzt), vpnr: s(b.vpnr).slice(0, 6), bwnr: s(b.bwnr).slice(0, 8),
      ldat: typ === 'RE' ? (ISO.test(b.ldat) ? b.ldat : datum) : '', bezahlt: typ === 'RE' && pct === 0 ? 1 : 0,
    });
    res.json(r);
  });

  app.post('/api/belege/:id/rechnung', (req, res) => {
    const kv = db.prepare("SELECT * FROM belege WHERE id = ? AND typ = 'KV'").get(Number(req.params.id));
    if (!kv) throw new Fehler(404, 'KV nicht gefunden.');
    if (kv.status !== 'bewilligt') throw new Fehler(400, 'Nur bewilligte KVs können in eine Rechnung übernommen werden.');
    if (db.prepare('SELECT 1 FROM belege WHERE kv_id = ?').get(kv.id)) throw new Fehler(409, 'Zu diesem KV gibt es schon eine Rechnung.');
    const positionen = db.prepare('SELECT * FROM positionen WHERE beleg_id = ? ORDER BY id').all(kv.id);
    const datum = heute();
    const r = belegAnlegen(req, {
      typ: 'RE', kunde_id: kv.kunde_id, datum, kasse: kv.kasse, pct: kv.pct, positionen, kv_id: kv.id,
      vdat: kv.vdat, verord: kv.verord, arzt: kv.arzt, vpnr: kv.vpnr, bwnr: kv.bwnr, ldat: datum, bezahlt: kv.pct === 0 ? 1 : 0,
    });
    res.json(r);
  });

  app.patch('/api/belege/:id', (req, res) => {
    const b = db.prepare('SELECT * FROM belege WHERE id = ?').get(Number(req.params.id));
    if (!b) throw new Fehler(404, 'Beleg nicht gefunden.');
    const x = req.body || {};
    const tun = db.transaction(() => {
      if (b.typ === 'KV') {
        if ('bwnr' in x) db.prepare('UPDATE belege SET bwnr = ? WHERE id = ?').run(String(x.bwnr).trim().slice(0, 8), b.id);
        if ('status' in x && x.status !== b.status) {
          if (!codes.KV_STATUS.includes(x.status)) throw new Fehler(400, 'Status ungültig.');
          const t = heute();
          db.prepare('UPDATE belege SET status = ?, eing = CASE WHEN ? = \'eingereicht\' THEN ? ELSE eing END, bew = CASE WHEN ? = \'bewilligt\' THEN ? ELSE bew END WHERE id = ?')
            .run(x.status, x.status, t, x.status, t, b.id);
          if (x.status === 'eingereicht') erinnerung(b.kunde_id, b.id, 'Bewilligung', plusTage(t, 14), `Bewilligung ${b.nr} bei ${b.kasse} nachfragen`);
          if (x.status !== 'eingereicht') db.prepare("UPDATE erinnerungen SET erledigt = 1 WHERE beleg_id = ? AND typ = 'Bewilligung'").run(b.id);
          log(req, 'kv_status', `${b.nr} ${x.status}`);
        }
      } else {
        if ('bezahlt' in x) {
          db.prepare('UPDATE belege SET bezahlt = ?, bezahlt_am = ? WHERE id = ?').run(x.bezahlt ? 1 : 0, x.bezahlt ? heute() : '', b.id);
          if (x.bezahlt) db.prepare("UPDATE erinnerungen SET erledigt = 1 WHERE beleg_id = ? AND typ IN ('Zahlung','Mahnung')").run(b.id);
          log(req, 'rechnung_bezahlt', `${b.nr} ${!!x.bezahlt}`);
        }
        if ('dev' in x) {
          db.prepare('UPDATE belege SET dev = ? WHERE id = ?').run(x.dev ? 1 : 0, b.id);
          log(req, 'rechnung_develtop', `${b.nr} ${!!x.dev}`);
        }
      }
    });
    tun();
    res.json({ ok: true });
  });

  app.delete('/api/belege/:id', (req, res) => {
    const b = db.prepare('SELECT * FROM belege WHERE id = ?').get(Number(req.params.id));
    if (!b) throw new Fehler(404, 'Beleg nicht gefunden.');
    if (b.typ !== 'KV' || b.status !== 'Entwurf') throw new Fehler(400, 'Nur KV-Entwürfe können gelöscht werden. Rechnungen bleiben erhalten.');
    db.prepare('DELETE FROM belege WHERE id = ?').run(b.id);
    log(req, 'kv_loeschen', b.nr);
    res.json({ ok: true });
  });

  app.post('/api/belege/:id/mahnung', (req, res) => {
    const b = db.prepare("SELECT * FROM belege WHERE id = ? AND typ = 'RE'").get(Number(req.params.id));
    if (!b) throw new Fehler(404, 'Rechnung nicht gefunden.');
    if (b.bezahlt) throw new Fehler(400, 'Rechnung ist schon bezahlt.');
    const t = heute();
    db.transaction(() => {
      db.prepare('UPDATE belege SET mahn = mahn + 1 WHERE id = ?').run(b.id);
      db.prepare("UPDATE erinnerungen SET erledigt = 1 WHERE beleg_id = ? AND typ IN ('Zahlung','Mahnung')").run(b.id);
      erinnerung(b.kunde_id, b.id, 'Mahnung', plusTage(t, zahlungsziel()), `Zahlungseingang ${b.nr} nach ${b.mahn + 1}. Erinnerung prüfen`);
    })();
    log(req, 'mahnung', b.nr);
    res.json({ mahn: b.mahn + 1 });
  });

  // --- Notizen und Erinnerungen ----------------------------------------------
  app.post('/api/notizen', (req, res) => {
    const k = Number(req.body?.kunde_id), t = String(req.body?.text || '').trim().slice(0, 5000);
    if (!t || !db.prepare('SELECT 1 FROM kunden WHERE id = ?').get(k)) throw new Fehler(400, 'Notiz unvollständig.');
    const id = db.prepare('INSERT INTO notizen (kunde_id, datum, text, user_id) VALUES (?, ?, ?, ?)').run(k, heute(), t, req.user.id).lastInsertRowid;
    res.json({ id });
  });
  app.post('/api/erinnerungen', (req, res) => {
    const k = Number(req.body?.kunde_id), t = String(req.body?.text || '').trim().slice(0, 500);
    const d = ISO.test(req.body?.faellig) ? req.body.faellig : heute();
    const typ = codes.ETYP.includes(req.body?.typ) ? req.body.typ : 'Sonstiges';
    if (!t || !db.prepare('SELECT 1 FROM kunden WHERE id = ?').get(k)) throw new Fehler(400, 'Erinnerung unvollständig.');
    res.json({ id: erinnerung(k, null, typ, d, t).lastInsertRowid });
  });
  app.patch('/api/erinnerungen/:id', (req, res) => {
    db.prepare('UPDATE erinnerungen SET erledigt = ? WHERE id = ?').run(req.body?.erledigt === false ? 0 : 1, Number(req.params.id));
    res.json({ ok: true });
  });

  // --- Firma -----------------------------------------------------------------
  app.put('/api/firma', (req, res) => {
    const neu = {};
    for (const k of Object.keys(FIRMA_STANDARD)) if (k in (req.body || {})) neu[k] = k === 'zahlungsziel' ? Math.max(1, Number(req.body[k]) || 14) : String(req.body[k]).slice(0, 200);
    db.prepare("INSERT INTO settings (key, value) VALUES ('firma', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...firma(), ...neu }));
    log(req, 'firma_aendern');
    res.json(firma());
  });

  // --- Export ----------------------------------------------------------------
  const offeneKassenrechnungen = () => db.prepare("SELECT * FROM belege WHERE typ = 'RE' AND dev = 0 AND kasse <> 'privat' ORDER BY id").all();
  const fuerHH = (b) => ({
    ...b,
    kunde: db.prepare('SELECT * FROM kunden WHERE id = ?').get(b.kunde_id),
    kv: b.kv_id ? db.prepare('SELECT * FROM belege WHERE id = ?').get(b.kv_id) : { vdat: b.vdat, vpnr: b.vpnr, bwnr: b.bwnr },
    positionen: db.prepare('SELECT * FROM positionen WHERE beleg_id = ? ORDER BY id').all(b.id),
  });

  app.get('/api/export/develtop', (req, res) => {
    const liste = offeneKassenrechnungen();
    const start = Number(db.prepare("SELECT value FROM settings WHERE key = 'scheinnr'").get()?.value || 0) + 1;
    let text;
    try { text = hh.erzeugen(liste.map(fuerHH), { startScheinnr: start }); } catch (e) {
      if (e instanceof hh.HHFehler) return res.status(422).json({ fehler: e.message, belege: liste.map((b) => b.nr) });
      throw e;
    }
    if (req.query.format === 'vorschau') return res.json({ text: liste.length ? text : '', belege: liste.map((b) => ({ id: b.id, nr: b.nr })) });
    res.set('Content-Type', 'text/plain; charset=windows-1252');
    res.set('Content-Disposition', `attachment; filename="develtop-import-${heute()}.txt"`);
    res.send(hh.alsLatin1(liste.length ? text : ''));
  });

  app.post('/api/export/develtop/uebertragen', (req, res) => {
    const ids = (req.body?.ids || []).map(Number);
    db.transaction(() => {
      const r = db.prepare("UPDATE belege SET dev = 1 WHERE id = ? AND typ = 'RE' AND dev = 0");
      let n = 0;
      for (const id of ids) n += r.run(id).changes;
      const alt = Number(db.prepare("SELECT value FROM settings WHERE key = 'scheinnr'").get()?.value || 0);
      db.prepare("INSERT INTO settings (key, value) VALUES ('scheinnr', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(alt + n));
    })();
    log(req, 'develtop_uebertragen', ids.join(','));
    res.json({ ok: true });
  });

  app.get('/api/export/kunden.csv', (req, res) => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const cols = [['nr', 'Kundennr'], ['nn', 'Nachname'], ['vn', 'Vorname'], ['geb', 'Geburtsdatum'], ['sv', 'Versicherungsnummer'],
      ['kasse', 'Kasse'], ['bl', 'Landesstelle'], ['kat', 'Kategorie'], ['hvnn', 'Zuname Versicherter'], ['hvvn', 'Vorname Versicherter'],
      ['hvsv', 'Vers.-Nr. Versicherter'], ['str', 'Straße'], ['plz', 'PLZ'], ['ort', 'Ort'], ['tel', 'Telefon'], ['email', 'E-Mail']];
    const de = (s) => (s ? s.split('-').reverse().join('.') : '');
    const zeilen = [cols.map((c) => q(c[1])).join(';'),
      ...db.prepare('SELECT * FROM kunden ORDER BY nn, vn').all().map((k) => cols.map(([f]) => q(f === 'geb' ? de(k.geb) : k[f])).join(';'))];
    log(req, 'export_kunden');
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="kunden-${heute()}.csv"`);
    res.send('\ufeff' + zeilen.join('\r\n') + '\r\n');
  });

  // --- Sicherung ----------------------------------------------------------------
  const sStatus = () => {
    const e = sicherungEinstellungen(db);
    const ziele = alleZiele(db, backupDir);
    return {
      passwortGesetzt: !!e.passwort, ziele: e.ziele, standard: backupDir,
      letzte: e.letzte || null,
      ueberZiel: ziele.map((z) => {
        const dateien = sicherung.sicherungenIn(z);
        return { ziel: z, erreichbar: fs.existsSync(z), anzahl: dateien.length, neueste: dateien.at(-1) || null, letzteOk: e.zielOk?.[z] || null };
      }),
    };
  };
  app.get('/api/sicherung', (req, res) => res.json(sStatus()));
  app.put('/api/sicherung', (req, res) => {
    const e = sicherungEinstellungen(db);
    const b = req.body || {};
    if (Array.isArray(b.ziele)) {
      e.ziele = [...new Set(b.ziele.map((z) => String(z).trim()).filter(Boolean))].slice(0, 10);
      if (e.ziele.some((z) => !path.isAbsolute(z))) throw new Fehler(400, 'Bitte vollständige Ordnerpfade angeben, z. B. E:\\Kundenakte-Sicherung oder /Volumes/SICHERUNG1/Kundenakte.');
    }
    if (b.passwort !== undefined) {
      if (String(b.passwort).length < 12) throw new Fehler(400, 'Das Sicherungspasswort braucht mindestens 12 Zeichen.');
      e.passwort = String(b.passwort);
    }
    speichereSicherung(db, e);
    log(req, 'sicherung_einstellungen');
    res.json(sStatus());
  });
  app.post('/api/sicherung/jetzt', async (req, res) => {
    const r = await sicherungAusfuehren(db, backupDir);
    log(req, 'sicherung_manuell');
    res.json({ ergebnisse: r, status: sStatus() });
  });
  app.post('/api/sicherung/pruefen', (req, res) => {
    const e = sicherungEinstellungen(db);
    if (!e.passwort) throw new Fehler(400, 'Kein Sicherungspasswort festgelegt.');
    const ergebnisse = alleZiele(db, backupDir).map((z) => {
      const neueste = sicherung.sicherungenIn(z).at(-1);
      if (!neueste) return { ziel: z, ok: false, fehler: fs.existsSync(z) ? 'Noch keine Sicherung' : 'Ordner nicht erreichbar' };
      try { return { ziel: z, datei: neueste, ...sicherung.pruefen(path.join(z, neueste), e.passwort) }; } catch (err) { return { ziel: z, datei: neueste, ok: false, fehler: err.message }; }
    });
    log(req, 'sicherung_pruefen');
    res.json({ ergebnisse });
  });

  // --- Oberfläche --------------------------------------------------------------
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

  app.use('/api', (req, res) => res.status(404).json({ fehler: 'Nicht gefunden.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof Fehler) return res.status(err.status).json({ fehler: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ fehler: 'Ungültige Daten.' });
    console.error(err);
    res.status(500).json({ fehler: 'Interner Fehler.' });
  });

  return app;
}

function sicherungEinstellungen(db) {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'sicherung'").get();
  return { ziele: [], passwort: '', ...(r ? JSON.parse(r.value) : {}) };
}
function speichereSicherung(db, e) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('sicherung', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(e));
}
const alleZiele = (db, backupDir) => [...new Set([backupDir, ...sicherungEinstellungen(db).ziele].filter(Boolean))];

// Sichert in alle erreichbaren Ziele und merkt sich pro Ziel den letzten Erfolg.
async function sicherungAusfuehren(db, backupDir, jetzt = new Date()) {
  const e = sicherungEinstellungen(db);
  if (!e.passwort) return [{ ok: false, fehler: 'Kein Sicherungspasswort festgelegt.' }];
  if (backupDir) fs.mkdirSync(backupDir, { recursive: true });
  const ergebnisse = await sicherung.erstellen(db, { ziele: alleZiele(db, backupDir), passwort: e.passwort, jetzt });
  const neu = sicherungEinstellungen(db);
  neu.zielOk = { ...(neu.zielOk || {}) };
  for (const r of ergebnisse) if (r.ok) neu.zielOk[r.ziel] = jetzt.toISOString();
  neu.letzte = { zeit: jetzt.toISOString(), ergebnisse: ergebnisse.map(({ ziel, ok, fehler, fehlt }) => ({ ziel, ok, fehler, fehlt })) };
  speichereSicherung(db, neu);
  return ergebnisse;
}

// Ist für irgendein erreichbares Ziel die letzte Sicherung älter als stunden?
function sicherungFaellig(db, backupDir, stunden = 24, jetzt = Date.now()) {
  const e = sicherungEinstellungen(db);
  if (!e.passwort) return false;
  return alleZiele(db, backupDir).some((z) => fs.existsSync(z) && (!e.zielOk?.[z] || jetzt - Date.parse(e.zielOk[z]) > stunden * 3600e3));
}

module.exports = { createApp, heute, plusTage, istLokal, sicherungAusfuehren, sicherungFaellig };
