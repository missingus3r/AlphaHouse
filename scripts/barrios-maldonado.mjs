#!/usr/bin/env node
// Arma data/barrios-maldonado.json: las zonas de Maldonado costero, de Solís a José Ignacio.
//
//   node scripts/barrios-maldonado.mjs              usa scripts/maldonado/osm.json si está; si no, lo baja de Overpass
//   node scripts/barrios-maldonado.mjs --pines      suma como puntos los pines de InfoCasas del barrido (data/pins.json)
//
// - Balnearios y localidades: relaciones admin_level=8 de OpenStreetMap (fuente declarada: Servicio Geográfico Militar).
// - Adentro de Punta del Este y de Maldonado no hay límites publicados: cada cuadra va al barrio de los avisos exactos
//   más cercanos (scripts/maldonado/puntos.json: lat, lon, barrio de InfoCasas; muestra del 29/11/2026). Un punto por
//   edificio; se descartan los puntos genéricos del portal y los sueltos. Entran los barrios con 8 puntos o más y 60 %
//   de coincidencia con sus vecinos; lo demás queda como resto. Van con "aprox": true y "coincide".
// - También escribe los privados (residential=gated, sean o no localidades) al final de data/barrios-privados.json y el fondo del
//   departamento en data/contexto.json. Lo de Montevideo y Canelones no se toca.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AQUI = path.join(ROOT, 'scripts', 'maldonado');
const leer = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const CAJA = '-35.05,-55.45,-34.70,-54.55';
const MIN_PUNTOS = 8, MIN_COINCIDE = 0.6;

// ---------- zonas ----------
// Las localidades que entran (nombre en OSM → nombre visible). Las del interior quedan afuera.
const LOCALIDADES = {
  'Solís': 'Solís', 'Bella Vista': 'Bella Vista', 'Las FLores': 'Las Flores', 'Playa Verde': 'Playa Verde', 'Playa Hermosa': 'Playa Hermosa', 'Playa Grande': 'Playa Grande',
  'Piriápolis': 'Piriápolis', 'Punta Colorada': 'Punta Colorada', 'Punta Negra': 'Punta Negra', 'Barra de Portezuelo': 'Barra de Portezuelo', 'Sauce de Portezuelo': 'Sauce de Portezuelo',
  'Ocean Park': 'Ocean Park', 'Chihuahua': 'Chihuahua', 'Laguna de los Cisnes': 'Laguna de los Cisnes', 'El Pejerrey': 'El Pejerrey', 'Punta Ballena': 'Punta Ballena', 'Los Corchos': 'Los Corchos',
  'El Tesoro': 'El Tesoro', 'La Barra': 'La Barra', 'Manantiales': 'Manantiales', 'El Chorro': 'El Chorro', 'Buenos Aires': 'Balneario Buenos Aires', 'San Vicente': 'San Vicente', 'Edén Rock': 'Edén Rock',
  'Santa Mónica': 'Santa Mónica', 'La Juanita': 'La Juanita', 'José Ignacio': 'José Ignacio', 'Arenas de José Ignacio': 'Arenas de José Ignacio', 'El Quijote': 'El Quijote', 'Puerto Quetzal': 'Puerto Quetzal',
  'Fasano Las Piedras': 'Fasano Las Piedras', 'Chakras del Este': 'Chakras del Este', 'Chacras del Golf': 'Chacras del Golf', 'Chacras de Medellín Sur Lac': 'Chacras de Medellín Sur Lac'
};
const PARTIDAS = { 'Punta Del Este': ['PUNTA DEL ESTE', 'Punta del Este (resto)'], Maldonado: ['MALDONADO', 'Maldonado (resto)'] };
// Barrios de InfoCasas que se juntan con otro, y nombres que abarcan a otros (no sirven para separar).
const ALIAS = { puerto: 'peninsula', 'zona-el-golf': 'golf', 'playa-mansa-pinares': 'pinares', 'playa-mansa-las-delicias': 'las-delicias' };
const VISIBLE = { peninsula: 'Península', 'la-pastora': 'La Pastora', roosevelt: 'Roosevelt', golf: 'Golf', 'aidy-grill': 'Aidy Grill', pinares: 'Pinares', lugano: 'Lugano', 'rincon-del-indio': 'Rincón del Indio', cantegril: 'Cantegril', 'san-rafael': 'San Rafael', 'barrio-cordoba': 'Barrio Córdoba', 'beverly-hills': 'Beverly Hills', 'laguna-del-diario': 'Laguna del Diario', 'las-delicias': 'Las Delicias', 'playa-mansa': 'Playa Mansa (paradas)', 'playa-brava': 'Playa Brava (paradas)', 'punta-shopping': 'Punta Shopping', jaguel: 'Jagüel' };
const PARADAS = ['playa-mansa', 'playa-brava'];

