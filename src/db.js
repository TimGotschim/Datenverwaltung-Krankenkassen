'use strict';
const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kunden (
  id INTEGER PRIMARY KEY,
  nr TEXT NOT NULL UNIQUE,
  vn TEXT NOT NULL,
  nn TEXT NOT NULL,
  geb TEXT,
  sv TEXT NOT NULL DEFAULT '',
  tel TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  str TEXT NOT NULL DEFAULT '',
  plz TEXT NOT NULL DEFAULT '',
  ort TEXT NOT NULL DEFAULT '',
  kasse TEXT NOT NULL DEFAULT 'ÖGK',
  bl TEXT NOT NULL DEFAULT 'Niederösterreich',
  kat TEXT NOT NULL DEFAULT 'erwerbstätig, arbeitslos, selbstversichert',
  hvvn TEXT NOT NULL DEFAULT '',
  hvnn TEXT NOT NULL DEFAULT '',
  hvsv TEXT NOT NULL DEFAULT '',
  diag TEXT NOT NULL DEFAULT '',
  kopf TEXT NOT NULL DEFAULT '',
  farbe TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS kunden_sv ON kunden(sv) WHERE sv <> '';
CREATE TABLE IF NOT EXISTS produkte (
  id INTEGER PRIMARY KEY,
  nr TEXT NOT NULL,
  name TEXT NOT NULL,
  kat TEXT NOT NULL DEFAULT 'Perücke',
  preis_cent INTEGER NOT NULL,
  ust INTEGER NOT NULL DEFAULT 20,
  monate INTEGER NOT NULL DEFAULT 0,
  vart TEXT NOT NULL DEFAULT '00',
  aktiv INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS belege (
  id INTEGER PRIMARY KEY,
  typ TEXT NOT NULL CHECK (typ IN ('KV','RE')),
  nr TEXT NOT NULL UNIQUE,
  kunde_id INTEGER NOT NULL REFERENCES kunden(id),
  datum TEXT NOT NULL,
  kasse TEXT NOT NULL,
  pct INTEGER NOT NULL DEFAULT 0,
  -- Verordnung (KV)
  vdat TEXT NOT NULL DEFAULT '',
  verord TEXT NOT NULL DEFAULT '',
  arzt TEXT NOT NULL DEFAULT '',
  vpnr TEXT NOT NULL DEFAULT '',
  bwnr TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Entwurf',
  eing TEXT NOT NULL DEFAULT '',
  bew TEXT NOT NULL DEFAULT '',
  -- Rechnung
  kv_id INTEGER REFERENCES belege(id),
  ldat TEXT NOT NULL DEFAULT '',
  bezahlt INTEGER NOT NULL DEFAULT 0,
  bezahlt_am TEXT NOT NULL DEFAULT '',
  dev INTEGER NOT NULL DEFAULT 0,
  mahn INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS positionen (
  id INTEGER PRIMARY KEY,
  beleg_id INTEGER NOT NULL REFERENCES belege(id) ON DELETE CASCADE,
  produkt_id INTEGER REFERENCES produkte(id),
  nr TEXT NOT NULL,
  name TEXT NOT NULL,
  menge INTEGER NOT NULL,
  preis_cent INTEGER NOT NULL,
  ust INTEGER NOT NULL,
  vart TEXT NOT NULL DEFAULT '00'
);
CREATE TABLE IF NOT EXISTS notizen (
  id INTEGER PRIMARY KEY,
  kunde_id INTEGER NOT NULL REFERENCES kunden(id) ON DELETE CASCADE,
  datum TEXT NOT NULL,
  text TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS erinnerungen (
  id INTEGER PRIMARY KEY,
  kunde_id INTEGER NOT NULL REFERENCES kunden(id) ON DELETE CASCADE,
  beleg_id INTEGER REFERENCES belege(id) ON DELETE SET NULL,
  typ TEXT NOT NULL DEFAULT 'Sonstiges',
  faellig TEXT NOT NULL,
  text TEXT NOT NULL,
  erledigt INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS protokoll (
  id INTEGER PRIMARY KEY,
  zeit TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER,
  aktion TEXT NOT NULL,
  objekt TEXT NOT NULL DEFAULT ''
);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

module.exports = { open };
