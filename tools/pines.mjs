// El archivo de pines (data/pins.json) y lo que se le hace a cada pin. Lo usan pin.mjs y revisar.mjs.
//
// Además de los campos que trae al cargarse (ver pin.mjs), un pin puede tener:
//   estado: "vencida"                     la publicación ya no está; el mapa la saca y la lista aparte
//   vencida: { fecha, motivo }
//   estado: "descartada"                  la quitó el usuario: no vuelve aunque se la encuentre de nuevo
//   descartada: { fecha }
//   historial_precios: [{ precio, moneda, fecha }]   desde el primer cambio: el precio original y cada cambio
//   cambio_precio: { anterior, moneda_anterior, actual, moneda, fecha, visto }   el último cambio (aviso)
//   revisada: fecha de la última revisión
// Los que trae el barrido (tools/barrer.mjs) llevan además origen: "barrido", portal_id, zonas (los barrios marcados
// que los hacen visibles), visto (última vez que apareció en un listado), corrida (el barrido que lo trajo),
// precio_usd, cocheras, estado_inmueble, gastos_comunes, gastos_moneda, anio, dormitorios_lista, unidades y proyecto_id.
// Cualquiera puede llevar fotos: hasta 2 links https (app/fotos.js); la ficha del pin las carga del sitio.
// ALPHAHOUSE_DATA cambia la carpeta de datos (para pruebas).
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { enArea, where } from './barrio.mjs';

const require = createRequire(import.meta.url);
const ALMACEN = require('../app/almacen.js');
const FOTOS = require('../app/fotos.js');
const AVISOS = require('../app/avisos.js');
export const { activo, vencido, descartado, descartar, restaurar, mismaPublicacion, mismo, numero } = AVISOS;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.ALPHAHOUSE_DATA ? path.resolve(process.env.ALPHAHOUSE_DATA) : path.join(ROOT, 'data');
export const PINS = path.join(DATA, 'pins.json');
const TIPOS = ['casa', 'apartamento', 'proyecto', 'terreno', 'otro'];
const PRECISION = ['exacta', 'calle', 'aproximada'];

export const readJSON = ALMACEN.leerJSON;
export const leerPines = () => readJSON(PINS, []);
/** Cambia los pines releyendo el archivo adentro de una traba: ver app/almacen.js. */
export const conPines = (fn) => ALMACEN.conPines(PINS, fn);
export const ahora = () => new Date().toISOString();
export const monedaDe = (m) => {
  if (!m) return undefined;
  const t = String(m).toUpperCase().replace('U$S', 'USD').replace('US$', 'USD');
  return ['USD', 'UYU'].includes(t) ? t : /\$|UY/.test(t) ? 'UYU' : 'USD';
};

