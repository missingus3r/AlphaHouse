// Genera el ícono de AlphaHouse desde assets/icon.svg: assets/alphahouse.png (256 px, para la ventana) y
// assets/alphahouse.ico (16 a 256 px, para el acceso directo). Se corre una vez, cuando cambia el diseño:
//   npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const RENDER = 1024;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ width: RENDER, height: RENDER, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  win.webContents.setFrameRate(10);
  const html = `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`;
  // Con render fuera de pantalla, cada cuadro llega por "paint" con transparencia.
  const frame = new Promise((resolve) => win.webContents.on('paint', (_e, _dirty, image) => { if (!image.isEmpty()) resolve(image); }));
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const image = await frame;
  const pngs = SIZES.map((s) => image.resize({ width: s, height: s, quality: 'best' }).toPNG());
  fs.writeFileSync(path.join(ROOT, 'assets', 'alphahouse.png'), pngs[SIZES.indexOf(256)]);

  // ICO con los PNG adentro (válido desde Windows Vista): cabecera, directorio y las imágenes.
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(SIZES.length, 4);
  const dir = Buffer.alloc(16 * SIZES.length);
  let offset = header.length + dir.length;
  SIZES.forEach((s, i) => {
    const o = i * 16;
    dir.writeUInt8(s >= 256 ? 0 : s, o);
    dir.writeUInt8(s >= 256 ? 0 : s, o + 1);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(pngs[i].length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(ROOT, 'assets', 'alphahouse.ico'), Buffer.concat([header, dir, ...pngs]));
  console.log(`Ícono generado: assets/alphahouse.ico (${SIZES.join(', ')} px) y assets/alphahouse.png`);
  app.quit();
});
