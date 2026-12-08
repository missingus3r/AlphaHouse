#!/usr/bin/env node
// Lee publicaciones (InfoCasas, Gallito o cualquier página con datos estructurados) y arma el pin con lo
// que trae la propia página: precio, dormitorios, m² y, sobre todo, las coordenadas.
// WebFetch no sirve para esto: pasa la página a texto y descarta los <script> donde vienen las
// coordenadas (JSON-LD, __NEXT_DATA__).
//
//   node tools/ficha.mjs <url> [<url>...]                       muestra lo que encontró en cada una (JSON)
//   node tools/ficha.mjs --inbox data/inbox/x.json <url>...     además guarda en ese archivo los pines con ubicación
//
// Un pedido por publicación, con una pausa entre pedidos al mismo sitio. Si un portal responde con un
// captcha o un bloqueo (Mercado Libre lo hace), lo dice y no insiste: no se saltean captchas.
// Lo que diga `avisos` hay que leerlo antes de cargar el pin.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { enArea, where } from './barrio.mjs';

const FOTOS = createRequire(import.meta.url)('../app/fotos.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INBOX = path.join(ROOT, 'data', 'inbox');
const UA = 'Mozilla/5.0 (compatible; AlphaHouse; app personal de escritorio)';
const PAUSA_MS = 1500;

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const num = (v) => { const n = typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : Number(v); return Number.isFinite(n) && n > 0 ? n : undefined; };
const moneda = (s) => { const t = String(s || '').toUpperCase(); return /U\$S|USD|US\$|DOLAR/.test(t) ? 'USD' : /^\$$|UYU|PESO/.test(t.trim()) ? 'UYU' : undefined; };
function tipoDe(...textos) {
  const t = norm(textos.filter(Boolean).join(' '));
  if (/proyecto|pozo|en construccion|preventa/.test(t)) return 'proyecto';
  if (/apartamento|apartment|penthouse|monoambiente|duplex/.test(t)) return 'apartamento';
  if (/terreno|lote|solar|land|chacra/.test(t)) return 'terreno';
  if (/casa|house|residence|chalet/.test(t)) return 'casa';
  return 'otro';
}
const operacionDe = (...textos) => (/alquiler|alquila|rent/.test(norm(textos.filter(Boolean).join(' '))) ? 'alquiler' : 'venta');
const limpio = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));

// ---------- lectores ----------
function jsonLd(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1].trim());
      const stack = [j];
      while (stack.length) {
        const x = stack.pop();
        if (Array.isArray(x)) stack.push(...x);
        else if (x && typeof x === 'object') { out.push(x); if (x['@graph']) stack.push(x['@graph']); }
      }
    } catch {}
  }
  return out;
}

/** Los datos de la publicación en el JSON de Next.js (InfoCasas), o null. */
function datosNext(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]).props?.pageProps?.data || null; } catch { return null; }
}

/** El número largo que identifica la publicación en su dirección (InfoCasas /slug/194159950, Gallito -inmuebles-23949883). */
const idDe = (u) => { try { return (new URL(u).pathname.match(/(\d{6,})(?!.*\d{6,})/) || [])[1] || null; } catch { return null; } };

/**
 * ¿Sigue publicada? { estado: 'activa' | 'vencida' | 'dudosa', motivo }. Señales comprobadas el 27/11/2026:
 * - InfoCasas manda una baja a un listado con ?addeletedid=<id>, y en una publicación viva trae
 *   active/deleted/sold/pausd en __NEXT_DATA__.
 * - Gallito manda una baja al listado del barrio; una viva dice offers.availability = InStock (JSON-LD).
 * - En general: 404/410, o una redirección a una página sin el número de la publicación.
 */