const clave = (n) => 'MA/' + n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ \(.*\)/, '').toUpperCase();

// ---------- OSM ----------
async function osm() {
  const f = path.join(AQUI, 'osm.json');
  if (fs.existsSync(f)) return leer(f);
  const q = `[out:json][timeout:170];(relation["boundary"="administrative"]["admin_level"="8"](${CAJA});way["residential"="gated"](${CAJA});relation["residential"="gated"](${CAJA});relation["boundary"="administrative"]["admin_level"="4"]["name"="Maldonado"];);out geom;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'AlphaHouse (app personal de escritorio)' }, body: new URLSearchParams({ data: q }) });
  if (!r.ok) throw new Error(`Overpass respondió ${r.status}`);
  const j = await r.json();
  fs.writeFileSync(f, JSON.stringify(j));
  return j;
}
const igual = (a, b) => a[0] === b[0] && a[1] === b[1];
/** Los anillos cerrados de un elemento (une los tramos de una relación). */
function anillos(e) {
  let tramos = (e.type === 'way' ? [e.geometry] : e.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry)).map((g) => g.map((p) => [p.lon, p.lat]));
  const out = [];
  while (tramos.length) {
    let r = tramos.shift(), sigue = true;
    while (sigue && !igual(r[0], r.at(-1))) {
      sigue = false;
      for (const [i, s] of tramos.entries()) {
        if (igual(s[0], r.at(-1))) r = r.concat(s.slice(1)); else if (igual(s.at(-1), r.at(-1))) r = r.concat(s.slice(0, -1).reverse()); else continue;
        tramos.splice(i, 1); sigue = true; break;
      }
    }
    if (igual(r[0], r.at(-1)) && r.length > 3) out.push(r);
  }
  return out;
}

// ---------- geometría ----------
const K = 111.32 * Math.cos(-34.93 * Math.PI / 180), KY = 110.57;
const km = ([lon, lat]) => [lon * K, lat * KY];
const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
function distSeg(p, a, b) { const l = d2(a, b); const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)) : 0; return Math.sqrt(d2(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])); }
/** Douglas-Peucker sobre puntos en km: devuelve los índices que quedan. */
function quedan(ps, eps) {
  const keep = new Set([0, ps.length - 1]), pila = [[0, ps.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop();
    let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) { const d = distSeg(ps[i], ps[a], ps[b]); if (d > m) { m = d; k = i; } }
    if (m > eps) { keep.add(k); pila.push([a, k], [k, b]); }
  }
  return keep;
}
function simplificar(anillo, eps) {
  const n = anillo.length - 1, ps = anillo.slice(0, n).map(km);
  const lejos = ps.reduce((m, p, i) => (d2(p, ps[0]) > d2(ps[m], ps[0]) ? i : m), 0);
  const a = ps.slice(0, lejos + 1), b = [...ps.slice(lejos), ps[0]];
  const ka = quedan(a, eps), kb = quedan(b, eps);
  const out = [];
  for (let i = 0; i < lejos; i++) if (ka.has(i)) out.push(anillo[i]);
  for (let i = 0; i < b.length - 1; i++) if (kb.has(i)) out.push(anillo[lejos + i]);
  out.push(out[0]);
  return out.length > 3 ? out : anillo;
}
const red = (anillo) => anillo.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
const area = (r) => { let a = 0; for (let i = 1; i < r.length; i++) { const p = km(r[i - 1]), q = km(r[i]); a += p[0] * q[1] - q[0] * p[1]; } return (a / 2) * 100; }; // ha, con signo
const dentro = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const geo = (rs) => (rs.length === 1 ? { type: 'Polygon', coordinates: [red(rs[0])] } : { type: 'MultiPolygon', coordinates: rs.map((r) => [red(r)]) });

// ---------- puntos ----------
function puntos() {
  let ps = leer(path.join(AQUI, 'puntos.json'));
  if (process.argv.includes('--pines')) {
    const pins = leer(path.join(process.env.ALPHAHOUSE_DATA || path.join(ROOT, 'data'), 'pins.json'));
    ps = ps.concat(pins.filter((p) => p.origen === 'barrido' && p.precision === 'exacta' && p.listado?.startsWith('maldonado/')).map((p) => [p.lat, p.lon, p.listado.slice(10)]));
  }
  ps = ps.map(([lat, lon, b]) => ({ p: km([lon, lat]), k: `${lat.toFixed(4)},${lon.toFixed(4)}`, l: ALIAS[b] || b }));
  // Un mismo punto con cuatro barrios o más es un punto genérico del portal. Y un punto por edificio y barrio.
  const por = new Map();
  for (const x of ps) por.set(x.k, (por.get(x.k) || new Set()).add(x.l));
  const unicos = [...new Map(ps.filter((x) => por.get(x.k).size < 4).map((x) => [x.k + x.l, x])).values()];
  return { esp: unicos.filter((x) => VISIBLE[x.l] && !PARADAS.includes(x.l)), par: unicos.filter((x) => PARADAS.includes(x.l)) };
}
const cerca = (p, xs, n, yo) => xs.filter((x) => x !== yo).map((x) => [Math.sqrt(d2(p, x.p)), x.l]).sort((a, b) => a[0] - b[0]).slice(0, n);
const sinSueltos = (xs) => xs.filter((x) => { const d = cerca(x.p, xs.filter((y) => y.l === x.l), 3, x); return d.length === 3 && d[2][0] < 0.9; });
function coincidencia(xs) {
  const r = {};
  for (const x of xs) {
    const c = {};
    for (const [, l] of cerca(x.p, xs, 5, x)) c[l] = (c[l] || 0) + 1;
    (r[x.l] ??= { n: 0, ok: 0 }).n++;
    if (Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] === x.l) r[x.l].ok++;
  }
  return r;
}

// ---------- dividir ----------
const CELDA = 0.04; // km
function dividir(ciudades, esp, par) {
  // ciudades: [{ resto, rs }]. Grilla sobre todas; cada celda, al barrio que le toca.
  const todas = ciudades.flatMap((c) => c.rs.flat()).map(km);
  const x0 = Math.min(...todas.map((p) => p[0])) - CELDA * 3, y0 = Math.min(...todas.map((p) => p[1])) - CELDA * 3;
  const W = Math.ceil((Math.max(...todas.map((p) => p[0])) - x0) / CELDA) + 3, H = Math.ceil((Math.max(...todas.map((p) => p[1])) - y0) / CELDA) + 3;
  const rsKm = ciudades.map((c) => c.rs.map((r) => r.map(km)));
  let g = new Array(W * H).fill(null);
  const base = new Array(W * H).fill(null);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = [x0 + (i + 0.5) * CELDA, y0 + (j + 0.5) * CELDA];
    const c = ciudades.findIndex((_, n) => rsKm[n].some((r) => dentro(p, r)));
    if (c < 0) continue;
    const k = j * W + i;
    base[k] = ciudades[c].resto;
    const v = cerca(p, esp, 5), votos = {};
    for (const [d, l] of v) if (d < 1) votos[l] = (votos[l] || 0) + 1 / (d + 0.05);
    const [mejor] = Object.entries(votos).sort((a, b) => b[1] - a[1]);
    if (mejor && v[0][0] < 0.6 && v.filter(([d, l]) => l === mejor[0] && d < 1).length >= 2) { g[k] = mejor[0]; continue; }
    const q = cerca(p, par, 3);
    g[k] = q.length && q[0][0] < 0.8 ? q[0][1] : base[k];
  }
  // Alisar por mayoría y absorber las islas chicas.
  for (let v = 0; v < 4; v++) {
    const n = g.slice();
    for (let j = 2; j < H - 2; j++) for (let i = 2; i < W - 2; i++) {
      const k = j * W + i; if (!g[k]) continue;
      const c = {}; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const l = g[k + dj * W + di]; if (l) c[l] = (c[l] || 0) + 1; }
      n[k] = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    }
    g = n;
  }
  const MIN = Math.round(0.08 / (CELDA * CELDA)); // 8 ha
  for (let v = 0; v < 3; v++) {
    const vis = new Uint8Array(W * H);
    for (let s = 0; s < W * H; s++) {
      if (!g[s] || vis[s]) continue;
      const comp = [s]; vis[s] = 1; const borde = {};
      for (let q = 0; q < comp.length; q++) for (const d of [1, -1, W, -W]) { const t = comp[q] + d; if (!g[t]) continue; if (g[t] === g[s]) { if (!vis[t]) { vis[t] = 1; comp.push(t); } } else borde[g[t]] = (borde[g[t]] || 0) + 1; }
      const mejor = Object.entries(borde).sort((a, b) => b[1] - a[1])[0];
      if (comp.length < MIN && mejor) for (const t of comp) g[t] = mejor[0];
    }
  }
  return trazar(g, W, H, x0, y0);
}

/** Los anillos de cada barrio de la grilla. Los bordes compartidos se alisan y simplifican una sola vez: no quedan huecos. */
function trazar(g, W, H, x0, y0) {
  const V = W + 1, vec = new Map(); // vértice → vecinos por borde
  const unir = (a, b) => { (vec.get(a) || vec.set(a, new Set()).get(a)).add(b); (vec.get(b) || vec.set(b, new Set()).get(b)).add(a); };
  const salidas = new Map(); // barrio → vértice → [vértices siguientes], con el barrio a la izquierda
  const arista = (l, a, b) => { const m = salidas.get(l) || salidas.set(l, new Map()).get(l); (m.get(a) || m.set(a, []).get(a)).push(b); };
  const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= H ? null : g[j * W + i]);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const l = at(i, j); if (!l) continue;
    const a = j * V + i, b = a + 1, c = a + V + 1, d = a + V;
    for (const [o, p, q] of [[at(i, j - 1), a, b], [at(i + 1, j), b, c], [at(i, j + 1), c, d], [at(i - 1, j), d, a]]) if (o !== l) { arista(l, p, q); unir(p, q); }
  }
  let pos = new Map([...vec.keys()].map((v) => [v, [x0 + (v % V) * CELDA, y0 + Math.floor(v / V) * CELDA]]));
  const union = (v) => vec.get(v).size !== 2;
  for (let t = 0; t < 6; t++) {
    const n = new Map(pos);
    for (const [v, vs] of vec) if (!union(v)) { const [p, q] = [...vs].map((x) => pos.get(x)), s = pos.get(v); n.set(v, [(p[0] + 2 * s[0] + q[0]) / 4, (p[1] + 2 * s[1] + q[1]) / 4]); }
    pos = n;
  }
  // Arcos entre uniones: cada uno se simplifica una vez.
  const queda = new Set([...vec.keys()].filter(union)), hechos = new Set();
  const arco = (ini, sig) => { const r = [ini, sig]; while (!union(r.at(-1)) && r.at(-1) !== ini) r.push([...vec.get(r.at(-1))].find((x) => x !== r.at(-2))); return r; };
  const marcar = (r) => { const ks = quedan(r.map((v) => pos.get(v)), 0.018); r.forEach((v, i) => { hechos.add(v); if (ks.has(i)) queda.add(v); }); };
  for (const v of [...queda]) for (const s of vec.get(v)) if (union(s) || !hechos.has(s)) marcar(arco(v, s));
  for (const v of vec.keys()) if (!hechos.has(v) && !union(v)) { const r = arco(v, [...vec.get(v)][0]); const m = Math.floor(r.length / 2); marcar(r.slice(0, m + 1)); marcar(r.slice(m)); }
  const out = {};
  for (const [l, m] of salidas) {
    const rs = [];
    for (const [ini, sigs] of m) while (sigs.length) {
      const r = [ini]; let ant = null, act = ini;
      do {
        const ops = m.get(act); let k = 0;
        if (ops.length > 1 && ant != null) { const giro = (b) => { const [ax, ay] = [act % V - ant % V, Math.floor(act / V) - Math.floor(ant / V)], [bx, by] = [b % V - act % V, Math.floor(b / V) - Math.floor(act / V)]; return ax * by - ay * bx; }; k = giro(ops[0]) >= giro(ops[1]) ? 0 : 1; }
        const s = ops.splice(k, 1)[0]; ant = act; act = s; r.push(s);
      } while (act !== ini);
      const pts = r.filter((v) => queda.has(v)).map((v) => { const p = pos.get(v); return [p[0] / K, p[1] / KY]; });
      if (pts.length < 3) continue;
      if (!igual(pts[0], pts.at(-1))) pts.push(pts[0]);
      if (pts.length > 3) rs.push(pts);
    }
    const fuera = rs.filter((r) => area(r) > 0.5), huecos = rs.filter((r) => area(r) < -0.5);
    out[l] = fuera.map((f) => [f, ...huecos.filter((h) => dentro(h[0], f))].map(red));
  }
  return out;
}

// ---------- armar ----------
const j = await osm();
const rel = (n) => j.elements.find((e) => e.type === 'relation' && e.tags.admin_level === '8' && e.tags.name === n);
const zonas = [];
for (const [osmN, nombre] of Object.entries(LOCALIDADES)) {
  const e = rel(osmN);
  if (!e) throw new Error(`falta en OSM: ${osmN}`);
  if (e.tags.residential === 'gated') continue; // OSM la marca como barrio cerrado: va con los privados
  zonas.push({ n: clave(nombre), nombre, d: 'Maldonado', g: geo(anillos(e).map((r) => simplificar(r, 0.006))) });
}
const { esp: todosEsp, par } = puntos();
const ciudades = Object.entries(PARTIDAS).map(([n, [k]]) => ({ resto: k, rs: anillos(rel(n)) }));
const enCiudad = (x) => ciudades.some((c) => c.rs.some((r) => dentro([x.p[0] / K, x.p[1] / KY], r)));
let esp = sinSueltos(todosEsp.filter(enCiudad));
const co = coincidencia(esp);
const buenos = Object.entries(co).filter(([, c]) => c.n >= MIN_PUNTOS && c.ok / c.n >= MIN_COINCIDE).map(([l]) => l);
for (const [l, c] of Object.entries(co).sort((a, b) => b[1].n - a[1].n)) console.log(`${l.padEnd(20)} ${String(c.n).padStart(3)} puntos, ${Math.round((100 * c.ok) / c.n)} %${buenos.includes(l) ? '' : '  (queda afuera)'}`);
esp = esp.filter((x) => buenos.includes(x.l));
const pcia = sinSueltos(par.filter(enCiudad));
const coP = coincidencia(pcia);
for (const [l, c] of Object.entries(coP)) console.log(`${l.padEnd(20)} ${c.n} puntos, ${Math.round((100 * c.ok) / c.n)} % (paradas)`);
const partes = dividir(ciudades, esp, pcia);
const restos = Object.fromEntries(Object.values(PARTIDAS));
for (const [l, polis] of Object.entries(partes)) {
  if (!polis.length) continue;
  const nombre = restos[l] || VISIBLE[l], c = co[l] || coP[l];
  zonas.push({ n: restos[l] ? 'MA/' + l : clave(nombre), nombre, d: 'Maldonado', aprox: true, ...(c ? { puntos: c.n, coincide: Math.round((100 * c.ok) / c.n) } : {}), g: polis.length === 1 ? { type: 'Polygon', coordinates: polis[0] } : { type: 'MultiPolygon', coordinates: polis } });
}
zonas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
fs.writeFileSync(path.join(ROOT, 'data', 'barrios-maldonado.json'), `[\n${zonas.map((z) => JSON.stringify(z)).join(',\n')}\n]\n`);

// Privados: se agregan al final, para no mover los índices de los que ya están ("privado:#17" es una clave).
const fPriv = path.join(ROOT, 'data', 'barrios-privados.json');
const previos = leer(fPriv).filter((p) => p.d !== 'Maldonado');
const privados = j.elements.filter((e) => e.tags?.residential === 'gated').map((e) => {
  const rs = anillos(e).map((r) => simplificar(r, 0.004));
  return { n: (e.tags.name || '').trim(), k: 'g', d: 'Maldonado', ha: Math.max(1, Math.round(rs.reduce((a, r) => a + Math.abs(area(r)), 0))), g: geo(rs) };
}).sort((a, b) => (b.n !== '') - (a.n !== '') || a.n.localeCompare(b.n, 'es') || b.ha - a.ha);
const repetidos = privados.filter((p) => p.n && previos.some((q) => q.n === p.n));
if (repetidos.length) throw new Error('nombres repetidos: ' + repetidos.map((p) => p.n).join());
fs.writeFileSync(fPriv, JSON.stringify([...previos, ...privados]) + '\n');

// Fondo del departamento, para el mapa sin calles.
const fCtx = path.join(ROOT, 'data', 'contexto.json');
const dep = j.elements.find((e) => e.tags?.admin_level === '4' && e.tags.name === 'Maldonado');
if (dep) {
  const r = anillos(dep).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  fs.writeFileSync(fCtx, JSON.stringify([...leer(fCtx).filter((c) => c.n !== 'maldonado'), { n: 'maldonado', g: geo([simplificar(r, 0.15)]) }]) + '\n');
}
console.log(`\n${zonas.length} zonas (${zonas.filter((z) => z.aprox).length} por avisos), ${privados.length} privados. ${(fs.statSync(path.join(ROOT, 'data', 'barrios-maldonado.json')).size / 1024).toFixed(0)} KB`);
