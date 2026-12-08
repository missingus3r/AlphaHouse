#!/usr/bin/env node
// Deja instalada la versión actual de AlphaHouse en esta PC. AlphaHouse corre desde esta misma carpeta (no
// se compila), así que instalar es:
// - Bajar el ejecutable de Electron si falta (Electron 45 ya no lo baja en npm install).
// - Windows: el acceso directo «AlphaHouse <versión>» en el escritorio, con el ícono de assets/ (copiado con
//   su huella en el nombre, para que Windows no muestre uno viejo de su caché). Si ya hay
//   uno de una versión anterior, se renombra y se actualiza (no se crea otro). Los anclados a la barra de
//   tareas que apunten a esta app se actualizan sin renombrarlos, para no perder el anclado.
// - Registrar en app-versions dónde está el código, para que la app se actualice sola al abrirla.
//
//   node scripts/install.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHere } from './app-versions.mjs';
import { iconoConHuella } from './icono.mjs';

// Con la grafía real de la carpeta: Claude Code guarda la confianza distinguiendo mayúsculas.
const repo = fs.realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
const electronDir = path.join(repo, 'node_modules', 'electron');

// --- Electron ---
const exe = path.join(electronDir, 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
if (!fs.existsSync(path.join(electronDir, 'package.json'))) {
  console.error('Faltan las dependencias: corré `npm install` (o `npm ci`) en la carpeta de AlphaHouse.');
  process.exit(1);
}
if (!fs.existsSync(exe)) {
  console.log('Bajando Electron…');
  const r = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0 || !fs.existsSync(exe)) {
    console.error('No se pudo bajar Electron.');
    process.exit(1);
  }
}

// --- Acceso directo (Windows) ---
// Por PowerShell en línea (WScript.Shell), que anda aunque los .ps1 estén bloqueados.
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();

if (process.platform === 'win32') {
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const icon = iconoConHuella(path.join(repo, 'assets', 'alphahouse.ico'), path.join(local, 'AlphaHouse'));
  const desktop = ps("[Environment]::GetFolderPath('Desktop')");
  const pinned = path.join(process.env.APPDATA ?? '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
  const name = `AlphaHouse ${version}.lnk`;
  const target = path.join(desktop, name);
  const isOurs = (file) => {
    try {
      return path.resolve(ps(`(New-Object -ComObject WScript.Shell).CreateShortcut(${q(file)}).TargetPath`)).toLowerCase() === path.resolve(exe).toLowerCase();
    } catch { return false; }
  };
  const ours = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter((f) => /^AlphaHouse.*\.lnk$/i.test(f))
    .map((f) => path.join(dir, f))
    .filter(isOurs);
  const configure = (file) => ps([
    '$sh = New-Object -ComObject WScript.Shell',
    `$l = $sh.CreateShortcut(${q(file)})`,
    `$l.TargetPath = ${q(exe)}`,
    `$l.Arguments = ${q(`"${repo}"`)}`,
    `$l.WorkingDirectory = ${q(repo)}`,
    `$l.IconLocation = ${q(`${icon},0`)}`,
    `$l.Description = ${q(`AlphaHouse ${version}: mapa de barrios caros de Montevideo con Claude en la terminal`)}`,
    '$l.Save()'
  ].join('; '));

  const previos = ours(desktop);
  if (previos.length && !fs.existsSync(target)) fs.renameSync(previos[0], target);
  configure(target);
  for (const extra of previos.slice(1)) console.log(`Ojo: también hay otro acceso directo a AlphaHouse: ${path.basename(extra)} (no se tocó).`);
  for (const pin of ours(pinned)) configure(pin);
  console.log(`Acceso directo: ${target}`);
} else {
  console.log('En Linux todavía no se crea acceso directo: abrila con `npm start` en la carpeta de AlphaHouse.');
}

// --- app-versions ---
registerHere(repo);
console.log(`AlphaHouse ${version} instalada en esta PC (corre desde ${repo}).`);
