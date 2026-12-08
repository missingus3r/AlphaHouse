// El barrido: recorre los listados de InfoCasas de las zonas marcadas y deja los pines al día (nuevos, precios y
// bajas). Los pedidos, el guardado y la pausa los pone barrer.mjs; acá no se toca ni la red ni el disco.
import { createRequire } from 'node:module';
import { aPin, crudo, desplegar, entra, leerListado, permitida, urlListado } from './infocasas.mjs';
import { reactivar, registrarPrecio, vencer } from './pines.mjs';
import { consultas, etiqueta, nombreDe, ubicar } from './ubicar.mjs';

const require = createRequire(import.meta.url);
const { activo, descartado, esInfoCasas, identidad, operacion, ruta, vencido } = require('../app/avisos.js');
export const { enCursoVivo } = require('../app/almacen.js');
export const MAX_BAJAS = 150;
const COMPLETO = 0.98;
const MAX_PAGINAS = 1500; // Punta del Este tiene más de mil
const FALLAS_SEGUIDAS = 3;
const ESPERAS_MS = [4000, 12000]; // entre reintentos de una página: el portal a veces contesta 504 un rato
const GUARDAR_CADA_MS = 20000;
const GUARDAR_CADA_AVISOS = 800;

const clave = (p) => `${identidad(p) || ruta(p.url)}|${operacion(p)}`;
const porRuta = (p) => `${ruta(p.url)}|${operacion(p)}`;
const FALLAS_BAJAS = 3;

// ---------- fusionar ----------
// Lo que el barrido no le toca a un pin que ya estaba: lo propio del pin y lo que decide el usuario.
const PROPIOS = ['id', 'agregado', 'corrida', 'estado', 'vencida', 'descartada', 'historial_precios', 'cambio_precio', 'revisada', 'precio', 'moneda'];
// A los que cargó Claude solo se les completa lo que no tienen.
const COMPLETAR = ['dormitorios', 'dormitorios_lista', 'banos', 'm2', 'cocheras', 'gastos_comunes', 'gastos_moneda', 'anio', 'unidades', 'proyecto_id', 'fotos'];
const SIEMPRE = ['portal_id', 'estado_inmueble', 'zonas', 'listado', 'precio_usd', 'precio_desde'];

function actualizar(p, a, fecha) {
  // El "desde" de un proyecto que cargó Claude no es comparable con el precio que tenía: se toma sin avisar.
  const otroPrecio = p.origen !== 'barrido' && a.tipo === 'proyecto' && !p.visto && a.precio != null;
  let cambio = null;
  if (otroPrecio) Object.assign(p, { precio: a.precio, moneda: a.moneda });
  else cambio = registrarPrecio(p, a.precio, a.moneda, fecha);
  if (p.origen === 'barrido') {
    const usd = a.precio == null ? p.precio_usd : a.precio_usd;
    for (const k of Object.keys(p)) if (!PROPIOS.includes(k)) delete p[k];
    for (const [k, v] of Object.entries(a)) if (!PROPIOS.includes(k)) p[k] = v;
    if (usd != null) p.precio_usd = usd; else delete p.precio_usd;
  } else {
    for (const k of COMPLETAR) if (p[k] == null && a[k] != null) p[k] = a[k];
    for (const k of SIEMPRE) if (a[k] != null) p[k] = a[k];
  }
  p.visto = fecha;
  return cambio;
}

