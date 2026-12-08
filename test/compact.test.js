'use strict';
// Mode ringkas: pill tetap berisi hitung mundur, klik menembusnya, panel hanya terbuka bila kursor diam.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutohide, compactZone, triggerZone, inside, SHOW_DELAY, COMPACT_SHOW_DELAY, REST_TOLERANCE, COMPACT } = require('../src/main/autohide');
const { settingsStore } = require('../src/main/store');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const over = { mode: 'pill', inZone: true, inWindow: true, hold: false, pinned: false, hidden: false };
const compact = (now, rest = { x: 100, y: 5 }) => ({ ...over, now, delay: COMPACT_SHOW_DELAY, rest });

test('jeda buka: normal 150 ms, ringkas 600 ms', () => {
  assert.equal(SHOW_DELAY, 150);
  assert.equal(COMPACT_SHOW_DELAY, 600);
  const normal = createAutohide();
  assert.equal(normal.step({ ...over, now: 0 }), null);
  assert.equal(normal.step({ ...over, now: 150 }), 'open');
  const slim = createAutohide();
  assert.equal(slim.step(compact(0)), null);
  assert.equal(slim.step(compact(150)), null);
  assert.equal(slim.step(compact(599)), null);
  assert.equal(slim.step(compact(600)), 'open');
});

test('ringkas: lewat kurang dari 600 ms tidak membuka, dan hitungan mulai lagi dari nol', () => {
  const a = createAutohide();
  assert.equal(a.step(compact(0)), null);
  assert.equal(a.step(compact(500)), null);
  assert.equal(a.step({ ...compact(560), inZone: false, inWindow: false }), null);
  assert.equal(a.step(compact(620)), null);
  assert.equal(a.step(compact(1100)), null);
  assert.equal(a.step(compact(1220)), 'open');
});

test('ringkas: kursor yang terus bergerak di atas pill tidak membuka; getaran kecil dianggap diam', () => {
  const a = createAutohide();
  for (let now = 0, x = 20; now <= 2000; now += 200, x += REST_TOLERANCE + 4) assert.equal(a.step(compact(now, { x, y: 5 })), null);
  const b = createAutohide();
  assert.equal(b.step(compact(0, { x: 50, y: 5 })), null);
  assert.equal(b.step(compact(300, { x: 50 + REST_TOLERANCE - 2, y: 6 })), null);
  assert.equal(b.step(compact(600, { x: 50, y: 5 })), 'open');
});

test('mode normal: kursor bergerak di atas pill tetap membuka seperti sebelumnya', () => {
  const a = createAutohide();
  assert.equal(a.step({ ...over, now: 0 }), null);
  assert.equal(a.step({ ...over, now: 200 }), 'open');
});

test('zona ringkas hanya pill itu sendiri (bukan zona pemicu 188 px), di tengah tepi atas', () => {
  const area = { x: 0, y: 0, width: 1536, height: 816 };
  const zone = compactZone(area);
  assert.deepEqual(zone, { x: 688, y: 0, width: 160, height: 22 });
  assert.deepEqual([COMPACT.width, COMPACT.height], [160, 22]);
  const edge = { x: 768 - 90, y: 1 }; // di dalam zona pemicu lama, di luar pill
  assert.ok(inside(edge, triggerZone(area)));
  assert.ok(!inside(edge, zone));
});

