@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No encuentro Node.js. Instalalo desde https://nodejs.org y volve a abrir este archivo.
  pause
  exit /b 1
)
set "PRIMERA="
if not exist "node_modules\electron\package.json" (
  echo Instalando dependencias, esto pasa una sola vez...
  call npm install
  if errorlevel 1 (
    echo Fallo npm install.
    pause
    exit /b 1
  )
  set "PRIMERA=1"
)
if not exist "node_modules\electron\dist\electron.exe" set "PRIMERA=1"
rem La primera vez: baja Electron si falta, crea el acceso directo "AlphaHouse <version>" y registra la app en app-versions.
if defined PRIMERA (
  node scripts\install.mjs
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
endlocal
