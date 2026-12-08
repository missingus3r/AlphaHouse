// Lanza el barrido (tools/barrer.mjs) como proceso aparte. `detached` hace falta en Windows: un hijo común muere con
// la app sin guardar; así, al cerrarse la app se le cierra la entrada, guarda lo leído y termina solo.
'use strict';
const { spawn } = require('child_process');
const path = require('path');

/** exec: node (o Electron con ELECTRON_RUN_AS_NODE en env). datos: la carpeta data. Devuelve el proceso. */
function lanzar({ exec, raiz, datos, zona, env }) {
  const args = [path.join(raiz, 'tools', 'barrer.mjs'), '--desde-app'];
  if (typeof zona === 'string' && zona && !zona.startsWith('--')) args.push(zona);
  const hijo = spawn(exec, args, { cwd: raiz, detached: true, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true, env: { ...env, ALPHAHOUSE_DATA: datos } });
  hijo.stdin.on('error', () => {});
  return hijo;
}

module.exports = { lanzar };
