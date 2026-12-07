'use strict';
// Uji e2e bersama (dev dan paket rilis): pop-up email teks polos, OTP tersamar, "Tandai semua dibaca"
// (batchModify) dengan Google tiruan, token lama readonly, pemilihan Chrome dan validasi URL, dan garis salat.
// Aplikasi dijalankan dengan folder data sementara (testEnv); tidak ada email asli dan tidak ada browser yang dibuka:
// tautan keluar dicatat (NOTCH_TEST_BROWSER_LOG) alih-alih dibuka.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { testEnv } = require('./testenv');
const { startFakeGoogle, MODIFY, READONLY } = require('./fake-google');
const { findChrome } = require('../src/main/browser');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect(port) {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const target = targets.find((t) => t.type === 'page' && t.url.startsWith('app://'));
      if (!target) continue;
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
      let id = 0;
      const pending = new Map();
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id) pending.get(msg.id)?.(msg);
      };
      const send = (method, params = {}) => new Promise((resolve) => {
        pending.set(++id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
      const run = async (expression) => {
        const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (res.error) throw new Error(res.error.message);
        if (res.result.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text);
        return res.result.result.value;
      };
      const shot = async (file) => {
        const res = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(file, Buffer.from(res.result.data, 'base64'));
      };
      return { run, send, shot, close: () => ws.close() };
    } catch {
      // belum siap
    }
  }
  throw new Error('Aplikasi tidak bisa dihubungi');
}

// Ukuran jendela: toleransi 1 px karena pembulatan skala layar.
const near = (size, w, h) => { const [a, b] = String(size).split('x').map(Number); return Math.abs(a - w) <= 1 && Math.abs(b - h) <= 1; };

async function until(fn, ms = 10000, step = 200) {
  const end = Date.now() + ms;
  let value;
  while (Date.now() < end) {
    value = await fn();
    if (value) return value;
    await sleep(step);
  }
  return value;
}

/**
 * @param exe     electron.exe (salinan Electron dev atau salinan paket rilis)
 * @param args    argumen setelah port debug (mode dev: path proyek)
 * @param port    port debug
 * @param check   (nama, ok, detail) pencatat hasil
 * @param label   awalan nama cek (mis. "di paket rilis")
 * @param shots   folder tangkapan layar (opsional)
 * @param mail    false = paket rilis: hanya garis salat, lalu periksa bahwa hook uji (NOTCH_TEST_*) diabaikan
 */
