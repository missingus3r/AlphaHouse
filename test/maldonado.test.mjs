import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { enArea, inGeom, nombreBarrio } from '../tools/barrio.mjs';
import { consultas, contexto, etiqueta, ubicar } from '../tools/ubicar.mjs';
import { normalize } from '../tools/pines.mjs';
import { barrer } from '../tools/barrido.mjs';
import { deptoDe } from '../tools/geocode.mjs';
import { calcular, cuantil } from '../tools/niveles.mjs';

const require = createRequire(import.meta.url);
const C = require('../app/claves.js');
const leer = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const M = JSON.parse(fs.readFileSync(new URL('./muestras/infocasas.json', import.meta.url), 'utf8'));

// Zonas de mentira, para probar la lógica sin depender de los contornos.
const cuadro = (lat, lon, d = 0.01) => ({ type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] });
const PEN = [-34.962, -54.945], CEN = [-34.906, -54.958], LAG = [-34.905, -54.839];
const BARRIOS = [...leer('barrios.json'), { n: 'MA/PENINSULA', nombre: 'Península', d: 'Maldonado', aprox: true, g: cuadro(...PEN) }, { n: 'MA/CENTRO', nombre: 'Centro', d: 'Maldonado', g: cuadro(...CEN) }];
const MVD = leer('barrios-privados.json').filter((p) => p.d !== 'Maldonado');
const PRIVADOS = [...MVD, { n: 'Laguna Blanca', d: 'Maldonado', ha: 40, g: cuadro(...LAG, 0.004) }, { n: '', d: 'Maldonado', ha: 3, g: cuadro(-34.88, -54.84, 0.002) }];
const zm = leer('zonas.json');
const ZONAS = { ...zm, barrios: { ...Object.fromEntries(Object.entries(zm.barrios).filter(([k]) => !k.startsWith('MA/'))), 'MA/PENINSULA': { name: 'Península' } } };
const TABLA = { slugs: { 'montevideo/buceo': { zona: 'BUCEO' }, 'montevideo/centro': { zona: 'CENTRO' }, 'maldonado/peninsula': { zona: 'MA/PENINSULA' }, 'maldonado/centro': { zona: 'MA/CENTRO' }, 'maldonado/barrios-privados': { zona: 'privados-ma' }, 'canelones/la-tahona': { zona: 'privados' } } };
const ctx = (marcados = {}) => contexto({ barrios: BARRIOS, privados: PRIVADOS, zonas: ZONAS, tabla: TABLA, marcados: { agregados: {}, quitados: [], niveles: {}, ...marcados } });
const aviso = (lat, lon, slug, aproximado = false) => ({ lat, lon, aproximado, barrios: slug ? [{ nombre: slug.split('/')[1], slug }] : [] });

test('región: de cada clave', () => {
  const r = (k) => C.regionDe(k, PRIVADOS);
  for (const k of ['BUCEO', 'CENTRO', 'privado:Carmel', 'privado:#17', 'privado:San Nicolás', 'privados', 'semiprivados']) assert.equal(r(k), 'montevideo', k);
  for (const k of ['MA/PENINSULA', 'privado:Laguna Blanca', `privado:#${PRIVADOS.length - 1}`, 'privados-ma']) assert.equal(r(k), 'maldonado', k);
});

test('claves: de fábrica y con una configuración de la 0.5.0', () => {
  const c = ctx({ agregados: { PALERMO: true }, quitados: ['BUCEO', 'privado:Carmel'] }).marcadas;
  assert.ok(c.has('MA/PENINSULA') && c.has('privado:Laguna Blanca') && c.has('privados-ma') && c.has('PALERMO') && c.has('privado:#17'));
  assert.ok(!c.has('MA/CENTRO') && !c.has('BUCEO') && !c.has('privado:Carmel') && !c.has('CENTRO'));
  const soloMa = ctx({ quitados: MVD.map((p, i) => C.clavePrivado(p, i)) }).marcadas;
  assert.ok(soloMa.has('privados-ma') && !soloMa.has('privados') && !soloMa.has('semiprivados'));
});

