#!/usr/bin/env node
// Geocodifica direcciones de Montevideo, Canelones y Maldonado.
//
//   node tools/geocode.mjs "Av. Arocena 1580, Montevideo"         dirección con número de puerta
//   node tools/geocode.mjs "Ellauri y Benito Blanco, Montevideo"  esquina ("y", "e", "esq.", "esquina")
//   node tools/geocode.mjs --reverse -34.8905 -56.0560            dirección de un punto
//
// Fuentes, en este orden:
//   1. Servicio de direcciones de la IDE Uruguay (direcciones.ide.uy): el registro oficial, con números de
//      puerta y esquinas. Sin clave. Cuando no entiende un pedido devuelve cualquier cosa, así que cada
//      resultado se valida (nombre de la calle, número cercano, dentro del área metropolitana).
//      Su servicio de ruta y km (rutakm) devuelve 0,0 para todo: no se usa.
//   2. Nominatim (OpenStreetMap): lugares y calles que la IDE no resuelve. Máximo 1 pedido por segundo.
// La salida es JSON. Cada candidato trae `precision_sugerida` (exacta | calle | aproximada), `fuente`
// y el `barrio` del mapa donde cae. Con varios candidatos, el primero suele ser el mejor.
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AREAS, enArea, where } from './barrio.mjs';

const UA = 'AlphaHouse (app personal de escritorio)';
const viewbox = (a) => `${a.oeste},${a.norte},${a.este},${a.sur}`;
// Sin departamento se busca en las dos áreas juntas; lo que caiga en el medio se descarta después.
const TODA = { oeste: AREAS.montevideo.oeste, este: AREAS.maldonado.este, norte: AREAS.montevideo.norte, sur: AREAS.maldonado.sur };
const IDE = 'https://direcciones.ide.uy/api/v1/geocode';
const STAMP = path.join(os.tmpdir(), 'alphahouse-nominatim.stamp');
const MAX = 5;

