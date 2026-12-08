import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../app/filtros.js');
const G = require('../app/grupos.js');

const pin = (extra = {}) => ({ id: 'a', tipo: 'apartamento', operacion: 'venta', precio: 200000, moneda: 'USD', precio_usd: 200000, dormitorios: 2, banos: 1, m2: 70, cocheras: 1, estado_inmueble: 'Usado', ...extra });
const ctx = (extra = {}) => ({ operacion: 'venta', cotizacion: 40, corrida: 'c2', ...extra });
const pasa = (p, f, c) => F.pasa(p, F.normalizar(f), ctx(c));

// ---------- filtros ----------
test('filtros: vacío deja pasar todo; lo guardado inválido se limpia', () => {
  assert.ok(pasa(pin(), {}));
  assert.ok(!F.hay(F.normalizar({})));
  const n = F.normalizar({ tipos: ['casa', 'x'], dorm: [1, '4', 9], estados: ['pozo', 'z'], cochera: 'si', venta: { min: '100000', max: -5 }, m2: 'abc', inventado: 1 });
  assert.deepEqual(n.tipos, ['casa']);
  assert.deepEqual(n.dorm, [1, 4]);
  assert.deepEqual(n.estados, ['pozo']);
  assert.equal(n.cochera, true);
  assert.deepEqual(n.venta, { min: 100000, max: null });
  assert.equal(n.m2, null);
  assert.ok(F.hay(n));
  assert.deepEqual(F.normalizar(null), F.normalizar({}));
});

test('filtros: operación y tipos', () => {
  assert.ok(!pasa(pin({ operacion: 'alquiler' }), {}));
  assert.ok(pasa(pin({ operacion: 'alquiler' }), {}, { operacion: 'ambos' }));
  assert.ok(pasa(pin(), { tipos: ['casa', 'apartamento'] }));
  assert.ok(!pasa(pin(), { tipos: ['casa'] }));
  assert.ok(pasa(pin({ tipo: 'otro' }), {}));
});

test('filtros: dormitorios; 4 es 4 o más; terrenos y sin dato se ocultan; proyecto si alguna unidad cumple', () => {
  assert.ok(pasa(pin(), { dorm: [2] }) && !pasa(pin(), { dorm: [1, 3] }));
  assert.ok(pasa(pin({ dormitorios: 7 }), { dorm: [4] }));
  assert.ok(!pasa(pin({ dormitorios: undefined }), { dorm: [1, 2, 3, 4] }));
  assert.ok(!pasa(pin({ tipo: 'terreno', dormitorios: undefined }), { dorm: [1] }));
  assert.ok(pasa(pin({ tipo: 'proyecto', dormitorios: 1, dormitorios_lista: [1, 3] }), { dorm: [3] }));
  assert.ok(!pasa(pin({ tipo: 'proyecto', dormitorios: 1, dormitorios_lista: [1, 3] }), { dorm: [2] }));
});

test('filtros: estado agrupado', () => {
  for (const [t, g] of [['En Pozo', 'pozo'], ['En construcción', 'construccion'], ['A estrenar', 'estrenar'], ['Usado', 'usado'], ['Excelente estado', 'usado'], ['Buen estado', 'usado'], ['Reciclada', 'usado'], ['Requiere mantenimiento', 'usado'], ['A reciclar', 'usado'], ['', 'sin'], [undefined, 'sin'], ['Otra cosa', 'usado']]) assert.equal(F.grupoEstado(t), g, String(t));
  assert.ok(pasa(pin({ estado_inmueble: 'En Pozo' }), { estados: ['pozo'] }));
  assert.ok(!pasa(pin(), { estados: ['pozo', 'estrenar'] }));
  assert.ok(pasa(pin({ estado_inmueble: undefined }), { estados: ['sin'] }));
});

test('filtros: con cochera solo deja los que la declaran', () => {
  assert.ok(pasa(pin(), { cochera: true }));
  assert.ok(!pasa(pin({ cocheras: undefined }), { cochera: true }));
  assert.ok(pasa(pin({ cocheras: undefined }), {}));
});

