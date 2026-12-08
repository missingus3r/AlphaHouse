// La barra de precio del mapa: dos puntas por operación (mínimo y máximo). Los pines se muestran u ocultan mientras se
// arrastra. No guarda nada: lee y escribe los mismos topes que los campos "desde" y "hasta" de los filtros (FILTROS).
window.BARRA_PRECIO = {
  crear(el, { leer, alMover }) {
    const OPS = [['venta', 'Venta', 'USD'], ['alquiler', 'Alquiler', '$']];
    const n = (x) => Math.round(x).toLocaleString('es-UY');
    const punta = (op, lado, etiqueta) => `<input type="range" min="0" max="${FILTROS.tope(op)}" step="1" data-op="${op}" data-lado="${lado}" aria-label="${etiqueta}">`;
    el.innerHTML = OPS.map(([op, nombre]) => `
      <div class="precio" data-fila="${op}" role="group" aria-label="Precio de ${nombre.toLowerCase()}">
        <div class="cab"><span>${nombre}</span><b data-rango></b><span data-cuantos></span><button type="button" class="cerrar" data-sin="${op}" aria-label="Sacar el rango de precio de ${nombre.toLowerCase()}" title="Cualquier precio">×</button></div>
        <div class="riel">${punta(op, 'min', `${nombre}: precio mínimo`)}${punta(op, 'max', `${nombre}: precio máximo`)}</div>
      </div>`).join('');
    const filas = OPS.map(([op, , signo]) => {
      const fila = el.querySelector(`[data-fila="${op}"]`);
      return { op, signo, fila, min: fila.querySelector('[data-lado="min"]'), max: fila.querySelector('[data-lado="max"]'), rango: fila.querySelector('[data-rango]'), cuantos: fila.querySelector('[data-cuantos]'), sin: fila.querySelector('[data-sin]') };
    });

    function texto(signo, { min, max }) {
      if (min == null && max == null) return 'cualquier precio';
      if (max == null) return `desde ${signo} ${n(min)}`;
      if (min == null) return `hasta ${signo} ${n(max)}`;
      return `${signo} ${n(min)} a ${n(max)}`;
    }
    function pintar() {
      const f = leer();
      for (const { op, signo, fila, min, max, rango, sin } of filas) {
        const r = f[op], tope = FILTROS.tope(op), a = FILTROS.posicion(op, r.min, 'min'), b = FILTROS.posicion(op, r.max, 'max');
        min.value = a;
        max.value = b;
        min.setAttribute('aria-valuetext', r.min == null ? 'sin mínimo' : `${signo} ${n(r.min)}`);
        max.setAttribute('aria-valuetext', r.max == null ? 'sin máximo' : `${signo} ${n(r.max)}`);
        fila.style.setProperty('--a', Math.min(a, b) / tope);
        fila.style.setProperty('--b', Math.max(a, b) / tope);
        // Con las dos puntas juntas a la derecha tiene que quedar arriba la del mínimo: es la única que se puede mover.
        min.style.zIndex = a > tope / 2 ? 2 : 1;
        max.style.zIndex = a > tope / 2 ? 1 : 2;
        rango.textContent = texto(signo, r);
        sin.style.visibility = r.min == null && r.max == null ? 'hidden' : '';
      }
    }

    // Mientras se arrastra llegan muchos eventos por cuadro: se aplica uno solo, con lo último.
    let cuadro = 0, pendiente = null;
    const aplicar = () => { cuadro = 0; const f = pendiente; pendiente = null; alMover(f); };
    el.addEventListener('input', (e) => {
      const i = e.target.closest('[data-lado]');
      if (!i) return;
      const { op, lado } = i.dataset, f = pendiente || leer();
      pendiente = { ...f, [op]: FILTROS.mover(op, f[op], lado, Number(i.value)) };
      i.value = FILTROS.posicion(op, pendiente[op][lado], lado); // no cruza la otra punta
      if (!cuadro) cuadro = requestAnimationFrame(aplicar);
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sin]');
      if (b) alMover({ ...leer(), [b.dataset.sin]: { min: null, max: null } });
    });

    // El panel flotante le deja lugar cuando el mapa es angosto.
    new ResizeObserver(() => el.closest('.mapbox').style.setProperty('--barra', `${el.offsetHeight}px`)).observe(el);
    pintar();
    return {
      pintar,
      /** Qué barras se ven según el selector y cuántos pines quedan en cada una. */
      mostrar({ operacion, venta, alquiler }) {
        const cantidad = { venta, alquiler };
        for (const { op, fila, cuantos } of filas) {
          fila.hidden = operacion !== 'ambos' && operacion !== op;
          cuantos.textContent = `${n(cantidad[op])} ${cantidad[op] === 1 ? 'pin' : 'pines'}`;
        }
      }
    };
  }
};
