// AlphaHouse — proceso principal de Electron.
// Ventana con el mapa (izquierda) y una terminal real (derecha) que arranca Claude Code en la raíz del
// proyecto. El mapa vigila data/ (pines, barrios marcados y páginas extra) y se actualiza solo. Al abrir le
// pregunta a app-versions si hay una versión nueva; el pie de la ventana muestra la versión y el aviso.
const { app, BrowserWindow, ipcMain, shell, nativeTheme, session } = require('electron');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const path = require('path');
const fs = require('fs');

// Con la grafía real de la carpeta (Desktop, no desktop): Claude Code guarda la confianza en la carpeta
// distinguiendo mayúsculas, y con otra grafía la vuelve a pedir como si fuera otro proyecto.
const ROOT = (() => { const r = path.resolve(__dirname, '..'); try { return fs.realpathSync.native(r); } catch { return r; } })();
// ALPHAHOUSE_DATA cambia la carpeta de datos (para probar sin tocar los pines del usuario).
const DATA = process.env.ALPHAHOUSE_DATA ? path.resolve(process.env.ALPHAHOUSE_DATA) : path.join(ROOT, 'data');
const PINS = path.join(DATA, 'pins.json');
const UI_STATE = path.join(DATA, 'ui-state.json');
const MARCADOS = path.join(DATA, 'barrios-marcados.json');
const FUENTES = path.join(DATA, 'fuentes.json');
const BARRIDO = path.join(DATA, 'barrido.json');
const ICON = path.join(ROOT, 'assets', 'alphahouse.png');
const APP_ID = 'alphahouse';

let win = null;
let pty = null;
let ptyLib = null;
let ptyError = null;

try {
  ptyLib = require('@lydell/node-pty');
} catch (e) {
  ptyError = e;
}

const { leerJSON: readJSON, escribirJSON: writeJSONAtomic, escribirPines, conPines, enCursoVivo } = require('./almacen');
const AVISOS = require('./avisos');

const send = (channel, value) => { if (win && !win.isDestroyed()) win.webContents.send(channel, value); };

// ---------- terminal ----------
function shellCommand() {
  // Arranca Claude Code y, si se cierra, deja una shell abierta para volver a lanzarlo.
  if (process.platform === 'win32') {
    // Abierta desde el Explorador (doble clic, acceso directo), la app puede heredar un PATH sin la parte
    // del usuario: en esta máquina el Explorador tiene solo el PATH de sistema, y `claude` vive en
    // %USERPROFILE%\.local\bin, que está en el del usuario. Se rearma el PATH desde el registro antes de
    // arrancarlo, como hace Windows Terminal.
    const pathDelRegistro = "$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')";
    return { file: 'powershell.exe', args: ['-NoLogo', '-NoExit', '-Command', `${pathDelRegistro}; claude`] };
  }
  const sh = process.env.SHELL || '/bin/bash';
  return { file: sh, args: ['-l', '-c', `claude; exec ${sh} -l`] };
}

function startPty(cols = 100, rows = 30) {
  if (!ptyLib) return;
  if (pty) { try { pty.kill(); } catch {} pty = null; }
  const { file, args } = shellCommand();
  const env = { ...process.env, COLORTERM: 'truecolor', TERM_PROGRAM: 'alphahouse' };
  delete env.ELECTRON_RUN_AS_NODE;
  pty = ptyLib.spawn(file, args, { name: 'xterm-256color', cols, rows, cwd: ROOT, env });
  const me = pty;
  pty.onData((d) => send('pty:data', d));
  pty.onExit(({ exitCode }) => {
    if (pty === me) pty = null;
    send('pty:exit', exitCode);
  });
}

ipcMain.handle('pty:start', (_e, { cols, rows }) => {
  if (!ptyLib) return { ok: false, error: String(ptyError && ptyError.message || ptyError) };
  startPty(cols, rows);
  return { ok: true, cwd: ROOT };
});
ipcMain.on('pty:input', (_e, data) => { if (pty) pty.write(data); });
ipcMain.on('pty:resize', (_e, { cols, rows }) => {
  if (pty && cols > 0 && rows > 0) { try { pty.resize(cols, rows); } catch {} }
});

