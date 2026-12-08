// Limpieza de los datos del usuario que escribe la app (y que también se pueden editar a mano):
//
// data/barrios-marcados.json: lo que el usuario cambió sobre los barrios de data/zonas.json.
//   agregados: { "<barrio INE>": true }  barrios que marcó el usuario (hasta la 0.3.0, con el nivel: 1..5)
//   quitados:  [ "<barrio INE>", "privado:<nombre>" o "privado:#<índice>" para los sin nombre ]
//   niveles:   { "<barrio INE>": 1..5 }  nivel que eligió el usuario, marcado o no (1 tope de gama, 2 muy caro,
//              3 caro, 4 medio, 5 accesible); manda sobre agregados y sobre el índice de data/zonas.json
// data/fuentes.json: páginas que Claude revisa en cada búsqueda, [{ url, nombre? }].
'use strict';

const NIVELES_VALIDOS = [1, 2, 3, 4, 5];
function limpiarNiveles(obj, conMarca = false) {
  const out = {};
  for (const [n, t] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
    if (!n) continue;
    if (typeof t === 'boolean') { if (t && conMarca) out[n] = true; } // true es una marca, no un nivel
    else if (NIVELES_VALIDOS.includes(Number(t))) out[n] = Number(t);
  }
  return out;
}

function limpiarMarcados(m) {
  const agregados = limpiarNiveles(m && m.agregados, true);
  const quitados = [...new Set((m && Array.isArray(m.quitados) ? m.quitados : []).map(String).filter(Boolean))];
  const niveles = limpiarNiveles(m && m.niveles);
  return { agregados, quitados, niveles };
}

function limpiarFuentes(list) {
  const out = [];
  const vistas = new Set();
  for (const f of Array.isArray(list) ? list : []) {
    const url = String((f && typeof f === 'object' ? f.url : f) || '').trim();
    if (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) || vistas.has(url)) continue;
    vistas.add(url);
    const nombre = f && typeof f === 'object' && f.nombre ? String(f.nombre).trim().slice(0, 80) : '';
    out.push(nombre ? { url, nombre } : { url });
  }
  return out;
}

module.exports = { limpiarMarcados, limpiarFuentes };