// ---------- utilidades ----------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
// Palabras que no ayudan a reconocer una calle (tipo de vía, títulos, artículos).
const VACIAS = new Set(['AV', 'AVDA', 'AVENIDA', 'CALLE', 'BV', 'BVAR', 'BVR', 'BULEVAR', 'CAMINO', 'CNO', 'RAMBLA', 'PASAJE', 'PJE',
  'DR', 'DOCTOR', 'ING', 'INGENIERO', 'GRAL', 'GENERAL', 'PTE', 'PRESIDENTE', 'CNEL', 'CORONEL', 'MTRO', 'MAESTRO',
  'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'MONTEVIDEO', 'CANELONES', 'URUGUAY']);
const fichas = (s) => norm(s).split(' ').filter((t) => t && !VACIAS.has(t));
// La calle que pidió el usuario coincide si todas sus palabras significativas están en el nombre oficial.
// Una inicial ("M. Otero") vale por cualquier palabra que empiece con esa letra ("MANUEL B OTERO").
const mismaCalle = (pedida, oficial) => {
  const a = fichas(pedida), b = fichas(oficial);
  return a.some((t) => t.length > 1) && a.every((t) => b.includes(t) || (t.length === 1 && b.some((x) => x.startsWith(t))));
};

async function polite() {
  try {
    const last = Number(fs.readFileSync(STAMP, 'utf8')) || 0;
    const wait = last + 1100 - Date.now();
    if (wait > 0) await sleep(wait);
  } catch {}
  fs.writeFileSync(STAMP, String(Date.now()));
}

async function getJSON(url, nombre) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${nombre} respondió ${r.status}`);
  return r.json();
}
const ide = (op, params) => getJSON(`${IDE}/${op}?${new URLSearchParams(params)}`, 'IDE');
async function nominatim(op, params) {
  await polite();
  return getJSON(`https://nominatim.openstreetmap.org/${op}?${new URLSearchParams(params)}`, 'Nominatim');
}

function candidato(lat, lon, extra) {
  const w = where(lat, lon);
  return { lat: +(+lat).toFixed(6), lon: +(+lon).toFixed(6), ...extra, barrio: w.barrio };
}

// ---------- interpretación del pedido ----------
const LUGARES_MALDONADO = /punta del este|punta ballena|piri[aá]polis|\bla barra\b|jos[eé] ignacio|manantiales|portezuelo|ocean park|punta colorada|punta negra|\bsol[ií]s\b|chihuahua|solanas/i;
/** El departamento del pedido: el que dice después de la calle ("Maldonado 1200, Montevideo" es Montevideo), o null. */
export function deptoDe(q) {
  const partes = q.split(',').map((s) => s.trim()).filter(Boolean);
  const lugar = partes.length > 1 ? partes.slice(1).join(', ') : '';
  if (/montevideo/i.test(lugar || q)) return 'MONTEVIDEO';
  // Sin coma, el nombre de un balneario puede ser el de una calle ("Solís 1234"): solo vale si es todo el pedido.
  const solo = !lugar && LUGARES_MALDONADO.exec(q)?.[0].length === q.trim().length;
  if (/maldonado/i.test(lugar) || LUGARES_MALDONADO.test(lugar) || solo) return 'MALDONADO';
  if (/canelones|ciudad de la costa|solymar|lagomar|shangril|el pinar|la tahona|horneros/i.test(q)) return 'CANELONES';
  return null;
}
function interpretar(q) {
  const partes = q.split(',').map((s) => s.trim()).filter(Boolean);
  // La primera parte es la calle; se le saca el apartamento u oficina ("apto 302", "of. 5").
  const calle = (partes[0] || q).replace(/\s+(?:apto|apt|ap|esc|of|oficina|unidad|piso)\.?\s*\S+$/i, '');
  const dep = deptoDe(q);
  const esq = calle.split(/\s+(?:y|e|esq\.?|esquina)\s+/i);
  const num = calle.match(/^(.*?\S)\s+(?:(?:n[º°o]?|nro|num)\.?\s*)?(\d{1,5})\s*(?:bis|[a-c])?$/i);
  return {
    q, dep,
    esquina: esq.length === 2 && !/\bkm\b/i.test(calle) ? { a: esq[0].trim(), b: esq[1].trim() } : null,
    puerta: num && !/\bkm\.?\s*$/i.test(num[1].trim()) && !/\bruta\b/i.test(calle) ? { calle: num[1].trim(), numero: +num[2] } : null
  };
}
// Sin departamento en el pedido se aceptan los del mapa (hay calles con el mismo nombre en todo el país).
const deptoOk = (p, d) => (p.dep ? [p.dep] : ['MONTEVIDEO', 'CANELONES', 'MALDONADO']).includes(norm(d));
const areaDe = (dep) => (dep === 'MALDONADO' ? AREAS.maldonado : dep ? AREAS.montevideo : TODA);

// ---------- IDE ----------
const parecidas = new Set(); // esquinas reales de la primera calle cuyo nombre se parece a la segunda
async function ideEsquina(p) {
  const { a, b } = p.esquina;
  const calles = (await ide('candidates', { q: p.dep ? `${a}, ${p.dep}` : a, limit: 10 }))
    .filter((c) => c.type === 'CALLE' && deptoOk(p, c.departamento) && mismaCalle(a, c.nomVia));
  const vistas = new Set(), out = [];
  for (const c of calles.filter((c) => !vistas.has(c.idCalle) && vistas.add(c.idCalle)).slice(0, 3)) {
    for (const e of await ide('findEsq', { idcalle: c.idCalle })) {
      const otra = String(e.address || '').split(/ ESQ /)[1]?.split(',')[0];
      if (!otra || !enArea(e.lat, e.lng)) continue;
      if (!mismaCalle(b, otra)) {
        if (fichas(b).some((t) => fichas(otra).includes(t))) parecidas.add(`${c.nomVia} esq. ${otra}`);
        continue;
      }
      out.push(candidato(e.lat, e.lng, { nombre: `${c.nomVia} esq. ${otra}, ${c.localidad}`, tipo: 'esquina', precision_sugerida: 'calle', fuente: 'IDE Uruguay' }));
    }
  }
  return out;
}

async function idePuerta(p) {
  const { calle, numero } = p.puerta;
  const res = await ide('direcUnica', { q: `${calle} ${numero}, ${p.dep || 'MONTEVIDEO'}`, limit: 5 });
  return res.filter((c) => c.type === 'CALLEyPORTAL' && enArea(c.lat, c.lng) && deptoOk(p, c.departamento) && mismaCalle(calle, c.nomVia))
    .map((c) => ({ c, dif: Math.abs((c.portalNumber || 0) - numero) }))
    .filter(({ dif }) => dif <= 50)
    .map(({ c, dif }) => candidato(c.lat, c.lng, {
      nombre: `${c.nomVia} ${c.portalNumber}, ${c.localidad}`,
      tipo: 'puerta',
      precision_sugerida: c.state === 1 || dif <= 10 ? 'exacta' : 'calle',
      fuente: 'IDE Uruguay',
      ...(dif ? { nota: `el ${numero} no está en el registro; es la puerta registrada más cercana` } : {})
    }));
}

// ---------- Nominatim ----------
const precisionDe = (c) => {
  const t = c.addresstype || c.type;
  if (c.address?.house_number || ['house', 'building', 'apartments', 'residential_building'].includes(t) || (c.category || c.class) === 'building') return 'exacta';
  if ((c.category || c.class) === 'highway' || ['road', 'street', 'pedestrian', 'intersection'].includes(t)) return 'calle';
  return 'aproximada';
};
async function nominatimBuscar(q, dep) {
  const j = await nominatim('search', { q, format: 'jsonv2', addressdetails: '1', limit: String(MAX), countrycodes: 'uy', viewbox: viewbox(areaDe(dep)), bounded: '1' });
  return j.filter((c) => enArea(+c.lat, +c.lon)).map((c) => candidato(c.lat, c.lon, { nombre: c.display_name, tipo: c.addresstype || c.type, precision_sugerida: precisionDe(c), fuente: 'Nominatim' }));
}

// ---------- comandos ----------
async function main() {
  const args = process.argv.slice(2);
  const avisos = [];
  const intentar = async (nombre, fn) => { try { return await fn(); } catch (e) { avisos.push(`${nombre}: ${e.message}`); return []; } };

  if (args[0] === '--reverse') {
    const [lat, lon] = args.slice(1).map(Number);
    const [osm, puerta] = await Promise.all([
      intentar('Nominatim', () => nominatim('reverse', { format: 'jsonv2', addressdetails: '1', lat, lon })),
      intentar('IDE', () => ide('reverse', { latitud: lat, longitud: lon, limit: 1 }))
    ]);
    const p = Array.isArray(puerta) ? puerta[0] : null;
    console.log(JSON.stringify({
      direccion: osm?.display_name || null,
      puerta_mas_cercana: p ? `${p.address}${p.localidad ? ', ' + p.localidad : ''}` : null,
      barrio: where(lat, lon).barrio,
      ...(avisos.length ? { avisos } : {})
    }, null, 2));
  } else if (args.length) {
    const p = interpretar(args.join(' '));
    let out = [];
    if (p.esquina) out.push(...await intentar('IDE', () => ideEsquina(p)));
    else if (p.puerta) out.push(...await intentar('IDE', () => idePuerta(p)));
    // Nominatim no entiende esquinas: solo se le pregunta si la IDE no encontró la esquina, y nunca por la
    // primera calle sola (devolvería puntos sueltos sobre esa calle, que parecen la esquina y no lo son).
    if (!p.esquina || !out.length) out.push(...await intentar('Nominatim', () => nominatimBuscar(p.q, p.dep)));
    const vistos = new Set();
    out = out.filter((c) => { const k = `${c.lat.toFixed(4)},${c.lon.toFixed(4)}`; return !vistos.has(k) && vistos.add(k); }).slice(0, MAX);
    if (out.length) console.log(JSON.stringify(avisos.length ? { candidatos: out, avisos } : out, null, 2));
    else {
      console.log(JSON.stringify({
        sin_resultados: p.q,
        ...(parecidas.size ? { esquinas_parecidas: [...parecidas].slice(0, 8) } : {}),
        nota: p.esquina ? 'No encontré esa esquina. Revisá los nombres de las calles; si no aparece, ubicá el pin en el barrio con precision "aproximada".'
          : 'Sin resultados. Si es un barrio privado o un km de ruta o de camino, ubicá el pin dentro del barrio con precision "aproximada".',
        ...(avisos.length ? { avisos } : {})
      }, null, 2));
    }
    if (avisos.length && !out.length) process.exitCode = 1;
  } else {
    console.log('Uso: node tools/geocode.mjs "dirección" | --reverse <lat> <lon>');
  }
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await main();
