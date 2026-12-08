import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { where } from '../tools/barrio.mjs';
import { coincideBarrio } from '../tools/ficha.mjs';

const leer = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const PRIV = leer('barrios-privados.json');
const SEMI = ['San Nicolás', 'Los Olivos', 'Barrio Parques', 'Ombúes', 'Jardines de Carrasco'];

test('privados: los semiprivados de Montevideo ganan sobre el barrio INE, que queda en "ine"', () => {
  // Puntos de avisos de InfoCasas (28/11/2026) que nombran el barrio.
  assert.deepEqual(where(-34.85865, -56.07265), { barrio: 'San Nicolás (barrio semiprivado)', nivel: 'barrio semiprivado', ine: 'Bañados de Carrasco' });
  assert.equal(where(-34.86206, -56.06917).barrio, 'Los Olivos (barrio semiprivado)');
  assert.equal(where(-34.86933, -56.07028).barrio, 'Barrio Parques (barrio semiprivado)');
  assert.equal(where(-34.8587, -56.06699).barrio, 'Ombúes (barrio semiprivado)');
  assert.deepEqual(where(-34.8717, -56.0426), { barrio: 'Jardines de Carrasco (barrio semiprivado)', nivel: 'barrio semiprivado', ine: 'Carrasco Norte' });
});

test('privados: Canelones sigue igual, con Carrasco Country y Las Higueritas (antes sin nombre)', () => {
  assert.deepEqual(where(-34.8503, -56.0264), { barrio: 'Carrasco Country (barrio privado)', nivel: 'barrio privado', ine: null });
  assert.equal(where(-34.81616, -55.99255).barrio, 'Las Higueritas (barrio privado)');
  assert.equal(where(-34.7873, -55.9801).barrio, 'Carmel (barrio privado)');
  assert.equal(where(-34.8407, -56.079).barrio, 'Bañados de Carrasco');
});

test('privados: polígonos cerrados, nombres únicos, y solo los de Montevideo son semiprivados', () => {
  const nombres = PRIV.map((p) => p.n).filter(Boolean);
  assert.equal(new Set(nombres).size, nombres.length);
  for (const p of PRIV) {
    const polis = p.g.type === 'Polygon' ? [p.g.coordinates] : p.g.coordinates;
    for (const r of polis.flat()) assert.deepEqual(r[0], r.at(-1), `${p.n || 'sin nombre'}: anillo abierto`);
    assert.ok(p.ha > 0);
  }
  assert.deepEqual(PRIV.filter((p) => p.semi).map((p) => p.n).sort(), [...SEMI].sort());
  assert.ok(PRIV.every((p) => !p.semi || p.d === 'Montevideo'));
});

test('privados: los sin nombre conservan su índice, porque "privado:#<índice>" es su clave de quitados', () => {
  assert.deepEqual(PRIV.flatMap((p, i) => (p.n || p.d === 'Maldonado' ? [] : [i])), [17, 18]);
});

test('privados: cada ficha nombra un polígono que existe y fuentes que existen', () => {
  const Z = leer('zonas.json');
  const nombres = new Set(PRIV.map((p) => p.n));
  for (const [n, [txt, fuentes]] of Object.entries(Z.privados.detalle)) {
    assert.ok(nombres.has(n), n);
    assert.ok(txt);
    for (const f of fuentes) assert.ok(Z.fuentes[f], `${n}: falta la fuente ${f}`);
  }
  for (const n of SEMI) assert.ok(Z.privados.detalle[n], `${n} sin ficha`);
});

test('ficha: el barrio del aviso vale si coincide con el semiprivado o con su barrio INE', () => {
  const sn = { barrio: 'San Nicolás (barrio semiprivado)', ine: 'Bañados de Carrasco' };
  assert.ok(coincideBarrio('Barrio San Nicolás', sn));
  assert.ok(coincideBarrio('Bañados de Carrasco', sn));
  assert.ok(!coincideBarrio('Pocitos', sn));
  assert.ok(coincideBarrio('Carmel', { barrio: 'Carmel (barrio privado)', ine: null }));
  assert.ok(coincideBarrio('San Nicolás Carrasco', sn), 'se saca el "(barrio semiprivado)" antes de comparar');
  assert.ok(coincideBarrio('Carrasco Sur', { barrio: 'Carrasco' }));
  assert.ok(!coincideBarrio('Carrasco', { barrio: 'Bañados de Carrasco' }));
  assert.ok(coincideBarrio(null, sn), 'sin barrio publicado no hay nada que comparar');
});
