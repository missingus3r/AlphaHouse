// La vista en grilla: todas las publicaciones como tarjetas (foto, precio, histórico, ubicación y link), con filtros
// propios (región, barrio, tipo, precio), orden y un botón "Actualizar" por tarjeta que revisa esa publicación sola.
// La lógica (filtrar, ordenar, el texto del resultado) está en GRILLA_LOGICA (app/grilla.js); acá se dibuja.
window.VISTA_GRILLA = {
  /**
   * el: el contenedor. pins(): las publicaciones activas de las zonas marcadas. ctx(): { operacion, cotizacion }.
   * ayuda: los formatos del mapa (esc, safeUrl, precioTxt, etiqueta, dormTxt, plata, fecha, TIPOS, PREC).
   * verEnMapa(id), abrir(url), revisar(id) → promesa con el resumen de tools/revisar.mjs --json.
   */
  crear(el, { pins, ctx, regionInicial, ayuda, verEnMapa, abrir, revisar }) {
    const G = window.GRILLA_LOGICA;
    const { esc, safeUrl, precioTxt, etiqueta, dormTxt, plata, fecha, TIPOS, PREC } = ayuda;
    const PASO = 60;
    const TIPOS_F = [['casa', 'Casas'], ['apartamento', 'Aptos'], ['terreno', 'Terrenos'], ['proyecto', 'Proyectos']];
    let g = G.normalizar({ region: regionInicial() });
    try { const s = localStorage.getItem('grilla'); if (s) g = G.normalizar(JSON.parse(s)); } catch {}
    let mostradas = PASO, visible = false, sucio = true;
    const estados = new Map(); // id → { tipo, texto, cargando }

    const num = (campo, etiq, ph) => `<input type="number" min="0" step="any" inputmode="numeric" data-num="${campo}" aria-label="${etiq}" placeholder="${ph}">`;
    el.innerHTML = `
      <div class="gbar" role="search" aria-label="Filtros de la grilla">
        <div class="seg" data-grupo="region" role="radiogroup" aria-label="Región">
          <button type="button" role="radio" data-region="">Todas</button><button type="button" role="radio" data-region="montevideo">Montevideo</button><button type="button" role="radio" data-region="maldonado">Maldonado</button>
        </div>
        <select class="gsel" data-sel="barrio" aria-label="Barrio"></select>
        <div class="pinfilters" role="group" aria-label="Tipo">${TIPOS_F.map(([v, t]) => `<button type="button" data-tipo="${v}" aria-pressed="false">${t}</button>`).join('')}</div>
        <div class="gprecio" data-op="venta"><span>USD</span>${num('venta.min', 'Precio de venta desde, en dólares', 'desde')}${num('venta.max', 'Precio de venta hasta, en dólares', 'hasta')}</div>
        <div class="gprecio" data-op="alquiler"><span>Alquiler $</span>${num('alquiler.min', 'Alquiler desde, en pesos', 'desde')}${num('alquiler.max', 'Alquiler hasta, en pesos', 'hasta')}</div>
        <select class="gsel" data-sel="orden" aria-label="Orden">${G.ORDENES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <button type="button" class="link" data-limpiar="1" hidden>Limpiar filtros</button>
      </div>
      <div class="gaviso" role="status" aria-live="polite" hidden></div>
      <p class="gcount" id="gcount"></p>
      <div class="gcards" id="gcards"></div>
      <div class="gmas"><button type="button" class="ghost" data-mas="1" hidden></button></div>`;
    const cards = el.querySelector('#gcards'), aviso = el.querySelector('.gaviso'), mas = el.querySelector('[data-mas]');

    function guardar() { try { localStorage.setItem('grilla', JSON.stringify(g)); } catch {} }
    function poner(nuevo) {
      g = G.normalizar(nuevo);
      guardar();
      mostradas = PASO;
      el.scrollTop = 0;
      render();
    }
    const valor = (campo) => campo.split('.').reduce((o, k) => (o == null ? null : o[k]), g);

    function pintarBarra(lista, barrios) {
      el.querySelectorAll('[data-region]').forEach((b) => { const si = b.dataset.region === g.region; b.setAttribute('aria-checked', String(si)); b.tabIndex = si ? 0 : -1; });
      el.querySelectorAll('[data-tipo]').forEach((b) => { const si = g.tipos.includes(b.dataset.tipo); b.classList.toggle('on', si); b.setAttribute('aria-pressed', String(si)); });
      el.querySelectorAll('[data-num]').forEach((i) => { if (document.activeElement !== i) i.value = valor(i.dataset.num) ?? ''; });
      const op = ctx().operacion;
      el.querySelectorAll('.gprecio').forEach((x) => { x.hidden = op !== 'ambos' && op !== x.dataset.op; });
      // El barrio elegido queda en la lista aunque con estos filtros no tenga ninguna, para poder sacarlo.
      const sel = el.querySelector('[data-sel="barrio"]');
      const opciones = g.barrio && !barrios.some((b) => b.nombre === g.barrio) ? [...barrios, { nombre: g.barrio, n: 0 }] : barrios;
      sel.innerHTML = `<option value="">Todos los barrios (${barrios.length.toLocaleString('es-UY')})</option>` + opciones.map((b) => `<option value="${esc(b.nombre)}">${esc(b.nombre)} (${b.n.toLocaleString('es-UY')})</option>`).join('');
      sel.value = g.barrio;
      el.querySelector('[data-sel="orden"]').value = g.orden;
      el.querySelector('[data-limpiar]').hidden = !G.hay(g);
      const n = lista.length.toLocaleString('es-UY');
      el.querySelector('#gcount').textContent = lista.length ? `${n} ${lista.length === 1 ? 'publicación' : 'publicaciones'}${lista.length > mostradas ? ` · se ven ${mostradas.toLocaleString('es-UY')}` : ''}` : '';
    }

    function historial(p) {
      const h = p.historial_precios || [];
      if (h.length < 2) return `<p class="gsin">Sin cambios de precio${p.agregado ? ` desde el ${esc(fecha(p.agregado))}` : ''}</p>`;
      const v = G.variacionTotal(p);
      const resumen = v == null ? 'cambió de moneda' : v === 0 ? 'volvió al precio original' : `${v < 0 ? '↓' : '↑'} ${Math.abs(v).toLocaleString('es-UY')} % desde el inicio`;
      return `<details class="ghist"><summary>Histórico (${h.length}) · <span class="${v == null ? '' : v < 0 ? 'baja' : v > 0 ? 'sube' : ''}">${esc(resumen)}</span></summary><ol>${h.map((x) => `<li><span>${esc(fecha(x.fecha))}</span><b>${esc(plata(x.moneda, x.precio))}</b></li>`).join('')}</ol></details>`;
    }

    function tarjeta(p) {
      const url = safeUrl(p.url);
      const foto = (Array.isArray(p.fotos) ? p.fotos : []).map(FOTOS.miniatura).find(Boolean);
      const meta = [p.barrio, TIPOS[p.tipo], dormTxt(p), p.m2 ? `${Number(p.m2).toLocaleString('es-UY')} m²` : ''].filter(Boolean).map(esc).join(' · ');
      const e = estados.get(p.id);
      return `<article class="gcard" data-id="${esc(p.id)}">
        <div class="gfoto">${foto ? `<img src="${esc(foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span>Sin foto</span>'}${p.operacion === 'alquiler' ? '<em class="tag-alq">Alquiler</em>' : ''}</div>
        <div class="gbody">
          <div class="gprice">${precioTxt(p)}${etiqueta(p)}</div>
          <h3 title="${esc(p.titulo || '')}">${esc(p.titulo || 'Sin título')}</h3>
          <p class="gmeta">${meta}</p>
          ${historial(p)}
          <p class="gubic"><span class="prec">${esc(PREC[p.precision] || 'Ubicación sin verificar')}</span>${p.direccion ? ` ${esc(p.direccion)}` : ''}</p>
          <p class="gmeta">${p.fuente ? esc(p.fuente) + ' · ' : ''}${p.visto ? `visto ${esc(fecha(p.visto))}` : p.revisada ? `revisada ${esc(fecha(p.revisada))}` : `agregada ${esc(fecha(p.agregado))}`}</p>
          ${e ? `<p class="gestado ${esc(e.tipo || '')}">${esc(e.cargando ? 'Revisando la publicación…' : e.texto)}</p>` : ''}
        </div>
        <div class="gacc">
          ${url ? `<button type="button" class="ask" data-url="${esc(url)}">Ver publicación</button>` : ''}
          <button type="button" class="ghost" data-mapa="${esc(p.id)}">Ver en el mapa</button>
          <button type="button" class="ghost" data-revisar="${esc(p.id)}"${e?.cargando ? ' disabled' : ''} title="Abre la publicación y anota si se vendió, se bajó o cambió de precio">${e?.cargando ? 'Revisando…' : 'Actualizar'}</button>
        </div>
      </article>`;
    }

    function render() {
      sucio = false;
      const todas = pins(), c = ctx();
      const barrios = G.barrios(todas, g, c);
      const lista = G.ordenar(G.filtrar(todas, g, c), g.orden, c.cotizacion);
      pintarBarra(lista, barrios);
      cards.innerHTML = lista.length ? lista.slice(0, mostradas).map(tarjeta).join('')
        : `<p class="empty">${G.hay(g) ? 'Ninguna publicación pasa estos filtros.' : todas.length ? `No hay publicaciones ${c.operacion === 'alquiler' ? 'de alquiler' : 'de venta'}: elegí Ambos arriba.` : 'Todavía no hay publicaciones. Tocá "Actualizar avisos" en la pestaña Pines del mapa, o pedile a Claude que busque.'}</p>`;
      const quedan = lista.length - mostradas;
      mas.hidden = quedan <= 0;
      mas.textContent = `Mostrar ${Math.min(PASO, quedan).toLocaleString('es-UY')} más (quedan ${quedan.toLocaleString('es-UY')})`;
    }

    // Al llegar abajo se cargan más solas; el botón queda para el teclado.
    const obs = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && !mas.hidden) { mostradas += PASO; render(); } }, { root: el, rootMargin: '600px' });
    obs.observe(mas);

    function mostrarAviso(p, r) {
      aviso.className = `gaviso ${r.tipo}`;
      aviso.innerHTML = `<span><b>${esc(p.titulo || 'Publicación')}</b>: ${esc(r.texto)}</span><button type="button" class="cerrar" data-cerrar-aviso="1" aria-label="Cerrar el aviso">×</button>`;
      aviso.hidden = false;
    }
    async function actualizar(id) {
      const p = pins().find((x) => x.id === id);
      if (!p || estados.get(id)?.cargando) return;
      estados.set(id, { cargando: true });
      render();
      const r = G.resultado(await revisar(id).catch((e) => ({ error: e.message })));
      estados.set(id, r);
      mostrarAviso(p, r);
      render();
    }

    el.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.region != null) return poner({ ...g, region: t.dataset.region, barrio: '' });
      if (t.dataset.tipo) return poner({ ...g, tipos: g.tipos.includes(t.dataset.tipo) ? g.tipos.filter((x) => x !== t.dataset.tipo) : [...g.tipos, t.dataset.tipo] });
      if (t.dataset.limpiar) return poner({ orden: g.orden });
      if (t.dataset.url) return abrir(t.dataset.url);
      if (t.dataset.mapa) return verEnMapa(t.dataset.mapa);
      if (t.dataset.revisar) return actualizar(t.dataset.revisar);
      if (t.dataset.mas) { mostradas += PASO; return render(); }
      if (t.dataset.cerrarAviso) aviso.hidden = true;
    });
    el.addEventListener('change', (e) => {
      const s = e.target.closest('[data-sel]');
      if (s) poner({ ...g, [s.dataset.sel]: s.value });
    });
    let espera = null;
    el.addEventListener('input', (e) => {
      const i = e.target.closest('[data-num]');
      if (!i) return;
      clearTimeout(espera);
      espera = setTimeout(() => { const [a, b] = i.dataset.num.split('.'); poner({ ...g, [a]: { ...g[a], [b]: i.value } }); }, 400);
    });
    // Región con flechas, como los demás grupos de opciones.
    el.querySelector('[data-grupo="region"]').addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const ops = ['', ...G.REGIONES], i = ops.indexOf(g.region);
      const r = ops[(i + (e.key === 'ArrowRight' ? 1 : ops.length - 1)) % ops.length];
      e.preventDefault();
      poner({ ...g, region: r, barrio: '' });
      el.querySelector(`[data-region="${r}"]`).focus();
    });
    // Una foto que ya no está deja el cartel de "Sin foto" en vez del hueco.
    el.addEventListener('error', (e) => { if (e.target.matches?.('.gfoto img')) e.target.replaceWith(Object.assign(document.createElement('span'), { textContent: 'Sin foto' })); }, true);

    // Mientras corre un barrido los pines cambian seguido: se redibuja como mucho una vez por segundo, y solo si se ve.
    let timer = null;
    function refrescar() {
      sucio = true;
      if (!visible || timer) return;
      timer = setTimeout(() => { timer = null; if (visible && sucio) { const y = el.scrollTop; render(); el.scrollTop = y; } }, 1000);
    }
    return {
      mostrar(si) { visible = si; el.hidden = !si; if (si && sucio) render(); },
      refrescar,
      /** Cambió la operación o los barrios marcados: lo filtrado cambia de verdad. */
      reiniciar() { mostradas = PASO; if (visible) render(); else sucio = true; }
    };
  }
};