test('nombres: el visible de una zona de Maldonado y de un privado sin nombre', () => {
  assert.equal(nombreBarrio(BARRIOS.at(-2), ZONAS), 'Península');
  assert.equal(nombreBarrio(BARRIOS.find((b) => b.n === 'BAÑADOS DE CARRASCO'), ZONAS), 'Bañados de Carrasco');
  assert.equal(etiqueta('privados-ma', ctx()).barrio, 'Barrios privados (Maldonado)');
  assert.equal(etiqueta(`privado:#${PRIVADOS.length - 1}`, ctx()).barrio, 'Barrio privado sin nombre (Maldonado)');
  assert.equal(etiqueta('privado:#17', ctx()).barrio, 'Barrio privado sin nombre (Canelones)');
});

test('consultas: por región, y los privados de cada una', () => {
  const s = (z, m) => consultas(ctx(m), z).map((q) => q.slug).sort();
  assert.deepEqual(s('REGION:maldonado'), ['maldonado/barrios-privados', 'maldonado/peninsula']);
  assert.deepEqual(s('REGION:montevideo'), ['canelones/la-tahona', 'montevideo/buceo']);
  assert.deepEqual(s('GATED:maldonado'), ['maldonado/barrios-privados']);
  assert.deepEqual(s('GATED:montevideo'), ['canelones/la-tahona']);
  assert.deepEqual(s('GATED'), ['canelones/la-tahona', 'maldonado/barrios-privados']);
  assert.deepEqual(s('Península'), ['maldonado/peninsula']);
  assert.deepEqual(s('MA/CENTRO', { agregados: { 'MA/CENTRO': true } }), ['maldonado/centro']);
  assert.equal(consultas(ctx(), 'REGION:marte'), null);
});

test('ubicar: exacto y aproximado en Maldonado, y "Centro" no se mezcla con el de Montevideo', () => {
  assert.deepEqual(ubicar(aviso(...PEN, 'maldonado/peninsula'), 'Apto', ctx()).zonas, ['MA/PENINSULA']);
  assert.equal(ubicar(aviso(...PEN, 'maldonado/peninsula'), 'Apto', ctx()).barrio, 'Península');
  assert.equal(ubicar(aviso(...CEN, 'maldonado/centro', true), 'Apto', ctx()), null, 'sin marcar');
  assert.deepEqual(ubicar(aviso(...CEN, 'maldonado/centro', true), 'Apto', ctx({ agregados: { 'MA/CENTRO': true } })).zonas, ['MA/CENTRO']);
  assert.equal(ubicar(aviso(...CEN, 'montevideo/centro', true), 'Apto', ctx({ agregados: { 'MA/CENTRO': true } })), null);
});

test('ubicar: un punto en la otra punta no vale: al centro de su barrio', () => {
  const mvd = ubicar(aviso(...PEN, 'montevideo/buceo'), 'Apto', ctx());
  assert.deepEqual([mvd.zonas, mvd.precision], [['BUCEO'], 'aproximada']);
  assert.ok(mvd.lon < -56, String(mvd.lon));
  const ma = ubicar(aviso(-34.8889355, -56.1255583, 'maldonado/peninsula'), 'Apto', ctx());
  assert.deepEqual([ma.zonas, ma.precision], [['MA/PENINSULA'], 'aproximada']);
  assert.ok(ma.lon > -55);
  assert.ok(Math.abs(ubicar(aviso(0, 0, 'maldonado/peninsula'), 'x', ctx()).lat - PEN[0]) < 0.01);
});

test('ubicar: privados de Maldonado por punto, por título y general', () => {
  assert.deepEqual(ubicar(aviso(...LAG, 'maldonado/la-barra'), 'Casa', ctx()).zonas, ['privado:Laguna Blanca']);
  const g = (t, m) => ubicar(aviso(-34.9, -54.83, 'maldonado/barrios-privados', true), t, ctx(m));
  assert.deepEqual(g('Casa en Laguna Blanca').zonas, ['privado:Laguna Blanca']);
  assert.deepEqual([g('Casa en barrio cerrado').zonas, g('Casa en barrio cerrado').barrio], [['privados-ma'], 'Barrios privados (Maldonado)']);
  assert.equal(g('Casa en Laguna Blanca', { quitados: ['privado:Laguna Blanca'] }), null);
  assert.deepEqual(g('Casa estilo Carmel').zonas, ['privados-ma'], 'un privado de Canelones en el título no cuenta acá');
  assert.ok(ubicar(aviso(0, 0, 'maldonado/barrios-privados', true), 'Casa', ctx()).lon > -55.2);
});

