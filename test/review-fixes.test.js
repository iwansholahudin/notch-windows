'use strict';
// Perbaikan review keamanan: N15 (stripHtml tidak boleh kuadratik) dan hook uji (hanya mode dev, hanya 127.0.0.1).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripHtml, extractText, maskCodes, isOtp } = require('../src/main/otp');
const { testHooks, fakeGoogleUrl } = require('../src/main/testhooks');

const root = path.join(__dirname, '..');

// Masing-masing 200 KB; sebelum perbaikan: '<' 32 s, '<b' 39 s, '<style' 9,6 s.
for (const unit of ['<', '<b', '<style', '<!--', '<script ', '<head', '<a href="x"', '<br    ', '&#', '<b <b ']) {
  test(`N15: stripHtml 200 KB ${JSON.stringify(unit)} berulang selesai < 100 ms`, () => {
    const html = unit.repeat(Math.ceil(200000 / unit.length));
    const start = performance.now();
    stripHtml(html);
    const ms = performance.now() - start;
    assert.ok(ms < 100, `${ms.toFixed(1)} ms`);
  });
}

test('N15: email HTML 200 KB lewat extractText dan penyamaran tetap cepat', () => {
  const data = Buffer.from('<p>Kode 123456 <b'.repeat(12000)).toString('base64url');
  const start = performance.now();
  const text = extractText({ mimeType: 'text/html', body: { data } });
  maskCodes(text, true);
  isOtp('Kode', text, 'a', '');
  assert.ok(performance.now() - start < 300, `${(performance.now() - start).toFixed(1)} ms`);
});

test('N15: hasil stripHtml tetap sama untuk HTML biasa', () => {
  assert.equal(
    stripHtml('<html><head><title>x</title><style>p{}</style></head><body><p>Halo <b>Budi</b>,</p><!-- komentar --><SCRIPT>alert(1)</SCRIPT><styles>tetap</styles><p>Rapat <a href="https://x.test">di sini</a></p><img src="https://p.test/a.gif"><p>Salam &amp; doa</p></body></html>'),
    ' Halo Budi,\ntetap Rapat di sini\nSalam & doa\n'
  );
  assert.equal(stripHtml('a<style>tanpa penutup <p>rahasia'), 'a ', 'blok tanpa penutup: sisanya dibuang');
  assert.equal(stripHtml('teks <a href="terpotong'), 'teks ', 'tag terpotong di ujung dibuang');
  assert.ok(stripHtml(`<p>${'x'.repeat(60000)}</p>`).length <= 50000, 'HTML dipotong ke 50 KB');
});

test('hook uji: Google tiruan hanya http://127.0.0.1:<port>', () => {
  assert.equal(fakeGoogleUrl('http://127.0.0.1:4567'), 'http://127.0.0.1:4567');
  for (const bad of ['https://127.0.0.1:4567', 'http://localhost:4567', 'http://127.0.0.1:4567/x', 'http://127.0.0.1', 'http://127.0.0.1:0', 'http://127.0.0.1:99999',
    'http://127.0.0.1.evil.test:80', 'http://evil.test', 'http://127.0.0.1:80@evil.test', '', null, undefined]) {
    assert.equal(fakeGoogleUrl(bad), null, String(bad));
  }
});

test('hook uji: mati bila dimuat dari app.asar, tanpa folder uji, atau folder uji = data pengguna', () => {
  const env = { NOTCH_TEST_GOOGLE: 'http://127.0.0.1:4567', NOTCH_TEST_BROWSER_LOG: 'C:\\t\\b.log', NOTCH_TEST_HELPER: 'C:\\t\\h.ps1', NOTCH_TEST_INSTALL_DIR: 'C:\\t\\app' };
  const real = 'C:\\Users\\x\\AppData\\Roaming\\NotchWindows';
  const off = { google: null, browserLog: null, helper: null, installDir: null };
  assert.deepEqual(testHooks({ fromAsar: false, testDataDir: 'C:\\Temp\\uji', env, realDataDir: real }), { google: env.NOTCH_TEST_GOOGLE, browserLog: env.NOTCH_TEST_BROWSER_LOG, helper: env.NOTCH_TEST_HELPER, installDir: env.NOTCH_TEST_INSTALL_DIR });
  assert.deepEqual(testHooks({ fromAsar: true, testDataDir: 'C:\\Temp\\uji', env, realDataDir: real }), off);
  assert.deepEqual(testHooks({ fromAsar: false, testDataDir: null, env, realDataDir: real }), off);
  assert.deepEqual(testHooks({ fromAsar: false, testDataDir: real.toUpperCase(), env, realDataDir: real }), off);
  assert.equal(testHooks({ fromAsar: false, testDataDir: 'C:\\Temp\\uji', env: { NOTCH_TEST_GOOGLE: 'http://evil.test' }, realDataDir: real }).google, null);
});

test('hook uji: main.js hanya membaca NOTCH_TEST_* lewat testhooks.js', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main', 'main.js'), 'utf8');
  assert.doesNotMatch(main, /process\.env\.NOTCH_TEST_/);
  assert.match(main, /const hooks = testHooks\(\{ fromAsar, testDataDir,/);
});

// Bug QA #4 dan #5 (pop-up email). Perilaku nyata diuji di scripts/e2e-mail.js; ini penjaga kode.
test('bug #4: menutup pop-up memberi tenggang supaya ✕ tidak menciutkan panel', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main', 'main.js'), 'utf8');
  assert.match(main, /READER_GRACE_MS = [1-9]\d{3}/);
  assert.match(main, /Date\.now\(\) < readerGraceUntil/);
  assert.match(main, /if \(wasOpen && !reader\) readerGraceUntil/);
});

test('bug #5: subjek pop-up tidak dipotong tanpa tanda (membungkus, bisa digulir, ada tooltip)', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'renderer', 'style.css'), 'utf8');
  const rule = /#reader-subject \{([^}]*)\}/.exec(css)[1];
  assert.doesNotMatch(rule, /overflow: hidden/);
  assert.match(rule, /overflow-y: auto/);
  assert.match(fs.readFileSync(path.join(root, 'src', 'renderer', 'renderer.js'), 'utf8'), /reader-subject'\)\.title = m\.subject/);
});

// Bug QA #7 (encoding): tanpa BOM, tanpa mojibake (UTF-8 yang terbaca sebagai Windows-1252) di kode sumber.
test('bug #7: src/ tanpa BOM dan tanpa pola mojibake', () => {
  const files = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (/\.(js|html|css)$/.test(name)) files.push(full);
    }
  };
  walk(path.join(root, 'src'));
  assert.ok(files.length >= 10);
  const mojibake = /â€|âš|â†|âœ|Ã[\x80-\xbf]|Â[\xa0-\xbf]/;
  for (const file of files) {
    const buf = fs.readFileSync(file);
    const rel = path.relative(root, file);
    assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), `${rel}: ber-BOM`);
    assert.doesNotMatch(buf.toString('utf8'), mojibake, `${rel}: teks rusak`);
  }
});

// Bug QA #6 (kosmetik): scrollbar hanya muncul bila subjek lebih dari 4 baris (4 x 15 px + 2 px toleransi DPI).
test('bug #6: subjek 4 baris (16 px) muat di max-height 64 px; scrollbar hanya bila lebih dari 4 baris', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'renderer', 'style.css'), 'utf8');
  const rule = /#reader-subject \{([^}]*)\}/.exec(css)[1];
  assert.match(rule, /line-height: 16px/);
  assert.match(rule, /max-height: 64px/);
  assert.match(rule, /overflow-y: auto/);
});
