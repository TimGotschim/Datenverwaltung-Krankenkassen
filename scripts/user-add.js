'use strict';
// Benutzer anlegen oder Passwort neu setzen:  npm run user:add -- <login> "<Name>"
const path = require('node:path');
const readline = require('node:readline');
const { open } = require('../src/db');
const auth = require('../src/auth');

const [login, name] = process.argv.slice(2);
if (!login) {
  console.error('Aufruf: npm run user:add -- <login> "<Anzeigename>"');
  process.exit(1);
}
const db = open(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'kundenakte.db'));

const frage = (text) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl.stdoutMuted = true;
  rl._writeToOutput = (s) => { if (!rl.stdoutMuted || s.includes(text)) rl.output.write(s); };
  rl.question(text, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
});

(async () => {
  const pw = process.env.KA_PASSWORT || await frage('Passwort (mind. 10 Zeichen): ');
  const vorhanden = db.prepare('SELECT id FROM users WHERE login = ?').get(login);
  try {
    if (vorhanden) {
      if (pw.length < 10) throw new Error('Passwort muss mindestens 10 Zeichen haben');
      db.prepare('UPDATE users SET hash = ? WHERE id = ?').run(auth.hashPasswort(pw), vorhanden.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(vorhanden.id);
      console.log(`Passwort für ${login} neu gesetzt.`);
    } else {
      auth.userAnlegen(db, login, name || login, pw);
      console.log(`Benutzer ${login} angelegt.`);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
})();
