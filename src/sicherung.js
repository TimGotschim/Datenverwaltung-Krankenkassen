'use strict';
// Verschlüsselte Sicherungen der Datenbank.
// Dateiformat .kabak: "KAB1" | Salz (16) | IV (12) | verschlüsselte Datenbank | Auth-Tag (16)
// Schlüssel: scrypt(Passwort, Salz), Verschlüsselung: AES-256-GCM.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const MAGIC = Buffer.from('KAB1');
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const BEHALTEN = 30;
const ENDUNG = '.kabak';

function verschluesseln(daten, passwort) {
  const salz = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passwort, salz, 32, SCRYPT);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const inhalt = Buffer.concat([c.update(daten), c.final()]);
  return Buffer.concat([MAGIC, salz, iv, inhalt, c.getAuthTag()]);
}

function entschluesseln(datei, passwort) {
  if (datei.length < 48 || !datei.subarray(0, 4).equals(MAGIC)) throw new Error('Keine Kundenakte-Sicherung.');
  const salz = datei.subarray(4, 20), iv = datei.subarray(20, 32);
  const tag = datei.subarray(datei.length - 16), inhalt = datei.subarray(32, datei.length - 16);
  const key = crypto.scryptSync(passwort, salz, 32, SCRYPT);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(inhalt), d.final()]);
  } catch {
    throw new Error('Falsches Passwort oder beschädigte Sicherung.');
  }
}

const stempel = (d = new Date()) => {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
};

function sicherungenIn(ziel) {
  try {
    return fs.readdirSync(ziel).filter((f) => f.startsWith('kundenakte-') && f.endsWith(ENDUNG)).sort();
  } catch {
    return [];
  }
}

// Schreibt die Sicherung in jedes erreichbare Ziel. Ein Ziel gilt nur als erreichbar,
// wenn sein Ordner schon existiert: so landet nichts auf C:, wenn die USB-Platte fehlt.
async function erstellen(db, { ziele, passwort, jetzt = new Date() }) {
  if (!passwort) throw new Error('Kein Sicherungspasswort festgelegt.');
  const tmp = path.join(os.tmpdir(), `kundenakte-${process.pid}-${crypto.randomBytes(4).toString('hex')}.db`);
  await db.backup(tmp);
  let roh;
  try {
    roh = fs.readFileSync(tmp);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  const verschl = verschluesseln(roh, passwort);
  const name = `kundenakte-${stempel(jetzt)}${ENDUNG}`;
  return ziele.map((ziel) => {
    if (!fs.existsSync(ziel) || !fs.statSync(ziel).isDirectory()) return { ziel, ok: false, fehlt: true, fehler: 'Ordner nicht erreichbar (Festplatte nicht angesteckt?)' };
    try {
      const datei = path.join(ziel, name);
      fs.writeFileSync(datei + '.tmp', verschl);
      fs.renameSync(datei + '.tmp', datei);
      const alle = sicherungenIn(ziel);
      for (const f of alle.slice(0, Math.max(0, alle.length - BEHALTEN))) fs.rmSync(path.join(ziel, f), { force: true });
      return { ziel, ok: true, datei, groesse: verschl.length };
    } catch (e) {
      return { ziel, ok: false, fehler: e.message };
    }
  });
}

// Entschlüsselt eine Sicherung probeweise und prüft die Datenbank darin.
function pruefen(datei, passwort) {
  const roh = entschluesseln(fs.readFileSync(datei), passwort);
  const tmp = path.join(os.tmpdir(), `kundenakte-pruef-${crypto.randomBytes(4).toString('hex')}.db`);
  fs.writeFileSync(tmp, roh);
  try {
    const t = new Database(tmp, { readonly: true });
    try {
      const ok = t.pragma('integrity_check', { simple: true }) === 'ok';
      const zahl = (tab) => t.prepare(`SELECT COUNT(*) n FROM ${tab}`).get().n;
      return { ok, kunden: zahl('kunden'), belege: zahl('belege') };
    } finally {
      t.close();
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

module.exports = { verschluesseln, entschluesseln, erstellen, pruefen, sicherungenIn, ENDUNG, BEHALTEN };
