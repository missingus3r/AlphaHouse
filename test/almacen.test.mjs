import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const A = require('../app/avisos.js');
const ALM = require('../app/almacen.js');
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ah-'));
const IC = (slug, n) => `https://www.infocasas.com.uy/${slug}/${n}`;
const pin = (extra = {}) => ({ id: 'a1', titulo: 'Casa', url: IC('casa-linda', 193169563), operacion: 'venta', lat: -34.88, lon: -56.12, precision: 'exacta', ubicacion_fuente: 'x', precio: 1, moneda: 'USD', ...extra });

test('avisos: el número sale de la dirección de InfoCasas y no de otros portales', () => {
  assert.equal(A.numero(IC('casa-linda', 193169563)), '193169563');
  assert.equal(A.numero('https://www.infocasas.com.uy/casa-2024-linda/193169563?utm=1'), '193169563');
  assert.equal(A.numero('https://www.gallito.com.uy/x-inmuebles-23949883'), null);
  assert.equal(A.numero(undefined), null);
});

test('avisos: es el mismo aunque cambie el título; venta y alquiler del mismo número no', () => {
  assert.ok(A.mismo(pin(), pin({ url: IC('casa-linda-rebajada', 193169563) })));
  assert.ok(A.mismo(pin({ operacion: undefined }), pin()), 'sin operación cuenta como venta');
  assert.ok(!A.mismo(pin(), pin({ operacion: 'alquiler' })));
  assert.ok(!A.mismo(pin(), pin({ url: IC('otra', 193169564) })));
  assert.ok(A.mismo({ url: 'https://x.uy/a' }, { url: 'https://x.uy/a' }));
  assert.ok(!A.mismo({ url: undefined }, { url: undefined }));
});

test('avisos: descartar lo saca de activos y restaurar lo vuelve, también desde vencida', () => {
  const p = A.descartar(pin(), '2026-11-29T10:00:00.000Z');
  assert.ok(A.descartado(p) && !A.activo(p) && !A.vencido(p));
  assert.deepEqual(p.descartada, { fecha: '2026-11-29T10:00:00.000Z' });
  A.restaurar(p);
  assert.ok(A.activo(p));
  assert.equal(p.descartada, undefined);
  const v = A.descartar(pin({ estado: 'vencida', vencida: { fecha: 'f', motivo: 'm' } }), 'g');
  assert.ok(A.descartado(v) && !A.vencido(v));
  A.restaurar(v);
  assert.equal(v.estado, undefined);
  assert.equal(v.vencida, undefined);
});

test('almacén: un pin por línea, JSON válido, y la lista vacía también', () => {
  const f = path.join(carpeta(), 'pins.json');
  ALM.escribirPines(f, [pin(), pin({ id: 'b2' })]);
  const txt = fs.readFileSync(f, 'utf8');
  assert.equal(txt.trim().split('\n').length, 4);
  assert.deepEqual(ALM.leerJSON(f, null).map((p) => p.id), ['a1', 'b2']);
  ALM.escribirPines(f, []);
  assert.deepEqual(ALM.leerJSON(f, null), []);
  assert.deepEqual(ALM.leerJSON(path.join(carpeta(), 'no.json'), 'def'), 'def');
});

test('almacén: conPines relee lo último escrito, guarda lo que devuelve y suelta la traba', () => {
  const f = path.join(carpeta(), 'pins.json');
  ALM.escribirPines(f, [pin()]);
  ALM.escribirPines(f, [pin(), pin({ id: 'b2' })]);
  ALM.conPines(f, (pins) => { assert.equal(pins.length, 2); return pins.filter((p) => p.id !== 'a1'); });
  assert.deepEqual(ALM.leerJSON(f, []).map((p) => p.id), ['b2']);
  const antes = fs.statSync(f).mtimeMs;
  assert.equal(ALM.conPines(f, () => undefined), undefined);
  assert.equal(fs.statSync(f).mtimeMs, antes, 'sin devolver nada no escribe');
  assert.throws(() => ALM.conPines(f, () => { throw new Error('x'); }), /x/);
  assert.ok(!fs.existsSync(f + '.lock'));
});

