// El formulario de filtros de la pestaña Pines. La lógica está en FILTROS (app/filtros.js); acá solo se dibuja, se lee
// y se recuerda entre sesiones.
window.PANEL_FILTROS = {
  crear(el, { alCambiar }) {
    const TIPOS = [['casa', 'Casas'], ['apartamento', 'Aptos'], ['terreno', 'Terrenos'], ['proyecto', 'Proyectos']];
    let f = FILTROS.VACIO;
    try { f = FILTROS.normalizar(JSON.parse(localStorage.getItem('filtros') || '{}')); } catch {}
    let abierto = false;
    try { abierto = localStorage.getItem('filtros-abierto') === '1'; } catch {}

    const grupo = (campo, titulo, ops) => `<div class="fila" role="group" aria-label="${titulo}"><span>${titulo}</span><div class="pinfilters">${ops.map(([v, t]) => `<button type="button" data-campo="${campo}" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div></div>`;
    const num = (campo, etiqueta, ph) => `<input type="number" min="0" step="any" inputmode="numeric" data-num="${campo}" aria-label="${etiqueta}" placeholder="${ph}">`;
    el.innerHTML = `
      <details class="filtros"${abierto ? ' open' : ''}>
        <summary>Filtros <span id="filtrosn" hidden></span></summary>
        ${grupo('tipos', 'Tipo', TIPOS)}
        ${grupo('dorm', 'Dormitorios', [[1, '1'], [2, '2'], [3, '3'], [4, '4+']])}
        ${grupo('estados', 'Estado', FILTROS.ESTADOS)}
        <div class="fila"><span>Cochera</span><div class="pinfilters"><button type="button" data-campo="cochera" data-v="1" aria-pressed="false">Con cochera</button></div></div>
        <div class="fila" data-op="venta"><span>Venta, USD</span><div class="nums">${num('venta.min', 'Precio de venta desde, en dólares', 'desde')}${num('venta.max', 'Precio de venta hasta, en dólares', 'hasta')}</div></div>
        <div class="fila" data-op="alquiler"><span>Alquiler, $</span><div class="nums">${num('alquiler.min', 'Alquiler desde, en pesos', 'desde')}${num('alquiler.max', 'Alquiler hasta, en pesos', 'hasta')}</div></div>
        <div class="fila"><span>Al menos</span><div class="nums">${num('m2', 'Metros cuadrados desde', 'm²')}${num('banos', 'Baños desde', 'baños')}</div></div>
        <div class="fila"><span>Gastos com., $</span><div class="nums">${num('gastos', 'Gastos comunes hasta, en pesos', 'hasta')}</div></div>
      </details>
      <div class="pinfilters sueltos">
        <button type="button" data-campo="solo" data-v="nuevos" aria-pressed="false" title="Los que trajo el último barrido">Nuevos <b data-n="nuevos">0</b></button>
        <button type="button" data-campo="solo" data-v="cambios" class="fcambio" aria-pressed="false">Cambiaron de precio <b data-n="cambios">0</b></button>
        <button type="button" class="limpiar" data-limpiar="1" hidden>Limpiar filtros</button>
      </div>
      <div class="pinfilters sueltos subcambio" data-sub="cambios" role="group" aria-label="Desde el primer precio" hidden>
        <button type="button" data-campo="cambio" data-v="bajaron" aria-pressed="false" title="El precio de hoy es menor que el primero que se registró">↓ Bajaron <b data-n="bajaron">0</b></button>
        <button type="button" data-campo="cambio" data-v="subieron" aria-pressed="false" title="El precio de hoy es mayor que el primero que se registró">↑ Subieron <b data-n="subieron">0</b></button>
      </div>`;
    const det = el.querySelector('details');
    det.addEventListener('toggle', () => { try { localStorage.setItem('filtros-abierto', det.open ? '1' : '0'); } catch {} });

    const valor = (campo) => campo.split('.').reduce((o, k) => (o == null ? null : o[k]), f);
    function pintar() {
      el.querySelectorAll('[data-campo]').forEach((b) => {
        const v = f[b.dataset.campo], d = b.dataset.v;
        const on = Array.isArray(v) ? v.some((x) => String(x) === d) : b.dataset.campo === 'cochera' ? v : v === d;
        b.classList.toggle('on', !!on);
        b.setAttribute('aria-pressed', String(!!on));
      });
      el.querySelectorAll('[data-num]').forEach((i) => { const v = valor(i.dataset.num); if (document.activeElement !== i) i.value = v ?? ''; });
      const n = f.tipos.length + f.dorm.length + f.estados.length + (f.cochera ? 1 : 0) + ['venta.min', 'venta.max', 'alquiler.min', 'alquiler.max', 'm2', 'banos', 'gastos'].filter((c) => valor(c) != null).length;
      const badge = el.querySelector('#filtrosn');
      badge.hidden = !n;
      badge.textContent = n;
      el.querySelector('[data-limpiar]').hidden = !FILTROS.hay(f);
      el.querySelector('[data-sub="cambios"]').hidden = f.solo !== 'cambios';
    }
    /** arrastrando: viene de la barra de precio, que cambia muchas veces por segundo. */
    function poner(nuevo, arrastrando = false) {
      f = FILTROS.normalizar(nuevo);
      try { localStorage.setItem('filtros', JSON.stringify(f)); } catch {}
      pintar();
      alCambiar(f, arrastrando);
    }
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-limpiar]')) return poner({});
      const b = e.target.closest('[data-campo]');
      if (!b) return;
      const { campo, v } = b.dataset;
      if (campo === 'cochera') return poner({ ...f, cochera: !f.cochera });
      if (campo === 'solo') return poner({ ...f, solo: f.solo === v ? '' : v });
      if (campo === 'cambio') return poner({ ...f, cambio: f.cambio === v ? '' : v });
      const tenia = f[campo].some((x) => String(x) === v);
      poner({ ...f, [campo]: tenia ? f[campo].filter((x) => String(x) !== v) : [...f[campo], v] });
    });
    let espera = null;
    el.addEventListener('input', (e) => {
      const i = e.target.closest('[data-num]');
      if (!i) return;
      clearTimeout(espera);
      espera = setTimeout(() => {
        const [a, b] = i.dataset.num.split('.');
        poner(b ? { ...f, [a]: { ...f[a], [b]: i.value } } : { ...f, [a]: i.value });
      }, 300);
    });

    pintar();
    return {
      leer: () => f,
      poner,
      limpiar: () => poner({}),
      /** Los renglones de precio según el selector, y cuántos hay nuevos, con cambio de precio, y de esos cuántos bajaron y subieron. */
      mostrar({ operacion, nuevos, cambios, bajaron = 0, subieron = 0 }) {
        el.querySelectorAll('[data-op]').forEach((x) => { x.hidden = operacion !== 'ambos' && operacion !== x.dataset.op; });
        for (const [k, n] of [['nuevos', nuevos], ['cambios', cambios]]) {
          el.querySelector(`[data-n="${k}"]`).textContent = n.toLocaleString('es-UY');
          el.querySelector(`[data-v="${k}"]`).hidden = !n && f.solo !== k;
        }
        for (const [k, n] of [['bajaron', bajaron], ['subieron', subieron]]) {
          el.querySelector(`[data-n="${k}"]`).textContent = n.toLocaleString('es-UY');
          el.querySelector(`[data-v="${k}"]`).hidden = !n && f.cambio !== k;
        }
      }
    };
  }
};
