import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { barrer, candidatosABaja, enCursoVivo, fusionar } from '../tools/barrido.mjs';
import { contexto } from '../tools/ubicar.mjs';
import { aPin } from '../tools/infocasas.mjs';
import { paraRevisar } from '../tools/pines.mjs';

const A = createRequire(import.meta.url)('../app/avisos.js');
const leer = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const M = JSON.parse(fs.readFileSync(new URL('./muestras/infocasas.json', import.meta.url), 'utf8'));
const GEO = { barrios: leer('barrios.json'), privados: leer('barrios-privados.json'), zonas: leer('zonas.json'), tabla: leer('infocasas.json') };
const soloBuceo = () => contexto({ ...GEO, tabla: { slugs: { 'montevideo/buceo': { zona: 'BUCEO' } } }, marcados: { agregados: {}, quitados: [], niveles: {} } });
const dosBarrios = () => contexto({ ...GEO, tabla: { slugs: { 'montevideo/buceo': { zona: 'BUCEO' }, 'montevideo/malvin': { zona: 'MALVIN' } } }, marcados: { agregados: {}, quitados: [], niveles: {} } });
const BUCEO = { latitude: -34.8889355, longitude: -56.1255583, pointType: false };
let sig = 200000000;
const fila = (extra = {}, base = M.casa) => { const id = extra.id ?? ++sig; return { ...structuredClone(base), ...BUCEO, duplicated: [], id, link: `/aviso/${id}`, ...extra }; };
const listo = (d) => ({ ...aPin(d), zonas: ['BUCEO'], listado: 'montevideo/buceo', barrio: 'Buceo', nivel: 'caro', lat: -34.888936, lon: -56.125558, precision: 'exacta', ubicacion_fuente: 'coordenadas del mapa de InfoCasas' });
const usd = (n) => ({ amount: n, hidePrice: false, currency: { name: 'U$S', rate: 1 } });
const F1 = '2026-11-29T10:00:00.000Z', F2 = '2026-11-30T10:00:00.000Z';
const fus = (pins, filas, fecha = F1) => fusionar(pins, filas.map(listo), { fecha, corrida: fecha });

// ---------- fusionar ----------
test('fusionar: un aviso nuevo queda como pin del barrido', () => {
  const d = fila({ id: 193169563, price: usd(170000) });
  const { pins, res } = fus([], [d]);
  assert.equal(res.nuevos, 1);
  const p = pins[0];
  assert.deepEqual([p.id, p.origen, p.precio, p.agregado, p.visto, p.corrida], ['ic193169563', 'barrido', 170000, F1, F1, F1]);
  assert.deepEqual(p.zonas, ['BUCEO']);
});

test('fusionar: al volver a verlo actualiza, con histórico si cambió el precio, y no cuenta como nuevo', () => {
  const d = fila({ id: 1000001, price: usd(170000), garage: 2, title: 'Viejo' });
  const uno = fus([], [d]).pins;
  const { pins, res } = fus(uno, [{ ...d, price: usd(160000), garage: 0, title: 'Nuevo título', link: '/otro-titulo/1000001' }], F2);
  assert.equal(pins.length, 1);
  assert.deepEqual([res.nuevos, res.cambios, res.actualizados], [0, 1, 1]);
  const p = pins[0];
  assert.deepEqual(p.historial_precios.map((h) => h.precio), [170000, 160000]);
  assert.equal(p.cambio_precio.visto, false);
  assert.deepEqual([p.titulo, p.url, p.visto, p.corrida, p.agregado], ['Nuevo título', 'https://www.infocasas.com.uy/otro-titulo/1000001', F2, F1, F1]);
  assert.ok(!('cocheras' in p), 'un dato que el aviso dejó de declarar se va');
  const igual = fus(pins, [{ ...d, price: usd(160000) }], F2);
  assert.equal(igual.res.cambios, 0);
});

