// Qué listados de InfoCasas hay que pedir para las zonas marcadas, y en qué zona del mapa entra cada aviso (o si no
// entra en ninguna). La tabla de barrios de InfoCasas es data/infocasas.json.
//
// - Punto exacto: vale el punto. Entra si cae en un barrio, privado o semiprivado marcado; si no, no, diga lo que diga
//   el aviso (mucho de Barra de Carrasco se publica como Carrasco). Si cae en uno marcado pero a más de 1 km del que
//   dice el aviso, uno de los dos está mal: baja a aproximada y va al que dice (salvo que caiga en un privado). En
//   Maldonado hay campo entre los balnearios: si no cae en ninguna zona, vale la que dice el aviso si está cerca.
// - Punto aproximado, o sin ubicación útil: vale el barrio que dice el aviso.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cargarBarrios, enArea, inGeom, nivelDe, nombreBarrio, nombrePrivado, tipoPrivado } from './barrio.mjs';

const { clavePrivado, clavesMarcadas, generalDe, regionDe } = createRequire(import.meta.url)('../app/claves.js');
const DATA = process.env.ALPHAHOUSE_DATA ? path.resolve(process.env.ALPHAHOUSE_DATA) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const KM_TOLERANCIA = 1;
const KM_FUERA = 3;
// Donde se publican los semiprivados sin punto exacto: ahí el título dice en cuál está.
const CERCA_DE_SEMIS = new Set(['CARRASCO', 'CARRASCO NORTE', 'BAÑADOS DE CARRASCO', 'semiprivados']);
const GENERALES = { privados: 'Barrios privados (Canelones)', semiprivados: 'Barrios semiprivados (Montevideo)', 'privados-ma': 'Barrios privados (Maldonado)' };
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- contexto ----------
const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8').replace(/^﻿/, '')); } catch { return d; } };

/** Geometrías, zonas marcadas y tabla. Sin argumentos, las de data/. */
export function contexto({ barrios, privados, zonas, marcados, tabla } = {}) {
  const c = {
    barrios: barrios ?? cargarBarrios(DATA),
    privados: privados ?? leer('barrios-privados.json', []),
    zonas: zonas ?? leer('zonas.json', {}),
    marcados: marcados ?? leer('barrios-marcados.json', {}),
    tabla: tabla ?? leer('infocasas.json', { slugs: {} })
  };
  c.marcadas = clavesMarcadas(c);
  c.geos = new Map([...c.barrios.map((b) => [b.n, b.g]), ...c.privados.map((p, i) => [clavePrivado(p, i), p.g])]);
  c.porNombre = new Map(c.barrios.map((b) => [b.n, b]));
  c.porClave = new Map(c.privados.map((p, i) => [clavePrivado(p, i), p]));
  return c;
}

/** El nombre y el nivel de una clave, como los escribe pin.mjs. */
export function etiqueta(clave, c) {
  if (GENERALES[clave]) return { barrio: GENERALES[clave], nivel: clave === 'semiprivados' ? 'barrio semiprivado' : 'barrio privado' };
  const p = c.porClave.get(clave);
  if (p) return { barrio: nombrePrivado(p), nivel: tipoPrivado(p) };
  return { barrio: nombreBarrio(c.porNombre.get(clave) || { n: clave }, c.zonas), nivel: nivelDe(clave, c.zonas, c.marcados) };
}