test('filtros: precio de venta en dólares, convirtiendo los pesos; sin precio se oculta', () => {
  assert.ok(pasa(pin(), { venta: { min: 100000, max: 200000 } }));
  assert.ok(!pasa(pin(), { venta: { max: 199999 } }));
  assert.ok(pasa(pin({ moneda: 'UYU', precio: 4000000, precio_usd: undefined }), { venta: { min: 99000, max: 101000 } }));
  assert.ok(pasa(pin({ moneda: 'UYU', precio: 4000000, precio_usd: 150000 }), { venta: { min: 149000 } }), 'manda el valor en dólares del aviso');
  assert.ok(!pasa(pin({ precio: undefined, precio_usd: undefined }), { venta: { min: 1 } }));
  assert.ok(pasa(pin({ precio: undefined, precio_usd: undefined }), {}));
});

test('filtros: precio de alquiler en pesos; cada operación usa el suyo', () => {
  const a = pin({ operacion: 'alquiler', precio: 30000, moneda: 'UYU', precio_usd: 740 });
  assert.ok(pasa(a, { alquiler: { min: 20000, max: 30000 }, venta: { max: 1 } }, { operacion: 'alquiler' }));
  assert.ok(!pasa(a, { alquiler: { max: 29999 } }, { operacion: 'ambos' }));
  assert.ok(pasa(pin({ operacion: 'alquiler', precio: 1000, moneda: 'USD', precio_usd: 1000 }), { alquiler: { min: 39000, max: 41000 } }, { operacion: 'ambos' }));
  assert.ok(pasa(pin(), { alquiler: { max: 1 } }, { operacion: 'ambos' }), 'el de alquiler no toca las ventas');
});

test('barra de precio: las puntas son sin límite y cada parada vuelve a su posición', () => {
  for (const op of ['venta', 'alquiler']) {
    const n = F.tope(op);
    assert.equal(F.valorEn(op, 0), null);
    assert.equal(F.valorEn(op, n), null);
    assert.equal(F.posicion(op, null, 'min'), 0);
    assert.equal(F.posicion(op, null, 'max'), n);
    for (let i = 1; i < n; i++) {
      assert.equal(F.posicion(op, F.valorEn(op, i), 'min'), i);
      if (i > 1) assert.ok(F.valorEn(op, i) > F.valorEn(op, i - 1));
    }
  }
});

test('barra de precio: un precio escrito a mano cae en la parada más cercana y, fuera de escala, en el extremo', () => {
  assert.equal(F.valorEn('venta', F.posicion('venta', 123456, 'min')), 120000);
  assert.equal(F.posicion('venta', 1, 'min'), 1);
  assert.equal(F.posicion('venta', 9e9, 'max'), F.tope('venta') - 1);
});

test('barra de precio: mover una punta no toca la otra ni la cruza', () => {
  const pos = (v, l) => F.posicion('venta', v, l);
  const r = { min: 123456, max: 300000 };
  assert.deepEqual(F.mover('venta', r, 'max', pos(400000, 'max')), { min: 123456, max: 400000 });
  assert.deepEqual(F.mover('venta', r, 'min', 0), { min: null, max: 300000 });
  assert.deepEqual(F.mover('venta', r, 'max', F.tope('venta')), { min: 123456, max: null });
  const a = F.mover('venta', r, 'min', F.tope('venta'));
  assert.ok(a.min < a.max && a.max === 300000);
  const b = F.mover('venta', r, 'max', 0);
  assert.ok(b.max > b.min && b.min === 123456);
  const c = F.mover('venta', { min: null, max: null }, 'max', 0);
  assert.ok(c.min === null && c.max > 0);
});