export function vigencia({ url, final, status, html = '' }) {
  if (status === 404 || status === 410) return { estado: 'vencida', motivo: `la página ya no existe (${status})` };
  let fu;
  try { fu = new URL(final || url); } catch { return { estado: 'dudosa', motivo: 'dirección inválida' }; }
  if (status >= 400) return { estado: 'dudosa', motivo: `la página respondió ${status}` };
  if (fu.searchParams.has('addeletedid')) return { estado: 'vencida', motivo: 'InfoCasas la dio de baja' };
  const id = idDe(url);
  if (id && !fu.pathname.includes(id)) {
    // Solo una redirección a un listado es una baja: a la portada, a un login o a "mantenimiento" no dice nada.
    const listado = /infocasas/.test(fu.hostname) ? /^\/(?:venta|alquiler|alquiler-temporal|proyectos|inmuebles)(?:\/|$)/.test(fu.pathname) : fu.pathname.length > 1 && !/mantenimiento|maintenance|error|login|captcha/i.test(fu.pathname);
    return listado ? { estado: 'vencida', motivo: 'ya no está: el portal redirige a un listado' } : { estado: 'dudosa', motivo: `el portal redirige a ${fu.pathname}` };
  }
  const d = datosNext(html);
  if (d && (d.latitude != null || 'active' in d)) {
    if (d.sold) return { estado: 'vencida', motivo: `InfoCasas la marca como vendida${d.soldDate ? ` (${String(d.soldDate).slice(0, 10)})` : ''}` };
    if (d.deleted) return { estado: 'vencida', motivo: 'InfoCasas la dio de baja' };
    if (d.active === false) return { estado: 'vencida', motivo: 'InfoCasas la marca como inactiva' };
    if (d.pausd) return { estado: 'vencida', motivo: 'pausada en InfoCasas' };
    return { estado: 'activa' };
  }
  const disp = jsonLd(html).map((n) => [].concat(n.offers || [])[0]?.availability).find(Boolean);
  if (disp) {
    if (/InStock|LimitedAvailability|PreOrder|PreSale|OnlineOnly|InStoreOnly/i.test(disp)) return { estado: 'activa' };
    return { estado: 'vencida', motivo: `el portal dice "${String(disp).split('/').pop()}"` };
  }
  return { estado: 'dudosa', motivo: 'la página abre pero no dice si sigue publicada' };
}

function deInfoCasas(html) {
  const d = datosNext(html);
  if (!d || d.latitude == null) return null;
  const lat = Number(d.latitude), lon = Number(d.longitude);
  const gc = d.commonExpenses?.amount > 0 ? `Gastos comunes ${d.commonExpenses.currency?.name || ''} ${d.commonExpenses.amount}`.replace(/\s+/g, ' ') : '';
  const proyecto = d.isProject ? `Proyecto${d.finalization_date ? `, entrega ${String(d.finalization_date).slice(0, 7)}` : ''}` : '';
  const loc = d.locations || {};
  const barrio = ['neighbourhood', 'zone', 'locality', 'city'].map((k) => (Array.isArray(loc[k]) ? loc[k].map((x) => x.name).filter(Boolean).join(' / ') : '')).find(Boolean);
  return {
    pin: {
      titulo: d.title,
      tipo: d.isProject ? 'proyecto' : tipoDe(d.property_type?.name, d.title),
      operacion: operacionDe(d.operation_type?.name),
      precio: d.price?.hidePrice || d.hidePrice ? undefined : num(d.price?.amount ?? d.price_amount_usd),
      moneda: moneda(d.price?.currency?.name || d.currency),
      direccion: d.showAddress && d.address && !/sin direcci/i.test(d.address) ? d.address : undefined,
      lat, lon,
      // pointType = true: InfoCasas dibuja una zona que crece con el zoom, no un punto (y no publica el
      // geo en su JSON-LD). Solo con pointType = false el punto es el de la propiedad.
      precision: d.pointType ? 'aproximada' : 'exacta',
      ubicacion_fuente: d.pointType ? 'zona aproximada del mapa de InfoCasas' : 'coordenadas del mapa de InfoCasas',
      fuente: 'InfoCasas',
      dormitorios: num(d.bedrooms),
      banos: num(d.bathrooms),
      m2: num(d.m2Built) ?? num(d.m2),
      descripcion: [proyecto, gc].filter(Boolean).join('. ') || undefined
    },
    barrio_publicado: barrio
  };
}

