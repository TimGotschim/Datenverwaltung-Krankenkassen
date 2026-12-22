'use strict';
// Sicherung zurückspielen:  npm run restore -- <Datei.kabak>
// Die App vorher beenden. Die bisherige Datenbank wird nicht gelöscht, sondern umbenannt.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const sicherung = require('../src/sicherung');

const datei = process.argv[2];
if (!datei) {
  console.error('Aufruf: npm run restore -- <Pfad zur Sicherung .kabak>');
  process.exit(1);
}
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kundenakte.db');

const frage = (text) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes(text)) rl.output.write(s); };
  rl.question(text, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
});

(async () => {
  const pw = process.env.KA_SICHERUNG_PASSWORT || await frage('Sicherungspasswort: ');
  const pruef = sicherung.pruefen(datei, pw);
  if (!pruef.ok) throw new Error('Die Datenbank in der Sicherung ist beschädigt.');
  console.log(`Sicherung in Ordnung: ${pruef.kunden} Kunden, ${pruef.belege} KVs und Rechnungen.`);
  const roh = sicherung.entschluesseln(fs.readFileSync(datei), pw);
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    const alt = `${DB_FILE}.vor-wiederherstellung-${Date.now()}`;
    fs.renameSync(DB_FILE, alt);
    for (const x of ['-wal', '-shm']) if (fs.existsSync(DB_FILE + x)) fs.renameSync(DB_FILE + x, alt + x);
    console.log(`Bisherige Datenbank aufgehoben als: ${alt}`);
  }
  fs.writeFileSync(DB_FILE, roh);
  console.log(`Wiederhergestellt: ${DB_FILE}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
