import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { consultas, contexto, ubicar } from '../tools/ubicar.mjs';
import { crudo } from '../tools/infocasas.mjs';

const { clavesMarcadas } = createRequire(import.meta.url)('../app/claves.js');
const leer = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const GEO = { barrios: [...leer('barrios.json'), ...leer('barrios-maldonado.json')], privados: leer('barrios-privados.json'), zonas: leer('zonas.json'), tabla: leer('infocasas.json') };
const marcar = (m = {}) => ({ agregados: {}, quitados: [], niveles: {}, ...m });
const ctx = (m) => contexto({ ...GEO, marcados: marcar(m) });
const aviso = (lat, lon, slug, aproximado = false, nombre = slug) => ({ lat, lon, aproximado, barrios: slug ? [{ nombre, slug }] : [] });
const BUCEO = [-34.8889355, -56.1255583];

test('claves: de fábrica, agregados, quitados y los generales de privados', () => {
  const c = clavesMarcadas({ ...GEO, marcados: marcar({ agregados: { PALERMO: true, INVENTADO: true }, quitados: ['BUCEO', 'privado:Carmel'] }) });
  assert.ok(c.has('CARRASCO') && c.has('PALERMO') && c.has('privado:La Juana') && c.has('privados') && c.has('semiprivados') && c.has('privado:#17'));
  assert.ok(!c.has('BUCEO') && !c.has('privado:Carmel') && !c.has('INVENTADO') && !c.has('CENTRO'));
  const sin = clavesMarcadas({ ...GEO, marcados: marcar({ quitados: GEO.privados.map((p, i) => `privado:${p.n || '#' + i}`) }) });
  assert.ok(!sin.has('privados') && !sin.has('semiprivados'));
});

test('tabla: cada zona existe, ninguna dirección está excluida y lo de fábrica tiene listado', () => {
  const ine = new Set(GEO.barrios.map((b) => b.n)), priv = new Set(GEO.privados.map((p) => `privado:${p.n}`));
  const existe = (z) => z === null || z === 'privados' || z === 'semiprivados' || z === 'privados-ma' || ine.has(z) || priv.has(z);
  for (const [slug, t] of Object.entries(GEO.tabla.slugs)) {
    assert.match(slug, /^(montevideo|canelones|maldonado)\/[a-z0-9-]+$/);
    assert.ok(!/-y-/.test(slug), slug);
    for (const z of [t.zona, ...(t.tambien || [])]) assert.ok(existe(z), `${slug}: ${z}`);
  }
  const pedidas = consultas(ctx()).map((q) => q.slug);
  for (const z of ctx().marcadas) {
    if (z.startsWith('privado:#')) continue;
    assert.ok(Object.values(GEO.tabla.slugs).some((t) => t.zona === z || (t.tambien || []).includes(z)), `sin listado: ${z}`);
  }
  for (const s of ['montevideo/buceo', 'montevideo/puerto-buceo', 'montevideo/pocitos-nuevo', 'montevideo/banados-de-carrasco', 'canelones/carmel', 'canelones/la-tahona']) assert.ok(pedidas.includes(s), s);
  assert.ok(!pedidas.includes('montevideo/centro') && !pedidas.includes('montevideo/cordon'));
});

test('consultas: una sola zona, por su clave, su nombre o sin tildes', () => {
  const de = (z, m) => consultas(ctx(m), z).map((q) => q.slug).sort();
  assert.deepEqual(de('BUCEO'), ['montevideo/buceo', 'montevideo/pocitos-nuevo', 'montevideo/puerto-buceo']);
  assert.deepEqual(de('buceo'), de('BUCEO'));
  assert.deepEqual(de('Parque Batlle'), ['montevideo/parque-batlle', 'montevideo/villa-dolores']);
  assert.ok(de('San Nicolas').includes('montevideo/barrio-san-nicolas'));
  assert.ok(de('GATED').includes('canelones/carmel') && de('GATED').includes('montevideo/barrio-san-nicolas'));
  assert.equal(consultas(ctx(), 'Centro'), null, 'sin marcar');
  assert.equal(consultas(ctx(), 'Narnia'), null);
});

