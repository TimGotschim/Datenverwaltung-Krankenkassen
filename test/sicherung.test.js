'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../src/db');
const sicherung = require('../src/sicherung');
const { istLokal, sicherungAusfuehren, sicherungFaellig, createApp } = require('../src/app');

const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ka-test-'));
const PW = 'ein-langes-passwort';

function dbMitKunde() {
  const db = open(':memory:');
  db.prepare("INSERT INTO kunden (nr, vn, nn, sv) VALUES ('K1001', 'Maria', 'Huber', '1234 120368')").run();
  return db;
}

test('verschlüsseln und entschlüsseln, falsches Passwort scheitert', () => {
  const daten = Buffer.from('Gesundheitsdaten');
  const v = sicherung.verschluesseln(daten, PW);
  assert.ok(!v.includes(daten), 'Klartext darf nicht in der Datei stehen');
  assert.deepEqual(sicherung.entschluesseln(v, PW), daten);
  assert.throws(() => sicherung.entschluesseln(v, 'falsch-falsch-falsch'), /Falsches Passwort/);
  v[40] ^= 1; // manipuliert
  assert.throws(() => sicherung.entschluesseln(v, PW), /beschädigt/);
});

test('Sicherung in erreichbare Ordner, fehlende USB-Platte wird übersprungen, Prüfung liest sie', async () => {
  const db = dbMitKunde();
  const lokal = path.join(tmpdir(), 'sicherungen');
  const usb = tmpdir();
  const fehlt = path.join(tmpdir(), 'nicht-da', 'Kundenakte');
  db.prepare("INSERT INTO settings (key, value) VALUES ('sicherung', ?)").run(JSON.stringify({ ziele: [usb, fehlt], passwort: PW }));

  assert.equal(sicherungFaellig(db, lokal), true);
  const r = await sicherungAusfuehren(db, lokal);
  assert.deepEqual(r.map((x) => x.ok), [true, true, false]);
  assert.equal(r[2].fehlt, true);
  assert.ok(!fs.existsSync(fehlt), 'fehlender Ordner wird nicht angelegt');
  assert.equal(sicherungFaellig(db, lokal), false);

  const datei = path.join(usb, sicherung.sicherungenIn(usb)[0]);
  assert.ok(!fs.readFileSync(datei).includes('Huber'), 'Sicherung ist verschlüsselt');
  assert.deepEqual(sicherung.pruefen(datei, PW), { ok: true, kunden: 1, belege: 0 });

  // Platte wird angesteckt: dann ist wieder eine Sicherung fällig
  fs.mkdirSync(fehlt, { recursive: true });
  assert.equal(sicherungFaellig(db, lokal), true);
});

test('es bleiben höchstens 30 Sicherungen pro Ordner', async () => {
  const db = dbMitKunde();
  const ziel = tmpdir();
  for (let i = 0; i < 33; i++) await sicherung.erstellen(db, { ziele: [ziel], passwort: PW, jetzt: new Date(2026, 0, 1, 0, 0, i) });
  const alle = sicherung.sicherungenIn(ziel);
  assert.equal(alle.length, 30);
  assert.match(alle[0], /000003\.kabak$/);
});

test('ohne Passwort keine Sicherung', async () => {
  const db = dbMitKunde();
  assert.equal(sicherungFaellig(db, tmpdir()), false);
  const r = await sicherungAusfuehren(db, tmpdir());
  assert.equal(r[0].ok, false);
});

test('nur Geräte aus dem lokalen Netz', async (t) => {
  for (const ip of ['127.0.0.1', '::1', '192.168.1.20', '10.0.0.5', '172.20.1.1', '::ffff:192.168.0.7', 'fe80::1']) assert.ok(istLokal(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:1.2.3.4', '2001:db8::1', undefined]) assert.ok(!istLokal(ip), String(ip));
  // Die App selbst antwortet über 127.0.0.1
  const server = createApp(open(':memory:')).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/daten`);
  assert.equal(r.status, 401);
});
