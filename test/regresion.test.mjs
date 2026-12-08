// Lo que encontró la revisión final (29/11/2026): cada prueba reproduce un caso y lo deja fijado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { barrer, candidatosABaja, fusionar } from '../tools/barrido.mjs';
import { aPin, leerListado } from '../tools/infocasas.mjs';
import { contexto, ubicar } from '../tools/ubicar.mjs';
import { registrarPrecio } from '../tools/pines.mjs';
import { vigencia } from '../tools/ficha.mjs';

const require = createRequire(import.meta.url);
const A = require('../app/avisos.js');
const F = require('../app/filtros.js');
const ALM = require('../app/almacen.js');
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leerDato = (f) => JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', f), 'utf8'));
const M = JSON.parse(fs.readFileSync(path.join(RAIZ, 'test', 'muestras', 'infocasas.json'), 'utf8'));
const GEO = { barrios: leerDato('barrios.json'), privados: leerDato('barrios-privados.json'), zonas: leerDato('zonas.json'), tabla: leerDato('infocasas.json') };
const F1 = '2026-11-29T10:00:00.000Z', F2 = '2026-11-30T10:00:00.000Z', F3 = '2026-12-01T10:00:00.000Z';
const BUCEO = { latitude: -34.8889355, longitude: -56.1255583, pointType: false };
const usd = (n) => ({ amount: n, hidePrice: false, currency: { name: 'U$S', rate: 1 } });
const fila = (extra = {}, base = M.casa) => ({ ...structuredClone(base), ...BUCEO, duplicated: [], link: `/aviso/${extra.id}`, ...extra });
const listo = (d) => ({ ...aPin(d), zonas: ['BUCEO'], listado: 'montevideo/buceo', barrio: 'Buceo', lat: -34.888936, lon: -56.125558, precision: 'exacta', ubicacion_fuente: 'x' });
const fus = (pins, filas, fecha = F1) => fusionar(pins, filas.map(listo), { fecha, corrida: fecha });
const proyecto = (id, extra = {}) => fila({ id, isProject: true, project: { id: 15000777 }, commercial_units: [{ id: 2000001, bedrooms: 1, price: usd(100000) }, { id: 2000002, bedrooms: 2, price: usd(150000) }], ...extra }, M.proyecto);

// ---------- avisos sin número en el link ----------
// Links reales de proyectos (29/11/2026).
const SIN_NUMERO = ['proyectos/domus?&legacy=0', 'proyectos/bio-botanico', '/proyectos/sky-polo', '/proyectos/x/9142', '/proyectos/y/7235'];
const sinNumero = () => SIN_NUMERO.map((link, i) => proyecto(9142 + i, { link, project: { id: 9142 + i } }));

test('sin número: la dirección sale bien y cada barrido los reconoce', () => {
  assert.equal(aPin(sinNumero()[0]).url, 'https://www.infocasas.com.uy/proyectos/domus?&legacy=0');
  assert.equal(aPin(sinNumero()[1]).url, 'https://www.infocasas.com.uy/proyectos/bio-botanico');
  const uno = fus([], sinNumero());
  assert.equal(uno.res.nuevos, 5);
  const dos = fus(uno.pins, sinNumero(), F2);
  assert.deepEqual([dos.res.nuevos, dos.pins.length], [0, 5]);
});

test('sin número: descartados no vuelven, y quitar uno no se lleva a otro', () => {
  const pins = fus([], sinNumero()).pins;
  A.descartar(pins[2], F1);
  const r = fus(pins, sinNumero(), F2);
  assert.equal(r.pins.filter(A.activo).length, 4);
  assert.equal(r.res.descartados, 1);
  assert.ok(!A.mismaPublicacion(pins[0], pins[1]) && A.mismaPublicacion(pins[2], { url: 'https://www.infocasas.com.uy/proyectos/sky-polo/' }));
  assert.ok(!A.mismaPublicacion({ url: undefined }, { url: undefined }));
});

test('sin número: uno que ya cargó Claude por su dirección se actualiza', () => {
  const r = fus([{ id: 'abc', titulo: 'Sky', url: 'https://www.infocasas.com.uy/proyectos/sky-polo', operacion: 'venta', tipo: 'proyecto' }], [sinNumero()[2]]);
  assert.deepEqual(r.pins.map((p) => p.id), ['abc']);
});

test('los repetidos que ya hubiera con la misma identidad se juntan', () => {
  const uno = fus([], [fila({ id: 1000001 })]).pins;
  assert.equal(fus([...uno, structuredClone(uno[0])], [fila({ id: 1000001 })], F2).pins.length, 1);
});

