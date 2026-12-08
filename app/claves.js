// Las zonas del mapa que el usuario tiene marcadas, como claves: el nombre INE ("BUCEO"), "MA/<NOMBRE>" las de
// Maldonado, "privado:<nombre>", y los generales "privados" (Canelones), "semiprivados" (Montevideo) y "privados-ma"
// (Maldonado), para los avisos que no dicen cuál. Lógica pura: la usan el mapa (global CLAVES), el barrido y los tests.
(function (root) {
  const clavePrivado = (p, i) => `privado:${p.n || '#' + i}`;

  /** El general al que pertenece un privado. */
  const generalDe = (p) => (p.semi ? 'semiprivados' : p.d === 'Maldonado' ? 'privados-ma' : 'privados');
  /** Las dos regiones del mapa: Montevideo (con los privados de Canelones) y Maldonado. */
  function regionDe(clave, privados) {
    const k = String(clave || '');
    if (k.startsWith('MA/') || k === 'privados-ma') return 'maldonado';
    if (k.startsWith('privado:')) { const p = (privados || []).find((x, i) => clavePrivado(x, i) === k); return p && p.d === 'Maldonado' ? 'maldonado' : 'montevideo'; }
    return 'montevideo';
  }

  function clavesMarcadas({ zonas, marcados, barrios, privados }) {
    const m = marcados || {};
    const quitados = new Set(m.quitados || []);
    const ine = new Set((barrios || []).map((b) => b.n));
    const out = new Set();
    for (const n of Object.keys((zonas && zonas.barrios) || {})) if (ine.has(n) && !quitados.has(n)) out.add(n);
    for (const n of Object.keys(m.agregados || {})) if (ine.has(n)) out.add(n);
    (privados || []).forEach((p, i) => {
      const k = clavePrivado(p, i);
      if (quitados.has(k)) return;
      out.add(k);
      out.add(generalDe(p));
    });
    return out;
  }

  const CLAVES = { clavePrivado, generalDe, regionDe, clavesMarcadas };
  if (typeof module !== 'undefined' && module.exports) module.exports = CLAVES;
  else root.CLAVES = CLAVES;
})(typeof window !== 'undefined' ? window : globalThis);
