import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aPin, crudo, desplegar, entra, leerListado, permitida, urlListado } from '../tools/infocasas.mjs';

// Avisos reales de listados de InfoCasas (29/11/2026), recortados a los campos que se usan.
const M = JSON.parse(fs.readFileSync(new URL('./muestras/infocasas.json', import.meta.url), 'utf8'));
const con = (d, extra) => ({ ...structuredClone(d), ...extra });
const pagina = (data, info = {}) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { fetchResult: { searchFast: { data, paginatorInfo: { total: 1053, lastPage: 51, currentPage: 1, ...info } } } } } })}</script></html>`;
const URL1 = 'https://www.infocasas.com.uy/venta/inmuebles/montevideo/buceo';

test('listado: dirección por operación, barrio y página', () => {
  assert.equal(urlListado({ operacion: 'venta', slug: 'montevideo/buceo' }), URL1);
  assert.equal(urlListado({ operacion: 'alquiler', slug: 'canelones/carmel', pagina: 3 }), 'https://www.infocasas.com.uy/alquiler/inmuebles/canelones/carmel/pagina3');
});

test('listado: lo que el robots.txt excluye no se pide', () => {
  assert.ok(permitida(URL1));
  assert.ok(!permitida('https://www.infocasas.com.uy/venta/casas-y-apartamentos/montevideo/buceo'));
  assert.ok(!permitida('https://www.infocasas.com.uy/alquiler/inmuebles/montevideo/mercado-modelo-y-bolivar'));
  assert.ok(!permitida('https://www.infocasas.com.uy/proyectos/beone-caracas-y-rivera-c/15017462'));
  assert.ok(permitida('https://www.infocasas.com.uy/casa-con-patio-y-cochera/193169563'), 'las publicaciones no están excluidas');
});

test('listado: lee filas, total y páginas', () => {
  const r = leerListado({ pedida: URL1, final: URL1, status: 200, html: pagina([M.casa, M.apto1]) });
  assert.equal(r.estado, 'ok');
  assert.equal(r.total, 1053);
  assert.equal(r.paginas, 51);
  assert.deepEqual(r.filas.map((d) => d.id), [M.casa.id, M.apto1.id]);
});

test('listado: un barrio que no existe redirige al departamento y no se usa', () => {
  const r = leerListado({ pedida: URL1.replace('buceo', 'no-existe'), final: 'https://www.infocasas.com.uy/venta/inmuebles/montevideo', status: 200, html: pagina([M.casa], { total: 29676 }) });
  assert.equal(r.estado, 'redirigido');
  assert.equal(r.filas.length, 0);
});

test('listado: bloqueos, errores y página sin datos', () => {
  for (const status of [403, 429]) assert.equal(leerListado({ pedida: URL1, final: URL1, status, html: '' }).estado, 'bloqueado');
  assert.equal(leerListado({ pedida: URL1, final: 'https://www.infocasas.com.uy/captcha?x', status: 200, html: 'captcha' }).estado, 'bloqueado');
  assert.equal(leerListado({ pedida: URL1, final: URL1, status: 200, html: '<title>Just a moment...</title><div class="cf-chl"></div>' }).estado, 'bloqueado');
  assert.equal(leerListado({ pedida: URL1, final: URL1, status: 502, html: '' }).estado, 'error');
  assert.equal(leerListado({ pedida: URL1, final: URL1, status: 200, html: '<html>hola</html>' }).estado, 'error');
});

test('escondidos: salen los de adentro, sin repetir, y también los de un monoambiente', () => {
  const ids = desplegar([M.monoConEscondidos, M.casa, M.casa]).map((d) => d.id);
  assert.ok(ids.includes(M.monoConEscondidos.duplicated[0].id));
  assert.ok(ids.includes(M.casa.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('qué entra: 1 dormitorio o más', () => {
  for (const k of ['apto1', 'aptoAprox', 'casa', 'pozo', 'alquilerPesos', 'terreno', 'proyecto', 'proyectoConId']) assert.equal(entra(M[k]).si, true, k);
  for (const k of ['mono', 'monoConEscondidos', 'oficina', 'local', 'cochera']) assert.equal(entra(M[k]).si, false, k);
});

test('qué entra: casa sin dormitorios cargados sí, salvo que el título diga monoambiente', () => {
  assert.equal(entra(con(M.casa, { bedrooms: 0 })).si, true);
  assert.equal(entra(con(M.casa, { bedrooms: null })).si, true);
  assert.match(M.casa0.title, /monoambiente/i);
  assert.equal(entra(M.casa0).si, false);
  assert.equal(entra(con(M.casa, { bedrooms: 0, title: 'Casa mono ambiente' })).si, false);
});

test('qué entra: un apartamento cargado con 1 dormitorio pero titulado monoambiente no; si también ofrece de 1, sí', () => {
  const t = (title, bedrooms = 1) => entra(con(M.apto1, { title, bedrooms })).si;
  assert.ok(!t('Apartamento monoambiente en venta en Punta Carretas - 107'));
  assert.ok(!t('VENTA MONOAMBIENTE FRENTE AL MAR'));
  assert.ok(t('VIA 21. Estrena monoambiente y 1 dorm. Ocupación inmediata.'));
  assert.ok(t('Innovador edificio en venta con monoambiente, 1 2 3 dorm!'));
  assert.ok(t('Monoambiente o un dormitorio'));
  assert.ok(t('Apartamento con monoambiente de servicio', 3));
  assert.ok(entra(con(M.casa, { title: 'Casa + Monoambiente', bedrooms: 1 })).si, 'una casa con un monoambiente además es una casa');
});

test('qué entra: proyecto solo de monoambientes no; de oficinas o cocheras tampoco; chacra sí', () => {
  const mono = con(M.proyecto, { commercial_units: M.proyecto.commercial_units.filter((u) => u.bedrooms === 0) });
  assert.equal(entra(mono).si, false);
  assert.equal(entra(con(M.proyecto, { commercial_units: {}, bedrooms: 0 })).si, false);
  assert.equal(entra(con(M.proyecto, { commercial_units: {}, bedrooms: 2 })).si, true);
  assert.equal(entra(con(M.proyecto, { property_type: { id: 9, name: 'Oficina' } })).si, false);
  assert.equal(entra(con(M.terreno, { property_type: { id: 9, name: 'Chacra o Campo' } })).si, true);
  for (const n of ['Edificio', 'Hotel', 'Depósito', 'Negocio Especial']) assert.equal(entra(con(M.casa, { property_type: { id: 9, name: n } })).si, false, n);
});

test('qué entra: lo que el portal marca vendido, dado de baja o inactivo no', () => {
  for (const x of [{ active: false }, { sold: true }, { deleted: true }, { pausd: true }]) assert.equal(entra(con(M.casa, x)).si, false, JSON.stringify(x));
});

test('pin: datos del aviso', () => {
  const p = aPin(M.apto1);
  assert.equal(p.portal_id, String(M.apto1.id));
  assert.equal(p.url, 'https://www.infocasas.com.uy' + M.apto1.link);
  assert.equal(p.fuente, 'InfoCasas');
  assert.equal(p.origen, 'barrido');
  assert.equal(p.tipo, 'apartamento');
  assert.equal(p.operacion, 'venta');
  assert.equal(p.precio, M.apto1.price.amount);
  assert.equal(p.moneda, 'USD');
  assert.equal(p.precio_usd, M.apto1.price_amount_usd);
  assert.equal(p.dormitorios, 1);
  assert.equal(p.cocheras, M.apto1.garage);
  assert.equal(p.lat, undefined, 'la ubicación la decide ubicar.mjs');
  assert.equal(aPin(M.pozo).estado_inmueble, 'En Pozo');
  assert.equal(aPin(M.terreno).tipo, 'terreno');
  assert.equal(aPin(M.terreno).dormitorios, undefined);
});

test('pin: cochera, año y estado sin declarar quedan sin dato', () => {
  const p = aPin(con(M.apto1, { garage: 0, construction_year: null, technicalSheet: [] }));
  assert.ok(!('cocheras' in p) && !('anio' in p) && !('estado_inmueble' in p));
  assert.ok(!('cocheras' in aPin(con(M.apto1, { garage: 40 }))), '40 cocheras es un error de carga');
});

test('pin: alquiler en pesos, con gastos comunes y valor en dólares', () => {
  const p = aPin(M.alquilerPesos);
  assert.equal(p.operacion, 'alquiler');
  assert.equal(p.moneda, 'UYU');
  assert.equal(p.precio, 22500);
  assert.equal(p.precio_usd, 554);
  assert.equal(p.gastos_comunes, 4300);
  assert.equal(p.gastos_moneda, 'UYU');
});

test('pin: precio oculto, en cero o sin precio es "Consultar"', () => {
  for (const price of [{ amount: 0, currency: { name: 'U$S' } }, { amount: 5, hidePrice: true, currency: { name: 'U$S' } }, null, undefined]) {
    const p = aPin(con(M.casa, { price }));
    assert.ok(!('precio' in p) && !('precio_usd' in p) && !('moneda' in p), JSON.stringify(price));
  }
  assert.ok(!('precio' in aPin(con(M.casa, { hidePrice: true }))));
});

test('pin: una moneda que no es dólar ni peso se pasa a dólares', () => {
  const p = aPin(con(M.casa, { price: { amount: 900000, currency: { name: 'UI' } }, price_amount_usd: 150000 }));
  assert.deepEqual([p.precio, p.moneda], [150000, 'USD']);
});

test('pin: un proyecto va con el precio desde y los dormitorios de sus unidades de 1 o más', () => {
  const p = aPin(M.proyecto);
  const de1 = M.proyecto.commercial_units.filter((u) => u.bedrooms >= 1);
  assert.equal(p.tipo, 'proyecto');
  assert.equal(p.precio, Math.min(...de1.map((u) => u.price.amount)));
  assert.deepEqual(p.dormitorios_lista, [1, 2]);
  assert.equal(p.dormitorios, 1);
  assert.equal(p.proyecto_id, '15017461');
  assert.equal(p.unidades.length, M.proyecto.commercial_units.length);
  assert.equal(typeof p.unidades[0], 'string');
  assert.match(p.descripcion, /unidades/);
  assert.equal(aPin(M.proyectoConId).proyecto_id, '15018697');
});

test('pin: la unidad suelta sabe de qué proyecto es', () => {
  const u = aPin(con(M.apto1, { isProjectUnit: true, project: { id: 777 } }));
  assert.equal(u.tipo, 'apartamento');
  assert.equal(u.proyecto_id, '777');
  assert.ok(!('proyecto_id' in aPin(M.apto1)));
});

test('crudo: coordenadas como número, si es aproximado y los barrios del aviso', () => {
  const c = crudo(con(M.aptoAprox, { latitude: '-34.9', longitude: '-56.1' }));
  assert.deepEqual([c.lat, c.lon, c.aproximado], [-34.9, -56.1, true]);
  assert.deepEqual(c.barrios, [{ nombre: 'Buceo', slug: 'montevideo/buceo' }]);
  const n = crudo(con(M.casa, { latitude: null, locations: {} }));
  assert.ok(Number.isNaN(n.lat));
  assert.deepEqual(n.barrios, []);
});
