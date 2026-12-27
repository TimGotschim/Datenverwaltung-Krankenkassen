@echo off
rem Holt die neueste Version der Kundenakte von GitHub.
rem Datenbank, Benutzer und Sicherungseinstellungen im Ordner "data" bleiben unberuehrt.
chcp 65001 >nul
cd /d "%~dp0"
where git >nul 2>nul
if errorlevel 1 (
  echo Git ist nicht installiert. Bitte von https://git-scm.com/download/win installieren.
  pause
  exit /b 1
)
if not exist .git (
  echo Dieser Ordner wurde nicht mit Git eingerichtet. Siehe README, Abschnitt "Updates".
  pause
  exit /b 1
)
echo Vor dem Update wird gesichert ...
if exist data\kundenakte.db call npm run backup --silent
echo.
echo Neueste Version wird geladen ...
git pull --ff-only origin main
if errorlevel 1 (
  echo.
  echo Das Update konnte nicht geladen werden. Es wurde nichts veraendert.
  pause
  exit /b 1
)
call npm ci --omit=dev
if errorlevel 1 (
  echo.
  echo Die Programmteile konnten nicht installiert werden.
  pause
  exit /b 1
)
echo.
echo Update fertig. Bitte das Fenster der Kundenakte schliessen und start-windows.bat neu starten.
pause
