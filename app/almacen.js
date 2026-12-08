// Lectura y escritura de data/pins.json. Lo escriben la app (quitar, avisos vistos), pin.mjs, la revisión y el
// barrido, a veces a la vez: todo cambio va por `conPines`, que traba, relee y recién ahí aplica y guarda.
'use strict';
const fs = require('fs');

const TRABA_VIEJA_MS = 20000;
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function leerJSON(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return def; }
}

/** Escritura atómica: se escribe al lado y se renombra. En Windows el renombre falla si otro lo está leyendo: reintenta. */
function escribir(file, texto) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, texto, 'utf8');
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { fs.unlinkSync(tmp); } catch {} throw e; }
      dormir(25);
    }
  }
}

/** Un pin por línea: con decenas de miles, la sangría duplicaba el tamaño. */
const escribirPines = (file, pins) => escribir(file, pins.length ? `[\n${pins.map((p) => JSON.stringify(p)).join(',\n')}\n]\n` : '[]\n');
const escribirJSON = (file, valor) => escribir(file, JSON.stringify(valor, null, 2) + '\n');

const vive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** ¿La traba quedó de un proceso que se cortó? Ya no existe, o la tiene hace demasiado (otro programa tomó su número). */
function abandonada(lock) {
  try {
    const edad = Date.now() - fs.statSync(lock).mtimeMs;
    const pid = parseInt(fs.readFileSync(lock, 'utf8'), 10);
    return pid > 0 ? !vive(pid) || edad > TRABA_VIEJA_MS * 6 : edad > TRABA_VIEJA_MS;
  } catch { return false; }
}
/**
 * Saca una traba abandonada. De a uno (con otra traba) y volviendo a mirar adentro: entre que un proceso la ve
 * abandonada y la saca, otro pudo sacarla y tomar la suya, y esa no se toca.
 */
function liberar(lock) {
  const turno = lock + '.turno';
  try { fs.writeFileSync(turno, String(process.pid), { flag: 'wx' }); } catch {
    try { if (Date.now() - fs.statSync(turno).mtimeMs > TRABA_VIEJA_MS) fs.unlinkSync(turno); } catch {}
    return;
  }
  try {
    // Si sigue siendo la misma después de ver que su dueño no está, ya nadie más puede cambiarla.
    const antes = fs.readFileSync(lock, 'utf8');
    if (abandonada(lock) && fs.readFileSync(lock, 'utf8') === antes) fs.unlinkSync(lock);
  } catch {} finally { try { fs.unlinkSync(turno); } catch {} }
}
let cuenta = 0;
function trabar(lock, esperaMs) {
  const hasta = Date.now() + esperaMs;
  const mia = `${process.pid}.${++cuenta}`;
  for (;;) {
    try { fs.writeFileSync(lock, mia, { flag: 'wx' }); return mia; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      if (abandonada(lock)) liberar(lock);
      if (Date.now() > hasta) throw new Error('pins.json está ocupado por otro proceso');
      dormir(20);
    }
  }
}

/**
 * Cambia los pines: `fn` recibe la lista recién leída y devuelve la que hay que guardar (o nada, para no guardar).
 * Si el archivo existe pero no se puede leer, no lo pisa.
 */
function conPines(file, fn, { esperaMs = 10000 } = {}) {
  const lock = file + '.lock';
  const mia = trabar(lock, esperaMs);
  try {
    let pins = [];
    if (fs.existsSync(file)) {
      pins = leerJSON(file, null);
      if (!Array.isArray(pins)) throw new Error('pins.json no se puede leer: no se toca');
    }
    const nuevos = fn(pins);
    if (Array.isArray(nuevos)) escribirPines(file, nuevos);
    return nuevos;
  } finally { try { if (fs.readFileSync(lock, 'utf8') === mia) fs.unlinkSync(lock); } catch {} }
}

const LATIDO_MS = 3 * 60000;
/** ¿Hay un barrido corriendo (data/barrido.json)? Si el proceso murió o no da señales hace rato, no. */
function enCursoVivo(estado, ahora = Date.now()) {
  const e = estado && estado.en_curso;
  if (!e || !e.pid || !(ahora - Date.parse(e.latido) < LATIDO_MS)) return false;
  return vive(e.pid);
}

module.exports = { leerJSON, escribirJSON, escribirPines, conPines, enCursoVivo };
