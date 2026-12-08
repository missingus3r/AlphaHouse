#!/usr/bin/env node
// Revisa las publicaciones que ya están en el mapa. Las que vencieron pasan a vencidas (salen del mapa y
// quedan en la lista de vencidas de la pestaña Pines); las que cambiaron de precio guardan el histórico y
// dejan un aviso en el mapa hasta que el usuario lo marca como visto.
//
//   node tools/revisar.mjs                 revisa las activas que no mantiene el barrido y guarda los cambios
//   node tools/revisar.mjs <id> [<id>...]  solo esas
//   node tools/revisar.mjs --vencidas      también mira las vencidas (si volvieron a estar, las reactiva)
//   node tools/revisar.mjs --simular       no guarda nada: solo dice qué haría
//   node tools/revisar.mjs --json          el resumen en JSON
//
// Usa el lector de ficha.mjs: una página por publicación, con pausa entre pedidos al mismo sitio (≈1,5 s
// por publicación del mismo portal). Un sitio que bloquea (429, 403, captcha) no se vuelve a pedir en la corrida.
// A los que no tenían fotos se las pone, aunque no pueda decidir si siguen. Lo que no puede decidir (portal bloqueado, página que no dice si
// sigue publicada) queda en "sin decidir": abrila y decidí con pin.mjs vencer | precio | reactivar.
import { leerVarias } from './ficha.mjs';
import { ahora, conPines, descartado, leerPines, paraRevisar, ponerFotos, reactivar, registrarPrecio, variacion, vencer, vencido } from './pines.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const ids = args.filter((a) => !a.startsWith('--'));
const simular = flags.has('--simular');

const pins = leerPines();
const elegidos = paraRevisar(pins, { ids, vencidas: flags.has('--vencidas') });
if (!elegidos.length) {
  console.log(ids.length ? 'No encontré esos ids.' : 'No hay publicaciones para revisar: las demás las mantiene el barrido (node tools/barrer.mjs).');
  process.exit(0);
}

const fecha = ahora();
const plata = (m, n) => `${m} ${Number(n).toLocaleString('es-UY')}`;
const res = { revisadas: 0, vencidas: [], volvieron: [], cambios_precio: [], sin_precio: [], sin_cambios: 0, sin_decidir: [], fotos: 0, bloqueados: new Set() };
// Lo que hay que hacerle a cada pin revisado. Se aplica al final sobre el archivo releído, por si mientras
// tanto se agregaron o quitaron pines (la app o Claude).
const tareas = new Map();
const tarea = (p, fn) => { tareas.set(p.id, fn); return fn(structuredClone(p)); };

