'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const prayer = require('../src/main/prayer');
const { resolveAppPath, PAGE_URL } = require('../src/main/appProtocol');
const { createAutohide, triggerZone } = require('../src/main/autohide');
const { seekCommand } = require('../src/main/media');
const location = require('../src/main/location');
const { isOtp, maskCodes, extractText } = require('../src/main/otp');
const { notesStore, encryptedFile, settingsStore, migrateSettings } = require('../src/main/store');
const { createGmail, SCOPE } = require('../src/main/gmail');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notch-test-'));
const fakeCrypto = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 0x5a)),
  decryptString: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
};
const memoryStore = (value) => ({
  read: (fallback) => value ?? fallback,
  write: (v) => (value = v),
  remove: () => (value = undefined)
});

test('jadwal salat berurutan dan salat berikutnya benar', () => {
  const day = new Date(2026, 11, 5, 12);
  const times = prayer.timesFor(day, -6.2, 106.82);
  assert.deepEqual(times.map((t) => t.name), ['Subuh', 'Terbit', 'Dzuhur', 'Ashar', 'Maghrib', 'Isya']);
  for (let i = 1; i < times.length; i++) assert.ok(times[i].time > times[i - 1].time);
  const night = new Date(times[5].time + 60000);
  const { next } = prayer.schedule(night, -6.2, 106.82);
  assert.equal(next.key, 'fajr');
  assert.ok(next.time > night.getTime());
});

test('notifikasi hanya sekali, tidak untuk Terbit atau waktu lama', () => {
  const today = prayer.timesFor(new Date(2026, 11, 5, 12), -6.2, 106.82);
  const notified = new Set();
  const at = new Date(today[2].time + 5000);
  assert.deepEqual(prayer.due(at, today, notified).map((p) => p.key), ['dhuhr']);
  notified.add(`dhuhr:${today[2].time}`);
  assert.equal(prayer.due(at, today, notified).length, 0);
  assert.equal(prayer.due(new Date(today[1].time + 5000), today, new Set()).length, 0);
  assert.equal(prayer.due(new Date(today[2].time + 10 * 60000), today, new Set()).length, 0);
});

test('lokasi divalidasi dan dibulatkan; penyedia cadangan dipakai', async () => {
  assert.equal(location.validate({ lat: 'x', lon: 1 }), null);
  assert.equal(location.validate({ lat: 91, lon: 1 }), null);
  let calls = 0;
  const found = await location.detect(async () => {
    if (++calls === 1) throw new Error('offline');
    return { ok: true, json: async () => ({ latitude: -6.91234, longitude: 107.60987, city: 'Bandung' }) };
  });
  assert.deepEqual(found, { lat: -6.91, lon: 107.61, city: 'Bandung' });
  assert.equal(await location.detect(async () => { throw new Error('offline'); }), null);
});

test('deteksi OTP butuh kata kunci dan angka', () => {
  assert.ok(isOtp('Kode verifikasi Anda', 'Masukkan 482913 dalam 5 menit'));
  assert.ok(isOtp('Your one-time password', 'Use 123 456 to sign in'));
  assert.ok(isOtp('OTP: 7741', ''));
  assert.ok(isOtp('Verification code', 'Your code is 90211833.'));
  assert.ok(!isOtp('Diskon besar', 'Hemat 50000 hari ini'));
  assert.ok(isOtp('Kode login 2024', '')); // kata kunci di subjek: tahun pun dianggap kode
  assert.ok(!isOtp('Verification of your account', 'Click the link'));
  assert.ok(!isOtp('Kode', 'Total Rp 1.250.000'));
});

for (const [name, subject, body] of [
  ['G-XXXXXX', 'Kode OTP Anda', 'Kode: G-987654'],
  ['angka berspasi', 'Security code', 'Enter 12 34 56'],
  ['alfanumerik', 'Verify your email', 'Your verification code is AB12CD'],
  ['alfanumerik Indonesia', 'Verifikasi', 'Kode verifikasi Anda: X7K9QP']
]) {
  test(`OTP format ${name} terdeteksi dan disamarkan`, () => {
    assert.ok(isOtp(subject, body));
    assert.ok(!/987654|12 34 56|AB12CD|X7K9QP/.test(maskCodes(body, true)));
  });
}

test('bukan OTP: nomor pesanan, tanggal, nominal uang, promo', () => {
  for (const body of [
    'Nomor pesanan 12345678 sudah dikirim',
    'Your order #482913 has shipped',
    'No. invoice: INV-20261205',
    'Transaksi ref: 99887766',
    'Berlaku sampai 05/12/2026',
    'Tanggal 20261205',
    'Jadwal 5 Desember 2026',
    'Total Rp 50000',
    'Bayar IDR 125000 sekarang',
    'Hadiah 100000 rupiah',
    'Gunakan kode promo HEMAT50',
    'Kode pos 16412'
  ]) assert.equal(isOtp('Info pesanan', `Verifikasi pesanan. ${body}`), false, body); // kata kunci hanya di isi
});

