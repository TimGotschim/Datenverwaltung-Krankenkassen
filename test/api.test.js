'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const auth = require('../src/auth');

async function setup() {
  const db = open(':memory:');
  auth.userAnlegen(db, 'tim', 'Tim', 'geheim-geheim');
  const server = createApp(db, { cookieSecure: false }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const r = await fetch(base + url, {
      method,
      headers: { cookie, 'X-Kundenakte': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, headers: r.headers };
  };
  return { db, server, call };
}

test('ohne Anmeldung kein Zugriff, falsches Passwort abgelehnt', async (t) => {
  const { server, call } = await setup();
  t.after(() => server.close());
  assert.equal((await call('GET', '/api/daten')).status, 401);
  assert.equal((await call('POST', '/api/login', { login: 'tim', passwort: 'falsch' })).status, 401);
  assert.equal((await call('GET', '/api/daten')).status, 401);
});

test('ganzer Ablauf: Kunde, KV, Bewilligung, Rechnung, Mahnung, Develtop-Export', async (t) => {
  const { server, call } = await setup();
  t.after(() => server.close());
  assert.equal((await call('POST', '/api/login', { login: 'tim', passwort: 'geheim-geheim' })).status, 200);

  // Ohne CSRF-Header keine Änderung
  assert.equal((await call('POST', '/api/produkte', { nr: 'x', name: 'x', preis: 1 }, { 'X-Kundenakte': '' })).status, 403);

  const prod = (await call('POST', '/api/produkte', { nr: '6603', name: 'Perücke Mischhaar', preis: 1000, ust: 20, monate: 12 })).data.id;

  const kunde = {
    vn: 'Sandra', nn: 'Mayr', sv: '9012280781', kasse: 'SVS-GW', bl: 'Niederösterreich',
    kat: 'erwerbstätig, arbeitslos, selbstversichert', hvvn: 'Thomas', hvnn: 'Mayr', hvsv: '9013 150379',
    str: 'Am Bach 3', plz: '3390', ort: 'Melk', tel: '0676 1',
  };
  const k = (await call('POST', '/api/kunden', kunde)).data.id;
  // Versicherungsnummer ist eindeutig
  const dup = await call('POST', '/api/kunden', { ...kunde, vn: 'Andere', hvsv: '' });
  assert.equal(dup.status, 409);
  assert.match(dup.data.fehler, /Sandra Mayr/);

  const kv = (await call('POST', '/api/belege', { typ: 'KV', kunde_id: k, datum: '2026-12-01', vdat: '2026-11-28', vpnr: '527434', positionen: [{ produkt_id: prod, menge: 1 }] })).data;
  assert.match(kv.nr, /^KV-2026-001$/);
  // Vor der Bewilligung keine Rechnung
  assert.equal((await call('POST', `/api/belege/${kv.id}/rechnung`)).status, 400);
  await call('PATCH', `/api/belege/${kv.id}`, { status: 'eingereicht' });
  let d = (await call('GET', '/api/daten')).data;
  assert.ok(d.erin.some((e) => e.typ === 'Bewilligung'));
  await call('PATCH', `/api/belege/${kv.id}`, { status: 'bewilligt', bwnr: 'B123' });
  d = (await call('GET', '/api/daten')).data;
  assert.ok(!d.erin.some((e) => e.typ === 'Bewilligung'), 'Bewilligungs-Erinnerung erledigt');

  const re = (await call('POST', `/api/belege/${kv.id}/rechnung`)).data;
  assert.match(re.nr, /^RE-\d{4}-001$/);
  assert.equal((await call('POST', `/api/belege/${kv.id}/rechnung`)).status, 409);

  // Preisänderung wirkt nicht auf bestehende Belege
  await call('PUT', `/api/produkte/${prod}`, { nr: '6603', name: 'Perücke Mischhaar', preis: 1200, ust: 20 });
  d = (await call('GET', '/api/daten')).data;
  const r = d.re[0];
  assert.equal(r.pos[0].preis, 1000);
  assert.equal(r.pct, 10);
  assert.ok(!r.bezahlt);
  assert.ok(d.erin.some((e) => e.typ === 'Zahlung' && e.b === r.id));

  await call('POST', `/api/belege/${r.id}/mahnung`);
  d = (await call('GET', '/api/daten')).data;
  assert.equal(d.re[0].mahn, 1);
  assert.ok(d.erin.some((e) => e.typ === 'Mahnung') && !d.erin.some((e) => e.typ === 'Zahlung'));

  // Develtop-Export
  const v = (await call('GET', '/api/export/develtop?format=vorschau')).data;
  assert.deepEqual(v.belege.map((b) => b.nr), [re.nr]);
  const zeilen = v.text.trimEnd().split('\r\n');
  assert.deepEqual(zeilen.map((z) => [z[0], z.length]), [['A', 228], ['V', 98], ['P', 52]]);
  assert.equal(zeilen[0].slice(1, 3), '42'); // SVS-GW Niederösterreich
  assert.equal(zeilen[0].slice(3, 4), '2'); // Niederösterreich
  assert.equal(zeilen[0].slice(4, 13), '000000001');
  assert.equal(zeilen[0].slice(23, 38).trim(), 'Thomas'); // Versicherter
  assert.equal(zeilen[0].slice(68, 78), '9013150379');
  assert.equal(zeilen[0].slice(78, 93).trim(), 'Sandra'); // Patient als Angehörige
  assert.equal(zeilen[0].slice(123, 133), '9012280781');
  assert.equal(zeilen[0].slice(195, 203), '28112026'); // Verordnungsdatum
  assert.equal(zeilen[0].slice(211, 217), '527434');
  assert.equal(zeilen[0].slice(217, 225).trim(), 'B123');
  assert.equal(zeilen[0].slice(225, 228), '001');
  assert.equal(zeilen[1].slice(17, 25), '00010000'); // Versichertenanteil netto 10 % von 1000,00
  assert.equal(zeilen[2].slice(1, 19).trim(), '6603');
  assert.equal(zeilen[2].slice(42, 50), '00100000'); // Einzelpreis netto
  assert.equal(zeilen[2].slice(50, 52), '00');

  const datei = await call('GET', '/api/export/develtop');
  assert.match(datei.headers.get('content-disposition'), /attachment/);

  await call('POST', '/api/export/develtop/uebertragen', { ids: v.belege.map((b) => b.id) });
  assert.equal((await call('GET', '/api/export/develtop?format=vorschau')).data.belege.length, 0);

  // Zahlung schließt die Mahn-Erinnerung
  await call('PATCH', `/api/belege/${r.id}`, { bezahlt: true });
  d = (await call('GET', '/api/daten')).data;
  assert.equal(d.erin.length, 0);

  // Rechnungen sind nicht löschbar
  assert.equal((await call('DELETE', `/api/belege/${r.id}`)).status, 400);

  const csv = await call('GET', '/api/export/kunden.csv');
  assert.match(csv.data, /"Mayr";"Sandra"/);

  await call('POST', '/api/logout');
  assert.equal((await call('GET', '/api/daten')).status, 401);
});

test('Export meldet fehlende Angaben statt einer falschen Datei', async (t) => {
  const { server, call } = await setup();
  t.after(() => server.close());
  await call('POST', '/api/login', { login: 'tim', passwort: 'geheim-geheim' });
  const prod = (await call('POST', '/api/produkte', { nr: '1', name: 'Tuch', preis: 20 })).data.id;
  const k = (await call('POST', '/api/kunden', { vn: 'A', nn: 'B', sv: '1234120368', kasse: 'KFA', bl: 'Tirol', plz: '6020', ort: 'Innsbruck' })).data.id;
  await call('POST', '/api/belege', { typ: 'RE', kunde_id: k, positionen: [{ produkt_id: prod, menge: 1 }] });
  const r = await call('GET', '/api/export/develtop?format=vorschau');
  assert.equal(r.status, 422);
  assert.match(r.data.fehler, /kein Versicherungsträger-Code für KFA Tirol/);
});