test('filtros: m² y baños ocultan los que no tienen el dato; gastos comunes no, y va en pesos', () => {
  assert.ok(pasa(pin(), { m2: 70, banos: 1 }));
  assert.ok(!pasa(pin(), { m2: 71 }) && !pasa(pin(), { banos: 2 }));
  assert.ok(!pasa(pin({ m2: undefined }), { m2: 10 }) && !pasa(pin({ banos: undefined }), { banos: 1 }));
  assert.ok(pasa(pin({ gastos_comunes: undefined }), { gastos: 1000 }));
  assert.ok(pasa(pin({ gastos_comunes: 5000, gastos_moneda: 'UYU' }), { gastos: 5000 }));
  assert.ok(!pasa(pin({ gastos_comunes: 5001, gastos_moneda: 'UYU' }), { gastos: 5000 }));
  assert.ok(!pasa(pin({ gastos_comunes: 200, gastos_moneda: 'USD' }), { gastos: 5000 }), 'USD 200 son $ 8.000');
});

test('filtros: nuevos del último barrido y los que cambiaron de precio', () => {
  assert.ok(pasa(pin({ corrida: 'c2' }), { solo: 'nuevos' }) && !pasa(pin({ corrida: 'c1' }), { solo: 'nuevos' }) && !pasa(pin(), { solo: 'nuevos' }));
  assert.ok(!pasa(pin(), { solo: 'nuevos' }, { corrida: undefined }));
  assert.ok(pasa(pin({ historial_precios: [1, 2] }), { solo: 'cambios' }) && !pasa(pin(), { solo: 'cambios' }));
});

test('filtros: dentro de los cambios, las que bajaron o subieron desde el primer precio', () => {
  const h = (...ps) => ps.map(([precio, moneda = 'USD']) => ({ precio, moneda, fecha: 'f' }));
  const bajo = pin({ precio: 300000, historial_precios: h([310000], [305000], [300000]) });
  const subio = pin({ precio: 225000, historial_precios: h([200000], [190000], [225000]) });
  const igual = pin({ precio: 215000, historial_precios: h([215000], [225000], [215000]) });
  assert.equal(F.direccion(bajo, 40), 'bajaron');
  assert.equal(F.direccion(subio, 40), 'subieron', 'cuenta desde el primero, no desde el anterior');
  assert.equal(F.direccion(igual, 40), 'igual');
  assert.equal(F.direccion(pin(), 40), null);
  assert.ok(pasa(bajo, { solo: 'cambios', cambio: 'bajaron' }) && !pasa(subio, { solo: 'cambios', cambio: 'bajaron' }) && !pasa(igual, { solo: 'cambios', cambio: 'bajaron' }));
  assert.ok(pasa(subio, { solo: 'cambios', cambio: 'subieron' }) && !pasa(bajo, { solo: 'cambios', cambio: 'subieron' }));
  // Un cambio de moneda no se compara: casi siempre es un error de carga del portal.
  const mon = pin({ precio: 1895000, moneda: 'UYU', historial_precios: h([1895000], [1895000, 'UYU']) });
  assert.equal(F.direccion(mon, 40), null);
  assert.ok(!pasa(mon, { solo: 'cambios', cambio: 'bajaron' }) && pasa(mon, { solo: 'cambios' }));
  // Sin "Cambiaron de precio" el sub-filtro no existe.
  assert.equal(F.normalizar({ cambio: 'bajaron' }).cambio, '');
  assert.equal(F.normalizar({ solo: 'cambios', cambio: 'cualquiera' }).cambio, '');
});

test('zona: los del barrido se ocultan si ninguna de sus zonas está marcada; los de Claude no', () => {
  const claves = new Set(['BUCEO']);
  assert.ok(F.enZona(pin({ origen: 'barrido', zonas: ['privado:X', 'BUCEO'] }), claves));
  assert.ok(!F.enZona(pin({ origen: 'barrido', zonas: ['POCITOS'] }), claves));
  assert.ok(F.enZona(pin({ zonas: ['POCITOS'] }), claves));
  assert.ok(F.enZona(pin(), claves));
});

// ---------- grupos ----------
const mundo = { oeste: -180, este: 180, sur: -85, norte: 85 };
const p = (id, lat, lon) => ({ id, lat, lon });
const ag = (pins, zoom, vista = mundo, radio = 40) => G.agrupar(G.indice(pins), { zoom, radio, ...vista });

