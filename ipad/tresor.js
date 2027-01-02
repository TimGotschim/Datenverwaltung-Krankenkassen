'use strict';
// Die Kundenakte am iPad: Datenbank im Arbeitsspeicher, nach jeder Änderung verschlüsselt gespeichert.
// speicher: { lesen() -> { rev, daten } | null, schreiben(daten, erwarteteRev) -> neue rev }
const { oeffnen } = require('./sqlite');
const { miniApp } = require('./mini-app');
const krypto = require('./krypto');
const { regeln, heute } = require('../src/regeln');

const MIN_PASSWORT = 12;

class Tresor {
  constructor(SQL, speicher) { this.SQL = SQL; this.speicher = speicher; this.reihe = Promise.resolve(); this.zu(); }

  zu() { this.db?.schliessen(); this.db = this.app = this.key = this.user = null; this.rev = 0; }

  // Alles nacheinander, damit sich zwei schnelle Eingaben nicht überholen.
  nacheinander(fn) { const p = this.reihe.then(fn); this.reihe = p.catch(() => {}); return p; }

  vorhanden() { return this.speicher.lesen().then((s) => !!s); }
  get offen() { return !!this.db; }

  oeffne(bytes) {
    const db = oeffnen(this.SQL, bytes);
    this.db?.schliessen();
    this.db = db;
    this.app = miniApp();
    regeln(this.app, db);
    this.user = db.prepare("SELECT id, login, name FROM users WHERE login = 'ipad'").get() || null;
  }

  benutzer(name) {
    // Der Hash 'ipad' passt zu keinem Passwort: am Haupt-PC kann sich dieser Benutzer nicht anmelden.
    this.db.prepare("INSERT INTO users (login, name, hash) VALUES ('ipad', ?, 'ipad') ON CONFLICT(login) DO UPDATE SET name = excluded.name").run(name);
    this.user = this.db.prepare("SELECT id, login, name FROM users WHERE login = 'ipad'").get();
  }

  async speichern() { this.rev = await this.speicher.schreiben(await krypto.verschluesseln(this.db.bytes(), this.key), this.rev); }

  einrichten(name, passwort) {
    return this.nacheinander(async () => {
      if (String(passwort).length < MIN_PASSWORT) throw new Error(`Das Passwort braucht mindestens ${MIN_PASSWORT} Zeichen.`);
      if (await this.vorhanden()) throw new Error('Auf diesem iPad gibt es schon eine Kundenakte.');
      try {
        this.key = await krypto.schluessel(passwort);
        this.oeffne(null);
        this.benutzer(String(name || '').trim() || 'iPad');
        await this.speichern();
      } catch (e) { this.zu(); throw e; }
    });
  }

  entsperren(passwort) {
    return this.nacheinander(async () => {
      const s = await this.speicher.lesen();
      if (!s) throw new Error('Auf diesem iPad gibt es noch keine Kundenakte.');
      let r;
      try { r = await krypto.entschluesseln(s.daten, passwort); } catch { throw new Error('Passwort falsch.'); }
      this.oeffne(r.daten);
      this.key = r.schluessel; this.rev = s.rev;
      if (!this.user) this.benutzer('iPad');
    });
  }

  // Ersetzt den ganzen Stand durch eine Sicherung (vom iPad oder vom Haupt-PC).
  wiederherstellen(datei, passwort, name) {
    return this.nacheinander(async () => {
      const r = await krypto.entschluesseln(datei, passwort);
      oeffnen(this.SQL, r.daten).schliessen(); // erst prüfen, dann ersetzen
      const rev = (await this.speicher.lesen())?.rev || 0;
      try {
        this.oeffne(r.daten);
        if (name || !this.user) this.benutzer(String(name || '').trim() || 'iPad');
        this.db.prepare("DELETE FROM settings WHERE key = 'sicherung'").run(); // Ordner und Passwort des Haupt-PCs
        this.db.prepare('DELETE FROM sessions').run();
        this.key = r.schluessel; this.rev = rev;
        await this.speichern();
      } catch (e) { this.zu(); throw e; }
      const zahl = (t) => this.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
      return { kunden: zahl('kunden'), belege: zahl('belege') };
    });
  }

  passwortAendern(alt, neu) {
    return this.nacheinander(async () => {
      if (String(neu).length < MIN_PASSWORT) throw new Error(`Das Passwort braucht mindestens ${MIN_PASSWORT} Zeichen.`);
      const s = await this.speicher.lesen();
      try { await krypto.entschluesseln(s.daten, alt); } catch { throw new Error('Das bisherige Passwort ist falsch.'); }
      const vorher = this.key;
      this.key = await krypto.schluessel(neu);
      try { await this.speichern(); } catch (e) { this.key = vorher; throw e; }
    });
  }

  sperren() { return this.nacheinander(() => this.zu()); }

  anfrage(method, url, body) {
    return this.nacheinander(async () => {
      if (!this.db) return { status: 401, headers: {}, body: { fehler: 'Gesperrt.' } };
      const vorher = method === 'GET' ? null : this.db.bytes();
      const r = this.app.anfrage(method, url, body, this.user);
      if (method === 'GET') {
        if (url === '/api/daten' && r.status === 200) r.body.sicherung = { passwortGesetzt: true, letzteOk: this.letzteSicherung() };
      } else if (r.status < 400) {
        // Erst wenn der neue Stand gespeichert ist, gilt die Eingabe. Sonst zurück auf den alten.
        try { await this.speichern(); } catch (e) { this.oeffne(vorher); return { status: 507, headers: {}, body: { fehler: e.message || 'Speichern fehlgeschlagen.' } }; }
      }
      return r;
    });
  }

  letzteSicherung() { return this.db.prepare("SELECT value FROM settings WHERE key = 'ipad_sicherung'").get()?.value || null; }

  sicherung() {
    return this.nacheinander(async () => {
      const daten = await krypto.verschluesseln(this.db.bytes(), this.key);
      const zeit = new Date().toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour12: false }).replace(/\D/g, '');
      return { name: `kundenakte-${heute()}-${zeit}.kabak`, daten };
    });
  }

  gesichert(zeit = new Date()) {
    return this.nacheinander(async () => {
      this.db.prepare("INSERT INTO settings (key, value) VALUES ('ipad_sicherung', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(zeit.toISOString());
      await this.speichern();
    });
  }
}

module.exports = { Tresor, MIN_PASSWORT };