// ---------- barrios marcados y páginas extra ----------
// data/barrios-marcados.json y data/fuentes.json (formato en datos.js) son del usuario: no van al repo y se
// pueden editar a mano, la app los vigila.
const { limpiarMarcados, limpiarFuentes } = require('./datos');
const leerMarcados = () => limpiarMarcados(readJSON(MARCADOS, {}));
const leerFuentes = () => limpiarFuentes(readJSON(FUENTES, []));

// ---------- datos y pines ----------
ipcMain.handle('data:get', () => ({
  barrios: [...readJSON(path.join(DATA, 'barrios.json'), []), ...readJSON(path.join(DATA, 'barrios-maldonado.json'), [])],
  contexto: readJSON(path.join(DATA, 'contexto.json'), []),
  privados: readJSON(path.join(DATA, 'barrios-privados.json'), []),
  zonas: readJSON(path.join(DATA, 'zonas.json'), {}),
  pins: readJSON(PINS, []),
  marcados: leerMarcados(),
  fuentes: leerFuentes(),
  barrido: estadoBarrido(),
  version: app.getVersion(),
  nombre: app.getName(),
  root: ROOT
}));

// Quitar un pin lo descarta: no vuelve en el próximo barrido. Las dos operaciones de un mismo número se van juntas.
ipcMain.handle('pins:remove', (_e, id) => {
  conPines(PINS, (pins) => {
    const p = pins.find((x) => x.id === id);
    if (!p) return undefined;
    const fecha = new Date().toISOString();
    for (const x of pins) if (!AVISOS.descartado(x) && (x === p || AVISOS.mismaPublicacion(x, p))) AVISOS.descartar(x, fecha);
    return pins;
  });
});

// Avisos de cambio de precio vistos (ids, o todos si no se pasa ninguno). El histórico queda.
ipcMain.handle('pins:visto', (_e, ids) => {
  const cuales = new Set(Array.isArray(ids) ? ids : []);
  conPines(PINS, (pins) => {
    for (const p of pins) if (p.cambio_precio && (!cuales.size || cuales.has(p.id))) p.cambio_precio.visto = true;
    return pins;
  });
});

// Una vencida o una descartada vuelve al mapa. La descartada, con la otra operación del mismo número si la tiene.
ipcMain.handle('pins:reactivar', (_e, id) => {
  conPines(PINS, (pins) => {
    const p = pins.find((x) => x.id === id);
    if (!p) return undefined;
    const era = AVISOS.descartado(p);
    for (const x of pins) if (x === p || (era && AVISOS.descartado(x) && AVISOS.mismaPublicacion(x, p))) AVISOS.restaurar(x);
    return pins;
  });
});

// ---------- revisar una publicación (botón "Actualizar" de la grilla) ----------
// tools/revisar.mjs con ese id, como proceso aparte. De a una por vez: tocar varios botones seguidos hace cola, así no
// se le piden varias páginas juntas al mismo portal. Devuelve el resumen de --json, o { error }.
let colaRevisar = Promise.resolve();
function revisarUna(id) {
  return new Promise((resolve) => {
    let out = '', err = '', listo = false;
    const fin = (r) => { if (!listo) { listo = true; resolve(r); } };
    let hijo;
    try {
      hijo = spawn(process.execPath, [path.join(ROOT, 'tools', 'revisar.mjs'), '--json', id], { cwd: ROOT, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ALPHAHOUSE_DATA: DATA } });
    } catch (e) { return fin({ error: e.message }); }
    const reloj = setTimeout(() => { try { hijo.kill(); } catch {} fin({ error: 'tardó más de 2 minutos' }); }, 120000);
    hijo.stdout.on('data', (d) => { out += d; });
    hijo.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    hijo.on('error', (e) => { clearTimeout(reloj); fin({ error: e.message }); });
    hijo.on('exit', (code) => {
      clearTimeout(reloj);
      if (/No encontré esos ids/.test(out)) return fin({ revisadas: 0 });
      try { return fin(JSON.parse(out)); } catch {}
      const ls = err.trim().split('\n');
      fin({ error: ls.find((l) => /Error/.test(l)) || ls[ls.length - 1] || `terminó con código ${code}` });
    });
  });
}
ipcMain.handle('pins:revisar', (_e, id) => {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return { error: 'id inválido' };
  const turno = colaRevisar.then(() => revisarUna(id));
  colaRevisar = turno.catch(() => {});
  return turno;
});

