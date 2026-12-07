'use strict';
// Latar panel salat: gambar desain 4:3 diperkecil ke 600x450 (2x panel) menjadi assets/kaaba.webp,
// lalu jenis scrim di index.html (#prayer-bg data-art) disesuaikan.
// Jalankan: npx electron scripts/make-background.js [path\gambar.png]
// Tanpa argumen: design\kaaba-bright-bg.png bila ada (scrim "bright" 35-40%), selain itu design\kaaba-3d-bg.png ("3d", 60%).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const arg = process.argv.slice(2).find((a) => /\.(png|jpe?g|webp)$/i.test(a));
const bright = path.join(root, 'design', 'kaaba-bright-bg.png');
const input = arg ? path.resolve(arg) : fs.existsSync(bright) ? bright : path.join(root, 'design', 'kaaba-3d-bg.png');
const art = /bright/i.test(path.basename(input)) ? 'bright' : '3d';
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(input).toLowerCase()];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<title>latar</title>');
  const source = fs.readFileSync(input).toString('base64');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:${mime};base64,${source}';
    await image.decode();
    const ratio = image.naturalWidth / image.naturalHeight;
    const bitmap = await createImageBitmap(image, { resizeWidth: 600, resizeHeight: 450, resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 450;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return { ratio, url: canvas.toDataURL('image/webp', 0.86) };
  })()`);
  if (Math.abs(result.ratio - 4 / 3) > 0.02) console.warn(`PERINGATAN: rasio ${result.ratio.toFixed(3)}, bukan 4:3; gambar akan terdistorsi.`);
  const out = path.join(root, 'assets', 'kaaba.webp');
  fs.writeFileSync(out, Buffer.from(result.url.split(',')[1], 'base64'));
  const html = path.join(root, 'src', 'renderer', 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/(<div id="prayer-bg" data-art=")[^"]*(")/, `$1${art}$2`));
  console.log(`${path.relative(root, input)} -> assets/kaaba.webp (${fs.statSync(out).size} byte), scrim "${art}"`);
  app.quit();
});
