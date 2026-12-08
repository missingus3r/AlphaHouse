// En qué estado está un pin (activo, vencido o descartado) y cuándo dos son la misma publicación. Lógica pura: la
// usan el mapa (global AVISOS), el proceso principal, las herramientas y los tests.
//
//   estado: "vencida"      la publicación ya no está (lista Vencidas)
//   estado: "descartada"   la quitó el usuario: no vuelve aunque el barrido o una búsqueda la encuentren
(function (root) {
  const vencido = (p) => p.estado === 'vencida';
  const descartado = (p) => p.estado === 'descartada';
  const activo = (p) => !vencido(p) && !descartado(p);
  const operacion = (p) => (p && p.operacion === 'alquiler' ? 'alquiler' : 'venta');

  /** El número de publicación de InfoCasas (el final de la dirección), o null. El título de la dirección cambia; el número no. */
  function numero(url) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (!/(^|\.)infocasas\.com\.uy$/.test(u.hostname)) return null;
    return (u.pathname.match(/\/(\d{5,})\/?$/) || [])[1] || null;
  }

  /** Lo que identifica a una publicación: el número del portal (el barrido lo trae aunque no esté en la dirección), o null. */
  const identidad = (p) => p.portal_id || numero(p.url);
  /** La dirección sin lo que cambia: en InfoCasas, sin la consulta ni la barra final. */
  function ruta(url) {
    let u;
    try { u = new URL(url); } catch { return url || null; }
    return /(^|\.)infocasas\.com\.uy$/.test(u.hostname) ? 'infocasas' + u.pathname.replace(/\/$/, '') : url;
  }
  const esInfoCasas = (p) => String(ruta(p.url) || '').startsWith('infocasas/');

  /** ¿Son la misma publicación, en cualquier operación? Mismo número, o la misma dirección. */
  function mismaPublicacion(a, b) {
    const x = identidad(a), y = identidad(b);
    if (x && y) return x === y; // solo los de InfoCasas tienen
    return !!a.url && ruta(a.url) === ruta(b.url);
  }
  /** ¿Son el mismo pin? La misma publicación y, si es de InfoCasas, la misma operación (puede estar en venta y en alquiler). */
  const mismo = (a, b) => mismaPublicacion(a, b) && (!esInfoCasas(a) || operacion(a) === operacion(b));

  function descartar(p, fecha) {
    p.estado = 'descartada';
    p.descartada = { fecha: fecha || new Date().toISOString() };
    delete p.vencida;
    return p;
  }
  /** Vuelve al mapa, estuviera vencida o descartada. */
  function restaurar(p) {
    delete p.estado;
    delete p.vencida;
    delete p.descartada;
    return p;
  }

  const AVISOS = { vencido, descartado, activo, operacion, numero, identidad, ruta, esInfoCasas, mismaPublicacion, mismo, descartar, restaurar };
  if (typeof module !== 'undefined' && module.exports) module.exports = AVISOS;
  else root.AVISOS = AVISOS;
})(typeof window !== 'undefined' ? window : globalThis);
