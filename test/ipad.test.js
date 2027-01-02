'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync, strToU8 } = require('fflate');
const initSqlJs = require('sql.js');
const { Tresor } = require('../ipad/tresor');
const liste = require('../ipad/kundenliste');
const sicherung = require('../src/sicherung');
const { open } = require('../src/db');

const PW = 'ein-langes-passwort';
const KUNDE = { vn: 'Jörg', nn: 'Müller', sv: '1234120368', kasse: 'ÖGK', bl: 'Niederösterreich', plz: '3100', ort: 'St. Pölten', str: 'Weg 1' };
function ablage() {
  let s = null;
  return {
    voll: false, async lesen() { return s; },
    async schreiben(daten, rev) { if (this.voll) throw new Error('Speichern fehlgeschlagen.'); if ((s?.rev || 0) !== rev) throw new Error('Konflikt'); s = { rev: rev + 1, daten }; return s.rev; },
  };
}
const neu = async (a = ablage()) => ({ a, t: new Tresor(await initSqlJs(), a) });
const ok = async (t, ...a) => { const r = await t.anfrage(...a); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

test('iPad: Ablauf bis zur Develtop-Datei, Daten nur verschlüsselt gespeichert, Entsperren', async () => {
  const { t, a } = await neu();
  await assert.rejects(t.einrichten('Tim', 'kurz'), /12 Zeichen/);
  await t.einrichten('Tim', PW);
  const k = (await ok(t, 'POST', '/api/kunden', KUNDE)).id;
  assert.equal((await t.anfrage('POST', '/api/kunden', KUNDE)).status, 409);
  const p = (await ok(t, 'POST', '/api/produkte', { nr: '6603', name: 'Perücke', preis: 1000 })).id;
  const kv = await ok(t, 'POST', '/api/belege', { typ: 'KV', kunde_id: k, positionen: [{ produkt_id: p, menge: 1 }] });
  await ok(t, 'PATCH', `/api/belege/${kv.id}`, { status: 'eingereicht' });
  await ok(t, 'PATCH', `/api/belege/${kv.id}`, { status: 'bewilligt' });
  const re = await ok(t, 'POST', `/api/belege/${kv.id}/rechnung`);
  const datei = await t.anfrage('GET', '/api/export/develtop');
  assert.match(datei.headers['content-disposition'], /develtop-import-.*\.txt/);
  const text = Buffer.from(datei.body).toString('latin1');
  assert.deepEqual(text.trimEnd().split('\r\n').map((z) => z.length), [228, 98, 52]);
  assert.match(text, /Müller/);

  // Löschen eines KV nimmt die Positionen mit (foreign_keys bleibt nach dem Speichern an)
  const kv2 = await ok(t, 'POST', '/api/belege', { typ: 'KV', kunde_id: k, positionen: [{ produkt_id: p, menge: 1 }] });
  await ok(t, 'DELETE', `/api/belege/${kv2.id}`);
  assert.equal(t.db.prepare('SELECT COUNT(*) n FROM positionen WHERE beleg_id = ?').get(kv2.id).n, 0);

  assert.ok(!Buffer.from((await a.lesen()).daten).includes('Müller'));
  await t.sperren();
  assert.equal((await t.anfrage('GET', '/api/daten')).status, 401);
  await assert.rejects(t.entsperren('falsch-falsch-falsch'), /Passwort falsch/);
  await t.entsperren(PW);
  const d = await ok(t, 'GET', '/api/daten');
  assert.equal(d.re[0].nr, re.nr);
  assert.equal(d.ich.name, 'Tim');
});

test('iPad: geht das Speichern schief, gilt die Eingabe nicht', async () => {
  const { t, a } = await neu();
  await t.einrichten('Tim', PW);
  a.voll = true;
  assert.equal((await t.anfrage('POST', '/api/kunden', KUNDE)).status, 507);
  a.voll = false;
  assert.equal((await ok(t, 'GET', '/api/daten')).kunden.length, 0);
  await ok(t, 'POST', '/api/kunden', KUNDE);
});

test('iPad: zweites Fenster überschreibt keine neueren Daten', async () => {
  const { t, a } = await neu();
  await t.einrichten('Tim', PW);
  const { t: t2 } = await neu(a);
  await t2.entsperren(PW);
  await ok(t, 'POST', '/api/kunden', KUNDE);
  assert.equal((await t2.anfrage('POST', '/api/kunden', { ...KUNDE, sv: '9012280781' })).status, 507);
});

test('Sicherungen wandern zwischen Haupt-PC und iPad in beide Richtungen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ka-ipad-'));
  const db = open(path.join(dir, 'pc.db')); // echte Datei, also WAL-Modus wie am Haupt-PC
  db.prepare("INSERT INTO kunden (nr, vn, nn, sv) VALUES ('K1001', 'Maria', 'Huber', '1234 120368')").run();
  db.prepare("INSERT INTO settings (key, value) VALUES ('sicherung', ?)").run(JSON.stringify({ ziele: ['E:\\x'], passwort: PW }));
  const [r] = await sicherung.erstellen(db, { ziele: [dir], passwort: PW });
  db.close();
  const { t } = await neu();
  await assert.rejects(t.wiederherstellen(new Uint8Array(fs.readFileSync(r.datei)), 'falsch-falsch-falsch', 'Tim'), /Passwort falsch/);
  assert.deepEqual(await t.wiederherstellen(new Uint8Array(fs.readFileSync(r.datei)), PW, 'Tim'), { kunden: 1, belege: 0 });
  await ok(t, 'POST', '/api/kunden', { ...KUNDE, sv: '9012280781' });
  await t.passwortAendern(PW, 'noch-ein-langes-passwort');

  const s = await t.sicherung();
  assert.match(s.name, /^kundenakte-\d{4}-\d\d-\d\d-\d{6}\.kabak$/);
  const datei = path.join(dir, s.name);
  fs.writeFileSync(datei, s.daten);
  assert.deepEqual(sicherung.pruefen(datei, 'noch-ein-langes-passwort'), { ok: true, kunden: 2, belege: 0 });
});

