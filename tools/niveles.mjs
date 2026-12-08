#!/usr/bin/env node
// Niveles de las zonas de Maldonado, con el método del IEEM: la mediana del precio ofrecido (A, B, C) y la del USD/m²
// (1, 2, 3), y la misma tabla de categoría a nivel que Montevideo (app/niveles.js). Los umbrales son los tercios de la
// oferta de Maldonado: con los de Montevideo casi todo sería tope de gama.
//
//   node tools/niveles.mjs --muestra scripts/maldonado/muestra.json   con la muestra de InfoCasas
//   node tools/niveles.mjs                                            con los pines del barrido (data/pins.json)
//   --guardar                                                         lo escribe en data/zonas.json (indice)
//
// Solo casas y apartamentos en venta. Una zona con menos de 15 avisos queda sin nivel.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const NIVELES = require('../app/niveles.js');
const { activo } = require('../app/avisos.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIN_AVISOS = 15;

/** El valor que deja por debajo la fracción `q` del peso total. */
export function cuantil(xs, q) {
  const s = xs.filter(([v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  const total = s.reduce((a, [, p]) => a + p, 0);
  let acum = 0;
  for (const [v, p] of s) { acum += p; if (acum >= total * q) return v; }
  return undefined;
}

/**
 * avisos: [{ zona, usd, m2, peso }]. Devuelve { umbrales: { precio: [B, A], m2: [2, 1] }, zonas: { clave: { t, ieem,
 * precio, m2, n } } }. El peso compensa una muestra que no toma la misma parte de cada listado.
 */
export function calcular(avisos) {
  const buenos = avisos.filter((a) => a.usd >= 20000 && a.usd <= 2e7).map((a) => ({ ...a, peso: a.peso || 1, uxm: a.m2 >= 20 && a.m2 <= 2000 ? a.usd / a.m2 : NaN }));
  const t = (f, q) => cuantil(buenos.map((a) => [f(a), a.peso]), q);
  const umbrales = { precio: [t((a) => a.usd, 1 / 3), t((a) => a.usd, 2 / 3)], m2: [t((a) => a.uxm, 1 / 3), t((a) => a.uxm, 2 / 3)] };
  const zonas = {};
  for (const z of new Set(buenos.map((a) => a.zona))) {
    const suyos = buenos.filter((a) => a.zona === z);
    if (suyos.length < MIN_AVISOS) continue;
    const precio = cuantil(suyos.map((a) => [a.usd, a.peso]), 0.5), m2 = cuantil(suyos.map((a) => [a.uxm, a.peso]), 0.5);
    if (!Number.isFinite(m2)) continue;
    const ieem = (precio >= umbrales.precio[1] ? 'A' : precio >= umbrales.precio[0] ? 'B' : 'C') + (m2 >= umbrales.m2[1] ? 1 : m2 >= umbrales.m2[0] ? 2 : 3);
    zonas[z] = { t: NIVELES.nivelDeCategoria(ieem), ieem, precio: Math.round(precio / 1000) * 1000, m2: Math.round(m2), n: suyos.length };
  }
  return { umbrales, zonas };
}

function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--muestra');
  const DATA = process.env.ALPHAHOUSE_DATA || path.join(ROOT, 'data');
  const avisos = i >= 0
    ? JSON.parse(fs.readFileSync(args[i + 1], 'utf8')).map(([zona, usd, m2, peso]) => ({ zona, usd, m2, peso }))
    : JSON.parse(fs.readFileSync(path.join(DATA, 'pins.json'), 'utf8')).filter((p) => activo(p) && p.origen === 'barrido' && !p.generico && p.operacion !== 'alquiler' && ['casa', 'apartamento'].includes(p.tipo) && p.zonas?.[0]?.startsWith('MA/')).map((p) => ({ zona: p.zonas[0], usd: p.precio_usd, m2: p.m2 }));
  const r = calcular(avisos);
  console.log(`${avisos.length} avisos · umbrales: precio ${r.umbrales.precio.join(' / ')} · USD/m² ${r.umbrales.m2.map(Math.round).join(' / ')}`);
  for (const [z, x] of Object.entries(r.zonas).sort((a, b) => a[1].t - b[1].t || b[1].m2 - a[1].m2)) console.log(`${x.t} ${x.ieem} ${z.padEnd(30)} USD ${x.precio.toLocaleString('es-UY')} · USD ${x.m2.toLocaleString('es-UY')}/m² · ${x.n} avisos`);
  if (!args.includes('--guardar')) return;
  // Se reescriben solo las líneas MA/ del índice, para no reordenar el resto del archivo.
  const f = path.join(ROOT, 'data', 'zonas.json');
  let s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  s = s.replace(/,\n    "MA\/[^"]+": \{"t":[^\n]*\}(?=,?\n)/g, '');
  const mes = new Date().toISOString().slice(0, 7);
  const lineas = Object.entries(r.zonas).sort((a, b) => a[0].localeCompare(b[0])).map(([z, x]) => `    ${JSON.stringify(z)}: {"t": ${x.t}, "ieem": "${x.ieem}", "precio": ${x.precio}, "m2": ${x.m2}, "mes": "${mes}", "f": "icma", "n": ${x.n}}`);
  const k = s.indexOf('"PUERTO": {"t"'), fin = s.indexOf('\n', k);
  s = s.slice(0, fin) + ',\n' + lineas.join(',\n') + s.slice(fin);
  JSON.parse(s);
  fs.writeFileSync(f, s);
  console.log('Guardado en data/zonas.json.');
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
