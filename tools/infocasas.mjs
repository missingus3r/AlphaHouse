// Listados de InfoCasas: qué dirección pedir, cómo leer una página, qué avisos entran al mapa y el pin de cada uno
// (todavía sin ubicar: eso es de ubicar.mjs). Sin pedidos: los hace barrer.mjs.
//
// Comprobado el 29/11/2026:
// - Cada página trae 21 avisos en __NEXT_DATA__ con todo lo que hace falta; no hay que abrir la publicación.
// - `duplicated` no son repetidos: son otras unidades del mismo edificio, sin fila propia en el listado.
// - `commercial_units` (en proyectos) es la lista de unidades; en los demás avisos viene {} o [].
// - Un barrio que no existe no da error: redirige al departamento entero.
// - robots.txt excluye /venta/*-y-*, /alquiler/*-y-*, /proyectos/*-y-* y parecidos.
// - Cada aviso trae los links de todas sus fotos (`images`, y la de portada en `img`): se guardan las 2 primeras.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { numero } = require('../app/avisos.js');
const FOTOS = require('../app/fotos.js');
const SITIO = 'https://www.infocasas.com.uy';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const positivo = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : undefined; };
const limpio = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// ---------- direcciones ----------
export const urlListado = ({ operacion, slug, pagina = 1 }) => `${SITIO}/${operacion}/inmuebles/${slug}${pagina > 1 ? `/pagina${pagina}` : ''}`;

/** ¿El robots.txt deja pedir esta dirección? */
export function permitida(url) {
  const p = new URL(url).pathname;
  return !/^\/(?:venta|proyectos|proyectos-vivienda|alquiler|alquiler-temporal|arriendo|arriendo-temporal)\/.*-y-/.test(p);
}

// ---------- leer una página ----------
/** { estado: 'ok' | 'redirigido' | 'bloqueado' | 'error', total, paginas, filas, motivo } */
export function leerListado({ pedida, final, status, html = '' }) {
  const nada = (estado, motivo) => ({ estado, motivo, total: 0, paginas: 0, filas: [] });
  if (status === 403 || status === 429) return nada('bloqueado', `InfoCasas respondió ${status}`);
  if (/captcha|challenge/i.test(new URL(final || pedida).pathname) || (/cf-chl|Attention Required|Just a moment/i.test(html) && !/__NEXT_DATA__/.test(html))) return nada('bloqueado', 'InfoCasas respondió con un captcha o un bloqueo');
  if (status >= 400) return nada('error', `InfoCasas respondió ${status}`);
  const ruta = (u) => new URL(u).pathname.replace(/\/$/, '');
  if (final && ruta(final) !== ruta(pedida)) return nada('redirigido', `el portal redirige a ${ruta(final)}`);
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  let s = null;
  try { s = JSON.parse(m[1]).props.pageProps.fetchResult.searchFast; } catch {}
  if (!s || !Array.isArray(s.data)) return /captcha|cf-chl|Attention Required|Just a moment|no sos un robot/i.test(html) ? nada('bloqueado', 'InfoCasas respondió con un captcha o un bloqueo') : nada('error', 'la página no trae el listado');
  return { estado: 'ok', total: Number(s.paginatorInfo?.total) || 0, paginas: Number(s.paginatorInfo?.lastPage) || 0, filas: s.data };
}

/** Los avisos de las filas y los escondidos adentro de cada una, sin repetir. */
export function desplegar(filas) {
  const out = new Map();
  for (const d of filas) for (const x of [d, ...(Array.isArray(d.duplicated) ? d.duplicated : [])]) if (x && x.id && !out.has(x.id)) out.set(x.id, x);
  return [...out.values()];
}

// ---------- qué entra ----------
function tipoDe(nombre) {
  const t = norm(nombre);
  if (/oficina|local|galpon|deposito|garaje|cochera|edificio|hotel|negocio|industria/.test(t)) return null;
  if (/apartamento|penthouse|duplex|monoambiente/.test(t)) return 'apartamento';
  if (/terreno|lote|solar|chacra|campo/.test(t)) return 'terreno';
  if (/casa|chalet/.test(t)) return 'casa';
  return null;
}
const unidadesDe = (d) => (Array.isArray(d.commercial_units) ? d.commercial_units : []);
const unidadesDeVivienda = (d) => unidadesDe(d).filter((u) => Number(u.bedrooms) >= 1 && ['apartamento', 'casa'].includes(tipoDe(u.property_type?.name || 'Apartamento')));

export function entra(d) {
  const no = (motivo) => ({ si: false, motivo });
  if (d.active === false || d.deleted || d.sold || d.pausd) return no('ya no está publicado');
  const tipo = tipoDe(d.property_type?.name);
  if (!tipo) return no(`no es vivienda ni terreno (${d.property_type?.name || 'sin tipo'})`);
  if (tipo === 'terreno') return { si: true };
  if (d.isProject) {
    if (unidadesDe(d).length ? unidadesDeVivienda(d).length : Number(d.bedrooms) >= 1) return { si: true };
    return no('proyecto solo de monoambientes');
  }
  const titulo = norm(d.title), dorm = Number(d.bedrooms) || 0;
  const mono = /mono\s?ambiente/.test(titulo);
  if (tipo === 'apartamento') {
    // Cargado con 1 dormitorio pero titulado monoambiente: es un monoambiente, salvo que ofrezca también de 1 o más.
    const ofrece = /\b(?:\d|un|uno|dos|tres)\s*(?:y \d\s*)?dorm/.test(titulo);
    return dorm < 1 || (dorm === 1 && mono && !ofrece) ? no('monoambiente') : { si: true };
  }
  return dorm < 1 && mono ? no('monoambiente') : { si: true };
}

