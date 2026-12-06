'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const adzan = require('../src/main/adzan');
const { settingsStore, migrateSettings } = require('../src/main/store');
const { testEnv } = require('../scripts/testenv');

const fakeCrypto = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decryptString: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notch-safe-'));
const all = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true };

test('adzan: tanpa setelan tersimpan, kelima waktu aktif', () => {
  const store = settingsStore(path.join(tmp(), 'settings.dat'), fakeCrypto);
  assert.equal(store.get().adzanEnabled, true);
  assert.deepEqual(store.get().adzanPrayers, all);
});

test('adzan: setelan lama tanpa bagian adzan, kosong, atau tidak lengkap: yang belum ada aktif, pilihan eksplisit dihormati', () => {
  assert.deepEqual(adzan.normalizePrayers(undefined), all);
  assert.deepEqual(adzan.normalizePrayers(null), all);
  assert.deepEqual(adzan.normalizePrayers('x'), all);
  assert.deepEqual(adzan.normalizePrayers({}), all);
  assert.deepEqual(adzan.normalizePrayers({ maghrib: 'tidak', isha: null, fajr: 0 }), all);
  assert.deepEqual(adzan.normalizePrayers({ maghrib: false }), { ...all, maghrib: false }); // pilihan pengguna tidak ditimpa
  const file = path.join(tmp(), 'settings.dat');
  const first = settingsStore(file, fakeCrypto);
  first.set({ adzanPrayers: { fajr: true, maghrib: false }, adzanEnabled: 'ya' }); // simpanan rusak/lama
  const reloaded = settingsStore(file, fakeCrypto);
  assert.deepEqual(reloaded.get().adzanPrayers, { ...all, maghrib: false });
  assert.equal(reloaded.get().adzanEnabled, true);
});

test('adzan: migrasi settings.json lama (tanpa adzan) membuat kelima waktu aktif', () => {
  const dir = tmp();
  const oldFile = path.join(dir, 'settings.json');
  fs.writeFileSync(oldFile, JSON.stringify({ locationMode: 'manual', manual: { city: 'Bandung', lat: -6.9, lon: 107.6 }, notifications: false }));
  const settings = settingsStore(path.join(dir, 'settings.dat'), fakeCrypto);
  migrateSettings(oldFile, path.join(dir, 'settings.dat'), settings);
  assert.deepEqual(settings.get().adzanPrayers, all);
  assert.equal(settings.get().adzanEnabled, true);
  assert.equal(settings.get().manual.city, 'Bandung');
});

test('adzan: bawaan tidak ikut berubah saat pengaturan diubah', () => {
  const a = settingsStore(path.join(tmp(), 'a.dat'), fakeCrypto);
  a.get().adzanPrayers.maghrib = false; // mutasi tidak sengaja
  assert.deepEqual(adzan.DEFAULTS.adzanPrayers, all);
  assert.deepEqual(settingsStore(path.join(tmp(), 'b.dat'), fakeCrypto).get().adzanPrayers, all);
});

test('skrip uji hanya boleh memakai folder data sementara, bukan data pengguna', () => {
  const real = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'NotchWindows');
  assert.throws(() => testEnv(real), /tidak aman/);
  assert.throws(() => testEnv(path.join(real, 'adzan')), /tidak aman/);
  assert.throws(() => testEnv(path.dirname(real)), /tidak aman/);
  assert.throws(() => testEnv(''), /tidak aman/);
  assert.throws(() => testEnv(undefined), /tidak aman/);
  assert.throws(() => testEnv(path.join(os.homedir(), 'Documents')), /tidak aman/);
  const ok = tmp();
  const env = testEnv(ok, { X: '1' });
  assert.equal(env.NOTCH_DATA_DIR, path.resolve(ok));
  assert.equal(env.NOTCH_E2E, '1');
  assert.equal(env.X, '1');
});

test('setiap skrip uji yang menjalankan aplikasi memakai testEnv (folder data terpisah)', () => {
  const dir = path.join(__dirname, '..', 'scripts');
  const checked = [];
  for (const name of fs.readdirSync(dir).filter((n) => /^(e2e|screenshots).*\.js$/.test(n))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.match(text, /require\('\.\/testenv'\)/, `${name} harus memakai testenv`);
    // Setiap spawn(...) aplikasi membawa env: testEnv(...) (kecuali pemutar tiruan dan uji penolakan build rilis).
    for (const m of text.matchAll(/spawn\(([^;]*?)\);/gs)) {
      const call = m[1];
      if (/test-fixtures|release,/.test(call) || /process\.execPath/.test(call)) continue;
      assert.match(call, /testEnv\(/, `${name}: spawn tanpa testEnv: ${call.slice(0, 80)}`);
    }
    checked.push(name);
  }
  assert.ok(checked.includes('e2e.js') && checked.includes('e2e-packaged.js') && checked.includes('e2e-media.js'));
  assert.ok(!/NOTCH_DATA_DIR: *process\.env\.APPDATA/.test(fs.readFileSync(path.join(dir, 'e2e.js'), 'utf8')));
});
