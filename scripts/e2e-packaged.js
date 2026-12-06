'use strict';
// Uji MENJALANKAN paket rilis: node scripts/e2e-packaged.js [dist\win-unpacked]
// Build rilis menolak port debug, jadi yang dijalankan adalah SALINAN paket di folder sementara dengan
// exe dinamai electron.exe (binary, fuse, dan app.asar identik). Data memakai folder sementara.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const unpacked = path.resolve(process.argv[2] || path.join(root, 'dist', 'win-unpacked'));
const { getCurrentFuseWire, FuseV1Options } = require(path.join(root, 'node_modules', '@electron', 'fuses'));
const PORT = Number(process.env.NOTCH_PACKAGED_PORT) || 9351;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-packaged-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${name}${detail ? ` (${detail})` : ''}`);
};

// Teks yang terpotong: halaman bergeser/meluber, atau elemen keluar dari jendela.
const LAYOUT = `(() => {
  const shown = [...document.querySelectorAll('body *')].filter((e) => e.getClientRects().length && !e.closest('[hidden], #prayer-bg, #music-bg, svg'));
  const outside = shown.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; }).map((e) => e.id || e.tagName);
  const cut = shown.filter((e) => e.children.length === 0 && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).textOverflow !== 'ellipsis')
    .map((e) => e.id || e.tagName);
  return { width: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth, outside: [...new Set(outside)].slice(0, 5), cut: [...new Set(cut)].slice(0, 5) };
})()`;

(async () => {
  let app;
  try {
    const exe = path.join(unpacked, 'Notch Windows.exe');
    const wire = await getCurrentFuseWire(exe);
    check('fuse GrantFileProtocolExtraPrivileges di exe rilis: Disabled', wire[FuseV1Options.GrantFileProtocolExtraPrivileges] === 48);
    const copy = path.join(work, 'app');
    fs.cpSync(unpacked, copy, { recursive: true });
    fs.renameSync(path.join(copy, 'Notch Windows.exe'), path.join(copy, 'electron.exe'));
    const data = path.join(work, 'data');
    fs.mkdirSync(data);
    fs.writeFileSync(path.join(data, 'test-input.json'), JSON.stringify({ cursor: { x: -10000, y: -10000 } }));
    app = spawn(path.join(copy, 'electron.exe'), [`--remote-debugging-port=${PORT}`], { env: { ...process.env, NOTCH_DATA_DIR: data }, stdio: 'ignore' });
    let target;
    for (let i = 0; i < 60 && !target; i++) {
      await sleep(500);
      target = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((list) => list.find((t) => t.type === 'page' && t.url.startsWith('app://')), () => null); // about:blank = belum selesai memuat
    }
    if (!target) throw new Error('paket tidak membuka halaman');
    await sleep(3000);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
    let id = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      pending.get(message.id)?.(message);
    };
    const run = (expression) => new Promise((resolve, reject) => {
      pending.set(++id, (m) => (m.result?.exceptionDetails || m.error ? reject(new Error(m.error?.message || m.result.exceptionDetails.exception.description)) : resolve(m.result.result.value)));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });

    const page = await run('({ url: location.href, title: document.title, panel: !!document.getElementById("panel"), styled: getComputedStyle(document.querySelector("nav") || document.body).display })');
    check('halaman paket termuat (bukan chrome-error)', page.url === 'app://notch/src/renderer/index.html' && page.title === 'Notch Windows' && page.panel, page.url);
    check('CSS dan skrip termuat', page.styled === 'flex' && await run('typeof showView === "function"'));
    check('IPC dari halaman diterima', await run('window.notch.init().then((s) => Boolean(s.prayer.city))'));
    check('latar Kaabah termuat', await run('new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth === 600); i.onerror = () => r(false); i.src = "../../assets/kaaba.webp"; })'));

    const media = await run(`new Promise((done) => { const a = new Audio('app://notch/assets/adzan/adzan-makkah.mp3'); a.muted = true; a.onerror = () => done({ error: 'muat' }); a.onloadedmetadata = async () => { try { await a.play(); } catch { return done({ error: 'putar' }); } setTimeout(() => done({ duration: Math.round(a.duration), at: a.currentTime, seekable: a.seekable.length > 0 }), 1500); }; })`);
    check('adzan bawaan termuat di paket rilis dan berjalan', !media.error && media.duration >= 195 && media.duration <= 210 && media.at > 0.5 && media.seekable, JSON.stringify(media));
    const layout = async (name) => {
      const l = await run(LAYOUT);
      check(`${name}: tidak ada teks terpotong`, l.overflow <= 0 && !l.outside.length && !l.cut.length, JSON.stringify(l));
    };
    await layout('persetujuan lokasi');
    await run('document.getElementById("consent-manual").click()');
    await sleep(500);
    for (const view of ['prayer', 'notes', 'music', 'mail', 'settings']) {
      await run(`showView("${view}")`);
      await sleep(300);
      await layout(`panel ${view}`);
    }
    await run('window.notch.adzan.test(0)'); // volume 0: senyap
    await sleep(1500);
    const test = await run('({ playing: document.body.dataset.adzan === "playing", at: audio.currentTime, stop: getComputedStyle(document.getElementById("pill-stop")).display })');
    check('Tes adzan di paket rilis: diputar lewat aplikasi (volume 0), tombol stop tampil', test.playing && test.at > 0.5 && test.stop !== 'none', JSON.stringify(test));
    await layout('pill saat adzan');
    await run('stopAdzan()');
    await run('document.getElementById("close").click()');
    await sleep(800);
    const pill = await run('({ text: document.getElementById("pill-text").textContent, mode: document.body.dataset.mode })');
    check('pill termuat berisi salat dan hitung mundur', pill.mode === 'pill' && /^(Subuh|Dzuhur|Ashar|Maghrib|Isya) \d\d:\d\d:\d\d$/.test(pill.text), pill.text);
    await layout('pill');
    ws.close();
  } catch (e) {
    check('uji paket berjalan', false, e.message);
  } finally {
    app?.kill();
    await sleep(2000);
    fs.rmSync(work, { recursive: true, force: true });
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
})();
