// Mapa: barrios INE de Montevideo y zonas de Maldonado por nivel de precio, barrios privados y semiprivados (OSM) y los pines que
// van dejando el barrido y Claude en data/pins.json, agrupados según el zoom (capa-pines.js). Los barrios marcados se agregan y se quitan desde la ficha de cada uno
// (data/barrios-marcados.json, sobre los de data/zonas.json) y las páginas extra para buscar están en
// data/fuentes.json (pestaña Páginas). El pie muestra la versión y el aviso de app-versions.
(async () => {
  const D = await window.api.getData();
  document.title = `${D.nombre || 'AlphaHouse'} ${D.version}`;
  const Z = D.zonas;
  const S = Z.fuentes || {};
  const PRIV = Z.privados || { detalle: {} };
  // Niveles 1 a 5 (app/niveles.js): el de cada barrio sale del índice de zonas.json o de lo que eligió el usuario.
  const NV = window.NIVELES;
  const TIER = { g: 'Privados de Canelones y semiprivados de Montevideo', 'g-ma': 'Privados de Maldonado', 0: 'Sin nivel' };
  const PRIV_MA = Z.privados_ma || { detalle: {} };
  const REGIONES = { montevideo: 'Montevideo', maldonado: 'Maldonado' };
  NV.LISTA.forEach((n) => { TIER[n.t] = n.nombre; });
  const MES = { '01': 'ene.', '02': 'feb.', '03': 'mar.', '04': 'abr.', '05': 'may.', '06': 'jun.', '07': 'jul.', '08': 'ago.', '09': 'set.', '10': 'oct.', '11': 'nov.', '12': 'dic.' };
  const TIPOS = { casa: 'Casa', apartamento: 'Apartamento', proyecto: 'Proyecto', terreno: 'Terreno', otro: 'Otro' };
  const PREC = { exacta: 'Ubicación exacta', calle: 'Ubicación por calle o esquina', aproximada: 'Ubicación aproximada' };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  // Sin \b: en JavaScript no trata la ñ ni las tildes como letras ("BaÑAdos").
  const nice = (n) => n.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, c) => a + c.toUpperCase())
    .replace(/ (De|Del|La|Las|Los|Y)(?= )/g, (m) => m.toLowerCase()).replace('Pque', 'Parque');
  const money = (p) => {
    if (p.precio == null || p.precio === '') return 'Consultar';
    const n = Number(p.precio);
    if (!isFinite(n)) return esc(p.precio);
    return (p.moneda === 'UYU' ? '$ ' : 'USD ') + n.toLocaleString('es-UY') + (p.operacion === 'alquiler' ? '/mes' : '');
  };
  const lista = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} y ${a[a.length - 1]}` : a[0] || '');
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Estado del usuario: barrios agregados o quitados, y páginas extra.
  let M = D.marcados || { agregados: {}, quitados: [], niveles: {} };
  let F = D.fuentes || [];
  // Selector Venta · Alquiler · Ambos (operacion.js): qué piden los botones de búsqueda y qué pines se ven.
  let operacion = 'venta';
  try { operacion = OPERACION.normalizar(localStorage.getItem('operacion')); } catch {}
  const urlsPaginas = () => F.map((f) => f.url);
  const INE = new Map(D.barrios.map((b) => [b.n, b])); // los del INE y las zonas de Maldonado ("MA/...")
  const nombreDe = (n) => INE.get(n)?.nombre || nice(n);
  const esMa = (n) => String(n).startsWith('MA/');
  // La región (Montevideo, con los privados de Canelones, o Maldonado): qué barrios se listan, qué encuadra "Ver todo",
  // qué recorre "Buscar en todos los marcados" y qué trae "Actualizar avisos". Los pines de las dos se ven siempre.
  let region = 'montevideo';
  try { if (REGIONES[localStorage.getItem('region')]) region = localStorage.getItem('region'); } catch {}
  const GATED = { montevideo: 'GATED', maldonado: 'GATED-MA' };
  const esGated = (k) => k === 'GATED' || k === 'GATED-MA';
  const regionDeClave = (k) => (k === 'GATED-MA' ? 'maldonado' : CLAVES.regionDe(k, D.privados));
  const privKey = CLAVES.clavePrivado;
  // Las zonas marcadas: de ellas depende qué pines del barrido se ven.
  let claves = CLAVES.clavesMarcadas({ zonas: Z, marcados: M, barrios: D.barrios, privados: D.privados });
  // Montevideo no habilita barrios cerrados: los suyos son semiprivados ("semi": true, calles públicas).
  const privTipo = (p) => (p.semi ? 'barrio semiprivado' : 'barrio privado');
  const privDepto = (p) => p.d || 'Canelones';
  const quitado = (k) => M.quitados.includes(k);
  const nivel = (n) => NV.nivelEfectivo(n, Z, M) || (esMa(n) ? 0 : 5);

  const map = L.map('map', { zoomSnap: 0.25, minZoom: 9, maxZoom: 19, attributionControl: true }).setView([-34.86, -56.08], 12);
  map.attributionControl.setPrefix(false);
  // Teselas de OpenStreetMap (el proceso principal les pone un User-Agent propio). El gris y el modo
  // oscuro salen de un filtro CSS sobre .leaflet-tile-pane, en style.css.
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });
  const tilesBox = document.getElementById('tiles');
  const setTiles = (on) => {
    if (on) tiles.addTo(map); else tiles.remove();
    map.getContainer().classList.toggle('tiles-on', on);
    try { localStorage.setItem('tiles', on ? '1' : '0'); } catch {}
  };
  try { if (localStorage.getItem('tiles') === '0') tilesBox.checked = false; } catch {}
  tilesBox.addEventListener('change', () => setTiles(tilesBox.checked));
  setTiles(tilesBox.checked);

  // Orden de dibujo: contexto, barrios sin marcar y después los marcados (encima).
  D.contexto.forEach((c) => L.geoJSON(c.g, { interactive: false, style: { className: 'ctx' } }).addTo(map));
  const plain = L.layerGroup().addTo(map);
  // Los privados van en su propio panel, arriba de los barrios INE: los semiprivados caen adentro de uno, y si ese
  // está marcado (o se vuelve a tildar su capa) quedarían tapados y sin poder tocarse.
  map.createPane('privados').style.zIndex = 410;
  const groups = { 0: L.layerGroup().addTo(map), 1: L.layerGroup().addTo(map), 2: L.layerGroup().addTo(map), 3: L.layerGroup().addTo(map), 4: L.layerGroup().addTo(map), 5: L.layerGroup().addTo(map), g: L.layerGroup().addTo(map), pins: null };

  // El panel flotante tapa la franja derecha del mapa: al encuadrar se le deja lugar (salvo que esté
  // plegado o que el mapa sea tan angosto que no quede espacio).
  const encuadre = (p, extra = {}) => {
    const el = document.getElementById('panel');
    let w = el && !el.classList.contains('folded') ? el.offsetWidth + 12 : 0;
    if (map.getSize().x - w < 320) w = 0;
    const barra = document.getElementById('barraprecio').offsetHeight + 26; // la de precio, abajo
    return { paddingTopLeft: [p, p], paddingBottomRight: [p + w, p + barra], ...extra };
  };

  // Los globos también: se abren corridos para que no los tape el panel.
  Object.defineProperty(L.Popup.prototype.options, 'autoPanPaddingBottomRight', { configurable: true, get: () => L.point(encuadre(10).paddingBottomRight) });

  // ---------- barrios marcados ----------
  let INFO = {};
  let current = null; // { nombre, tipo, key }
  let all = L.featureGroup();
  const capaPlana = new Map(); // barrio INE o "privado:…" sin marcar → su capa
  const capaPriv = new Map(); // "privado:…" marcado → su capa
  const list = document.getElementById('list');
  const info = document.getElementById('info');

  function buildInfo() {
    const out = {};
    for (const [n, z] of Object.entries(Z.barrios || {})) if (INE.has(n) && !quitado(n)) out[n] = { ...z, t: nivel(n), s: z.s || [] };
    for (const n of Object.keys(M.agregados || {})) {
      if (INE.has(n) && !out[n]) out[n] = { t: nivel(n), name: nombreDe(n), txt: '', s: [], propio: true };
    }
    out.GATED = { t: 'g', name: 'Barrios privados', fig: PRIV.fig, txt: PRIV.txt, s: PRIV.s || [] };
    out['GATED-MA'] = { t: 'g', name: 'Barrios privados', txt: PRIV_MA.txt || '', s: PRIV_MA.s || [] };
    return out;
  }

  function build() {
    INFO = buildInfo();
    claves = CLAVES.clavesMarcadas({ zonas: Z, marcados: M, barrios: D.barrios, privados: D.privados });
    plain.clearLayers();
    capaPlana.clear(); capaPriv.clear();
    Object.keys(groups).forEach((k) => k !== 'pins' && groups[k].clearLayers());
    // Barrios sin marcar: se pueden tocar para ver su ficha, buscar o marcarlos.
    D.barrios.forEach((b) => {
      if (INFO[b.n]) return;
      const lyr = L.geoJSON(b.g, { style: { className: 'bb' + (esMa(b.n) ? ' bbm' : '') + (b.aprox ? ' apx' : '') } });
      lyr.bindTooltip(esc(`${nombreDe(b.n)} · ${TIER[nivel(b.n)]}`), { sticky: true, className: 'tt' });
      lyr.on('click', (e) => fichaLibre(b.n, e.latlng));
      lyr.addTo(plain);
      capaPlana.set(b.n, lyr);
    });
    // Barrios privados: los quitados quedan como contorno punteado, para poder volver a marcarlos.
    const gated = { montevideo: L.featureGroup(), maldonado: L.featureGroup() };
    D.privados.forEach((p, idx) => {
      const key = privKey(p, idx), reg = regionDeClave(key);
      const sub = { ...p, key, nm: p.n || 'Barrio privado sin nombre en OSM' };
      if (quitado(key)) {
        const l = L.geoJSON(p.g, { pane: 'privados', style: { className: 'gx' } }).addTo(plain);
        l.bindTooltip(esc(sub.nm), { sticky: true, className: 'tt' });
        l.on('click', (e) => { L.DomEvent.stopPropagation(e); fichaPrivadoQuitado(sub, l); });
        capaPlana.set(key, l);
        return;
      }
      const l = L.geoJSON(p.g, { pane: 'privados', style: { className: p.k === 'g' ? 'gt' : 'gu' } }).addTo(groups.g);
      if (p.n) l.bindTooltip(esc(p.n), { permanent: true, direction: 'center', className: 'lab gl' });
      else l.bindTooltip(esc(sub.nm), { sticky: true, className: 'tt' });
      l.on('click', (e) => { L.DomEvent.stopPropagation(e); select(GATED[reg], { ...sub, l }); });
      gated[reg].addLayer(l);
      capaPriv.set(key, l);
    });
    for (const r of Object.keys(gated)) if (gated[r].getLayers().length) INFO[GATED[r]].layer = gated[r]; else delete INFO[GATED[r]];
    // Barrios marcados, con el mismo contorno y estilo por nivel.
    D.barrios.forEach((b) => {
      const i = INFO[b.n];
      if (!i) return;
      const lyr = L.geoJSON(b.g, { style: { className: 'hb t' + i.t + (b.aprox ? ' apx' : '') } });
      i.layer = lyr;
      lyr.on('click', () => select(b.n));
      lyr.bindTooltip(esc(i.name), { permanent: true, direction: 'center', className: 'lab' });
      lyr.addTo(groups[i.t]);
    });
    (Z.microzonas || []).forEach(([n, la, lo]) => L.circleMarker([la, lo], { radius: 5, className: 'mz' })
      .bindTooltip(esc(n), { permanent: true, direction: 'right', offset: [6, 0], className: 'lab mzl' }).addTo(groups[1]));

    document.getElementById('restablecer').hidden = !NV.hayCambios(M);
    document.getElementById('tog0').hidden = !Object.values(INFO).some((i) => i.t === 0);
    listarRegion();
    zc();
  }

  // Los barrios marcados de la región elegida (sin contar los privados sueltos, que van juntos en su botón).
  const clavesRegion = () => Object.keys(INFO).filter((k) => regionDeClave(k) === region);
  function listarRegion() {
    const keys = clavesRegion();
    list.innerHTML = keys.map((k) => `<button type="button" data-k="${esc(k)}" data-t="${esc(INFO[k].t)}">${esc(INFO[k].name)}</button>`).join('') || '<p class="empty">No hay barrios marcados acá: tocá uno en el mapa y marcalo.</p>';
    all = L.featureGroup(keys.map((k) => INFO[k].layer).filter(Boolean));
    document.getElementById('buscartodos').disabled = !keys.length;
    if (current) markChip(String(current.key).startsWith('privado:') ? GATED[region] : current.key);
  }
  const selReg = document.getElementById('region');
  function pintarRegion() {
    selReg.querySelectorAll('[data-region]').forEach((b) => { const si = b.dataset.region === region; b.setAttribute('aria-checked', String(si)); b.tabIndex = si ? 0 : -1; });
    document.getElementById('actualizar').textContent = `Actualizar avisos de ${REGIONES[region]}`;
  }
  function ponerRegion(r, volar) {
    if (!REGIONES[r] || r === region) return;
    region = r;
    try { localStorage.setItem('region', region); } catch {}
    pintarRegion(); listarRegion(); renderBarrido();
    if (volar) { clearSel(); idle(); home(); } else pushState();
  }
  selReg.addEventListener('click', (e) => { const b = e.target.closest('[data-region]'); if (b) ponerRegion(b.dataset.region, true); });
  selReg.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !/^Arrow/.test(e.key)) return;
    e.preventDefault();
    ponerRegion(region === 'montevideo' ? 'maldonado' : 'montevideo', true);
    selReg.querySelector(`[data-region="${region}"]`).focus();
  });

  // Si en la región no hay nada marcado, se encuadran todos sus barrios.
  const home = () => {
    let b = all.getBounds();
    if (!b.isValid()) b = L.featureGroup(D.barrios.filter((x) => regionDeClave(x.n) === region).map((x) => capaPlana.get(x.n)).filter(Boolean)).getBounds();
    if (b.isValid()) map.fitBounds(b, encuadre(24));
  };
  const zc = () => { const c = map.getContainer().classList; c.toggle('z13', map.getZoom() >= 13); c.toggle('z14', map.getZoom() >= 14); };
  map.on('zoomend', zc);

  // ---------- fichas ----------
  const srcLinks = (ks) => ks.filter((k) => S[k]).map((k) => `<a href="${esc(safeUrl(S[k][1]))}" target="_blank">${esc(S[k][0])}</a>`).join(' · ');
  // Solo lo marcado se barre: los botones de actualizar no están en las fichas de lo que no está marcado.
  const barrerBtn = (key, label) => `<button type="button" class="ghost" data-barrer="${esc(key)}"${barrido.en_curso ? ' disabled' : ''}>Actualizar avisos de ${esc(label)}</button>`;
  const askBtn = (label) => `<button type="button" class="ask" data-ask="1">Pedirle a Claude que busque en ${esc(label)}</button>`;
  const quitarBtn = (key) => `<button type="button" class="ghost" data-quitar="${esc(key)}">Quitar de los marcados</button>`;
  // Los cinco niveles como botones, con el que vale destacado; elegir otro lo guarda como cambio del usuario.
  const nivelesBtns = (n) => {
    const actual = nivel(n);
    return `<div class="marcar"><span>Nivel</span>${NV.LISTA.map((x) => `<button type="button" class="ghost t${x.t}${x.t === actual ? ' on' : ''}" data-nivel="${esc(n)}" data-t="${x.t}" aria-pressed="${x.t === actual}">${esc(x.nombre)}</button>`).join('')}</div>`;
  };
  const propioTxt = (n) => (NV.cambiadoPorUsuario(n, Z, M)
    ? `<p class="propio">Nivel cambiado por vos (el índice dice ${esc(TIER[NV.nivelIndice(n, Z)] || 'sin dato')}). <button type="button" class="link" data-nivel-indice="${esc(n)}">Volver al del índice</button></p>`
    : '');
  // Lo que dice el IEEM del barrio: categoría, precio ofrecido y USD/m², con el mes del dato y el link.
  function ieemLinea(n) {
    const e = (Z.indice || {})[n];
    if (!e) return '';
    const partes = [e.ieem ? `Categoría ${e.ieem}` : '', e.precio ? `USD ${e.precio.toLocaleString('es-UY')}` : '', e.m2 ? `USD ${e.m2.toLocaleString('es-UY')}/m²` : ''].filter(Boolean).map(esc);
    const [y, mm] = String(e.mes || '').split('-');
    if (e.n) partes.push(`${e.n.toLocaleString('es-UY')} avisos`);
    if (e.f && S[e.f]) partes.push(`<a href="${esc(safeUrl(S[e.f][1]))}" target="_blank">${e.n ? 'InfoCasas' : 'IEEM'}${mm ? ', ' + MES[mm] + ' ' + y : ''}</a>`);
    if (e.n) partes[0] += ' en la escala de Maldonado';
    return `<p class="ieem">${partes.join(' · ')}${e.nota ? ` <span class="src">${esc(e.nota)}</span>` : ''}</p>`;
  }
  /** De dónde sale el contorno de una zona de Maldonado. */
  function contornoTxt(n) {
    const b = INE.get(n);
    if (!b?.aprox) return '';
    return `<p class="src">${b.puntos ? `Contorno aproximado: no hay un límite publicado, así que sale de dónde caen ${b.puntos} avisos (coinciden en ${b.coincide} %).` : 'Contorno aproximado: es lo que queda de la ciudad sin un barrio que se pueda reconocer por los avisos.'}</p>`;
  }
  const deptoTxt = (n) => (esMa(n) ? ' · Maldonado' : '');
  const fly = (b, mz) => map.flyToBounds(b, encuadre(60, { maxZoom: mz, animate: !reduced, duration: 0.8 }));

  function idle() {
    current = null;
    info.innerHTML = '<p class="src">Tocá un barrio para ver su ficha. Desde ahí podés pedirle a Claude que busque, sumarlo a los marcados o sacarlo y cambiarle el nivel. Los marcados son los que recorre "Buscar en todos los marcados".</p>';
    pushState();
  }
  function clearSel() { document.querySelectorAll('#map path.sel').forEach((p) => p.classList.remove('sel')); }
  const highlight = (lyr) => lyr.eachLayer((l) => (l.eachLayer ? l.eachLayer((x) => x.getElement()?.classList.add('sel')) : l.getElement()?.classList.add('sel')));
  const markChip = (k) => list.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));

  function select(k, sub) {
    clearSel();
    const i = INFO[k];
    if (!i) return idle();
    ponerRegion(regionDeClave(k));
    markChip(k);
    if (sub) {
      const d = (PRIV.detalle || {})[sub.n] || (PRIV_MA.detalle || {})[sub.n];
      current = { nombre: sub.nm, tipo: `${privTipo(sub)} (${privDepto(sub)})`, key: sub.key };
      info.innerHTML = `<h3>${esc(sub.nm)}</h3><p class="tier">${sub.semi ? 'Barrio semiprivado' : 'Barrio privado'} · ${esc(privDepto(sub))}</p><div class="fig">≈ ${esc(sub.ha)} ha</div><p>${d ? esc(d[0]) + ' ' : ''}${sub.n ? '' : 'OSM lo marca como barrio cerrado pero sin nombre. '}Superficie medida sobre el polígono de OpenStreetMap.</p><p class="src">Fuente: ${srcLinks([...(d ? d[1] : []), 'osm'])}</p><div class="botones">${sub.n ? barrerBtn(sub.key, sub.n) + askBtn(sub.n) : ''}${quitarBtn(sub.key)}</div>`;
      highlight(sub.l);
      fly(sub.l.getBounds(), 16);
    } else {
      const gated = esGated(k);
      current = { nombre: k === 'GATED' ? 'los barrios privados de Canelones y los semiprivados de Montevideo' : gated ? 'los barrios privados de Maldonado' : i.name, tipo: gated ? 'barrios privados' : esMa(k) ? 'barrio (Maldonado)' : 'barrio', key: k };
      highlight(i.layer);
      info.innerHTML = gated
        ? `<h3>${esc(i.name)}</h3><p class="tier">${esc(TIER[k === 'GATED' ? 'g' : 'g-ma'])}</p>${i.fig ? `<div class="fig">${esc(i.fig)}</div>` : ''}<p>${esc(i.txt)}</p>${i.s.length ? `<p class="src">Fuente: ${srcLinks(i.s)}</p>` : ''}<div class="botones">${barrerBtn('GATED:' + regionDeClave(k), 'los privados')}${askBtn(current.nombre)}</div>`
        : `<h3>${esc(i.name)}</h3><p class="tier">${esc(TIER[i.t])}${deptoTxt(k)}${i.propio ? ' · agregado por vos' : ''}</p>${propioTxt(k)}${ieemLinea(k)}${i.txt ? `<p>${esc(i.txt)}</p>` : ''}${contornoTxt(k)}${i.s.length ? `<p class="src">Fuente: ${srcLinks(i.s)}</p>` : ''}<div class="botones">${barrerBtn(k, i.name)}${askBtn(current.nombre)}${quitarBtn(k)}</div>${nivelesBtns(k)}`;
      fly(i.layer.getBounds(), 14.5);
    }
    pushState();
  }

  // Barrio INE sin marcar (nunca lo estuvo, o lo sacaste).
  function fichaLibre(n, latlng) {
    const name = nombreDe(n);
    ponerRegion(regionDeClave(n));
    current = { nombre: name, tipo: esMa(n) ? 'barrio (Maldonado)' : 'barrio', key: n };
    clearSel(); markChip(null);
    const z = (Z.barrios || {})[n];
    const marcar = z
      ? `<button type="button" class="ghost" data-restaurar="${esc(n)}">Volver a marcarlo</button>`
      : `<button type="button" class="ghost" data-marcar="${esc(n)}">Marcar</button>`;
    info.innerHTML = `<h3>${esc(name)}</h3><p class="tier">${esc(TIER[nivel(n)])}${deptoTxt(n)} · ${z ? 'lo sacaste de los barrios marcados' : 'fuera de los barrios marcados'}</p>${propioTxt(n)}${ieemLinea(n)}${contornoTxt(n)}<div class="botones">${askBtn(name)}${marcar}</div>${nivelesBtns(n)}`;
    const lyr = capaPlana.get(n);
    if (lyr) highlight(lyr);
    pushState(latlng);
  }

  function fichaPrivadoQuitado(sub, l) {
    ponerRegion(regionDeClave(sub.key));
    current = { nombre: sub.nm, tipo: `${privTipo(sub)} (${privDepto(sub)})`, key: sub.key };
    clearSel(); markChip(null);
    info.innerHTML = `<h3>${esc(sub.nm)}</h3><p class="tier">${sub.semi ? 'Barrio semiprivado' : 'Barrio privado'} · lo sacaste de los marcados</p><div class="botones">${sub.n ? askBtn(sub.n) : ''}<button type="button" class="ghost" data-restaurar="${esc(sub.key)}">Volver a marcarlo</button></div>`;
    if (l) highlight(l);
    pushState();
  }

  async function guardar(next) {
    M = await window.api.setMarcados(next);
    build();
    renderPins();
  }
  const clon = () => NV.copia(M);
  // Después de un cambio se muestra la ficha de lo que se tocó, para poder deshacerlo ahí mismo.
  function mostrar(key) {
    if (key.startsWith('privado:')) {
      const p = D.privados.find((x, i) => privKey(x, i) === key);
      if (!p) return idle();
      const sub = { ...p, key, nm: p.n || 'Barrio privado sin nombre en OSM' };
      if (quitado(key)) return fichaPrivadoQuitado(sub, capaPlana.get(key));
      const l = capaPriv.get(key);
      return l ? select(GATED[regionDeClave(key)], { ...sub, l }) : idle();
    }
    if (INFO[key]) return select(key);
    if (INE.has(key)) return fichaLibre(key);
    return idle();
  }

  info.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t || !current) return;
    if (t.dataset.ask) {
      // Con el tipo y el departamento: "Los Olivos" solo se confunde con Los Olivos de los Horneros.
      const donde = String(current.key).startsWith('privado:') ? `${current.nombre}, ${current.tipo}` : esMa(current.key) ? `${current.nombre}, Maldonado` : current.nombre;
      window.TERM.paste(OPERACION.pedidoBarrio(donde, operacion, urlsPaginas(), esGated(current.key) || claves.has(current.key)));
    } else if (t.dataset.barrer) {
      actualizar(t.dataset.barrer);
      document.querySelector('.tab[data-tab="pines"]').click();
    } else if (t.dataset.quitar) {
      const key = t.dataset.quitar, next = clon();
      if (next.agregados[key]) delete next.agregados[key]; else if (!next.quitados.includes(key)) next.quitados.push(key);
      await guardar(next); mostrar(key);
    } else if (t.dataset.marcar) {
      const key = t.dataset.marcar;
      await guardar(NV.marcar(M, key)); mostrar(key);
    } else if (t.dataset.nivel) {
      const key = t.dataset.nivel, nuevo = Number(t.dataset.t);
      if (nuevo === nivel(key)) return;
      await guardar(NV.ponerNivel(M, key, nuevo, Z)); mostrar(key);
    } else if (t.dataset.nivelIndice) {
      const key = t.dataset.nivelIndice;
      await guardar(NV.volverAlIndice(M, key)); mostrar(key);
    } else if (t.dataset.restaurar) {
      const key = t.dataset.restaurar, next = clon();
      next.quitados = next.quitados.filter((k) => k !== key);
      await guardar(next); mostrar(key);
    }
  });
  list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) select(b.dataset.k); });
  document.getElementById('reset').addEventListener('click', () => { home(); clearSel(); markChip(null); idle(); });
  // Restablecer borra todos los cambios del usuario: pide un segundo toque en el mismo botón.
  const rest = document.getElementById('restablecer');
  let restTimer = null;
  rest.addEventListener('click', async () => {
    if (!rest.classList.contains('confirmar')) {
      rest.classList.add('confirmar'); rest.textContent = '¿Seguro? Tocá de nuevo para volver a los de fábrica';
      restTimer = setTimeout(() => { rest.classList.remove('confirmar'); rest.textContent = 'Restablecer barrios y niveles'; }, 4000);
      return;
    }
    clearTimeout(restTimer);
    rest.classList.remove('confirmar'); rest.textContent = 'Restablecer barrios y niveles';
    await guardar({ agregados: {}, quitados: [], niveles: {} }); idle();
  });
  window.api.onMarcados((m) => {
    if (JSON.stringify(m) === JSON.stringify(M)) return;
    M = m; build(); renderPins();
    if (current && current.key && !esGated(current.key)) mostrar(current.key); else idle();
  });

  // ---------- buscar en todos los marcados ----------
  // Los de la región elegida.
  function marcadosAhora() {
    return {
      barrios: clavesRegion().filter((k) => !esGated(k)).map((k) => INFO[k].name),
      privados: D.privados.filter((p, i) => p.n && !quitado(privKey(p, i)) && regionDeClave(privKey(p, i)) === region).map((p) => p.n)
    };
  }
  document.getElementById('buscartodos').addEventListener('click', () => {
    const { barrios, privados: todos } = marcadosAhora();
    const semis = new Set(D.privados.filter((p) => p.semi).map((p) => p.n));
    const privados = todos.filter((n) => !semis.has(n)), semiprivados = todos.filter((n) => semis.has(n));
    const partes = [];
    const de = region === 'maldonado' ? ' de Maldonado' : '';
    if (barrios.length) partes.push(`los barrios${de} ${lista(barrios)}`);
    if (privados.length) partes.push(`los barrios privados${de} ${lista(privados)}`);
    if (semiprivados.length) partes.push(`los semiprivados de Montevideo ${lista(semiprivados)}`);
    if (!partes.length) return;
    window.TERM.paste(OPERACION.pedidoMarcados(partes.join(', y '), operacion, urlsPaginas()));
  });

  // ---------- panel ----------
  document.querySelectorAll('.tog input').forEach((c) => c.addEventListener('change', () => {
    const g = groups[c.dataset.k];
    c.checked ? g.addTo(map) : g.remove();
    if (c.dataset.k === 'pins' && c.checked) capaPines.refrescar();
  }));
  const panel = document.getElementById('panel');
  document.getElementById('fold').addEventListener('click', (e) => { panel.classList.toggle('folded'); e.currentTarget.textContent = panel.classList.contains('folded') ? '+' : '–'; });
  document.querySelectorAll('.tab[data-tab]').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab[data-tab]').forEach((x) => x.classList.toggle('on', x === t));
    for (const id of ['capas', 'pines', 'fuentes']) document.getElementById('tab-' + id).hidden = t.dataset.tab !== id;
    panel.classList.remove('folded'); document.getElementById('fold').textContent = '–';
  }));

  // Estado visible del mapa para que Claude entienda "acá", "esta zona" o "los marcados" (data/ui-state.json).
  function pushState(click) {
    const b = map.getBounds();
    window.api.uiState({
      seleccion: current ? { nombre: current.nombre, tipo: current.tipo } : null,
      vista: { sur: +b.getSouth().toFixed(5), oeste: +b.getWest().toFixed(5), norte: +b.getNorth().toFixed(5), este: +b.getEast().toFixed(5), zoom: map.getZoom() },
      ultimo_click: click ? { lat: +click.lat.toFixed(6), lon: +click.lng.toFixed(6) } : undefined,
      region,
      marcados: marcadosAhora(),
      paginas: urlsPaginas(),
      operacion
    });
  }
  map.on('moveend', () => pushState());
  map.on('contextmenu', (e) => {
    pushState(e.latlng);
    window.TERM.paste(OPERACION.pedidoPunto(e.latlng.lat, e.latlng.lng, operacion, urlsPaginas()));
  });

  // ---------- páginas extra ----------
  const fl = document.getElementById('fuentelist');
  const ferr = document.getElementById('fuenteerr');
  function renderFuentes() {
    document.getElementById('fuentecount').textContent = F.length;
    fl.innerHTML = F.length
      ? F.map((f, i) => `<div class="fuente"><button type="button" class="flink" data-open="${esc(f.url)}" title="Abrir ${esc(f.url)}"><b>${esc(f.nombre || host(f.url))}</b><small>${esc(f.url)}</small></button><button type="button" class="x" data-del-fuente="${i}" aria-label="Quitar ${esc(f.nombre || host(f.url))}" title="Quitar">×</button></div>`).join('')
      : '<p class="empty">Todavía no agregaste páginas. Claude busca igual en InfoCasas, Gallito y lo que encuentre en la web.</p>';
  }
  document.getElementById('fuenteform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const urlIn = document.getElementById('fuenteurl'), nomIn = document.getElementById('fuentenombre');
    let url = urlIn.value.trim();
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0; url = u.href; } catch { ferr.textContent = 'Esa dirección no parece una página web.'; return; }
    if (F.some((f) => f.url === url)) { ferr.textContent = 'Esa página ya está en la lista.'; return; }
    ferr.textContent = '';
    F = await window.api.setFuentes([...F, { url, nombre: nomIn.value.trim() }]);
    urlIn.value = ''; nomIn.value = '';
    renderFuentes(); pushState();
  });
  fl.addEventListener('click', async (e) => {
    const open = e.target.closest('[data-open]');
    if (open) return window.api.openExternal(open.dataset.open);
    const del = e.target.closest('[data-del-fuente]');
    if (del) { F = await window.api.setFuentes(F.filter((_, i) => i !== Number(del.dataset.delFuente))); renderFuentes(); pushState(); }
  });
  window.api.onFuentes((list) => { F = list; renderFuentes(); pushState(); });

  // ---------- pines ----------
  // Todo lo que se ve pasa por tres filtros: que su zona esté marcada (los del barrido), el selector de operación y los
  // filtros de la pestaña. Lo mismo para el mapa, la lista y los contadores.
  const TOPE_LISTA = 200;
  let pins = D.pins || [];
  let barrido = D.barrido || {};
  const color = (t) => `var(--p-${TIPOS[t] ? t : 'otro'})`;
  const activos = () => pins.filter((p) => AVISOS.activo(p) && FILTROS.enZona(p, claves));
  const fecha = (iso) => { const d = new Date(iso || ''); return isNaN(d) ? '' : d.toLocaleDateString('es-UY'); };
  const plata = (m, n) => (m === 'UYU' ? '$ ' : 'USD ') + Number(n).toLocaleString('es-UY');
  const variacion = (c) => (!c || c.moneda !== c.moneda_anterior || !c.anterior ? null : Math.round(((c.actual - c.anterior) / c.anterior) * 1000) / 10);
  const sinVer = (p) => !!(p.cambio_precio && !p.cambio_precio.visto);
  const conHistorial = (p) => (p.historial_precios || []).length > 1;
  /** De los que cambiaron de precio, cuántos están por debajo y cuántos por encima del primer precio. */
  function direcciones(pins) {
    const n = { bajaron: 0, subieron: 0 };
    for (const p of pins) { const d = FILTROS.direccion(p); if (d in n) n[d]++; }
    return n;
  }
  const sentido = (c) => { const v = variacion(c); return v == null ? 'mon' : v < 0 ? 'baja' : 'sube'; };
  const esAlquiler = (p) => OPERACION.operacionDe(p) === 'alquiler';
  const ctxFiltro = () => ({ operacion, cotizacion: barrido.cotizacion || null, corrida: (barrido.ultimo || {}).id });
  function cambioTxt(c) {
    const v = variacion(c);
    if (v == null) return `cambió de ${plata(c.moneda_anterior, c.anterior)} a ${plata(c.moneda, c.actual)}`;
    return `${v < 0 ? 'bajó' : 'subió'} ${Math.abs(v).toLocaleString('es-UY')} %`;
  }
  function etiqueta(p) {
    const c = p.cambio_precio;
    if (!c) return '';
    const v = variacion(c);
    const txt = v == null ? 'cambió' : `${v < 0 ? '↓' : '↑'} ${Math.abs(v).toLocaleString('es-UY')} %`;
    return `<em class="var ${sentido(c)}${sinVer(p) ? ' nuevo' : ''}" title="Antes ${esc(plata(c.moneda_anterior, c.anterior))} · ${esc(cambioTxt(c))} el ${esc(fecha(c.fecha))}">${esc(txt)}</em>`;
  }
  const precioTxt = (p) => `${p.precio_desde && p.precio != null ? 'desde ' : ''}${money(p)}`;
  function dormTxt(p) {
    const l = p.dormitorios_lista || [];
    if (l.length > 1) return `${l[0]} a ${l[l.length - 1]} dorm.`;
    return p.dormitorios != null ? `${p.dormitorios} dorm.` : '';
  }
  function popupHtml(p, volver) {
    const url = safeUrl(p.url);
    const c = p.cambio_precio;
    const meta = [TIPOS[p.tipo] || 'Propiedad', esAlquiler(p) ? 'Alquiler' : 'Venta', dormTxt(p), p.banos != null ? `${p.banos} ${p.banos === 1 ? 'baño' : 'baños'}` : '', p.m2 ? `${Number(p.m2).toLocaleString('es-UY')} m²` : '', p.cocheras ? `${p.cocheras} ${p.cocheras === 1 ? 'cochera' : 'cocheras'}` : ''].filter(Boolean).map(esc).join(' · ');
    const mas = [p.estado_inmueble, p.anio ? `año ${p.anio}` : '', p.gastos_comunes ? `gastos comunes ${plata(p.gastos_moneda || 'UYU', p.gastos_comunes)}` : ''].filter(Boolean).map(esc).join(' · ');
    const cambio = c ? `<div class="cambio ${sentido(c)}">Antes ${esc(plata(c.moneda_anterior, c.anterior))}: ${esc(cambioTxt(c))} el ${esc(fecha(c.fecha))}${sinVer(p) ? ` <button type="button" class="link" data-visto="${esc(p.id)}">Entendido</button>` : ''}</div>` : '';
    // Las fotos se cargan del sitio al abrir la ficha (no se guardan); tocarlas abre la publicación.
    const srcs = (Array.isArray(p.fotos) ? p.fotos : []).map(FOTOS.miniatura).filter(Boolean).slice(0, FOTOS.MAX);
    const fotos = srcs.length ? `<div class="fotos n${srcs.length}">${srcs.map((f) => `<button type="button" class="foto"${url ? ` data-url="${esc(url)}" title="Ver publicación"` : ''}><img src="${esc(f)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')}</div>` : '';
    const hist = conHistorial(p) ? `<details class="hist"><summary>Histórico de precios (${p.historial_precios.length})</summary><ol>${p.historial_precios.map((h) => `<li><span>${esc(fecha(h.fecha))}</span><b>${esc(plata(h.moneda, h.precio))}</b></li>`).join('')}</ol></details>` : '';
    return `<div class="pop">${volver ? '<button type="button" class="link" data-volver="1">‹ Volver a la lista</button>' : ''}${fotos}<h4>${esc(p.titulo || 'Sin título')}</h4><div class="pp">${precioTxt(p)}</div>${cambio}${hist}<div class="meta">${meta}</div>${mas ? `<div class="meta">${mas}</div>` : ''}
      ${p.direccion ? `<div>${esc(p.direccion)}</div>` : ''}${p.barrio ? `<div class="meta">${esc(p.barrio)}</div>` : ''}
      ${p.descripcion ? `<p class="meta">${esc(p.descripcion)}</p>` : ''}
      <div class="meta"><span class="prec">${esc(PREC[p.precision] || 'Ubicación sin verificar')}</span>${p.ubicacion_fuente ? ` · ${esc(p.ubicacion_fuente)}` : ''}</div>
      <div class="meta">${p.fuente ? esc(p.fuente) + ' · ' : ''}agregado ${esc(fecha(p.agregado))}${p.visto ? ` · visto ${esc(fecha(p.visto))}` : p.revisada ? ` · revisada ${esc(fecha(p.revisada))}` : ''}</div>
      <div class="row">${url ? `<button type="button" class="open" data-url="${esc(url)}">Ver publicación</button>` : '<span class="meta">Sin link</span>'}<button type="button" class="del" data-del="${esc(p.id)}" title="No vuelve en el próximo barrido; queda en Descartados">Quitar</button></div></div>`;
  }
  const filaHtml = (p) => `<div class="pin-row" tabindex="0" data-id="${esc(p.id)}"><span class="k" style="background:${color(p.tipo)}"></span><span><b>${esc(p.titulo || 'Sin título')}</b><small>${esc([p.barrio, TIPOS[p.tipo], dormTxt(p)].filter(Boolean).join(' · '))}${esAlquiler(p) ? '<span class="tag-alq">Alquiler</span>' : ''}</small></span><span class="pr">${precioTxt(p)}${etiqueta(p)}</span></div>`;
  const masBaratos = (a, b) => (a.precio_usd ?? a.precio ?? Infinity) - (b.precio_usd ?? b.precio ?? Infinity);
  function grupoHtml(lista) {
    const aprox = lista.filter((p) => p.precision === 'aproximada').length;
    const barrios = [...new Set(lista.map((p) => p.barrio).filter(Boolean))];
    const nota = !aprox ? '' : aprox === lista.length ? `Ninguna tiene ubicación exacta: el portal las pone todas en este punto${barrios.length === 1 ? ` de ${esc(barrios[0])}` : ''}.` : `${aprox} sin ubicación exacta.`;
    return `<div class="pop grupo-lista"><h4>${lista.length.toLocaleString('es-UY')} publicaciones acá</h4>${nota ? `<p class="meta">${nota}</p>` : ''}<div class="pinlist">${lista.slice().sort(masBaratos).slice(0, TOPE_LISTA).map(filaHtml).join('')}</div>${lista.length > TOPE_LISTA ? `<p class="meta">Se muestran las ${TOPE_LISTA} más baratas: usá los filtros para achicar.</p>` : ''}</div>`;
  }
  function iconoPin(p) {
    const flecha = sinVer(p) ? `<span class="flecha ${sentido(p.cambio_precio)}">${sentido(p.cambio_precio) === 'baja' ? '↓' : sentido(p.cambio_precio) === 'sube' ? '↑' : '$'}</span>` : '';
    return L.divIcon({ className: 'pin-wrap', iconSize: [26, 26], iconAnchor: [13, 30], popupAnchor: [0, -28],
      html: `<div class="pin ${p.precision === 'aproximada' ? 'aprox' : p.precision === 'calle' ? 'calle' : ''}${esAlquiler(p) ? ' alq' : ''}" style="--c:${color(p.tipo)}"></div>${flecha}` });
  }
  const capaPines = CAPA_PINES.crear(map, { icono: iconoPin, titulo: (p) => p.titulo || '', html: (p) => popupHtml(p), htmlGrupo: grupoHtml, marcaGrupo: (lista) => lista.some((p) => p && sinVer(p)) });
  groups.pins = capaPines.capa;
  capaPines.capa.addTo(map);
  const filtros = PANEL_FILTROS.crear(document.getElementById('filtros'), { alCambiar: (f, arrastrando) => { cerrarOcultos(); barra.pintar(); if (arrastrando) filtrarRapido(); else renderPins(); } });
  const barra = BARRA_PRECIO.crear(document.getElementById('barraprecio'), { leer: () => filtros.leer(), alMover: (f) => filtros.poner(f, true) });

  // Los cambios del usuario se ven enseguida; guardarlos tarda más (hay que reescribir todos los pines) y vuelve por
  // onPins. Las dos operaciones de un mismo número se descartan y vuelven juntas, igual que en el proceso principal.
  function enseguida(ids, fn, conSuNumero) {
    const cuales = new Set(ids);
    const elegidos = conSuNumero ? pins.filter((p) => cuales.has(p.id)) : [];
    for (const p of pins) if (cuales.has(p.id) || elegidos.some((e) => AVISOS.mismaPublicacion(e, p))) fn(p);
    renderPins();
  }
  // Si no se pudo guardar, se vuelve a lo que hay en el disco y se dice.
  async function guardando(promesa) {
    try { await promesa; } catch {
      pins = (await window.api.getData()).pins || [];
      renderPins();
      avOcultos.innerHTML = '<span>No se pudo guardar el cambio: probá de nuevo.</span><button type="button" class="cerrar" data-cerrar-ocultos="1" aria-label="Cerrar el aviso" title="Cerrar el aviso">×</button>';
      avOcultos.hidden = false;
    }
  }
  async function quitar(id) { enseguida([id], (p) => { if (!AVISOS.descartado(p)) AVISOS.descartar(p); }, true); await guardando(window.api.removePin(id)); }
  async function volverAlMapa(id) { const d = pins.some((p) => p.id === id && AVISOS.descartado(p)); enseguida([id], (p) => { if (p.id === id || AVISOS.descartado(p)) AVISOS.restaurar(p); }, d); await guardando(window.api.reactivarPin(id)); }
  async function marcarVistos(ids) { enseguida(ids, (p) => { if (p.cambio_precio) p.cambio_precio.visto = true; }); await guardando(window.api.pinsVistos(ids)); }

  let grilla = null; // la vista en grilla (VISTA_GRILLA), que se crea más abajo
  let vis = []; // los que se ven con el selector y los filtros
  let base = []; // los mismos, sin contar "Nuevos" ni "Cambiaron de precio": es lo que cuentan los avisos
  function calcular() {
    const ctx = ctxFiltro(), f = filtros.leer(), sinSolo = { ...f, solo: '', cambio: '' };
    base = activos().filter((p) => FILTROS.pasa(p, sinSolo, ctx));
    vis = f.solo ? base.filter((p) => FILTROS.pasa(p, f, ctx)) : base;
    const alquiler = vis.filter(esAlquiler).length;
    barra.mostrar({ operacion, venta: vis.length - alquiler, alquiler });
    document.getElementById('pincount').textContent = vis.length.toLocaleString('es-UY');
  }
  // Mientras se arrastra la barra de precio solo se mueve el mapa; la lista y los avisos esperan a que pare.
  let restoTimer = null;
  function filtrarRapido() {
    calcular();
    capaPines.filtrar(vis);
    clearTimeout(restoTimer);
    restoTimer = setTimeout(renderResto, 150);
  }
  function renderPins() {
    clearTimeout(restoTimer);
    calcular();
    capaPines.poner(vis);
    renderResto();
    if (grilla) grilla.refrescar();
  }
  function renderResto() {
    const ctx = ctxFiltro(), cambiaron = base.filter(sinVer);
    document.querySelector('.tab[data-tab="pines"]').classList.toggle('alerta', cambiaron.length > 0);
    filtros.mostrar({ operacion, nuevos: base.filter((p) => FILTROS.pasa(p, { ...FILTROS.VACIO, solo: 'nuevos' }, { ...ctx, operacion: 'ambos' })).length, cambios: base.filter(conHistorial).length, ...direcciones(base) });
    document.getElementById('revisar').disabled = !activos().length;
    // Aviso de cambios de precio sin ver.
    const av = document.getElementById('avisoprecios');
    av.hidden = !cambiaron.length;
    av.innerHTML = cambiaron.length ? `<b>${cambiaron.length === 1 ? '1 publicación cambió' : `${cambiaron.length.toLocaleString('es-UY')} publicaciones cambiaron`} de precio</b><span><button type="button" class="link" data-ver-cambios="1">Ver</button><button type="button" class="link" data-vistos="1">Entendido</button></span>` : '';
    renderLista();
    renderAparte();
  }
  // La lista sigue a la vista del mapa.
  function renderLista() {
    const b = map.getBounds();
    const enVista = vis.filter((p) => b.contains([+p.lat, +p.lon]));
    const orden = enVista.sort((x, y) => (sinVer(y) - sinVer(x)) || (y.agregado || '').localeCompare(x.agregado || '') || masBaratos(x, y));
    const n = (x) => x.toLocaleString('es-UY');
    document.getElementById('enlavista').textContent = !vis.length ? '' : `${n(enVista.length)} en la vista del mapa${enVista.length > TOPE_LISTA ? ` · se muestran ${TOPE_LISTA}` : ''}${vis.length > enVista.length ? ` · ${n(vis.length)} en total` : ''}`;
    document.getElementById('pinlist').innerHTML = orden.length ? orden.slice(0, TOPE_LISTA).map(filaHtml).join('')
      : vis.length ? '<p class="empty">Ninguno en esta parte del mapa: alejá o tocá "Ver todo".</p>'
        : FILTROS.hay(filtros.leer()) ? '<p class="empty">Ninguno pasa los filtros.</p>'
          : activos().length ? `<p class="empty">No hay pines ${operacion === 'alquiler' ? 'de alquiler' : 'de venta'}. Elegí Ambos arriba del mapa para ver todos.</p>`
            : '<p class="empty">Todavía no hay pines. Tocá "Actualizar avisos" para traer todo lo de InfoCasas en los barrios marcados, o pedile a Claude en la terminal.</p>';
  }
  const aparteHtml = (p, detalle, volver) => `<div class="venc-row"><span><b>${esc(p.titulo || 'Sin título')}</b><small>${esc(detalle)}</small></span><span class="pr">${precioTxt(p)}</span><span class="row">${safeUrl(p.url) ? `<button type="button" class="link" data-open="${esc(p.url)}">Ver publicación</button>` : ''}<button type="button" class="link" data-reactivar="${esc(p.id)}">Volver al mapa</button>${volver}</span></div>`;
  function renderAparte() {
    for (const [id, cuales, cuando, detalle, borrar] of [
      ['vencida', pins.filter(AVISOS.vencido), (p) => p.vencida?.fecha || '', (p) => [p.barrio, p.vencida?.motivo, p.vencida?.fecha ? 'vencida el ' + fecha(p.vencida.fecha) : ''], true],
      ['descartado', pins.filter(AVISOS.descartado), (p) => p.descartada?.fecha || '', (p) => [p.barrio, p.descartada?.fecha ? 'descartado el ' + fecha(p.descartada.fecha) : ''], false]
    ]) {
      const orden = cuales.sort((a, b) => cuando(b).localeCompare(cuando(a)));
      document.getElementById(id === 'vencida' ? 'vencidas' : 'descartados').hidden = !orden.length;
      document.getElementById(id + 'count').textContent = orden.length.toLocaleString('es-UY');
      document.getElementById(id + 'list').innerHTML = orden.slice(0, TOPE_LISTA).map((p) => aparteHtml(p, detalle(p).filter(Boolean).join(' · '), borrar ? `<button type="button" class="link" data-borrar="${esc(p.id)}" title="Pasa a Descartados">Borrar</button>` : '')).join('')
        + (orden.length > TOPE_LISTA ? `<p class="src">Se muestran ${TOPE_LISTA} de ${orden.length.toLocaleString('es-UY')}.</p>` : '');
    }
  }
  let listaTimer = null;
  map.on('moveend', () => { clearTimeout(listaTimer); listaTimer = setTimeout(renderLista, 120); });

  // Selector: cambiarlo filtra pines y cambia los pedidos, pero no escribe nada en la terminal.
  const selOp = document.getElementById('operacion');
  const avOcultos = document.getElementById('avisoocultos');
  let idsOcultos = [];
  function pintarOperacion() {
    // Como todo grupo de opciones: con Tab se llega a la elegida y con las flechas se cambia.
    selOp.querySelectorAll('[data-op]').forEach((b) => { const si = b.dataset.op === operacion; b.setAttribute('aria-checked', String(si)); b.tabIndex = si ? 0 : -1; });
  }
  function cerrarOcultos() { avOcultos.hidden = true; idsOcultos = []; }
  function ponerOperacion(op) {
    operacion = OPERACION.normalizar(op);
    try { localStorage.setItem('operacion', operacion); } catch {}
    cerrarOcultos();
    pintarOperacion(); renderPins(); pushState();
  }
  selOp.addEventListener('click', (e) => { const b = e.target.closest('[data-op]'); if (b && b.dataset.op !== operacion) ponerOperacion(b.dataset.op); });
  selOp.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const op = OPERACION.conFlecha(operacion, e.key);
    if (!op) return;
    e.preventDefault();
    ponerOperacion(op);
    selOp.querySelector(`[data-op="${op}"]`).focus();
  });
  const volarA = (lista) => {
    const b = L.latLngBounds(lista.filter((p) => isFinite(+p.lat) && isFinite(+p.lon)).map((p) => [+p.lat, +p.lon]));
    if (b.isValid()) map.flyToBounds(b.pad(0.3), encuadre(40, { maxZoom: 16, animate: !reduced, duration: 0.8 }));
    capaPines.resaltar(lista.map((p) => p.id), 4000);
  };
  function avisarOcultos(lista) {
    idsOcultos = [...new Set([...idsOcultos, ...lista.map((p) => p.id)])];
    const n = idsOcultos.length;
    const porOperacion = lista.every((p) => !OPERACION.pinVisible(p, operacion));
    const que = porOperacion ? ` ${operacion === 'alquiler' ? 'de venta' : 'de alquiler'}` : '';
    avOcultos.innerHTML = `<span>${n === 1 ? '1 pin nuevo' : n + ' pines nuevos'}${que} ${n === 1 ? 'oculto' : 'ocultos'}${porOperacion ? '' : ' por los filtros'}</span><button type="button" class="link" data-ver-ocultos="1">Ver</button><button type="button" class="cerrar" data-cerrar-ocultos="1" aria-label="Cerrar el aviso" title="Cerrar el aviso">×</button>`;
    avOcultos.hidden = false;
  }
  avOcultos.addEventListener('click', (e) => {
    if (e.target.closest('[data-cerrar-ocultos]')) return cerrarOcultos();
    if (!e.target.closest('[data-ver-ocultos]')) return;
    const ids = new Set(idsOcultos);
    if (FILTROS.hay(filtros.leer())) filtros.limpiar();
    const lista = activos().filter((p) => ids.has(p.id));
    if (lista.some((p) => !OPERACION.pinVisible(p, operacion))) ponerOperacion('ambos'); else cerrarOcultos();
    volarA(lista);
  });
  pintarOperacion();

  // ---------- vista: mapa o grilla ----------
  // La grilla ocupa el lugar del mapa (que sigue vivo atrás). Muestra lo mismo que el mapa sin los filtros de la
  // pestaña Pines: las activas de las zonas marcadas, con el selector de operación; tiene sus propios filtros.
  const selVista = document.getElementById('vista');
  const SOLO_MAPA = [document.getElementById('tiles').closest('label'), document.getElementById('reset')];
  grilla = VISTA_GRILLA.crear(document.getElementById('grilla'), {
    pins: activos,
    ctx: ctxFiltro,
    regionInicial: () => region,
    ayuda: { esc, safeUrl, precioTxt, etiqueta, dormTxt, plata, fecha, TIPOS, PREC },
    abrir: (url) => window.api.openExternal(url),
    revisar: (id) => window.api.revisarPin(id),
    verEnMapa(id) {
      ponerVista('mapa');
      // Si los filtros de Pines o el selector lo esconden, se sacan: se pidió ver ese.
      if (!capaPines.pin(id) && FILTROS.hay(filtros.leer())) filtros.limpiar();
      const p = pins.find((x) => x.id === id);
      if (!capaPines.pin(id) && p && !OPERACION.pinVisible(p, operacion)) ponerOperacion('ambos');
      setTimeout(() => capaPines.abrir(id), 60);
    }
  });
  let vista = 'mapa';
  function ponerVista(v) {
    vista = v === 'grilla' ? 'grilla' : 'mapa';
    try { localStorage.setItem('vista', vista); } catch {}
    selVista.querySelectorAll('[data-vista]').forEach((b) => { const si = b.dataset.vista === vista; b.setAttribute('aria-checked', String(si)); b.tabIndex = si ? 0 : -1; });
    document.querySelector('.mapbox').hidden = vista === 'grilla';
    for (const x of SOLO_MAPA) x.hidden = vista === 'grilla';
    grilla.mostrar(vista === 'grilla');
    if (vista === 'mapa') map.invalidateSize();
  }
  selVista.addEventListener('click', (e) => { const b = e.target.closest('[data-vista]'); if (b) ponerVista(b.dataset.vista); });
  selVista.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    ponerVista(vista === 'mapa' ? 'grilla' : 'mapa');
    selVista.querySelector(`[data-vista="${vista}"]`).focus();
  });
  try { if (localStorage.getItem('vista') === 'grilla') ponerVista('grilla'); } catch {}

  document.getElementById('revisar').addEventListener('click', () => {
    window.TERM.paste('Revisá las publicaciones que no mantiene el barrido con node tools/revisar.mjs: las que vencieron pasan a la lista de vencidas y las que cambiaron de precio quedan con el histórico. Las que queden sin decidir, abrilas y decidí vos. Al final contame en pocas líneas qué venció y qué cambió de precio. ');
  });
  document.getElementById('avisoprecios').addEventListener('click', async (e) => {
    if (e.target.closest('[data-ver-cambios]')) filtros.poner({ ...filtros.leer(), solo: 'cambios' });
    // Sin ids, main.js marca todos: se mandan solo los que se ven, y nada si no hay.
    if (e.target.closest('[data-vistos]')) { const ids = OPERACION.cambiosSinVer(base, operacion); if (ids.length) await marcarVistos(ids); }
  });
  for (const id of ['vencidalist', 'descartadolist']) document.getElementById(id).addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.open) window.api.openExternal(t.dataset.open);
    if (t.dataset.reactivar) await volverAlMapa(t.dataset.reactivar);
    if (t.dataset.borrar) await quitar(t.dataset.borrar);
  });
  document.getElementById('pinlist').addEventListener('click', (e) => { const r = e.target.closest('.pin-row'); if (r) capaPines.abrir(r.dataset.id); });
  document.getElementById('pinlist').addEventListener('keydown', (e) => { const r = e.target.closest('.pin-row'); if (r && e.key === 'Enter') capaPines.abrir(r.dataset.id); });
  // Los botones de los globos (de un pin, o de la lista de un punto). Al entrar a uno de la lista se puede volver.
  map.on('popupopen', (ev) => {
    const popup = ev.popup, el = popup.getElement();
    if (!el || el.dataset.ah) return;
    el.dataset.ah = '1';
    const alTocar = async (e) => {
      const t = e.target.closest('button, .pin-row');
      if (!t) return;
      // Si llega al mapa con el contenido ya cambiado, Leaflet lo toma por un clic en el mapa y cierra el globo.
      L.DomEvent.stopPropagation(e);
      if (t.dataset.url) window.api.openExternal(t.dataset.url);
      else if (t.dataset.del) { map.closePopup(popup); await quitar(t.dataset.del); }
      else if (t.dataset.visto) await marcarVistos([t.dataset.visto]);
      else if (t.dataset.volver) popup.setContent(popup.listaPrevia);
      else if (t.dataset.id) { const p = capaPines.pin(t.dataset.id); if (p) { popup.listaPrevia = popup.getContent(); popup.setContent(popupHtml(p, true)); } }
    };
    el.addEventListener('click', alTocar);
    // Una foto que ya no está (aviso dado de baja, link roto) no deja el hueco: se va, y si no queda ninguna, el bloque.
    el.addEventListener('error', (e) => {
      const b = e.target.closest?.('.foto');
      if (!b) return;
      const caja = b.parentElement;
      b.remove();
      if (!caja.children.length) caja.remove(); else caja.className = `fotos n${caja.children.length}`;
    }, true);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.pin-row')) alTocar(e); });
  });
  window.api.onPins((next) => {
    // Con un barrido en curso, uno que estaba vencido y vuelve no es un pin que cargó Claude.
    const antes = new Set(pins.filter((p) => barrido.en_curso || AVISOS.activo(p)).map((p) => p.id));
    pins = next;
    renderPins();
    // Los del barrido van apareciendo sin mover el mapa; el vuelo es para los que carga Claude. Los que no se ven con
    // el selector o los filtros no hacen volar a un lugar vacío: quedan en un aviso.
    const nuevos = activos().filter((p) => !antes.has(p.id) && p.origen !== 'barrido');
    if (!nuevos.length) return;
    const seVen = new Set(vis.map((p) => p.id));
    const visibles = nuevos.filter((p) => seVen.has(p.id)), ocultos = nuevos.filter((p) => !seVen.has(p.id));
    if (visibles.length) volarA(visibles);
    if (ocultos.length) avisarOcultos(ocultos);
  });

  // ---------- barrido ----------
  const btnActualizar = document.getElementById('actualizar');
  const btnCancelar = document.getElementById('cancelarbarrido');
  const cuando = (iso) => {
    const d = new Date(iso || ''); if (isNaN(d)) return '';
    const hora = d.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? `hoy ${hora}` : `${d.toLocaleDateString('es-UY')} ${hora}`;
  };
  let cancelando = false, errorBarrido = '';
  function renderBarrido() {
    const e = barrido.en_curso, u = barrido.ultimo, n = (x) => Number(x || 0).toLocaleString('es-UY');
    if (!e) cancelando = false;
    btnActualizar.disabled = !!e;
    document.querySelectorAll('[data-barrer]').forEach((b) => { b.disabled = !!e; });
    btnCancelar.hidden = !e || !barrido.propio;
    btnCancelar.disabled = cancelando;
    const prog = document.getElementById('barridoprog');
    prog.hidden = !e;
    const notas = document.getElementById('barridonotas');
    let txt = '';
    if (e) {
      if (e.etapa === 'bajas') { prog.value = 1; txt = `Comprobando los que ya no aparecen: ${n(e.hechas + 1)} de ${n(e.total)}`; }
      else if (e.barrio) { prog.value = (e.paso - 1 + (e.pagina - 1) / (e.paginas || 1)) / (e.pasos || 1); txt = `${e.barrio}, ${e.operacion}: página ${n(e.pagina)} de ${n(Math.max(e.paginas, e.pagina))} · ${n(e.leidos)} avisos`; }
      else { prog.value = 0; txt = 'Empezando…'; }
      if (cancelando) txt = 'Cancelando: guarda lo leído y termina…';
      notas.hidden = true;
    } else {
      if (u) {
        const como = { listo: '', cancelado: 'cancelado · ', bloqueado: 'InfoCasas lo bloqueó · ', error: 'se cortó · ' }[u.estado] ?? '';
        txt = `Último${u.zona ? ` (${nombreZona(u.zona)})` : ''}: ${cuando(u.fin)} · ${como}${n(u.nuevos)} nuevos · ${n(u.cambios)} cambiaron de precio · ${n(u.vencidos)} vencidos${u.descartados ? ` · ${n(u.descartados)} descartados salteados` : ''}`;
      } else txt = `Trae todos los avisos de InfoCasas de los barrios marcados de ${REGIONES[region]}, en venta y alquiler, sin monoambientes. La primera vez tarda ${region === 'maldonado' ? 'más de una hora' : 'unos 30 minutos'}; podés seguir usando la app.`;
      const ns = (u && u.notas) || [];
      notas.hidden = !ns.length;
      notas.querySelector('summary').textContent = ns.length === 1 ? '1 aviso del barrido' : `${ns.length} avisos del barrido`;
      notas.querySelector('ul').innerHTML = ns.map((x) => `<li>${esc(x)}</li>`).join('');
    }
    document.getElementById('barridotxt').textContent = errorBarrido || txt;
  }
  function nombreZona(k) {
    const [, que, r] = /^(GATED|REGION)(?::(.+))?$/.exec(k) || [];
    if (que) return `${que === 'GATED' ? 'privados' : ''}${que === 'GATED' && r ? ' de ' : ''}${REGIONES[r] || ''}`;
    return (INFO[k] && INFO[k].name) || (INE.has(k) ? nombreDe(k) : k.replace(/^privado:/, ''));
  }
  async function actualizar(zona) {
    errorBarrido = '';
    const r = await window.api.barrido.iniciar(zona);
    if (r.ok) barrido = { ...barrido, propio: true, en_curso: { etapa: 'empezando' } };
    else errorBarrido = `No se pudo empezar: ${r.error}`;
    renderBarrido();
  }
  btnActualizar.addEventListener('click', () => actualizar(`REGION:${region}`));
  btnCancelar.addEventListener('click', () => { cancelando = true; window.api.barrido.cancelar(); renderBarrido(); });
  window.api.barrido.onEstado((s) => {
    const otraCorrida = (s.ultimo || {}).id !== (barrido.ultimo || {}).id || s.cotizacion !== barrido.cotizacion;
    barrido = s;
    renderBarrido();
    if (otraCorrida) renderPins(); // cambian "Nuevos" y la cotización de los filtros
  });

  // ---------- pie: versión y aviso de app-versions ----------
  const aviso = document.getElementById('aviso');
  let ultimoEstado = null, estadoCodigo = null;
  document.getElementById('ver').textContent = `${D.nombre || 'AlphaHouse'} ${D.version}`;
  function renderAviso(s) {
    ultimoEstado = s;
    // Si esta ventana quedó vieja, es lo primero; salvo que se esté actualizando, que todavía no terminó.
    const v = window.AVISO.avisoPara(s, D.version), c = window.AVISO.avisoCodigo(estadoCodigo, D.version);
    const a = c && v?.kind !== 'updating' ? c : v;
    aviso.className = 'aviso' + (a ? ' ' + a.kind : '');
    if (!a) { aviso.innerHTML = ''; return; }
    if (a === c) { aviso.innerHTML = `<span title="${esc(c.detalle)}">${esc(c.text)}</span>`; return; }
    const cambios = (s.changes || []).map((x) => '· ' + (x.es || '')).join('\n');
    aviso.innerHTML = `<span title="${esc(cambios ? 'Qué cambia:\n' + cambios : '')}">${esc(a.text)}${a.step ? ` <small>(${esc(a.step)})</small>` : ''}</span>${a.kind === 'failed' ? ' <button type="button" class="link" id="reintentar">Reintentar</button>' : ''}`;
  }
  aviso.addEventListener('click', (e) => { if (e.target.id === 'reintentar' && ultimoEstado?.version) { window.api.version.retry(ultimoEstado.version); e.target.disabled = true; } });
  window.api.version.status().then(renderAviso);
  window.api.version.onStatus(renderAviso);
  const renderCodigo = (s) => { estadoCodigo = s; renderAviso(ultimoEstado); };
  window.api.codigo.estado().then(renderCodigo);
  window.api.codigo.onEstado(renderCodigo);

  pintarRegion();
  build();
  home();
  renderFuentes();
  renderPins();
  renderBarrido();
  idle();
})();