// ---------- validación ----------
export function normalize(raw) {
  const errs = [];
  const p = { ...raw };
  for (const k of ['lat', 'lon', 'precio', 'dormitorios', 'banos', 'm2']) {
    if (p[k] === '' || p[k] == null) { delete p[k]; continue; }
    const n = typeof p[k] === 'string' ? Number(p[k].replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) : Number(p[k]);
    if (Number.isFinite(n)) p[k] = n; else { errs.push(`${k} no es un número: ${raw[k]}`); delete p[k]; }
  }
  if (!p.titulo) errs.push('falta titulo');
  if (!/^https?:\/\//i.test(p.url || '')) errs.push('falta url (http/https) de la publicación');
  if (p.lat == null || p.lon == null) errs.push('faltan lat/lon');
  else if (!enArea(p.lat, p.lon)) errs.push(`lat/lon fuera del área del mapa (Montevideo, la costa de Canelones y Maldonado) (${p.lat}, ${p.lon}); ¿lat y lon invertidos?`);
  if (!PRECISION.includes(p.precision)) errs.push(`precision debe ser ${PRECISION.join(' | ')}`);
  if (!p.ubicacion_fuente) errs.push('falta ubicacion_fuente (cómo se obtuvo la ubicación)');
  if (p.tipo != null) p.tipo = TIPOS.includes(p.tipo) ? p.tipo : 'otro';
  if (p.operacion && !['venta', 'alquiler'].includes(p.operacion)) p.operacion = 'venta';
  if (p.moneda) p.moneda = monedaDe(p.moneda);
  if ('fotos' in p) { const f = FOTOS.elegir(p.fotos, p.url); if (f) p.fotos = f; else delete p.fotos; }
  // El estado y el histórico los maneja la revisión, no la carga.
  for (const k of ['estado', 'vencida', 'descartada', 'historial_precios', 'cambio_precio', 'revisada']) delete p[k];
  if (errs.length) return { errs };
  if (p.lat != null) { p.lat = +p.lat.toFixed(6); p.lon = +p.lon.toFixed(6); }
  const w = where(p.lat, p.lon);
  if (!p.barrio && w.barrio) p.barrio = w.barrio;
  if (w.nivel) p.nivel = w.nivel;
  p.id = p.id || crypto.createHash('sha1').update(p.url).digest('hex').slice(0, 10);
  p.agregado = p.agregado || ahora();
  return { pin: p };
}

// ---------- precio, vencida, reactivar ----------
/**
 * Registra el precio que tiene ahora la publicación. Si cambió, guarda el histórico (con el precio original
 * la primera vez) y deja el aviso sin ver. Devuelve el cambio, o null si no hubo.
 */
export function registrarPrecio(pin, precio, moneda, fecha = ahora()) {
  const nuevo = Number(precio);
  if (precio == null || precio === '' || !Number.isFinite(nuevo)) return null;
  const mon = monedaDe(moneda) || pin.moneda || 'USD';
  const monAntes = pin.moneda || 'USD';
  if (pin.precio == null) { pin.precio = nuevo; pin.moneda = mon; return null; } // no tenía precio: no es un cambio
  if (Number(pin.precio) === nuevo && monAntes === mon) return null;
  const hist = Array.isArray(pin.historial_precios) && pin.historial_precios.length
    ? pin.historial_precios
    : [{ precio: Number(pin.precio), moneda: monAntes, fecha: pin.agregado || fecha }];
  hist.push({ precio: nuevo, moneda: mon, fecha });
  const cambio = { anterior: Number(pin.precio), moneda_anterior: monAntes, actual: nuevo, moneda: mon, fecha, visto: false };
  Object.assign(pin, { historial_precios: hist, cambio_precio: cambio, precio: nuevo, moneda: mon });
  delete pin.precio_usd; // era del precio anterior; el barrido pone el nuevo
  return cambio;
}

/** Le pone las fotos si no tenía (las que ya tiene no se tocan). Devuelve si las puso. */
export function ponerFotos(pin, fotos) {
  if (pin.fotos?.length || !Array.isArray(fotos) || !fotos.length) return false;
  pin.fotos = fotos;
  return true;
}

/** Pasa el pin a vencidas (sale del mapa y queda en la lista de vencidas). */
export function vencer(pin, motivo = 'la publicación ya no está', fecha = ahora()) {
  pin.estado = 'vencida';
  pin.vencida = { fecha, motivo };
  return pin;
}

/** La vuelve a poner en el mapa (apareció de nuevo, se venció por error o el usuario se arrepintió de descartarla). */
export const reactivar = restaurar;

const SIETE_DIAS_MS = 7 * 86400000;
/**
 * Qué abre la revisión: los ids pedidos o, sin ids, lo que no mantiene el barrido (no lo trajo él ni lo vio en los
 * últimos 7 días). Los del barrido los pone al día el próximo barrido: abrirlos de a uno llevaría horas.
 */
export function paraRevisar(pins, { ids = [], vencidas = false, ahora: t = Date.now() } = {}) {
  if (ids.length) return pins.filter((p) => ids.includes(p.id));
  return pins.filter((p) => (vencidas ? !descartado(p) : activo(p)) && p.origen !== 'barrido' && !(t - Date.parse(p.visto || '') < SIETE_DIAS_MS));
}

/** Variación del último cambio en %, o null si cambió la moneda. */
export function variacion(c) {
  if (!c || c.moneda !== c.moneda_anterior || !c.anterior) return null;
  return Math.round(((c.actual - c.anterior) / c.anterior) * 1000) / 10;
}
