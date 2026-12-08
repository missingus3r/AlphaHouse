// Huella de lo que la app carga al abrir (su código y las geometrías). Si cambia con la ventana abierta —un merge, una
// versión nueva— esa ventana quedó vieja, y el pie lo dice. Los datos del usuario, las herramientas y los textos no
// cuentan: se leen cada vez o no los usa la ventana.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATOS = ['barrios.json', 'barrios-maldonado.json', 'barrios-privados.json', 'contexto.json', 'zonas.json'];

function archivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? archivos(p) : /\.(?:js|html|css|json)$/.test(e.name) ? [p] : [];
  });
}

/** Un texto que cambia si cambia algo de lo que se carga al abrir, o null si no se puede leer. */
function huella(raiz) {
  try {
    const lista = [path.join(raiz, 'package.json'), ...archivos(path.join(raiz, 'app')), ...DATOS.map((f) => path.join(raiz, 'data', f)).filter((f) => fs.existsSync(f))].sort();
    const h = crypto.createHash('sha1');
    // Sin los \r: git puede reescribir los finales de línea sin que cambie nada.
    for (const f of lista) h.update(path.relative(raiz, f)).update('\0').update(fs.readFileSync(f, 'utf8').replace(/\r/g, '')).update('\0');
    return h.digest('hex');
  } catch { return null; }
}

module.exports = { huella };