// ---------- consultas ----------
/** La clave marcada que corresponde a un nombre (la misma clave, o su nombre visible, sin importar tildes). */
function claveDe(zona, c) {
  const n = norm(zona), ks = [...c.marcadas];
  return ks.find((x) => x === zona) || ks.find((x) => [x.replace(/^privado:/, ''), etiqueta(x, c).barrio, etiqueta(x, c).barrio.replace(/ \(.*/, '')].some((y) => norm(y) === n)) || null;
}
/** El nombre visible de la zona pedida. */
export const nombreDe = (zona, c) => { const k = claveDe(zona, c); return k ? etiqueta(k, c).barrio : zona; };
/**
 * Los listados de las zonas marcadas, o de una sola (clave, nombre visible, GATED para todos los privados,
 * REGION:maldonado o REGION:montevideo, GATED:<región>). null si esa zona no existe o no está marcada. `zonas`: las
 * claves marcadas por las que se pide cada uno. Si se pide un listado padre, no se piden sus hijos.
 */
export function consultas(c, zona) {
  let quiere = c.marcadas;
  const [, que, region] = /^(GATED|REGION)(?::(.+))?$/.exec(zona || '') || [];
  if (que) {
    if (region && !['montevideo', 'maldonado'].includes(region)) return null;
    quiere = new Set([...c.marcadas].filter((k) => (que === 'REGION' || k.startsWith('privado:') || GENERALES[k]) && (!region || regionDe(k, c.privados) === region)));
  } else if (zona) {
    const k = claveDe(zona, c);
    if (!k) return null;
    quiere = new Set([k]);
  }
  const out = [];
  for (const [slug, t] of Object.entries(c.tabla.slugs || {})) {
    const zonas = [t.zona, ...(t.tambien || [])].filter((z) => z && quiere.has(z));
    if (zonas.length) out.push({ slug, zonas });
  }
  const pedidos = new Set(out.map((q) => q.slug));
  return out.filter((q) => !pedidos.has(c.tabla.slugs[q.slug].padre));
}

// ---------- geometría ----------
const RAD = Math.PI / 180;
const poligonos = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
/** Kilómetros de un punto al borde de una geometría (0 si está adentro). */
export function distanciaKm(lat, lon, g) {
  if (inGeom([lon, lat], g)) return 0;
  const kx = 111.32 * Math.cos(lat * RAD), ky = 110.57;
  let min = Infinity;
  for (const p of poligonos(g)) for (const r of p) for (let i = 1; i < r.length; i++) {
    const ax = (r[i - 1][0] - lon) * kx, ay = (r[i - 1][1] - lat) * ky, bx = (r[i][0] - lon) * kx, by = (r[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

/** Un punto adentro de la geometría: el medio del tramo más ancho a la altura de su centro. */
function centro(g) {
  const anillo = poligonos(g).map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  const lats = anillo.map((p) => p[1]);
  const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const xs = [];
  for (let i = 1; i < anillo.length; i++) {
    const [x1, y1] = anillo[i - 1], [x2, y2] = anillo[i];
    if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
  }
  xs.sort((a, b) => a - b);
  let mejor = [xs[0], xs[1]];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > mejor[1] - mejor[0]) mejor = [xs[i], xs[i + 1]];
  return { lat, lon: (mejor[0] + mejor[1]) / 2 };
}
function centroDe(clave, c) {
  if (!GENERALES[clave]) return centro(c.geos.get(clave));
  const cs = c.privados.filter((p) => generalDe(p) === clave).map((p) => centro(p.g));
  return { lat: cs.reduce((a, x) => a + x.lat, 0) / cs.length, lon: cs.reduce((a, x) => a + x.lon, 0) / cs.length };
}

// ---------- ubicar ----------
/** Las claves donde cae un punto: primero el privado o semiprivado, después el barrio INE. */
function dondeCae(lat, lon, c) {
  const i = c.privados.findIndex((p) => inGeom([lon, lat], p.g));
  const b = c.barrios.find((x) => inGeom([lon, lat], x.g));
  return [i >= 0 ? clavePrivado(c.privados[i], i) : null, b ? b.n : null].filter(Boolean);
}

/** El privado de ese general ("privados", "semiprivados", "privados-ma") que nombra el título, o null. */
function nombrado(titulo, c, general, posibles) {
  const t = ` ${norm(titulo)} `;
  const i = c.privados.findIndex((p, k) => p.n && generalDe(p) === general && (!posibles || posibles.includes(clavePrivado(p, k))) && t.includes(` ${norm(p.n)} `));
  return i >= 0 ? clavePrivado(c.privados[i], i) : null;
}

/**
 * Zonas de un aviso según el barrio que dice (y el título, si ese barrio es general). undefined: no dice nada útil. Un
 * barrio que abarca a otros (porPunto) tampoco: decide el punto, y si no cae en ninguna zona queda en la del barrio.
 */
function zonasDelAviso(barrios, titulo, c) {
  const b = barrios.find((x) => c.tabla.slugs[x.slug]);
  if (!b) return undefined;
  const t = c.tabla.slugs[b.slug];
  if (t.zona === 'privados' || t.zona === 'privados-ma') return [nombrado(titulo, c, t.zona) || t.zona];
  if (b.slug.startsWith('maldonado/')) {
    // Solo los privados de esa parte: "la cañada al fondo" en Solís no es La Cañada de Punta del Este.
    const p = nombrado(titulo, c, 'privados-ma', [...(t.tambien || []), ...(c.tabla.slugs[t.padre]?.tambien || [])]);
    if (p) return [p, ...(t.zona && t.zona !== p ? [t.zona] : [])];
    if (t.porPunto) return undefined;
  }
  if (CERCA_DE_SEMIS.has(t.zona)) { const s = nombrado(titulo, c, 'semiprivados'); return s ? [s, ...(GENERALES[t.zona] ? [] : [t.zona])] : [t.zona]; }
  return t.zona ? [t.zona] : [];
}

/**
 * Dónde va un aviso: { zonas, barrio, nivel, lat, lon, precision, ubicacion_fuente }, o null si no cae en nada marcado.
 * `zonas` son las claves marcadas que lo hacen visible; la primera es la que le da el nombre.
 */
export function ubicar(aviso, titulo, c) {
  const suyo = aviso.barrios.find((b) => c.tabla.slugs[b.slug]);
  const t = suyo && c.tabla.slugs[suyo.slug];
  const enMa = suyo?.slug.startsWith('maldonado/');
  // Un punto en la otra región está mal puesto, y hay puntos que InfoCasas repite en decenas de barrios: vale el barrio.
  const punto4 = `${Number(aviso.lat).toFixed(4)},${Number(aviso.lon).toFixed(4)}`;
  const util = enArea(aviso.lat, aviso.lon, aviso.barrios[0]?.slug.split('/')[0]) && !(enMa && c.tabla.genericos?.includes(punto4));
  const dichas = zonasDelAviso(aviso.barrios, titulo, c);
  const armar = (zonas, lat, lon, precision, ubicacion_fuente) => {
    const z = zonas.filter((k) => c.marcadas.has(k));
    if (!z.length) return null;
    const punto = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
    return { zonas: z, ...etiqueta(z[0], c), ...punto, precision, ubicacion_fuente };
  };
  if (util && !aviso.aproximado) {
    // Adentro de un privado no se discute: San Nicolás se publica como Carrasco, que queda a más de 1 km.
    const cae = dondeCae(aviso.lat, aviso.lon, c);
    const geo = dichas?.length && !cae[0]?.startsWith('privado:') && c.geos.get(dichas[dichas.length - 1]);
    if (geo && dichas.some((k) => c.marcadas.has(k)) && cae.some((k) => c.marcadas.has(k)) && distanciaKm(aviso.lat, aviso.lon, geo) > KM_TOLERANCIA) {
      return armar(dichas, aviso.lat, aviso.lon, 'aproximada', `coordenadas del mapa de InfoCasas; el aviso dice ${aviso.barrios[0].nombre} y el punto queda a más de ${KM_TOLERANCIA} km`);
    }
    if (!cae.length && enMa) {
      const z = dichas ?? [t.zona], g = c.geos.get(z[z.length - 1]);
      if (g && distanciaKm(aviso.lat, aviso.lon, g) <= KM_FUERA) return armar(z, aviso.lat, aviso.lon, 'exacta', 'coordenadas del mapa de InfoCasas');
    }
    return armar(cae, aviso.lat, aviso.lon, 'exacta', 'coordenadas del mapa de InfoCasas');
  }
  // Un nombre que abarca a otros, en el punto que el portal usa para todo ese nombre (o sin punto): no se sabe en qué
  // barrio está. Queda con su nombre, en ese punto, y lo hace visible la zona de la tabla.
  if (t?.porPunto && !dichas && (!util || (t.centro && punto4 === t.centro.map((x) => x.toFixed(4)).join(',')))) {
    const p = t.centro ? { lat: t.centro[0], lon: t.centro[1] } : c.geos.has(t.zona) ? centroDe(t.zona, c) : null;
    const r = p && armar([t.zona], p.lat, p.lon, 'aproximada', `${util ? 'punto genérico' : 'sin ubicación útil'} en InfoCasas: centro de ${t.nombre || etiqueta(t.zona, c).barrio}`);
    return r && { ...r, ...(t.nombre ? { barrio: t.nombre, nivel: undefined } : {}), generico: true };
  }
  // Un privado sacado de los marcados no entra por el general, y en Maldonado uno no sale solo de un punto aproximado.
  let zonas = dichas ?? (util ? dondeCae(aviso.lat, aviso.lon, c).filter((k) => !enMa || !k.startsWith('privado:')) : []);
  if (!zonas.length && t?.porPunto && !dichas) zonas = [t.zona];
  if (util) return armar(zonas, aviso.lat, aviso.lon, 'aproximada', 'zona aproximada del mapa de InfoCasas');
  const z = zonas.find((k) => c.marcadas.has(k));
  if (!z) return null;
  const p = centroDe(z, c);
  return armar(zonas, p.lat, p.lon, 'aproximada', `sin ubicación útil en InfoCasas: centro de ${etiqueta(z, c).barrio}`);
}
