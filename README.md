# Kundenakte

Kundenakte, Kostenvoranschläge (KV) und Rechnungen für die Haarersatz-Versorgung, ergänzend zu Develtop.
Develtop bleibt für die Abrechnung mit den Kassen zuständig. Diese App bereitet die Daten vor und
erzeugt die Importdatei für Develtop.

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
  Codetabellen T1–T5 (DHH 2.3, 2026). Fehlt eine Angabe, meldet die App das, statt eine falsche Datei zu bauen.
- **Kundenliste als CSV** (Strichpunkt, für Excel).
- Anmeldung pro Person, Protokoll der Änderungen in der Datenbank.

## Lokal ausprobieren

Benötigt Node.js 20 oder neuer.

```sh
npm install
npm run user:add -- tim "Tim"          # fragt nach dem Passwort (mind. 10 Zeichen)
COOKIE_SECURE=false npm start           # ohne HTTPS nur für den lokalen Test
```

Dann <http://127.0.0.1:3000> öffnen. Zuerst unter **Produkte** die Artikel anlegen und unter
**Einstellungen** den Briefkopf prüfen.

Tests: `npm test`

## Betrieb für mehrere Geräte

Die Daten enthalten Gesundheitsdaten (DSGVO Art. 9). Darum:

1. Server in der EU (z. B. ein kleiner virtueller Server in Österreich oder Deutschland),
   mit Auftragsverarbeitungsvertrag des Anbieters.
2. Nur über HTTPS erreichbar. `docker-compose.yml` startet die App hinter Caddy, das das Zertifikat
   automatisch besorgt. In `Caddyfile` die eigene Domain eintragen, dann `docker compose up -d`.
3. Benutzer anlegen: `docker compose exec app node scripts/user-add.js <login> "<Name>"`.
   Derselbe Befehl setzt ein neues Passwort und meldet alle Geräte dieses Benutzers ab.
4. Tägliche Sicherung, z. B. per cron:
   `docker compose exec -T app node scripts/backup.js` (legt Sicherungen in `data/backups` ab,
   behält die letzten 30). Die Sicherungen zusätzlich verschlüsselt außer Haus kopieren.

## Einstellungen (Umgebungsvariablen)

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `3000` | Port der App |
| `HOST` | `127.0.0.1` | Adresse, auf der die App lauscht |
| `DB_FILE` | `data/kundenakte.db` | SQLite-Datenbank |
| `COOKIE_SECURE` | `true` | `false` nur für lokalen Test ohne HTTPS |
| `BACKUP_DIR` | `backups` | Zielordner für `npm run backup` |

## Develtop-Import

- Betragsfelder rechtsbündig mit führenden Nullen, Textfelder linksbündig mit Leerzeichen (laut Develtop).
- Preise und Versichertenanteil netto.
- Kassencode aus Kasse und Landesstelle: ÖGK 11–19, SVS-GW 41–49, SVS-LW 50, BVAEB 07 (für alle BVAEB-Versicherten), KFA Wien 1A.
- Ist der Patient mitversichert, steht der Versicherte im Feld „Versicherter“ und der Patient im Feld „Angehöriger“.
- Die Datei ist in Windows-1252 kodiert, Zeilenende CR/LF.
- Nach dem erfolgreichen Import in Develtop „Als übertragen markieren“, damit die Rechnungen nicht doppelt exportiert werden.

## Aufbau

- `src/app.js` – API und Regeln (Nummernkreise, Status, Erinnerungen, Export)
- `src/hh.js` – Develtop-Importdatei
- `src/codes.js` – Codetabellen T1–T5, Kassen, Kostenanteile
- `src/db.js` – Datenbankschema
- `public/` – Oberfläche (ohne Build-Schritt)
