'use strict';
const path = require('node:path');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const { SCHEMA } = require('./schema');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

module.exports = { open };
