'use strict';
// Bakukan SHA256 native/MediaHelper.ps1 ke src/main/helperHash.json (ikut masuk app.asar).
// Dijalankan otomatis oleh `npm run dist`. Aplikasi menolak menjalankan helper yang hash-nya berbeda.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'native', 'MediaHelper.ps1'))).digest('hex');
fs.writeFileSync(path.join(root, 'src', 'main', 'helperHash.json'), `${JSON.stringify({ file: 'MediaHelper.ps1', sha256 }, null, 2)}\n`);
console.log(`MediaHelper.ps1 SHA256 ${sha256}`);
