'use strict';
// Semua skrip uji WAJIB memakai folder data sementara, tidak pernah data pengguna (%APPDATA%\NotchWindows).
// testEnv() menolak jalan bila folder bukan di dalam folder sementara sistem, dan menandai proses sebagai uji
// (NOTCH_E2E=1) supaya aplikasi dev berhenti sendiri bila NOTCH_DATA_DIR terlupa.
const os = require('node:os');
const path = require('node:path');

function testEnv(dataDir, extra = {}) {
  const dir = path.resolve(String(dataDir || ''));
  const temp = path.resolve(os.tmpdir());
  const real = path.resolve(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'NotchWindows');
  const inside = (child, parent) => child === parent || child.toLowerCase().startsWith(parent.toLowerCase() + path.sep);
  if (!dataDir || !inside(dir, temp) || inside(dir, real) || inside(real, dir)) {
    throw new Error(`Folder data uji tidak aman: ${dataDir}. Uji harus memakai folder sementara, bukan data pengguna.`);
  }
  return { ...process.env, NOTCH_DATA_DIR: dir, NOTCH_E2E: '1', ...extra };
}

module.exports = { testEnv };
