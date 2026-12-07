'use strict';
const path = require('node:path');
// Hook uji (hanya mode dev). Semua hook mati bila aplikasi dimuat dari app.asar (paket rilis, juga salinan
// paket yang exe-nya dinamai ulang), dan tidak pernah aktif tanpa folder data uji.

// Google tiruan: hanya http://127.0.0.1:<port>, tanpa path. Selain itu diabaikan (null), jadi token Gmail
// tidak pernah bisa dikirim ke server lain lewat variabel lingkungan.
function fakeGoogleUrl(value) {
  if (typeof value !== 'string') return null;
  const m = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(value);
  return m && Number(m[1]) > 0 && Number(m[1]) < 65536 ? value : null;
}

/**
 * @param fromAsar    aplikasi dimuat dari app.asar
 * @param testDataDir folder data uji (NOTCH_DATA_DIR) atau null
 * @param env         process.env
 * @param realDataDir %APPDATA%\NotchWindows: bila folder uji menunjuk ke sana, hook juga mati
 */
function testHooks({ fromAsar, testDataDir, env, realDataDir }) {
  const same = (a, b) => Boolean(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const on = Boolean(!fromAsar && testDataDir && !same(testDataDir, realDataDir));
  return {
    google: on ? fakeGoogleUrl(env.NOTCH_TEST_GOOGLE) : null,
    browserLog: on && env.NOTCH_TEST_BROWSER_LOG ? env.NOTCH_TEST_BROWSER_LOG : null,
    helper: on && env.NOTCH_TEST_HELPER ? env.NOTCH_TEST_HELPER : null,
    installDir: on && env.NOTCH_TEST_INSTALL_DIR ? env.NOTCH_TEST_INSTALL_DIR : null
  };
}

module.exports = { testHooks, fakeGoogleUrl };
