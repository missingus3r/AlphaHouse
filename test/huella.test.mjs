import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { huella } = require('../app/huella.js');
const { avisoCodigo } = require('../app/renderer/aviso.js');

function proyecto() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-'));
  const poner = (f, t) => { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  poner('package.json', '{"version":"0.6.0"}');
  poner('app/main.js', 'a'); poner('app/renderer/map.js', 'b'); poner('app/renderer/style.css', 'c');
  poner('data/zonas.json', '{}'); poner('data/pins.json', '[]'); poner('tools/pin.mjs', 'x'); poner('README.md', 'r');
  return { d, poner };
}

test('huella: cambia con lo que la app carga al abrir', () => {
  for (const f of ['app/main.js', 'app/renderer/map.js', 'app/renderer/style.css', 'data/zonas.json', 'package.json']) {
    const { d, poner } = proyecto();
    const antes = huella(d);
    assert.equal(typeof antes, 'string');
    poner(f, 'otra cosa');
    assert.notEqual(huella(d), antes, f);
  }
  const { d, poner } = proyecto();
  const antes = huella(d);
  poner('app/nuevo.js', 'n');
  assert.notEqual(huella(d), antes, 'un archivo nuevo');
});

test('huella: no cambia con los datos del usuario, las herramientas ni los textos, ni al reescribir lo mismo', () => {
  const { d, poner } = proyecto();
  const antes = huella(d);
  for (const f of ['data/pins.json', 'data/barrios-marcados.json', 'data/ui-state.json', 'data/barrido.json', 'data/fuentes.json', 'tools/pin.mjs', 'README.md', 'app/main.js.123.tmp']) poner(f, 'zzz');
  poner('app/main.js', 'a');
  assert.equal(huella(d), antes);
});

test('huella: los finales de línea de Windows no son un cambio', () => {
  const { d, poner } = proyecto();
  poner('app/main.js', 'a\nb\n');
  const antes = huella(d);
  poner('app/main.js', 'a\r\nb\r\n');
  assert.equal(huella(d), antes);
});

test('huella: si no se puede leer, null (no se avisa)', () => {
  assert.equal(huella(path.join(os.tmpdir(), 'no-existe-' + process.pid)), null);
});

test('huella: la del proyecto real se puede sacar', () => {
  assert.equal(typeof huella(path.resolve(import.meta.dirname, '..')), 'string');
});

test('aviso de código: con otra versión, con la misma, y nada si no cambió', () => {
  assert.equal(avisoCodigo({ viejo: false, version: '0.6.0' }, '0.6.0'), null);
  assert.equal(avisoCodigo(null, '0.6.0'), null);
  const a = avisoCodigo({ viejo: true, version: '0.6.0' }, '0.4.0');
  assert.equal(a.text, 'Esta ventana quedó vieja (0.4.0): cerrá y abrí AlphaHouse para usar la 0.6.0');
  assert.equal(a.kind, 'vieja');
  assert.match(a.detalle, /\/resume/);
  assert.equal(avisoCodigo({ viejo: true, version: '0.6.0' }, '0.6.0').text, 'Esta ventana quedó vieja: el código cambió. Cerrá y abrí AlphaHouse para usarlo');
});
