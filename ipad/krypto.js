'use strict';
// Dasselbe Dateiformat wie src/sicherung.js (.kabak), aber mit den Mitteln des Browsers:
// "KAB1" | Salz (16) | IV (12) | AES-256-GCM(Datenbank) | Auth-Tag (16), Schlüssel per scrypt.
const { scryptAsync } = require('@noble/hashes/scrypt.js');

const MAGIC = [0x4b, 0x41, 0x42, 0x31];
const zufall = (n) => crypto.getRandomValues(new Uint8Array(n));

async function schluessel(passwort, salz = zufall(16)) {
  const roh = await scryptAsync(new TextEncoder().encode(passwort), salz, { N: 32768, r: 8, p: 1, dkLen: 32 });
  return { salz, key: await crypto.subtle.importKey('raw', roh, 'AES-GCM', false, ['encrypt', 'decrypt']) };
}

async function verschluesseln(daten, { salz, key }) {
  const iv = zufall(12);
  const inhalt = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, daten));
  const aus = new Uint8Array(32 + inhalt.length);
  aus.set(MAGIC, 0); aus.set(salz, 4); aus.set(iv, 20); aus.set(inhalt, 32);
  return aus;
}

// Liefert die Datenbank und den Schlüssel, damit spätere Speicherungen kein scrypt mehr brauchen.
async function entschluesseln(datei, passwort) {
  if (datei.length < 48 || MAGIC.some((b, i) => datei[i] !== b)) throw new Error('Das ist keine Kundenakte-Sicherung (.kabak).');
  const s = await schluessel(passwort, datei.slice(4, 20));
  try {
    return { schluessel: s, daten: new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: datei.slice(20, 32) }, s.key, datei.slice(32))) };
  } catch { throw new Error('Passwort falsch oder Datei beschädigt.'); }
}

module.exports = { schluessel, verschluesseln, entschluesseln };
