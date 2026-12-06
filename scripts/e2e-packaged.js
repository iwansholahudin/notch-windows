'use strict';
// Uji MENJALANKAN paket rilis: node scripts/e2e-packaged.js [dist\win-unpacked]
// Build rilis menolak port debug, jadi yang dijalankan adalah SALINAN paket di folder sementara dengan
// exe dinamai electron.exe (binary, fuse, dan app.asar identik). Data memakai folder sementara.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { testEnv } = require('./testenv');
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
    app = spawn(path.join(copy, 'electron.exe'), [`--remote-debugging-port=${PORT}`], { env: testEnv(data), stdio: 'ignore' });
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
    // Lewat tombol Pengaturan, dengan volume 0 (senyap).
    await run('document.getElementById("adzan-volume").value = 0; document.getElementById("adzan-test").click()');
    await sleep(1500);
    const test = await run('({ playing: document.body.dataset.adzan === "playing", at: audio.currentTime, stop: getComputedStyle(document.getElementById("pill-stop")).display, status: document.getElementById("adzan-status").textContent })');
    check('Tes adzan di paket rilis: diputar lewat aplikasi (volume 0), tombol stop tampil', test.playing && test.at > 0.5 && test.stop !== 'none', JSON.stringify(test));
    check('Tes adzan: status "Memutar 10 detik" tampil selama adzan berbunyi', /^Memutar 10 detik/.test(test.status), test.status);
    await layout('pill saat adzan');
    await run('stopAdzan()');
    check('Tes adzan: status "Memutar…" hilang setelah adzan berhenti', (await run('document.getElementById("adzan-status").textContent')) === '');
    await run('document.getElementById("close").click()');
    await sleep(800);
    const pill = await run('({ text: document.getElementById("pill-text").textContent, mode: document.body.dataset.mode })');
    check('pill termuat berisi salat dan hitung mundur', pill.mode === 'pill' && /^(Subuh|Dzuhur|Ashar|Maghrib|Isya) \d\d:\d\d:\d\d$/.test(pill.text), pill.text);
    await layout('pill');

    // ---------- Pemberitahuan di notch (tanpa notifikasi OS) ----------
    let seq = 0;
    const inject = (extra) => fs.writeFileSync(path.join(data, 'test-input.json'), JSON.stringify({ cursor: { x: -10000, y: -10000 }, inject: { seq: ++seq, ...extra } }));
    const alertInfo = () => run(`(() => { const p = document.getElementById('pill'); const b = document.getElementById('pill-badge');
      const icon = [...document.querySelectorAll('#pill-icon svg')].find((s) => getComputedStyle(s).display !== 'none');
      return { alert: document.body.dataset.alert || '', text: document.getElementById('pill-text').textContent.trim(), badge: b.hidden ? '' : b.textContent,
        icon: icon ? icon.dataset.icon : '', h: Math.round(p.getBoundingClientRect().height), w: innerWidth, mode: document.body.dataset.mode }; })()`);
    inject({ mail: 2 });
    await sleep(600);
    let al = await alertInfo();
    check('Notch di paket rilis: "2 email baru" tampil dengan ikon dan lencana 2', al.alert === 'mail' && al.text === '2 email baru' && al.icon === 'mail' && al.badge === '2' && al.h === 40, JSON.stringify(al));
    await layout('pill dengan pemberitahuan');
    inject({ reauth: true });
    await sleep(5400);
    al = await alertInfo();
    check('Notch di paket rilis: pemberitahuan berikutnya antre lalu tampil ("Gmail perlu dihubungkan ulang", lencana !)', al.alert === 'warn' && al.text === 'Gmail perlu dihubungkan ulang' && al.badge === '!', JSON.stringify(al));
    await layout('pill dengan pemberitahuan sambung-ulang');
    await run('document.getElementById("pill").click()'); // klik: buka tab terkait (Pengaturan)
    await sleep(800);
    check('Notch di paket rilis: klik pemberitahuan membuka tab terkait', await run('document.body.dataset.mode === "open" && document.querySelector(".view.active").id === "view-settings"'));
    await run('showView("mail")'); // membuka tab Gmail menghapus lencana email
    await sleep(500);
    await run('document.getElementById("close").click()');
    await sleep(1000);
    al = await alertInfo();
    check('Notch di paket rilis: setelah tab dibuka, pemberitahuan dan lencana hilang; pill normal', !al.alert && !al.badge && al.mode === 'pill' && al.h === 30, JSON.stringify(al));
    check('Notification web diblokir (tidak ada toast dari renderer)', await run('Notification.requestPermission().then((p) => p !== "granted")'));

    // Tidak boleh ada kode notifikasi OS (toast) di dalam paket: baca langsung dari app.asar.
    const asar = require(path.join(root, 'node_modules', '@electron', 'asar'));
    const archive = path.join(unpacked, 'resources', 'app.asar');
    const packed = asar.listPackage(archive).map((f) => f.replace(/\\/g, '/').replace(/^\//, '')).filter((f) => /^src\/.*\.(js|html)$/.test(f));
    const offenders = packed.filter((f) => {
      const text = asar.extractFile(archive, f.split('/').join(path.sep)).toString('utf8').replace(/\/\/.*$/gm, '');
      return /\bnew\s+(?:electron\.)?Notification\b|Notification\.isSupported|showNotification|\btoast\b/i.test(text) || (/main\.js$/.test(f) && /require\('electron'\)/.test(text) && /\{[^}]*\bNotification\b[^}]*\}\s*=\s*require\('electron'\)/.test(text));
    });
    check('Isi app.asar tidak memanggil Notification OS atau toast', packed.length >= 8 && offenders.length === 0, offenders.join(', ') || `${packed.length} berkas diperiksa`);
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