test('settings.json lama dipindahkan terenkripsi lalu dihapus', () => {
  const dir = tmp();
  const [oldFile, newFile] = [path.join(dir, 'settings.json'), path.join(dir, 'settings.dat')];
  fs.writeFileSync(oldFile, JSON.stringify({ locationMode: 'manual', manual: { city: 'KotaLama', lat: 1, lon: 2 }, notifications: false, asing: 'x' }));
  const settings = settingsStore(newFile, fakeCrypto);
  assert.equal(migrateSettings(oldFile, newFile, settings), true);
  assert.ok(!fs.existsSync(oldFile));
  assert.ok(!fs.readFileSync(newFile).toString().includes('KotaLama'));
  const loaded = settingsStore(newFile, fakeCrypto).get();
  assert.equal(loaded.manual.city, 'KotaLama');
  assert.equal(loaded.notifications, false);
  assert.equal(loaded.ipConsent, null);
  assert.ok(!('asing' in loaded));
  // pengaturan baru tidak ditimpa file lama yang tersisa
  fs.writeFileSync(oldFile, JSON.stringify({ manual: { city: 'Basi', lat: 0, lon: 0 } }));
  migrateSettings(oldFile, newFile, settingsStore(newFile, fakeCrypto));
  assert.ok(!fs.existsSync(oldFile));
  assert.equal(settingsStore(newFile, fakeCrypto).get().manual.city, 'KotaLama');
  // enkripsi gagal: file lama dipertahankan
  const failing = path.join(dir, 'lain.dat');
  fs.writeFileSync(oldFile, '{"ihtiyat":false}');
  assert.throws(() => migrateSettings(oldFile, failing, settingsStore(failing, { ...fakeCrypto, isEncryptionAvailable: () => false })));
  assert.ok(fs.existsSync(oldFile));
});

test('seek: hanya detik bulat dalam rentang dan sumber yang mendukung', () => {
  const state = { active: true, canSeek: true, duration: 215.7 };
  assert.equal(seekCommand(state, 0), 'seek 0');
  assert.equal(seekCommand(state, 215), 'seek 215');
  for (const bad of [-1, 216, 1.5, NaN, Infinity, '10', '10\nnext', null, undefined, {}]) {
    assert.throws(() => seekCommand(state, bad), /Posisi tidak valid/, String(bad));
  }
  for (const other of [{ ...state, canSeek: false }, { ...state, active: false }, { ...state, duration: 0 }, { active: true, duration: 10 }]) {
    assert.throws(() => seekCommand(other, 5), /tidak mendukung/);
  }
});

test('kode disamarkan dan HTML dibuang', () => {
  assert.ok(!maskCodes('Kode 482913 / G-AB12CD').match(/482913|AB12CD/));
  const data = Buffer.from('<style>x{}</style><p>Kode <b>551234</b></p>').toString('base64url');
  assert.equal(extractText({ mimeType: 'text/html', body: { data } }).trim(), 'Kode 551234');
});

test('lokasi hanya boleh dideteksi setelah diizinkan; pengaturan terenkripsi', () => {
  const file = path.join(tmp(), 'settings.dat');
  const settings = settingsStore(file, fakeCrypto);
  assert.equal(location.mayDetect(settings.get()), false);
  assert.equal(location.needsConsent(settings.get()), true);
  settings.set({ locationMode: 'manual', ipConsent: false });
  assert.equal(location.mayDetect(settings.get()), false);
  assert.equal(location.needsConsent(settings.get()), false);
  settings.set({ locationMode: 'auto', ipConsent: true, detected: { city: 'KotaRahasia', lat: 1, lon: 2 } });
  assert.equal(location.mayDetect(settingsStore(file, fakeCrypto).get()), true);
  assert.ok(!fs.readFileSync(file).toString().includes('KotaRahasia'));
});

test('catatan: tambah, ubah, hapus, terenkripsi', () => {
  const file = path.join(tmp(), 'notes.dat');
  const notes = notesStore(file, fakeCrypto);
  const a = notes.add('rahasia pertama');
  notes.add('kedua');
  assert.ok(!fs.readFileSync(file).toString().includes('rahasia'));
  notes.update(a.id, 'diubah');
  assert.equal(notesStore(file, fakeCrypto).list().find((n) => n.id === a.id).text, 'diubah');
  notes.remove(a.id);
  assert.equal(notes.list().length, 1);
  assert.throws(() => notes.add('x'.repeat(20001)));
  assert.throws(() => encryptedFile(file, { ...fakeCrypto, isEncryptionAvailable: () => false }).write({}));
});

