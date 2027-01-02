'use strict';
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const auth = require('./auth');
const { regeln, Fehler, protokollieren, heute, plusTage, sicherungEinstellungen, speichereSicherung } = require('./regeln');
const sicherung = require('./sicherung');
const net = require('node:net');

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

  const log = (req, aktion, objekt) => protokollieren(db, req, aktion, objekt);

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

  regeln(app, db);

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
