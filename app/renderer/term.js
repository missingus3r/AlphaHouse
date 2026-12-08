// Terminal lateral: xterm.js conectado a un pty del proceso principal que corre `claude`.
{
  const el = document.getElementById('term');
  const shell = document.getElementById('shell');
  const boton = document.getElementById('vercl');
  // El puntito de la terminal y el del botón de la barra del mapa dicen lo mismo.
  const punto = (c) => { for (const id of ['termdot', 'vercldot']) document.getElementById(id).className = c ? `dot ${c}` : 'dot'; };

  // El panel se esconde con el botón "Claude" y queda como la última vez. Claude sigue corriendo igual.
  // Se aplica acá, antes de que map.js cree el mapa, para que el primer encuadre salga con el ancho real.
  const escondido = () => shell.classList.contains('sinclaude');
  const ponerPanel = (si) => {
    shell.classList.toggle('sinclaude', !si);
    boton.setAttribute('aria-pressed', String(si));
    boton.title = si ? 'Esconder el panel de Claude' : 'Mostrar el panel de Claude';
  };
  let abierto = true;
  try { abierto = localStorage.getItem('claude') !== '0'; } catch {}
  ponerPanel(abierto);
  function mostrar(si) {
    if (si !== escondido()) return;
    ponerPanel(si);
    try { localStorage.setItem('claude', si ? '1' : '0'); } catch {}
    window.dispatchEvent(new Event('resize')); // para que Leaflet tome el ancho nuevo
  }

  const term = new Terminal({
    fontFamily: '"Cascadia Code","Cascadia Mono",Consolas,"DejaVu Sans Mono",monospace',
    fontSize: 13,
    cursorBlink: true,
    allowProposedApi: true,
    scrollback: 5000,
    theme: { background: '#101416', foreground: '#e8ebe9', cursor: '#9d87ff', selectionBackground: '#3a4a7a' }
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el);
  try { fit.fit(); } catch {}

  // Ctrl+Shift+C / Ctrl+Shift+V para copiar y pegar, como en Windows Terminal.
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown' || !e.ctrlKey || !e.shiftKey) return true;
    if (e.code === 'KeyC') { const s = term.getSelection(); if (s) navigator.clipboard.writeText(s); return false; }
    if (e.code === 'KeyV') { navigator.clipboard.readText().then((t) => window.api.pty.write(t)); return false; }
    return true;
  });

  term.onData((d) => window.api.pty.write(d));
  window.api.pty.onData((d) => term.write(d));
  window.api.pty.onExit((code) => {
    punto('');
    term.write(`\r\n\x1b[90m[la terminal terminó con código ${code}; tocá Reiniciar]\x1b[0m\r\n`);
  });

  async function start() {
    term.reset();
    try { fit.fit(); } catch {}
    const r = await window.api.pty.start({ cols: term.cols, rows: term.rows });
    if (r.ok) {
      punto('on');
      document.getElementById('cwd').textContent = r.cwd.split(/[\\/]/).pop();
    } else {
      punto('err');
      term.write('\x1b[31mNo pude abrir la terminal integrada.\x1b[0m\r\n');
      term.write(`${r.error}\r\n\r\n`);
      term.write('Probá con "npm install" de nuevo. Mientras tanto podés abrir una terminal en la carpeta del proyecto y correr "claude": los pines aparecen igual en el mapa.\r\n');
    }
  }

  document.getElementById('restart').addEventListener('click', start);

  // Escondida no se le cambia el tamaño: achicarla desarma la pantalla de Claude. Se ajusta al mostrarla.
  let rt = null;
  const ro = new ResizeObserver(() => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      if (escondido()) return;
      try { fit.fit(); window.api.pty.resize({ cols: term.cols, rows: term.rows }); } catch {}
    }, 60);
  });
  ro.observe(el);

  // Divisor arrastrable entre mapa y terminal; el ancho se recuerda.
  const sp = document.getElementById('splitter');
  const setW = (w) => {
    const max = Math.max(360, window.innerWidth - 520);
    const v = Math.min(max, Math.max(320, Math.round(w)));
    shell.style.setProperty('--termw', v + 'px');
    try { localStorage.setItem('termw', String(v)); } catch {}
  };
  try { const s = +localStorage.getItem('termw'); if (s) setW(s); } catch {}
  sp.addEventListener('pointerdown', (e) => {
    sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
    const move = (ev) => setW(window.innerWidth - ev.clientX);
    const up = () => { sp.classList.remove('drag'); sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); window.dispatchEvent(new Event('resize')); };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up);
  });
  sp.addEventListener('keydown', (e) => {
    const cur = parseInt(getComputedStyle(shell).getPropertyValue('--termw')) || 560;
    if (e.key === 'ArrowLeft') setW(cur + 40);
    if (e.key === 'ArrowRight') setW(cur - 40);
  });

  boton.addEventListener('click', () => { mostrar(escondido()); if (!escondido()) term.focus(); });

  // El mapa usa esto para dejarle un pedido escrito a Claude (sin apretar Enter). Si el panel está escondido, lo abre.
  window.TERM = {
    paste(text) { mostrar(true); window.api.pty.write(text.replace(/\r?\n/g, ' ')); term.focus(); },
    focus() { term.focus(); }
  };

  start();
}
