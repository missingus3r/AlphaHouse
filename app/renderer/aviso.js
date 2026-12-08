// Aviso de versión nueva (app-versions): qué mostrar en el pie según el estado que dejaron los scripts de
// actualización en status/alphahouse.json. Lógica pura, igual a la de AlphaDisk y AlphaTerm; la usa app.js y
// la prueban los tests con Node.
(function (root) {
  /** Compara dos versiones x.y.z por número: negativo, 0 o positivo. */
  function cmpVersion(a, b) {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
  }

  /** Estados mientras corre una actualización: check.mjs escribe "updating" y update.mjs cada paso. */
  const EN_CURSO = new Set(['updating', 'pulling', 'deps', 'building']);

  function paso(state) {
    if (state === 'deps') return 'dependencias';
    if (state === 'building') return 'instalando';
    return 'bajando';
  }

  function porQue(s, version) {
    switch (s.reason) {
      case 'dirty':
      case 'unpushed':
        return `Hay ${version}, pero en esta PC tenés cambios sin subir`;
      case 'branch':
        return `Hay ${version}, pero esta PC está en la rama ${s.branch || ''}`;
      case 'ahead-of-version':
      case 'diverged':
        return `Hay ${version}, pero el código de esta PC está más adelante`;
      default:
        return `Hay ${version}, pero esta PC no puede actualizarse sola`;
    }
  }

  /** El aviso para un estado, o null si no hay nada que decir (también si esa versión es la que corre). */
  function avisoPara(s, corriendo) {
    if (!s || !s.version || cmpVersion(s.version, corriendo) <= 0) return null;
    const v = s.version;
    if (EN_CURSO.has(s.state)) return { kind: 'updating', text: `Actualizando a ${v}…`, step: paso(s.state) };
    if (s.state === 'installed') return { kind: 'installed', text: `AlphaHouse ${v} instalada: se usa la próxima vez que la abras` };
    if (s.state === 'blocked') return { kind: 'blocked', text: porQue(s, v) };
    if (s.state === 'failed') return { kind: 'failed', text: `No se pudo actualizar a ${v}` };
    return null;
  }

  /** El aviso de que esta ventana quedó vieja (el código de la carpeta cambió desde que se abrió), o null. */
  function avisoCodigo(s, corriendo) {
    if (!s || !s.viejo) return null;
    const otra = s.version && s.version !== corriendo;
    return {
      kind: 'vieja',
      text: otra ? `Esta ventana quedó vieja (${corriendo}): cerrá y abrí AlphaHouse para usar la ${s.version}` : 'Esta ventana quedó vieja: el código cambió. Cerrá y abrí AlphaHouse para usarlo',
      detalle: 'Al cerrarla se corta la charla de la terminal; no se pierde: en la ventana nueva escribí /resume y elegila.'
    };
  }

  const AVISO = { cmpVersion, avisoPara, avisoCodigo, EN_CURSO };
  if (typeof module !== 'undefined' && module.exports) module.exports = AVISO;
  else root.AVISO = AVISO;
})(typeof window !== 'undefined' ? window : globalThis);
