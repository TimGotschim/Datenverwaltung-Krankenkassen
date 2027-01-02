# Kundenakte

Kundenakte, Kostenvoranschläge (KV) und Rechnungen für die Haarersatz-Versorgung, ergänzend zu Develtop.
Develtop bleibt für die Abrechnung mit den Kassen zuständig. Diese App bereitet die Daten vor und
erzeugt die Importdatei für Develtop.

Die App läuft **im Geschäft, nicht im Internet**: Ein Haupt-PC speichert alle Daten, die anderen Geräte
im Geschäft öffnen sie im Browser über das lokale Netz. Zugriffe von außerhalb des eigenen Netzes weist
die App ab.

## Was die App kann

- **Kundenstammblatt**: Stammdaten, Versicherungsnummer als eindeutiger Schlüssel, Mitversicherung
  (Versicherter mit eigener Versicherungsnummer), gekaufte Produkte mit Folgeversorgungs-Datum,
  Notizen und Erinnerungen.
- **Kostenvoranschlag** mit eigenem Nummernkreis (`KV-2026-001`), Status Entwurf → eingereicht →
  bewilligt/abgelehnt. Beim Einreichen entsteht automatisch eine Erinnerung nach 14 Tagen.
- **Rechnung** mit eigenem Nummernkreis (`RE-2026-001`), direkt oder per Klick aus einem bewilligten KV.
  Rechnungen können nicht gelöscht werden; Positionen und Preise bleiben so, wie sie ausgestellt wurden.
- **Zahlungen**: Erinnerung zum Zahlungsziel, Zahlungserinnerung (Mahnung) im Briefformat.
- **Drucken** von KV, Rechnung und Zahlungserinnerung im Layout der bisherigen Word-Vorlage.
- **Develtop-Importdatei** im Format „Datenübernahme Abrechnungsservice HH“ (Stand 02/2026) mit den
  Codetabellen T1–T5 (DHH 2.3, 2026).
- **Kundenliste als CSV** (Strichpunkt, für Excel).
- **Automatische, verschlüsselte Sicherung**, auch auf wechselnde USB-Festplatten.
- Anmeldung pro Person, Protokoll der Änderungen.

## Einrichten auf dem Haupt-PC

