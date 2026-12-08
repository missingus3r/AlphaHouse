#!/usr/bin/env node
// Trae todos los avisos de InfoCasas de los barrios marcados (venta y alquiler) y los deja como pines: suma los
// nuevos, registra los cambios de precio y vence los que ya no están. Los descartados no vuelven.
//
//   node tools/barrer.mjs                  todas las zonas marcadas
//   node tools/barrer.mjs "Buceo"          una sola (barrio, privado o semiprivado marcado; GATED: todos los privados)
//   node tools/barrer.mjs --comprobar      revisa que los nombres de data/infocasas.json sigan valiendo (no carga nada)
//   --desde-app                            lo lanza la app: se cancela cerrando o escribiendo en la entrada
//
// Lee listados permitidos por el robots.txt, con una pausa de 1,5 s entre pedidos. Si el portal bloquea o pide un
// captcha, para y lo dice. Por dónde va y el último resultado quedan en data/barrido.json. Ctrl+C guarda lo leído y sale.
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { barrer, enCursoVivo } from './barrido.mjs';
import { leer } from './ficha.mjs';
import { leerListado, permitida, urlListado } from './infocasas.mjs';
import { conPines, DATA } from './pines.mjs';
import { contexto } from './ubicar.mjs';

const { escribirJSON, leerJSON } = createRequire(import.meta.url)('../app/almacen.js');
export const ESTADO = path.join(DATA, 'barrido.json');
const UA = 'Mozilla/5.0 (compatible; AlphaHouse; app personal de escritorio)';
const PAUSA_MS = 1500;

let ultimoPedido = 0;
async function pausa() {
  const falta = ultimoPedido + PAUSA_MS - Date.now();
  if (falta > 0) await sleep(falta);
  ultimoPedido = Date.now();
}
async function pedir(url) {
  await pausa();
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-UY,es;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  return { final: r.url || url, status: r.status, html: await r.text() };
}
async function verificar(urls) {
  const out = [];
  for (const u of urls) { await pausa(); out.push(await leer(u)); }
  return out;
}

async function comprobar() {
  const c = contexto();
  let mal = 0;
  for (const slug of Object.keys(c.tabla.slugs)) {
    const url = urlListado({ operacion: 'venta', slug });
    let r;
    if (!permitida(url)) r = { estado: 'no permitida' };
    else { try { r = leerListado({ pedida: url, ...(await pedir(url)) }); } catch (e) { r = { estado: 'error', motivo: e.message }; } }
    if (r.estado === 'bloqueado') { console.log(`Bloqueado (${r.motivo}): se para acá.`); process.exitCode = 1; return; }
    if (r.estado !== 'ok' || !r.total) { mal++; console.log(`✗ ${slug}: ${r.estado}${r.motivo ? ` (${r.motivo})` : ''}${r.estado === 'ok' ? ' sin avisos en venta' : ''}`); }
  }
  console.log(mal ? `${mal} para mirar en data/infocasas.json` : 'Todos los nombres valen.');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--comprobar')) return comprobar();
  const desdeApp = args.includes('--desde-app');
  const zona = args.filter((a) => !a.startsWith('--')).join(' ') || undefined;
  const previo = leerJSON(ESTADO, {}) || {};
  if (enCursoVivo(previo)) { console.error('Ya hay un barrido corriendo.'); process.exitCode = 3; return; }

  let cancelado = false;
  const cancelar = () => { cancelado = true; };
  process.on('SIGINT', cancelar);
  process.on('SIGTERM', cancelar);
  if (desdeApp) { process.stdin.on('data', cancelar); process.stdin.on('end', cancelar); process.stdin.on('error', cancelar); process.stdin.resume(); }

  const desde = new Date().toISOString();
  const base = { pid: process.pid, desde, zona: zona || null };
  let estado = { ...previo, en_curso: { ...base, latido: desde, etapa: 'empezando' } };
  const escribir = () => { try { escribirJSON(ESTADO, estado); } catch {} };
  escribir();
  let ultimaLinea = '';
  const avisar = (e) => {
    estado = { ...estado, en_curso: { ...base, ...e, latido: new Date().toISOString() } };
    escribir();
    const linea = e.etapa === 'bajas' ? `Comprobando bajas: ${e.hechas + 1} de ${e.total}` : `${e.barrio}, ${e.operacion}`;
    if (!desdeApp && linea !== ultimaLinea) { ultimaLinea = linea; console.error(e.etapa === 'bajas' ? linea : `[${e.paso}/${e.pasos}] ${linea} · ${e.leidos} avisos`); }
  };

  let res;
  try {
    res = await barrer({ c: contexto(), zona, pedir, cambiar: conPines, verificar, esperar: sleep, avisar, cancelado: () => cancelado, fecha: desde });
  } catch (e) { res = { corrida: desde, estado: 'error', nuevos: 0, cambios: 0, vencidos: 0, descartados: 0, volvieron: 0, leidos: 0, notas: [e.message] }; }
  const { cotizacion, ...resumen } = res;
  estado = { ...leerJSON(ESTADO, {}), en_curso: null, ultimo: { id: resumen.corrida, fin: new Date().toISOString(), zona: zona || null, ...resumen }, ...(cotizacion ? { cotizacion } : {}) };
  escribir();
  if (desdeApp) process.stdin.pause();

  const titulo = { listo: 'Listo', cancelado: 'Cancelado (lo leído quedó guardado)', bloqueado: 'InfoCasas bloqueó el barrido (lo leído quedó guardado)', error: 'Se cortó (lo leído quedó guardado)' }[res.estado];
  console.log(`${titulo}: ${res.nuevos} nuevos · ${res.cambios} cambiaron de precio · ${res.vencidos} vencidos · ${res.volvieron} volvieron · ${res.descartados} descartados salteados · ${res.leidos} avisos leídos`);
  if (res.notas.length) console.log(res.notas.map((n) => `  - ${n}`).join('\n'));
  if (res.estado === 'error') process.exitCode = 1;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await main();