test('área: Montevideo y Maldonado valen, el medio y el mar no', () => {
  assert.ok(enArea(-34.9, -56.15) && enArea(-34.96, -54.94) && enArea(-34.8, -55.35) && enArea(-34.83, -54.63));
  assert.ok(!enArea(-34.0, -55.0) && !enArea(0, 0) && !enArea(-34.9, 56.1) && !enArea(NaN, -56));
  assert.ok(!enArea(-34.96, -54.94, 'montevideo') && !enArea(-34.9, -56.15, 'maldonado') && enArea(-34.9, -56.15, 'canelones'));
  const pin = { titulo: 'x', url: 'https://x.uy/a', precision: 'exacta', ubicacion_fuente: 'y' };
  assert.ok(normalize({ ...pin, lat: -34.96, lon: -54.94 }).pin);
  assert.match(normalize({ ...pin, lat: -33.0, lon: -58.0 }).errs.join(), /fuera/);
});

test('geocodificador: reconoce Maldonado', () => {
  for (const q of ['Gorlero 800, Punta del Este', 'Calle 20, Maldonado', 'Rambla, Piriápolis', 'Piriapolis', 'Ruta 10, La Barra', 'Punta Ballena', 'José Ignacio', 'Solanas, Portezuelo']) assert.equal(deptoDe(q), 'MALDONADO', q);
  assert.equal(deptoDe('Av. Arocena 1580, Montevideo'), 'MONTEVIDEO');
  assert.equal(deptoDe('Av. Maldonado 1200, Montevideo'), 'MONTEVIDEO', 'la calle Maldonado está en Montevideo');
  assert.equal(deptoDe('Maldonado 1200, Montevideo'), 'MONTEVIDEO');
  assert.equal(deptoDe('Camino de los Horneros, Canelones'), 'CANELONES');
  assert.equal(deptoDe('Ellauri 500'), null);
});

test('barrido de una región: no pide, no toca ni da de baja lo de la otra', async () => {
  const p = (id, listado, zonas) => ({ id: `ic${id}`, portal_id: String(id), url: `https://www.infocasas.com.uy/a/${id}`, operacion: 'venta', zonas, listado, visto: '2026-01-01T00:00:00.000Z', origen: 'barrido', tipo: 'casa' });
  let est = [p(3000001, 'montevideo/buceo', ['BUCEO']), p(3000002, 'maldonado/peninsula', ['MA/PENINSULA'])];
  const pedidos = [], abiertos = [];
  const nuevo = { ...structuredClone(M.casa), id: 3000009, link: '/a/3000009', latitude: PEN[0], longitude: PEN[1], pointType: false, duplicated: [], locations: { neighbourhood: [{ name: 'Península', slug: ['neighbourhood-maldonado-peninsula'] }] } };
  const res = await barrer({ c: ctx(), zona: 'REGION:maldonado', fecha: '2026-11-30T00:00:00.000Z', cambiar: (fn) => { const r = fn(est); if (r) est = r; },
    pedir: async (u) => { pedidos.push(u); const data = /venta.*peninsula/.test(u) ? [nuevo] : []; return { final: u, status: 200, html: `<script id="__NEXT_DATA__" type="x">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: data.length, lastPage: 1 } } } } } })}</script>` }; },
    verificar: async ([u]) => { abiertos.push(u); return [{ url: u, publicacion: 'vencida', motivo: 'x' }]; } });
  assert.ok(pedidos.every((u) => /maldonado/.test(u)));
  assert.deepEqual(abiertos, ['https://www.infocasas.com.uy/a/3000002']);
  assert.equal(est.find((x) => x.id === 'ic3000001').estado, undefined);
  assert.deepEqual(est.find((x) => x.id === 'ic3000009').zonas, ['MA/PENINSULA']);
  assert.equal(res.nuevos, 1);
});

// ---------- datos ----------
const D = { zonas: leer('barrios-maldonado.json'), privados: leer('barrios-privados.json'), tabla: leer('infocasas.json'), zj: leer('zonas.json'), ine: leer('barrios.json') };
const real = (m = {}) => contexto({ barrios: [...D.ine, ...D.zonas], privados: D.privados, zonas: D.zj, tabla: D.tabla, marcados: { agregados: {}, quitados: [], niveles: {}, ...m } });
const cae = (lat, lon) => D.zonas.filter((z) => inGeom([lon, lat], z.g)).map((z) => z.nombre);

