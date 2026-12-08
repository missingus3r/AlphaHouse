// Las fotos de una publicación: se guardan solo los links (hasta 2 por pin, en `fotos`) y la ficha del pin las carga
// del sitio cuando se abre; Electron las deja en su caché. Lógica pura: la usan las herramientas (barrido, ficha.mjs,
// pin.mjs), el mapa (global FOTOS) y los tests.
(function (root) {
  const MAX = 2;
  // Lo que no es una foto de la propiedad: logos, íconos, marcadores de carga.
  const NO_FOTO = /\.(?:svg|gif|ico)(?:[?#]|$)|(?:^|[/_.-])(?:logo|logotipo|favicon|icon|icono|sprite|placeholder|loading|cargando)(?:[/_.-]|$)/i;
  // El CDN de InfoCasas sirve la misma foto achicada con este prefijo (≈40 KB en vez de 0,3 a 5 MB).
  const INFOCASAS = /^(https:\/\/cdn\d*\.infocasas\.com\.uy\/repo\/img\/)(?!th\.)([^/?#]+)$/;
  // Uploadcare (Engel & Völkers): la foto pelada es el original (≈1 MB); con -/resize/400x/ son ≈30 KB.
  const UPLOADCARE = /^https:\/\/(?:uploadcare\.[a-z0-9.-]+|ucarecdn\.com)\/[0-9a-f-]{36}\/$/i;

  function absoluta(u, base) {
    try {
      const x = new URL(String(u).trim(), base || undefined);
      return x.protocol === 'https:' ? x.href : null;
    } catch { return null; }
  }

  /** Hasta 2 links https de fotos, sin repetir. Acepta textos u objetos ({ image | url | contentUrl }). Nada → undefined. */
  function elegir(lista, base) {
    const out = [];
    for (const x of Array.isArray(lista) ? lista : []) {
      const crudo = x && typeof x === 'object' ? x.image || x.url || x.contentUrl : x;
      if (!crudo || typeof crudo !== 'string') continue;
      const u = absoluta(crudo, base);
      if (!u || NO_FOTO.test(new URL(u).pathname) || out.includes(u)) continue;
      out.push(u);
      if (out.length === MAX) break;
    }
    return out.length ? out : undefined;
  }

  /** El link para mostrar en la ficha: la versión chica si el sitio la tiene. Lo que no es https, vacío. */
  function miniatura(u) {
    const ok = absoluta(u);
    if (!ok) return '';
    const m = ok.match(INFOCASAS);
    if (m) return `${m[1]}th.outside400x300.${m[2]}`;
    return UPLOADCARE.test(ok) ? `${ok}-/resize/400x/` : ok;
  }

  const FOTOS = { MAX, elegir, miniatura };
  if (typeof module !== 'undefined' && module.exports) module.exports = FOTOS;
  else root.FOTOS = FOTOS;
})(typeof window !== 'undefined' ? window : globalThis);