// ---------- pin ----------
const monedaDe = (nombre) => { const t = String(nombre || '').toUpperCase(); return /U\$S|USD|US\$|DOLAR/.test(t) ? 'USD' : t === '$' || /UYU|PESO/.test(t) ? 'UYU' : null; };

function precioDe(d) {
  const amount = positivo(d.price?.amount);
  if (!amount || d.hidePrice || d.price.hidePrice) return {};
  const usd = positivo(d.price_amount_usd);
  const moneda = monedaDe(d.price.currency?.name || d.currency);
  if (moneda) return { precio: amount, moneda, precio_usd: moneda === 'USD' ? amount : usd };
  return usd ? { precio: usd, moneda: 'USD', precio_usd: usd } : {};
}

function proyectoDe(d) {
  const us = unidadesDeVivienda(d);
  const out = { unidades: unidadesDe(d).map((u) => String(u.id)), descripcion: [unidadesDe(d).length ? `Proyecto con ${unidadesDe(d).length} unidades publicadas` : 'Proyecto', d.finalization_date ? `entrega ${String(d.finalization_date).slice(0, 7)}` : ''].filter(Boolean).join(', ') };
  if (!us.length) return out;
  // Si las de 1 dormitorio o más ocultan el precio, no vale el del monoambiente.
  const conPrecio = us.filter((u) => positivo(u.price?.amount) && !u.price.hidePrice);
  const barata = conPrecio.sort((a, b) => a.price.amount - b.price.amount)[0];
  const moneda = barata && monedaDe(barata.price.currency?.name || barata.price.currency);
  return {
    ...out,
    ...(d.hidePrice || d.price?.hidePrice || !moneda ? { precio: undefined, moneda: undefined, precio_usd: undefined } : { precio: barata.price.amount, moneda, precio_usd: moneda === 'USD' ? barata.price.amount : undefined, precio_desde: true }),
    dormitorios: Math.min(...us.map((u) => Number(u.bedrooms))),
    dormitorios_lista: [...new Set(us.map((u) => Number(u.bedrooms)))].sort((a, b) => a - b)
  };
}

/** El pin de un aviso, sin ubicación. `proyecto_id` une un proyecto con sus unidades sueltas. */
export function aPin(d) {
  const tipo = d.isProject ? 'proyecto' : tipoDe(d.property_type?.name) || 'otro';
  // Algunos proyectos vienen con el link sin la barra inicial o sin número ("proyectos/domus?&legacy=0").
  const url = new URL(d.link || `/${d.id}`, SITIO + '/').href;
  const garaje = Number(d.garage);
  const gc = d.commonExpenses;
  const anio = Number(d.construction_year);
  const proyecto = d.project?.id ?? (d.isProject ? d.id : undefined);
  return limpio({
    portal_id: numero(url) || String(d.id),
    origen: 'barrido',
    titulo: String(d.title || '').trim() || 'Sin título',
    tipo,
    operacion: /alquiler/.test(norm(d.operation_type?.name)) ? 'alquiler' : 'venta',
    ...precioDe(d),
    dormitorios: tipo === 'terreno' ? undefined : positivo(d.bedrooms),
    banos: positivo(d.bathrooms),
    m2: tipo === 'terreno' ? positivo(d.m2Terrain) ?? positivo(d.m2) : positivo(d.m2Built) ?? positivo(d.m2),
    cocheras: garaje >= 1 && garaje <= 20 ? garaje : undefined,
    estado_inmueble: (Array.isArray(d.technicalSheet) ? d.technicalSheet : []).find((t) => t.field === 'construction_state_name')?.value || undefined,
    gastos_comunes: gc?.hidePrice ? undefined : positivo(gc?.amount),
    gastos_moneda: !gc?.hidePrice && positivo(gc?.amount) ? monedaDe(gc.currency?.name) || undefined : undefined,
    anio: anio >= 1800 && anio <= 2100 ? anio : undefined,
    direccion: d.showAddress && d.address && !/sin direcci/i.test(d.address) ? String(d.address).trim() : undefined,
    url,
    fuente: 'InfoCasas',
    proyecto_id: proyecto != null ? String(proyecto) : undefined,
    fotos: FOTOS.elegir([...(Array.isArray(d.images) ? d.images : []), d.img], SITIO),
    ...(d.isProject ? proyectoDe(d) : {})
  });
}

/** Lo que dice el aviso sobre dónde está. `barrios`, del más específico al más general. */
export function crudo(d) {
  const barrios = (Array.isArray(d.locations?.neighbourhood) ? d.locations.neighbourhood : [])
    .map((b) => ({ nombre: b.name, slug: norm(String([].concat(b.slug || [])[0] || '')).replace(/^neighbourhood-/, '').replace('-', '/').replace(/-+$/, '') }))
    .filter((b) => b.slug);
  return {
    lat: d.latitude == null || d.latitude === '' ? NaN : Number(d.latitude),
    lon: d.longitude == null || d.longitude === '' ? NaN : Number(d.longitude),
    aproximado: !!d.pointType,
    barrios
  };
}