// ---------- descartados ----------
function datos(pins) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-'));
  for (const f of ['barrios.json', 'barrios-privados.json', 'zonas.json', 'infocasas.json']) fs.copyFileSync(path.join(RAIZ, 'data', f), path.join(d, f));
  ALM.escribirPines(path.join(d, 'pins.json'), pins);
  return d;
}
const leer = (d) => ALM.leerJSON(path.join(d, 'pins.json'), []);
const pinmjs = (dir, ...args) => { const r = spawnSync(process.execPath, [path.join(RAIZ, 'tools', 'pin.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ALPHAHOUSE_DATA: dir } }); return r.stdout + r.stderr; };
const cargable = (extra = {}) => JSON.stringify({ titulo: 'x', url: 'https://www.infocasas.com.uy/a/1000100', lat: -34.88, lon: -56.12, precision: 'calle', ubicacion_fuente: 'geocodificada', ...extra });

test('descartados: add no los vuelve aunque no diga la operación o diga la otra', () => {
  for (const op of ['alquiler', 'venta']) {
    const d = datos([A.descartar({ id: 'ic1', url: 'https://www.infocasas.com.uy/a/1000100', operacion: op, portal_id: '1000100' }, F1)]);
    for (const o of [undefined, 'venta', 'alquiler']) assert.match(pinmjs(d, 'add', '--json', cargable({ operacion: o })), /descartó/);
    assert.equal(leer(d).length, 1);
    assert.ok(A.descartado(leer(d)[0]));
  }
});

test('descartados: vencer no les cambia el estado', () => {
  const d = datos([A.descartar({ id: 'ic1', url: 'https://www.infocasas.com.uy/a/1000100', operacion: 'venta' }, F1)]);
  assert.match(pinmjs(d, 'vencer', 'ic1', 'x'), /descart/);
  assert.ok(A.descartado(leer(d)[0]));
});

test('descartados: remove de uno sin número descarta solo ese', () => {
  const d = datos(fus([], sinNumero()).pins);
  pinmjs(d, 'remove', leer(d)[0].id);
  assert.equal(leer(d).filter(A.descartado).length, 1);
});

// ---------- lo que corrige Claude ----------
test('un pin del barrido que Claude corrige con add ya no lo pisa el barrido', () => {
  const d = datos(fus([], [fila({ id: 1000100, price: usd(200000) })]).pins);
  pinmjs(d, 'add', '--json', cargable({ titulo: 'Corregido', descripcion: 'nota' }));
  const r = fus(leer(d), [fila({ id: 1000100, price: usd(190000), title: 'Del portal' })], F2);
  const p = r.pins[0];
  assert.equal(r.pins.length, 1);
  assert.deepEqual([p.titulo, p.descripcion, p.precision, p.precio], ['Corregido', 'nota', 'calle', 190000]);
});

// ---------- proyectos ----------
test('proyecto: uno vencido que vuelve con otro número reaparece con ese número y su link', () => {
  const pins = fus([], [proyecto(2000050)]).pins;
  Object.assign(pins[0], { estado: 'vencida', vencida: { fecha: F1, motivo: 'x' } });
  const r = fus(pins, [proyecto(2000060)], F2);
  assert.equal(r.pins.length, 1);
  assert.ok(A.activo(r.pins[0]));
  assert.deepEqual([r.pins[0].portal_id, r.pins[0].url, r.res.volvieron], ['2000060', 'https://www.infocasas.com.uy/aviso/2000060', 1]);
});

test('proyecto: con los dos números publicados se queda con el que tenía', () => {
  const pins = fus([], [proyecto(2000050)]).pins;
  for (const orden of [[proyecto(2000060), proyecto(2000050)], [proyecto(2000050), proyecto(2000060)]]) {
    const r = fus(structuredClone(pins), orden, F2);
    assert.deepEqual(r.pins.map((p) => p.portal_id), ['2000050']);
  }
});

test('proyecto: si las unidades de 1 o más ocultan el precio no muestra el del monoambiente', () => {
  const p = aPin(proyecto(2000070, { price: usd(90000), commercial_units: [{ id: 1, bedrooms: 0, price: usd(90000) }, { id: 2, bedrooms: 1, price: { amount: 0, hidePrice: true } }] }));
  assert.ok(!('precio' in p) && !('precio_usd' in p) && !('moneda' in p));
});

test('proyecto cargado por Claude: el precio nuevo dice "desde"', () => {
  const r = fus([{ id: 'abc', tipo: 'proyecto', url: 'https://www.infocasas.com.uy/aviso/2000050', operacion: 'venta', precio: 95000, moneda: 'USD' }], [proyecto(2000050)]);
  assert.deepEqual([r.pins[0].precio, r.pins[0].precio_desde], [100000, true]);
});

// ---------- bajas ----------
test('bajas: solo los que salieron de un listado leído entero en esta corrida', () => {
  const p = (id, listado, extra = {}) => ({ id: `ic${id}`, portal_id: String(id), url: `https://www.infocasas.com.uy/a/${id}`, operacion: 'venta', zonas: ['PUNTA GORDA'], listado, visto: F1, origen: 'barrido', ...extra });
  const pins = [p(3000001, 'montevideo/punta-gorda'), p(3000002, 'montevideo/carrasco'), p(3000003, undefined)];
  const c = candidatosABaja(pins, { corrida: F2, completos: { venta: new Set(['montevideo/punta-gorda']), alquiler: new Set() } });
  assert.deepEqual(c.map((x) => x.id), ['ic3000001']);
});

const pagina = (data, total = data.length) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total, lastPage: 1 } } } } } })}</script>`;
const soloBuceo = (extra = {}) => contexto({ ...GEO, tabla: { slugs: { 'montevideo/buceo': { zona: 'BUCEO' }, ...extra } }, marcados: {} });
async function conBajas(n, verificar) {
  let est = fus([], Array.from({ length: n }, (_, i) => fila({ id: 4000100 + i }))).pins;
  const abiertos = [];
  const vivo = fila({ id: 4999999 });
  const res = await barrer({ c: soloBuceo(), fecha: F2, pedir: async (url) => ({ final: url, status: 200, html: pagina(/venta/.test(url) ? [vivo] : []) }), cambiar: (fn) => { const r = fn(est); if (r) est = r; },
    verificar: async ([u]) => { abiertos.push(u); return [verificar(u)]; } });
  return { res, est, abiertos };
}

test('bajas: un bloqueo corta la comprobación y varias fallas seguidas también', async () => {
  const b = await conBajas(8, (u) => ({ url: u, estado: 'bloqueado', publicacion: 'desconocida' }));
  assert.equal(b.abiertos.length, 1);
  const e = await conBajas(8, (u) => ({ url: u, estado: 'error', publicacion: 'desconocida' }));
  assert.equal(e.abiertos.length, 3);
  assert.ok(e.est.every(A.activo));
  assert.match(e.res.notas.join(' '), /bajas/);
});

test('bajas: lo que no se puede decidir queda anotado y no tapa la cola', async () => {
  const r = await conBajas(2, (u) => ({ url: u, estado: 'ok', publicacion: 'dudosa' }));
  assert.ok(r.est.filter((p) => p.visto === F1).every((p) => A.activo(p) && p.revisada === F2));
});

test('vigencia: un error o una redirección a cualquier lado no es una baja', () => {
  const url = 'https://www.infocasas.com.uy/a/194175190';
  const v = (final, status) => vigencia({ url, final, status }).estado;
  assert.equal(v('https://www.infocasas.com.uy/mantenimiento', 503), 'dudosa');
  assert.equal(v('https://www.infocasas.com.uy/mantenimiento', 200), 'dudosa');
  assert.equal(v('https://www.infocasas.com.uy/', 200), 'dudosa');
  assert.equal(v('https://www.infocasas.com.uy/login', 200), 'dudosa');
  assert.equal(v(url, 500), 'dudosa');
  assert.equal(v(url, 404), 'vencida');
  assert.equal(v('https://www.infocasas.com.uy/venta/casas/montevideo/buceo', 200), 'vencida');
  assert.equal(v('https://www.infocasas.com.uy/venta/apartamentos?addeletedid=194175190', 200), 'vencida');
});

test('listado: una página 200 con captcha es un bloqueo', () => {
  const u = 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo';
  assert.equal(leerListado({ pedida: u, final: u, status: 200, html: '<html><form id="captcha">Verificá que no sos un robot</form></html>' }).estado, 'bloqueado');
  assert.equal(leerListado({ pedida: u, final: u, status: 200, html: '<html>hola</html>' }).estado, 'error');
});

// ---------- guardado ----------
test('guardado: si falla, lo leído no se pierde y se guarda en el siguiente', async () => {
  let est = [], veces = 0;
  const c = soloBuceo();
  await barrer({ c, fecha: F2, pedir: async (url) => ({ final: url, status: 200, html: pagina(/venta/.test(url) ? [fila({ id: 4000900 })] : []) }), verificar: async () => [],
    cambiar: (fn) => { if (veces++ === 0) throw new Error('pins.json está ocupado por otro proceso'); const r = fn(est); if (r) est = r; } });
  assert.equal(est.length, 1);
});

test('listado de venta en cero: se avisa', async () => {
  const r = await barrer({ c: soloBuceo(), fecha: F2, pedir: async (url) => ({ final: url, status: 200, html: pagina([]) }), cambiar: () => {}, verificar: async () => [] });
  assert.match(r.notas.join(' '), /sin avisos/);
});

test('almacén: una traba fresca de un proceso muerto no bloquea', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ah-')), 'pins.json');
  ALM.escribirPines(f, []);
  fs.writeFileSync(f + '.lock', '999999999');
  const t = Date.now();
  ALM.conPines(f, () => [{ id: 'a' }], { esperaMs: 3000 });
  assert.ok(Date.now() - t < 1500);
  assert.equal(ALM.leerJSON(f, []).length, 1);
});

/** Varios procesos a la vez suman un pin cada uno: no se puede perder ninguno. */
async function aLaVez({ procesos, vueltas, traba }) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-'));
  const alm = path.join(RAIZ, 'app', 'almacen.js');
  let perdidas = 0;
  for (let v = 0; v < vueltas; v++) {
    const f = path.join(d, `p${v}.json`);
    ALM.escribirPines(f, []);
    if (traba) fs.writeFileSync(f + '.lock', traba);
    const cod = `const A=require(${JSON.stringify(alm)});while(Date.now()<${Date.now() + 600});A.conPines(${JSON.stringify(f)},p=>[...p,{id:String(process.pid)}])`;
    const salidas = await Promise.all(Array.from({ length: procesos }, () => new Promise((ok) => spawn(process.execPath, ['-e', cod], { stdio: 'ignore' }).on('exit', ok))));
    assert.ok(salidas.every((s) => s === 0), salidas.join());
    if (ALM.leerJSON(f, []).length !== procesos) perdidas++;
  }
  return perdidas;
}

test('almacén: varios procesos a la vez no pierden escrituras, haya o no una traba abandonada', { timeout: 90000 }, async () => {
  assert.equal(await aLaVez({ procesos: 12, vueltas: 5, traba: '999999999.1' }), 0);
  assert.equal(await aLaVez({ procesos: 12, vueltas: 5 }), 0);
});

// ---------- precios y filtros ----------
test('filtros: el precio en dólares del pin manda sobre un valor viejo', () => {
  const p = { tipo: 'casa', operacion: 'venta', precio: 170000, moneda: 'USD', precio_usd: 170000 };
  registrarPrecio(p, 160000, 'USD');
  const f = F.normalizar({ venta: { max: 165000 } });
  assert.ok(F.pasa(p, f, { operacion: 'venta', cotizacion: 40 }));
  const u = { tipo: 'casa', operacion: 'venta', precio: 8000000, moneda: 'UYU', precio_usd: 200000 };
  registrarPrecio(u, 6000000, 'UYU');
  assert.ok(F.pasa(u, f, { operacion: 'venta', cotizacion: 40 }));
});

// ---------- ubicación ----------
test('ubicar: un punto exacto en un barrio marcado entra aunque el aviso diga uno sin marcar y lejos', () => {
  const r = ubicar({ lat: -34.8889355, lon: -56.1255583, aproximado: false, barrios: [{ nombre: 'Centro', slug: 'montevideo/centro' }] }, 'Casa', contexto({ ...GEO, marcados: {} }));
  assert.deepEqual([r?.zonas, r?.precision], [['BUCEO'], 'exacta']);
});

// ---------- cerrar la app ----------
test('cerrar la app: el barrido guarda lo leído y termina', { timeout: 40000 }, async () => {
  const d = datos([]);
  const stub = path.join(d, 'portal.mjs');
  // Un portal de mentira que contesta siempre (el barrido real pide de a uno cada 1,5 s).
  fs.writeFileSync(stub, `let n = 5000000; const base = ${JSON.stringify({ ...structuredClone(M.casa), ...BUCEO, duplicated: [] })};