test('fusionar: si oculta el precio, no es un cambio y queda el que tenía', () => {
  const d = fila({ id: 1000002, price: usd(170000) });
  const { pins, res } = fus(fus([], [d]).pins, [{ ...d, price: { amount: 0 } }], F2);
  assert.equal(res.cambios, 0);
  assert.equal(pins[0].precio, 170000);
  assert.equal(pins[0].historial_precios, undefined);
});

test('fusionar: un pin de Claude conserva ubicación, título, descripción y dirección; suma precio y lo que le falta', () => {
  const d = fila({ id: 1000003, price: usd(400000), garage: 1, title: 'Título del portal' });
  const mio = { id: 'abc', titulo: 'Mi título', descripcion: 'Mi texto', url: 'https://www.infocasas.com.uy/titulo-viejo/1000003', operacion: 'venta', precio: 425000, moneda: 'USD', lat: -34.9, lon: -56.1, precision: 'calle', ubicacion_fuente: 'geocodificada', barrio: 'Malvín', agregado: F1, tipo: 'casa', banos: 9 };
  const { pins, res } = fus([structuredClone(mio)], [d], F2);
  const p = pins[0];
  assert.equal(pins.length, 1);
  assert.deepEqual([res.nuevos, res.cambios], [0, 1]);
  for (const k of ['id', 'titulo', 'descripcion', 'url', 'lat', 'lon', 'precision', 'ubicacion_fuente', 'barrio', 'banos', 'agregado']) assert.equal(p[k], mio[k], k);
  assert.equal(p.origen, undefined);
  assert.deepEqual([p.precio, p.cocheras, p.visto], [400000, 1, F2]);
});

test('fusionar: lo descartado no vuelve, ni con otro título ni en la otra operación', () => {
  const pins = [A.descartar({ id: 'ic5', url: 'https://www.infocasas.com.uy/a/1000004', operacion: 'venta', portal_id: '1000004' }, F1)];
  const venta = fila({ id: 1000004, link: '/otro/1000004' });
  const alq = { ...venta, operation_type: { name: 'Alquiler' } };
  const r = fus(pins, [venta, alq], F2);
  assert.equal(r.pins.length, 1);
  assert.ok(A.descartado(r.pins[0]));
  assert.deepEqual([r.res.nuevos, r.res.descartados], [0, 2]);
});

test('fusionar: una vencida que reaparece vuelve al mapa', () => {
  const d = fila({ id: 1000005 });
  const pins = fus([], [d]).pins;
  Object.assign(pins[0], { estado: 'vencida', vencida: { fecha: F1, motivo: 'x' } });
  const r = fus(pins, [d], F2);
  assert.ok(A.activo(r.pins[0]));
  assert.equal(r.res.volvieron, 1);
});

test('fusionar: venta y alquiler del mismo número son dos pines', () => {
  const v = fila({ id: 1000006 });
  const r = fus([], [v, { ...v, operation_type: { name: 'Alquiler' } }]);
  assert.deepEqual(r.pins.map((p) => p.id), ['ic1000006', 'ic1000006a']);
});

const unidad = (id, extra = {}) => fila({ id, isProjectUnit: true, project: { id: 15000777 }, bedrooms: 1, ...extra }, M.apto1);
const proyecto = (id = 15000777, extra = {}) => fila({ id, isProject: true, project: [], commercial_units: [{ id: 2000001, bedrooms: 1, price: usd(100000) }, { id: 2000002, bedrooms: 2, price: usd(150000) }], ...extra }, M.proyecto);

test('fusionar: las unidades de un proyecto que entró no van sueltas, vengan antes o después', () => {
  const r = fus([], [unidad(2000009), fila({ id: 2000001 }, M.apto1), proyecto()]);
  assert.deepEqual(r.pins.map((p) => p.id), ['ic15000777']);
  const antes = fus([], [unidad(2000009), fila({ id: 2000001 }, M.apto1)]).pins;
  assert.equal(antes.length, 2);
  const despues = fus(antes, [proyecto()], F2);
  assert.deepEqual(despues.pins.map((p) => p.id), ['ic15000777']);
  assert.equal(despues.res.unidades, 2);
});

