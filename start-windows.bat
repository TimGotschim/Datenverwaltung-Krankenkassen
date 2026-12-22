@echo off
rem Startet die Kundenakte auf dem Haupt-PC (Windows). Andere Geraete im Geschaeft
rem oeffnen die angezeigte Adresse im Browser.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js ist nicht installiert. Bitte von https://nodejs.org die LTS-Version installieren.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Erster Start: Programmteile werden installiert ...
  call npm ci --omit=dev
)
set NETZWERK=1
node src\server.js
pause
