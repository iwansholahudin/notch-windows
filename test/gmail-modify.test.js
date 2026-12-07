'use strict';
// Pop-up email (teks polos), OTP tetap tersamar, "Tandai semua dibaca" (batchModify), gmail.modify opt-in (N14),
// dan garis melengkung panel salat. Memakai Google tiruan di 127.0.0.1 (DATA CONTOH).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGmail, SCOPE, READONLY_SCOPE, MODIFY_SCOPE } = require('../src/main/gmail');
const { DEFAULT_SETTINGS } = require('../src/main/store');
const { startFakeGoogle, MODIFY, READONLY } = require('../scripts/fake-google');
const arc = require('../src/renderer/arc-math');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function memoryStore(value) {
  let data = value;
  return {
    read: (fallback) => (data === undefined ? fallback : data),
    write: (v) => { data = v; },
    remove: () => { data = undefined; }
  };
}

async function setup(scope = MODIFY, saved = {}) {
  const google = await startFakeGoogle({ scope });
  const store = memoryStore({ clientId: 'cid', refreshToken: 'R', ...saved });
  const gmail = createGmail({
    store,
    openBrowser: async () => {},
    endpoints: { token: `${google.url}/token`, revoke: `${google.url}/revoke`, api: `${google.url}/gmail/v1/users/me` }
  });
  return { google, store, gmail };
}

test('pop-up: email hanya-HTML jadi teks polos tanpa tag, skrip, gambar remote, atau tautan', async (t) => {
  const { google, gmail } = await setup(MODIFY, { scope: MODIFY });
  t.after(() => google.close());
  const mail = await gmail.read('m-html');
  assert.equal(mail.subject, 'Jadwal rapat');
  assert.match(mail.from, /tim@contoh\.test/);
  assert.match(mail.body, /Halo Budi/);
  assert.match(mail.body, /Rapat di sini pukul 10\.00/);
  assert.doesNotMatch(mail.body, /[<>]/);
  assert.doesNotMatch(mail.body, /alert\(1\)|color:red|pelacak\.test|jahat\.test|href|src=/);
  assert.equal(mail.unread, true);
  assert.ok(mail.time > 0);
  // Ambil satu email tidak menandai dibaca dengan sendirinya (itu keputusan main.js + setelan).
  assert.equal(google.state.calls.filter((c) => c.method === 'POST' && c.path !== '/token').length, 0);
});

test('pop-up: text/plain diutamakan daripada versi HTML', async (t) => {
  const { google, gmail } = await setup(MODIFY, { scope: MODIFY });
  t.after(() => google.close());
  const mail = await gmail.read('m-plain');
  assert.match(mail.body, /Beli beras 5 kg/);
  assert.doesNotMatch(mail.body, /versi HTML/);
});

test('pop-up: kode OTP tetap disamarkan; hanya tampil bila reveal diminta', async (t) => {
  const { google, gmail } = await setup(MODIFY, { scope: MODIFY });
  t.after(() => google.close());
  const hidden = await gmail.read('m-otp');
  assert.equal(hidden.otp, true);
  assert.equal(hidden.masked, true);
  assert.equal(hidden.revealed, false);
  assert.doesNotMatch(JSON.stringify(hidden), /482913/);
  const shown = await gmail.read('m-otp', { reveal: true });
  assert.match(shown.body, /482913/);
  assert.equal(shown.revealed, true);
  // Membuka lagi tanpa reveal: kembali tersamar (tidak ada yang diingat).
  assert.doesNotMatch(JSON.stringify(await gmail.read('m-otp')), /482913/);
});

test('pop-up: id email tidak valid ditolak sebelum ada permintaan jaringan', async (t) => {
  const { google, gmail } = await setup(MODIFY, { scope: MODIFY });
  t.after(() => google.close());
  for (const id of ['../labels', 'a/b', '', 'x'.repeat(65), 'm 1', null, 42]) {
    await assert.rejects(gmail.read(id), (e) => e.code === 'input');
  }
  assert.equal(google.state.calls.length, 0);
});

