// La capa de pines del mapa: solo dibuja lo que está en la vista, agrupado según el zoom (GRUPOS). Los pines y
// grupos que no cambian al mover el mapa se conservan, para que no parpadeen ni se cierre el globo abierto.
window.CAPA_PINES = {
  crear(map, { icono, titulo, html, htmlGrupo, marcaGrupo }) {
    const QUIETO = matchMedia('(prefers-reduced-motion: reduce)'); // con duration 0 Leaflet usa la duración por defecto
    const RADIO = 38;
    const ZOOM_MAX = map.getMaxZoom();
    const capa = L.layerGroup();
    const dibujados = new Map(); // clave → marcador
    let pins = new Map();
    let ix = GRUPOS.indice([]);
    let resaltados = new Set();
    let suelto = null; // el globo abierto que no es de un marcador (la lista de un punto): { globo, ids }

    const cantidad = (n) => (n < 1000 ? String(n) : (n / 1000).toLocaleString('es-UY', { maximumFractionDigits: n < 10000 ? 1 : 0 }) + 'k');
    const lado = (n) => Math.round(Math.min(54, 28 + Math.log2(n) * 3));

    function marcadorPin(p) {
      const m = L.marker([+p.lat, +p.lon], { icon: icono(p), title: titulo(p) });
      m.bindPopup(() => html(p), { minWidth: 240, maxWidth: 320 });
      m.ids = [p.id];
      return m;
    }
    function marcadorGrupo(g) {
      const d = lado(g.n);
      const m = L.marker([g.lat, g.lon], {
        icon: L.divIcon({ className: 'grupo-wrap', iconSize: [d, d], html: `<div class="grupo${marcaGrupo(g.ids.map((id) => pins.get(id))) ? ' marca' : ''}">${cantidad(g.n)}</div>` }),
        title: `${g.n.toLocaleString('es-UY')} publicaciones`, zIndexOffset: 500
      });
      m.ids = g.ids;
      m.on('click', () => tocarGrupo(g));
      return m;
    }
    function tocarGrupo(g) {
      const z = map.getZoom();
      if (g.mismoPunto || z >= ZOOM_MAX) return listar(g);
      const caja = L.latLngBounds(g.caja);
      const destino = Math.min(ZOOM_MAX, Math.max(z + 1, Math.min(map.getBoundsZoom(caja, false, [60, 60]), z + 5)));
      map.flyTo(caja.getCenter(), destino, { animate: !QUIETO.matches, duration: 0.6 });
    }
    function listar(g) {
      abrirSuelto(L.popup({ minWidth: 260, maxWidth: 340, className: 'pop-grupo' }).setLatLng([g.lat, g.lon]).setContent(htmlGrupo(g.ids.map((id) => pins.get(id)).filter(Boolean))), g.ids);
    }

    function abrirSuelto(globo, ids) { suelto = { globo, ids }; globo.openOn(map); }

    function refrescar() {
      if (!map.hasLayer(capa)) return;
      const b = map.getBounds().pad(0.15);
      const grupos = GRUPOS.agrupar(ix, { zoom: map.getZoom(), radio: RADIO, oeste: b.getWest(), este: b.getEast(), sur: b.getSouth(), norte: b.getNorth() });
      const vistos = new Set();
      for (const g of grupos) {
        const k = g.n === 1 ? `p${g.ids[0]}` : `g${g.ids[0]}|${g.n}|${g.lat.toFixed(6)}|${g.lon.toFixed(6)}`;
        vistos.add(k);
        const ya = dibujados.get(k);
        if (ya) {
          if (ya.ids.every((id, i) => id === g.ids[i])) continue;
          ya.remove(); capa.removeLayer(ya); // el mismo círculo con otros pines adentro
        }
        const m = g.n === 1 ? marcadorPin(pins.get(g.ids[0])) : marcadorGrupo(g);
        dibujados.set(k, m);
        m.addTo(capa);
      }
      for (const [k, m] of dibujados) if (!vistos.has(k)) { m.remove(); capa.removeLayer(m); dibujados.delete(k); }
      pintarResaltados();
    }
    function pintarResaltados() {
      for (const m of dibujados.values()) m.getElement()?.classList.toggle('hit', resaltados.size > 0 && m.ids.some((id) => resaltados.has(id)));
    }

    /** Cambia los pines que se ven. Si cambiaron los datos de los dibujados, los rehace. */
    function poner(lista) {
      pins = new Map(lista.map((p) => [p.id, p]));
      ix = GRUPOS.indice(lista);
      const abierto = [...dibujados.values()].find((m) => m.isPopupOpen());
      const idAbierto = abierto && abierto.ids.length === 1 ? abierto.ids[0] : null;
      for (const m of dibujados.values()) { m.remove(); capa.removeLayer(m); }
      dibujados.clear();
      refrescar();
      // El globo que estaba abierto se reabre con los datos nuevos (por ejemplo, después de "Entendido").
      if (idAbierto && pins.has(idAbierto)) dibujados.get(`p${idAbierto}`)?.openPopup();
    }

    /** Los mismos pines con otro filtro: lo que sigue igual no se redibuja (se usa mientras se arrastra la barra). */
    function filtrar(lista) {
      pins = new Map(lista.map((p) => [p.id, p]));
      ix = GRUPOS.indice(lista);
      if (suelto && !suelto.ids.every((id) => pins.has(id))) { map.closePopup(suelto.globo); suelto = null; }
      refrescar();
    }

    /** Va hasta un pin y abre su globo, aunque siga agrupado con otros. */
    function abrir(id) {
      const p = pins.get(id);
      if (!p) return;
      const ll = [+p.lat, +p.lon];
      const mostrar = () => {
        const m = dibujados.get(`p${id}`);
        if (m) m.openPopup();
        else abrirSuelto(L.popup({ minWidth: 240, maxWidth: 320 }).setLatLng(ll).setContent(html(p)), [id]);
      };
      const zoom = Math.max(map.getZoom(), 17);
      if (map.getZoom() === zoom && map.getCenter().distanceTo(ll) < 1) return mostrar();
      map.once('moveend', mostrar);
      map.flyTo(ll, zoom, { animate: !QUIETO.matches, duration: 0.7 });
    }

    function resaltar(ids, ms) {
      resaltados = new Set(ids);
      pintarResaltados();
      setTimeout(() => { resaltados = new Set(); pintarResaltados(); }, ms);
    }

    map.on('moveend', refrescar);
    return { capa, poner, filtrar, refrescar, abrir, resaltar, pin: (id) => pins.get(id) };
  }
};