async function runMailChecks({ exe, args = [], port, check, label = '', shots, mail = true }) {
  const tag = (name) => (label ? `${name} ${label}` : name);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-mail-'));
  const data = path.join(work, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'test-input.json'), JSON.stringify({ cursor: { x: -10000, y: -10000 } }));
  const browserLog = path.join(work, 'browser.log');
  const google = await startFakeGoogle({ scope: READONLY });
  // Dua email belum dibaca tambahan (DATA CONTOH) supaya "Tandai semua" menandai lebih dari satu.
  for (const n of [1, 2]) {
    google.state.messages.push({
      id: `m-x${n}`, labelIds: ['INBOX', 'UNREAD'], internalDate: String(Date.now() - 200000 - n), snippet: `Contoh ${n}`,
      headers: { From: `Contoh ${n} <c${n}@contoh.test>`, Subject: `Contoh ${n}` },
      parts: [{ mimeType: 'text/plain', data: `Isi contoh ${n}.` }]
    });
  }
  // Email sudah dibaca dengan subjek sangat panjang (bug #5): tidak ikut daftar belum dibaca.
  const LONG_SUBJECT = 'Lowongan kerja: Senior Software Engineer (Backend, Node.js dan Electron) untuk tim produk Windows, penempatan Jakarta, gaji kompetitif, lamar sebelum akhir bulan ini ya';
  google.state.messages.push({
    id: 'm-long', labelIds: ['INBOX'], internalDate: String(Date.now() - 300000), snippet: 'Lowongan',
    headers: { From: 'HRD <hrd@contoh.test>', Subject: LONG_SUBJECT },
    parts: [{ mimeType: 'text/plain', data: 'Isi lowongan.' }]
  });
  const logLines = () => (fs.existsSync(browserLog) ? fs.readFileSync(browserLog, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : []);
  const posts = (pathEnd) => google.state.calls.filter((c) => c.method === 'POST' && c.path.endsWith(pathEnd));
  const marked = () => posts('/messages/batchModify').flatMap((c) => JSON.parse(c.body).ids);
  const expectedChrome = await findChrome();
  const hookDir = path.join(work, 'hook-dir');
  fs.mkdirSync(hookDir);
  const child = spawn(exe, [`--remote-debugging-port=${port}`, '--mute-audio', ...args], {
    env: testEnv(data, { NOTCH_TEST_GOOGLE: google.url, NOTCH_TEST_BROWSER_LOG: browserLog, ...(mail ? {} : { NOTCH_TEST_INSTALL_DIR: hookDir }) }),
    stdio: 'ignore'
  });
  let page;
  try {
    page = await connect(port);
    await sleep(2500);
    await page.run('document.getElementById("consent-manual").click()');
    await sleep(500);

    // ---------- Garis salat ----------
    await page.run('showView("prayer")');
    await sleep(700);
    await page.run('document.getElementById("close").click()');
    await sleep(700);
    await page.run('document.getElementById("pill").click()');
    await sleep(120);
    const arcOpen = await page.run(`(() => { const done = document.querySelector('#arc path.done'); const cs = getComputedStyle(done);
      return { anims: done.getAnimations().length, stroke: cs.stroke, filter: cs.filter, transition: cs.transitionProperty + ' ' + cs.transitionDuration,
        width: cs.strokeWidth, progress: Number(done.dataset.progress), marks: [...document.querySelectorAll('#arc .mark')].map((m) => m.getAttribute('class').replace('mark ', '')),
        past: prayer.today.filter((p) => p.key !== 'sunrise' && p.time <= Date.now()).length, art: document.getElementById('prayer-bg').dataset.art }; })()`);
    check(tag('Garis salat: bagian yang lewat stabilo #B6FF3B 2.5px dengan glow'), arcOpen.stroke === 'rgb(182, 255, 59)' && /drop-shadow/.test(arcOpen.filter) && arcOpen.width === '2.5px', JSON.stringify({ stroke: arcOpen.stroke, filter: arcOpen.filter, width: arcOpen.width }));
    check(tag('Garis salat: animasi garis tergambar saat panel dibuka'), arcOpen.anims >= 1, `animasi ${arcOpen.anims}`);
    check(tag('Garis salat: transisi halus saat waktu berganti (stroke-dasharray)'), /stroke-dasharray/.test(arcOpen.transition), arcOpen.transition);
    const pastMarks = arcOpen.marks.filter((m) => m === 'past').length;
    check(tag('Garis salat: tanda waktu yang sudah lewat terisi, berikutnya ditandai'), arcOpen.marks.length === 5 && pastMarks === arcOpen.past && arcOpen.marks.filter((m) => m === 'next').length <= 1 && arcOpen.progress >= 0 && arcOpen.progress <= 1, arcOpen.marks.join(','));
    // Kontras teks putih di atas latar + scrim (WCAG 4.5:1): latar digambar ulang di kanvas dengan gradien scrim
    // dari CSS, lalu diukur di kotak tiap teks (persentil 90 luminansi, tanpa bayangan teks).
    const contrast = await page.run(`(async () => {
      const img = new Image(); img.src = '../../assets/kaaba.webp'; await img.decode();
      const bg = document.getElementById('prayer-bg').getBoundingClientRect();
      const W = Math.round(bg.width), H = Math.round(bg.height), s = 1.06;
      const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, -W * (s - 1) / 2, -H * (s - 1) / 2, W * s, H * s);
      const grad = g.createLinearGradient(0, 0, 0, H);
      const css = getComputedStyle(document.getElementById('prayer-bg'), '::after').backgroundImage;
      for (const m of css.matchAll(/(rgba?\\([^)]*\\))\\s+([\\d.]+)%/g)) grad.addColorStop(Number(m[2]) / 100, m[1]);
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const ratio = (el) => { const r = el.getBoundingClientRect(); const x = Math.max(0, Math.round(r.left - bg.left)), y = Math.max(0, Math.round(r.top - bg.top));
        const d = g.getImageData(x, y, Math.max(1, Math.min(W - x, Math.round(r.width))), Math.max(1, Math.min(H - y, Math.round(r.height)))).data; const L = [];
        for (let i = 0; i < d.length; i += 4) L.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
        L.sort((a, b) => a - b); return Math.round(1.05 / (L[Math.floor(L.length * 0.9)] + 0.05) * 10) / 10; };
      const items = { hitung: document.getElementById('countdown'), menuju: document.getElementById('next-name') };
      document.querySelectorAll('#times li').forEach((li, i) => (items['label' + i] = li));
      const out = {}; for (const [k, el] of Object.entries(items)) out[k] = ratio(el);
      const t = document.getElementById('times').getBoundingClientRect(), a = document.getElementById('arc').getBoundingClientRect();
      return { ...out, posisi: [a.top, a.bottom, t.top, t.bottom].map((v) => Math.round((v - bg.top) / H * 100)).join('/') + '%' }; })()`);
    const worst = Math.min(...Object.values(contrast).filter((v) => typeof v === 'number'));
    check(tag('Latar salat: teks putih tetap kontras >= 4.5:1 di atas scrim'), worst >= 4.5, JSON.stringify(contrast));
    const pulse = await page.run('(() => { const n = document.querySelector("#arc .mark.next"); return n ? getComputedStyle(n).animationName : "tidak ada"; })()');
    check(tag('Garis salat: tanda berikutnya berdenyut (1.8 s)'), pulse === 'arc-pulse' || (pulse === 'tidak ada' && pastMarks === 5), pulse);
    check(tag('Latar salat: kaaba-bright-bg dengan scrim lokal, tengah terang (data-art=bright)'), arcOpen.art === 'bright', arcOpen.art);
    if (shots) await page.shot(path.join(shots, 'garis-salat.png'));
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.run('document.getElementById("close").click()');
    await sleep(700);
    await page.run('document.getElementById("pill").click()');
    await sleep(120);
    const still = await page.run(`(() => { const done = document.querySelector('#arc path.done'); const n = document.querySelector('#arc .mark.next');
      return { anims: done.getAnimations().length, transition: getComputedStyle(done).transitionDuration, pulse: n ? getComputedStyle(n).animationName : 'none', dash: done.style.strokeDasharray }; })()`);
    check(tag('Garis salat: reduced-motion dihormati (tanpa animasi, transisi, atau denyut)'), still.anims === 0 && /^0s/.test(still.transition) && still.pulse === 'none' && still.dash !== '', JSON.stringify(still));
    await page.send('Emulation.setEmulatedMedia', { features: [] });

    if (!mail) {
      // Paket rilis (dimuat dari app.asar): semua hook NOTCH_TEST_* harus diabaikan. Tidak ada login/tautan di sini,
      // karena tanpa hook browser log, tautan akan benar-benar membuka Chrome.
      const sec = await until(() => page.run('window.notch.init().then((s) => s.security.aclChecked ? s.security : null)'), 15000, 500);
      check(tag('Hook uji mati: NOTCH_TEST_INSTALL_DIR diabaikan'), Boolean(sec) && path.resolve(sec.installDir).toLowerCase() === path.dirname(path.resolve(exe)).toLowerCase(), sec ? sec.installDir : '');
      check(tag('Hook uji mati: tidak ada permintaan ke Google tiruan, tidak ada catatan browser'), google.state.calls.length === 0 && logLines().length === 0);
      return;
    }

    // Selesaikan OAuth seperti pengguna menyetujui: ambil URL dari catatan browser, panggil callback loopback.
    const completeOAuth = async (before) => {
      const entry = await until(() => logLines().length > before && logLines().at(-1), 10000);
      const url = entry ? new URL(entry.args.at(-1)) : null;
      if (url) await fetch(`${url.searchParams.get('redirect_uri')}?state=${encodeURIComponent(url.searchParams.get('state'))}&code=kode-uji`).catch(() => {});
      return { entry, url };
    };
    const ACCOUNT = encodeURIComponent(google.state.email);
    const mailState = () => page.run(`(() => { const box = document.getElementById('gmail-markread');
      return { markall: !document.getElementById('mail-markall').hidden, checked: box.checked, disabled: box.disabled, onOpen: document.getElementById('gmail-mark-open').checked,
        onOpenDisabled: document.getElementById('gmail-mark-open').disabled, status: document.getElementById('markread-status').textContent, sub: document.getElementById('mail-sub').textContent }; })()`);
    const openAndWait = async (id, pattern) => {
      await page.run(`openMail(${JSON.stringify(id)})`);
      await until(() => page.run(`${pattern}.test(document.getElementById("reader-body").textContent) && !/Memuat/.test(document.getElementById("reader-status").textContent)`), 8000);
      await sleep(500);
    };

    // ---------- Login bawaan: lewat Chrome (dicatat), URL aman, HANYA gmail.readonly (N14) ----------
    await page.run('window.notch.gmail.setClient("123-uji.apps.googleusercontent.com", "")');
    await page.run('window.__login = window.notch.gmail.login().then(() => "ok", (e) => e.message); true'); // nilai true: jangan tunggu login selesai
    const first = await completeOAuth(0);
    const loginEntry = first.entry;
    const auth = first.url;
    check(tag('Login OAuth dibuka lewat Chrome bila terpasang (argumen "--" + URL tunggal, tanpa shell)'),
      Boolean(loginEntry) && (expectedChrome ? loginEntry.via === 'chrome' && loginEntry.exe === expectedChrome && loginEntry.args.length === 2 && loginEntry.args[0] === '--' : loginEntry.via === 'default'),
      loginEntry ? `${loginEntry.via} ${loginEntry.exe || ''}` : 'tidak ada catatan');
    check(tag('Login bawaan: https://accounts.google.com, scope HANYA gmail.readonly'), Boolean(auth) && auth.origin === 'https://accounts.google.com' && auth.searchParams.get('scope') === READONLY && auth.searchParams.get('include_granted_scopes') === 'true', auth ? auth.searchParams.get('scope') : '');
    const loginResult = await page.run('window.__login');
    check(tag('Login selesai dengan Google tiruan'), loginResult === 'ok', loginResult);
    const ready = await until(() => page.run('window.notch.init().then((s) => s.gmail.summary && s.gmail.summary.items.length >= 5 ? s.gmail : null)'), 15000, 400);
    check(tag('Gmail terhubung hanya baca: daftar memuat id, Tandai dibaca mati'), Boolean(ready) && ready.modify === false && ready.markRead.active === false && ready.markRead.enabled === false && ready.summary.items.every((m) => typeof m.id === 'string'), ready ? `${ready.summary.count} belum dibaca` : 'tidak termuat');
    let alertSeen = '';
    for (let i = 0; i < 12; i++) {
      alertSeen ||= await page.run('document.body.dataset.alert === "warn" ? document.getElementById("pill-text").textContent : ""');
      await sleep(250);
    }
    check(tag('Hanya baca: tidak ada peringatan "hubungkan ulang" di notch'), alertSeen === '', alertSeen);

    // ---------- Pop-up email: teks polos (hanya baca: tidak menandai) ----------
    await page.run('document.getElementById("pill").click()');
    await sleep(600);
    await page.run('showView("mail")');
    await sleep(400);
    const ro = await mailState();
    check(tag('Hanya baca: tombol "Tandai semua dibaca" tidak ada'), !ro.markall, JSON.stringify(ro));
    await page.run('document.querySelector(\'#mail-list [data-id="m-html"]\').click()');
    const html = await until(() => page.run(`(() => { const b = document.getElementById('reader-body'); if (!b.textContent || /Memuat/.test(document.getElementById('reader-status').textContent)) return null;
      const r = document.getElementById('mail-reader');
      return { text: b.textContent, children: b.children.length, imgs: r.querySelectorAll('img').length, links: r.querySelectorAll('a').length, frames: document.querySelectorAll('iframe, object, embed').length,
        subject: document.getElementById('reader-subject').textContent, from: document.getElementById('reader-from').textContent, time: document.getElementById('reader-time').textContent,
        size: innerWidth + 'x' + innerHeight, scroll: getComputedStyle(b).overflowY, status: document.getElementById('reader-status').textContent }; })()`), 8000);
    await sleep(400);
    check(tag('Pop-up email: pengirim, subjek, waktu tampil'), Boolean(html) && html.subject === 'Jadwal rapat' && /tim@contoh\.test/.test(html.from) && html.time !== '', html ? `${html.subject} | ${html.from} | ${html.time}` : 'tidak terbuka');
    check(tag('Pop-up email: HTML jadi teks polos (tanpa elemen, gambar, tautan, skrip)'), Boolean(html) && /Halo Budi/.test(html.text) && html.children === 0 && html.imgs === 0 && html.links === 0 && html.frames === 0 && !/[<>]|alert\(1\)|pelacak|jahat/.test(html.text), html ? JSON.stringify({ text: html.text.slice(0, 80), children: html.children, imgs: html.imgs, links: html.links }) : '');
    check(tag('Pop-up email: tidak ada permintaan ke gambar remote'), !google.state.calls.some((c) => /pixel|pelacak/.test(c.path)));
    check(tag('Pop-up email: panel melebar sementara (380x330) dan isi bisa di-scroll'), Boolean(html) && near(html.size, 380, 330) && /auto|scroll/.test(html.scroll), html ? `${html.size} ${html.scroll}` : '');
    check(tag('Hanya baca: membuka email tidak mengirim permintaan tulis'), posts('/messages/batchModify').length === 0 && !/Ditandai/.test(html ? html.status : ''), marked().join(','));
    if (shots) await page.shot(path.join(shots, 'popup-email.png'));
    await page.run('document.getElementById("reader-gmail").click()');
    const gmailEntry = await until(() => logLines().find((e) => /mail\.google\.com/.test(e.args.join(' '))), 5000);
    check(tag('"Buka di Gmail": Chrome, akun yang terhubung (authuser), URL email tersebut (N17)'), Boolean(gmailEntry) && gmailEntry.args.at(-1) === `https://mail.google.com/mail/u/?authuser=${ACCOUNT}#inbox/m-html` && (!expectedChrome || gmailEntry.via === 'chrome'), gmailEntry ? gmailEntry.args.join(' ') : '');
    await page.run('document.getElementById("reader-close").click()');
    await sleep(500);
    const closed = await page.run('({ hidden: document.getElementById("mail-reader").hidden, body: document.getElementById("reader-body").textContent, size: innerWidth + "x" + innerHeight })');
    check(tag('Pop-up ditutup: isi dibersihkan, panel kembali 300x225'), closed.hidden && closed.body === '' && near(closed.size, 300, 225), JSON.stringify(closed));
    check(tag('Hanya baca: prepareMarkAll ditolak'), await page.run('window.notch.gmail.prepareMarkAll().then(() => false, (e) => /Nyalakan/.test(e.message))'));

    // ---------- Subjek panjang (bug #5) dan tombol ✕ (bug #4) ----------
    const box = (await page.run('window.notch.init().then((s) => s.window.bounds)'));
    const cursorAt = (p) => fs.writeFileSync(path.join(data, 'test-input.json'), JSON.stringify({ cursor: p }));
    const modeNow = () => page.run('document.body.dataset.mode');
    cursorAt({ x: box.x + 150, y: box.y + 100 }); // di dalam panel, tidak disematkan
    await page.run('window.notch.pin(false)');
    await sleep(1000);
    check(tag('Panel tidak disematkan tetap terbuka selagi kursor di dalamnya'), (await modeNow()) === 'open');
    await page.run('openMail("m-long")');
    const longSubject = await until(() => page.run(`(() => { const s = document.getElementById('reader-subject'); if (!s.textContent) return null; const cs = getComputedStyle(s); const r = s.getBoundingClientRect();
      return { text: s.textContent, title: s.title, overflowY: cs.overflowY, scroll: s.scrollHeight, client: s.clientHeight, bottom: r.bottom, body: document.getElementById('reader-body').getBoundingClientRect().top, size: innerWidth + 'x' + innerHeight }; })()`), 8000);
    const cut = !longSubject || (longSubject.scroll > longSubject.client + 1 && !/auto|scroll/.test(longSubject.overflowY));
    check(tag('Subjek panjang di pop-up: tidak ada teks terpotong (membungkus penuh, bila lebih dari 4 baris bisa digulir)'), Boolean(longSubject) && longSubject.text === LONG_SUBJECT && !cut && longSubject.bottom <= longSubject.body + 1, longSubject ? JSON.stringify({ lines: Math.round(longSubject.scroll / 15), scroll: longSubject.scroll, client: longSubject.client, overflowY: longSubject.overflowY }) : 'tidak terbuka');
    check(tag('Subjek panjang: tooltip memuat subjek lengkap'), Boolean(longSubject) && longSubject.title === LONG_SUBJECT);
    // Scrollbar subjek (regresi #6): 1-4 baris tanpa scrollbar; 5+ baris bisa digulir. Lebar sama = tak ada scrollbar.
    const SUBJECTS = {
      1: 'Rapat singkat',
      3: 'Lowongan kerja: Senior Software Engineer (Backend, Node.js dan Electron) untuk tim produk Windows, penempatan Jakarta',
      4: 'Lowongan kerja: Senior Software Engineer (Backend, Node.js dan Electron) untuk tim produk Windows, penempatan Jakarta, gaji kompetitif, lamar cepat ya',
      6: 'Lowongan kerja: Senior Software Engineer (Backend, Node.js dan Electron) untuk tim produk Windows, penempatan Jakarta, gaji kompetitif, lamar sebelum akhir bulan ini ya, kuota terbatas, tes online menyusul, hubungi HRD kami segera'
    };
    const lines = {};
    for (const [n, subj] of Object.entries(SUBJECTS)) {
      const id = `m-lines${n}`;
      google.state.messages.push({ id, labelIds: ['INBOX'], internalDate: String(Date.now() - 400000 - Number(n)), snippet: 'Uji baris', headers: { From: 'Uji <uji@contoh.test>', Subject: subj }, parts: [{ mimeType: 'text/plain', data: 'Isi uji.' }] });
      await page.run(`openMail(${JSON.stringify(id)})`);
      lines[n] = await until(() => page.run(`(() => { const s = document.getElementById('reader-subject'); if (s.textContent !== ${JSON.stringify(subj)}) return null; return { sh: s.scrollHeight, ch: s.clientHeight, ow: s.offsetWidth, cw: s.clientWidth, oy: getComputedStyle(s).overflowY }; })()`), 6000, 150);
      await page.run('document.getElementById("reader-close").click()');
      await sleep(150);
    }
    const noBar = (l) => l && l.sh <= l.ch + 1 && l.ow === l.cw;
    check(tag('Subjek 1-4 baris: tanpa scrollbar (scrollHeight <= clientHeight, offsetWidth = clientWidth)'), [1, 3, 4].every((n) => noBar(lines[n])), JSON.stringify(lines));
    check(tag('Subjek 6 baris: bisa digulir (scrollHeight > clientHeight, overflow-y auto)'), Boolean(lines[6]) && lines[6].sh > lines[6].ch && lines[6].oy === 'auto', JSON.stringify(lines[6]));
    if (shots) await page.shot(path.join(shots, 'subjek-panjang.png'));
    await page.run('openMail("m-long")'); // kembalikan pop-up subjek panjang untuk uji ✕ di bawah
    await until(() => page.run(`document.getElementById('reader-subject').textContent === ${JSON.stringify(LONG_SUBJECT)} && getComputedStyle(document.getElementById('mail-reader')).display !== 'none' ? true : null`), 6000, 150);
    await sleep(300);
    const rb = await page.run('window.notch.init().then((s) => s.window.bounds)');
    cursorAt({ x: rb.x + rb.width - 14, y: rb.y + 12 }); // di atas ✕, di luar lebar panel biasa (300)
    await sleep(500);
    check(tag('Pop-up terbuka melebar dan kursor di ✕ masih di dalam jendela'), near(`${rb.width}x${rb.height}`, 380, 330) && (await modeNow()) === 'open', JSON.stringify(rb));
    await page.run('document.getElementById("reader-close").click()');
    await sleep(1200); // dulu: jendela menciut, kursor di luar, panel menciut ke pill dalam ±0,5 dtk
    check(tag('✕ menutup pop-up tetapi panel tetap terbuka (kursor di bekas ✕)'), (await page.run('document.getElementById("mail-reader").hidden')) && (await modeNow()) === 'open');
    const shrunk = await page.run('window.notch.init().then((s) => s.window.bounds)');
    check(tag('Setelah ✕, jendela kembali 300x225'), near(`${shrunk.width}x${shrunk.height}`, 300, 225), JSON.stringify(shrunk));
    const closedLater = await until(async () => ((await modeNow()) === 'pill' ? true : null), 6000, 100);
    check(tag('Tenggang ✕ berakhir: kursor tetap di luar panel, panel menciut seperti biasa'), closedLater === true);
    cursorAt({ x: -10000, y: -10000 });
    await page.run('document.getElementById("pill").click()');
    await sleep(800);
    await page.run('showView("settings")');
    await sleep(300);

    // ---------- Opt-in "Tandai dibaca": teks jujur, persetujuan parsial, lalu disetujui ----------
    await page.run('showView("settings")');
    await sleep(300);
    const note = await page.run('document.getElementById("gmail-markread-note").textContent');
    check(tag('Opt-in: teks izin menyebut kirim email dan pindah ke Sampah'), /gmail\.modify/.test(note) && /mengirim email/.test(note) && /Sampah/.test(note) && !ro.checked, note.slice(0, 90));
    const toggle = (on) => page.run(`(() => { const c = document.getElementById('gmail-markread'); c.checked = ${on}; c.dispatchEvent(new Event('change')); return true; })()`);
    let before = logLines().length;
    await toggle(true);
    const partial = await completeOAuth(before); // Google tiruan hanya memberi readonly (gmail.modify tidak dicentang)
    const asked = partial.url ? partial.url.searchParams.get('scope').split(' ').sort() : [];
    check(tag('Opt-in: incremental auth meminta gmail.modify (include_granted_scopes)'), JSON.stringify(asked) === JSON.stringify([MODIFY, READONLY].sort()) && partial.url.searchParams.get('include_granted_scopes') === 'true', asked.join(' '));
    const denied = await until(async () => { const s = await mailState(); return /tidak diberikan/.test(s.status) ? s : null; }, 10000);
    check(tag('Persetujuan parsial: fitur tetap mati, pesan jelas'), Boolean(denied) && !denied.checked && !denied.markall && !(await page.run('window.notch.init().then((s) => s.gmail.markRead.enabled)')), JSON.stringify(denied));
    const stillReads = await until(() => page.run('window.notch.init().then((s) => s.gmail.summary && !s.gmail.error && s.gmail.summary.count === 5 ? s.gmail.summary.count : null)'), 10000, 400);
    check(tag('Persetujuan parsial: Gmail tetap jalan hanya baca'), stillReads === 5, String(stillReads));
    google.state.scope = `${READONLY} ${MODIFY}`; // kali ini pengguna mencentang izin tambahan
    before = logLines().length;
    await toggle(true);
    await completeOAuth(before);
    const granted = await until(async () => { const s = await mailState(); return /aktif/.test(s.status) && s.checked ? s : null; }, 10000);
    check(tag('Opt-in disetujui: Tandai dibaca aktif, tombol Tandai semua muncul'), Boolean(granted) && granted.markall && !granted.onOpenDisabled && granted.onOpen, JSON.stringify(granted));
    if (shots) {
      await page.run('document.getElementById("gmail-markread").scrollIntoView({ block: "start" })');
      await sleep(200);
      await page.shot(path.join(shots, 'opt-in-tandai-dibaca.png'));
    }

    // ---------- Pop-up OTP: tetap tersamar; dibuka = ditandai dibaca ----------
    await page.run('showView("mail")');
    await sleep(300);
    const openOtp = async () => {
      await page.run('openMail("m-otp")'); // setelah dibaca, email hilang dari daftar belum dibaca
      return until(() => page.run(`(() => { const b = document.getElementById('reader-body'); const s = document.getElementById('reader-status').textContent;
        if (!b.textContent || /Memuat/.test(s)) return null; const btn = document.getElementById('reader-reveal');
        return { text: b.textContent, subject: document.getElementById('reader-subject').textContent, reveal: !btn.hidden, label: btn.textContent, status: s }; })()`), 8000);
    };
    let otp = await openOtp();
    check(tag('Pop-up OTP: kode disamarkan, tombol "Tampilkan kode" ada'), Boolean(otp) && !/482913/.test(otp.text) && otp.reveal && otp.label === 'Tampilkan kode', otp ? otp.text.slice(0, 60) : '');
    check(tag('Tandai dibaca aktif: membuka email menandainya dibaca (batchModify)'), marked().includes('m-otp') && /Ditandai dibaca/.test(otp ? otp.status : ''), marked().join(','));
    if (shots) await page.shot(path.join(shots, 'popup-otp.png'));
    await page.run('document.getElementById("reader-reveal").click()');
    const shown = await until(() => page.run('(() => { const t = document.getElementById("reader-body").textContent; return /482913/.test(t) ? { label: document.getElementById("reader-reveal").textContent } : null; })()'), 5000);
    check(tag('Pop-up OTP: kode tampil hanya setelah klik eksplisit'), Boolean(shown) && shown.label === 'Sembunyikan kode', shown ? shown.label : 'tidak tampil');
    await page.run('document.getElementById("reader-close").click()');
    await sleep(400);
    const gone = await page.run('document.getElementById("mail-reader").innerText + document.getElementById("mail-list").innerText');
    otp = await openOtp();
    check(tag('Pop-up OTP: ditutup = kode hilang; dibuka lagi = tersamar lagi'), !/482913/.test(gone) && Boolean(otp) && !/482913/.test(otp.text), otp ? otp.text.slice(0, 40) : '');
    await page.run('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
    await sleep(400);
    check(tag('Pop-up: Esc menutup'), await page.run('document.getElementById("mail-reader").hidden'));
    const disk = fs.readdirSync(data).filter((f) => fs.statSync(path.join(data, f)).isFile()).map((f) => fs.readFileSync(path.join(data, f)).toString('latin1')).join('\n');
    check(tag('Isi email dan kode tidak tersimpan di folder data'), !/482913|Halo Budi|Jadwal rapat|Beli beras/.test(disk));

    // ---------- Setelan: tandai saat dibuka mati ----------
    await page.run('(() => { const c = document.getElementById("gmail-mark-open"); c.checked = false; c.dispatchEvent(new Event("change")); })()');
    await sleep(600);
    const off = await page.run('window.notch.init().then((s) => s.gmail.markRead.onOpen)');
    await openAndWait('m-plain', '/Beli beras/');
    check(tag('Setelan "tandai dibaca saat dibuka" mati: membuka tidak menandai'), off === false && !marked().includes('m-plain'), `setelan=${off}; ditandai: ${marked().join(',')}`);
    await page.run('document.getElementById("reader-close").click()');
    await sleep(300);

    // ---------- Tandai semua dibaca ----------
    const unreadBefore = google.state.messages.filter((m) => m.labelIds.includes('INBOX') && m.labelIds.includes('UNREAD')).map((m) => m.id).sort();
    await page.run('document.getElementById("mail-markall").click()');
    const confirm = await until(() => page.run('document.getElementById("mail-confirm").hidden ? null : document.getElementById("confirm-text").textContent'), 5000);
    check(tag('Tandai semua: konfirmasi "Tandai N email sebagai dibaca?"'), confirm === `Tandai ${unreadBefore.length} email sebagai dibaca?`, `${confirm} (belum dibaca: ${unreadBefore.length})`);
    if (shots) await page.shot(path.join(shots, 'tandai-semua.png'));
    await page.run('document.getElementById("confirm-no").click()');
    await sleep(300);
    const batchBefore = posts('/messages/batchModify').length;
    check(tag('Tandai semua: Batal tidak mengubah apa pun'), (await page.run('document.getElementById("mail-confirm").hidden')) && batchBefore === posts('/messages/batchModify').length);
    await page.run('document.getElementById("mail-markall").click()');
    await until(() => page.run('!document.getElementById("mail-confirm").hidden'), 5000);
    await page.run('document.getElementById("confirm-yes").click()');
    const status = await until(() => page.run('(() => { const t = document.getElementById("mail-status").textContent; return /ditandai dibaca/.test(t) ? t : null; })()'), 8000);
    const last = posts('/messages/batchModify').at(-1);
    const lastBody = last ? JSON.parse(last.body) : {};
    check(tag('Tandai semua: batchModify removeLabelIds UNREAD untuk semua belum dibaca di INBOX'), Boolean(last) && JSON.stringify([...lastBody.ids].sort()) === JSON.stringify(unreadBefore) && JSON.stringify(lastBody.removeLabelIds) === '["UNREAD"]', `${status} | ${(lastBody.ids || []).join(',')}`);
    const after = await until(() => page.run('window.notch.init().then((s) => s.gmail.summary && s.gmail.summary.count === 0 ? s.gmail.summary.count : null)'), 8000);
    check(tag('Tandai semua: hitungan belum dibaca jadi 0'), after === 0, String(after));
    check(tag('Token konfirmasi sekali pakai: markAll ulang ditolak'), await page.run('window.notch.gmail.markAll("palsu").then(() => false, () => true)'));
    check(tag('Satu-satunya permintaan tulis ke Gmail: batchModify'), google.state.calls.filter((c) => c.method !== 'GET' && c.path.startsWith('/gmail/')).every((c) => c.path.endsWith('/messages/batchModify')));

    // ---------- Validasi URL dari renderer ----------
    const rejected = await page.run('Promise.all(["../x", "a b", "x\\" --y", "m-1/../../z"].map((id) => window.notch.gmail.open(id).then(() => "dibuka", () => "ditolak")))');
    check(tag('Buka Gmail: id email tidak valid ditolak sebelum browser dibuka'), rejected.every((r) => r === 'ditolak'), rejected.join(','));
    const count = logLines().length;
    await page.run('document.getElementById("mail-open").click()');
    const inbox = await until(() => logLines().length > count && logLines().at(-1), 5000);
    check(tag('"Buka Gmail" membuka kotak masuk akun yang terhubung lewat Chrome'), Boolean(inbox) && inbox.args.at(-1) === `https://mail.google.com/mail/u/?authuser=${ACCOUNT}#inbox` && (!expectedChrome || (inbox.via === 'chrome' && inbox.args[0] === '--')), inbox ? `${inbox.via} ${inbox.args.join(' ')}` : '');
    check(tag('Semua tautan keluar hanya https://'), logLines().every((e) => e.args.at(-1).startsWith('https://')), String(logLines().length));

    // ---------- Mematikan "Tandai dibaca", lalu keluar ----------
    google.state.messages.find((m) => m.id === 'm-x1').labelIds.push('UNREAD');
    await page.run('showView("settings")');
    await sleep(300);
    await toggle(false);
    const offState = await until(async () => { const s = await mailState(); return /mati/.test(s.status) ? s : null; }, 5000);
    check(tag('Tandai dibaca dimatikan: tombol hilang, pesan soal izin di Google'), Boolean(offState) && !offState.checked && !offState.markall && offState.onOpenDisabled, JSON.stringify(offState));
    await page.run('window.notch.gmail.refresh()');
    await sleep(800);
    await page.run('showView("mail")');
    const writes = posts('/messages/batchModify').length;
    await openAndWait('m-x1', '/Isi contoh 1/');
    check(tag('Fitur mati: membuka email tidak menandai, prepareMarkAll ditolak'), posts('/messages/batchModify').length === writes && (await page.run('window.notch.gmail.prepareMarkAll().then(() => false, () => true)')));
    await page.run('document.getElementById("reader-close").click()');
    await toggle(true); // izin masih ada di token: langsung aktif tanpa login ulang
    const again = await until(async () => { const s = await mailState(); return s.checked ? s : null; }, 5000);
    check(tag('Menyalakan lagi saat izin masih ada: tanpa login ulang'), Boolean(again) && logLines().filter((e) => /accounts\.google\.com/.test(e.args.at(-1))).length === 3);
    await page.run('window.notch.gmail.logout()');
    check(tag('Keluar dari Gmail mematikan Tandai dibaca'), (await page.run('window.notch.init().then((s) => s.gmail.markRead.enabled)')) === false);
  } catch (e) {
    check(tag('uji Gmail/Chrome/garis salat berjalan'), false, e.message);
  } finally {
    page?.close();
    child.kill();
    await sleep(2000);
    await google.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { runMailChecks };