test('tandai semua dibaca: batchModify menghapus UNREAD untuk semua belum dibaca di INBOX', async (t) => {
  const { google, gmail } = await setup(MODIFY, { scope: MODIFY });
  t.after(() => google.close());
  const ids = await gmail.unreadInboxIds();
  assert.deepEqual(ids.sort(), ['m-html', 'm-otp', 'm-plain']);
  assert.equal(await gmail.markRead(ids), 3);
  const batch = google.state.calls.filter((c) => c.path.endsWith('/messages/batchModify'));
  assert.equal(batch.length, 1);
  assert.deepEqual(JSON.parse(batch[0].body), { ids, removeLabelIds: ['UNREAD'] });
  assert.equal((await gmail.summary()).count, 0);
  assert.deepEqual(await gmail.unreadInboxIds(), []);
});

test('tandai dibaca: dipecah per 1000 id, id ganda/tidak valid dibuang', async () => {
  const bodies = [];
  const gmail = createGmail({
    store: memoryStore({ clientId: 'c', refreshToken: 'R', scope: MODIFY_SCOPE }),
    openBrowser: async () => {},
    fetchImpl: async (url, init = {}) => {
      if (url.endsWith('/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'A', expires_in: 3600 }) };
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 204, text: async () => '' };
    }
  });
  const ids = Array.from({ length: 2345 }, (_, i) => `id${i}`);
  assert.equal(await gmail.markRead([...ids, 'id1', '../x', 7]), 2345);
  assert.deepEqual(bodies.map((b) => b.ids.length), [1000, 1000, 345]);
  assert.ok(bodies.every((b) => b.removeLabelIds.length === 1 && b.removeLabelIds[0] === 'UNREAD'));
});

// Login lewat Google tiruan: openBrowser langsung memanggil callback (seperti pengguna menyetujui).
function loginGmail(google, store) {
  const asked = [];
  const gmail = createGmail({
    store,
    endpoints: { token: `${google.url}/token`, revoke: `${google.url}/revoke`, api: `${google.url}/gmail/v1/users/me` },
    openBrowser: async (url) => {
      const u = new URL(url);
      asked.push(u);
      await fetch(`${u.searchParams.get('redirect_uri')}?state=${u.searchParams.get('state')}&code=kode-uji`);
    }
  });
  return { gmail, asked };
}

test('N14: login bawaan hanya gmail.readonly; tandai dibaca ditolak tanpa permintaan tulis', async (t) => {
  const google = await startFakeGoogle({ scope: READONLY });
  t.after(() => google.close());
  const store = memoryStore({ clientId: 'cid' });
  const { gmail, asked } = loginGmail(google, store);
  assert.deepEqual(await gmail.login(), { modify: false });
  assert.equal(SCOPE, READONLY_SCOPE);
  assert.equal(asked[0].searchParams.get('scope'), READONLY_SCOPE);
  assert.equal(asked[0].searchParams.get('include_granted_scopes'), 'true');
  assert.deepEqual(gmail.status(), { clientId: 'cid', hasSecret: false, connected: true, modify: false });
  assert.equal((await gmail.summary()).count, 3);
  assert.match((await gmail.read('m-plain')).body, /Beli beras/);
  await assert.rejects(gmail.markRead(['m-plain']), (e) => e.code === 'scope');
  assert.equal(google.state.calls.filter((c) => c.method === 'POST' && c.path.includes('/messages')).length, 0);
});

test('N14: menyalakan Tandai dibaca = incremental auth gmail.modify; disetujui = aktif', async (t) => {
  const google = await startFakeGoogle({ scope: READONLY });
  t.after(() => google.close());
  const store = memoryStore({ clientId: 'cid' });
  const { gmail, asked } = loginGmail(google, store);
  await gmail.login();
  google.state.scope = `${READONLY} ${MODIFY}`; // pengguna mencentang kedua izin
  assert.deepEqual(await gmail.login({ modify: true }), { modify: true });
  assert.deepEqual(asked[1].searchParams.get('scope').split(' ').sort(), [READONLY_SCOPE, MODIFY_SCOPE].sort());
  assert.equal(asked[1].searchParams.get('include_granted_scopes'), 'true');
  assert.equal(gmail.status().modify, true);
  assert.equal(await gmail.markRead(['m-plain']), 1);
});

test('N14: persetujuan parsial (gmail.modify tidak dicentang) = tetap hanya baca, fitur lama jalan', async (t) => {
  const google = await startFakeGoogle({ scope: READONLY });
  t.after(() => google.close());
  const store = memoryStore({ clientId: 'cid' });
  const { gmail } = loginGmail(google, store);
  await gmail.login();
  assert.deepEqual(await gmail.login({ modify: true }), { modify: false }); // Google hanya memberi readonly
  assert.equal(gmail.status().modify, false);
  assert.equal(store.read().scope, READONLY);
  assert.equal((await gmail.summary()).count, 3);
  await assert.rejects(gmail.markRead(['m-plain']), (e) => e.code === 'scope');
});

test('N14: izin baca tidak diberikan sama sekali = token baru tidak disimpan, koneksi lama tetap', async (t) => {
  const google = await startFakeGoogle({ scope: 'openid' });
  t.after(() => google.close());
  const store = memoryStore({ clientId: 'cid', refreshToken: 'LAMA', scope: READONLY });
  const { gmail } = loginGmail(google, store);
  await assert.rejects(gmail.login({ modify: true }), (e) => e.code === 'denied');
  assert.equal(store.read().refreshToken, 'LAMA');
  assert.equal(store.read().scope, READONLY);
});

test('N14: token lama tanpa catatan scope = hanya baca; scope dari refresh dicatat', async (t) => {
  const { google, store, gmail } = await setup(READONLY, {});
  t.after(() => google.close());
  assert.equal(gmail.status().modify, false);
  await gmail.summary();
  assert.equal(store.read().scope, READONLY);
  assert.equal(store.read().refreshToken, 'R');
  // Izin dicabut di Google padahal tercatat modify: refresh mencatat scope baru, fitur mati.
  const second = await setup(READONLY, { scope: MODIFY });
  t.after(() => second.google.close());
  assert.equal(second.gmail.status().modify, true);
  await second.gmail.summary();
  assert.equal(second.gmail.status().modify, false);
});

test('N14: satu-satunya endpoint tulis Gmail = batchModify removeLabelIds UNREAD; klaim scope jujur', () => {
  const src = read('src/main/gmail.js');
  const writes = [...src.matchAll(/api\([^\n]*method: 'POST'[^\n]*/g)].map((m) => m[0]);
  assert.equal(writes.length, 1, writes.join(' | '));
  assert.match(writes[0], /'\/messages\/batchModify'/);
  assert.match(writes[0], /removeLabelIds: \['UNREAD'\]/);
  assert.doesNotMatch(src, /\/send\b|\/trash\b|\/delete\b|addLabelIds/);
  assert.doesNotMatch(src, /tidak bisa (menghapus permanen atau )?mengirim/i, 'klaim lama "tidak bisa mengirim" sudah dihapus');
  assert.match(src, /MENGIZINKAN mengirim email/);
  const req = read('SECURITY-REQUIREMENTS.md');
  assert.match(req, /OAUTH-4[^\n]*gmail\.readonly[^\n]*opt-in/i);
  assert.doesNotMatch(req, /tidak bisa mengirim email/i);
  const html = read('src/renderer/index.html');
  assert.match(html, /mengirim email<\/b> dan <b>memindahkan email ke Sampah/);
});

test('N17: alamat akun dari users.getProfile dipakai untuk tautan Gmail (authuser)', async (t) => {
  const { google, gmail } = await setup(READONLY, { scope: READONLY });
  t.after(() => google.close());
  assert.equal(gmail.account(), null);
  await gmail.summary();
  assert.equal(gmail.account(), 'uji.notch@contoh.test');
  google.state.email = 'bukan alamat <x>';
  const other = await setup(READONLY, { scope: READONLY });
  t.after(() => other.google.close());
  other.google.state.email = 'bukan"alamat@x';
  await other.gmail.summary();
  assert.equal(other.gmail.account(), null, 'alamat aneh tidak dipakai');
  await gmail.logout();
  assert.equal(gmail.account(), null);
  const main = read('src/main/main.js');
  assert.match(main, /authuser=\$\{encodeURIComponent\(email\)\}/);
});

test('setelan: "Tandai dibaca" mati secara bawaan (opt-in); "saat dibuka" aktif bila fitur dinyalakan', () => {
  assert.equal(DEFAULT_SETTINGS.gmailMarkRead, false);
  assert.equal(DEFAULT_SETTINGS.gmailMarkOnOpen, true);
});

test('isi email tidak disimpan: main.js tidak menulis hasil gmail.read ke disk', () => {
  const main = read('src/main/main.js');
  const handler = main.slice(main.indexOf("'gmail:read'"), main.indexOf("'gmail:read'") + 1500);
  assert.ok(handler.length > 100);
  assert.doesNotMatch(handler, /writeFile|\.write\(|appendFile|console\.log/);
});

test('renderer: isi email ditampilkan sebagai teks (textContent), tidak lewat innerHTML', () => {
  const renderer = read('src/renderer/renderer.js');
  const html = read('src/renderer/index.html');
  assert.match(html, /<pre id="reader-body"/);
  assert.match(renderer, /\$\('reader-body'\)\.textContent\s*=/);
  assert.doesNotMatch(renderer, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
});

test('garis salat: panjang busur naik monoton dari 0 ke 1', () => {
  assert.equal(arc.lengthAt(0), 0);
  assert.ok(Math.abs(arc.lengthAt(1) - 1) < 1e-9);
  let last = -1;
  for (let i = 0; i <= 100; i++) {
    const v = arc.lengthAt(i / 100);
    assert.ok(v >= last);
    last = v;
  }
  // Ujung kurva sesuai titik kendali.
  assert.deepEqual(arc.point(0), { x: arc.P0.x, y: arc.P0.y });
  assert.deepEqual(arc.point(1), { x: arc.P2.x, y: arc.P2.y });
});

test('garis salat: posisi dan status tanda (lewat / berikutnya / nanti)', () => {
  const day = new Date(2026, 11, 7);
  const at = (h, m) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
  const prayers = [
    { key: 'fajr', time: at(4, 10) }, { key: 'dhuhr', time: at(11, 50) }, { key: 'asr', time: at(15, 10) },
    { key: 'maghrib', time: at(17, 55) }, { key: 'isha', time: at(19, 5) }
  ];
  const now = at(13, 0);
  const t = arc.position(now, prayers);
  assert.ok(t > 0 && t < 1);
  assert.equal(arc.position(at(3, 0), prayers), 0);
  assert.equal(arc.position(at(23, 0), prayers), 1);
  assert.deepEqual(arc.markStates(now, prayers, at(15, 10)), ['past', 'past', 'next', 'future', 'future']);
});

test('garis salat: warna stabilo, glow, animasi tergambar, dan reduced-motion', () => {
  const css = read('src/renderer/style.css');
  assert.match(css, /#b6ff3b/i);
  assert.match(css, /drop-shadow/);
  assert.match(css, /@keyframes arc-pulse/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /prefers-reduced-motion/);
  assert.match(renderer, /\.animate\(/);
});
