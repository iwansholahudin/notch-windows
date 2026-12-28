'use strict';
// Latar panel salat: gambar desain 4:3 dikonversi pada resolusi asli (native 2K) menjadi assets/kaaba.webp,
// lalu jenis scrim di index.html (#prayer-bg data-art) disesuaikan.
// Jalankan: npx electron scripts/make-background.js [path\gambar.jpeg]
// Tanpa argumen: design\kaaba-2k-new.jpeg bila ada, lalu design\kaaba-bright-bg.png (scrim "bright"), selain itu design\kaaba-3d-bg.png ("3d").
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const arg = process.argv.slice(2).find((a) => /\.(png|jpe?g|webp)$/i.test(a));
const candidates = ['kaaba-2k-new.jpeg', 'kaaba-bright-bg.png', 'kaaba-3d-bg.png'].map((n) => path.join(root, 'design', n));
const input = arg ? path.resolve(arg) : candidates.find((p) => fs.existsSync(p));
const art = /(?:bright|2k)/i.test(path.basename(input)) ? 'bright' : '3d';
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[path.extname(input).toLowerCase()];
const QUALITY = 0.91;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<title>latar</title>');
  const source = fs.readFileSync(input).toString('base64');
  const result = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:${mime};base64,${source}';
    await image.decode();
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const ratio = width / height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0, width, height);
    return { width, height, ratio, url: canvas.toDataURL('image/webp', ${QUALITY}) };
  })()`);
  if (Math.abs(result.ratio - 4 / 3) > 0.02) console.warn(`PERINGATAN: rasio ${result.ratio.toFixed(3)}, bukan 4:3; gambar akan terdistorsi.`);
  const out = path.join(root, 'assets', 'kaaba.webp');
  fs.writeFileSync(out, Buffer.from(result.url.split(',')[1], 'base64'));
  const html = path.join(root, 'src', 'renderer', 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/(<div id="prayer-bg" data-art=")[^"]*(")/, `$1${art}$2`));
  console.log(`${path.relative(root, input)} -> assets/kaaba.webp (${result.width}x${result.height}, ${fs.statSync(out).size} byte, q=${QUALITY}), scrim "${art}"`);
  app.quit();
});
