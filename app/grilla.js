// La vista en grilla (todas las publicaciones como tarjetas): filtros propios, orden y el texto del resultado de
// "Actualizar" en cada tarjeta. Lógica pura: la usan la grilla (global GRILLA_LOGICA) y los tests. El tipo, el
// precio y la operación pasan por FILTROS (app/filtros.js), igual que en el mapa.
//
// Un filtro de la grilla: { region: '' | 'montevideo' | 'maldonado', barrio: '' | nombre, tipos: [], orden,
// venta: {min,max} en USD, alquiler: {min,max} en $ }
(function (root) {
  const FILTROS = root.FILTROS || (typeof require === 'function' ? require('./filtros.js') : null);
  const REGIONES = ['montevideo', 'maldonado'];
  const ORDENES = [['nuevos', 'Más nuevas'], ['baratos', 'Más baratas'], ['caros', 'Más caras'], ['baja', 'Mayor baja de precio']];
  // Entre Montevideo (y la costa de Canelones) y Maldonado no hay pines: el área de uno termina en -55,70 y la del
  // otro empieza en -55,50 (tools/barrio.mjs, AREAS).
  const LIMITE_MALDONADO = -55.6;

  const numero = (v) => { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); return v != null && typeof v !== 'boolean' && Number.isFinite(n) && n > 0 ? n : null; };
  const rango = (r) => ({ min: numero(r && r.min), max: numero(r && r.max) });

  function normalizar(g) {
    const x = g && typeof g === 'object' ? g : {};
    return {
      region: REGIONES.includes(x.region) ? x.region : '',
      barrio: typeof x.barrio === 'string' ? x.barrio : '',
      tipos: Array.isArray(x.tipos) ? FILTROS.TIPOS.filter((t) => x.tipos.includes(t)) : [],
      orden: ORDENES.some(([k]) => k === x.orden) ? x.orden : 'nuevos',
      venta: rango(x.venta), alquiler: rango(x.alquiler)
    };
  }
  const VACIO = normalizar({});
  /** ¿Hay algo filtrado (el orden no cuenta)? */
  const hay = (g) => JSON.stringify({ ...g, orden: '' }) !== JSON.stringify({ ...VACIO, orden: '' });

  const regionDe = (p) => (Number(p.lon) > LIMITE_MALDONADO ? 'maldonado' : 'montevideo');

  /** Pasa todo menos el barrio (con eso se arma la lista de barrios). */
  function pasaSinBarrio(p, g, ctx) {
    if (g.region && regionDe(p) !== g.region) return false;
    return FILTROS.pasa(p, FILTROS.normalizar({ tipos: g.tipos, venta: g.venta, alquiler: g.alquiler }), ctx);
  }
  const filtrar = (pins, g, ctx) => pins.filter((p) => pasaSinBarrio(p, g, ctx) && (!g.barrio || p.barrio === g.barrio));

  /** Los barrios que quedan con los demás filtros, con cuántas publicaciones tiene cada uno, por nombre. */
  function barrios(pins, g, ctx) {
    const n = new Map();
    for (const p of pins) if (p.barrio && pasaSinBarrio(p, g, ctx)) n.set(p.barrio, (n.get(p.barrio) || 0) + 1);
    return [...n].map(([nombre, k]) => ({ nombre, n: k })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  function enDolares(precio, moneda, cotizacion) {
    if (precio == null) return null;
    if (moneda !== 'UYU') return Number(precio);
    return cotizacion ? precio / cotizacion : null;
  }
  const dolaresDe = (p, cotizacion) => (p.precio == null ? p.precio_usd ?? null : p.moneda === 'UYU' && p.precio_usd != null ? p.precio_usd : enDolares(p.precio, p.moneda, cotizacion));

  /**
   * % desde el primer precio del histórico hasta el de hoy; null si no cambió o si cambió de moneda (casi siempre un
   * error de carga del portal, igual que en FILTROS.direccion).
   */
  function variacionTotal(p) {
    const h = p.historial_precios || [];
    if (h.length < 2) return null;
    const a = h[0], b = p.precio != null ? { precio: p.precio, moneda: p.moneda } : h[h.length - 1];
    if ((a.moneda || 'USD') !== (b.moneda || 'USD') || !a.precio || b.precio == null) return null;
    return Math.round(((b.precio - a.precio) / a.precio) * 1000) / 10;
  }

  const porFecha = (a, b) => String(b.agregado || '').localeCompare(String(a.agregado || ''));
  /** Una copia ordenada. Los que no tienen el dato (precio, cambio) van al final, los más nuevos primero. */
  function ordenar(pins, orden, cotizacion) {
    const clave = orden === 'baratos' || orden === 'caros' ? (p) => dolaresDe(p, cotizacion) : orden === 'baja' ? (p) => variacionTotal(p) : null;
    if (!clave) return pins.slice().sort(porFecha);
    const signo = orden === 'caros' ? -1 : 1;
    const conClave = pins.map((p) => [clave(p), p]);
    return conClave.sort(([ka, a], [kb, b]) => (ka == null) - (kb == null) || (ka != null && kb != null ? signo * (ka - kb) : 0) || porFecha(a, b)).map(([, p]) => p);
  }

  const plata = (m, n) => `${m === 'UYU' ? '$' : 'USD'} ${Number(n).toLocaleString('es-UY')}`;
  /** Lo que devolvió tools/revisar.mjs --json para una publicación, en una línea: { tipo, texto }. */
  function resultado(r) {
    if (!r || r.error) return { tipo: 'error', texto: `No se pudo revisar: ${(r && r.error) || 'sin respuesta'}` };
    if (!r.revisadas) return { tipo: 'error', texto: 'No se revisó: la publicación ya no está en la lista' };
    if (r.vencidas?.length) return { tipo: 'vencida', texto: `Vencida: ${r.vencidas[0].motivo || 'ya no está'}. Pasó a la lista de vencidas` };
    if (r.cambios_precio?.length) {
      const c = r.cambios_precio[0], v = c.variacion;
      const de = `de ${plata(c.moneda_anterior, c.anterior)} a ${plata(c.moneda, c.actual)}`;
      if (v == null) return { tipo: 'mon', texto: `Cambió ${de}` };
      return { tipo: v < 0 ? 'baja' : 'sube', texto: `${v < 0 ? 'Bajó' : 'Subió'} ${de} (${v > 0 ? '+' : ''}${v.toLocaleString('es-UY')} %)` };
    }
    if (r.volvieron?.length) return { tipo: 'ok', texto: 'Estaba vencida y volvió a estar publicada' };
    if (r.sin_decidir?.length) {
      const b = r.bloqueados || [];
      return { tipo: 'duda', texto: `No se pudo saber: ${r.sin_decidir[0].motivo || 'la página no lo dice'}${b.length ? ` (${b.join(', ')} bloquea; probá más tarde)` : ''}` };
    }
    if (r.sin_precio?.length) return { tipo: 'ok', texto: 'Sigue publicada, pero ya no muestra precio' };
    return { tipo: 'ok', texto: 'Sigue publicada, mismo precio' };
  }

  const GRILLA_LOGICA = { REGIONES, ORDENES, VACIO, normalizar, hay, regionDe, filtrar, barrios, variacionTotal, ordenar, resultado };
  if (typeof module !== 'undefined' && module.exports) module.exports = GRILLA_LOGICA;
  else root.GRILLA_LOGICA = GRILLA_LOGICA;
})(typeof window !== 'undefined' ? window : globalThis);
