// Agrupa pines según el zoom: los que se pisarían en pantalla van juntos. Una grilla en píxeles de mundo (no de la
// vista), así mover el mapa no cambia los grupos; se arma una vez por zoom y se guarda. Lógica pura: la usan el mapa
// (global GRUPOS) y los tests.
(function (root) {
  const MEMORIA = 6; // zooms recientes que se guardan
  const MISMO_PUNTO = 2.5e-8; // alrededor de un metro, en fracción del ancho del mundo
  const RAD = Math.PI / 180;
  const X = (lon) => (lon + 180) / 360;
  const Y = (lat) => { const s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * RAD); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const lonDe = (x) => x * 360 - 180;
  const latDe = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

  /** Prepara los pines para agruparlos (proyecta una sola vez). */
  function indice(pins) {
    const ids = [], xs = [], ys = [];
    for (const p of pins) {
      const lat = Number(p.lat), lon = Number(p.lon);
      if (p.lat == null || p.lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      ids.push(p.id); xs.push(X(lon)); ys.push(Y(lat));
    }
    return { ids, xs, ys, cache: new Map() };
  }

  function armar(ix, zoom, radio) {
    const lado = radio / (256 * 2 ** zoom); // el lado de la celda, en fracción del ancho del mundo
    const cerca = lado * 0.75;
    const celdas = new Map();
    for (let i = 0; i < ix.ids.length; i++) {
      const x = ix.xs[i], y = ix.ys[i];
      const k = Math.floor(y / lado) * 67108864 + Math.floor(x / lado);
      const c = celdas.get(k);
      if (c) {
        c.sx += x; c.sy += y; c.m.push(i);
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
        if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      } else celdas.set(k, { k, sx: x, sy: y, m: [i], x0: x, x1: x, y0: y, y1: y, en: null });
    }
    // Los que quedaron en celdas vecinas pero se pisan, se juntan.
    for (const c of celdas.values()) {
      if (c.en) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const v = celdas.get(c.k + dy * 67108864 + dx);
        if (!v || v.en || v.absorbio) continue;
        const ddx = c.sx / c.m.length - v.sx / v.m.length, ddy = c.sy / c.m.length - v.sy / v.m.length;
        if (ddx * ddx + ddy * ddy >= cerca * cerca) continue;
        v.en = c; c.absorbio = true;
        c.sx += v.sx; c.sy += v.sy;
        for (const i of v.m) c.m.push(i);
        c.x0 = Math.min(c.x0, v.x0); c.x1 = Math.max(c.x1, v.x1); c.y0 = Math.min(c.y0, v.y0); c.y1 = Math.max(c.y1, v.y1);
      }
    }
    const out = [];
    for (const c of celdas.values()) if (!c.en) out.push({ x: c.sx / c.m.length, y: c.sy / c.m.length, m: c.m, mismoPunto: c.m.length > 1 && c.x1 - c.x0 < MISMO_PUNTO && c.y1 - c.y0 < MISMO_PUNTO, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
    return out;
  }

  /**
   * Los grupos de la vista: [{ lat, lon, n, ids, mismoPunto, caja }]. `caja`: [[sur, oeste], [norte, este]] de sus
   * pines. `radio`: a cuántos píxeles dos pines se pisan.
   */
  function agrupar(ix, { zoom, oeste, sur, este, norte, radio = 40 }) {
    const clave = `${zoom}|${radio}`;
    let grupos = ix.cache.get(clave);
    if (!grupos) {
      grupos = armar(ix, zoom, radio);
      ix.cache.set(clave, grupos);
      if (ix.cache.size > MEMORIA) ix.cache.delete(ix.cache.keys().next().value);
    }
    const margen = radio / (256 * 2 ** zoom);
    const x0 = X(oeste) - margen, x1 = X(este) + margen, y0 = Y(norte) - margen, y1 = Y(sur) + margen;
    const out = [];
    for (const g of grupos) {
      if (g.x < x0 || g.x > x1 || g.y < y0 || g.y > y1) continue;
      out.push({ lat: latDe(g.y), lon: lonDe(g.x), n: g.m.length, ids: g.m.map((i) => ix.ids[i]), mismoPunto: g.mismoPunto, caja: [[latDe(g.y1), lonDe(g.x0)], [latDe(g.y0), lonDe(g.x1)]] });
    }
    return out;
  }

  const GRUPOS = { indice, agrupar };
  if (typeof module !== 'undefined' && module.exports) module.exports = GRUPOS;
  else root.GRUPOS = GRUPOS;
})(typeof window !== 'undefined' ? window : globalThis);