// ---------- barrido ----------
// tools/barrer.mjs corre como proceso aparte (la app no se traba) y deja por dónde va en data/barrido.json, que la app
// vigila. Se cancela cerrándole la entrada: guarda lo leído y termina. Si la app se cierra, pasa lo mismo (lanzar.js).
const { lanzar } = require('./lanzar');
let barrido = null;
function estadoBarrido() {
  const s = readJSON(BARRIDO, {}) || {};
  return { ultimo: s.ultimo || null, cotizacion: s.cotizacion || null, en_curso: barrido || enCursoVivo(s) ? s.en_curso || null : null, propio: !!barrido };
}
ipcMain.handle('barrido:estado', estadoBarrido);
ipcMain.handle('barrido:iniciar', (_e, zona) => {
  if (barrido || enCursoVivo(readJSON(BARRIDO, {}))) return { ok: false, error: 'Ya hay uno corriendo.' };
  let error = '';
  const desde = new Date().toISOString();
  try { barrido = lanzar({ exec: process.execPath, raiz: ROOT, datos: DATA, zona, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); } catch (e) { barrido = null; return { ok: false, error: e.message }; }
  const yo = barrido;
  const terminar = (motivo) => {
    if (barrido !== yo) return;
    barrido = null;
    // Si se cortó sin avisar, el estado no puede quedar "en curso".
    const s = readJSON(BARRIDO, {}) || {};
    if ((s.en_curso && s.en_curso.pid === yo.pid) || (motivo && !((s.ultimo || {}).fin > desde))) {
      try { writeJSONAtomic(BARRIDO, { ...s, en_curso: null, ultimo: { ...(s.ultimo || {}), fin: new Date().toISOString(), zona: zona || null, estado: 'error', nuevos: 0, cambios: 0, vencidos: 0, descartados: 0, notas: [motivo || 'el barrido se cortó'] } }); } catch {}
    }
    send('barrido:estado', estadoBarrido());
  };
  yo.stderr.on('data', (d) => { error = (error + d).slice(-4000); });
  yo.on('error', (e) => terminar(e.message));
  yo.on('exit', (code) => { const ls = error.trim().split('\n'); terminar(code ? ls.find((l) => /Error/.test(l)) || ls[0] || 'el barrido se cortó' : ''); });
  return { ok: true };
});
ipcMain.on('barrido:cancelar', () => { if (barrido) { try { barrido.stdin.end('cancelar\n'); } catch {} } });

ipcMain.handle('marcados:set', (_e, m) => {
  const limpio = limpiarMarcados(m);
  writeJSONAtomic(MARCADOS, limpio);
  return limpio;
});

ipcMain.handle('fuentes:set', (_e, list) => {
  const limpio = limpiarFuentes(list);
  writeJSONAtomic(FUENTES, limpio);
  return limpio;
});

let uiTimer = null;
ipcMain.on('ui:state', (_e, state) => {
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => {
    try { writeJSONAtomic(UI_STATE, { ...state, actualizado: new Date().toISOString() }); } catch {}
  }, 400);
});

ipcMain.on('open:external', (_e, url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
});

// Se vigila la carpeta (no los archivos) porque las escrituras atómicas reemplazan el archivo.
const VIGILADOS = {
  'pins.json': () => { const v = readJSON(PINS, null); if (v) send('pins:update', v); },
  'barrios-marcados.json': () => send('marcados:update', leerMarcados()),
  'fuentes.json': () => send('fuentes:update', leerFuentes()),
  'barrido.json': () => send('barrido:estado', estadoBarrido())
};
const timers = {};
function watchData() {
  if (!fs.existsSync(PINS)) escribirPines(PINS, []);
  fs.watch(DATA, (_ev, name) => {
    const names = name ? [name] : Object.keys(VIGILADOS);
    for (const n of names) {
      if (!VIGILADOS[n]) continue;
      clearTimeout(timers[n]);
      timers[n] = setTimeout(VIGILADOS[n], 150);
    }
  });
}