test('datos: claves y nombres únicos, anillos cerrados y adentro del área', () => {
  assert.equal(new Set(D.zonas.map((z) => z.n)).size, D.zonas.length);
  assert.equal(new Set(D.zonas.map((z) => z.nombre)).size, D.zonas.length);
  for (const z of D.zonas) {
    assert.match(z.n, /^MA\/[A-Z ]+$/);
    for (const r of (z.g.type === 'Polygon' ? [z.g.coordinates] : z.g.coordinates).flat()) {
      assert.deepEqual(r[0], r.at(-1), z.n);
      assert.ok(r.length >= 4);
      for (const [lon, lat] of r) assert.ok(enArea(lat, lon, 'maldonado'), `${z.n} ${lat},${lon}`);
    }
  }
});

test('datos: lugares conocidos caen donde tienen que caer', () => {
  for (const [lat, lon, n] of [[-34.9625, -54.9410, 'Península'], [-34.9375, -54.9375, 'Roosevelt'], [-34.9280, -54.9100, 'Golf'], [-34.9086, -55.0446, 'Punta Ballena'], [-34.8656, -55.2745, 'Piriápolis'], [-34.9080, -54.9586, 'Maldonado (resto)'], [-34.8457, -54.6355, 'José Ignacio'], [-34.9110, -54.8600, 'La Barra'], [-34.9054, -54.8220, 'Manantiales']]) assert.deepEqual(cae(lat, lon), [n], n);
});

test('datos: las zonas casi no se superponen', () => {
  let n = 0, dob = 0;
  for (let lat = -34.98; lat < -34.78; lat += 0.0015) for (let lon = -55.42; lon < -54.6; lon += 0.0015) { const k = cae(lat, lon).length; if (k) n++; if (k > 1) dob++; }
  assert.ok(n > 5000 && dob / n < 0.002, `${dob} de ${n}`);
});

test('datos: los de avisos dicen cuántos puntos y cuánto coinciden, y cumplen el mínimo', () => {
  const ap = D.zonas.filter((z) => z.aprox);
  assert.ok(ap.length >= 12);
  for (const z of ap.filter((x) => !/resto/.test(x.nombre))) assert.ok(z.puntos >= 8 && z.coincide >= 60, z.n);
  for (const n of ['Península', 'Cantegril', 'Beverly Hills', 'San Rafael', 'Barrio Córdoba']) assert.ok(ap.some((z) => z.nombre === n), n);
});

test('datos: los privados de Maldonado van al final y los índices de antes no se mueven', () => {
  const i = D.privados.findIndex((p) => p.d === 'Maldonado');
  assert.ok(i === 25 && D.privados.slice(i).every((p) => p.d === 'Maldonado' && p.ha > 0));
  assert.deepEqual(D.privados.slice(0, i).flatMap((p, k) => (p.n ? [] : [k])), [17, 18]);
});

test('datos: marcados de fábrica y tabla de InfoCasas', () => {
  const m = real().marcadas;
  for (const k of ['MA/PENINSULA', 'MA/CANTEGRIL', 'MA/PUNTA BALLENA', 'MA/PIRIAPOLIS', 'privado:Laguna Blanca', 'BUCEO', 'privado:Carmel']) assert.ok(m.has(k), k);
  for (const k of ['MA/MALDONADO', 'MA/SOLIS', 'MA/LA BARRA']) assert.ok(!m.has(k), k);
  const existe = new Set([...D.zonas.map((z) => z.n), ...D.privados.map((p) => 'privado:' + p.n), 'privados-ma']);
  for (const [s, t] of Object.entries(D.tabla.slugs)) if (s.startsWith('maldonado/')) { for (const z of [t.zona, ...(t.tambien || [])]) assert.ok(z === null || existe.has(z), `${s}: ${z}`); if (t.padre) assert.ok(D.tabla.slugs[t.padre], s); }
  for (const z of D.zonas) assert.ok(Object.values(D.tabla.slugs).some((t) => t.zona === z.n || (t.tambien || []).includes(z.n)), `sin listado: ${z.n}`);
});

test('consultas: en toda la región se piden los padres y no los hijos; en una zona, su listado', () => {
  const r = consultas(real(), 'REGION:maldonado').map((q) => q.slug).sort();
  assert.deepEqual(r, ['maldonado/jose-ignacio', 'maldonado/la-barra', 'maldonado/piriapolis', 'maldonado/punta-ballena', 'maldonado/punta-del-este']);
  assert.deepEqual(consultas(real(), 'Cantegril').map((q) => q.slug), ['maldonado/cantegril']);
  const todas = consultas(real()).map((q) => q.slug);
  assert.ok(todas.includes('montevideo/buceo') && todas.includes('maldonado/punta-del-este') && !todas.includes('maldonado/cantegril'));
});

