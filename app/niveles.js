// Niveles de precio de los barrios INE de Montevideo (1 = el más caro) y el nivel que vale para cada barrio:
// el que eligió el usuario (data/barrios-marcados.json) o, si no eligió, el del índice de data/zonas.json, que
// sale de la clasificación del IEEM. Lógica pura: la usan el mapa (global NIVELES), tools/barrio.mjs y los tests.
(function (root) {
  const LISTA = [
    { t: 1, nombre: 'Tope de gama', plural: 'Tope de gama' },
    { t: 2, nombre: 'Muy caro', plural: 'Muy caros' },
    { t: 3, nombre: 'Caro', plural: 'Caros' },
    { t: 4, nombre: 'Medio', plural: 'Medios' },
    { t: 5, nombre: 'Accesible', plural: 'Accesibles' }
  ];
  // Categoría combinada del IEEM (precio de la vivienda A/B/C × precio por m² 1/2/3) → nivel.
  const POR_CATEGORIA = { A1: 1, A2: 1, A3: 2, B1: 2, B2: 3, B3: 3, C1: 4, C2: 4, C3: 5 };

  // Un booleano no es un nivel: `true` en agregados es solo la marca (y Number(true) daría 1).
  const valido = (t) => (typeof t !== 'boolean' && Number.isInteger(Number(t)) && Number(t) >= 1 && Number(t) <= 5 ? Number(t) : null);
  const nombre = (t) => (LISTA.find((n) => n.t === Number(t)) || {}).nombre || null;
  const nivelDeCategoria = (cat) => POR_CATEGORIA[String(cat || '').toUpperCase()] || null;
  const nivelIndice = (barrio, zonas) => valido((((zonas && zonas.indice) || {})[barrio] || {}).t);

  /** El nivel que vale: el que puso el usuario (niveles, o el de agregados hasta la 0.3.0) y si no, el del índice. */
  function nivelEfectivo(barrio, zonas, marcados) {
    const m = marcados || {};
    return valido((m.niveles || {})[barrio]) || valido((m.agregados || {})[barrio]) || nivelIndice(barrio, zonas);
  }

  const cambiadoPorUsuario = (barrio, zonas, marcados) => nivelEfectivo(barrio, zonas, marcados) !== nivelIndice(barrio, zonas);

  /** ¿Hay algo distinto de fábrica? (barrios agregados, quitados o niveles cambiados) */
  function hayCambios(marcados) {
    const m = marcados || {};
    return Object.keys(m.agregados || {}).length > 0 || (m.quitados || []).length > 0 || Object.keys(m.niveles || {}).length > 0;
  }

  // Cambios del usuario: cada uno devuelve un marcados nuevo, sin tocar el que recibe.
  const copia = (marcados) => {
    const m = marcados || {};
    return { agregados: { ...m.agregados }, quitados: [...(m.quitados || [])], niveles: { ...m.niveles } };
  };
  // La marca de la 0.3.0 llevaba el nivel adentro: al tocarle el nivel pasa a ser solo la marca.
  const soloMarca = (m, barrio) => { if (m.agregados[barrio]) m.agregados[barrio] = true; };

  /** Marca un barrio. No guarda nivel: sigue al del índice (o al que el usuario ya le había puesto). */
  function marcar(marcados, barrio) {
    const m = copia(marcados);
    m.agregados[barrio] = true;
    m.quitados = m.quitados.filter((k) => k !== barrio);
    return m;
  }
  /** Elige el nivel de un barrio. Si es el del índice, no queda guardado como cambio. */
  function ponerNivel(marcados, barrio, t, zonas) {
    const m = copia(marcados);
    if (valido(t) === nivelIndice(barrio, zonas)) delete m.niveles[barrio]; else m.niveles[barrio] = valido(t);
    soloMarca(m, barrio);
    return m;
  }
  function volverAlIndice(marcados, barrio) {
    const m = copia(marcados);
    delete m.niveles[barrio];
    soloMarca(m, barrio);
    return m;
  }

  const NIVELES = { LISTA, nombre, nivelDeCategoria, nivelIndice, nivelEfectivo, cambiadoPorUsuario, hayCambios, copia, marcar, ponerNivel, volverAlIndice };
  if (typeof module !== 'undefined' && module.exports) module.exports = NIVELES;
  else root.NIVELES = NIVELES;
})(typeof window !== 'undefined' ? window : globalThis);
