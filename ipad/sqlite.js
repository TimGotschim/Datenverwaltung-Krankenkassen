'use strict';
// Kleine Hülle um sql.js mit der Schnittstelle von better-sqlite3, soweit src/regeln.js sie braucht.
const { SCHEMA } = require('../src/schema');

function oeffnen(SQL, bytes) {
  let db;
  if (bytes) {
    // Sicherungen vom Haupt-PC sind im WAL-Modus gespeichert, den sql.js nicht öffnen kann.
    // Byte 18/19 im Dateikopf auf 1 stellt auf den normalen Modus um (Daten bleiben gleich).
    const b = Uint8Array.from(bytes);
    if (b[18] === 2) b[18] = b[19] = 1;
    db = new SQL.Database(b);
  } else db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');

  const mit = (sql, args, fn) => {
    const st = db.prepare(sql);
    try {
      const o = args.length === 1 && args[0] && typeof args[0] === 'object';
      st.bind(o ? Object.fromEntries(Object.entries(args[0]).map(([k, v]) => ['@' + k, v])) : args);
      return fn(st);
    } finally { st.free(); }
  };
  const api = {
    prepare: (sql) => ({
      get: (...a) => mit(sql, a, (st) => (st.step() ? st.getAsObject() : undefined)),
      all: (...a) => mit(sql, a, (st) => { const r = []; while (st.step()) r.push(st.getAsObject()); return r; }),
      run: (...a) => mit(sql, a, (st) => {
        st.step();
        return { changes: db.getRowsModified(), lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0] };
      }),
    }),
    exec: (sql) => { db.run(sql); },
    transaction: (fn) => (...a) => {
      db.run('BEGIN');
      try { const r = fn(...a); db.run('COMMIT'); return r; } catch (e) { db.run('ROLLBACK'); throw e; }
    },
    // export() schließt und öffnet die Datenbank neu, dabei geht das PRAGMA verloren.
    bytes: () => { const b = db.export(); db.run('PRAGMA foreign_keys = ON'); return b; },
    schliessen: () => db.close(),
  };
  if (bytes) {
    let ok = false;
    try { ok = api.prepare('PRAGMA integrity_check').get().integrity_check === 'ok' && api.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('kunden', 'belege')").get().n === 2; } catch { /* unten */ }
    if (!ok) { db.close(); throw new Error('Die Datei enthält keine lesbare Kundenakte.'); }
  }
  api.exec(SCHEMA);
  return api;
}

module.exports = { oeffnen };