test('porPunto: un nombre que abarca a otros va a donde cae el punto, y a su zona si no cae en ninguna', () => {
  const u = (lat, lon, slug, m) => ubicar(aviso(lat, lon, slug, true), 'Apto', real(m));
  assert.deepEqual(u(-34.9625, -54.9410, 'maldonado/punta-del-este').zonas, ['MA/PENINSULA']);
  assert.deepEqual(u(-34.9375, -54.9375, 'maldonado/playa-mansa').zonas, ['MA/ROOSEVELT']);
  assert.deepEqual(u(-34.9900, -54.9700, 'maldonado/playa-mansa').zonas, ['MA/PLAYA MANSA'], 'en el mar');
  assert.equal(u(-34.9110, -54.8600, 'maldonado/la-barra'), null, 'La Barra no está marcada');
  assert.deepEqual(u(-34.9625, -54.9410, 'maldonado/cantegril').zonas, ['MA/CANTEGRIL'], 'uno puntual manda sobre el punto');
  assert.equal(u(-34.75, -55.05, 'maldonado/laguna-del-sauce'), null);
});

test('bajas: un padre leído entero vale para sus hijos', async () => {
  const p = (id, listado) => ({ id: `ic${id}`, portal_id: String(id), url: `https://www.infocasas.com.uy/a/${id}`, operacion: 'venta', zonas: ['MA/CANTEGRIL'], listado, visto: '2026-01-01T00:00:00.000Z', origen: 'barrido', tipo: 'casa' });
  let est = [p(3000001, 'maldonado/cantegril'), p(3000002, 'maldonado/punta-del-este'), p(3000003, 'maldonado/maldonado')];
  const abiertos = [];
  const vivo = { ...structuredClone(M.casa), id: 3000009, link: '/a/3000009', latitude: PEN[0], longitude: PEN[1], pointType: false, duplicated: [], locations: {} };
  await barrer({ c: real(), zona: 'REGION:maldonado', fecha: '2026-11-30T00:00:00.000Z', cambiar: (fn) => { const r = fn(est); if (r) est = r; },
    pedir: async (u) => { const data = /venta/.test(u) ? [vivo] : []; return { final: u, status: 200, html: `<script id="__NEXT_DATA__" type="x">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: data.length, lastPage: 1 } } } } } })}</script>` }; },
    verificar: async ([u]) => { abiertos.push(u.slice(-7)); return [{ url: u, publicacion: 'activa' }]; } });
  assert.deepEqual(abiertos.sort(), ['3000001', '3000002']);
});

// ---------- niveles ----------
test('niveles: tercios de la oferta, con el peso de cada aviso, y la tabla del IEEM', () => {
  const xs = (zona, usd, m2, n, peso = 1) => Array.from({ length: n }, () => ({ zona, usd, m2, peso }));
  const r = calcular([...xs('MA/CARA', 900000, 200, 20), ...xs('MA/MEDIA', 300000, 100, 20), ...xs('MA/BARATA', 100000, 80, 20), ...xs('MA/POCOS', 900000, 100, 14)]);
  assert.deepEqual([r.zonas['MA/CARA'].ieem, r.zonas['MA/CARA'].t], ['A1', 1]);
  assert.equal(r.zonas['MA/BARATA'].t, 5);
  assert.ok(r.zonas['MA/MEDIA'].t > 1 && r.zonas['MA/MEDIA'].t < 5);
  assert.ok(!('MA/POCOS' in r.zonas), 'menos de 15 avisos: sin nivel');
  assert.deepEqual([r.zonas['MA/CARA'].precio, r.zonas['MA/CARA'].m2, r.zonas['MA/CARA'].n], [900000, 4500, 20]);
  assert.equal(cuantil([[1, 1], [2, 1], [3, 8]], 0.5), 3);
  assert.equal(cuantil([[NaN, 5], [2, 1]], 0.5), 2);
});

