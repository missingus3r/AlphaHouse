import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { aPin } from '../tools/infocasas.mjs';
import { fusionar } from '../tools/barrido.mjs';
import { fotosDe, leerVarias } from '../tools/ficha.mjs';
import { normalize, ponerFotos } from '../tools/pines.mjs';

const FOTOS = createRequire(import.meta.url)('../app/fotos.js');
const M = JSON.parse(fs.readFileSync(new URL('./muestras/infocasas.json', import.meta.url), 'utf8'));
const IMG = 'https://cdn2.infocasas.com.uy/repo/img/';
const a = IMG + '6af68ff765641_infocdn__3247300jpg.jpg', b = IMG + '6af68ff9693e5_infocdn__3247303jpg.jpg', c = IMG + '6af68ffb00317_infocdn__3247305jpg.jpg';

// ---------- elegir y miniatura ----------
test('fotos: hasta 2, sin repetir, solo https, y acepta textos u objetos', () => {
  assert.deepEqual(FOTOS.elegir([a, a, { image: b }, c]), [a, b]);
  assert.deepEqual(FOTOS.elegir([{ url: a }, { contentUrl: b }]), [a, b]);
  assert.deepEqual(FOTOS.elegir(['http://x.com/f.jpg', 'data:image/png;base64,xx', '', null, 'javascript:alert(1)', a]), [a]);
  assert.equal(FOTOS.elegir([]), undefined, 'sin fotos no hay campo');
  assert.equal(FOTOS.elegir(undefined), undefined);
});

test('fotos: se saltean logos, íconos, svg y gif', () => {
  assert.deepEqual(FOTOS.elegir(['https://inmo.com.uy/img/logo-inmo.png', 'https://inmo.com.uy/favicon.ico', 'https://inmo.com.uy/x.svg', 'https://inmo.com.uy/cargando.gif', a]), [a]);
});

test('fotos: una dirección relativa se resuelve contra la página', () => {
  assert.deepEqual(FOTOS.elegir(['/fotos/1.jpg'], 'https://inmo.com.uy/casa/123'), ['https://inmo.com.uy/fotos/1.jpg']);
});

test('miniatura: InfoCasas la achica su CDN; las demás van como están', () => {
  assert.equal(FOTOS.miniatura(a), IMG + 'th.outside400x300.6af68ff765641_infocdn__3247300jpg.jpg');
  assert.equal(FOTOS.miniatura(IMG + 'th.outside400x300.x.jpg'), IMG + 'th.outside400x300.x.jpg', 'no se achica dos veces');
  assert.equal(FOTOS.miniatura('https://img.gallito.com.uy/x.jpg'), 'https://img.gallito.com.uy/x.jpg');
  assert.equal(FOTOS.miniatura('javascript:alert(1)'), '');
  const uc = 'https://uploadcare.engelvoelkers.com/4228674b-9f6e-49b6-a7d0-0e6338ceed56/';
  assert.equal(FOTOS.miniatura(uc), uc + '-/resize/400x/', 'Engel & Völkers: uploadcare la achica');
  assert.equal(FOTOS.miniatura(uc + '-/resize/800x/'), uc + '-/resize/800x/', 'si ya viene con un cambio, no se toca');
});

// ---------- barrido ----------
test('barrido: el pin guarda las 2 primeras fotos del aviso, o la de portada', () => {
  assert.deepEqual(aPin({ ...M.casa, img: a, images: [{ id: 1, image: a }, { id: 2, image: b }, { id: 3, image: c }] }).fotos, [a, b]);
  assert.deepEqual(aPin({ ...M.casa, img: c, images: [] }).fotos, [c]);
  assert.ok(!('fotos' in aPin({ ...M.casa, img: null, images: [] })));
});