test('exacto: adentro de lo marcado entra con su barrio; en uno sin marcar, no', () => {
  const r = ubicar(aviso(...BUCEO, 'montevideo/buceo'), 'Casa', ctx());
  assert.deepEqual([r.zonas, r.barrio, r.precision, r.ubicacion_fuente], [['BUCEO'], 'Buceo', 'exacta', 'coordenadas del mapa de InfoCasas']);
  assert.equal(r.lat, +BUCEO[0].toFixed(6));
  assert.equal(r.nivel, 'caro');
  assert.equal(ubicar(aviso(...BUCEO, 'montevideo/buceo'), 'Casa', ctx({ quitados: ['BUCEO'] })), null);
  assert.equal(ubicar(aviso(-34.9055, -56.1913, 'montevideo/centro'), 'Apto', ctx()), null);
});

test('exacto: en un semiprivado marcado entra aunque su barrio INE no lo esté; en los dos, lleva los dos', () => {
  const sn = ubicar(aviso(-34.85865, -56.07265, 'montevideo/carrasco'), 'Casa', ctx());
  assert.deepEqual([sn.zonas, sn.barrio, sn.nivel], [['privado:San Nicolás'], 'San Nicolás (barrio semiprivado)', 'barrio semiprivado']);
  const j = ubicar(aviso(-34.8717, -56.0426, 'montevideo/carrasco-norte'), 'Casa', ctx());
  assert.deepEqual(j.zonas, ['privado:Jardines de Carrasco', 'CARRASCO NORTE']);
  const sinSemi = ubicar(aviso(-34.8717, -56.0426, 'montevideo/carrasco-norte'), 'Casa', ctx({ quitados: ['privado:Jardines de Carrasco'] }));
  assert.deepEqual(sinSemi.zonas, ['CARRASCO NORTE']);
});

test('exacto: a más de 1 km del barrio que dice el aviso baja a aproximada y lo aclara', () => {
  const r = ubicar(aviso(...BUCEO, 'montevideo/carrasco', false, 'Carrasco'), 'Casa', ctx());
  assert.equal(r.precision, 'aproximada');
  assert.match(r.ubicacion_fuente, /dice Carrasco/);
  assert.deepEqual(r.zonas, ['CARRASCO']);
  const borde = ubicar(aviso(-34.8985, -56.1325, 'montevideo/pocitos-nuevo'), 'Casa', ctx());
  assert.equal(borde.precision, 'exacta', 'Pocitos Nuevo linda con Buceo');
});

test('exacto: si cae en un lugar sin marcar no entra, aunque el aviso diga un barrio marcado', () => {
  assert.equal(ubicar(aviso(-34.851477, -56.015244, 'montevideo/carrasco', false, 'Carrasco'), 'Apto en Carrasco', ctx()), null, 'Barra de Carrasco');
  assert.equal(ubicar(aviso(-34.9055, -56.1913, 'montevideo/buceo', false, 'Buceo'), 'Apto', ctx()), null, 'Centro');
});

test('aproximado: entra por el barrio del aviso, no por el punto', () => {
  const r = ubicar(aviso(-34.9055, -56.1913, 'montevideo/puerto-buceo', true), 'Apto', ctx());
  assert.deepEqual([r.zonas, r.barrio, r.precision, r.ubicacion_fuente], [['BUCEO'], 'Buceo', 'aproximada', 'zona aproximada del mapa de InfoCasas']);
  assert.equal(ubicar(aviso(...BUCEO, 'montevideo/centro', true), 'Apto', ctx()), null);
  assert.deepEqual(ubicar(aviso(...BUCEO, 'montevideo/pocitos-nuevo', true), 'Apto', ctx()).zonas, ['POCITOS']);
});

test('aproximado sin barrio conocido: decide el punto', () => {
  assert.deepEqual(ubicar(aviso(...BUCEO, null, true), 'Apto', ctx()).zonas, ['BUCEO']);
  assert.equal(ubicar(aviso(-34.9055, -56.1913, 'montevideo/inventado', true), 'Apto', ctx()), null);
});

