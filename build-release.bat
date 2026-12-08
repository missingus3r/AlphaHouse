@echo off
rem Version nueva de AlphaHouse (sube el numero, instala y publica en app-versions).
rem   build-release.bat            patch: 0.2.0 -> 0.2.1
rem   build-release.bat --minor    0.2.0 -> 0.3.0
rem   build-release.bat --misma    reinstala la misma version
cd /d "%~dp0"
node scripts\release.mjs %*
if errorlevel 1 pause