test('niveles: precios y metros absurdos no cuentan', () => {
  const base = Array.from({ length: 20 }, () => ({ zona: 'MA/X', usd: 300000, m2: 100 }));
  assert.deepEqual(calcular([...base, { zona: 'MA/X', usd: 1, m2: 100 }, { zona: 'MA/X', usd: 300000, m2: 1 }, { zona: 'MA/X', usd: 9e9, m2: 100 }]).zonas['MA/X'].m2, 3000);
});

test('niveles: los guardados son coherentes con su categoría', () => {
  const NV = require('../app/niveles.js');
  const ma = Object.entries(D.zj.indice).filter(([k]) => k.startsWith('MA/'));
  assert.ok(ma.length >= 30);
  for (const [k, e] of ma) { assert.ok(D.zonas.some((z) => z.n === k), k); assert.equal(NV.nivelDeCategoria(e.ieem), e.t, k); assert.ok(e.n >= 15 && e.precio > 0 && e.m2 > 0, k); }
  assert.ok(D.zj.fuentes.icma);
});

// ---------- lo que encontró la revisión ----------
const CENTRO_MANSA = [-34.9302, -54.9480], CENTRO_BRAVA = [-34.9475, -54.9288], BASURA = [-34.91337, -54.94264], BASURA_MAR = [-34.9550, -54.9710];

test('genéricos: el punto de InfoCasas para Playa Mansa y Playa Brava no los manda al barrio donde cae', () => {
  assert.deepEqual([cae(...CENTRO_MANSA), cae(...CENTRO_BRAVA)], [['Cantegril'], ['Aidy Grill']], 'por eso hace falta');
  const m = ubicar(aviso(...CENTRO_MANSA, 'maldonado/playa-mansa', true), 'Apto', real());
  assert.deepEqual([m.zonas, m.barrio, m.precision, m.lat, m.lon, m.generico], [['MA/PLAYA MANSA'], 'Playa Mansa', 'aproximada', ...CENTRO_MANSA, true]);
  assert.match(m.ubicacion_fuente, /punto genérico/);
  const b = ubicar(aviso(...CENTRO_BRAVA, 'maldonado/playa-brava', true), 'Apto', real());
  assert.deepEqual([b.zonas, b.barrio, b.nivel ?? null], [['MA/PUNTA DEL ESTE'], 'Playa Brava', null]);
  // En otro punto sigue decidiendo el punto, y uno puntual en ese mismo lugar es de su barrio.
  assert.deepEqual(ubicar(aviso(-34.9375, -54.9375, 'maldonado/playa-mansa', true), 'Apto', real()).zonas, ['MA/ROOSEVELT']);
  assert.deepEqual(ubicar(aviso(...CENTRO_MANSA, 'maldonado/cantegril', true), 'Apto', real()).zonas, ['MA/CANTEGRIL']);
});

test('genéricos: los puntos que comparten decenas de barrios no son una ubicación, aunque vengan como exactos', () => {
  const todas = { agregados: Object.fromEntries(D.zonas.map((z) => [z.n, true])) };
  for (const p of [BASURA, BASURA_MAR]) for (const s of ['chihuahua', 'solis', 'jose-ignacio', 'pinares', 'playa-brava', 'punta-fria', 'manantiales']) for (const ap of [false, true]) {
    const u = ubicar(aviso(...p, 'maldonado/' + s, ap), 'Apto', real(todas));
    assert.ok(u, s);
    assert.equal(u.precision, 'aproximada', s);
    assert.ok(!u.zonas.includes('MA/BARRIO CORDOBA'), s);
  }
  assert.deepEqual(ubicar(aviso(...BASURA, 'maldonado/chihuahua'), 'x', real(todas)).zonas, ['MA/CHIHUAHUA']);
  assert.equal(ubicar(aviso(...BASURA, 'maldonado/playa-brava'), 'x', real()).barrio, 'Playa Brava');
});

test('aproximado: un privado no sale solo del punto', () => {
  const ca = D.privados.find((p) => p.n === 'La Cañada').g.coordinates[0][0];
  assert.ok(!ubicar(aviso(ca[1], ca[0], 'maldonado/jaguel', true), 'Casa', real())?.zonas.some((z) => z.startsWith('privado:')));
});

test('privados por título: solo los de esa parte', () => {
  const z = (t, s) => ubicar(aviso(-34.78, -55.38, s, true), t, real({ agregados: { 'MA/SOLIS': true } }))?.zonas;
  assert.deepEqual(z('Casa con la cañada al fondo', 'maldonado/solis'), ['MA/SOLIS']);
  assert.deepEqual(ubicar(aviso(-34.92, -54.93, 'maldonado/beverly-hills', true), 'Casa en La Cañada', real()).zonas, ['privado:La Cañada', 'MA/BEVERLY HILLS']);
});

