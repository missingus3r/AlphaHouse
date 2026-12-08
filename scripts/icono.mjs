// El Explorador guarda los íconos en caché por ruta: si assets/alphahouse.ico cambia sin cambiar de ruta, el
// acceso directo sigue mostrando el viejo (refrescar con ie4uinit no alcanza). Por eso el acceso directo apunta a
// una copia con la huella del contenido en el nombre: ícono nuevo, ruta nueva. Las copias anteriores no se borran:
// puede haber otro acceso directo usándolas (pesan unos 28 KB y solo se suma una cuando cambia el ícono).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Copia el ícono a `dir` como icono-<huella>.ico y devuelve esa ruta (o la original si no existe). */
export function iconoConHuella(src, dir) {
  if (!fs.existsSync(src)) return src;
  const buf = fs.readFileSync(src);
  const icon = path.join(dir, `icono-${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8)}.ico`);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(icon)) fs.writeFileSync(icon, buf);
  return icon;
}