globalThis.fetch = async (url) => { const data = [1, 2].map(() => { n++; return { ...base, id: n, link: '/aviso/' + n }; });
  return { url, status: 200, text: async () => '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: 400, lastPage: 200 } } } } } }) + '</script>' }; };`);
  const padre = path.join(d, 'padre.cjs');
  fs.writeFileSync(padre, `const { lanzar } = require(${JSON.stringify(path.join(RAIZ, 'app', 'lanzar.js'))});
lanzar({ exec: process.execPath, raiz: ${JSON.stringify(RAIZ)}, datos: ${JSON.stringify(d)}, zona: 'BUCEO', env: { ...process.env, NODE_OPTIONS: '--import ' + ${JSON.stringify(pathToFileURL(stub).href)} } });
setTimeout(() => process.exit(0), 6000);`);
  const p = spawn(process.execPath, [padre], { stdio: 'ignore' });
  await new Promise((r) => p.on('exit', r));
  for (let i = 0; i < 40; i++) { await sleep(250); if (ALM.leerJSON(path.join(d, 'barrido.json'), {}).en_curso === null) break; }
  const s = ALM.leerJSON(path.join(d, 'barrido.json'), {});
  assert.equal(s.en_curso, null);
  assert.equal(s.ultimo.estado, 'cancelado');
  assert.ok(leer(d).length >= 2, `guardó ${leer(d).length}`);
});