1. [Node.js](https://nodejs.org) in der LTS-Version installieren.
2. Diesen Ordner auf den Haupt-PC kopieren, z. B. nach `C:\Kundenakte` oder `~/Kundenakte`.
3. Starten:
   - **Windows**: Doppelklick auf `start-windows.bat`
   - **Mac**: Doppelklick auf `start-mac.command` (beim ersten Mal: Rechtsklick → Öffnen)

   Beim ersten Start werden die Programmteile installiert. Das Fenster zeigt danach die Adresse für die
   anderen Geräte an, z. B. `http://192.168.1.20:3000`. Das Fenster offen lassen.
4. **Benutzer anlegen** (für jede Person einen eigenen), in einem zweiten Terminal-Fenster im Ordner:
   `npm run user:add -- tim "Tim"`. Derselbe Befehl setzt später ein neues Passwort.
5. Im Browser anmelden, unter **Einstellungen** den Briefkopf prüfen, die Bankverbindung eintragen und die **Sicherung einstellen**,
   dann unter **Produkte** die Artikel anlegen.

Die Firewall fragt beim ersten Start, ob die App im Netzwerk erreichbar sein darf: für **private Netzwerke**
erlauben, für öffentliche nicht. Damit die anderen Geräte die Adresse immer finden, im Router dem Haupt-PC
eine feste IP-Adresse geben.

**Ruhezustand**: Solange die App über `start-mac.command` läuft, schläft der Mac nicht ein (der Bildschirm darf aus gehen). Ein MacBook muss dafür am Netzteil hängen und aufgeklappt bleiben. Unter Windows in den Energieeinstellungen „Energiesparmodus: Nie“ wählen.

**Autostart**: Windows: Verknüpfung zu `start-windows.bat` in den Autostart-Ordner legen (`Win+R` →
`shell:startup`). Mac: Systemeinstellungen → Allgemein → Anmeldeobjekte → `start-mac.command` hinzufügen.

## Updates

Neue Versionen kommen über GitHub. Der Branch `main` enthält immer die freigegebene Version.

**Einmalig auf dem Haupt-PC**: [Git für Windows](https://git-scm.com/download/win) installieren (Standardeinstellungen),
dann in der Eingabeaufforderung:

```
cd C:\
git clone https://github.com/TimGotschim/Datenverwaltung-Krankenkassen.git Kundenakte
```

Beim ersten Mal öffnet sich ein Browserfenster für die Anmeldung bei GitHub. Danach `start-windows.bat` starten.

**Update einspielen**: Doppelklick auf `update-windows.bat`. Es sichert zuerst, lädt dann die neue Version
und installiert die Programmteile. Danach das Fenster der Kundenakte schließen und `start-windows.bat` neu
starten. Der Ordner `data` (Datenbank, Benutzer, Sicherungen) wird von Updates nie verändert.

**Wurde die App vorher per ZIP eingerichtet**: App-Fenster schließen, den alten Ordner in `Kundenakte-alt`
umbenennen, wie oben klonen, dann den Ordner `data` aus `Kundenakte-alt` nach `C:\Kundenakte` kopieren und
`start-windows.bat` starten. Wenn alles da ist, `Kundenakte-alt` löschen.

## Andere Geräte im Geschäft

Nichts installieren. Im Browser die Adresse aus dem Startfenster öffnen und als Lesezeichen speichern.
Der Haupt-PC muss dafür eingeschaltet sein und die App laufen.

## Sicherung und Schutz vor Erpressung

Unter **Einstellungen → Sicherung**:

- Ein **Sicherungspasswort** festlegen (mind. 12 Zeichen). Alle Sicherungen werden damit verschlüsselt
  (AES-256-GCM). Ohne dieses Passwort lässt sich keine Sicherung öffnen, auch nicht von uns. Das Passwort
  aufschreiben und **getrennt vom PC** aufbewahren.
- Die App sichert **automatisch einmal am Tag** in `data/sicherungen` auf dem Haupt-PC und in jeden weiteren
  eingetragenen Ordner, der gerade erreichbar ist. Pro Ordner bleiben die letzten 30 Sicherungen.
- **Zwei USB-Festplatten im Wechsel**: Auf jeder einmal den Ordner `Kundenakte` anlegen und beide Pfade
  eintragen, z. B. `E:\Kundenakte` (Windows) oder `/Volumes/SICHERUNG1/Kundenakte` (Mac). Ist eine Platte
  angesteckt, sichert die App spätestens nach einer Stunde auch dorthin. Danach die Platte abstecken und
  **außer Haus** lagern, die andere mitbringen. Eine abgesteckte Platte kann ein Erpressungsprogramm
  nicht verschlüsseln.
- **„Sicherungen prüfen“** öffnet die neueste Sicherung in jedem Ordner probeweise und zeigt, ob sie
  lesbar ist. Das ab und zu machen, vor allem nach dem Wechsel der Platte.
- Die Übersicht warnt, wenn noch kein Passwort gesetzt oder die letzte Sicherung älter als 2 Tage ist.

**Wiederherstellen** (App vorher beenden):
`npm run restore -- E:\Kundenakte\kundenakte-2026-12-22-180000.kabak`
Die bisherige Datenbank wird dabei nicht gelöscht, sondern umbenannt.

**Zusätzlich auf dem Haupt-PC**:
- Festplattenverschlüsselung einschalten: Windows **BitLocker**, Mac **FileVault**. Sonst liegen die Daten
  bei Diebstahl des PCs offen.
- Betriebssystem und Browser aktuell halten, eigenes Benutzerkonto mit Passwort, möglichst wenig
  E-Mail und Surfen auf diesem PC.
- Das WLAN im Geschäft mit WPA2/WPA3 schützen und für Kundinnen ein getrenntes Gäste-WLAN verwenden.

## Eigenständige iPad-Version

Die Kundenakte läuft auch ganz ohne Haupt-PC auf einem iPad (ab iPadOS 17.5). Funktionen und Regeln sind dieselben.
Die Daten liegen nur auf diesem iPad, verschlüsselt mit dem Passwort, das beim Einrichten festgelegt wird.

**Haupt-PC und iPad gleichen sich nicht ab.** Beide führen eigene Nummernkreise. Rechnungen deshalb immer nur auf
einem der beiden Geräte schreiben, sonst gibt es Rechnungsnummern doppelt.

- **Installieren**: Die Adresse der App in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Danach immer über das Symbol
  öffnen. Ab dann braucht die App kein Internet. Von der Adresse kommt nur das Programm, nie Kundendaten.
- **An Develtop**: Rechnungen → Develtop-Importdatei → „Per AirDrop senden“ → am Mac in Develtop importieren →
  „Als übertragen markieren“.
- **Von Develtop**: Kundenliste am Mac als CSV oder .xlsx exportieren, per AirDrop ans iPad, dann Kunden →
  „Liste einlesen“. Bekannte Versicherungsnummern werden nicht doppelt angelegt, nur leere Felder ergänzt.
- **Sicherung**: Einstellungen → „Sicherung senden oder speichern“. Das iPad kann nicht von selbst auf andere Geräte
  sichern, die Übersicht erinnert nach 2 Tagen. Wird das Symbol vom Home-Bildschirm gelöscht, sind auch die Daten weg.
- **Umzug**: Sicherungen (`.kabak`) von Haupt-PC und iPad haben dasselbe Format. Beim Einrichten „Aus einer Sicherung
  übernehmen“ wählen, oder am Haupt-PC `npm run restore` (dort danach Benutzer mit `npm run user:add` anlegen).
- **Sperre**: nach 10 Minuten ohne Eingabe. Nicht gespeicherte Formulare gehen dabei verloren.
- **Updates**: Steht eine neue Version bereit, erscheint sie unter Einstellungen („Neue Programmversion aktivieren“).

Bauen: `npm ci && npm run ipad` erzeugt `dist-ipad/` (statische Dateien, brauchen HTTPS). Jede Änderung in `main`
veröffentlicht die GitHub Action „iPad-Version veröffentlichen“ automatisch.

## Technische Einstellungen (Umgebungsvariablen)

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `NETZWERK` | aus | `1`: für andere Geräte im Netz erreichbar (setzen die Startdateien) |
| `PORT` | `3000` | Port der App |
| `DB_FILE` | `data/kundenakte.db` | Datenbank |
| `BACKUP_DIR` | `data/sicherungen` | Sicherungsordner auf dem Haupt-PC |
| `NUR_LOKAL` | an | `false` erlaubt Zugriffe von außerhalb des lokalen Netzes (nicht empfohlen) |
| `TLS_CERT`, `TLS_KEY` | – | Pfade zu Zertifikat und Schlüssel, um im lokalen Netz HTTPS zu verwenden |

Entwicklung: `npm install`, `npm test`, `npm run dev`.

## Develtop-Import

- Betragsfelder rechtsbündig mit führenden Nullen, Textfelder linksbündig mit Leerzeichen (laut Develtop).
- Preise und Versichertenanteil netto.
- Kassencode aus Kasse und Landesstelle: ÖGK 11–19, SVS-GW 41–49, SVS-LW 50, BVAEB 07 (für alle
  BVAEB-Versicherten), KFA Wien 1A.
- Ist der Patient mitversichert, steht der Versicherte im Feld „Versicherter“ und der Patient im Feld „Angehöriger“.
- Die Datei ist in Windows-1252 kodiert, Zeilenende CR/LF.
- Nach dem erfolgreichen Import in Develtop „Als übertragen markieren“, damit nichts doppelt exportiert wird.

## Aufbau

- `src/regeln.js` – Regeln für Haupt-PC und iPad (Nummernkreise, Status, Erinnerungen, Export, Import)
- `src/app.js` – Server am Haupt-PC (Anmeldung, lokales Netz, Sicherung)
- `src/sicherung.js` – verschlüsselte Sicherungen
- `src/hh.js` – Develtop-Importdatei
- `src/codes.js` – Codetabellen T1–T5, Kassen, Kostenanteile
- `src/schema.js`, `src/db.js` – Datenbankschema
- `ipad/` – eigenständige iPad-Version: dieselben Regeln ohne Server (sql.js, IndexedDB, verschlüsselt)
- `public/` – Oberfläche (ohne Build-Schritt)
