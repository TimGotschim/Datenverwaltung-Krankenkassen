'use strict';
// Baut die eigenständige iPad-Version nach dist-ipad/ (nur statische Dateien, keine Kundendaten).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');

const W = path.join(__dirname, '..'), ZIEL = path.join(W, 'dist-ipad');
fs.rmSync(ZIEL, { recursive: true, force: true });
fs.mkdirSync(ZIEL);
for (const f of ['public/app.js', 'public/style.css', 'ipad/index.html', 'ipad/ipad.css', 'ipad/manifest.webmanifest',
  'ipad/icon-180.png', 'ipad/icon-192.png', 'ipad/icon-512.png', 'node_modules/sql.js/dist/sql-wasm-browser.wasm']) {
  fs.copyFileSync(path.join(W, f), path.join(ZIEL, path.basename(f)));
}
esbuild.buildSync({
  entryPoints: [path.join(W, 'ipad/start.js')], outfile: path.join(ZIEL, 'ipad.js'),
  bundle: true, format: 'iife', platform: 'browser', target: 'safari17', external: ['fs', 'path', 'crypto'], legalComments: 'none',
});
const dateien = fs.readdirSync(ZIEL).sort();
const hash = crypto.createHash('sha256');
for (const d of dateien) hash.update(d).update(fs.readFileSync(path.join(ZIEL, d)));
fs.writeFileSync(path.join(ZIEL, 'sw.js'), fs.readFileSync(path.join(W, 'ipad/sw.js'), 'utf8')
  .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__DATEIEN__', JSON.stringify(dateien.map((d) => './' + d))));
console.log(`iPad-Version gebaut: ${ZIEL}`);
