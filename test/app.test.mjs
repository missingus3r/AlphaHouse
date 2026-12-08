import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { nivelDe } from '../tools/barrio.mjs';
import { bumpVersion, withVersion } from '../scripts/release.mjs';
import { iconoConHuella } from '../scripts/icono.mjs';

const require = createRequire(import.meta.url);
const { avisoPara, cmpVersion } = require('../app/renderer/aviso.js');
const { limpiarMarcados, limpiarFuentes } = require('../app/datos.js');
const N = require('../app/niveles.js');
const O = require('../app/renderer/operacion.js');

const estado = (s) => ({ id: 'alphahouse', state: 'up-to-date', version: '0.3.0', ...s });

test('aviso: nada si la versión publicada es la que corre, o sin estado', () => {
  assert.equal(avisoPara(estado({ state: 'installed', version: '0.2.0' }), '0.2.0'), null);
  assert.equal(avisoPara(estado({ state: 'up-to-date' }), '0.2.0'), null);
  assert.equal(avisoPara(estado({ state: 'offline' }), '0.2.0'), null);
  assert.equal(avisoPara(null, '0.2.0'), null);
});

test('aviso: actualizando, instalada, bloqueada y fallida', () => {
  assert.deepEqual(avisoPara(estado({ state: 'building' }), '0.2.0'), { kind: 'updating', text: 'Actualizando a 0.3.0…', step: 'instalando' });
  assert.equal(avisoPara(estado({ state: 'deps' }), '0.2.0').step, 'dependencias');
  assert.equal(avisoPara(estado({ state: 'installed' }), '0.2.0').text, 'AlphaHouse 0.3.0 instalada: se usa la próxima vez que la abras');
  assert.equal(avisoPara(estado({ state: 'blocked', reason: 'dirty' }), '0.2.0').text, 'Hay 0.3.0, pero en esta PC tenés cambios sin subir');
  assert.equal(avisoPara(estado({ state: 'blocked', reason: 'branch', branch: 'x' }), '0.2.0').text, 'Hay 0.3.0, pero esta PC está en la rama x');
  assert.equal(avisoPara(estado({ state: 'blocked', reason: 'no-repo' }), '0.2.0').text, 'Hay 0.3.0, pero esta PC no puede actualizarse sola');
  assert.equal(avisoPara(estado({ state: 'failed', reason: 'deps' }), '0.2.0').kind, 'failed');
});