function fakeGoogle({ inbox, spam, mails, seen }) {
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  return async (url, options = {}) => {
    seen.push({ url: String(url), options });
    const u = new URL(url);
    if (u.pathname === '/token') return json({ access_token: 'A', refresh_token: 'R', expires_in: 3600 });
    if (u.pathname === '/revoke') return json({});
    // thread = bagian sebelum '-' pada id (i1-a, i1-b, i1-c = satu percakapan)
    if (u.pathname.endsWith('/labels/INBOX')) return json({ messagesUnread: inbox.length, threadsUnread: new Set(inbox.map((id) => id.split('-')[0])).size });
    if (u.pathname.endsWith('/messages')) {
      let ids = u.searchParams.getAll('labelIds').includes('SPAM') ? spam : inbox;
      // Tiru pencarian Gmail: cocok bila kata kunci ada di subjek atau isi.
      if (u.searchParams.get('q')) ids = ids.filter((id) => /code|sandi sekali|kode|verifi|otp|one.time|passcode|security code|\bpin\b|kode akses|kode keamanan/i.test(mails[id].slice(0, 2).join(' ')));
      return json({ messages: ids.map((id) => ({ id })) });
    }
    const id = u.pathname.split('/').pop();
    const [subject, body, labels = [], snippet = body] = mails[id];
    return json({
      internalDate: '1700000000000',
      labelIds: labels,
      snippet,
      payload: {
        mimeType: 'text/plain',
        headers: [{ name: 'Subject', value: subject }, { name: 'From', value: 'Uji <uji@example.com>' }],
        body: { data: Buffer.from(body).toString('base64url') }
      }
    });
  };
}

test('hitungan Gmail: INBOX + OTP di Spam; Spam biasa dan Trash tidak dihitung', async () => {
  const seen = [];
  const gmail = createGmail({
    store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
    openBrowser: async () => {},
    fetchImpl: fakeGoogle({
      seen,
      inbox: ['i1', 'i2'],
      spam: ['s1', 's2', 's3'],
      mails: {
        i1: ['Rapat', 'Besok jam 9'],
        i2: ['Kode verifikasi 112233', 'Kode Anda 112233'],
        s1: ['Menang undian', 'Klik di sini'],
        s2: ['Your OTP', 'OTP 998877'],
        s3: ['Your OTP', 'OTP 445566', ['TRASH']]
      }
    })
  });
  const s = await gmail.summary();
  assert.equal(s.count, 2); // dua percakapan INBOX; OTP Spam dihitung terpisah
  assert.equal(s.otpCount, 2);
  assert.equal(s.spamOtpCount, 1);
  assert.equal(s.items.length, 3);
  assert.ok(s.items.some((m) => m.spam && m.otp));
  assert.ok(!JSON.stringify(s).match(/112233|998877|445566/), 'kode OTP tidak boleh keluar');
  const full = seen.filter((r) => r.url.includes('format=full')).map((r) => new URL(r.url).pathname.split('/').pop());
  assert.ok(!full.includes('s1') && !full.includes('i1'), 'isi lengkap hanya untuk kandidat OTP');
  assert.ok(full.includes('s2'));
});

test('OTP yang kata kuncinya hanya ada di isi email tetap terhitung', async () => {
  const seen = [];
  const gmail = createGmail({
    store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
    openBrowser: async () => {},
    fetchImpl: fakeGoogle({
      seen,
      inbox: [],
      spam: ['s1', 's2'],
      mails: {
        s1: ['Halo', 'Panjang sekali. Kode verifikasi Anda 665544.', [], 'Panjang sekali.'],
        s2: ['Promo', 'Beli sekarang']
      }
    })
  });
  const s = await gmail.summary();
  assert.equal(s.spamOtpCount, 1);
  assert.ok(!JSON.stringify(s).includes('665544'));
  assert.ok(!seen.some((r) => r.url.includes('/s2?format=full')));
});

