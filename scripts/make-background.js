'use strict';
// Latar panel salat: design\kaaba-3d-bg.png diperkecil ke 600x450 (2x panel) menjadi WebP.
// Jalankan: npx electron scripts/make-background.js
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<title>latar</title>');
  const source = fs.readFileSync(path.join(root, 'design', 'kaaba-3d-bg.png')).toString('base64');
  const url = await win.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${source}';
    await image.decode();
    const bitmap = await createImageBitmap(image, { resizeWidth: 600, resizeHeight: 450, resizeQuality: 'high' });
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 450;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return canvas.toDataURL('image/webp', 0.86);
  })()`);
  fs.writeFileSync(path.join(root, 'assets', 'kaaba.webp'), Buffer.from(url.split(',')[1], 'base64'));
  console.log('assets/kaaba.webp', fs.statSync(path.join(root, 'assets', 'kaaba.webp')).size, 'byte');
  app.quit();
});
