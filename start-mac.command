#!/bin/bash
# Startet die Kundenakte auf dem Haupt-PC (Mac). Andere Geräte im Geschäft
# öffnen die angezeigte Adresse im Browser.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js ist nicht installiert. Bitte von https://nodejs.org die LTS-Version installieren."
  read -r -p "Enter drücken zum Schließen"
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Erster Start: Programmteile werden installiert ..."
  npm ci --omit=dev
fi
# caffeinate verhindert, dass der Mac einschläft, solange die App läuft.
NETZWERK=1 caffeinate -i -s node src/server.js