function deJsonLd(html, url) {
  const nodos = jsonLd(html);
  const geoNodo = nodos.find((n) => n.geo?.latitude != null) || nodos.find((n) => n.about?.geo?.latitude != null)?.about;
  const ficha = nodos.find((n) => [].concat(n['@type']).some((t) => /RealEstateListing|Product|Offer|Residence|House|Apartment|SingleFamilyResidence|Accommodation/i.test(t))) || geoNodo;
  if (!ficha && !geoNodo) return null;
  const cosa = ficha?.about || geoNodo || ficha || {};
  const oferta = [].concat(ficha?.offers || cosa.offers || [])[0] || {};
  const adr = cosa.address || ficha?.address || {};
  const lat = Number(geoNodo?.geo?.latitude), lon = Number(geoNodo?.geo?.longitude);
  return {
    pin: {
      titulo: ficha?.name || cosa.name,
      tipo: tipoDe([].concat(cosa['@type'] || '').join(' '), cosa.additionalProperty?.find?.((p) => p.name === 'propertyType')?.value, ficha?.name),
      operacion: operacionDe(url, ficha?.name),
      precio: num(oferta.price),
      moneda: moneda(oferta.priceCurrency),
      direccion: typeof adr === 'object' ? adr.streetAddress : undefined,
      ...(Number.isFinite(lat) ? { lat, lon, precision: 'exacta', ubicacion_fuente: 'coordenadas de la publicación (datos estructurados de la página)' } : {}),
      dormitorios: num(cosa.numberOfBedrooms),
      banos: num(cosa.numberOfBathroomsTotal ?? cosa.numberOfBathrooms),
      m2: num(cosa.floorSize?.value)
    },
    barrio_publicado: typeof adr === 'object' ? adr.addressLocality : undefined
  };
}

