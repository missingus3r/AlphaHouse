import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const G = require('../app/grilla.js');

const pin = (extra = {}) => ({ id: 'a', titulo: 'Apto', tipo: 'apartamento', operacion: 'venta', precio: 200000, moneda: 'USD', lat: -34.91, lon: -56.15, barrio: 'Pocitos', agregado: '2026-12-01T00:00:00Z', ...extra });
const ctx = (extra = {}) => ({ operacion: 'venta', cotizacion: 40, ...extra });
const ids = (l) => l.map((p) => p.id);

test('grilla: la región sale del punto (Maldonado al este de -55,6)', () => {
  assert.equal(G.regionDe(pin()), 'montevideo');
  assert.equal(G.regionDe(pin({ lat: -34.96, lon: -54.94 })), 'maldonado');
  assert.equal(G.regionDe(pin({ lat: -34.79, lon: -55.98 })), 'montevideo', 'los privados de Canelones van con Montevideo');
});

test('grilla: lo guardado inválido se limpia', () => {
  assert.deepEqual(G.normalizar({ region: 'rocha', barrio: 7, tipos: ['casa', 'nave'], orden: 'x', venta: { min: '100000', max: 'abc' } }),
    { region: '', barrio: '', tipos: ['casa'], orden: 'nuevos', venta: { min: 100000, max: null }, alquiler: { min: null, max: null } });
});

test('grilla: filtra por región, barrio, tipo, precio y operación', () => {
  const lista = [
    pin({ id: 'poc' }),
    pin({ id: 'car', barrio: 'Carrasco', tipo: 'casa', precio: 600000 }),
    pin({ id: 'pde', barrio: 'Península', lat: -34.96, lon: -54.94, precio: 350000 }),
    pin({ id: 'alq', operacion: 'alquiler', precio: 30000, moneda: 'UYU' })
  ];
  const f = (g, c) => ids(G.filtrar(lista, G.normalizar(g), ctx(c)));
  assert.deepEqual(f({}), ['poc', 'car', 'pde']);
  assert.deepEqual(f({ region: 'maldonado' }), ['pde']);
  assert.deepEqual(f({ region: 'montevideo', barrio: 'Carrasco' }), ['car']);
  assert.deepEqual(f({ tipos: ['casa'] }), ['car']);
  assert.deepEqual(f({ venta: { min: 300000, max: 500000 } }), ['pde']);
  assert.deepEqual(f({}, { operacion: 'ambos' }), ['poc', 'car', 'pde', 'alq']);
  assert.deepEqual(f({ alquiler: { max: 25000 } }, { operacion: 'alquiler' }), []);
});

test('grilla: barrios de la región con cuántas publicaciones, en orden alfabético', () => {
  const lista = [pin({ id: '1' }), pin({ id: '2' }), pin({ id: '3', barrio: 'Buceo' }), pin({ id: '4', barrio: 'Península', lat: -34.96, lon: -54.94 }), pin({ id: '5', barrio: undefined })];
  assert.deepEqual(G.barrios(lista, G.normalizar({ region: 'montevideo' }), ctx()), [{ nombre: 'Buceo', n: 1 }, { nombre: 'Pocitos', n: 2 }]);
  assert.equal(G.barrios(lista, G.normalizar({}), ctx()).length, 3);
});

test('grilla: variación desde el primer precio', () => {
  const h = (...ps) => ps.map(([precio, moneda = 'USD']) => ({ precio, moneda, fecha: 'f' }));
  assert.equal(G.variacionTotal(pin({ precio: 180000, historial_precios: h([200000], [190000], [180000]) }), 40), -10);
  assert.equal(G.variacionTotal(pin({ precio: 220000, historial_precios: h([200000], [220000]) }), 40), 10);
  assert.equal(G.variacionTotal(pin(), 40), null);
  assert.equal(G.variacionTotal(pin({ precio: 1895000, moneda: 'UYU', historial_precios: h([1895000], [1895000, 'UYU']) })), null, 'un cambio de moneda no se compara');
});

