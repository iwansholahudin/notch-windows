'use strict';
// Hanya untuk uji: dimuat lewat scripts/spy-entry.js. Mencatat setiap pemakaian Notification OS (toast)
// di proses utama ke berkas NOTCH_NOTIFY_LOG. Aplikasi tidak boleh memakainya sama sekali:
// berkas harus tetap hanya berisi "SPY-AKTIF".
const fs = require('node:fs');
const electron = require('electron');
const log = process.env.NOTCH_NOTIFY_LOG;
const note = (what) => log && fs.appendFileSync(log, `${what}\n`);
const N = electron.Notification;
let wrapped = 0;
if (N && N.prototype) {
  for (const method of ['show', 'close']) {
    const original = N.prototype[method];
    if (typeof original !== 'function') continue;
    N.prototype[method] = function spy(...args) {
      note(`Notification.${method}`);
      return original.apply(this, args);
    };
    if (N.prototype[method] !== original) wrapped++;
  }
}
note(wrapped === 2 ? 'SPY-AKTIF' : 'SPY-GAGAL');