function coordsSueltas(html) {
  // Mapa de Google embebido (típico de las webs de proyectos) o metadatos de ubicación.
  let m = html.match(/!3d(-3[45]\.\d{3,})!2d(-5[56]\.\d{3,})/) || html.match(/google\.[a-z.]+\/maps[^"'\s]*?[?&](?:q|ll|center)=(-3[45]\.\d{3,})(?:,|%2C)\s*(-5[56]\.\d{3,})/i);
  if (m) return { lat: +m[1], lon: +m[2], ubicacion_fuente: 'mapa de Google embebido en la página' };
  const la = html.match(/<meta[^>]+(?:place:location:latitude|og:latitude)[^>]+content="(-?[\d.]+)"/i);
  const lo = html.match(/<meta[^>]+(?:place:location:longitude|og:longitude)[^>]+content="(-?[\d.]+)"/i);
  if (la && lo) return { lat: +la[1], lon: +lo[1], ubicacion_fuente: 'metadatos de ubicación de la página' };
  return null;
}

/**
 * Hasta 2 fotos de la publicación (links, no se bajan): las de InfoCasas, las del JSON-LD o la de og:image, de la
 * primera que tenga. undefined si no hay.
 */
export function fotosDe(html, base) {
  const d = datosNext(html);
  const deNext = d ? FOTOS.elegir([...(Array.isArray(d.images) ? d.images : []), d.img], base) : undefined;
  if (deNext) return deNext;
  const deLd = FOTOS.elegir(jsonLd(html).flatMap((n) => [].concat(n.image || [], n.photo || [], n.about?.image || [])), base);
  if (deLd) return deLd;
  const og = [...html.matchAll(/<meta[^>]+(?:property|name)="(?:og:image(?::secure_url)?|twitter:image)"[^>]+content="([^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  return FOTOS.elegir(og, base);
}

// ---------- una publicación ----------
// `estado` dice si se pudo leer (ok | sin_datos | bloqueado | error); `publicacion`, si sigue publicada
// (activa | vencida | dudosa | desconocida) y `motivo`, por qué.
export async function leer(url) {
  const avisos = [];
  let r;
  try {
    r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-UY,es;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  } catch (e) { return { url, estado: 'error', publicacion: 'desconocida', avisos: [`no pude abrir la página: ${e.message}`] }; }
  const html = await r.text();
  const final = r.url || url;
  if (r.status === 403 || r.status === 429) return { url, estado: 'bloqueado', publicacion: 'desconocida', avisos: [`${new URL(final).hostname} respondió ${r.status}: no se puede leer esta fuente, probá con otra`] };
  if (/captcha|web-risk-verification|challenge/i.test(final) || (/captcha|cf-chl|Attention Required/i.test(html) && html.length < 200000 && !/application\/ld\+json/i.test(html))) {
    return { url, estado: 'bloqueado', publicacion: 'desconocida', avisos: [`${new URL(final).hostname} respondió con un captcha o un bloqueo: no se puede leer esta fuente, probá con otra`] };
  }
  const vig = vigencia({ url, final, status: r.status, html });
  if (vig.estado === 'vencida') {
    return { url, estado: 'ok', publicacion: 'vencida', motivo: vig.motivo, final, avisos: [`la publicación ya no está (${vig.motivo}): no la cargues`] };
  }
  if (!r.ok) return { url, estado: 'error', publicacion: 'desconocida', avisos: [`la página respondió ${r.status}`] };

  const host = new URL(final).hostname.replace(/^www\./, '');
  const fuenteHost = host.includes('infocasas') ? 'InfoCasas' : host.includes('gallito') ? 'Gallito' : host;
  const de = (host.includes('infocasas') && deInfoCasas(html)) || deJsonLd(html, final) || { pin: {} };
  const pin = { ...de.pin, url: final, fuente: de.pin.fuente || fuenteHost };
  const fotos = fotosDe(html, final);
  if (fotos) pin.fotos = fotos;
  if (!pin.titulo) pin.titulo = (html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i) || html.match(/<title>([^<]+)<\/title>/i) || [])[1]?.trim();
  if (pin.lat == null) {
    const s = coordsSueltas(html);
    if (s) Object.assign(pin, s, { precision: 'exacta' });
  }
  if (final !== url) avisos.push(`la página redirigió a ${final}; el pin usa esa dirección`);

  let barrio_mapa = null;
  if (pin.lat == null) {
    avisos.push('la página no trae coordenadas: geocodificá la dirección (tools/geocode.mjs) o ubicalo en el barrio con precision "aproximada"');
  } else if (!enArea(pin.lat, pin.lon)) {
    avisos.push(`las coordenadas (${pin.lat}, ${pin.lon}) caen fuera del área del mapa: no las uses`);
    delete pin.lat; delete pin.lon; delete pin.precision; delete pin.ubicacion_fuente;
  } else {
    const w = where(pin.lat, pin.lon);
    barrio_mapa = w.barrio;
    if (!coincideBarrio(de.barrio_publicado, w)) {
      avisos.push(`la publicación dice "${de.barrio_publicado}" y el punto cae en ${barrio_mapa}; en los bordes (Carrasco / Punta Gorda / Carrasco Norte) es común, si no, desconfiá`);
    }
    if (pin.fuente === 'Gallito') avisos.push('Gallito no dice si el punto es exacto o aproximado: si no coincide con la dirección o el barrio, bajale la precisión');
  }
  if (pin.precision === 'aproximada') avisos.push('el portal marca la ubicación como aproximada; si la publicación da calle o esquina, geocodificala para mejorar el punto');
  if (pin.precio == null) avisos.push('sin precio publicado');
  return { url, estado: pin.titulo ? 'ok' : 'sin_datos', publicacion: vig.estado, ...(vig.motivo ? { motivo: vig.motivo } : {}), pin: limpio(pin), barrio_publicado: de.barrio_publicado || null, barrio_mapa, avisos };
}

/**
 * Si el barrio que dice el aviso va con el del mapa (lo que devuelve `where`). En un semiprivado vale su nombre o el
 * del barrio INE donde está. "Carrasco Sur" vale como Carrasco, pero "Carrasco" no vale como "Bañados de Carrasco".
 */
export function coincideBarrio(publicado, w) {
  const pelado = (s) => norm(s).replace(/ \(barrio (?:semi)?privado\)$/, '').replace(/^barrio /, '');
  const pub = pelado(publicado), mapa = [w.barrio, w.ine].map(pelado).filter(Boolean);
  return !pub || !mapa.length || mapa.some((m) => pub.startsWith(m) || m.startsWith(pub));
}

/**
 * Lee varias publicaciones en orden, con una pausa entre pedidos al mismo sitio. Un sitio que bloquea (403, 429,
 * captcha) no se vuelve a pedir en la misma corrida: sus publicaciones que faltan salen como bloqueadas sin pedirse.
 */
export async function leerVarias(urls, alLeer = () => {}) {
  const ultimo = new Map(); // host -> momento del último pedido
  const bloqueados = new Set();
  const res = [];
  for (const [n, u] of urls.entries()) {
    let host = '';
    try { host = new URL(u).hostname; } catch {}
    let r;
    if (bloqueados.has(host)) {
      r = { url: u, estado: 'bloqueado', publicacion: 'desconocida', avisos: [`no se pidió: ${host} ya había bloqueado en esta corrida`] };
    } else {
      const espera = (ultimo.get(host) || 0) + PAUSA_MS - Date.now();
      if (espera > 0) await sleep(espera);
      ultimo.set(host, Date.now());
      r = await leer(u);
      if (r.estado === 'bloqueado') bloqueados.add(host);
    }
    res.push(r);
    alLeer(r, n);
  }
  return res;
}

// ---------- comandos ----------
async function main() {
  const args = process.argv.slice(2);
  let inbox = null;
  const i = args.indexOf('--inbox');
  if (i >= 0) {
    inbox = path.resolve(process.cwd(), args[i + 1] || '');
    args.splice(i, 2);
    if (!inbox.startsWith(INBOX + path.sep) || !inbox.endsWith('.json')) {
      console.error('--inbox tiene que ser un archivo .json dentro de data/inbox/');
      process.exit(2);
    }
  }
  const urls = args.filter((a) => /^https?:\/\//i.test(a));
  if (!urls.length) {
    console.log('Uso: node tools/ficha.mjs [--inbox data/inbox/archivo.json] <url> [<url>...]');
    process.exit(args.length ? 2 : 0);
  }
  const res = await leerVarias(urls);
  if (inbox) {
    const listos = res.filter((x) => x.pin?.lat != null && x.pin?.titulo).map((x) => x.pin);
    let previo = [];
    try { previo = JSON.parse(fs.readFileSync(inbox, 'utf8')); if (!Array.isArray(previo)) previo = [previo]; } catch {}
    const porUrl = new Map(previo.map((p) => [p.url, p]));
    for (const p of listos) porUrl.set(p.url, { ...porUrl.get(p.url), ...p });
    fs.writeFileSync(inbox, JSON.stringify([...porUrl.values()], null, 2) + '\n', 'utf8');
    console.error(`Guardados ${listos.length} de ${res.length} en ${path.relative(ROOT, inbox)} (los demás no tienen ubicación, ya no están o no se pudieron leer).`);
  }
  console.log(JSON.stringify(res.length === 1 ? res[0] : res, null, 2));
}

// Se puede importar (revisar.mjs usa leer y vigencia) sin correr el comando.
if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await main();
