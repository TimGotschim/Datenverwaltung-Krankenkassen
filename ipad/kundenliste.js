'use strict';
// Kundenliste aus Develtop (oder Excel) einlesen: CSV und .xlsx, mit Erkennung der Spalten.
// Die Spaltennamen des Develtop-Exports sind nicht dokumentiert. Darum schlägt die App eine
// Zuordnung vor, die man vor dem Einlesen prüfen und ändern kann.
const { unzipSync, strFromU8 } = require('fflate');
const codes = require('../src/codes');

const FELDER = {
  nn: 'Nachname', vn: 'Vorname', voll: 'Name (Nachname Vorname)', sv: 'Versicherungsnummer', geb: 'Geburtsdatum',
  kasse: 'Kasse', bl: 'Landesstelle', kat: 'Kategorie', hvnn: 'Versicherter: Zuname', hvvn: 'Versicherter: Vorname', hvsv: 'Versicherter: Vers.-Nr.',
  str: 'Straße', plz: 'PLZ', ort: 'Ort', tel: 'Telefon', email: 'E-Mail',
};
const NAMEN = {
  nn: ['nachname', 'zuname', 'familienname', 'patientnachname', 'patientzuname', 'nachnamepatient', 'zunamepatient'],
  vn: ['vorname', 'patientvorname', 'vornamepatient'],
  voll: ['name', 'kunde', 'kundenname', 'patient', 'patientenname'],
  sv: ['versicherungsnummer', 'versnr', 'versicherungsnr', 'svnr', 'svnummer', 'sozialversicherungsnummer', 'vsnr', 'versnrpatient', 'patientversnr', 'versicherungsnummerpatient'],
  geb: ['geburtsdatum', 'gebdatum', 'gebdat', 'geb', 'geboren', 'geburtstag'],
  kasse: ['kasse', 'krankenkasse', 'versicherung', 'versicherungstraeger', 'traeger', 'kostentraeger'],
  bl: ['landesstelle', 'bundesland'],
  kat: ['kategorie', 'versichertenkategorie'],
  hvnn: ['zunameversicherter', 'nachnameversicherter', 'versicherterzuname', 'versicherternachname'],
  hvvn: ['vornameversicherter', 'versichertervorname'],
  hvsv: ['versnrversicherter', 'versicherterversnr', 'versicherungsnummerversicherter', 'versicherterversicherungsnummer'],
  str: ['strasse', 'adresse', 'anschrift', 'strassehausnummer', 'strassehausnr', 'strassenr'],
  plz: ['plz', 'postleitzahl'],
  ort: ['ort', 'wohnort', 'stadt'],
  tel: ['telefon', 'telefonnummer', 'tel', 'telnr', 'handy', 'mobil', 'mobiltelefon'],
  email: ['email', 'mail', 'emailadresse'],
};
const norm = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

// --- Dateien lesen -------------------------------------------------------------
function csvLesen(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  text = text.replace(/^\ufeff/, '');
  const erste = text.split(/\r?\n/, 1)[0];
  const trenn = [';', '\t', ','].map((t) => [erste.split(t).length, t]).sort((a, b) => b[0] - a[0])[0][1];
  const zeilen = [];
  let zeile = [], feld = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { feld += '"'; i++; } else if (c === '"') q = false; else feld += c;
    } else if (c === '"' && feld === '') q = true;
    else if (c === trenn) { zeile.push(feld); feld = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      zeile.push(feld); zeilen.push(zeile); zeile = []; feld = '';
    } else feld += c;
  }
  if (feld || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen;
}

const entity = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, h, d, n) =>
  (n ? { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n.toLowerCase()] : String.fromCodePoint(h ? parseInt(h, 16) : Number(d))));
const P = '(?:\\w+:)?'; // möglicher Namensraum
const texte = (xml) => [...xml.replace(new RegExp(`<${P}rPh\\b[\\s\\S]*?</${P}rPh>`, 'g'), '').matchAll(new RegExp(`<${P}t(?:\\s[^>]*)?>([\\s\\S]*?)</${P}t>`, 'g'))].map((m) => entity(m[1])).join('');

function xlsxLesen(bytes) {
  const z = unzipSync(bytes, { filter: (f) => /^xl\/(sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name) && f.originalSize < 50e6 });
  const blatt = Object.keys(z).filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
  if (!blatt) throw new Error('In der Excel-Datei ist keine Tabelle.');
  const shared = z['xl/sharedStrings.xml']
    ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(new RegExp(`<${P}si(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</${P}si>)`, 'g'))].map((m) => texte(m[1] || '')) : [];
  const zeilen = [];
  for (const r of strFromU8(z[blatt]).matchAll(new RegExp(`<${P}row(?:\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${P}row>)`, 'g'))) {
    const zeile = [];
    for (const c of (r[1] || '').matchAll(new RegExp(`<${P}c(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${P}c>)`, 'g'))) {
      const ref = /\sr="([A-Z]+)\d+"/.exec(c[1] || ''), typ = /\st="(\w+)"/.exec(c[1] || '')?.[1];
      const sp = ref ? [...ref[1]].reduce((n, b) => n * 26 + b.charCodeAt(0) - 64, 0) - 1 : zeile.length;
      const v = new RegExp(`<${P}v(?:\\s[^>]*)?>([\\s\\S]*?)</${P}v>`).exec(c[2] || '')?.[1] ?? '';
      zeile[sp] = typ === 's' ? shared[Number(v)] ?? '' : typ === 'inlineStr' ? texte(c[2] || '') : entity(v);
    }
    zeilen.push(Array.from(zeile, (x) => x ?? ''));
  }
  return zeilen;
}