test('kebocoran OTP: tidak ada kode di subjek atau pengirim yang tampil (tabel uji Dizan)', async () => {
  const cases = [
    ['Kode verifikasi Anda 120394', true],
    ['G-771204 is your Google verification code', true],
    ['Kode login Anda 384719', true],
    ['Your login code is 482913', true],
    ['Sign-in code: 591038', true],
    ['Your code is 220871', true],
    ['Your code is AB12CD', true],
    ['Diskon 50% hari ini', false],
    ['Invoice INV-449920, Pesanan #88213', false],
    ['Use promo code 55501', false], // kode promo bukan OTP (tetap disamarkan, lihat uji pemisahan)
    ['771204 untuk masuk', false] // tanpa kata kunci: tidak dihitung OTP, tetapi 6 digit tetap disamarkan
  ];
  for (const [subject, otp] of cases) {
    const gmail = createGmail({
      store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
      openBrowser: async () => {},
      fetchImpl: fakeGoogle({ seen: [], inbox: ['m1'], spam: [], mails: { m1: [subject, subject] } })
    });
    const [item] = (await gmail.summary()).items;
    assert.equal(item.otp, otp, subject);
    // Email biasa boleh menampilkan 1-5 digit (mis. #88213); kode 6+ digit dan alfanumerik tidak.
    assert.ok(!/\d{6,}|AB12CD|449920/.test(`${item.subject} ${item.from}`), `${subject} -> ${item.subject}`);
  }
});

