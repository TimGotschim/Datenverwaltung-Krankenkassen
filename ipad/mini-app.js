'use strict';
// Ersetzt Express am iPad: führt die Routen aus src/regeln.js direkt im Programm aus, ohne Netzwerk.
const METHODEN = ['get', 'post', 'put', 'patch', 'delete'];

function miniApp() {
  const routen = [];
  const app = {};
  for (const m of METHODEN) {
    app[m] = (muster, fn) => routen.push({ m: m.toUpperCase(), re: new RegExp('^' + muster.replace(/\./g, '\\.').replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });
  }
  app.anfrage = (method, url, body, user) => {
    const u = new URL(url, 'http://lokal');
    for (const r of routen) {
      const t = r.m === method && r.re.exec(u.pathname);
      if (!t) continue;
      const a = { status: 200, headers: {}, body: undefined };
      const res = {
        status: (s) => { a.status = s; return res; },
        set: (k, v) => { a.headers[k.toLowerCase()] = v; return res; },
        json: (d) => { a.body = JSON.parse(JSON.stringify(d)); return res; },
        send: (d) => { a.body = d; return res; },
      };
      try {
        r.fn({ method, user, body: body ?? {}, params: { ...t.groups }, query: Object.fromEntries(u.searchParams) }, res);
      } catch (e) {
        if (!e.status) console.error(e);
        return { status: e.status || 500, headers: {}, body: { fehler: e.status ? e.message : 'Interner Fehler.' } };
      }
      return a;
    }
    return { status: 404, headers: {}, body: { fehler: 'Nicht gefunden.' } };
  };
  return app;
}

module.exports = { miniApp };
