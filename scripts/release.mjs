#!/usr/bin/env node
// Versión nueva de AlphaHouse: sube el número, la marca en git, la instala y la publica.
//
//   node scripts/release.mjs              → 0.2.0 → 0.2.1 (patch, por defecto)
//   node scripts/release.mjs --minor      → 0.2.0 → 0.3.0
//   node scripts/release.mjs --major      → 0.2.0 → 1.0.0
//   node scripts/release.mjs --misma      → reinstala la versión actual sin subirla (lo usa app-versions)
//
// Pasos: 1) le pregunta a app-versions si esta versión se puede sacar desde acá (en main, al día con GitHub,
// el tag libre); 2) sube `version` en package.json y package-lock.json, commit «Versión X» (solo esos
// archivos) y tag anotado vX; 3) instala (scripts/install.mjs: acceso directo «AlphaHouse X» y registro en
// app-versions); 4) publica (app-versions: sube main y el tag por nombre, nunca --all ni --tags, y escribe
// la versión en el repo de versiones, así la otra PC se actualiza sola).
// AlphaHouse corre desde esta carpeta, sin compilar: por eso no saca versión con cambios sin commitear (la
// app que corre sería distinta de la del tag). Si la instalación falla, deshace el commit y el tag que creó.
// Si solo falla publicar, la versión queda instalada y se imprime el comando para reintentar.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ID, runVersionsTool, versionsTool } from './app-versions.mjs';

/** Versión siguiente: patch, minor o major. */
export function bumpVersion(version, kind) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim());
  if (!m) throw new Error(`Versión inválida: ${version}`);
  let [maj, min, pat] = m.slice(1).map(Number);
  if (kind === 'major') [maj, min, pat] = [maj + 1, 0, 0];
  else if (kind === 'minor') [min, pat] = [min + 1, 0];
  else pat += 1;
  return `${maj}.${min}.${pat}`;
}

/** package.json o package-lock.json con la versión cambiada (en el lock, la raíz y packages[""]). */
export function withVersion(text, version) {
  const j = JSON.parse(text);
  j.version = version;
  if (j.packages && j.packages['']) j.packages[''].version = version;
  return JSON.stringify(j, null, 2) + '\n';
}

function main() {
  const repo = fs.realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true }).trim();
  const flag = process.argv.slice(2).find((a) => a.startsWith('--')) ?? '--patch';
  const kind = { '--patch': 'patch', '--minor': 'minor', '--major': 'major', '--misma': null }[flag];
  if (kind === undefined) {
    console.error(`Opción desconocida: ${flag}. Usar --patch (por defecto), --minor, --major o --misma.`);
    process.exit(1);
  }
  const FILES = ['package.json', 'package-lock.json'];
  const current = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
  const version = kind ? bumpVersion(current, kind) : current;
  const backup = {};
  let bumped = false;

  function undo() {
    if (!bumped) return;
    console.log(`\nDeshaciendo la versión ${version} (commit y tag recién creados)…`);
    try { git('tag', '-d', `v${version}`); } catch { /* ya no estaba */ }
    try {
      if (git('log', '-1', '--format=%s') === `Versión ${version}`) git('reset', '--soft', 'HEAD~1');
      git('restore', '--staged', ...FILES);
    } catch { /* quedó con los archivos */ }
    for (const [f, text] of Object.entries(backup)) fs.writeFileSync(path.join(repo, f), text);
    console.log(`Quedó en ${current}.`);
  }

  if (kind) {
    try {
      git('rev-parse', '-q', '--verify', `refs/tags/v${version}`);
      console.error(`Ya existe el tag v${version}. Revisar la versión en package.json.`);
      process.exit(1);
    } catch { /* no existe: bien */ }
    const dirty = git('status', '--porcelain', '--untracked-files=no');
    if (dirty) {
      console.error(`Hay cambios sin commitear en archivos del repo:\n${dirty}\nAlphaHouse corre desde esta carpeta: commitealos (o descartalos) antes de sacar la versión. No se cambió nada.`);
      process.exit(1);
    }
    // Sacar versión es publicarla: sin app-versions en esta PC, no hay versión.
    if (!versionsTool('publish.mjs')) {
      console.error('Falta el repo de versiones en esta PC (app-versions): clonarlo y correr `node bin/setup.mjs`. No se cambió nada.');
      process.exit(1);
    }
    if (runVersionsTool('publish.mjs', [APP_ID, '--preflight', '--version', version, '--repo', repo]) !== 0) {
      console.error('\nNo se sacó la versión. No se cambió nada.');
      process.exit(1);
    }
    for (const f of FILES) {
      const p = path.join(repo, f);
      backup[f] = fs.readFileSync(p, 'utf8');
      fs.writeFileSync(p, withVersion(backup[f], version));
    }
    git('add', '--', ...FILES);
    git('commit', '-q', '-m', `Versión ${version}`, '-m', `Sube de ${current} a ${version}.`, '--', ...FILES);
    git('tag', '-a', `v${version}`, '-m', `AlphaHouse ${version}`);
    bumped = true;
    console.log(`Versión ${current} → ${version} (commit y tag v${version}).`);
  } else {
    console.log(`Se reinstala la misma versión: ${version}.`);
  }

  // --- Instalar ---
  const r = spawnSync(process.execPath, [path.join(repo, 'scripts', 'install.mjs')], { cwd: repo, stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) {
    undo();
    console.error('\nNo se pudo instalar.');
    process.exit(1);
  }

  // --- Publicar: sube main y el tag, y escribe la versión en app-versions ---
  if (kind && runVersionsTool('publish.mjs', [APP_ID, '--version', version, '--repo', repo]) !== 0) {
    console.error(
      `\nAlphaHouse ${version} quedó instalada en esta PC pero no se publicó. Para reintentar:\n` +
        `  node "${versionsTool('publish.mjs')}" ${APP_ID} --version ${version} --repo "${repo}"`
    );
    process.exit(1);
  }
}

// Se puede importar (los tests usan bumpVersion y withVersion) sin sacar una versión.
if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
