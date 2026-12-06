'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAlerts, createBadge, mailEvents, mailText, DURATION } = require('../src/main/alerts');

const item = (key, text, tab = 'prayer', extra = {}) => ({ key, kind: 'prayer', text, tab, ...extra });

test('pemberitahuan tampil 5 detik lalu hilang', () => {
  const q = createAlerts();
  q.push(item('a', 'Waktu Maghrib'), 0);
  let r = q.step({ now: 0 });
  assert.equal(r.current.text, 'Waktu Maghrib');
  assert.equal(r.changed, true);
  assert.equal(q.step({ now: DURATION - 1 }).changed, false);
  r = q.step({ now: DURATION });
  assert.equal(r.current, null);
  assert.equal(r.changed, true);
  assert.ok(DURATION >= 4000 && DURATION <= 6000);
});

test('beberapa pemberitahuan antre berurutan, tidak saling menimpa', () => {
  const q = createAlerts();
  q.push(item('a', 'Waktu Isya'), 0);
  q.push(item('b', '2 email baru', 'mail'), 0);
  q.push(item('c', 'OTP baru', 'mail'), 0);
  const shown = [];
  for (let now = 0; now <= 3 * DURATION; now += 100) {
    const r = q.step({ now });
    if (r.changed && r.current) shown.push(r.current.text);
  }
  assert.deepEqual(shown, ['Waktu Isya', '2 email baru', 'OTP baru']);
});

test('hover menahan pemberitahuan tetap tampil, lepas hover = hilang setelah jeda singkat', () => {
  const q = createAlerts();
  q.push(item('a', 'Waktu Isya'), 0);
  q.step({ now: 0 });
  for (let now = 1000; now <= 20000; now += 500) assert.equal(q.step({ now, hover: true }).current.text, 'Waktu Isya');
  assert.equal(q.step({ now: 20500 }).current.text, 'Waktu Isya');
  assert.equal(q.step({ now: 22000 }).current, null);
});

test('layar penuh/panel terbuka: disimpan, tampil lagi setelah keluar', () => {
  const q = createAlerts();
  q.push(item('a', 'Waktu Isya'), 0);
  q.step({ now: 0 });
  let r = q.step({ now: 1000, blocked: true });
  assert.equal(r.current, null);
  assert.equal(q.pending, 1);
  q.push(item('b', 'OTP baru', 'mail'), 2000);
  r = q.step({ now: 5000, blocked: true });
  assert.equal(r.current, null);
  assert.equal(q.pending, 2);
  r = q.step({ now: 9000 });
  assert.equal(r.current.text, 'Waktu Isya'); // yang pertama tampil lebih dulu
  assert.equal(q.step({ now: 9000 + DURATION }).current.text, 'OTP baru');
});

test('pemberitahuan basi dibuang, tidak tampil setelah lama tertahan', () => {
  const q = createAlerts();
  q.push(item('a', 'Waktu Isya', 'prayer', { ttl: 600000 }), 0);
  assert.equal(q.step({ now: 600001 }).current, null);
  assert.equal(q.pending, 0);
});

test('kunci sama yang masih antre diganti isinya (hitungan digabung), bukan ditumpuk', () => {
  const q = createAlerts();
  q.push(item('x', 'Waktu Subuh', 'prayer'), 0);
  q.push(item('mail', '1 email baru', 'mail'), 0);
  q.push(item('mail', '3 email baru', 'mail'), 0);
  assert.equal(q.pending, 2);
  q.step({ now: 0 });
  assert.equal(q.step({ now: DURATION }).current.text, '3 email baru');
});

test('membuka tab membuang pemberitahuan dan antreannya', () => {
  const q = createAlerts();
  q.push(item('a', '2 email baru', 'mail'), 0);
  q.push(item('b', 'OTP baru', 'mail'), 0);
  q.push(item('c', 'Waktu Ashar', 'prayer'), 0);
  q.step({ now: 0 });
  assert.equal(q.seen('mail'), true); // yang tampil ikut dibuang
  assert.equal(q.pending, 1);
  assert.equal(q.step({ now: 1 }).current.text, 'Waktu Ashar');
});

test('masukan tidak valid ditolak', () => {
  const q = createAlerts();
  assert.equal(q.push(null, 0), false);
  assert.equal(q.push({ key: 'a', kind: 'x', text: '', tab: 'mail' }, 0), false);
  assert.equal(q.push({ key: 'a', kind: 'x', text: 'ok', tab: 'rahasia' }, 0), false);
  assert.equal(q.push({ key: 'a', kind: 'x', text: 'y'.repeat(500), tab: 'mail' }, 0), true);
  assert.equal(q.step({ now: 0 }).current.text.length, 60);
});

