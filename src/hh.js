'use strict';
// Importdatei für Develtop, "Datenübernahme Abrechnungsservice HH", Stand 02/2026.
// Satz A = 228, V = 98, P = 52 Zeichen. Betragsfelder (n) rechtsbündig mit
// führenden Nullen, alles andere (a) linksbündig mit Leerzeichen.
const { t1, blCode, KAT } = require('./codes');
const { summe } = require('./rechnen');

const a = (v, len) => String(v ?? '').normalize('NFC').slice(0, len).padEnd(len, ' ');
const n = (v, len) => String(v ?? '').replace(/\D/g, '').slice(-len).padStart(len, '0');
const datum = (iso) => (iso ? iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4) : '');
const ziffern = (s) => String(s || '').replace(/\D/g, '');

class HHFehler extends Error {}

function pruefen(beleg, kunde) {
  const fehler = [];
  if (!t1(beleg.kasse, kunde.bl)) fehler.push(`${beleg.nr}: kein Versicherungsträger-Code für ${beleg.kasse} ${kunde.bl}`);
  const sv = ziffern(kunde.hvsv ? kunde.hvsv : kunde.sv);
  if (sv.length !== 10) fehler.push(`${beleg.nr}: Versicherungsnummer muss 10 Ziffern haben`);
  if (kunde.hvsv && ziffern(kunde.sv).length !== 10) fehler.push(`${beleg.nr}: Versicherungsnummer des Patienten muss 10 Ziffern haben`);
  if (!beleg.positionen.length) fehler.push(`${beleg.nr}: keine Positionen`);
  return fehler;
}

// belege: [{ nr, kasse, pct, datum, ldat, kv: {vdat, vpnr, bwnr} | null, positionen: [...], kunde: {...} }]
function erzeugen(belege, { startScheinnr = 1 } = {}) {
  const fehler = belege.flatMap((b) => pruefen(b, b.kunde));
  if (fehler.length) throw new HHFehler(fehler.join('\n'));
  const zeilen = [];
  belege.forEach((b, i) => {
    const k = b.kunde;
    const kv = b.kv || {};
    const mit = !!k.hvsv; // Patient ist beim Versicherten mitversichert
    zeilen.push(
      'A' +
      a(t1(b.kasse, k.bl), 2) +
      n(blCode(k.bl), 1) +
      n(startScheinnr + i, 9) +
      a(b.nr.replace(/-/g, ''), 10) +
      a(mit ? k.hvvn : k.vn, 15) +
      a(mit ? k.hvnn : k.nn, 30) +
      n(ziffern(mit ? k.hvsv : k.sv), 10) +
      a(mit ? k.vn : '', 15) +
      a(mit ? k.nn : '', 30) +
      (mit ? n(ziffern(k.sv), 10) : a('', 10)) +
      a(k.ort, 25) +
      a(k.plz, 7) +
      a(k.str, 30) +
      n(datum(kv.vdat || b.datum), 8) +
      n(datum(b.datum), 8) +
      a(kv.vpnr, 6) +
      a(kv.bwnr, 8) +
      a(KAT[k.kat] || '001', 3)
    );
    const s = summe(b.positionen, b.pct);
    zeilen.push(
      'V' +
      n(datum(b.ldat || b.datum), 8) +
      '00000000' + // Rückgabedatum Leihgerät
      n(s.sbNetto, 8) +
      '00' + // Anzahl Rezeptgebühren
      '00000000' + // Rabatt
      'N' + // Beharrungskennzeichen
      '00' + // Reha: keine
      a('', 60)
    );
    for (const p of b.positionen) {
      zeilen.push('P' + a(p.nr, 18) + a(p.name, 15) + n(p.menge, 8) + n(p.preis_cent, 8) + a(p.vart || '00', 2));
    }
  });
  return zeilen.join('\r\n') + '\r\n';
}

// "8-Bit-ASCII": Umlaute als Windows-1252/Latin-1.
function alsLatin1(text) {
  return Uint8Array.from(text, (c) => (c.charCodeAt(0) > 255 ? 63 : c.charCodeAt(0)));
}

module.exports = { erzeugen, alsLatin1, HHFehler };