test('barrido: a un pin de Claude sin fotos se le ponen; si ya tenía, quedan las suyas', () => {
  const d = { ...structuredClone(M.casa), id: 1000010, link: '/aviso/1000010', img: a, images: [{ image: a }, { image: b }] };
  const aviso = { ...aPin(d), zonas: ['BUCEO'], listado: 'montevideo/buceo', lat: -34.888936, lon: -56.125558, precision: 'exacta', ubicacion_fuente: 'x' };
  const mio = { id: 'abc', titulo: 'Mío', url: 'https://www.infocasas.com.uy/aviso/1000010', operacion: 'venta', lat: -34.9, lon: -56.1, precision: 'calle', ubicacion_fuente: 'geocodificada', tipo: 'casa' };
  const F = '2026-12-02T10:00:00.000Z';
  assert.deepEqual(fusionar([structuredClone(mio)], [aviso], { fecha: F, corrida: F }).pins[0].fotos, [a, b]);
  assert.deepEqual(fusionar([{ ...mio, fotos: [c] }], [aviso], { fecha: F, corrida: F }).pins[0].fotos, [c]);
});

// ---------- ficha.mjs (las demás páginas) ----------
const next = (data) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { data } } })}</script>`;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

test('ficha: fotos de InfoCasas, del JSON-LD o de og:image, en ese orden', () => {
  assert.deepEqual(fotosDe(next({ latitude: -34.9, img: a, images: [{ image: b }, { image: c }] }), 'https://www.infocasas.com.uy/x/1'), [b, c]);
  assert.deepEqual(fotosDe(ld({ '@type': 'Product', name: 'Casa', image: ['https://img.gallito.com.uy/1.jpg', 'https://img.gallito.com.uy/2.jpg', 'https://img.gallito.com.uy/3.jpg'] }), 'https://www.gallito.com.uy/x'), ['https://img.gallito.com.uy/1.jpg', 'https://img.gallito.com.uy/2.jpg']);
  assert.deepEqual(fotosDe(ld({ '@type': 'House', image: { '@type': 'ImageObject', url: 'https://inmo.com.uy/f.jpg' } }), 'https://inmo.com.uy/casa'), ['https://inmo.com.uy/f.jpg']);
  assert.deepEqual(fotosDe('<meta property="og:image" content="https://inmo.com.uy/portada.jpg">', 'https://inmo.com.uy/casa'), ['https://inmo.com.uy/portada.jpg']);
  assert.equal(fotosDe('<html>nada</html>', 'https://inmo.com.uy/casa'), undefined);
});

test('revisión: pone las fotos solo si el pin no tenía', () => {
  const sin = { id: 'x' }, con = { id: 'y', fotos: [c] };
  assert.equal(ponerFotos(sin, [a, b]), true);
  assert.deepEqual(sin.fotos, [a, b]);
  assert.equal(ponerFotos(con, [a]), false);
  assert.deepEqual(con.fotos, [c]);
  assert.equal(ponerFotos({ fotos: [] }, undefined), false);
});

test('leer varias: un sitio que bloquea (429, captcha) no se vuelve a pedir en la misma corrida; los demás sí', async () => {
  const pedidos = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async (url) => {
    pedidos.push(url);
    const bloquea = url.startsWith('https://bloquea.uy');
    return { url, status: bloquea ? 429 : 200, ok: !bloquea, text: async () => '<html><title>Casa</title></html>' };
  };
  try {
    const r = await leerVarias(['https://bloquea.uy/a/1234567', 'https://otro.uy/b/7654321', 'https://bloquea.uy/c/2345678', 'https://bloquea.uy/d/3456789']);
    assert.deepEqual(pedidos, ['https://bloquea.uy/a/1234567', 'https://otro.uy/b/7654321']);
    assert.deepEqual(r.map((x) => x.estado), ['bloqueado', 'ok', 'bloqueado', 'bloqueado']);
    assert.match(r[2].avisos[0], /no se pidió/);
  } finally { globalThis.fetch = antes; }
});

test('cargar: fotos inválidas se limpian y las buenas quedan', () => {
  const pin = { titulo: 'Casa', url: 'https://inmo.com.uy/casa/1', lat: -34.9, lon: -56.1, precision: 'calle', ubicacion_fuente: 'geocodificada' };
  assert.deepEqual(normalize({ ...pin, fotos: ['javascript:x', a, b, c] }).pin.fotos, [a, b]);
  assert.ok(!('fotos' in normalize({ ...pin, fotos: 'no' }).pin));
});