test('lencana bertahan sampai tab dibuka; tidak pernah memuat kode', () => {
  const b = createBadge();
  assert.equal(b.text, '');
  b.add({ newMail: 2 });
  b.add({ newMail: 3, newOtp: true });
  assert.equal(b.text, '5');
  b.seen('prayer');
  assert.equal(b.text, '5'); // tab lain tidak menghapus
  b.seen('mail');
  assert.equal(b.text, '');
  b.add({ newOtp: true });
  assert.equal(b.text, '•');
  b.add({ reauth: true });
  assert.equal(b.text, '!');
  b.seen('mail');
  assert.equal(b.text, '!'); // butuh menghubungkan ulang: hilang saat Pengaturan dibuka
  b.seen('settings');
  assert.equal(b.text, '');
  b.add({ newMail: 500 });
  assert.equal(b.text, '99+');
});

test('mailEvents: pemeriksaan pertama hanya patokan; email dan OTP baru dikenali tanpa menghitung dobel', () => {
  const first = mailEvents(null, { inboxIds: ['a', 'b'], otpIds: ['b'] });
  assert.equal(first.newMail, 0);
  assert.equal(first.newOtp, false);
  const same = mailEvents(first.baseline, { inboxIds: ['a', 'b'], otpIds: ['b'] });
  assert.deepEqual([same.newMail, same.newOtp], [0, false]);
  const more = mailEvents(same.baseline, { inboxIds: ['c', 'd', 'a', 'b'], otpIds: ['b'] });
  assert.deepEqual([more.newMail, more.newOtp], [2, false]);
  const otp = mailEvents(more.baseline, { inboxIds: ['e', 'c', 'd', 'a', 'b'], otpIds: ['b', 'e'] });
  assert.deepEqual([otp.newMail, otp.newOtp], [0, true]); // email OTP baru = "OTP baru", bukan "1 email baru"
  const spamOtp = mailEvents(otp.baseline, { inboxIds: ['e', 'c', 'd', 'a', 'b'], otpIds: ['b', 'e', 'z'] });
  assert.deepEqual([spamOtp.newMail, spamOtp.newOtp], [0, true]); // OTP dari Spam
  assert.equal(mailText(2), '2 email baru');
});

test('teks pemberitahuan tidak memuat data sensitif', () => {
  const events = mailEvents({ inbox: new Set(), otp: new Set() }, { inboxIds: ['id-rahasia-123'], otpIds: ['id-otp-456'] });
  const q = createAlerts();
  q.push({ key: 'otp', kind: 'otp', text: 'OTP baru', tab: 'mail' }, 0);
  q.push({ key: 'mail', kind: 'mail', text: mailText(events.newMail), tab: 'mail' }, 0);
  const all = JSON.stringify([q.step({ now: 0 }).current, q.step({ now: DURATION }).current]);
  assert.ok(!/id-rahasia|id-otp|\d{4,}/.test(all), all);
});

// Tidak boleh ada notifikasi OS (toast / Action Center) di kode aplikasi.
test('kode aplikasi tidak memanggil Notification OS atau toast', () => {
  const files = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (/\.(js|html|ps1)$/.test(name)) files.push(full);
    }
  };
  walk(path.join(__dirname, '..', 'src'));
  walk(path.join(__dirname, '..', 'native'));
  assert.ok(files.length > 5);
  const forbidden = [/\bnew\s+(?:electron\.)?Notification\b/, /\bNotification\s*\.\s*isSupported\b/, /\b(?:Notification|ToastNotification\w*)\b[^\n]*\.show\(/,
    /require\(['"]node-notifier['"]\)/, /\bBurntToast\b/, /Windows\.UI\.Notifications/, /\btoast\b/i, /showNotification/];
  const hits = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
    for (const pattern of forbidden) if (pattern.test(text)) hits.push(`${path.relative(path.join(__dirname, '..'), file)}: ${pattern}`);
  }
  assert.deepEqual(hits, []);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const imported = main.match(/const \{([^}]*)\} = require\('electron'\)/)[1];
  assert.ok(!/\bNotification\b/.test(imported), 'main.js tidak boleh mengimpor Notification dari electron');
});