/** Suma los avisos (ya ubicados) a los pines. Devuelve la lista nueva y qué pasó. */
export function fusionar(pins, avisos, { fecha, corrida }) {
  const res = { nuevos: 0, cambios: 0, actualizados: 0, descartados: 0, volvieron: 0, unidades: 0 };
  const porClave = new Map(), tirados = new Set(), proyectos = new Map(), repetidos = new Set();
  const idProyecto = (p) => p.proyecto_id || identidad(p);
  for (const p of pins) {
    if (!esInfoCasas(p)) continue;
    const id = identidad(p);
    if (descartado(p)) {
      if (id) tirados.add(id);
      tirados.add(ruta(p.url));
      if (p.tipo === 'proyecto') { tirados.add(`p${idProyecto(p)}`); for (const u of p.unidades || []) tirados.add(u); }
      continue;
    }
    const otro = porClave.get(clave(p));
    if (otro && p.origen === 'barrido') { repetidos.add(p); continue; }
    if (!otro) porClave.set(clave(p), p);
    if (!id) porClave.set(porRuta(p), p);
    if (p.tipo === 'proyecto' && !proyectos.has(`${idProyecto(p)}|${operacion(p)}`)) proyectos.set(`${idProyecto(p)}|${operacion(p)}`, p);
  }
  const deDescartado = (a) => tirados.has(a.portal_id) || tirados.has(ruta(a.url)) || (a.proyecto_id && tirados.has(`p${a.proyecto_id}`));
  const lista = pins.filter((p) => !repetidos.has(p));
  // Primero los proyectos (sus unidades sueltas se reconocen contra ellos) y, de esos, los que ya están con su número.
  const orden = (a) => (a.tipo !== 'proyecto' ? 2 : porClave.has(clave(a)) ? 0 : 1);
  for (const a of [...avisos].sort((x, y) => orden(x) - orden(y))) {
    if (deDescartado(a)) { res.descartados++; continue; }
    const pid = `${a.proyecto_id}|${operacion(a)}`;
    const mismo = porClave.get(clave(a)) || porClave.get(porRuta(a));
    const p = mismo || (a.tipo === 'proyecto' ? proyectos.get(pid) : undefined);
    if (p) {
      // El mismo proyecto con otro número: si el suyo no apareció en este barrido, pasa a ser el nuevo.
      if (!mismo) { if (p.visto === fecha) continue; p.url = a.url; }
      if (vencido(p)) { reactivar(p); res.volvieron++; }
      if (actualizar(p, a, fecha)) res.cambios++;
      res.actualizados++;
      if (p.tipo === 'proyecto') proyectos.set(pid, p);
      continue;
    }
    const nuevo = { id: `ic${a.portal_id}${operacion(a) === 'alquiler' ? 'a' : ''}`, ...a, agregado: fecha, visto: fecha, corrida };
    lista.push(nuevo);
    porClave.set(clave(a), nuevo);
    if (a.tipo === 'proyecto') proyectos.set(pid, nuevo);
    res.nuevos++;
  }
  // Las unidades de un proyecto que está en el mapa no van sueltas (las que cargó Claude se quedan).
  const deProyecto = new Set(), unidades = new Set();
  for (const [k, p] of proyectos) if (activo(p)) { deProyecto.add(k); for (const u of p.unidades || []) unidades.add(`${u}|${operacion(p)}`); }
  const suelta = (p) => p.origen === 'barrido' && activo(p) && p.tipo !== 'proyecto' && (unidades.has(clave(p)) || (p.proyecto_id && deProyecto.has(`${p.proyecto_id}|${operacion(p)}`)));
  const quedan = lista.filter((p) => {
    if (!suelta(p)) return true;
    if (p.agregado === fecha && p.corrida === corrida && !pins.includes(p)) res.nuevos--; else res.unidades++;
    return false;
  });
  return { pins: quedan, res };
}

// ---------- bajas ----------
/**
 * Los pines que tendrían que haber aparecido y no aparecieron: hay que abrirlos. Son los que salieron de un listado que
 * esta vez se leyó entero (`completos`, por operación). Primero los que hace más que no se ven ni se comprueban. No se
 * abre lo que el robots.txt excluye.
 */
