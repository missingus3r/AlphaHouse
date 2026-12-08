import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reactivar, registrarPrecio, variacion, vencer } from '../tools/pines.mjs';
import { vigencia } from '../tools/ficha.mjs';

const pin = (extra = {}) => ({ id: 'abc', titulo: 'Casa', precio: 540000, moneda: 'USD', agregado: '2026-11-01T10:00:00.000Z', ...extra });
const next = (data) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data } } })}</script>`;
const ld = (availability) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'RealEstateListing', offers: { price: 1, availability } })}</script>`;
const IC = 'https://www.infocasas.com.uy/casa-en-venta-en-carrasco/194175190';
const GAL = 'https://www.gallito.com.uy/venta-casa-carrasco-montevideo-3-dormitorios-inmuebles-23949883';

test('precio: el primer cambio guarda el original y el nuevo, con aviso sin ver', () => {
  const p = pin();
  const c = registrarPrecio(p, 520000, 'USD', '2026-11-27T12:00:00.000Z');
  assert.deepEqual(c, { anterior: 540000, moneda_anterior: 'USD', actual: 520000, moneda: 'USD', fecha: '2026-11-27T12:00:00.000Z', visto: false });
  assert.equal(p.precio, 520000);
  assert.deepEqual(p.historial_precios, [
    { precio: 540000, moneda: 'USD', fecha: '2026-11-01T10:00:00.000Z' },
    { precio: 520000, moneda: 'USD', fecha: '2026-11-27T12:00:00.000Z' }
  ]);
  assert.equal(variacion(c), -3.7);
});

test('precio: el segundo cambio se suma al histórico; el mismo precio no es cambio', () => {
  const p = pin();
  registrarPrecio(p, 520000, 'USD', 'f1');
  assert.equal(registrarPrecio(p, 520000, 'USD', 'f2'), null);
  registrarPrecio(p, 560000, 'U$S', 'f3');
  assert.deepEqual(p.historial_precios.map((h) => h.precio), [540000, 520000, 560000]);
  assert.equal(p.cambio_precio.anterior, 520000);
  assert.ok(variacion(p.cambio_precio) > 0);
});

test('precio: sin precio nuevo no hace nada; sin precio viejo lo toma sin aviso; cambio de moneda sin %', () => {
  const p = pin();
  assert.equal(registrarPrecio(p, null, 'USD'), null);
  assert.equal(registrarPrecio(p, '', 'USD'), null);
  const sin = pin({ precio: undefined });
  assert.equal(registrarPrecio(sin, 300000, 'USD'), null);
  assert.equal(sin.precio, 300000);
  assert.equal(sin.historial_precios, undefined);
  const c = registrarPrecio(pin(), 25000000, 'UYU');
  assert.equal(c.moneda, 'UYU');
  assert.equal(variacion(c), null);
});

test('vencer y reactivar', () => {
  const p = vencer(pin(), 'InfoCasas la dio de baja', 'f');
  assert.equal(p.estado, 'vencida');
  assert.deepEqual(p.vencida, { fecha: 'f', motivo: 'InfoCasas la dio de baja' });
  reactivar(p);
  assert.equal(p.estado, undefined);
  assert.equal(p.vencida, undefined);
});

test('vigencia: InfoCasas', () => {
  assert.equal(vigencia({ url: IC, final: IC, status: 200, html: next({ latitude: -34.8, active: true, deleted: false, sold: false, pausd: false }) }).estado, 'activa');
  assert.match(vigencia({ url: IC, final: 'https://www.infocasas.com.uy/venta/apartamentos?addeletedid=194175190', status: 200 }).motivo, /dio de baja/);
  assert.match(vigencia({ url: IC, final: IC, status: 200, html: next({ latitude: -34.8, active: true, sold: true, soldDate: '2026-11-20' }) }).motivo, /vendida \(2026-11-20\)/);
  assert.match(vigencia({ url: IC, final: IC, status: 200, html: next({ latitude: -34.8, active: false }) }).motivo, /inactiva/);
  assert.match(vigencia({ url: IC, final: IC, status: 200, html: next({ latitude: -34.8, active: true, pausd: true }) }).motivo, /pausada/);
  // Un cambio de nombre en la dirección, con el mismo número, no es una baja.
  assert.equal(vigencia({ url: IC, final: 'https://www.infocasas.com.uy/otro-titulo/194175190', status: 200, html: next({ latitude: -34.8, active: true }) }).estado, 'activa');
});

test('vigencia: Gallito y en general', () => {
  assert.equal(vigencia({ url: GAL, final: GAL, status: 200, html: ld('https://schema.org/InStock') }).estado, 'activa');
  assert.equal(vigencia({ url: GAL, final: 'https://www.gallito.com.uy/inmuebles/casas/venta/montevideo/carrasco', status: 200 }).estado, 'vencida');
  assert.match(vigencia({ url: GAL, final: GAL, status: 200, html: ld('https://schema.org/SoldOut') }).motivo, /SoldOut/);
  assert.match(vigencia({ url: 'https://ejemplo.com/proyecto', final: 'https://ejemplo.com/proyecto', status: 404 }).motivo, /404/);
  assert.equal(vigencia({ url: 'https://ejemplo.com/proyecto', final: 'https://ejemplo.com/proyecto', status: 200, html: '<h1>Proyecto</h1>' }).estado, 'dudosa');
});