console.error(`Revisando ${elegidos.length} publicaciones…`);
await leerVarias(elegidos.map((p) => p.url), (r, n) => {
  const p = elegidos[n];
  const tag = `[${n + 1}/${elegidos.length}]`;
  const base = { id: p.id, titulo: p.titulo, url: p.url };
  res.revisadas++;
  if (r.publicacion === 'vencida') {
    if (vencido(p)) {
      tarea(p, (x) => { x.revisada = fecha; });
      console.error(`${tag} sigue vencida: ${p.titulo}`);
      return;
    }
    tarea(p, (x) => { vencer(x, r.motivo, fecha); x.revisada = fecha; });
    res.vencidas.push({ ...base, motivo: r.motivo });
    console.error(`${tag} ✗ vencida (${r.motivo}): ${p.titulo}`);
    return;
  }
  if (r.publicacion === 'activa') {
    const precio = r.pin?.precio, moneda = r.pin?.moneda;
    const hecho = tarea(p, (x) => {
      const volvio = vencido(x);
      if (volvio) reactivar(x);
      const cambio = registrarPrecio(x, precio, moneda, fecha);
      x.revisada = fecha;
      // Las fotos se completan si no tenía (los que se cargaron antes de que existieran).
      return { volvio, cambio, fotos: ponerFotos(x, r.pin?.fotos) };
    });
    if (hecho.fotos) res.fotos++;
    if (hecho.volvio) res.volvieron.push(base);
    if (hecho.cambio) {
      const v = variacion(hecho.cambio);
      res.cambios_precio.push({ ...base, ...hecho.cambio, variacion: v });
      console.error(`${tag} $ cambió de precio: ${plata(hecho.cambio.moneda_anterior, hecho.cambio.anterior)} → ${plata(hecho.cambio.moneda, hecho.cambio.actual)}${v != null ? ` (${v > 0 ? '+' : ''}${v} %)` : ''}: ${p.titulo}`);
    } else {
      res.sin_cambios++;
      console.error(`${tag} ✓ ${hecho.volvio ? 'volvió a estar publicada' : 'sin cambios'}: ${p.titulo}`);
    }
    if (precio == null && p.precio != null) res.sin_precio.push(base);
    return;
  }
  const motivo = r.publicacion === 'dudosa' ? r.motivo : r.avisos?.[0] || r.estado;
  res.sin_decidir.push({ ...base, motivo });
  if (r.estado === 'bloqueado') { try { res.bloqueados.add(new URL(p.url).hostname); } catch {} }
  // Aunque no se sepa si sigue, la página se leyó: las fotos sirven igual.
  if (r.pin?.fotos && tarea(p, (x) => ponerFotos(x, r.pin.fotos))) res.fotos++;
  console.error(`${tag} ? sin decidir (${motivo}): ${p.titulo}`);
});

if (!simular && tareas.size) {
  // Lo que se descartó mientras tanto queda descartado.
  conPines((fresco) => { for (const x of fresco) if (!descartado(x)) tareas.get(x.id)?.(x); return fresco; });
}

if (flags.has('--json')) {
  console.log(JSON.stringify({ ...res, bloqueados: [...res.bloqueados], guardado: !simular }, null, 2));
} else {
  const l = [];
  l.push(`Revisadas: ${res.revisadas} · vencidas: ${res.vencidas.length} · cambiaron de precio: ${res.cambios_precio.length} · sin cambios: ${res.sin_cambios} · sin decidir: ${res.sin_decidir.length}${res.fotos ? ` · con fotos nuevas: ${res.fotos}` : ''}${simular ? ' (simulado: no se guardó nada)' : ''}`);
  if (res.bloqueados.size) l.push('', `Bloquearon (429, 403 o captcha) y no se les pidió nada más en esta corrida: ${[...res.bloqueados].join(', ')}. No insistas hoy.`);
  if (res.vencidas.length) l.push('', 'Vencidas (salen del mapa y quedan en la lista de vencidas):', ...res.vencidas.map((x) => `  - ${x.titulo} — ${x.motivo}`));
  if (res.volvieron.length) l.push('', 'Estaban vencidas y volvieron a estar publicadas:', ...res.volvieron.map((x) => `  - ${x.titulo}`));
  if (res.cambios_precio.length) {
    l.push('', 'Cambios de precio (quedan en el histórico, con aviso en el mapa):');
    for (const x of res.cambios_precio) l.push(`  - ${x.titulo}: ${plata(x.moneda_anterior, x.anterior)} → ${plata(x.moneda, x.actual)}${x.variacion != null ? ` (${x.variacion > 0 ? '+' : ''}${x.variacion} %)` : ''}`);
  }
  if (res.sin_precio.length) l.push('', 'Ya no muestran precio (no se tocó el que tenían):', ...res.sin_precio.map((x) => `  - ${x.titulo}`));
  if (res.sin_decidir.length) l.push('', 'Sin decidir (abrilas y decidí con pin.mjs vencer | precio | reactivar):', ...res.sin_decidir.map((x) => `  - ${x.id}  ${x.titulo} — ${x.motivo}\n      ${x.url}`));
  console.log(l.join('\n'));
}
