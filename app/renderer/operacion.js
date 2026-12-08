// Selector Venta · Alquiler · Ambos: los pedidos que la app deja escritos en la terminal (piden todo tipo de
// propiedades de cualquier precio, con la operación elegida) y qué pines se ven. Lógica pura: la usan el mapa
// (global OPERACION) y los tests.
(function (root) {
  const OPCIONES = ['venta', 'alquiler', 'ambos'];
  const normalizar = (op) => (OPCIONES.includes(op) ? op : 'venta');
  /** La opción a la que se pasa con una flecha (da la vuelta), o null si la tecla no es una flecha. */
  function conFlecha(op, tecla) {
    const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[tecla];
    if (!paso) return null;
    return OPCIONES[(OPCIONES.indexOf(normalizar(op)) + paso + OPCIONES.length) % OPCIONES.length];
  }
  const TEXTO = { venta: 'en venta', alquiler: 'en alquiler', ambos: 'en venta y en alquiler' };
  const texto = (op) => TEXTO[normalizar(op)];
  const paginas = (urls) => (urls && urls.length ? ` Revisá también estas páginas: ${urls.join(' , ')} .` : '');
  const TODO = 'de todo tipo (casas, apartamentos de 1 dormitorio o más, terrenos y proyectos; sin monoambientes) y de cualquier precio, sin filtrar por gama aunque el barrio sea caro';
  // Lo que ya trae el barrido no hace falta buscarlo.
  const CUBIERTO = ' InfoCasas ya lo trae "Actualizar avisos": buscá en Gallito, webs de inmobiliarias y proyectos, y no repitas lo que ya está en el mapa.';

  /** cubierto: el barrio está marcado, así que el barrido ya trae lo de InfoCasas. */
  const pedidoBarrio = (nombre, op, urls, cubierto) =>
    `Buscá propiedades ${texto(op)} en ${nombre} o muy cerca: ${TODO}.${cubierto ? CUBIERTO : ''} Poneme pines con la ubicación más exacta que consigas y el link a cada publicación.${paginas(urls)} `;
  const pedidoMarcados = (partes, op, urls) =>
    `Buscá propiedades ${texto(op)} en todos los barrios marcados del mapa: ${partes}. ${TODO[0].toUpperCase()}${TODO.slice(1)}.${CUBIERTO} Con la ubicación más exacta que consigas y el link a cada publicación.${paginas(urls)} `;
  const pedidoPunto = (lat, lon, op, urls) =>
    `Buscá propiedades ${texto(op)} cerca de ${lat.toFixed(5)}, ${lon.toFixed(5)} (radio de unos 800 m), de todo tipo (sin monoambientes) y de cualquier precio, y poneme pines. No repitas lo que ya está en el mapa.${paginas(urls)} `;

  /** Un pin sin operación (o con una rara) cuenta como venta. */
  const operacionDe = (pin) => (pin && pin.operacion === 'alquiler' ? 'alquiler' : 'venta');
  const pinVisible = (pin, op) => normalizar(op) === 'ambos' || operacionDe(pin) === normalizar(op);
  const ocultos = (pins, op) => (pins || []).filter((p) => !pinVisible(p, op));

  /** Ids de los pines visibles con un cambio de precio sin ver: lo que marca "Entendido" (nunca los ocultos). */
  const cambiosSinVer = (pins, op) => (pins || []).filter((p) => pinVisible(p, op) && p.cambio_precio && !p.cambio_precio.visto).map((p) => p.id);

  const OPERACION = { OPCIONES, normalizar, conFlecha, texto, pedidoBarrio, pedidoMarcados, pedidoPunto, operacionDe, pinVisible, ocultos, cambiosSinVer };
  if (typeof module !== 'undefined' && module.exports) module.exports = OPERACION;
  else root.OPERACION = OPERACION;
})(typeof window !== 'undefined' ? window : globalThis);