test('setelan lama tetap utuh saat upgrade; "Ciutkan saat di-maximize" bawaannya aktif dan bisa dimatikan', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-compact-'));
  const crypto = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };
  const file = path.join(dir, 'settings.dat');
  fs.writeFileSync(file, JSON.stringify({ locationMode: 'manual', manual: { city: 'Bandung', lat: -6.9, lon: 107.6 }, notifications: false, autostart: true }));
  const store = settingsStore(file, crypto);
  assert.equal(store.get().collapseMaximized, true);
  assert.equal(store.get().manual.city, 'Bandung');
  assert.equal(store.get().notifications, false);
  assert.equal(store.get().autostart, true);
  store.set({ collapseMaximized: false });
  assert.equal(settingsStore(file, crypto).get().collapseMaximized, false);
  assert.equal(settingsStore(file, crypto).get().manual.city, 'Bandung');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('klik tembus hanya saat pill ringkas, tanpa hook mouse global; pill ringkas tetap menampilkan isinya', () => {
  const main = read('src/main/main.js');
  assert.match(main, /const clickThrough = \(\) => mode === 'pill' && slim\(\);/);
  assert.match(main, /win\.setIgnoreMouseEvents\(clickThrough\(\)\);/);
  assert.doesNotMatch(main, /forward:\s*true/);
  const css = read('src/renderer/style.css');
  assert.match(css, /body\[data-compact\] #pill \{ height: 22px;/);
  assert.doesNotMatch(css, /data-compact\][^{]*\{[^}]*display:\s*none/);
  assert.match(read('src/renderer/index.html'), /id="collapse-max"> Ciutkan saat jendela di-maximize</);
});

test('helper media melaporkan topEdge dari proses yang sama (tanpa proses baru)', () => {
  const helper = read('native/MediaHelper.ps1');
  assert.match(helper, /type = 'topEdge'/);
  assert.match(helper, /Update-TopEdge\r?\n\s+if/);
  assert.match(helper, /\$env:NOTCH_PID/);
  assert.ok([...helper].every((c) => c.charCodeAt(0) < 128), 'helper harus ASCII');
  const media = read('src/main/media.js');
  assert.match(media, /data\.type === 'topEdge'\) onTopEdge\(data\.value === true\)/);
  assert.match(media, /onTopEdge\(false\)/);
  assert.equal(media.match(/\bspawn\(/g).length, 1);
});

test('klik atau tombol ditahan di pill: hitungan batal sampai kursor keluar lalu masuk lagi', () => {
  const a = createAutohide();
  assert.equal(a.step(compact(0)), null);
  assert.equal(a.step({ ...compact(200), pressed: true }), null);
  for (const now of [300, 900, 5000]) assert.equal(a.step(compact(now)), null);
  assert.equal(a.step(compact(5100, { x: 140, y: 5 })), null); // bergeser di dalam pill saja tidak cukup
  assert.equal(a.step(compact(6000, { x: 140, y: 5 })), null);
  assert.equal(a.step({ ...compact(6100), inZone: false, inWindow: false }), null);
  assert.equal(a.step(compact(6200)), null);
  assert.equal(a.step(compact(6800)), 'open');
});

test('klik di luar pill tidak berpengaruh; saat panel terbuka klik tidak mengubah apa pun', () => {
  const a = createAutohide();
  assert.equal(a.step({ ...compact(0), inZone: false, inWindow: false, pressed: true }), null);
  assert.equal(a.step(compact(100)), null);
  assert.equal(a.step(compact(700)), 'open');
  const open = { ...over, mode: 'open' };
  assert.equal(a.step({ ...open, now: 800, pressed: true }), null);
  assert.equal(a.step({ ...open, now: 900, inZone: false, inWindow: false }), null);
  assert.equal(a.step({ ...open, now: 1400, inZone: false, inWindow: false }), 'pill');
});

test('helper tidak membaca tombol atau tombol mouse mana pun, tanpa hook global (N18)', () => {
  const helper = read('native/MediaHelper.ps1');
  assert.doesNotMatch(helper, /GetAsyncKeyState|GetKeyState|GetKeyboardState|SetWindowsHookEx|RegisterRawInputDevices|GetRawInputData/);
  assert.equal(helper.match(/::GetLastInputInfo\(/g).length, 1);
  assert.doesNotMatch(helper, /Wait\(20\)/);
  // Yang dikirim ke main hanya "ya, ada input": tanpa waktu, posisi, atau jenisnya.
  assert.match(helper, /Send-Json \(\[ordered\]@\{ type = 'input'; value = \$true \}\)/);
  assert.equal(helper.match(/type = 'input'/g).length, 1);
});

test('pemeriksaan input mati kecuali diminta main, yaitu pill ringkas di bawah kursor (N19)', () => {
  const helper = read('native/MediaHelper.ps1');
  assert.match(helper, /\$script:watching = \$false\r?\n\$script:watchTick/);
  assert.match(helper, /if \(\(\$null -eq \$native\) -or \(-not \$script:watching\)\) \{ return \}/);
  assert.match(helper, /if \(-not \$script:watching\) \{ return \$task\.Wait\(500\) \}/);
  assert.match(helper, /\^watch \(on\|off\)\$/);
  const main = read('src/main/main.js');
  assert.match(main, /media\?\.watch\(!test && clickThrough\(\) && inside\(cursor, zoneBox\(\)\)\);/);
  const media = read('src/main/media.js');
  assert.match(media, /data\.type === 'input' && data\.value === true && watching\) onInput\(\)/);
  assert.match(media, /if \(!child \|\| on === watching\) return;/);
  assert.match(media, /watching = false;/);
  assert.doesNotThrow(() => require('../src/main/media').createDisabledMedia().watch(true));
});