test('pencabutan saat offline dilaporkan gagal tetapi gmail.dat tetap dihapus', async () => {
  const store = memoryStore({ clientId: 'c', refreshToken: 'R' });
  const gmail = createGmail({ store, openBrowser: async () => {}, fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(await gmail.logout(), { revoked: false });
  assert.equal(store.read(null), null);
});
test('login: PKCE S256, state dicocokkan, loopback, scope bawaan gmail.readonly, logout mencabut', async () => {
  const seen = [];
  const store = memoryStore({ clientId: 'cid', clientSecret: 'sec' });
  let authUrl;
  const gmail = createGmail({
    store,
    fetchImpl: fakeGoogle({ seen, inbox: [], spam: [], mails: {} }),
    openBrowser: async (url) => {
      authUrl = new URL(url);
      const redirect = authUrl.searchParams.get('redirect_uri');
      setImmediate(() => fetch(`${redirect}?code=abc&state=${authUrl.searchParams.get('state')}`).catch(() => {}));
    }
  });
  await gmail.login();
  assert.equal(authUrl.searchParams.get('scope'), SCOPE);
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.match(authUrl.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  const body = new URLSearchParams(seen[0].options.body);
  assert.ok(body.get('code_verifier').length >= 43);
  assert.equal(store.read().refreshToken, 'R');
  // Google tiruan lama tidak mengirim "scope": dianggap hanya baca.
  assert.deepEqual(gmail.status(), { clientId: 'cid', hasSecret: true, connected: true, modify: false });
  assert.deepEqual(await gmail.logout(), { revoked: true });
  assert.equal(store.read(null), null, 'gmail.dat harus terhapus');
  assert.ok(seen.some((r) => r.url.endsWith('/revoke')));
});

test('login ditolak bila state salah', async () => {
  const gmail = createGmail({
    store: memoryStore({ clientId: 'cid' }),
    fetchImpl: async () => assert.fail('token tidak boleh diminta'),
    openBrowser: async (url) => {
      const redirect = new URL(url).searchParams.get('redirect_uri');
      setImmediate(() => fetch(`${redirect}?code=abc&state=salah`).catch(() => {}));
    }
  });
  await assert.rejects(gmail.login(), /State/);
});

test('email biasa tetap terbaca: tahun, tanggal, nominal, jam, angka pendek (Bug #3)', () => {
  for (const text of [
    'Promo 2026 spesial untuk Anda',
    'Invoice 2026-12-05 jatuh tempo',
    'Jatuh tempo 05/12/2026',
    'Rapat 5 Des 2026',
    'Tagihan Rp 1.250.000',
    'Tagihan Rp1250000',
    'Bayar IDR 125000 sekarang',
    'Hadiah 100000 rupiah',
    'Receipt for $25.00',
    'Total 1,250,000',
    'Jadwal pukul 19:15',
    'Order #88213, 3 barang, 1999',
    'Tanggal 20261205',
    'Gunakan HEMAT50 di PROMO2026'
  ]) assert.equal(maskCodes(text), text);
});

test('email biasa: kode 6-8 digit berdiri sendiri dan kode bergaya OTP disamarkan', () => {
  for (const [text, secret] of [
    ['771204 untuk masuk', '771204'],
    ['Masuk: 123 456.', '123 456'],
    ['Pakai 90211833', '90211833'],
    ['G-123456 untuk Anda', '123456'],
    ['Akses ABC-123', 'ABC-123'],
    ['Token AB12CD', 'AB12CD']
  ]) assert.ok(!maskCodes(text).includes(secret), text);
});

test('kasus Dizan tetap terdeteksi OTP dan tersamarkan', () => {
  for (const subject of ['Your login code is 482913', 'Sign-in code: 591038', 'Your code is 220871']) {
    assert.ok(isOtp(subject, ''), subject);
    for (const masked of [maskCodes(subject), maskCodes(subject, true)]) assert.ok(!/\d{4}/.test(masked), masked);
  }
  // di email OTP, angka 4-5 digit juga disamarkan
  assert.equal(maskCodes('OTP 7741', true), 'OTP ••••');
});

test('pencabutan: hanya invalid_token yang dianggap sudah dicabut (N8)', async () => {
  for (const [status, error, revoked] of [[200, undefined, true], [400, 'invalid_token', true], [400, 'invalid_request', false], [400, undefined, false], [503, 'invalid_token', false]]) {
    const gmail = createGmail({
      store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
      openBrowser: async () => {},
      fetchImpl: async () => ({ ok: status < 400, status, json: async () => ({ error }) })
    });
    assert.deepEqual(await gmail.logout(), { revoked }, `${status} ${error}`);
  }
});

test('autohide: jeda muncul 150 ms, jeda sembunyi 400 ms, pengecualian, dan layar penuh', () => {
  const auto = createAutohide();
  const base = { inZone: false, inWindow: false, hold: false, pinned: false, hidden: false };
  const step = (now, mode, extra) => auto.step({ ...base, now, mode, ...extra });
  assert.equal(step(0, 'hidden'), 'pill');
  assert.equal(step(0, 'pill', { inZone: true }), null);
  assert.equal(step(149, 'pill', { inZone: true }), null);
  assert.equal(step(150, 'pill', { inZone: true }), 'open');
  // melintas sebentar tidak membuka
  assert.equal(step(200, 'pill', { inWindow: true }), null);
  assert.equal(step(300, 'pill'), null);
  assert.equal(step(400, 'pill', { inWindow: true }), null);
  assert.equal(step(1000, 'open'), null);
  assert.equal(step(1399, 'open'), null);
  assert.equal(step(1400, 'open'), 'pill');
  assert.equal(step(2000, 'open', { hold: true }), null);
  assert.equal(step(9000, 'open', { hold: true }), null);
  assert.equal(step(9100, 'open', { hidden: true, hold: true }), 'hidden');
  assert.equal(step(9200, 'pill', { pinned: true }), 'open');
  // setelah tombol tutup, kursor harus keluar dulu
  auto.disarm();
  assert.equal(step(10000, 'pill', { inWindow: true }), null);
  assert.equal(step(11000, 'pill', { inWindow: true }), null);
  step(11100, 'pill');
  step(11200, 'pill', { inWindow: true });
  assert.equal(step(11400, 'pill', { inWindow: true }), 'open');
  // hitungan jeda lama dibuang saat mode diubah dari luar
  step(20000, 'open');
  auto.reset();
  assert.equal(step(30000, 'open'), null);
  assert.deepEqual(triggerZone({ x: 0, y: 0, width: 1536, height: 912 }), { x: 674, y: 0, width: 188, height: 3 });
});

async function listed(subject, body = 'Halo') {
  const gmail = createGmail({
    store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
    openBrowser: async () => {},
    fetchImpl: fakeGoogle({ seen: [], inbox: ['m1'], spam: [], mails: { m1: [subject, body] } })
  });
  return (await gmail.summary()).items[0];
}

test('N10 dan N11: kode mirip tahun/tanggal dan PIN dianggap OTP dan disamarkan penuh', async () => {
  for (const [subject, secret, body] of [
    ['Kode login 20240517', '20240517'],
    ['Kode login 2024', '2024'],
    ['Your PIN is 4821', '4821'],
    ['PIN Anda 2025', '2025'],
    ['Your passcode 1999', '1999'],
    ['Kode akses 202401', '202401'],
    ['Kode keamanan 4821', '4821'],
    ['Akun Anda 2024', '2024', 'Kode verifikasi ada di judul'] // kata kunci hanya di isi: disamarkan, tanpa badge
  ]) {
    const item = await listed(subject, body);
    assert.equal(item.otp, subject !== 'Akun Anda 2024', subject);
    assert.ok(!item.subject.includes(secret), `${subject} -> ${item.subject}`);
  }
});

test('email tanpa kata kunci: tahun, tanggal, dan nominal tetap terbaca (Bug #3)', async () => {
  for (const subject of ['Promo 2026', 'Invoice 2026-12-05', 'Tagihan Rp 1.250.000', 'Bayar Rp125000']) {
    const item = await listed(subject);
    assert.equal(item.otp, false, subject);
    assert.equal(item.subject, subject);
  }
});

test('nomor referensi tetap terbaca di email tanpa kata kunci, disamarkan di email OTP', async () => {
  for (const subject of ['Order #123456 sudah dikirim', 'Tiket #123456', 'No. 1234567', 'Nomor 123456', 'Order 123456', 'Pesanan 12345678 dikemas', 'Invoice: 654321', 'Resi 987654321'.slice(0, 13), 'Tagihan 202612 siap', 'No. Resi 11223344']) {
    const item = await listed(subject);
    assert.equal(item.otp, false, subject);
    assert.equal(item.subject, subject);
  }
  // angka tanpa penanda tetap disamarkan
  assert.equal((await listed('Untuk Anda 123456')).subject, 'Untuk Anda ••••');
  for (const subject of ['Kode verifikasi Order #123456', 'Your PIN for invoice 654321', 'Kode pesanan: No. 1234567']) {
    const item = await listed(subject);
    assert.equal(item.otp, false, subject); // nomor referensi bukan kode OTP
    assert.ok(!/\d{4}/.test(item.subject), `${subject} -> ${item.subject}`); // tetapi tetap disamarkan
  }
});

test('N12: kata kunci hanya di isi atau cuplikan menyamarkan subjek dan pengirim sepenuhnya', async () => {
  for (const [subject, body, snippet] of [
    ['Order #482913 dikirim', 'Kode verifikasi: ', 'Halo'], // kata kunci hanya di isi (dicari lewat OTP_QUERY)
    ['Order #482913 dikirim', 'Kode verifikasi: 482913', 'Halo'],
    ['Order #482913 dikirim', 'Halo', 'Kode verifikasi: '], // hanya di cuplikan
    ['Invoice 4829', 'Your PIN is below', 'Halo']
  ]) {
    const gmail = createGmail({
      store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
      openBrowser: async () => {},
      fetchImpl: fakeGoogle({ seen: [], inbox: ['m1'], spam: [], mails: { m1: [subject, body, [], snippet] } })
    });
    const [item] = (await gmail.summary()).items;
    assert.ok(!/\d{4}/.test(`${item.subject} ${item.from}`), `${body} | ${snippet} -> ${item.subject}`);
  }
});

test('badge OTP hanya bila kode dekat kata kunci', () => {
  for (const [subject, body] of [
    ['Info', 'Your code is 482913'],
    ['Info', 'kode: 1234'],
    ['Info', 'kode:1234'],
    ['Info', '482913 adalah kode Anda'],
    ['PIN Anda 4821', ''],
    ['Kode login 2024', ''],
    ['G-771204 is your Google verification code', ''],
    ['Info', 'Kode OTP: G-987654'],
    ['Security code', 'Enter 12 34 56'],
    ['Info', 'Your verification code is AB12CD'],
    ['Verifikasi akun', 'Halo,\n\nBerikut yang Anda minta untuk menyelesaikan proses masuk tadi.\n\n482913\n\nAbaikan bila bukan Anda.'],
    ['Info', 'Use this code to finish signing in:\n\n590123']
  ]) assert.ok(isOtp(subject, body), `${subject} | ${body}`);
});

test('bukan OTP: notifikasi keamanan, newsletter, promo, dan angka yang jauh dari kata kunci', () => {
  for (const [subject, body] of [
    ['Peringatan keamanan', 'Login baru terdeteksi pada akun Anda tanggal 5 Desember 2026 pukul 19:15.'],
    ['Verifikasi email Anda', 'Klik tombol di bawah. Jl. Contoh No. 12, Jakarta 12950. © 2026'],
    ['Security alert', 'New sign-in on Windows. Please verify it was you. Case 884211.'],
    ['Newsletter mingguan', 'Verify your subscription preferences. Our 2026 report has 12500 readers.'],
    ['Verify now', 'Over 250000 people joined us this year, and the offer ends soon.'],
    ['Kode promo HEMAT50', ''],
    ['Info', 'Gunakan kode promo HEMAT50 hari ini'],
    ['Diskon 12.12', 'Diskon besar, pakai kode HEMAT50'],
    ['Voucher untukmu', 'kode voucher: 12345678'],
    ['Info', 'Kode pos 16412'],
    ['Kode etik baru', 'Berlaku sejak 2026.'],
    ['Info', 'Verifikasi data. Nomor pelanggan 55667788'],
    ['Info', 'code of conduct updated, see section four of the handbook published for staff in 2025']
  ]) assert.equal(isOtp(subject, body), false, `${subject} | ${body}`);
});

test('deteksi dan penyamaran terpisah: email berkata kunci tanpa badge tetap disamarkan', async () => {
  for (const [subject, body] of [
    ['Use promo code 55501', 'Halo'],
    ['Kode promo 2026', 'Halo'],
    ['Peringatan 884211', 'Please verify it was you.'],
    ['Newsletter 2026', 'Verify your preferences']
  ]) {
    const item = await listed(subject, body);
    assert.equal(item.otp, false, subject);
    assert.ok(!/\d{4}/.test(item.subject), `${subject} -> ${item.subject}`);
  }
});

test('kode di HTML tetap terdeteksi', () => {
  const data = Buffer.from('<div>Verify your account.</div><div style="font-size:30px"><b>482913</b></div>').toString('base64url');
  assert.ok(isOtp('Verification', extractText({ mimeType: 'text/html', body: { data } })));
});

test('thread berisi 3 pesan belum dibaca dihitung 1', async () => {
  const gmail = createGmail({
    store: memoryStore({ clientId: 'c', refreshToken: 'R' }),
    openBrowser: async () => {},
    fetchImpl: fakeGoogle({ seen: [], inbox: ['t1-a', 't1-b', 't1-c'], spam: [], mails: { 't1-a': ['Rapat', 'a'], 't1-b': ['Re: Rapat', 'b'], 't1-c': ['Re: Rapat', 'c'] } })
  });
  const s = await gmail.summary();
  assert.equal(s.count, 1);
  assert.equal(s.spamOtpCount, 0);
  assert.equal(s.items.length, 3);
});

test('app:// hanya melayani folder UI dan aset', () => {
  const base = path.resolve('C:/aplikasi/resources/app.asar');
  assert.equal(resolveAppPath(PAGE_URL, base), path.join(base, 'src', 'renderer', 'index.html'));
  assert.equal(resolveAppPath('app://notch/assets/kaaba.webp', base), path.join(base, 'assets', 'kaaba.webp'));
  for (const url of [
    'app://notch/package.json',
    'app://notch/src/main/main.js',
    'app://notch/src/renderer/..%2f..%2fpackage.json',
    'app://notch/src/renderer/..%5c..%5c..%5crahasia.js',
    'app://notch/assets/%2e%2e/%2e%2e/rahasia.png',
    'app://notch/assets/C:/Windows/win.ini',
    'app://notch/assets/a.txt',
    'app://lain/src/renderer/index.html',
    'file:///C:/Windows/win.ini',
    'app://notch/%E0%A4%A',
    'bukan url'
  ]) assert.equal(resolveAppPath(url, base), null, url);
});

const adzanLogic = require('../src/main/adzan');
const appPath = require('../src/main/appProtocol');

test('adzan: kapan diputar (per waktu, volume, layar penuh, debounce)', () => {
  const base = { ...settingsStore(path.join(tmp(), 's.dat'), fakeCrypto).get() };
  const item = (key) => ({ key, name: key, time: 1000 });
  const run = (key, over = {}, fullscreen = false, played = new Set()) => adzanLogic.plan({ item: item(key), settings: { ...base, ...over }, fullscreen, played });
  assert.deepEqual(run('isha'), { play: true, volume: 80 });
  assert.equal(run('sunrise').play, false);
  assert.equal(run('fajr', { adzanEnabled: false }).play, false);
  assert.equal(run('asr', { adzanPrayers: { ...base.adzanPrayers, asr: false } }).play, false);
  assert.equal(run('asr', { adzanPrayers: { ...base.adzanPrayers, asr: false } }).reason, 'waktu ini dimatikan');
  assert.equal(run('dhuhr', {}, true).play, true, 'layar penuh: tetap putar bila "diam" mati');
  assert.equal(run('dhuhr', { adzanQuietFullscreen: true }, true).play, false);
  assert.equal(run('dhuhr', { adzanQuietFullscreen: true }, false).play, true);
  assert.equal(run('maghrib', { adzanVolume: 35 }).volume, 35);
  const played = new Set();
  assert.equal(run('isha', {}, false, played).play, true);
  assert.equal(run('isha', {}, false, played).play, false, 'tidak dua kali');
  assert.equal(adzanLogic.plan({ item: { key: 'isha', time: 2000 }, settings: base, fullscreen: false, played }).play, true, 'hari lain boleh');
  // dimatikan pun dicatat, jadi menyalakan lagi dalam 2 menit tidak memutarnya
  const off = new Set();
  run('fajr', { adzanEnabled: false }, false, off);
  assert.equal(run('fajr', {}, false, off).play, false);
  // aplikasi baru dinyalakan lewat 2 menit dari waktu salat: tidak "due"
  const today = prayer.timesFor(new Date(2026, 11, 5, 12), -6.2, 106.82);
  assert.equal(prayer.due(new Date(today[5].time + 3 * 60000), today, new Set()).length, 0);
  assert.equal(prayer.due(new Date(today[5].time + 90000), today, new Set()).length, 1);
});

test('adzan: pengaturan divalidasi', () => {
  const current = settingsStore(path.join(tmp(), 's.dat'), fakeCrypto).get();
  assert.equal(adzanLogic.parseSettings({}, current).adzanVolume, 80);
  assert.equal(adzanLogic.parseSettings({ adzanVolume: 0 }, current).adzanVolume, 0);
  assert.equal(adzanLogic.parseSettings({ adzanVolume: 100 }, current).adzanVolume, 100);
  for (const bad of [{ adzanVolume: -1 }, { adzanVolume: 101 }, { adzanVolume: 2.5 }, { adzanVolume: '80' }, { adzanEnabled: 1 }, { adzanQuietFullscreen: 'ya' }, { adzanPrayers: null }, { adzanPrayers: { fajr: true } }, { adzanPrayers: { fajr: 1, dhuhr: true, asr: true, maghrib: true, isha: true } }]) {
    assert.throws(() => adzanLogic.parseSettings(bad, current), JSON.stringify(bad));
  }
  const prayers = adzanLogic.parseSettings({ adzanPrayers: { fajr: false, dhuhr: true, asr: true, maghrib: true, isha: true, sunrise: true } }, current).adzanPrayers;
  assert.deepEqual(Object.keys(prayers), adzanLogic.PRAYER_KEYS, 'Terbit tidak ikut');
  assert.equal(current.adzanEnabled, true);
  assert.equal(current.adzanQuietFullscreen, false);
});

test('adzan: suara pilihan divalidasi lalu disalin', () => {
  const dir = tmp();
  const target = path.join(tmp(), 'adzan');
  const file = (name, data) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, data);
    return f;
  };
  const frame = Buffer.from([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);
  assert.equal(adzanLogic.installCustom(file('a.mp3', frame), target), 'a.mp3');
  assert.deepEqual(fs.readFileSync(path.join(target, 'adzan-custom.mp3')), frame);
  assert.equal(adzanLogic.installCustom(file('b.MP3', Buffer.concat([Buffer.from('ID3'), frame])), target), 'b.MP3');
  assert.throws(() => adzanLogic.installCustom(file('c.wav', frame), target), /\.mp3/);
  assert.throws(() => adzanLogic.installCustom(file('d.mp3', Buffer.from('bukan audio')), target), /bukan MP3/);
  assert.throws(() => adzanLogic.installCustom(file('e.mp3', Buffer.alloc(0)), target), /kosong/);
  const big = Buffer.alloc(adzanLogic.MAX_BYTES + 1);
  big.write('ID3');
  assert.throws(() => adzanLogic.installCustom(file('f.mp3', big), target), /20 MB/);
  assert.throws(() => adzanLogic.installCustom('relatif.mp3', target), /tidak valid/);
  assert.throws(() => adzanLogic.installCustom(dir, target), /\.mp3|tidak valid/);
  assert.throws(() => adzanLogic.installCustom(path.join(dir, 'tidak-ada.mp3'), target));
  assert.equal(fs.readFileSync(path.join(target, 'adzan-custom.mp3')).length, frame.length + 3, 'penolakan tidak menimpa pilihan lama');
});

test('adzan: app:// melayani audio bawaan dan satu berkas pengguna saja, dengan Range', async () => {
  const base = path.resolve('C:/aplikasi/resources/app.asar');
  const user = path.resolve('C:/data/adzan');
  assert.equal(appPath.resolveAppPath(appPath.DEFAULT_ADZAN, base, user), path.join(base, 'assets', 'adzan', 'adzan-makkah.mp3'));
  assert.equal(appPath.resolveAppPath('app://notch/user/adzan.mp3?v=3', base, user), path.join(user, 'adzan-custom.mp3'));
  for (const url of ['app://notch/user/lain.mp3', 'app://notch/user/../adzan.mp3', 'app://notch/user/adzan.mp3/x', 'app://notch/user/%2e%2e/x.mp3']) {
    assert.equal(appPath.resolveAppPath(url, base, user), null, url);
  }
  assert.equal(appPath.resolveAppPath('app://notch/user/adzan.mp3', base, undefined), null);
  assert.deepEqual(appPath.parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(appPath.parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(appPath.parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(appPath.parseRange('bytes=5-500', 100), { start: 5, end: 99 });
  for (const bad of [undefined, 'bytes=200-300', 'bytes=9-2', 'bytes=0-1,5-6', 'items=0-1', 'bytes=-']) assert.equal(appPath.parseRange(bad, 100), null, String(bad));
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'adzan-custom.mp3'), Buffer.from('0123456789'));
  const partial = await appPath.serve({ method: 'GET', url: 'app://notch/user/adzan.mp3', headers: new Headers({ range: 'bytes=2-4' }) }, base, dir);
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await partial.text(), '234');
  const whole = await appPath.serve({ method: 'GET', url: 'app://notch/user/adzan.mp3', headers: new Headers() }, base, dir);
  assert.equal(whole.headers.get('content-type'), 'audio/mpeg');
  assert.equal((await appPath.serve({ method: 'GET', url: 'app://notch/user/adzan.mp3', headers: new Headers() }, base, path.join(dir, 'kosong'))).status, 404);
});