test('grilla: orden por más nuevas, más baratas, más caras y mayor baja', () => {
  const h = (a, b) => [{ precio: a, moneda: 'USD', fecha: 'f' }, { precio: b, moneda: 'USD', fecha: 'g' }];
  const lista = [
    pin({ id: 'vieja', agregado: '2026-11-01T00:00:00Z', precio: 300000 }),
    pin({ id: 'nueva', agregado: '2026-12-03T00:00:00Z', precio: 100000, historial_precios: h(110000, 100000) }),
    pin({ id: 'sin', agregado: '2026-12-02T00:00:00Z', precio: undefined }),
    pin({ id: 'pesos', agregado: '2026-11-15T00:00:00Z', precio: 8000000, moneda: 'UYU', historial_precios: [{ precio: 10000000, moneda: 'UYU', fecha: 'f' }, { precio: 8000000, moneda: 'UYU', fecha: 'g' }] })
  ];
  assert.deepEqual(ids(G.ordenar(lista, 'nuevos', 40)), ['nueva', 'sin', 'pesos', 'vieja']);
  assert.deepEqual(ids(G.ordenar(lista, 'baratos', 40)), ['nueva', 'pesos', 'vieja', 'sin'], 'en dólares; sin precio al final');
  assert.deepEqual(ids(G.ordenar(lista, 'caros', 40)), ['vieja', 'pesos', 'nueva', 'sin']);
  assert.deepEqual(ids(G.ordenar(lista, 'baja', 40)), ['pesos', 'nueva', 'sin', 'vieja'], 'la mayor baja primero; sin cambios después, las más nuevas antes');
});

test('grilla: el resultado de revisar una publicación, en una línea', () => {
  const base = { revisadas: 1, vencidas: [], volvieron: [], cambios_precio: [], sin_precio: [], sin_cambios: 0, sin_decidir: [], bloqueados: [] };
  assert.deepEqual(G.resultado({ ...base, sin_cambios: 1 }), { tipo: 'ok', texto: 'Sigue publicada, mismo precio' });
  assert.deepEqual(G.resultado({ ...base, vencidas: [{ motivo: 'vendida' }] }), { tipo: 'vencida', texto: 'Vencida: vendida. Pasó a la lista de vencidas' });
  assert.deepEqual(G.resultado({ ...base, cambios_precio: [{ anterior: 200000, moneda_anterior: 'USD', actual: 190000, moneda: 'USD', variacion: -5 }] }),
    { tipo: 'baja', texto: 'Bajó de USD 200.000 a USD 190.000 (-5 %)' });
  assert.deepEqual(G.resultado({ ...base, cambios_precio: [{ anterior: 25000, moneda_anterior: 'USD', actual: 25000, moneda: 'UYU', variacion: null }] }),
    { tipo: 'mon', texto: 'Cambió de USD 25.000 a $ 25.000' });
  assert.deepEqual(G.resultado({ ...base, volvieron: [{}], sin_cambios: 1 }), { tipo: 'ok', texto: 'Estaba vencida y volvió a estar publicada' });
  assert.deepEqual(G.resultado({ ...base, sin_decidir: [{ motivo: 'el portal bloqueó el pedido' }], bloqueados: ['www.gallito.com.uy'] }),
    { tipo: 'duda', texto: 'No se pudo saber: el portal bloqueó el pedido (www.gallito.com.uy bloquea; probá más tarde)' });
  assert.deepEqual(G.resultado({ ...base, revisadas: 0 }), { tipo: 'error', texto: 'No se revisó: la publicación ya no está en la lista' });
  assert.deepEqual(G.resultado({ error: 'se pasó de tiempo' }), { tipo: 'error', texto: 'No se pudo revisar: se pasó de tiempo' });
});