test('fusionar: una unidad que ya era un pin de Claude se queda', () => {
  const mio = { id: 'abc', titulo: 'x', url: 'https://www.infocasas.com.uy/u/2000001', operacion: 'venta', precio: 1, moneda: 'USD' };
  const r = fus([mio], [proyecto(), fila({ id: 2000001, price: usd(1) }, M.apto1)]);
  assert.deepEqual(r.pins.map((p) => p.id).sort(), ['abc', 'ic15000777']);
});

test('fusionar: las unidades de un proyecto descartado tampoco entran', () => {
  const uno = fus([], [proyecto()]).pins;
  A.descartar(uno[0], F1);
  const r = fus(uno, [unidad(2000009), fila({ id: 2000002 }, M.apto1), proyecto()], F2);
  assert.equal(r.pins.filter(A.activo).length, 0);
});

test('fusionar: el mismo proyecto con otro número es el mismo pin', () => {
  const otro = proyecto(2000050, { project: { id: 15000777 } });
  assert.deepEqual(fus([], [otro, proyecto()]).pins.map((p) => p.proyecto_id), ['15000777']);
  assert.equal(fus(fus([], [otro]).pins, [proyecto()], F2).pins.length, 1);
});

test('fusionar: el precio "desde" de un proyecto cargado por Claude no es un cambio de precio', () => {
  const mio = { id: 'abc', titulo: 'x', tipo: 'proyecto', url: 'https://www.infocasas.com.uy/proyectos/p/15000777', operacion: 'venta', precio: 95000, moneda: 'USD' };
  const r = fus([mio], [proyecto()]);
  assert.equal(r.res.cambios, 0);
  assert.equal(r.pins[0].precio, 100000);
});

// ---------- bajas ----------
test('bajas: solo los de zonas completas que no se vieron, primero los que hace más que no se ven, con tope', () => {
  const p = (id, extra = {}) => ({ id: `ic${id}`, url: `https://www.infocasas.com.uy/a/${id}`, operacion: 'venta', zonas: ['BUCEO'], listado: 'montevideo/buceo', visto: F1, origen: 'barrido', ...extra });
  const pins = [p(3000001), p(3000002, { visto: F2 }), p(3000003, { listado: 'montevideo/malvin' }), p(3000004, { operacion: 'alquiler' }), p(3000005, { estado: 'vencida' }), p(3000006, { estado: 'descartada' }),
    p(3000007, { visto: '2026-11-01T00:00:00.000Z' }), p(3000008, { visto: '2026-11-01T00:00:00.000Z', revisada: '2026-11-28T00:00:00.000Z' }), { id: 'g', url: 'https://www.gallito.com.uy/x-inmuebles-23949883', listado: 'montevideo/buceo' },
    p(3000009, { url: 'https://www.infocasas.com.uy/proyectos/caracas-y-rivera/3000009' })];
  const completos = { venta: new Set(['montevideo/buceo']), alquiler: new Set() };
  const c = candidatosABaja(pins, { corrida: F2, completos, max: 10 });
  assert.deepEqual(c.map((x) => x.id), ['ic3000007', 'ic3000008', 'ic3000001']);
  assert.equal(candidatosABaja(pins, { corrida: F2, completos, max: 1 }).length, 1);
});

