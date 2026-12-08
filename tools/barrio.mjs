// En qué barrio cae un punto: primero los privados (Canelones, Maldonado) y los semiprivados de Montevideo (OSM),
// después los 63 barrios INE y las zonas de Maldonado (data/barrios-maldonado.json, clave "MA/..."). Si cae en uno de los primeros, `ine` dice además en qué barrio INE está (los semiprivados).
// Lo usan pin.mjs (para completar el barrio de cada pin) y geocode.mjs (para mostrarlo en cada candidato).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ALPHAHOUSE_DATA cambia la carpeta de datos (para pruebas).
const DATA = process.env.ALPHAHOUSE_DATA ? path.resolve(process.env.ALPHAHOUSE_DATA) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };

function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inGeom(pt, g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));
}
// "BAÑADOS DE CARRASCO" → "Bañados de Carrasco". Sin \b: en JavaScript no trata la ñ ni las tildes como letras.
export const nice = (n) => n.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, c) => a + c.toUpperCase())
  .replace(/ (De|Del|La|Las|Los|Y)(?= )/g, (m) => m.toLowerCase()).replace('Pque', 'Parque');

/** Los barrios INE y las zonas de Maldonado. */
export const cargarBarrios = (dir = DATA) => [...readJSON(path.join(dir, 'barrios.json'), []), ...readJSON(path.join(dir, 'barrios-maldonado.json'), [])];
/** El nombre visible de un barrio (INE o de Maldonado). */
export const nombreBarrio = (b, zonas) => zonas?.barrios?.[b.n]?.name || b.nombre || nice(b.n);
/** "barrio privado" o "barrio semiprivado", y el nombre de un privado, tenga o no. */
export const tipoPrivado = (p) => (p.semi ? 'barrio semiprivado' : 'barrio privado');
export const nombrePrivado = (p) => (p.n ? `${p.n} (${tipoPrivado(p)})` : `Barrio privado sin nombre (${p.d || 'Canelones'})`);

// El área de cada región: un punto fuera de la suya está mal puesto.
export const AREAS = {
  montevideo: { sur: -34.98, oeste: -56.45, norte: -34.55, este: -55.70 }, // Montevideo y la costa de Canelones hasta Atlántida
  maldonado: { sur: -35.05, oeste: -55.50, norte: -34.65, este: -54.50 } // de Solís a José Ignacio
};
const enCaja = (lat, lon, a) => lat >= a.sur && lat <= a.norte && lon >= a.oeste && lon <= a.este;
/** ¿El punto está en el área del mapa? Con `depto`, en la de ese departamento. */
export function enArea(lat, lon, depto) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const d = depto ? [AREAS[depto === 'maldonado' ? 'maldonado' : 'montevideo']] : Object.values(AREAS);
  return d.some((a) => enCaja(lat, lon, a));
}

const NIVELES = createRequire(import.meta.url)('../app/niveles.js');
let geo = null;
export function where(lat, lon) {
  geo ??= {
    barrios: cargarBarrios(),
    privados: readJSON(path.join(DATA, 'barrios-privados.json'), []),
    zonas: readJSON(path.join(DATA, 'zonas.json'), {}),
    // Lo que el usuario cambió desde la app. Acá solo cuentan los niveles: un barrio quitado sigue teniendo el suyo.
    marcados: readJSON(path.join(DATA, 'barrios-marcados.json'), {})
  };
  const pt = [lon, lat];
  const b = geo.barrios.find((x) => inGeom(pt, x.g));
  const ine = b ? nombreBarrio(b, geo.zonas) : null;
  const priv = geo.privados.find((p) => inGeom(pt, p.g));
  if (priv) return { barrio: nombrePrivado(priv), nivel: tipoPrivado(priv), ine };
  if (b) return { barrio: ine, nivel: nivelDe(b.n, geo.zonas, geo.marcados) };
  return { barrio: null, nivel: null };
}

/** Nivel de precio de un barrio INE ("caro", "medio"…), marcado o no: el que eligió el usuario o el del índice. */
export function nivelDe(nombre, zonas, marcados) {
  const t = NIVELES.nivelEfectivo(nombre, zonas, marcados);
  return t ? NIVELES.nombre(t).toLowerCase() : null;
}
