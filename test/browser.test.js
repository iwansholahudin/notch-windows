'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { safeUrl, findChrome, chromeArgs, createBrowser, APP_PATHS } = require('../src/main/browser');

test('URL: hanya https:// yang utuh, tanpa celah injeksi', () => {
  assert.equal(safeUrl('https://mail.google.com/mail/u/0/#inbox'), 'https://mail.google.com/mail/u/0/#inbox');
  assert.match(safeUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=1.apps.googleusercontent.com&scope=a%20b&state=x'), /^https:\/\/accounts\.google\.com\//);
  for (const bad of [
    'http://mail.google.com/', 'file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'chrome://settings', 'ms-settings:',
    '--gpu-launcher=calc.exe', ' https://x.test', 'https://x.test/ --disable-web-security', 'https://x.test/"--flag', "https://x.test/'a",
    'https://x.test/\n--flag', 'https://x.test/\u0000', 'https://user:pw@x.test/', 'https:\\\\x.test', 'HTTPS:/x.test', '', null, 42,
    `https://x.test/${'a'.repeat(5000)}`, 'https://x.test/a^b', 'https://x.test/%0A', 'https://x.test/<script>'
  ]) {
    if (bad === 'https://x.test/%0A') {
      assert.equal(safeUrl(bad), bad); // sudah ter-encode: aman sebagai satu argumen
      continue;
    }
    assert.throws(() => safeUrl(bad), /tidak valid|https/, String(bad).slice(0, 40));
  }
});

test('argumen Chrome: "--" lalu URL sebagai satu argumen', () => {
  assert.deepEqual(chromeArgs('https://x.test/a?b=1&c=2'), ['--', 'https://x.test/a?b=1&c=2']);
});

test('pemilihan Chrome: Program Files, (x86), LOCALAPPDATA, lalu App Paths; tidak ada = null', async () => {
  const env = { ProgramFiles: 'C:\\PF', 'ProgramFiles(x86)': 'C:\\PF86', LOCALAPPDATA: 'C:\\U\\Local' };
  const chrome = (base) => path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe');
  const only = (...files) => (f) => files.includes(f);
  const noRegistry = async () => null;
  assert.equal(await findChrome({ env, exists: only(chrome('C:\\PF'), chrome('C:\\PF86')), readRegistry: noRegistry }), chrome('C:\\PF'));
  assert.equal(await findChrome({ env, exists: only(chrome('C:\\PF86')), readRegistry: noRegistry }), chrome('C:\\PF86'));
  assert.equal(await findChrome({ env, exists: only(chrome('C:\\U\\Local')), readRegistry: noRegistry }), chrome('C:\\U\\Local'));
  const asked = [];
  const registry = async (key) => (asked.push(key), key.startsWith('HKCU') ? 'D:\\Apps\\Chrome\\chrome.exe' : null);
  assert.equal(await findChrome({ env, exists: only('D:\\Apps\\Chrome\\chrome.exe'), readRegistry: registry }), 'D:\\Apps\\Chrome\\chrome.exe');
  assert.deepEqual(asked, APP_PATHS);
  // Nilai registry yang aneh ditolak: bukan chrome.exe, relatif, atau tidak ada.
  for (const value of ['C:\\evil\\calc.exe', 'chrome.exe', 'C:\\x\\chrome.exe']) {
    assert.equal(await findChrome({ env, exists: only('C:\\evil\\calc.exe', 'chrome.exe'), readRegistry: async () => value }), null, value);
  }
  assert.equal(await findChrome({ env: {}, exists: () => false, readRegistry: noRegistry }), null);
});

function fakeSpawn(fail = false) {
  const calls = [];
  const fn = (exe, args, options) => {
    calls.push({ exe, args, options });
    const child = new EventEmitter();
    child.unref = () => {};
    setImmediate(() => child.emit(fail ? 'error' : 'spawn', fail ? new Error('ENOENT') : undefined));
    return child;
  };
  fn.calls = calls;
  return fn;
}

test('buka tautan: lewat Chrome tanpa shell; tanpa Chrome atau Chrome gagal: browser bawaan', async () => {
  const opened = [];
  const spawnImpl = fakeSpawn();
  const withChrome = createBrowser({ openExternal: async (u) => opened.push(u), find: async () => 'C:\\PF\\chrome.exe', spawnImpl });
  assert.equal(await withChrome.open('https://mail.google.com/mail/u/0/#inbox'), 'chrome');
  assert.deepEqual(spawnImpl.calls[0].args, ['--', 'https://mail.google.com/mail/u/0/#inbox']);
  assert.equal(spawnImpl.calls[0].options.shell, false);
  assert.equal(opened.length, 0);
  await assert.rejects(withChrome.open('http://mail.google.com/'), /https/);
  await assert.rejects(withChrome.open('https://x.test/ --gpu-launcher=calc'), /tidak valid/);
  assert.equal(spawnImpl.calls.length, 1, 'URL ditolak tidak pernah sampai ke Chrome');

  const none = createBrowser({ openExternal: async (u) => opened.push(u), find: async () => null, spawnImpl: fakeSpawn() });
  assert.equal(await none.open('https://mail.google.com/'), 'default');
  assert.deepEqual(opened, ['https://mail.google.com/']);

  const broken = createBrowser({ openExternal: async (u) => opened.push(u), find: async () => 'C:\\PF\\chrome.exe', spawnImpl: fakeSpawn(true) });
  assert.equal(await broken.open('https://mail.google.com/x'), 'default');
  assert.equal(opened.at(-1), 'https://mail.google.com/x');
});

test('mode uji: dicatat, tidak membuka apa pun', async () => {
  const logged = [];
  const spawnImpl = fakeSpawn();
  const b = createBrowser({ openExternal: async () => assert.fail('tidak boleh dibuka'), find: async () => 'C:\\PF\\chrome.exe', spawnImpl, log: (x) => logged.push(x) });
  assert.equal(await b.open('https://mail.google.com/'), 'chrome');
  assert.deepEqual(logged, [{ via: 'chrome', exe: 'C:\\PF\\chrome.exe', args: ['--', 'https://mail.google.com/'] }]);
  assert.equal(spawnImpl.calls.length, 0);
});

test('Chrome di mesin ini terdeteksi (bila terpasang)', { skip: process.platform !== 'win32' }, async () => {
  const found = await findChrome();
  if (found) assert.match(found, /chrome\.exe$/i);
});