test('almacén: si hay una traba viva espera, y una vieja no bloquea', () => {
  const f = path.join(carpeta(), 'pins.json');
  ALM.escribirPines(f, [pin()]);
  fs.writeFileSync(f + '.lock', 'otro');
  const t0 = Date.now();
  assert.throws(() => ALM.conPines(f, (p) => p, { esperaMs: 300 }), /ocupad/);
  assert.ok(Date.now() - t0 >= 250);
  const vieja = new Date(Date.now() - 60000);
  fs.utimesSync(f + '.lock', vieja, vieja);
  ALM.conPines(f, (p) => [...p, pin({ id: 'c3' })]);
  assert.equal(ALM.leerJSON(f, []).length, 2);
});

test('almacén: un pins.json ilegible no se pisa', () => {
  const f = path.join(carpeta(), 'pins.json');
  fs.writeFileSync(f, '[{"id": cortado');
  assert.throws(() => ALM.conPines(f, (p) => [...p, pin()]), /pins\.json/);
  assert.equal(fs.readFileSync(f, 'utf8'), '[{"id": cortado');
});

// ---------- pin.mjs ----------
function correr(dir, ...args) {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'tools', 'pin.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ALPHAHOUSE_DATA: dir } });
  return { ...r, salida: r.stdout + r.stderr };
}
function datos(pins) {
  const d = carpeta();
  for (const f of ['barrios.json', 'barrios-privados.json', 'zonas.json']) fs.copyFileSync(path.join(RAIZ, 'data', f), path.join(d, f));
  ALM.escribirPines(path.join(d, 'pins.json'), pins);
  return d;
}
const leer = (d) => ALM.leerJSON(path.join(d, 'pins.json'), []);

test('pin.mjs: remove descarta, add del mismo aviso no lo vuelve y reactivar sí', () => {
  const d = datos([pin(), pin({ id: 'b2', url: IC('otra', 193169564) })]);
  assert.match(correr(d, 'remove', 'a1').salida, /[Dd]escartad/);
  assert.equal(leer(d).length, 2);
  assert.ok(A.descartado(leer(d)[0]));
  const r = correr(d, 'add', '--json', JSON.stringify(pin({ id: undefined, url: IC('con-otro-titulo', 193169563), precio: 2 })));
  assert.match(r.salida, /descartad/);
  assert.equal(leer(d).length, 2);
  assert.ok(A.descartado(leer(d)[0]));
  assert.match(correr(d, 'list', '--descartados').salida, /a1/);
  assert.doesNotMatch(correr(d, 'list').salida, /^a1/m);
  correr(d, 'reactivar', 'a1');
  assert.ok(A.activo(leer(d)[0]));
});

test('pin.mjs: add con el mismo número y otro título actualiza en vez de duplicar', () => {
  const d = datos([pin({ precio: 100 })]);
  correr(d, 'add', '--json', JSON.stringify(pin({ id: undefined, url: IC('con-otro-titulo', 193169563), precio: 90 })));
  assert.equal(leer(d).length, 1);
  assert.equal(leer(d)[0].id, 'a1');
  assert.deepEqual(leer(d)[0].historial_precios.map((h) => h.precio), [100, 90]);
});

test('pin.mjs: list filtra y pone un tope', () => {
  const muchos = Array.from({ length: 130 }, (_, i) => pin({ id: `p${i}`, url: IC('x', 190000000 + i), barrio: i < 5 ? 'Buceo' : 'Malvín', tipo: i % 2 ? 'casa' : 'apartamento', ...(i < 3 ? { origen: 'barrido' } : {}) }));
  const d = datos(muchos);
  const filas = (s) => s.split('\n').filter((l) => /^p\d+ /.test(l)).length;
  const todo = correr(d, 'list').salida;
  assert.equal(filas(todo), 100);
  assert.match(todo, /100 de 130/);
  assert.equal(filas(correr(d, 'list', '--barrio', 'buceo').salida), 5);
  assert.equal(filas(correr(d, 'list', '--tipo', 'casa', '--limite', '10').salida), 10);
  assert.equal(filas(correr(d, 'list', '--origen', 'barrido').salida), 3);
  assert.equal(JSON.parse(correr(d, 'list', '--json', '--barrio', 'Buceo').stdout).length, 5);
});

test('pin.mjs: clear --yes borra todo, descartados incluidos', () => {
  const d = datos([pin(), A.descartar(pin({ id: 'b2', url: IC('otra', 193169564) }), 'f')]);
  correr(d, 'clear', '--yes');
  assert.deepEqual(leer(d), []);
});
