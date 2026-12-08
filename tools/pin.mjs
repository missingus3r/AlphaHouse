#!/usr/bin/env node
// Gestiona los pines del mapa (data/pins.json). El mapa se actualiza solo al cambiar el archivo.
//
//   node tools/pin.mjs add data/inbox/lote.json      agrega un pin o una lista de pines desde un archivo
//   node tools/pin.mjs add --json '{"titulo":...}'    agrega desde un JSON en línea
//   node tools/pin.mjs list [--json] [--vencidas | --descartados] [--barrio <b>] [--tipo <t>] [--operacion <o>]
//                           [--origen barrido|busqueda] [--limite <n>]   lista pines (100 si no se dice otra cosa)
//   node tools/pin.mjs remove <id> [<id>...]          descarta pines por id: no vuelven solos (los vuelve reactivar)
//   node tools/pin.mjs vencer <id> [motivo]           pasa un pin a vencidas (sale del mapa)
//   node tools/pin.mjs reactivar <id>                 lo vuelve a poner en el mapa (vencido o descartado)
//   node tools/pin.mjs precio <id> <monto> [USD|UYU]  registra un precio nuevo (con histórico y aviso)
//   node tools/pin.mjs where <lat> <lon>              dice en qué barrio cae un punto
//   node tools/pin.mjs clear --yes                    borra todos los pines (también vencidos y descartados)
//
// Campos de un pin (los marcados * son obligatorios):
//   titulo*, url*, lat*, lon*, precision* (exacta | calle | aproximada), ubicacion_fuente*,
//   tipo (casa | apartamento | proyecto | terreno | otro), operacion (venta | alquiler),
//   precio (número), moneda (USD | UYU), direccion, dormitorios, banos, m2, fuente, descripcion
// Volver a cargar una publicación que ya está actualiza sus datos: si cambió el precio queda en el
// histórico, y si estaba vencida vuelve al mapa; si la descartó el usuario, no. Para revisar: node tools/revisar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { where } from './barrio.mjs';
import { activo, ahora, conPines, descartado, descartar, leerPines, mismaPublicacion, mismo, normalize, reactivar, readJSON, registrarPrecio, variacion, vencer, vencido } from './pines.mjs';

const [cmd, ...args] = process.argv.slice(2);
const pins = leerPines();
const plata = (p) => (p.precio != null ? `${p.moneda || 'USD'} ${Number(p.precio).toLocaleString('es-UY')}` : 'consultar');
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Cambia un pin por id (releyendo el archivo) y devuelve el pin y lo que devuelva `fn`. */
function cambiar(id, fn) {
  let r, p;
  conPines((lista) => {
    p = lista.find((x) => x.id === id);
    if (!p) return undefined;
    r = fn(p);
    return lista;
  });
  if (!p) { console.error(`No hay ningún pin con id ${id}.`); process.exit(1); }
  return { p, r };
}