test('Kundenliste: CSV mit Umlauten, Zuordnung, nichts überschreiben', async () => {
  const csv = 'Zuname;Vorname;Vers. Nr.;Geb.Datum;Versicherung;Strasse;PLZ;Ort\r\nMüller;Jörg;1234 120368;12.03.1968;ÖGK Wien;"Weg 1; Top 2";1010;Wien\r\nHuber;Eva;9012280781;;SVS;;;\r\nOhne;Nummer;;;ÖGK Tirol;;;\r\n';
  const d = liste.lesen(new Uint8Array(Buffer.from(csv, 'latin1')));
  assert.deepEqual(d.spalten.map((s) => s.feld), ['nn', 'vn', 'sv', 'geb', 'kasse', 'str', 'plz', 'ort']);
  const zeilen = liste.umwandeln(d, d.spalten.map((s) => s.feld));
  const { t } = await neu();
  await t.einrichten('Tim', PW);
  await ok(t, 'POST', '/api/kunden', { ...KUNDE, str: 'Alte Gasse 5', tel: '' });
  const r = await ok(t, 'POST', '/api/kunden/import', { zeilen });
  assert.deepEqual([r.neu, r.ergaenzt, r.unveraendert], [1, 1, 0]);
  assert.match(r.fehler[0].text, /Versicherungsnummer/);
  assert.match(r.hinweise[0].text, /SVS als Gewerbe/);
  const k = (await ok(t, 'GET', '/api/daten')).kunden.find((x) => x.sv === '1234 120368');
  assert.equal(k.str, 'Alte Gasse 5');
  assert.equal(k.geb, '1968-03-12');
  assert.equal((await ok(t, 'POST', '/api/kunden/import', { zeilen })).unveraendert, 2);
});

test('Kundenliste: Excel mit Titelzeile, Excel-Datum und leeren Zellen', () => {
  const xlsx = zipSync({
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Kunden &amp; Patienten</t></si><si><t>Name</t></si><si><t>Versicherungsnummer</t></si><si><t>Geburtsdatum</t></si><si><r><t>Mayr </t></r><r><t>Sandra</t></r></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c><c r="D2" t="s"><v>3</v></c></row><row r="3"><c r="A3" t="s"><v>4</v></c><c r="B3"><v>9012280781</v></c><c r="C3"/><c r="D3" s="1"><v>29795</v></c></row></sheetData></worksheet>'),
  });
  const d = liste.lesen(xlsx);
  const [z] = liste.umwandeln(d, d.spalten.map((s) => s.feld));
  assert.deepEqual([z.nn, z.vn, z.sv, z.geb], ['Mayr', 'Sandra', '9012280781', '1981-07-28']);
  assert.throws(() => liste.lesen(new Uint8Array([0xd0, 0xcf, 1, 2])), /\.xls/);
});

test('Kassen und Landesstellen erkennen', () => {
  const f = (a, b) => { const r = liste.kasse(a, b); return [r.kasse, r.bl, r.hinweise.length]; };
  assert.deepEqual(f('ÖGK Oberösterreich'), ['ÖGK', 'Oberösterreich', 0]);
  assert.deepEqual(f('Österreichische Gesundheitskasse', 'Tirol'), ['ÖGK', 'Tirol', 0]);
  assert.deepEqual(f('SVS-LW'), ['SVS-LW', 'Niederösterreich', 0]);
  assert.deepEqual(f('BVAEB'), ['BVAEB', 'Niederösterreich', 0]);
  assert.deepEqual(f('KFA Wien'), ['KFA', 'Wien', 0]);
  assert.equal(f('ÖGK')[2], 1);
  assert.equal(f('Merkur')[2], 2);
});
