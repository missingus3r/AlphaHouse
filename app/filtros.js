// Filtros de la pestaña Pines: valen para el mapa, la lista y los contadores. Lógica pura: la usan el mapa (global
// FILTROS) y los tests.
//
// Un filtro: { tipos: [], dorm: [1..4] (4 es 4 o más), estados: [], cochera, venta: {min,max} en USD,
// alquiler: {min,max} en $, m2, banos, gastos (hasta, en $), solo: '' | 'nuevos' | 'cambios',
// cambio: '' | 'bajaron' | 'subieron' (solo con solo: 'cambios'; compara el precio de hoy con el primero del histórico) }
(function (root) {
  const TIPOS = ['casa', 'apartamento', 'terreno', 'proyecto', 'otro'];
  const ESTADOS = [['pozo', 'En pozo'], ['construccion', 'En construcción'], ['estrenar', 'A estrenar'], ['usado', 'Usado'], ['sin', 'Sin dato']];
  const SOLO = ['nuevos', 'cambios'];
  const CAMBIOS = ['bajaron', 'subieron'];

  const numero = (v) => { const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v); return v != null && typeof v !== 'boolean' && Number.isFinite(n) && n > 0 ? n : null; };
  const lista = (v, validos) => (Array.isArray(v) ? validos.filter((x) => v.some((y) => String(y) === String(x))) : []);
  const rango = (r) => ({ min: numero(r && r.min), max: numero(r && r.max) });

  function normalizar(f) {
    const x = f && typeof f === 'object' ? f : {};
    const solo = SOLO.includes(x.solo) ? x.solo : '';
    return {
      tipos: lista(x.tipos, TIPOS), dorm: lista(x.dorm, [1, 2, 3, 4]), estados: lista(x.estados, ESTADOS.map((e) => e[0])), cochera: !!x.cochera,
      venta: rango(x.venta), alquiler: rango(x.alquiler), m2: numero(x.m2), banos: numero(x.banos), gastos: numero(x.gastos),
      solo, cambio: solo === 'cambios' && CAMBIOS.includes(x.cambio) ? x.cambio : ''
    };
  }
  const VACIO = normalizar({});
  const hay = (f) => JSON.stringify(f) !== JSON.stringify(VACIO);

  function grupoEstado(texto) {
    const t = String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    if (!t) return 'sin';
    if (/pozo/.test(t)) return 'pozo';
    if (/construccion/.test(t)) return 'construccion';
    if (/estrenar/.test(t)) return 'estrenar';
    return 'usado';
  }

  const esAlquiler = (p) => p.operacion === 'alquiler';
  function enDolares(p, cotizacion) {
    if (p.precio == null) return p.precio_usd ?? null;
    if (p.moneda !== 'UYU') return p.precio;
    if (p.precio_usd != null) return p.precio_usd; // el del aviso
    return cotizacion ? p.precio / cotizacion : null;
  }
  function enPesos(monto, moneda, cotizacion) {
    if (monto == null) return null;
    if (moneda === 'UYU') return monto;
    return cotizacion ? monto * cotizacion : null;
  }
  const enRango = (v, r) => (r.min == null && r.max == null) || (v != null && (r.min == null || v >= r.min) && (r.max == null || v <= r.max));

  // Las paradas de la barra de precio: pasos chicos donde hay más avisos y más grandes hacia arriba. La primera
  // posición es "sin mínimo" y la última "sin máximo".
  const paradas = (desde, ...tramos) => {
    const v = [desde];
    for (const [hasta, paso] of tramos) while (v[v.length - 1] < hasta) v.push(v[v.length - 1] + paso);
    return v;
  };
  const PASOS = {
    venta: paradas(50000, [300000, 10000], [600000, 20000], [1000000, 50000], [2000000, 100000], [4000000, 250000]), // USD
    alquiler: paradas(10000, [60000, 2000], [120000, 5000], [300000, 10000], [600000, 50000], [1000000, 100000]) // $
  };
  const tope = (op) => PASOS[op].length + 1;
  const valorEn = (op, i) => PASOS[op][i - 1] ?? null;
  /** La posición de un precio en la barra: la parada más cercana (puede estar escrito a mano). */
  function posicion(op, valor, lado) {
    if (valor == null) return lado === 'min' ? 0 : tope(op);
    let mejor = 0;
    PASOS[op].forEach((v, i) => { if (Math.abs(v - valor) < Math.abs(PASOS[op][mejor] - valor)) mejor = i; });
    return mejor + 1;
  }
  /** El rango después de llevar una punta a la posición i: la otra queda como estaba y no se cruzan. */
  function mover(op, rango, lado, i) {
    const otra = lado === 'min' ? posicion(op, rango.max, 'max') - 1 : posicion(op, rango.min, 'min') + 1;
    return { ...rango, [lado]: valorEn(op, lado === 'min' ? Math.min(i, otra) : Math.max(i, otra)) };
  }

  /**
   * Hacia dónde fue el precio desde el primero que se registró: 'bajaron', 'subieron', 'igual' (volvió al de
   * entonces) o null (sin cambios, o en otra moneda). Un cambio de moneda casi siempre es un error de carga del
   * portal (USD 1.895.000 → $ 1.895.000): pasarlo a dólares lo haría una baja del 97 %, así que no se compara.
   */
  function direccion(p) {
    const h = p.historial_precios || [];
    if (h.length < 2) return null;
    const a = h[0], b = p.precio != null ? { precio: p.precio, moneda: p.moneda } : h[h.length - 1];
    if ((a.moneda || 'USD') !== (b.moneda || 'USD') || a.precio == null || b.precio == null) return null;
    return b.precio < a.precio ? 'bajaron' : b.precio > a.precio ? 'subieron' : 'igual';
  }

  /** ¿Pasa el filtro? ctx: { operacion del selector, cotizacion, corrida: id del último barrido }. */
  function pasa(p, f, ctx) {
    const op = esAlquiler(p) ? 'alquiler' : 'venta';
    if (ctx.operacion !== 'ambos' && ctx.operacion !== op) return false;
    if (f.tipos.length && !f.tipos.includes(TIPOS.includes(p.tipo) ? p.tipo : 'otro')) return false;
    if (f.dorm.length) {
      const ds = p.dormitorios_lista && p.dormitorios_lista.length ? p.dormitorios_lista : p.dormitorios ? [p.dormitorios] : [];
      if (!ds.some((d) => f.dorm.includes(Math.min(d, 4)))) return false;
    }
    if (f.estados.length && !f.estados.includes(grupoEstado(p.estado_inmueble))) return false;
    if (f.cochera && !(p.cocheras > 0)) return false;
    if (op === 'venta' ? !enRango(enDolares(p, ctx.cotizacion), f.venta) : !enRango(enPesos(p.precio, p.moneda, ctx.cotizacion), f.alquiler)) return false;
    if (f.m2 != null && !(p.m2 >= f.m2)) return false;
    if (f.banos != null && !(p.banos >= f.banos)) return false;
    // Casi ninguna casa declara gastos comunes: sin el dato se queda.
    if (f.gastos != null && p.gastos_comunes != null && !(enPesos(p.gastos_comunes, p.gastos_moneda || 'UYU', ctx.cotizacion) <= f.gastos)) return false;
    if (f.solo === 'nuevos' && !(ctx.corrida && p.corrida === ctx.corrida)) return false;
    if (f.solo === 'cambios' && !((p.historial_precios || []).length > 1)) return false;
    if (f.cambio && direccion(p) !== f.cambio) return false;
    return true;
  }

  /** Los que trajo el barrido se ven si alguna de sus zonas está marcada; los que cargó Claude, siempre. */
  const enZona = (p, claves) => p.origen !== 'barrido' || !Array.isArray(p.zonas) || p.zonas.some((z) => claves.has(z));

  const FILTROS = { TIPOS, ESTADOS, VACIO, normalizar, hay, grupoEstado, direccion, pasa, enZona, tope, valorEn, posicion, mover };
  if (typeof module !== 'undefined' && module.exports) module.exports = FILTROS;
  else root.FILTROS = FILTROS;
})(typeof window !== 'undefined' ? window : globalThis);
