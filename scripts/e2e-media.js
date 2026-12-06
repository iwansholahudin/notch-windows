'use strict';
// Uji panel musik ujung ke ujung dengan pemutar tiruan.
// Pakai: node scripts/e2e-media.js (mode dev saja; build rilis menolak port debug).
// Tombol hanya ditekan bila sesi media aktif adalah pemutar tiruan.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { testEnv } = require('./testenv');
const root = path.join(__dirname, '..');
const electron = require(path.join(root, 'node_modules', 'electron'));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-media-'));
const shots = path.join(root, 'test-output', 'dev');
const PORT = 9335;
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

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${name}${detail ? ` (${detail})` : ''}`);
};

(async () => {
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'test-input.json'), '{}');
  const player = spawn(electron, [path.join(root, 'test-fixtures', 'player')], { stdio: 'ignore' });
  const app = spawn(electron, [`--remote-debugging-port=${PORT}`, root], {
    env: testEnv(dataDir), // folder data sementara, tidak pernah data pengguna
    stdio: 'ignore'
  });
  try {
    const page = await connect();
    const media = () => page.run('window.notch.init().then((s) => s.media)');
    const until = async (test) => {
      let state;
      for (let i = 0; i < 40; i++) {
        state = await media();
        if (state && test(state)) return state;
        await sleep(500);
      }
      return null;
    };

    // Tutup layar izin lokasi lewat tombolnya, supaya tidak menutupi bar saat diklik.
    await sleep(2000);
    await page.run('document.getElementById("consent-manual").click()');
    const first = await until((m) => m.title === 'Lagu Uji Notch 1' && m.thumbnail);
    if (!first) {
      const m = await media();
      throw new Error(m.active ? 'sesi aktif bukan pemutar uji (jeda musik lain dulu)' : `tidak ada sesi media${m.unavailable ? ', skrip tidak bisa jalan' : ''}`);
    }
    check('judul dan artis terbaca', first.artist === 'Artis Uji é', `${first.title} / ${first.artist}`);
    check('thumbnail album terbaca', first.thumbnail.startsWith('data:image/'), `${Math.round(first.thumbnail.length / 1024)} KB`);

    await page.run('document.getElementById("pill").click(); document.querySelector("[data-view=music]").click()');
    await sleep(1200);
    check('latar mengikuti gambar album', await page.run('document.getElementById("music-bg").style.backgroundImage.includes("data:image/")'));
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, '4-musik-aktif.png'), Buffer.from(shot.data, 'base64'));

    check('posisi dan durasi lagu tampil', await page.run('!document.getElementById("seek").hidden && document.getElementById("total").textContent === "0:30"'));
    const click = (id) => page.run(`document.getElementById("${id}").click()`);
    check('status memutar', Boolean(await until((m) => m.playing)));
    await click('toggle');
    check('tombol jeda', Boolean(await until((m) => m.title?.startsWith('Lagu Uji') && !m.playing)));
    await click('toggle');
    check('tombol putar', Boolean(await until((m) => m.title?.startsWith('Lagu Uji') && m.playing)));
    await click('next');
    check('tombol next', Boolean(await until((m) => m.title === 'Lagu Uji Notch 2')));
    await click('prev');
    check('tombol prev', Boolean(await until((m) => m.title === 'Lagu Uji Notch 1')));
    // Seek: klik dan seret sungguhan pada bar (lagu dijeda supaya posisinya diam).
    await click('toggle');
    await until((m) => !m.playing && m.canSeek);
    check('sumber mendukung seek: bar interaktif', await page.run('!document.getElementById("progress").disabled && getComputedStyle(document.getElementById("progress")).cursor === "pointer"'));
    await sleep(800);
    const bar = await page.run('(() => { const r = document.getElementById("progress").getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; })()');
    const mouse = (type, fraction) => page.send('Input.dispatchMouseEvent', { type, x: bar.x + bar.w * fraction, y: bar.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', 2 / 3);
    await mouse('mouseReleased', 2 / 3);
    let at = await until((m) => Math.abs(m.position - 20) <= 2);
    check('klik pada bar mengubah posisi lagu', Boolean(at), at ? `posisi ${at.position}` : `posisi ${(await media()).position}`);
    await mouse('mousePressed', 2 / 3);
    for (const f of [0.5, 0.35, 1 / 6]) await mouse('mouseMoved', f);
    await mouse('mouseReleased', 1 / 6);
    at = await until((m) => Math.abs(m.position - 5) <= 2);
    check('seret pada bar mengubah posisi lagu', Boolean(at), at ? `posisi ${at.position}` : `posisi ${(await media()).position}`);
    check('posisi tidak valid ditolak', await page.run('Promise.all([-1, 31, 1.5, "3"].map((v) => window.notch.mediaSeek(v).then(() => false, () => true))).then((r) => r.every(Boolean))'));
    check('sumber tanpa seek: indikator saja', await page.run('window.notch.init().then((s) => { onMedia({ ...s.media, canSeek: false }); const p = document.getElementById("progress"); const css = getComputedStyle(p); return p.disabled && css.cursor === "default" && css.pointerEvents === "none" && !document.getElementById("seek").hidden; })'));
    player.kill();
    check('sesi hilang saat pemutar ditutup', Boolean(await until((m) => !m.title?.startsWith('Lagu Uji'))));
    page.close();
  } catch (e) {
    check('uji berjalan', false, e.message);
  } finally {
    player.kill();
    app.kill();
    await sleep(1500);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
})();