test('exacto: entre dos balnearios entra en el que dice el aviso si está cerca; lejos, no', () => {
  const m = real({ agregados: { 'MA/LAS FLORES': true } }).marcadas && { agregados: { 'MA/LAS FLORES': true } };
  const u = (lat, lon) => ubicar(aviso(lat, lon, 'maldonado/las-flores'), 'Casa', real(m));
  assert.deepEqual(cae(-34.8000, -55.3330 + 0.012), []);
  assert.deepEqual([u(-34.8000, -55.3210)?.zonas, u(-34.8000, -55.3210)?.precision], [['MA/LAS FLORES'], 'exacta']);
  assert.equal(u(-34.70, -55.33), null);
});

test('barrido: un aviso que sale del listado padre queda con el de su barrio, y barrer ese barrio encuentra su baja', async () => {
  const pag = (data) => `<script id="__NEXT_DATA__" type="x">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: data.length, lastPage: 1 } } } } } })}</script>`;
  const d = (id, slug) => ({ ...structuredClone(M.casa), id, link: '/a/' + id, latitude: -34.9254, longitude: -54.9466, pointType: false, duplicated: [], locations: { neighbourhood: [{ name: 'x', slug: ['neighbourhood-maldonado-' + slug] }, { name: 'PdE', slug: ['neighbourhood-maldonado-punta-del-este'] }] } });
  let est = [];
  const uno = d(3000001, 'cantegril'), dos = d(3000002, 'cantegril');
  const correr = (zona, fecha, data, abiertos = []) => barrer({ c: real(), zona, fecha, cambiar: (fn) => { const r = fn(est); if (r) est = r; }, pedir: async (u) => ({ final: u, status: 200, html: pag(/venta/.test(u) ? data : []) }), verificar: async ([u]) => { abiertos.push(u.slice(-7)); return [{ url: u, publicacion: 'activa' }]; } }).then(() => abiertos);
  await correr('REGION:maldonado', '2026-11-29T00:00:00.000Z', [uno, dos]);
  assert.deepEqual(est.map((p) => p.listado), ['maldonado/cantegril', 'maldonado/cantegril']);
  assert.deepEqual(await correr('Cantegril', '2026-11-30T00:00:00.000Z', [uno]), ['3000002']);
});

test('consultas: una zona no pide el padre y además sus hijos', () => {
  const s = (z) => consultas(real(), z).map((q) => q.slug);
  assert.deepEqual(s('Piriápolis'), ['maldonado/piriapolis']);
  assert.ok(!s('Punta Ballena').some((x) => TABLA_REAL[x].padre === 'maldonado/punta-ballena'));
  assert.ok(!s('GATED:maldonado').includes('maldonado/club-laguna-blanca'));
  assert.deepEqual(s('Playa Mansa (paradas)'), s('MA/PLAYA MANSA'));
  assert.ok(s('MA/PLAYA MANSA').includes('maldonado/playa-mansa'));
});
const TABLA_REAL = D.tabla.slugs;

test('geocodificador: una calle con nombre de balneario, sin decir el lugar, no es Maldonado', () => {
  for (const q of ['Solís 1234', 'Juan Díaz de Solís y Ellauri', 'La Barra 300']) assert.equal(deptoDe(q), null, q);
});

test('niveles: la mediana de la zona respeta el peso de cada aviso', () => {
  const xs = (usd, n, peso) => Array.from({ length: n }, () => ({ zona: 'MA/X', usd, m2: 100, peso }));
  assert.equal(calcular([...xs(100000, 20, 1), ...xs(500000, 10, 10)]).zonas['MA/X'].precio, 500000);
});

test('niveles: los guardados salen de la muestra del repo', () => {
  const r = calcular(JSON.parse(fs.readFileSync(new URL('../scripts/maldonado/muestra.json', import.meta.url), 'utf8')).map(([zona, usd, m2, peso]) => ({ zona, usd, m2, peso })));
  for (const [k, x] of Object.entries(r.zonas)) assert.deepEqual([D.zj.indice[k]?.t, D.zj.indice[k]?.n], [x.t, x.n], k);
});
