'use strict';
// Sicherung der Datenbank im laufenden Betrieb:  npm run backup [Zielordner]
// Behält die letzten 30 Sicherungen.
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('../src/db');

const ziel = process.argv[2] || process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
const db = open(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kundenakte.db'));
fs.mkdirSync(ziel, { recursive: true });
const stempel = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const datei = path.join(ziel, `kundenakte-${stempel}.db`);

db.backup(datei).then(() => {
  console.log(`Sicherung erstellt: ${datei}`);
  const alle = fs.readdirSync(ziel).filter((f) => /^kundenakte-.*\.db$/.test(f)).sort();
  for (const f of alle.slice(0, Math.max(0, alle.length - 30))) fs.unlinkSync(path.join(ziel, f));
}).catch((e) => { console.error(e); process.exit(1); });