if (cmd === 'add') {
  let input;
  if (args[0] === '--json') input = JSON.parse(args.slice(1).join(' '));
  else if (args[0]) input = readJSON(path.resolve(process.cwd(), args[0]), undefined);
  else { console.error('Uso: node tools/pin.mjs add <archivo.json> | --json \'{...}\''); process.exit(2); }
  if (input === undefined) { console.error(`No pude leer JSON válido de ${args[0]}`); process.exit(2); }
  const items = Array.isArray(input) ? input : [input];
  let added = 0, updated = 0, failed = 0, saltados = 0, enMapa = 0;
  const listos = [];
  for (const raw of items) {
    const { pin, errs } = normalize(raw);
    if (errs) { failed++; console.log(`✗ ${raw.titulo || raw.url || '(sin título)'}: ${errs.join('; ')}`); } else listos.push(pin);
  }
  conPines((pins) => {
    for (const pin of listos) cargar(pins, pin);
    enMapa = pins.filter(activo).length;
    return added || updated ? pins : undefined;
  });
  function cargar(pins, pin) {
    // Descartarla vale para las dos operaciones, diga lo que diga el pin.
    const tirada = pins.find((x) => descartado(x) && (x.id === pin.id || mismaPublicacion(x, pin)));
    if (tirada) {
      saltados++;
      console.log(`– ${tirada.id}  ${pin.titulo}: la descartó el usuario, no se vuelve a cargar`);
      return;
    }
    const i = pins.findIndex((x) => x.id === pin.id || (pin.operacion ? mismo(x, pin) : mismaPublicacion(x, pin)));
    let nota = '';
    if (i >= 0) {
      const prev = pins[i];
      // Los datos nuevos pisan a los viejos, salvo el precio: ese pasa por el histórico.
      const merged = { ...prev, ...pin, id: prev.id, agregado: prev.agregado, precio: prev.precio, moneda: prev.moneda };
      delete merged.origen; // lo que corrige Claude ya no lo pisa el barrido
      const c = registrarPrecio(merged, pin.precio, pin.moneda);
      if (c) nota += ` · cambió de precio: ${c.moneda_anterior} ${c.anterior.toLocaleString('es-UY')} → ${c.moneda} ${c.actual.toLocaleString('es-UY')}`;
      if (vencido(prev)) { reactivar(merged); nota += ' · estaba vencida: vuelve al mapa'; }
      pins[i] = merged;
      updated++;
    } else { pins.push({ tipo: 'otro', ...pin }); added++; }
    console.log(`✓ ${pin.id}  ${pin.titulo}  →  ${pin.barrio || 'sin barrio'} (${pin.lat}, ${pin.lon}, ${pin.precision})${nota}`);
  }
  console.log(`\nAgregados: ${added} · actualizados: ${updated} · rechazados: ${failed}${saltados ? ` · descartados que no se cargan: ${saltados}` : ''} · en el mapa: ${enMapa}`);
  process.exit(failed && !added && !updated ? 1 : 0);
} else if (cmd === 'list') {
  const opcion = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const cual = args.includes('--vencidas') ? vencido : args.includes('--descartados') ? descartado : activo;
  const barrio = norm(opcion('--barrio')), tipo = opcion('--tipo'), operacion = opcion('--operacion'), origen = opcion('--origen');
  const todos = pins.filter((p) => cual(p) && (!barrio || norm(p.barrio).startsWith(barrio)) && (!tipo || p.tipo === tipo)
    && (!operacion || (p.operacion || 'venta') === operacion) && (!origen || (p.origen === 'barrido' ? 'barrido' : 'busqueda') === origen));
  const lista = todos.slice(0, Number(opcion('--limite')) || 100);
  if (args.includes('--json')) { console.log(JSON.stringify(lista, null, 2)); process.exit(0); }
  if (!lista.length) console.log(cual === vencido ? 'No hay pines vencidos.' : cual === descartado ? 'No hay pines descartados.' : 'No hay pines.');
  for (const p of lista) {
    const v = variacion(p.cambio_precio);
    const cambio = p.cambio_precio ? ` (antes ${p.cambio_precio.moneda_anterior} ${p.cambio_precio.anterior.toLocaleString('es-UY')}${v != null ? `, ${v > 0 ? '+' : ''}${v} %` : ''})` : '';
    const venc = vencido(p) ? ` · vencida el ${(p.vencida?.fecha || '').slice(0, 10)}: ${p.vencida?.motivo || ''}` : descartado(p) ? ` · descartada el ${(p.descartada?.fecha || '').slice(0, 10)}` : '';
    console.log(`${p.id}  [${p.tipo}] ${p.titulo} · ${plata(p)}${cambio} · ${p.barrio || '?'} · ${p.precision}${venc}\n            ${p.url}`);
  }
  if (todos.length > lista.length) console.log(`\nSe muestran ${lista.length} de ${todos.length}: filtrá (--barrio, --tipo, --operacion, --origen) o subí el tope (--limite).`);
} else if (cmd === 'remove') {
  const ids = new Set(args);
  let n = 0, quedan = 0;
  conPines((lista) => {
    // Las dos operaciones de una misma publicación se van juntas.
    const elegidos = lista.filter((p) => ids.has(p.id));
    for (const p of lista) if (!descartado(p) && elegidos.some((e) => e === p || mismaPublicacion(e, p))) { descartar(p, ahora()); n++; }
    quedan = lista.filter(activo).length;
    return n ? lista : undefined;
  });
  console.log(`Descartados: ${n} (no vuelven en el próximo barrido; los vuelve "reactivar") · quedan ${quedan} en el mapa`);
} else if (cmd === 'vencer') {
  const [id, ...motivo] = args;
  const { p, r } = cambiar(id, (x) => !descartado(x) && vencer(x, motivo.join(' ') || 'la publicación ya no está'));
  if (!r) console.log(`${p.titulo} está descartada por el usuario: no se toca.`);
  else console.log(`Vencida: ${p.titulo} (${p.vencida.motivo}). Sale del mapa y queda en la lista de vencidas.`);
} else if (cmd === 'reactivar') {
  const { p } = cambiar(args[0], reactivar);
  console.log(`De vuelta en el mapa: ${p.titulo}`);
} else if (cmd === 'precio') {
  const [id, monto, moneda] = args;
  const { p, r: c } = cambiar(id, (x) => { x.revisada = ahora(); return registrarPrecio(x, monto, moneda); });
  console.log(c ? `Precio de ${p.titulo}: ${c.moneda_anterior} ${c.anterior.toLocaleString('es-UY')} → ${c.moneda} ${c.actual.toLocaleString('es-UY')} (queda en el histórico).` : `Sin cambios: ${p.titulo} sigue en ${plata(p)}.`);
} else if (cmd === 'where') {
  const [lat, lon] = args.map(Number);
  console.log(JSON.stringify(where(lat, lon)));
} else if (cmd === 'clear') {
  if (!args.includes('--yes')) { console.error('Para borrar todos los pines: node tools/pin.mjs clear --yes'); process.exit(2); }
  conPines(() => []);
  console.log('Pines borrados.');
} else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1).filter((l) => l.startsWith('//') && !l.includes('----------')).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