test('versiones: se comparan por número y se suben bien', () => {
  assert.ok(cmpVersion('0.2.10', '0.2.9') > 0);
  assert.equal(bumpVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(bumpVersion('0.2.3', 'patch'), '0.2.4');
  assert.equal(bumpVersion('0.2.3', 'major'), '1.0.0');
  assert.throws(() => bumpVersion('1.0', 'patch'));
});

test('versiones: en package-lock.json cambian la raíz y packages[""], nada más', () => {
  const lock = JSON.stringify({ name: 'alphahouse', version: '0.1.0', packages: { '': { name: 'alphahouse', version: '0.1.0' }, 'node_modules/x': { version: '0.1.0' } } });
  const j = JSON.parse(withVersion(lock, '0.2.0'));
  assert.equal(j.version, '0.2.0');
  assert.equal(j.packages[''].version, '0.2.0');
  assert.equal(j.packages['node_modules/x'].version, '0.1.0');
  assert.ok(withVersion(lock, '0.2.0').endsWith('}\n'));
});

test('barrios marcados: se descarta lo inválido y se sacan repetidos', () => {
  assert.deepEqual(limpiarMarcados({
    agregados: { 'MALVIN NORTE': 2, UNION: '3', CORDON: 5, CERRO: 7, '': 1, AGUADA: true, GOES: false },
    quitados: ['PRADO NUEVA SAVONA', 'PRADO NUEVA SAVONA', 'privado:Carmel', ''],
    niveles: { UNION: 0, CERRO: 'x', 'LA TEJA': 4, AGUADA: true }
  }), {
    agregados: { 'MALVIN NORTE': 2, UNION: 3, CORDON: 5, AGUADA: true },
    quitados: ['PRADO NUEVA SAVONA', 'privado:Carmel'],
    niveles: { 'LA TEJA': 4 }
  });
  assert.deepEqual(limpiarMarcados(null), { agregados: {}, quitados: [], niveles: {} });
});

const Z = { indice: { CARRASCO: { t: 1, ieem: 'A2' }, BUCEO: { t: 3, ieem: 'B2' }, 'MALVIN NORTE': { t: 5, ieem: 'C3' } } };

test('niveles: categoría IEEM → nivel', () => {
  assert.deepEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3', 'X'].map(N.nivelDeCategoria), [1, 1, 2, 2, 3, 3, 4, 4, 5, null]);
  assert.equal(N.nombre(3), 'Caro');
  assert.equal(N.LISTA.length, 5);
});

test('niveles: efectivo = usuario, después agregados viejo, después índice', () => {
  assert.equal(N.nivelEfectivo('BUCEO', Z, {}), 3);
  assert.equal(N.nivelEfectivo('BUCEO', Z, { niveles: { BUCEO: 2 } }), 2);
  assert.equal(N.nivelEfectivo('MALVIN NORTE', Z, { agregados: { 'MALVIN NORTE': 2 } }), 2);
  assert.equal(N.nivelEfectivo('MALVIN NORTE', Z, { agregados: { 'MALVIN NORTE': 2 }, niveles: { 'MALVIN NORTE': 4 } }), 4);
  assert.equal(N.nivelEfectivo('NO EXISTE', Z, {}), null);
  assert.equal(N.cambiadoPorUsuario('BUCEO', Z, { niveles: { BUCEO: 2 } }), true);
  assert.equal(N.cambiadoPorUsuario('BUCEO', Z, { niveles: { BUCEO: 3 } }), false);
});

test('niveles: un barrio marcado sigue al índice, aunque el índice cambie después', () => {
  const vacio = { agregados: {}, quitados: ['MALVIN NORTE', 'privado:Carmel'], niveles: {} };
  const m = N.marcar(vacio, 'MALVIN NORTE');
  assert.deepEqual(m, { agregados: { 'MALVIN NORTE': true }, quitados: ['privado:Carmel'], niveles: {} });
  assert.deepEqual(vacio.agregados, {}, 'no toca el original');
  assert.equal(N.nivelEfectivo('MALVIN NORTE', Z, m), 5);
  const nuevo = { indice: { 'MALVIN NORTE': { t: 4 } } };
  assert.equal(N.nivelEfectivo('MALVIN NORTE', nuevo, m), 4);
  assert.equal(N.cambiadoPorUsuario('MALVIN NORTE', nuevo, m), false);
  // Con un nivel elegido antes de marcarlo, ese nivel queda.
  assert.equal(N.nivelEfectivo('BUCEO', Z, N.marcar({ niveles: { BUCEO: 2 } }, 'BUCEO')), 2);
});

test('niveles: elegir otro nivel y volver al del índice', () => {
  const m = N.ponerNivel({ agregados: { BUCEO: true }, quitados: [], niveles: {} }, 'BUCEO', 1, Z);
  assert.deepEqual(m, { agregados: { BUCEO: true }, quitados: [], niveles: { BUCEO: 1 } });
  assert.deepEqual(N.ponerNivel(m, 'BUCEO', 3, Z).niveles, {}, 'el del índice no queda como cambio');
  assert.deepEqual(N.volverAlIndice(m, 'BUCEO'), { agregados: { BUCEO: true }, quitados: [], niveles: {} });
  assert.deepEqual(N.ponerNivel({}, 'CARRASCO', 2, Z), { agregados: {}, quitados: [], niveles: { CARRASCO: 2 } }, 'sin marcar, no lo marca');
  // Marca de una versión anterior, con el nivel adentro: elegir o volver al índice la pasa al formato de ahora.
  const vieja = { agregados: { 'MALVIN NORTE': 2 }, quitados: [], niveles: {} };
  assert.deepEqual(N.ponerNivel(vieja, 'MALVIN NORTE', 4, Z), { agregados: { 'MALVIN NORTE': true }, quitados: [], niveles: { 'MALVIN NORTE': 4 } });
  assert.equal(N.nivelEfectivo('MALVIN NORTE', Z, N.ponerNivel(vieja, 'MALVIN NORTE', 5, Z)), 5);
  assert.equal(N.nivelEfectivo('MALVIN NORTE', Z, N.volverAlIndice(vieja, 'MALVIN NORTE')), 5);
});

test('índice: los 63 barrios INE con nivel 1–5, coherente con su categoría IEEM', () => {
  const zonas = JSON.parse(fs.readFileSync(new URL('../data/zonas.json', import.meta.url), 'utf8'));
  const ine = JSON.parse(fs.readFileSync(new URL('../data/barrios.json', import.meta.url), 'utf8')).map((b) => b.n);
  assert.equal(ine.length, 63);
  for (const n of ine) {
    const e = (zonas.indice || {})[n];
    assert.ok(e && [1, 2, 3, 4, 5].includes(e.t), n);
    if (e.ieem && !e.nota) assert.equal(N.nivelDeCategoria(e.ieem), e.t, n);
  }
  assert.deepEqual(['CARRASCO', 'BUCEO', 'PARQUE RODO', 'PRADO NUEVA SAVONA', 'BAÑADOS DE CARRASCO'].map((n) => zonas.indice[n].t), [1, 3, 4, 3, 2]);
  for (const n of ['TRES OMBUES PBLO VICTORIA', 'LAS CANTERAS', 'PUERTO']) {
    assert.equal(zonas.indice[n].t, 5, n);
    assert.ok(zonas.indice[n].nota, n);
  }
  for (const n of Object.keys(zonas.barrios)) assert.ok((zonas.indice[n] || n.startsWith('MA/')) && !('t' in zonas.barrios[n]) && !('fig' in zonas.barrios[n]), n);
});

test('niveles: hay cambios si hay marcas, quitados o niveles', () => {
  assert.equal(N.hayCambios({ agregados: {}, quitados: [], niveles: {} }), false);
  assert.equal(N.hayCambios({ agregados: {}, quitados: [], niveles: { CORDON: 3 } }), true);
  assert.equal(N.hayCambios(null), false);
});

test('páginas: solo http(s) con dominio, sin repetidas, nombre opcional y corto', () => {
  const out = limpiarFuentes([
    { url: 'https://www.ejemplo.com.uy/venta', nombre: 'Inmobiliaria' },
    { url: 'https://www.ejemplo.com.uy/venta' },
    { url: 'javascript:alert(1)' },
    { url: 'https://sinpunto' },
    'http://otra.com',
    { url: 'https://larga.com', nombre: 'x'.repeat(200) }
  ]);
  assert.deepEqual(out.map((f) => f.url), ['https://www.ejemplo.com.uy/venta', 'http://otra.com', 'https://larga.com']);
  assert.equal(out[0].nombre, 'Inmobiliaria');
  assert.equal(out[2].nombre.length, 80);
  assert.deepEqual(limpiarFuentes('no es lista'), []);
});

test('nivel de un barrio con los cambios del usuario encima, marcado o no', () => {
  const zonas = { indice: { CARRASCO: { t: 1 }, PRADO: { t: 3 }, CORDON: { t: 4 } } };
  assert.equal(nivelDe('CARRASCO', zonas, {}), 'tope de gama');
  assert.equal(nivelDe('PRADO', zonas, { quitados: ['PRADO'] }), 'caro');
  assert.equal(nivelDe('MALVIN NORTE', zonas, { agregados: { 'MALVIN NORTE': 2 } }), 'muy caro');
  assert.equal(nivelDe('CORDON', zonas, {}), 'medio');
  assert.equal(nivelDe('NADA', zonas, {}), null);
});

test('operación: con las flechas se pasa a la opción de al lado, dando la vuelta', () => {
  assert.equal(O.conFlecha('venta', 'ArrowRight'), 'alquiler');
  assert.equal(O.conFlecha('alquiler', 'ArrowDown'), 'ambos');
  assert.equal(O.conFlecha('ambos', 'ArrowRight'), 'venta');
  assert.equal(O.conFlecha('venta', 'ArrowLeft'), 'ambos');
  assert.equal(O.conFlecha('ambos', 'ArrowUp'), 'alquiler');
  assert.equal(O.conFlecha('venta', 'Enter'), null);
});

test('ícono: copia con la huella en el nombre, sin borrar las de otros accesos directos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphahouse-icono-'));
  try {
    const src = path.join(dir, 'origen.ico'), destino = path.join(dir, 'copias');
    fs.writeFileSync(src, 'uno');
    const a = iconoConHuella(src, destino);
    assert.match(path.basename(a), /^icono-[0-9a-f]{8}.ico$/);
    assert.equal(fs.readFileSync(a, 'utf8'), 'uno');
    fs.writeFileSync(src, 'dos');
    const b = iconoConHuella(src, destino);
    assert.notEqual(a, b);
    assert.deepEqual([fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8')], ['uno', 'dos']);
    assert.equal(iconoConHuella(path.join(dir, 'no-existe.ico'), destino), path.join(dir, 'no-existe.ico'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('operación: textos de los pedidos', () => {
  assert.equal(O.texto('alquiler'), 'en alquiler');
  assert.equal(O.texto('ambos'), 'en venta y en alquiler');
  assert.equal(O.texto('cualquiera'), 'en venta');
  const b = O.pedidoBarrio('Cordón', 'alquiler', []);
  assert.ok(b.startsWith('Buscá propiedades en alquiler en Cordón o muy cerca: de todo tipo'), b);
  assert.ok(b.endsWith('publicación. '), b);
  assert.match(b, /sin monoambientes/);
  assert.doesNotMatch(b, /Actualizar avisos/, 'un barrio sin marcar no lo cubre el barrido');
  const cubierto = O.pedidoBarrio('Buceo', 'venta', [], true);
  assert.match(cubierto, /InfoCasas ya lo trae "Actualizar avisos"/);
  assert.match(cubierto, /Gallito, webs de inmobiliarias y proyectos/);
  const m = O.pedidoMarcados('los barrios Carrasco', 'venta', []);
  assert.match(m, /InfoCasas ya lo trae "Actualizar avisos"/);
  assert.match(m, /sin monoambientes/);
  assert.doesNotMatch(m, /3 o 4 por barrio/);
  assert.ok(O.pedidoMarcados('los barrios Carrasco', 'ambos', ['https://a.uy']).includes('en venta y en alquiler en todos los barrios marcados del mapa: los barrios Carrasco.'));
  assert.ok(O.pedidoMarcados('x', 'venta', ['https://a.uy', 'https://b.uy']).endsWith('Revisá también estas páginas: https://a.uy , https://b.uy . '));
  assert.ok(O.pedidoPunto(-34.9, -56.16, 'venta', []).startsWith('Buscá propiedades en venta cerca de -34.90000, -56.16000 (radio de unos 800 m)'));
});

test('operación: qué pines se ven', () => {
  const v = { operacion: 'venta' }, a = { operacion: 'alquiler' }, sin = {}, raro = { operacion: 'permuta' };
  assert.deepEqual([v, a, sin, raro].map((p) => O.pinVisible(p, 'venta')), [true, false, true, true]);
  assert.deepEqual([v, a, sin].map((p) => O.pinVisible(p, 'alquiler')), [false, true, false]);
  assert.deepEqual([v, a, sin].map((p) => O.pinVisible(p, 'ambos')), [true, true, true]);
  assert.deepEqual(O.ocultos([v, a, sin], 'venta'), [a]);
  assert.equal(O.normalizar('ALQUILER'), 'venta');
  assert.equal(O.normalizar('ambos'), 'ambos');
});

test('operación: "Entendido" solo marca los cambios de precio de los pines que se ven', () => {
  const cambio = { anterior: 1, actual: 2, visto: false };
  const pins = [
    { id: 'v1', operacion: 'venta', cambio_precio: cambio },
    { id: 'a1', operacion: 'alquiler', cambio_precio: cambio },
    { id: 'v2', operacion: 'venta', cambio_precio: { ...cambio, visto: true } },
    { id: 'v3', operacion: 'venta' }
  ];
  assert.deepEqual(O.cambiosSinVer(pins, 'venta'), ['v1']);
  assert.deepEqual(O.cambiosSinVer(pins, 'alquiler'), ['a1']);
  assert.deepEqual(O.cambiosSinVer(pins, 'ambos'), ['v1', 'a1']);
  assert.deepEqual(O.cambiosSinVer([], 'venta'), []);
});

