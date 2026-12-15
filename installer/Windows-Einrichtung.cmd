@echo off
setlocal
title Zonos Comment Reader - Einrichtung
echo.
echo  Zonos Comment Reader wird vorbereitet ...
echo.
if not defined LOCALAPPDATA goto failed
set "ZCR_HOME=%LOCALAPPDATA%\ZonosCommentReader"
set "ZCR_SOURCE=%~dp0Erweiterung"
if not exist "%ZCR_SOURCE%\manifest.json" goto missing
if not exist "%~dp0START-HIER.html" goto missing
if not exist "%ZCR_HOME%" mkdir "%ZCR_HOME%"
if not exist "%ZCR_HOME%" goto failed
rem Copy updates without deleting files or touching Chrome's policies/settings.
robocopy "%ZCR_SOURCE%" "%ZCR_HOME%\Erweiterung" /E /IS /COPY:DAT /DCOPY:DA /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto failed
copy /Y "%~dp0START-HIER.html" "%ZCR_HOME%\START-HIER.html" >nul
if errorlevel 1 goto failed
echo  Fertig. Der Erweiterungsordner ist dauerhaft gespeichert.
echo  Fuer Chrome bleiben zwei Klicks: Entwicklermodus und Entpackte Erweiterung laden.
if /I "%~1"=="--no-open" exit /B 0
rem The user invoked this setup. Open visible instructions and Chrome's install page.
powershell.exe -NoProfile -NonInteractive -Command "Set-Clipboard -Value (Join-Path $env:ZCR_HOME 'Erweiterung')" >nul 2>nul
set "ZCR_CHROME="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "ZCR_CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined ZCR_CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "ZCR_CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined ZCR_CHROME if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "ZCR_CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if defined ZCR_CHROME (
  start "" "%ZCR_CHROME%" "%ZCR_HOME%\START-HIER.html" "chrome://extensions/"
) else (
  start "" "%ZCR_HOME%\START-HIER.html"
)
exit /B 0
:missing
echo  Bitte das ZIP zuerst vollstaendig entpacken und danach diese Datei starten.
echo  Der Ordner Erweiterung und START-HIER.html muessen daneben liegen.
if /I not "%~1"=="--no-open" pause
exit /B 1
:failed
echo  Die Dateien konnten nicht in deinen Benutzerordner kopiert werden.
echo  Oeffne START-HIER.html fuer die manuelle Einrichtung. Administratorrechte sind nicht erforderlich.
if /I not "%~1"=="--no-open" pause
exit /B 1