// ---------- barrer ----------
/** Un portal de mentira: { 'venta montevideo/buceo': [fila, ...] }, de a 2 por página. */
function portal(listas, { porPagina = 2, total, falla } = {}) {
  const pedidos = [];
  const pedir = async (url) => {
    pedidos.push(url);
    const m = new URL(url).pathname.match(/^\/(venta|alquiler)\/inmuebles\/(.+?)(?:\/pagina(\d+))?$/);
    const clave = `${m[1]} ${m[2]}`, n = Number(m[3] || 1);
    const r = falla?.({ clave, n, veces: pedidos.filter((x) => x === url).length });
    if (r) return r;
    const todas = listas[clave] || [];
    const data = todas.slice((n - 1) * porPagina, n * porPagina);
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: total ?? todas.length, lastPage: Math.ceil((total ?? todas.length) / porPagina) || 1 } } } } } })}</script>`;
    return { final: url, status: 200, html };
  };
  return { pedir, pedidos };
}
function correr(listas, { pins = [], c = soloBuceo(), opciones = {}, verificar, cancelado, zona, fecha = F2 } = {}) {
  const { pedir, pedidos } = portal(listas, opciones);
  const est = { pins: structuredClone(pins), estados: [], verificados: [], guardados: 0 };
  return barrer({
    c, zona, pedir, fecha, cancelado: cancelado || (() => false),
    cambiar: (fn) => { const r = fn(est.pins); if (r) { est.pins = r; est.guardados++; } },
    verificar: async (urls) => { est.verificados.push(...urls); return urls.map((u) => (verificar ? verificar(u) : { url: u, publicacion: 'vencida', motivo: 'de baja' })); },
    avisar: (e) => est.estados.push(structuredClone(e))
  }).then((res) => ({ res, ...est, pedidos }));
}

test('barrer: recorre todas las páginas en venta y alquiler y trae también los escondidos', async () => {
  const escondido = fila({ id: 4000009 }, M.apto1);
  const mono = fila({ id: 4000008, duplicated: [escondido] }, M.mono);
  const v = [fila(), fila(), fila(), mono, fila()];
  const alq = fila({}, M.alquilerPesos);
  const r = await correr({ 'venta montevideo/buceo': v, 'alquiler montevideo/buceo': [alq] });
  assert.equal(r.pedidos.length, 4);
  assert.equal(r.pins.length, 6);
  assert.ok(r.pins.some((p) => p.portal_id === '4000009') && !r.pins.some((p) => p.portal_id === '4000008'));
  assert.deepEqual([r.res.estado, r.res.nuevos], ['listo', 6]);
  assert.ok(r.pins.filter((p) => p.operacion === 'alquiler').length === 1);
  assert.equal(r.res.cotizacion, 40.613);
  const e = r.estados.find((x) => x.pagina === 2 && x.operacion === 'venta');
  assert.deepEqual([e.barrio, e.paginas], ['Buceo', 3]);
});

test('barrer: lo que no cae en nada marcado no entra', async () => {
  const r = await correr({ 'venta montevideo/buceo': [fila({ latitude: -34.9055, longitude: -56.1913, locations: {} }), fila()] });
  assert.equal(r.pins.length, 1);
});

test('barrer: un aviso que desaparece se comprueba antes de vencerlo', async () => {
  const uno = fila({ id: 4000100 }), dos = fila({ id: 4000101 });
  const antes = fus([], [uno, dos], F1).pins;
  const baja = await correr({ 'venta montevideo/buceo': [uno] }, { pins: antes });
  assert.deepEqual(baja.verificados, ['https://www.infocasas.com.uy/aviso/4000101']);
  assert.equal(baja.pins.find((p) => p.portal_id === '4000101').estado, 'vencida');
  assert.equal(baja.res.vencidos, 1);
  const viva = await correr({ 'venta montevideo/buceo': [uno] }, { pins: antes, verificar: (u) => ({ url: u, publicacion: 'activa' }) });
  const p = viva.pins.find((x) => x.portal_id === '4000101');
  assert.ok(A.activo(p));
  assert.equal(p.revisada, F2);
  const duda = await correr({ 'venta montevideo/buceo': [uno] }, { pins: antes, verificar: (u) => ({ url: u, estado: 'bloqueado', publicacion: 'desconocida' }) });
  assert.ok(duda.pins.every(A.activo));
});

test('barrer: un barrio leído a medias agrega pero no da de baja', async () => {
  const uno = fila({ id: 4000200 }), dos = fila({ id: 4000201 });
  const antes = fus([], [uno, dos], F1).pins;
  const r = await correr({ 'venta montevideo/buceo': [uno, fila()] }, { pins: antes, opciones: { total: 10 } });
  assert.deepEqual(r.verificados, []);
  assert.equal(r.pins.length, 3);
  assert.match(r.res.notas.join(' '), /Buceo.*2 de 10/);
});

test('barrer: si el portal bloquea, para, guarda lo leído, no da de baja y lo dice', async () => {
  const antes = fus([], [fila({ id: 4000300 })], F1).pins;
  const r = await correr({ 'venta montevideo/buceo': [fila(), fila(), fila()] }, { pins: antes, opciones: { falla: ({ n }) => (n === 2 ? { final: 'https://www.infocasas.com.uy/x', status: 403, html: '' } : null) } });
  assert.equal(r.res.estado, 'bloqueado');
  assert.equal(r.pedidos.length, 2);
  assert.equal(r.pins.length, 3);
  assert.deepEqual(r.verificados, []);
});

test('barrer: cancelado guarda lo leído y no da de baja', async () => {
  let n = 0;
  const antes = fus([], [fila({ id: 4000400 })], F1).pins;
  const r = await correr({ 'venta montevideo/buceo': [fila(), fila(), fila(), fila()] }, { pins: antes, cancelado: () => n++ >= 1 });
  assert.equal(r.res.estado, 'cancelado');
  assert.equal(r.pedidos.length, 1);
  assert.equal(r.pins.length, 3);
  assert.deepEqual(r.verificados, []);
});

test('barrer: un error suelto se reintenta una vez; si sigue, ese barrio queda incompleto y continúa', async () => {
  const una = await correr({ 'venta montevideo/buceo': [fila(), fila()] }, { opciones: { falla: ({ clave, veces }) => (clave.startsWith('venta') && veces === 1 ? { final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo', status: 502, html: '' } : null) } });
  assert.equal(una.pins.length, 2);
  assert.equal(una.res.notas.length, 0);
  const dos = await correr({ 'venta montevideo/buceo': [fila()], 'venta montevideo/malvin': [fila()] }, { c: dosBarrios(), opciones: { falla: ({ clave }) => (clave === 'venta montevideo/buceo' ? { final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo', status: 502, html: '' } : null) } });
  assert.equal(dos.pins.length, 1);
  assert.equal(dos.res.estado, 'listo');
  assert.match(dos.res.notas.join(' '), /Buceo/);
});

test('barrer: una página que falla siempre se saltea y el resto del listado se lee, sin buscar bajas', async () => {
  const antes = fus([], [fila({ id: 4000600 })], F1).pins;
  const caida = { final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo', status: 504, html: '' };
  const filas = Array.from({ length: 8 }, () => fila());
  const r = await correr({ 'venta montevideo/buceo': filas }, { pins: antes, opciones: { falla: ({ clave, n }) => (clave.startsWith('venta') && n === 2 ? caida : null) } });
  assert.equal(r.res.estado, 'listo');
  assert.equal(r.pins.length, 1 + 6, 'faltan solo los dos de la página caída');
  assert.deepEqual(r.verificados, []);
  assert.match(r.res.notas.join(' '), /6 de 8/);
});

test('barrer: si el listado se cae del todo a mitad de camino, lo deja y sigue con el otro barrio', async () => {
  const caida = { final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo', status: 504, html: '' };
  const r = await correr({ 'venta montevideo/buceo': Array.from({ length: 40 }, () => fila()), 'venta montevideo/malvin': [fila()] }, { c: dosBarrios(), opciones: { falla: ({ clave, n }) => (clave === 'venta montevideo/buceo' && n >= 3 ? caida : null) } });
  assert.equal(r.res.estado, 'listo');
  assert.equal(r.pins.length, 5);
  assert.ok(r.pedidos.filter((u) => u.includes('buceo/pagina') && /venta/.test(u)).length <= 1 + 3 * 3);
});

test('barrer: sin internet para enseguida en vez de recorrer todo', async () => {
  const r = await correr({}, { c: contexto({ ...GEO, marcados: {} }), opciones: { falla: () => { throw new Error('ENOTFOUND'); } } });
  assert.equal(r.res.estado, 'error');
  assert.ok(r.pedidos.length <= 9, String(r.pedidos.length));
});

test('barrer: un nombre que redirige al departamento se saltea y se avisa', async () => {
  const r = await correr({}, { opciones: { falla: ({ clave }) => (clave.startsWith('venta') ? { final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo', status: 200, html: '' } : null) } });
  assert.equal(r.pins.length, 0);
  assert.match(r.res.notas.join(' '), /redirige/);
});

test('barrer: una dirección que el robots.txt excluye no se pide', async () => {
  const c = contexto({ ...GEO, tabla: { slugs: { 'montevideo/mercado-modelo-y-bolivar': { zona: 'BUCEO' } } }, marcados: {} });
  const r = await correr({}, { c });
  assert.equal(r.pedidos.length, 0);
  assert.match(r.res.notas.join(' '), /robots/);
});

test('barrer: lo que el usuario descarta en el medio queda descartado', async () => {
  const d = fila({ id: 4000500 });
  const pins = fus([], [d], F1).pins;
  let est = structuredClone(pins);
  const { pedir } = portal({ 'venta montevideo/buceo': [d] });
  await barrer({ c: soloBuceo(), fecha: F2, cancelado: () => false, avisar: () => {}, verificar: async () => [],
    pedir: async (u) => { A.descartar(est[0], F2); return pedir(u); }, cambiar: (fn) => { const r = fn(est); if (r) est = r; } });
  assert.ok(A.descartado(est[0]));
});

test('barrer: una zona marcada sin listado en InfoCasas lo dice', async () => {
  const c = contexto({ ...GEO, marcados: { agregados: { 'PASO DE LAS DURANAS': true } } });
  const r = await correr({}, { c, zona: 'PASO DE LAS DURANAS' });
  assert.equal(r.pedidos.length, 0);
  assert.match(r.res.notas.join(' '), /InfoCasas no tiene un listado/);
});

test('barrer: una zona sin marcar no se puede pedir', async () => {
  await assert.rejects(correr({}, { zona: 'Centro' }), /marcad/);
});

test('estado: un barrido que quedó "en curso" de un proceso muerto o colgado no bloquea', () => {
  const t = Date.parse(F2);
  const vivo = { pid: process.pid, latido: new Date(t - 10000).toISOString() };
  assert.ok(enCursoVivo({ en_curso: vivo }, t));
  assert.ok(!enCursoVivo({ en_curso: { ...vivo, latido: new Date(t - 10 * 60000).toISOString() } }, t));
  assert.ok(!enCursoVivo({ en_curso: { ...vivo, pid: 999999999 } }, t));
  assert.ok(!enCursoVivo({ en_curso: null }, t) && !enCursoVivo(null, t) && !enCursoVivo({}, t));
});

// ---------- revisión ----------
test('revisar: sin ids, solo lo que cargó Claude y el barrido no vio en 7 días', () => {
  const t = Date.parse(F2);
  const pins = [{ id: 'a', origen: 'barrido' }, { id: 'b' }, { id: 'c', visto: '2026-11-28T00:00:00.000Z' }, { id: 'd', visto: '2026-11-01T00:00:00.000Z' }, { id: 'e', estado: 'vencida' }, { id: 'f', estado: 'descartada' }];
  const ids = (o) => paraRevisar(pins, { ahora: t, ...o }).map((p) => p.id);
  assert.deepEqual(ids({}), ['b', 'd']);
  assert.deepEqual(ids({ vencidas: true }), ['b', 'd', 'e']);
  assert.deepEqual(ids({ ids: ['a', 'c', 'e'] }), ['a', 'c', 'e']);
});