export function candidatosABaja(pins, { corrida, completos, max = MAX_BAJAS }) {
  const ultimo = (p) => [p.visto, p.revisada].filter(Boolean).sort().pop() || '';
  return pins
    .filter((p) => activo(p) && esInfoCasas(p) && p.listado && completos[operacion(p)]?.has(p.listado) && (p.visto || '') < corrida && permitida(p.url))
    .sort((a, b) => ultimo(a).localeCompare(ultimo(b)))
    .slice(0, max);
}

const mediana = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : undefined; };

// ---------- barrer ----------
/**
 * c: contexto de ubicar.mjs. zona: una sola (o todas las marcadas). pedir(url) → { final, status, html }.
 * cambiar(fn): aplica fn a los pines recién leídos y guarda lo que devuelva. verificar([url]) → como ficha.mjs.
 * esperar(ms): antes de reintentar. avisar(estado): por dónde va. cancelado(): se mira antes de cada pedido.
 */
export async function barrer({ c, zona, pedir, cambiar, verificar, esperar = async () => {}, avisar = () => {}, cancelado = () => false, fecha = new Date().toISOString(), max = MAX_BAJAS }) {
  const qs = consultas(c, zona);
  if (!qs) throw new Error(`"${zona}" no está entre los barrios marcados`);
  const corrida = fecha;
  const res = { corrida, estado: 'listo', nuevos: 0, cambios: 0, vencidos: 0, descartados: 0, volvieron: 0, leidos: 0, notas: [] };
  const completos = { venta: new Set(), alquiler: new Set() };
  const vistos = new Set(), cotizaciones = [];
  let pendientes = [], ultimoGuardado = Date.now(), fallas = 0, paso = 0;

  function guardar(ultimo = false) {
    if (!pendientes.length) return;
    ultimoGuardado = Date.now();
    let r;
    // Si falla (otro proceso lo tiene trabado), lo leído queda para el próximo guardado.
    try { cambiar((pins) => { r = fusionar(pins, pendientes, { fecha, corrida }); return r.pins; }); } catch (e) { if (ultimo) throw e; return; }
    pendientes = [];
    for (const k of ['nuevos', 'cambios', 'descartados', 'volvieron']) res[k] += r.res[k];
  }

  async function pagina(url) {
    for (let intento = 0; ; intento++) {
      let r;
      try { const f = await pedir(url); r = leerListado({ pedida: url, ...f }); } catch (e) { r = { estado: 'error', motivo: e.message, filas: [] }; }
      if (r.estado !== 'error' || intento >= ESPERAS_MS.length || cancelado()) return r;
      await esperar(ESPERAS_MS[intento]);
    }
  }

  /** Lee un listado entero. Devuelve false si hay que cortar el barrido. */
  async function listado(q, op) {
    const barrio = etiqueta(q.zonas[0], c).barrio;
    const nota = (t) => res.notas.push(`${barrio} (${op}, ${q.slug}): ${t}`);
    let n = 1, paginas = 1, total = 0, leidas = 0, caidas = 0;
    for (; n <= paginas && n <= MAX_PAGINAS; n++) {
      const url = urlListado({ operacion: op, slug: q.slug, pagina: n });
      if (!permitida(url)) { if (op === 'venta') nota('el robots.txt de InfoCasas no deja pedirlo'); return true; }
      if (cancelado()) { res.estado = 'cancelado'; return false; }
      avisar({ etapa: 'listados', barrio, operacion: op, pagina: n, paginas, paso, pasos: qs.length * 2, leidos: res.leidos });
      const r = await pagina(url);
      if (r.estado === 'bloqueado') { res.estado = 'bloqueado'; res.notas.push(`${r.motivo}: se para acá`); return false; }
      if (r.estado === 'redirigido') { nota(`${r.motivo}: ese nombre de barrio no va`); fallas = 0; return true; }
      if (r.estado === 'error') {
        // Una página caída se saltea: un listado puede tener mil. Si se caen varias seguidas (o la primera, que dice
        // cuántas hay), se deja ese listado.
        if (n > 1 && ++caidas < FALLAS_SEGUIDAS) continue;
        nota(r.motivo);
        if (++fallas >= FALLAS_SEGUIDAS) { res.estado = 'error'; res.notas.push('Varias fallas seguidas: se para acá (¿hay internet?)'); return false; }
        return true;
      }
      fallas = 0;
      caidas = 0;
      if (n === 1) { total = r.total; paginas = r.paginas; }
      if (!r.filas.length) break;
      leidas += r.filas.length;
      for (const d of desplegar(r.filas)) {
        if (d.price?.currency?.name === '$' && d.price.currency.rate > 1) cotizaciones.push(Number(d.price.currency.rate));
        if (!entra(d).si) continue;
        const a = aPin(d);
        if (vistos.has(clave(a))) continue;
        const donde = crudo(d);
        const u = ubicar(donde, a.titulo, c);
        if (!u) continue;
        vistos.add(clave(a));
        // De un listado padre, el del barrio que dice el aviso: así, barrer solo ese barrio encuentra sus bajas.
        const hijo = donde.barrios.find((b) => c.tabla.slugs[b.slug]?.padre === q.slug);
        pendientes.push({ ...a, ...u, listado: hijo ? hijo.slug : q.slug });
        res.leidos++;
      }
      if (pendientes.length >= GUARDAR_CADA_AVISOS || Date.now() - ultimoGuardado > GUARDAR_CADA_MS) guardar();
    }
    if (!total && op === 'venta') nota('sin avisos en venta: puede que InfoCasas haya cambiado el nombre del barrio');
    else if (leidas >= total * COMPLETO) {
      completos[op].add(q.slug);
      // Un listado padre trae los de sus hijos.
      for (const [s, t] of Object.entries(c.tabla.slugs)) if (t.padre === q.slug) completos[op].add(s);
    }
    else nota(`se leyeron ${leidas} de ${total}: no se buscan bajas`);
    return true;
  }

  if (!qs.length) res.notas.push(`InfoCasas no tiene un listado de ${zona ? nombreDe(zona, c) : 'ninguna zona marcada'}`);
  recorrido: for (const op of ['venta', 'alquiler']) for (const q of qs) {
    paso++;
    if (!(await listado(q, op))) break recorrido;
  }
  // El último guardado se reintenta: es lo que queda si algo más tiene tomado el archivo.
  for (let i = 0; i < 3 && pendientes.length; i++) guardar(i === 2);
  res.cotizacion = mediana(cotizaciones);

  // Bajas: solo de los listados que se leyeron enteros.
  if (res.estado === 'listo') {
    let candidatos = [];
    cambiar((pins) => { candidatos = candidatosABaja(pins, { corrida, completos, max }).map((p) => ({ id: p.id, url: p.url })); return undefined; });
    const decididos = new Map();
    let seguidas = 0;
    for (const [i, x] of candidatos.entries()) {
      if (cancelado()) { res.estado = 'cancelado'; break; }
      avisar({ etapa: 'bajas', hechas: i, total: candidatos.length, leidos: res.leidos });
      const [r] = await verificar([x.url]);
      if (r?.estado === 'bloqueado') { res.notas.push('InfoCasas bloqueó la comprobación de bajas: queda para el próximo'); break; }
      if (!r || r.estado === 'error') {
        if (++seguidas >= FALLAS_BAJAS) { res.notas.push('No se pudieron comprobar las bajas: queda para el próximo'); break; }
        continue;
      }
      seguidas = 0;
      decididos.set(x.id, r); // las dudosas quedan anotadas como revisadas, para que no tapen la cola
    }
    if (decididos.size) cambiar((pins) => {
      for (const p of pins) {
        const r = decididos.get(p.id);
        if (!r || !activo(p)) continue;
        if (r.publicacion === 'vencida') { vencer(p, r.motivo, fecha); res.vencidos++; }
        p.revisada = fecha;
      }
      return pins;
    });
  }
  return res;
}