test('aproximado: un barrio abierto que se pide por un privado no mete sus avisos', () => {
  assert.equal(ubicar(aviso(-34.8750, -56.0300, 'canelones/barra-de-carrasco', true), 'Apto', ctx()), null);
});

test('semiprivado aproximado: solo si el título o el barrio lo nombra', () => {
  const b = (titulo, m) => ubicar(aviso(-34.86, -56.07, 'montevideo/banados-de-carrasco', true), titulo, ctx(m));
  assert.deepEqual(b('Casa en San Nicolás, Carrasco').zonas, ['privado:San Nicolás']);
  assert.equal(b('Casa en Carrasco'), null);
  assert.equal(b('Casa en San Nicolás', { quitados: ['privado:San Nicolás'] }), null);
  assert.deepEqual(ubicar(aviso(-34.86, -56.07, 'montevideo/barrio-parques', true), 'Casa', ctx()).zonas, ['privado:Barrio Parques']);
  const cn = ubicar(aviso(-34.87, -56.05, 'montevideo/carrasco-norte', true), 'Casa en Los Olivos', ctx());
  assert.deepEqual(cn.zonas, ['privado:Los Olivos', 'CARRASCO NORTE']);
});

test('privados de Canelones: los generales van al que nombra el título, y los sacados no entran', () => {
  const g = (titulo, m) => ubicar(aviso(-34.79, -55.97, 'canelones/la-tahona', true), titulo, ctx(m));
  assert.deepEqual([g('Casa en Cavas de la Tahona').zonas, g('Casa en Cavas de la Tahona').barrio], [['privado:Cavas de La Tahona'], 'Cavas de La Tahona (barrio privado)']);
  assert.deepEqual([g('Casa en La Tahona').zonas, g('Casa en La Tahona').barrio], [['privados'], 'Barrios privados (Canelones)']);
  assert.equal(g('Casa en Cavas de la Tahona', { quitados: ['privado:Cavas de La Tahona'] }), null);
  const carmel = ubicar(aviso(-34.7873, -55.9801, 'canelones/carmel'), 'Casa', ctx());
  assert.deepEqual([carmel.zonas, carmel.precision], [['privado:Carmel'], 'exacta']);
  assert.equal(ubicar(aviso(-34.7873, -55.9801, 'canelones/carmel'), 'Casa', ctx({ quitados: ['privado:Carmel'] })), null);
});

test('sin ubicación útil: al centro del barrio, aproximada y dicho', () => {
  for (const [lat, lon] of [[0.0014, 0.0021], [NaN, NaN], [-34.9, 56.1]]) {
    const r = ubicar(aviso(lat, lon, 'montevideo/buceo'), 'Apto', ctx());
    assert.equal(r.precision, 'aproximada');
    assert.equal(r.ubicacion_fuente, 'sin ubicación útil en InfoCasas: centro de Buceo');
    assert.deepEqual(r.zonas, ['BUCEO']);
    // El centro cae adentro del barrio.
    assert.deepEqual(ubicar(aviso(r.lat, r.lon, 'montevideo/buceo'), 'x', ctx()).zonas, ['BUCEO']);
  }
  assert.ok(ubicar(aviso(0, 0, 'canelones/la-tahona'), 'Casa en La Tahona', ctx()).lat < -34.7);
  assert.equal(ubicar(aviso(0, 0, null), 'Apto', ctx()), null);
});

test('barrios del aviso: los nombres con tilde o con guion de más valen', () => {
  const d = (slug) => ({ latitude: 1, longitude: 1, locations: { neighbourhood: [{ name: 'x', slug: [slug] }] } });
  assert.equal(crudo(d('neighbourhood-montevideo-malvín')).barrios[0].slug, 'montevideo/malvin');
  assert.equal(crudo(d('neighbourhood-canelones-viñedos-de-la-tahona')).barrios[0].slug, 'canelones/vinedos-de-la-tahona');
  assert.equal(crudo(d('neighbourhood-montevideo-casavalle-')).barrios[0].slug, 'montevideo/casavalle');
});