// ---------- ¿la ventana quedó vieja? ----------
// La app corre desde esta carpeta y carga todo al abrir: si el código cambia después, sigue con el que cargó.
const { huella } = require('./huella');
const HUELLA = huella(ROOT);
const CADA_MS = 60000;
let codigo = { viejo: false, version: app.getVersion() };
function revisarCodigo() {
  const ahora = huella(ROOT);
  if (!HUELLA || !ahora) return; // no se pudo leer (a mitad de una actualización): se mira en la próxima
  const nuevo = { viejo: ahora !== HUELLA, version: (readJSON(path.join(ROOT, 'package.json'), {}) || {}).version || '' };
  if (nuevo.viejo === codigo.viejo && nuevo.version === codigo.version) return;
  codigo = nuevo;
  send('codigo:estado', codigo);
}
ipcMain.handle('codigo:estado', () => { revisarCodigo(); return codigo; });

// ---------- versión (app-versions) ----------
// scripts/app-versions.mjs sabe dónde está el repo de versiones en esta PC. Si no hay, no se chequea nada.
let versions = null;
let statusFile = null;

function runNode(script, args) {
  // Electron hace de Node con ELECTRON_RUN_AS_NODE. Separado y sin ventana: si la app se cierra, el chequeo
  // (y la actualización que arranca) sigue. Sus hijos ocultan la ventana (windowsHide) en app-versions.
  try {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    });
    child.on('error', () => {});
    child.unref();
  } catch {}
}

function sendStatus() {
  if (!statusFile) return;
  send('version:status', readJSON(statusFile, null));
}

async function versionCheck() {
  try {
    versions = await import(pathToFileURL(path.join(ROOT, 'scripts', 'app-versions.mjs')).href);
    // Dónde está el código de AlphaHouse en esta PC (si la carpeta se movió o se renombró, se corrige solo).
    versions.registerHere(ROOT);
  } catch { return; }
  const check = versions.versionsTool('check.mjs');
  if (!check || !fs.existsSync(check)) return;
  statusFile = path.join(versions.versionsHome(), 'status', `${APP_ID}.json`);
  runNode(check, [APP_ID, '--current', app.getVersion()]);
  // El estado lo escriben check.mjs y update.mjs a medida que avanzan.
  try {
    fs.mkdirSync(path.dirname(statusFile), { recursive: true });
    let t = null;
    fs.watch(path.dirname(statusFile), (_ev, name) => {
      if (name && name !== path.basename(statusFile)) return;
      clearTimeout(t);
      t = setTimeout(sendStatus, 200);
    });
  } catch {}
}

ipcMain.handle('version:status', () => (statusFile ? readJSON(statusFile, null) : null));
ipcMain.on('version:retry', (_e, version) => {
  const update = versions && versions.versionsTool('update.mjs');
  if (update && fs.existsSync(update) && /^\d+\.\d+\.\d+$/.test(String(version))) runNode(update, [APP_ID, '--version', String(version)]);
});

// ---------- ventana ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1680,
    height: 1000,
    minWidth: 980,
    minHeight: 620,
    title: `AlphaHouse ${app.getVersion()}`,
    icon: fs.existsSync(ICON) ? ICON : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14191b' : '#f6f4ef',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//i.test(url)) shell.openExternal(url); }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; if (pty) { try { pty.kill(); } catch {} pty = null; } });
}

// Mapa base: las teselas de CARTO ahora piden clave ("API KEY REQUIRED"), así que se usan las de
// OpenStreetMap. Su política exige que una app se identifique: con el User-Agent de Chromium y sin
// Referer (la página es file://) devuelven "403 Access blocked". https://operations.osmfoundation.org/policies/tiles/
function identifyTileRequests() {
  const ua = `AlphaHouse/${app.getVersion()} (app de escritorio personal; Electron ${process.versions.electron})`;
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*'] }, (details, cb) => {
    cb({ requestHeaders: { ...details.requestHeaders, 'User-Agent': ua } });
  });
}

app.setName('AlphaHouse');
app.whenReady().then(() => {
  identifyTileRequests();
  createWindow();
  watchData();
  versionCheck();
  setInterval(revisarCodigo, CADA_MS);
  app.on('browser-window-focus', revisarCodigo);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => {
  if (pty) { try { pty.kill(); } catch {} }
  if (process.platform !== 'darwin') app.quit();
});
