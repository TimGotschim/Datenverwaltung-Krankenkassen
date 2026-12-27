'use strict';
// Codetabellen für den Develtop-Import, Stand DHH 2.3 2026 (von Develtop erhalten).

const KASSEN = ['ÖGK', 'SVS-GW', 'SVS-LW', 'BVAEB', 'KFA', 'privat'];

// Standard-Kostenanteil des Kunden in Prozent, im Beleg änderbar.
const ANTEIL = { 'ÖGK': 0, 'SVS-GW': 10, 'SVS-LW': 10, 'BVAEB': 10, 'KFA': 10, 'privat': 100 };

// Tabelle T2, Reihenfolge = Code 1..9
const BL = ['Wien', 'Niederösterreich', 'Burgenland', 'Oberösterreich', 'Steiermark', 'Kärnten', 'Salzburg', 'Tirol', 'Vorarlberg'];

// Tabelle T3 (Auswahl der inländischen Kategorien)
const KAT = {
  'erwerbstätig, arbeitslos, selbstversichert': '001',
  'Pensionist': '005',
  'Kriegshinterbliebener': '007',
  'Opferfürsorgegesetz (OFG)': '020',
  'KOVG / HVG': '021',
  'Strafvollzugsgesetz (STVG)': '023',
  'Verbrechensopfergesetz (VOG)': '024',
};

// Tabelle T5
const VART = { '00': 'Bundesvereinbarung', '01': 'Landesvereinbarung', '04': 'Ostvertrag', '09': 'Außertariflich' };

const ETYP = ['Zahlung', 'Rückruf', 'Mahnung', 'Bewilligung', 'Sonstiges'];
const KV_STATUS = ['Entwurf', 'eingereicht', 'bewilligt', 'abgelehnt'];

function blCode(bl) {
  const i = BL.indexOf(bl);
  return i < 0 ? null : String(i + 1);
}

// Tabelle T1: Versicherungsträger-Code aus Kasse und Landesstelle.
// BVAEB: laut Tabelle nur 07; laut Tim für alle BVAEB-Versicherten verwenden.
// KFA: nur KFA Wien (1A) eindeutig; andere KFAs liefern null.
function t1(kasse, bl) {
  const i = BL.indexOf(bl);
  switch (kasse) {
    case 'ÖGK': return i < 0 ? null : String(11 + i);
    case 'SVS-GW': return i < 0 ? null : String(41 + i);
    case 'SVS-LW': return '50';
    case 'BVAEB': return '07';
    case 'KFA': return i === 0 ? '1A' : null;
    default: return null;
  }
}

module.exports = { KASSEN, ANTEIL, BL, KAT, VART, ETYP, KV_STATUS, blCode, t1 };
