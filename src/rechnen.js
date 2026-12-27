'use strict';
// Beträge immer in Cent rechnen.

function summe(positionen, pct = 0) {
  let net = 0, ust = 0;
  for (const p of positionen) {
    const zeile = p.preis_cent * p.menge;
    net += zeile;
    ust += Math.round(zeile * p.ust / 100);
  }
  const br = net + ust;
  const sb = Math.round(br * pct / 100); // was der Kunde zahlt (brutto)
  const sbNetto = Math.round(net * pct / 100); // Versichertenanteil netto für Develtop
  return { net, ust, br, sb, sbNetto, kasse: br - sb };
}

module.exports = { summe };
