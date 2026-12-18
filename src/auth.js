'use strict';
const crypto = require('node:crypto');

const SESSION_TAGE = 14;

function hashPasswort(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

function pruefePasswort(pw, gespeichert) {
  const [algo, salt, key] = String(gespeichert).split('$');
  if (algo !== 'scrypt' || !salt || !key) return false;
  const soll = Buffer.from(key, 'base64');
  const ist = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), soll.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(soll, ist);
}

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function sessionErstellen(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha(token), userId, Date.now() + SESSION_TAGE * 864e5);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  return token;
}

function sessionUser(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.login, u.name FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha(token), Date.now()) || null;
}

function sessionLoeschen(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

function userAnlegen(db, login, name, pw) {
  if (!pw || pw.length < 10) throw new Error('Passwort muss mindestens 10 Zeichen haben');
  return db.prepare('INSERT INTO users (login, name, hash) VALUES (?, ?, ?)').run(login, name, hashPasswort(pw)).lastInsertRowid;
}

module.exports = { hashPasswort, pruefePasswort, sessionErstellen, sessionUser, sessionLoeschen, userAnlegen, SESSION_TAGE };
