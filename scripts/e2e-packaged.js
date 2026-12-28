'use strict';
// Uji MENJALANKAN paket rilis: node scripts/e2e-packaged.js [dist\win-unpacked]
// Build rilis menolak port debug, jadi yang dijalankan adalah SALINAN paket di folder sementara dengan
// exe dinamai electron.exe (binary, fuse, dan app.asar identik). Data memakai folder sementara.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { testEnv } = require('./testenv');
const { runMailChecks } = require('./e2e-mail');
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

// Jalankan salinan paket dan sambungkan ke halamannya. run = null bila halaman tidak pernah terbuka.
async function launchCopy(exePath, dataDir, stdio = 'ignore', args = []) {
  const proc = spawn(exePath, [`--remote-debugging-port=${PORT}`, ...args], { env: testEnv(dataDir), stdio });
  let exited = false;
  proc.on('exit', () => (exited = true));
  let target;
  for (let i = 0; i < 40 && !target && !exited; i++) {
    await sleep(500);
    target = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((list) => list.find((t) => t.type === 'page' && t.url.startsWith('app://')), () => null);
  }
  if (!target) return { proc, run: null, close() {} };
  await sleep(2500);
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
  return { proc, run, close: () => ws.close() };
}

// Jendela uji asli + pemeriksa klik (scripts/topedge-probe.ps1): satu perintah, satu jawaban JSON.
function startProbe() {
  const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'topedge-probe.ps1'), '-OffsetX', '130'], { env: testEnv(work), stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = require('node:readline').createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const answer = () => Promise.race([lines.next().then((l) => JSON.parse(l.value)), sleep(20000).then(() => Promise.reject(new Error('probe diam')))]);
  return { proc, answer, send: (command) => (proc.stdin.write(`${command}\n`), answer()) };
}

// Deteksi asli tanpa file uji: helper membaca jendela maximized, klik harus sampai ke jendela itu.
// Skala paksa 200% membuat pill uji lebih lebar dari pill instalasi pengguna yang mungkin sedang jalan,
// jadi titik uji (130 px di kanan tengah, 40 px dari atas) tidak tertutup olehnya.
async function topEdgeChecks(exePath) {
  const data = path.join(work, 'data-top');
  fs.mkdirSync(data);
  const input = path.join(data, 'test-input.json');
  fs.writeFileSync(input, JSON.stringify({ cursor: { x: -10000, y: -10000 } }));
  const notch = await launchCopy(exePath, data, 'ignore', ['--force-device-scale-factor=2']);
  let probe;
  try {
    if (!notch.run) throw new Error('paket tidak membuka halaman');
    await notch.run('document.getElementById("consent-manual").click()');
    await sleep(400);
    await notch.run('document.getElementById("close").click()');
    await sleep(800);
    fs.rmSync(input); // mulai sekarang: kursor asli dan laporan helper asli
    probe = startProbe();
    await probe.answer();
    const state = () => notch.run('window.notch.init().then((s) => ({ mode: s.window.mode, compact: s.window.compact, clickThrough: s.window.clickThrough }))');
    const settle = async (command, compact) => {
      const reply = await probe.send(command);
      let s;
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        s = await state();
        if (s.compact === compact) break;
      }
      await sleep(400);
      return { ...s, foreground: reply.foreground };
    };
    let s = await settle('max', true);
    check('Asli: jendela maximized terdeteksi helper, pill ringkas dan klik tembus', s.compact && s.clickThrough && s.mode === 'pill', JSON.stringify(s));
    const click = await probe.send('click');
    check('Asli: klik mouse di area pill sampai ke jendela maximized di bawahnya', click.test && click.clicked, JSON.stringify(click));
    await sleep(900);
    check('Asli: klik cepat tidak membuka panel', (await state()).mode === 'pill');
    await probe.send('hover');
    await sleep(200);
    const early = (await state()).mode;
    await sleep(1200);
    const open = await state();
    await probe.send('back');
    check('Asli: kursor diam di atas pill membuka panel (bukan seketika), klik normal lagi', early === 'pill' && open.mode === 'open' && !open.clickThrough, `${early} -> ${open.mode}`);
    await sleep(1200);
    s = await state();
    check('Asli: panel tertutup lagi setelah kursor pergi, klik tembus aktif kembali', s.mode === 'pill' && s.clickThrough, JSON.stringify(s));
    // Temuan QA #8: setelah klik atau tombol ditahan, diam di pill tidak boleh membuka panel.
    const stays = async (command) => {
      const reply = await probe.send(command);
      await sleep(1500);
      return { mode: (await state()).mode, done: reply.done };
    };
    let r = await stays('clickstay');
    check('Asli: klik lalu kursor diam di pill 1,5 detik: panel tidak terbuka', r.done && r.mode === 'pill', JSON.stringify(r));
    await probe.send('back');
    await sleep(500);
    await probe.send('hover');
    await sleep(1500);
    const again = (await state()).mode;
    await probe.send('back');
    await sleep(1200);
    check('Asli: keluar lalu masuk lagi: panel terbuka seperti biasa', again === 'open', again);
    r = await stays('hold');
    const released = await stays('release');
    await probe.send('back');
    check('Asli: tombol ditahan di pill, lalu dilepas tanpa bergerak: panel tidak terbuka', r.done && r.mode === 'pill' && released.mode === 'pill', JSON.stringify({ r, released }));
    await sleep(500);
    r = await stays('glide');
    await probe.send('back');
    check('Asli: gerak mouse sungguhan (cepat lalu sangat pelan) lalu diam: panel tetap terbuka', r.done && r.mode === 'open', JSON.stringify(r));
    await sleep(1500);
    r = await stays('glideclick');
    await probe.send('back');
    check('Asli: gerak mouse sungguhan, berhenti, klik: panel tidak terbuka', r.done && r.mode === 'pill', JSON.stringify(r));
    await sleep(1200);
    s = await settle('normal', false);
    const hit = await probe.send('probe');
    check('Asli: jendela biasa di tengah layar: pill normal yang menangkap klik (pembanding)', !s.compact && !s.clickThrough && !hit.test && hit.pid === notch.proc.pid, JSON.stringify({ ...s, hit, notch: notch.proc.pid }));
    s = await settle('top', true);
    check('Asli: jendela tidak maximized tetapi ditarik ke tepi atas juga terdeteksi', s.compact && s.clickThrough, JSON.stringify(s));
    s = await settle('normal', false);
    check('Asli: setelah jendela menjauh, pill kembali normal', !s.compact, JSON.stringify(s));
  } finally {
    probe?.proc.stdin.end('quit\n');
    notch.close();
    notch.proc.kill();
    await sleep(2500);
  }
}

