'use strict';
// Screenshot empat panel (untuk review desain) ke screenshots\. Memakai folder data sementara,
// DATA CONTOH untuk catatan dan Gmail, dan pemutar tiruan untuk musik.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { testEnv } = require('./testenv');
const root = path.join(__dirname, '..');
const electron = require(path.join(root, 'node_modules', 'electron'));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-shot-'));
const out = path.join(root, 'screenshots');
const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
      await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
      let id = 0;
      const pending = new Map();
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id) pending.get(msg.id)(msg.result);
      };
      const send = (method, params = {}) => new Promise((resolve) => {
        pending.set(++id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
      const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
      return { send, run, close: () => ws.close() };
    } catch {
      // belum siap
    }
  }
  throw new Error('Aplikasi tidak bisa dihubungi');
}

// Periksa ukuran huruf terkecil dan bagian yang terpotong ke samping.
const AUDIT = `(() => {
  const visible = [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && !e.closest('[hidden]'));
  const sizes = visible.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.matches('input,select,textarea'))
    .map((e) => parseFloat(getComputedStyle(e).fontSize));
  const view = document.querySelector('.view.active');
  const box = view.getBoundingClientRect();
  const outside = visible.filter((e) => view.contains(e) && !e.closest('#prayer-bg') && !e.closest('#music-bg') && e.id !== 'music-bg')
    .filter((e) => { const r = e.getBoundingClientRect(); return r.right > box.right + 1 || r.left < box.left - 1; })
    .map((e) => e.id || e.tagName);
  return { window: innerWidth + 'x' + innerHeight, minFont: Math.min(...sizes), outside: [...new Set(outside)].slice(0, 6) };
})()`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  // Kursor asli diabaikan supaya hasil tidak dipengaruhi gerakan mouse.
  fs.writeFileSync(path.join(dataDir, 'test-input.json'), '{}');
  const player = spawn(electron, [path.join(root, 'test-fixtures', 'player')], { stdio: 'ignore' });
  const app = spawn(electron, [`--remote-debugging-port=${PORT}`, root], { env: testEnv(dataDir), stdio: 'ignore' });
  try {
    const page = await connect();
    await sleep(2500);
    const shot = async (name) => {
      await sleep(700);
      const res = await page.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(res.data, 'base64'));
      console.log(name, JSON.stringify(await page.run(AUDIT).catch(() => null)));
    };
    const view = (name) => page.run(`document.querySelector('[data-view=${name}]').click()`);

    await shot('0-persetujuan');
    await page.run('document.getElementById("consent-manual").click()');
    await view('prayer');
    await shot('1-salat');

    await page.run('(async () => { await window.notch.notes.add("Belanja mingguan\\nBeras 5 kg"); await window.notch.notes.add("Agenda rapat (contoh)\\n1. Tinjau progres\\n2. Jadwal rilis\\n3. Tindak lanjut"); notes = await window.notch.notes.list(); await openNote(notes[0].id); })()');
    await view('notes');
    await shot('2-catatan');

    let playing = false;
    for (let i = 0; i < 30 && !playing; i++) {
      await sleep(500);
      playing = await page.run('window.notch.init().then((s) => String(s.media.title).startsWith("Lagu Uji") && Boolean(s.media.thumbnail))');
    }
    if (playing) {
      await view('music');
      await shot('3-musik');
    } else console.log('3-musik DILEWATI: sesi media aktif bukan pemutar uji');

    await page.run(`onGmail({ connected: true, clientId: '', hasSecret: false, busy: false, error: null, summary: { count: 66, otpCount: 2, spamOtpCount: 1, checked: Date.now(), items: [
      { from: 'Bank Contoh <no-reply@contoh.test>', subject: 'Kode verifikasi Anda ••••', time: Date.now(), otp: true, spam: true },
      { from: 'Toko Contoh', subject: 'OTP masuk akun', time: Date.now() - 600000, otp: true },
      { from: 'Rekan Contoh', subject: 'Jadwal rapat diperbarui untuk minggu depan', time: Date.now() - 3600000, otp: false },
      { from: 'Layanan Contoh', subject: 'Tagihan bulan ini', time: Date.now() - 7200000, otp: false },
      { from: 'Info Contoh', subject: 'Ringkasan mingguan', time: Date.now() - 9000000, otp: false } ] } })`);
    await view('mail');
    await shot('4-gmail');

    await view('settings');
    await shot('5-pengaturan');
    await page.run('document.getElementById("adzan-set").scrollIntoView()');
    await shot('5b-adzan');
    await page.run('document.getElementById("close").click()');
    await sleep(500);
    const res = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 160, height: 30, scale: 1 } });
    fs.writeFileSync(path.join(out, '6-tertutup.png'), Buffer.from(res.data, 'base64'));
    console.log('6-tertutup', await page.run('innerWidth + "x" + innerHeight + " " + (document.getElementById("pill").scrollWidth <= innerWidth) + " " + document.getElementById("pill").innerText'));
    page.close();
  } finally {
    player.kill();
    app.kill();
    await sleep(1500);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
})();
