'use strict';
// Sofort sichern, in alle erreichbaren Ziele:  npm run backup
// Ziele und Passwort werden in der App unter "Einstellungen" festgelegt.
const path = require('node:path');
const { open } = require('../src/db');
const { sicherungAusfuehren } = require('../src/app');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kundenakte.db');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DB_FILE), 'sicherungen');
const db = open(DB_FILE);

sicherungAusfuehren(db, BACKUP_DIR).then((ergebnisse) => {
  let fehler = false;
  for (const r of ergebnisse) {
    if (r.ok) console.log(`OK      ${r.datei}`);
    else { console.log(`FEHLT   ${r.ziel || ''}: ${r.fehler}`); if (!r.fehlt) fehler = true; }
  }
  process.exit(fehler ? 1 : 0);
}).catch((e) => { console.error(e.message); process.exit(1); });