(async () => {
  let app;
  try {
    const exe = path.join(unpacked, 'Notch Windows.exe');
    const wire = await getCurrentFuseWire(exe);
    check('fuse GrantFileProtocolExtraPrivileges di exe rilis: Disabled', wire[FuseV1Options.GrantFileProtocolExtraPrivileges] === 48);
    check('fuse EnableEmbeddedAsarIntegrityValidation dan OnlyLoadAppFromAsar di exe rilis: Enabled', wire[FuseV1Options.EnableEmbeddedAsarIntegrityValidation] === 49 && wire[FuseV1Options.OnlyLoadAppFromAsar] === 49);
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
    check('latar Kaabah termuat', await run('new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth === 2336 && i.naturalHeight === 1752); i.onerror = () => r(false); i.src = "../../assets/kaaba.webp"; })'));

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

    // ---------- Keutuhan instalasi (paket asli di folder sementara: bersih) ----------
    const sec0 = await run('window.notch.init().then((s) => ({ security: s.security, media: s.media }))');
    check('Keutuhan di paket rilis: folder aplikasi tidak terbuka untuk akun lain, tanpa peringatan', sec0.security.aclChecked && !sec0.security.aclWritable && !sec0.security.helperTampered, JSON.stringify(sec0.security));
    const packedHelper = path.join(unpacked, 'resources', 'MediaHelper.ps1');
    check('Keutuhan di paket rilis: resources\\MediaHelper.ps1 cocok dengan hash yang dibakukan, salinan terverifikasi dipakai', !sec0.media.tampered && fs.existsSync(path.join(data, 'media-helper.ps1')) && fs.readFileSync(path.join(data, 'media-helper.ps1')).equals(fs.readFileSync(packedHelper)), JSON.stringify(sec0.media));
    ws.close();
    app.kill();
    await sleep(2500);

    // ---------- Gmail (pop-up, tandai dibaca, scope), Chrome, garis salat di paket rilis ----------
    await runMailChecks({ exe: path.join(copy, 'electron.exe'), port: PORT, check, label: 'di paket rilis', mail: false });

    // ---------- Mode ringkas dengan jendela Windows asli (sebelum helper diubah di bawah) ----------
    await topEdgeChecks(path.join(copy, 'electron.exe'));

    // ---------- Folder terbuka untuk Authenticated Users + MediaHelper diubah akun lain ----------
    fs.appendFileSync(path.join(copy, 'resources', 'MediaHelper.ps1'), '\n# diubah akun lain\n');
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'icacls.exe'), [copy, '/grant', '*S-1-5-11:(OI)(CI)M']);
    const data2 = path.join(work, 'data2');
    fs.mkdirSync(data2);
    fs.writeFileSync(path.join(data2, 'test-input.json'), JSON.stringify({ cursor: { x: -10000, y: -10000 } }));
    const second = await launchCopy(path.join(copy, 'electron.exe'), data2);
    app = second.proc;
    if (!second.run) throw new Error('paket dengan folder terbuka tidak membuka halaman');
    const run2 = second.run;
    await run2('document.getElementById("consent-manual").click()');
    await sleep(400);
    await run2('document.getElementById("close").click()');
    let sec;
    for (let i = 0; i < 40 && !(sec && sec.security.aclChecked); i++) {
      await sleep(500);
      sec = await run2('window.notch.init().then((s) => ({ security: s.security, media: s.media, mode: s.window.mode }))');
    }
    check('Keutuhan di paket rilis: folder yang bisa ditulis Authenticated Users terdeteksi, aplikasi tetap jalan', sec.security.aclWritable && sec.security.aclNames.includes('Authenticated Users') && sec.mode === 'pill', JSON.stringify(sec.security));
    check('Keutuhan di paket rilis: MediaHelper.ps1 yang diubah tidak dijalankan, panel musik nonaktif', sec.security.helperTampered && sec.media.tampered && !fs.existsSync(path.join(data2, 'media-helper.ps1')), JSON.stringify(sec.media));
    const warnings = new Set();
    for (let i = 0; i < 60 && warnings.size < 2; i++) {
      const info = await run2('({ alert: document.body.dataset.alert || "", text: document.getElementById("pill-text").textContent.trim(), fits: document.getElementById("pill").scrollWidth <= document.getElementById("pill").clientWidth })');
      if (info.alert === 'warn') warnings.add(info.text + (info.fits ? '' : ' [terpotong]'));
      await sleep(250);
    }
    check('Keutuhan di paket rilis: peringatan tampil di notch, muat tanpa terpotong', warnings.has('Folder aplikasi bisa diubah akun lain') && warnings.has('Panel musik mati: helper diubah'), [...warnings].join(' | '));
    await run2('document.getElementById("pill").click()');
    await sleep(800);
    await run2('showView("settings")');
    await sleep(400);
    const warnText = await run2('document.getElementById("security-warn").hidden ? "" : document.getElementById("security-warn").textContent');
    check('Keutuhan di paket rilis: Pengaturan menampilkan peringatan tetap', warnText.includes('Folder aplikasi bisa diubah akun lain') && warnText.includes('MediaHelper.ps1'), warnText);
    const l2 = await run2(LAYOUT);
    check('panel settings dengan peringatan keutuhan: tidak ada teks terpotong', l2.overflow <= 0 && !l2.outside.length && !l2.cut.length, JSON.stringify(l2));
    second.close();
    app.kill();
    await sleep(2500);

    // ---------- app.asar diubah: fuse integritas menolak menjalankan ----------
    const copyAsar = path.join(copy, 'resources', 'app.asar');
    const { header, headerSize } = asar.getRawHeader(copyAsar);
    const entry = header.files.src.files.main.files['main.js'];
    const mainJs = asar.extractFile(copyAsar, path.join('src', 'main', 'main.js'));
    const at = mainJs.indexOf('Tidak ada notifikasi OS'); // di dalam komentar: JS tetap sah, hanya isinya berubah
    const fd = fs.openSync(copyAsar, 'r+');
    fs.writeSync(fd, Buffer.from('X'), 0, 1, 8 + headerSize + Number(entry.offset) + at);
    fs.closeSync(fd);
    const altered = asar.extractFile(copyAsar, path.join('src', 'main', 'main.js')).includes('Xidak ada notifikasi OS');
    const data3 = path.join(work, 'data3');
    fs.mkdirSync(data3);
    let stderr = '';
    const third = await launchCopy(path.join(copy, 'electron.exe'), data3, ['ignore', 'ignore', 'pipe']);
    app = third.proc;
    third.proc.stderr?.on('data', (d) => (stderr += d));
    const code = await Promise.race([new Promise((r) => (third.proc.exitCode !== null ? r(third.proc.exitCode) : third.proc.on('exit', (c) => r(c)))), sleep(15000).then(() => 'masih jalan')]);
    const integrityLog = /integrity/i.test(stderr);
    check('app.asar yang diubah (satu byte di komentar) ditolak: aplikasi tidak memuat halaman dan keluar', altered && !third.run && code !== 'masih jalan' && code !== 0, `exit ${code}${integrityLog ? ', log: integrity check failed' : ''}`);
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
