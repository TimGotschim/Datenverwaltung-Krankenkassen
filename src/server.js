'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { open } = require('./db');
const { createApp, sicherungAusfuehren, sicherungFaellig } = require('./app');

const BASIS = path.join(__dirname, '..');
const DB_FILE = process.env.DB_FILE || path.join(BASIS, 'data', 'kundenakte.db');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DB_FILE), 'sicherungen');
const PORT = Number(process.env.PORT || 3000);
// Standard: nur auf diesem PC. Mit NETZWERK=1 auch für die anderen Geräte im Geschäft.
const HOST = process.env.HOST || (process.env.NETZWERK === '1' ? '0.0.0.0' : '127.0.0.1');
const TLS_CERT = process.env.TLS_CERT, TLS_KEY = process.env.TLS_KEY;

const db = open(DB_FILE);
const app = createApp(db, { nurLokal: process.env.NUR_LOKAL !== 'false', backupDir: BACKUP_DIR });
const server = TLS_CERT && TLS_KEY
  ? https.createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, app)
  : http.createServer(app);

server.listen(PORT, HOST, () => {
  const proto = TLS_CERT ? 'https' : 'http';
  console.log(`Kundenakte läuft. Datenbank: ${DB_FILE}`);
  console.log(`  Auf diesem PC:       ${proto}://127.0.0.1:${PORT}`);
  if (HOST === '0.0.0.0') {
    for (const liste of Object.values(os.networkInterfaces())) {
      for (const a of liste || []) if (a.family === 'IPv4' && !a.internal) console.log(`  Von anderen Geräten: ${proto}://${a.address}:${PORT}`);
    }
  }
  if (!db.prepare('SELECT 1 FROM users').get()) console.log('Noch kein Benutzer angelegt. Siehe README: "Benutzer anlegen".');
  console.log('Dieses Fenster offen lassen, solange mit der App gearbeitet wird.');
});

// Automatische Sicherung: stündlich prüfen, ob für ein erreichbares Ziel die letzte
// Sicherung älter als 24 Stunden ist. Eine angesteckte USB-Platte wird so spätestens
// nach einer Stunde mitgesichert.
let laeuft = false;
async function sichernWennFaellig() {
  if (laeuft || !sicherungFaellig(db, BACKUP_DIR)) return;
  laeuft = true;
  try {
    for (const r of await sicherungAusfuehren(db, BACKUP_DIR)) {
      if (r.ok) console.log(`Sicherung erstellt: ${r.datei}`);
      else if (!r.fehlt) console.error(`Sicherung fehlgeschlagen (${r.ziel || ''}): ${r.fehler}`);
    }
  } catch (e) {
    console.error('Sicherung fehlgeschlagen:', e.message);
  } finally {
    laeuft = false;
  }
}
setTimeout(sichernWennFaellig, 30e3);
setInterval(sichernWennFaellig, 60 * 60e3);

// Beim Beenden noch einmal sichern, wenn fällig.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    server.close();
    await sichernWennFaellig().catch(() => {});
    db.close();
    process.exit(0);
  });
}
