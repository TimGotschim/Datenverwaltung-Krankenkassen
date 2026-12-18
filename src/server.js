'use strict';
const path = require('node:path');
const { open } = require('./db');
const { createApp } = require('./app');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kundenakte.db');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
// Hinter HTTPS (Reverse Proxy) muss das Cookie "Secure" sein. Nur für den lokalen Test ohne HTTPS abschalten.
const cookieSecure = process.env.COOKIE_SECURE !== 'false';

const db = open(DB_FILE);
const app = createApp(db, { cookieSecure });
app.listen(PORT, HOST, () => {
  console.log(`Kundenakte läuft auf http://${HOST}:${PORT} (Datenbank: ${DB_FILE})`);
  if (!db.prepare('SELECT 1 FROM users').get()) console.log('Noch kein Benutzer angelegt: npm run user:add');
});