test('grupos: se juntan de lejos y se separan de cerca, sin perder ninguno', () => {
  const pins = [p('a', -34.9, -56.15), p('b', -34.9005, -56.1505), p('c', -34.91, -56.17), p('d', -34.88, -56.05)];
  const n = [8, 12, 15, 18].map((z) => ag(pins, z));
  assert.equal(n[0].length, 1);
  assert.equal(n[0][0].n, 4);
  assert.equal(n[3].length, 4);
  for (const gs of n) assert.deepEqual(gs.flatMap((g) => g.ids).sort(), ['a', 'b', 'c', 'd']);
  assert.ok(n[0].length <= n[1].length && n[1].length <= n[2].length && n[2].length <= n[3].length);
});

test('grupos: los del mismo punto no se separan y lo dicen; el grupo va en el medio', () => {
  const g = ag([p('a', -34.9, -56.15), p('b', -34.9, -56.15)], 19);
  assert.equal(g.length, 1);
  assert.ok(g[0].mismoPunto);
  const h = ag([p('a', -34.9, -56.15), p('b', -34.9, -56.1502)], 12);
  assert.ok(!h[0].mismoPunto);
  assert.ok(Math.abs(h[0].lon + 56.1501) < 1e-5);
});

test('grupos: dos que se pisan se juntan aunque caigan en celdas vecinas', () => {
  // A 6 px uno del otro, en cualquier posición de la grilla.
  const px = 360 / (256 * 2 ** 14);
  for (let k = 0; k < 40; k++) {
    const lon = -56.15 + k * px * 3;
    assert.equal(ag([p('a', -34.9, lon), p('b', -34.9, lon + 6 * px)], 14).length, 1, String(k));
  }
});

test('grupos: solo lo que está en la vista', () => {
  const pins = [p('a', -34.9, -56.15), p('b', -34.8, -55.9)];
  const ids = ag(pins, 14, { oeste: -56.2, este: -56.1, sur: -34.95, norte: -34.85 }).flatMap((g) => g.ids);
  assert.deepEqual(ids, ['a']);
});

test('grupos: mover un poco la vista no cambia los grupos del medio', () => {
  const azar = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const r = azar(7);
  const pins = Array.from({ length: 3000 }, (_, i) => p('p' + i, -34.95 + r() * 0.1, -56.25 + r() * 0.2));
  const v = (d) => ({ oeste: -56.2 + d, este: -56.1 + d, sur: -34.93, norte: -34.87 });
  const medio = (gs) => gs.filter((g) => g.lon > -56.17 && g.lon < -56.13 && g.lat > -34.915 && g.lat < -34.885).map((g) => g.ids.slice().sort().join()).sort();
  assert.deepEqual(medio(ag(pins, 13, v(0))), medio(ag(pins, 13, v(0.004))));
});

test('grupos: pines sin coordenadas útiles no rompen nada', () => {
  const g = ag([p('a', -34.9, -56.15), p('b', undefined, NaN), p('c', 'x', 3)], 12);
  assert.deepEqual(g.flatMap((x) => x.ids), ['a']);
  assert.deepEqual(ag([], 12), []);
});

test('grupos: 50.000 pines en menos de 150 ms', () => {
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pins = Array.from({ length: 50000 }, (_, i) => p('p' + i, -34.95 + r() * 0.2, -56.3 + r() * 1.5));
  const ix = G.indice(pins);
  for (const zoom of [10, 13, 16]) {
    G.agrupar(ix, { zoom, radio: 40, oeste: -56.3, este: -54.8, sur: -34.95, norte: -34.75 });
    const t = performance.now();
    const gs = G.agrupar(ix, { zoom, radio: 40, ...(zoom === 16 ? { oeste: -56.2, este: -56.17, sur: -34.92, norte: -34.9 } : { oeste: -56.3, este: -54.8, sur: -34.95, norte: -34.75 }) });
    const ms = performance.now() - t;
    assert.ok(ms < 150, `zoom ${zoom}: ${ms.toFixed(0)} ms`);
    assert.ok(gs.length > 0);
  }
});
