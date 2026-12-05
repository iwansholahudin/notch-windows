'use strict';
// Pemutar tiruan: mendaftarkan sesi media Windows dengan judul, sampul, dan tombol.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const os = require('node:os');

app.setPath('userData', path.join(os.tmpdir(), 'notch-test-player'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  win.loadFile(path.join(__dirname, 'index.html'));
});
