'use strict';
// Ablage im Gerätespeicher (IndexedDB). Es liegt dort nur der verschlüsselte Stand.
const warte = (r) => new Promise((ok, nein) => { r.onsuccess = () => ok(r.result); r.onerror = () => nein(r.error); });

async function speicherOeffnen() {
  const auf = indexedDB.open('kundenakte', 1);
  auf.onupgradeneeded = () => auf.result.createObjectStore('stand');
  const db = await warte(auf);
  return {
    async lesen() { return (await warte(db.transaction('stand').objectStore('stand').get('aktuell'))) || null; },
    // Die Revision verhindert, dass ein zweites offenes Fenster neuere Daten überschreibt.
    schreiben(daten, erwartet) {
      return new Promise((ok, nein) => {
        const tx = db.transaction('stand', 'readwrite', { durability: 'strict' });
        const st = tx.objectStore('stand');
        let konflikt = false;
        const g = st.get('aktuell');
        g.onsuccess = () => {
          if ((g.result?.rev || 0) !== erwartet) { konflikt = true; tx.abort(); return; }
          st.put({ rev: erwartet + 1, daten, zeit: new Date().toISOString() }, 'aktuell');
        };
        tx.oncomplete = () => ok(erwartet + 1);
        tx.onabort = tx.onerror = () => nein(new Error(konflikt
          ? 'Die Kundenakte ist noch in einem anderen Fenster offen und wurde dort geändert. Bitte abmelden und neu entsperren.'
          : 'Speichern fehlgeschlagen. Ist am iPad noch Speicherplatz frei?'));
      });
    },
  };
}

module.exports = { speicherOeffnen };