// bytes -> { spalten: [{ titel, beispiel, feld }], zeilen: [[...]] }
function lesen(bytes) {
  let alle;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try { alle = xlsxLesen(bytes); } catch { throw new Error('Diese Datei lässt sich nicht lesen. Bitte als CSV oder Excel (.xlsx) speichern.'); }
  } else if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('Das ist das alte Excel-Format (.xls). Bitte als .xlsx oder CSV speichern.');
  else alle = csvLesen(bytes);
  alle = alle.map((z) => z.map((x) => String(x).trim())).filter((z) => z.some(Boolean));
  const treffer = (z) => z.filter((x) => feldVon(x)).length;
  const kopf = alle.slice(0, 15).reduce((best, z, i) => (treffer(z) > treffer(alle[best]) ? i : best), 0);
  if (!alle.length || alle.length <= kopf + 1) throw new Error('In der Datei sind keine Kundenzeilen.');
  const zeilen = alle.slice(kopf + 1);
  const benutzt = new Set();
  const breite = Math.max(...alle.slice(kopf).map((z) => z.length));
  const spalten = Array.from({ length: breite }, (_, i) => {
    const titel = alle[kopf][i] || `Spalte ${i + 1}`;
    let feld = feldVon(titel) || '';
    if (benutzt.has(feld)) feld = '';
    if (feld) benutzt.add(feld);
    return { titel, feld, beispiel: zeilen.find((z) => z[i])?.[i] || '' };
  });
  // "Name" neben "Vorname" ist der Nachname, sonst der ganze Name.
  const voll = spalten.find((s) => s.feld === 'voll');
  if (voll && benutzt.has('nn')) voll.feld = '';
  else if (voll && benutzt.has('vn')) voll.feld = 'nn';
  return { spalten, zeilen };
}
function feldVon(titel) {
  const t = norm(titel);
  return t ? Object.keys(NAMEN).find((f) => NAMEN[f].includes(t)) : undefined;
}

// --- Werte umwandeln -------------------------------------------------------------
function datum(v) {
  const s = String(v || '').trim();
  let y, m, d, t;
  if ((t = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) [, y, m, d] = t;
  else if ((t = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s))) [, d, m, y] = t;
  else if (/^\d{4,5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5).toISOString().slice(0, 10); // Excel-Datum
  else return '';
  const x = new Date(Date.UTC(+y, +m - 1, +d));
  return x.getUTCMonth() === +m - 1 && x.getUTCDate() === +d ? x.toISOString().slice(0, 10) : '';
}

function kasse(text, landesstelle = '') {
  const s = norm(text), hinweise = [];
  let k = null;
  if (/oegk|gebietskrankenkasse|gesundheitskasse/.test(s)) k = 'ÖGK';
  else if (/bvaeb|^bva|^vaeb/.test(s)) k = 'BVAEB';
  else if (/kfa|krankenfuersorge/.test(s)) k = 'KFA';
  else if (/svs|svagw|svb|selbstaendig/.test(s)) {
    if (/lw|landwirt|svb|bauern/.test(s)) k = 'SVS-LW';
    else { k = 'SVS-GW'; if (!/gw|gewerb/.test(s)) hinweise.push('SVS als Gewerbe angenommen'); }
  } else if (/privat/.test(s)) k = 'privat';
  if (!k) { k = 'ÖGK'; hinweise.push(text ? `Kasse „${text}“ unbekannt, ÖGK angenommen` : 'Kasse fehlt, ÖGK angenommen'); }
  const suche = norm(landesstelle) + ' ' + s;
  // "Oberösterreich" vor "Niederösterreich" ist egal, beide sind eindeutig.
  const bl = codes.BL.find((b) => suche.includes(norm(b))) || null;
  if (!bl && ['ÖGK', 'SVS-GW', 'KFA'].includes(k)) hinweise.push('Landesstelle fehlt, Niederösterreich angenommen');
  return { kasse: k, bl: bl || 'Niederösterreich', hinweise };
}

// Zeilen nach Zuordnung (Feld je Spalte) in Kundendaten umwandeln.
function umwandeln({ zeilen }, zuordnung) {
  return zeilen.map((z) => {
    const o = {};
    zuordnung.forEach((f, i) => { if (f && z[i]) o[f] = z[i]; });
    if (o.voll && !(o.nn && o.vn)) {
      const t = o.voll.includes(',') ? o.voll.split(',') : [o.voll.split(/\s+/)[0], o.voll.split(/\s+/).slice(1).join(' ')];
      o.nn = t[0].trim(); o.vn = t.slice(1).join(' ').trim();
    }
    delete o.voll;
    if (o.geb) o.geb = datum(o.geb);
    const k = kasse(o.kasse || '', o.bl || '');
    return { ...o, kasse: k.kasse, bl: k.bl, hinweise: k.hinweise };
  });
}

module.exports = { FELDER, lesen, umwandeln, datum, kasse };
