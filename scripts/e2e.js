'use strict';
// Uji asap: jalankan aplikasi dengan folder data sementara, kendalikan lewat DevTools Protocol.
// Selalu memakai mode dev (electron .). Build rilis hanya diuji menolak port debug:
// node scripts/e2e.js [path\ke\Notch Windows.exe]
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { testEnv } = require('./testenv');
const { runMailChecks } = require('./e2e-mail');
const root = path.join(__dirname, '..');
const release = process.argv[2];
const { flipFuses, FuseVersion, FuseV1Options } = require(path.join(root, 'node_modules', '@electron', 'fuses'));
const { pathToFileURL } = require('node:url');
// Uji dev memakai salinan Electron dengan fuse yang sama seperti build rilis (akses file:// tambahan mati).
const electronCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-electron-'));
const exe = path.join(electronCopy, 'electron.exe');
async function prepareElectron() {
  fs.cpSync(path.dirname(require(path.join(root, 'node_modules', 'electron'))), electronCopy, { recursive: true });
  await flipFuses(exe, { version: FuseVersion.V1, [FuseV1Options.GrantFileProtocolExtraPrivileges]: false });
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-e2e-'));
const shots = path.join(root, 'test-output', 'dev');
const PORT = Number(process.env.NOTCH_TEST_PORT) || 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Posisi kursor dan status layar penuh tiruan (dibaca aplikasi mode dev dari folder data uji).
const input = (value) => fs.writeFileSync(path.join(dataDir, 'test-input.json'), JSON.stringify(value));
input({ cursor: { x: -10000, y: -10000 } });

// Pencatat Notification OS: aplikasi dijalankan lewat scripts/spy-entry.js (aplikasi yang sama, ditambah pencatat).
const notifyLog = path.join(os.tmpdir(), `notch-notify-${process.pid}.log`);
fs.rmSync(notifyLog, { force: true });
function launch() {
  const args = [`--remote-debugging-port=${PORT}`, '--mute-audio', path.join(root, 'scripts', 'spy-entry.js')]; // senyap: uji adzan tidak boleh berbunyi
  return spawn(exe, args, { env: testEnv(dataDir, { NOTCH_NOTIFY_LOG: notifyLog }), stdio: 'ignore' });
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const target = targets.find((t) => t.type === 'page');
      if (!target) continue;
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
      let id = 0;
      const pending = new Map();
      const errors = [];
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id) pending.get(msg.id)(msg);
        else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
        else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
      };
      const send = (method, params = {}) => new Promise((resolve) => {
        pending.set(++id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
      await send('Runtime.enable');
      await send('Log.enable');
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      const run = async (expression) => {
        const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (res.result.exceptionDetails) throw new Error(res.result.exceptionDetails.exception.description);
        return res.result.result.value;
      };
      const shot = async (name) => {
        const res = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(res.result.data, 'base64'));
      };
      return { run, send, shot, errors, close: () => ws.close() };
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
  await prepareElectron();
  let child = launch();
  try {
    let page = await connect();
    await sleep(3500);
    check('pertama dibuka: panel menanyakan izin lokasi', await page.run('document.body.dataset.mode === "open" && !document.getElementById("consent").hidden'));
    await page.shot('0-persetujuan');
    check('sebelum izin: lokasi belum dideteksi', (await page.run('window.notch.init()')).prayer.source === 'cadangan');
    await page.run('document.getElementById("consent-allow").click()');
    await sleep(6000);
    const allowed = await page.run('window.notch.init()');
    check('setelah Izinkan: lokasi dideteksi', allowed.prayer.source === 'auto' && !allowed.settings.needsConsent, allowed.prayer.source);
    await page.run('document.getElementById("close").click()');
    await sleep(800);
    check('setelah ditutup: pill tampil', await page.run('document.body.dataset.mode === "pill"'));
    await page.run('document.getElementById("pill").click()');
    await sleep(1200);
    check('panel melebar saat diklik', await page.run('document.body.dataset.mode === "open"'), await page.run('`${innerWidth}x${innerHeight}`'));
    await page.shot('2-salat');
    const prayer = await page.run('window.notch.init().then(s => ({ city: s.prayer.city, source: s.prayer.source, times: s.prayer.today.map(t => t.name + " " + new Date(t.time).toTimeString().slice(0,5)).join(", ") }))');
    check('jadwal salat terhitung', prayer.times.includes('Subuh'), `${prayer.source}; ${prayer.times}`);
    check('latar Kaabah termuat', await page.run('new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = "../../assets/kaaba.webp"; })'));
    check('renderer terisolasi', await page.run('typeof require === "undefined" && typeof process === "undefined" && localStorage.length === 0'));
    const sec0 = await page.run('window.notch.init().then((s) => ({ security: s.security, media: s.media }))');
    const helperCopy = path.join(dataDir, 'media-helper.ps1');
    check('Keutuhan: folder aplikasi (salinan Electron di folder sementara) tidak terbuka untuk akun lain; tidak ada peringatan', sec0.security.aclChecked && !sec0.security.aclWritable && !sec0.security.helperTampered && !(await page.run('document.getElementById("security-warn").hidden === false')), JSON.stringify(sec0.security));
    check('Keutuhan: MediaHelper cocok dengan hash build, salinan terverifikasi yang dijalankan', !sec0.media.tampered && fs.existsSync(helperCopy) && fs.readFileSync(helperCopy).equals(fs.readFileSync(path.join(root, 'native', 'MediaHelper.ps1'))));
    check('halaman dimuat lewat app://', await page.run('location.href === "app://notch/src/renderer/index.html"'), await page.run('location.href'));
    check('perintah media tak dikenal ditolak', await page.run('window.notch.mediaCommand("stop").then(() => false, () => true)'));

    await page.run('document.querySelector("[data-view=notes]").click(); document.getElementById("note-new").click()');
    await sleep(300);
    await page.run('const t = document.getElementById("note-text"); t.value = "Catatan uji\\n<b>bukan html</b>"; t.dispatchEvent(new Event("input")); document.getElementById("note-save").click()');
    await sleep(600);
    check('catatan ditambah', (await page.run('window.notch.notes.list()')).length === 1);
    await page.run('const t2 = document.getElementById("note-text"); t2.value = "Catatan diubah\\nbaris kedua"; t2.dispatchEvent(new Event("input")); document.getElementById("note-save").click()');
    await sleep(600);
    check('catatan diubah', (await page.run('window.notch.notes.list()'))[0].text.startsWith('Catatan diubah'));
    await page.shot('3-catatan');
    const raw = fs.readFileSync(path.join(dataDir, 'notes.dat'));
    check('catatan terenkripsi di disk', !raw.toString('utf8').includes('Catatan diubah'));

    await page.run('document.querySelector("[data-view=music]").click()');
    await sleep(1500);
    await page.shot('4-musik');
    console.log('INFO   status media:', await page.run('window.notch.init().then(s => s.media.active ? "ada sesi" : "tidak ada sesi")'));
    await page.run('document.querySelector("[data-view=mail]").click()');
    await sleep(300);
    await page.shot('5-gmail');
    const mail = (spam) => page.run(`(() => { onGmail({ connected: true, clientId: '', hasSecret: false, busy: false, error: null, summary: { count: 66, otpCount: ${spam}, spamOtpCount: ${spam}, checked: Date.now(), items: [] } });
      const el = document.getElementById('mail-count'); return { text: el.textContent, badge: document.getElementById('tab-mail').textContent, fits: el.scrollWidth <= el.clientWidth }; })()`);
    const withSpam = await mail(1);
    check('Gmail: OTP dari Spam ditampilkan terpisah, badge = jumlah keduanya', withSpam.text === '66 belum dibaca · +1 OTP dari Spam' && withSpam.badge === '67' && withSpam.fits, JSON.stringify(withSpam));
    const without = await mail(0);
    check('Gmail: tanpa OTP Spam hanya angka utama', without.text === '66 belum dibaca' && without.badge === '66', JSON.stringify(without));
    await page.run('document.querySelector("[data-view=settings]").click()');
    await sleep(300);
    await page.shot('6-pengaturan');

    await page.run('document.getElementById("city-preset").value = "Bandung"; document.getElementById("city-preset").dispatchEvent(new Event("change")); document.getElementById("settings-form").requestSubmit()');
    await sleep(800);
    check('lokasi manual tersimpan', (await page.run('window.notch.init()')).prayer.city === 'Bandung');
    check('koordinat di luar rentang ditolak', await page.run('window.notch.saveSettings({locationMode:"manual",manual:{city:"x",lat:500,lon:0}}).then(() => false, () => true)'));
    check('Client ID salah ditolak', await page.run('window.notch.gmail.setClient("abc","").then(() => false, () => true)'));
    check('Client ID contoh diterima', await page.run('window.notch.gmail.setClient("123-contoh.apps.googleusercontent.com","nilai-uji").then(() => true)'));
    check('secret tidak plaintext di disk', !fs.readFileSync(path.join(dataDir, 'gmail.dat')).toString('latin1').includes('nilai-uji'));
    check('secret tidak kembali ke renderer', await page.run('window.notch.init().then(s => !JSON.stringify(s).includes("nilai-uji"))'));
    // ---------- Pill, autohide, jeda, pengecualian ----------
    const state = () => page.run('window.notch.init().then((s) => ({ ...s.window, dom: document.body.dataset.mode }))');
    const geo = await state();
    const area = geo.workArea;
    const zone = { x: Math.round(area.x + area.width / 2), y: area.y + 1 };
    const away = { x: area.x + 40, y: area.y + 400 };
    const inPanel = { x: zone.x, y: area.y + 150 };
    const move = (point) => input({ cursor: point });
    await page.run('document.getElementById("close").click()'); // lepas pin dari langkah sebelumnya
    const centered = (b) => b.y === area.y && Math.abs(b.x + b.width / 2 - (area.x + area.width / 2)) <= 1;

    move(away);
    await sleep(900);
    let s = await state();
    const pillBox = await page.run('(() => { const r = document.getElementById("pill").getBoundingClientRect(); return { w: innerWidth, h: r.height, top: r.top }; })()');
    check('diam: pill setinggi 30 px, lebar 160, menempel di tepi atas-tengah', s.mode === 'pill' && s.visible && Math.abs(s.bounds.width - 160) <= 1 && pillBox.h === 30 && pillBox.top === 0 && centered(s.bounds), JSON.stringify({ ...s.bounds, pill: pillBox }));
    const pill = () => page.run('document.getElementById("pill-text").textContent.trim()');
    const first = await pill();
    await sleep(1100);
    const second = await pill();
    check('pill hanya nama salat lengkap + hitung mundur, diperbarui tiap detik', [first, second].every((t) => /^(Subuh|Dzuhur|Ashar|Maghrib|Isya) \d\d:\d\d:\d\d$/.test(t)) && first !== second, `${first} -> ${second}`);
    await page.shot('1-pill');

    // ---------- Pemberitahuan di notch (pengganti toast Windows) ----------
    let seq = 0;
    const inject = (extra, cursor = away) => input({ cursor, inject: { seq: ++seq, ...extra } });
    const alertInfo = () => page.run(`(() => { const p = document.getElementById('pill'); const t = document.getElementById('pill-text'); const b = document.getElementById('pill-badge');
      const icon = [...document.querySelectorAll('#pill-icon svg')].find((s) => getComputedStyle(s).display !== 'none');
      return { alert: document.body.dataset.alert || '', text: t.textContent.trim(), badge: b.hidden ? '' : b.textContent, icon: icon ? icon.dataset.icon : '', h: p.getBoundingClientRect().height,
        fits: p.scrollWidth <= p.clientWidth, anim: getComputedStyle(p).animationName, mode: document.body.dataset.mode }; })()`);
    const notchBox = async () => (await state()).bounds;
    const openTab = async (view) => { await page.run('document.getElementById("pill").click()'); await sleep(600); await page.run(`showView("${view}")`); await sleep(300); await page.run('document.getElementById("close").click()'); await sleep(600); };

    inject({ mail: 2 });
    await sleep(500);
    let a = await alertInfo();
    let box = await notchBox();
    check('Notch: "2 email baru" tampil di pill yang membesar, dengan ikon email', a.alert === 'mail' && a.text === '2 email baru' && a.icon === 'mail' && a.h === 40 && a.fits && Math.abs(box.width - 300) <= 3 && Math.abs(box.height - 40) <= 3 && centered(box), JSON.stringify({ ...a, box }));
    check('Notch: lencana persisten menampilkan jumlah email baru', a.badge === '2', a.badge);
    check('Notch: pill yang membesar punya animasi geser (gerak normal)', a.anim === 'alert-in', a.anim);
    await page.shot('1b-notifikasi');
    inject({ otp: true });
    await sleep(600);
    a = await alertInfo();
    check('Notch: pemberitahuan kedua antre, tidak menimpa yang sedang tampil', a.text === '2 email baru', a.text);
    await sleep(5000);
    a = await alertInfo();
    check('Notch: setelah 5 detik berganti ke "OTP baru" (tanpa kode), ikon kunci', a.alert === 'otp' && a.text === 'OTP baru' && a.icon === 'otp' && !/\d{4,}/.test(a.text), JSON.stringify(a));
    await sleep(5400);
    a = await alertInfo();
    box = await notchBox();
    check('Notch: antrean habis: pill kembali normal (160x30), hitung mundur kembali', !a.alert && /\d\d:\d\d:\d\d$/.test(a.text) && a.h === 30 && box.width === 160 && box.height <= 40 && a.fits, JSON.stringify({ ...a, box }));
    check('Notch: lencana tetap ada sampai tabnya dibuka', a.badge === '2', a.badge);

    inject({ mail: 1 });
    await sleep(500);
    check('Notch: email baru berikutnya menambah jumlah ("3 email baru")', (await alertInfo()).text === '3 email baru');
    input({ cursor: { x: zone.x - 40, y: area.y + 20 }, inject: { seq } });
    await sleep(6500);
    a = await alertInfo();
    check('Notch: hover menahan pemberitahuan tetap tampil dan tidak membuka panel (lebih dari 6 detik)', a.alert === 'mail' && a.mode === 'pill', JSON.stringify(a));
    input({ cursor: away, inject: { seq } });
    await sleep(3200);
    a = await alertInfo();
    check('Notch: setelah hover selesai, pemberitahuan hilang sendiri', !a.alert && a.mode === 'pill', JSON.stringify(a));

    inject({ otp: true });
    await sleep(500);
    await page.run('document.getElementById("pill").click()');
    await sleep(700);
    const clicked = await page.run('({ mode: document.body.dataset.mode, view: document.querySelector(".view.active").id, badge: document.getElementById("pill-badge").hidden })');
    check('Notch: klik pemberitahuan membuka tab Gmail; lencana hilang', clicked.mode === 'open' && clicked.view === 'view-mail' && clicked.badge, JSON.stringify(clicked));
    await page.run('document.getElementById("close").click()');
    await sleep(800);
    a = await alertInfo();
    check('Notch: setelah ditutup tidak ada pemberitahuan atau lencana tersisa', !a.alert && !a.badge && a.mode === 'pill', JSON.stringify(a));

    inject({ reauth: true });
    await sleep(500);
    a = await alertInfo();
    check('Notch: "Gmail perlu dihubungkan ulang" tampil muat dengan ikon peringatan dan lencana !', a.text === 'Gmail perlu dihubungkan ulang' && a.icon === 'warn' && a.fits && a.badge === '!', JSON.stringify(a));
    await page.run('document.getElementById("pill").click()');
    await sleep(700);
    check('Notch: klik pemberitahuan sambung-ulang membuka Pengaturan', await page.run('document.querySelector(".view.active").id === "view-settings"'));
    await page.run('document.getElementById("close").click()');
    await sleep(800);
    check('Notch: lencana "!" hilang setelah Pengaturan dibuka', !(await alertInfo()).badge);

    // Layar penuh: disimpan, tampil setelah keluar.
    input({ cursor: away, fullscreen: true, inject: { seq: ++seq, mail: 1 } });
    await sleep(1500);
    a = await alertInfo();
    check('Notch: layar penuh: pemberitahuan tidak tampil (jendela tersembunyi)', !a.alert && (await state()).mode === 'hidden', JSON.stringify(a));
    await sleep(6000);
    input({ cursor: away, fullscreen: false });
    await sleep(900);
    a = await alertInfo();
    check('Notch: keluar layar penuh: pemberitahuan tertahan tampil, lencana ada', a.alert === 'mail' && a.text === '1 email baru' && a.badge === '1', JSON.stringify(a));
    await page.run('document.getElementById("pill").click()'); // buka tab Gmail: lencana dan pemberitahuan dibersihkan
    await sleep(700);
    await page.run('document.getElementById("close").click()');
    await sleep(800);
    check('Notch: setelah Gmail dibuka, bersih', !(await alertInfo()).badge);

    // Reduced motion: tanpa animasi geser.
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    inject({ mail: 1 });
    await sleep(500);
    a = await alertInfo();
    check('Notch: prefers-reduced-motion: pemberitahuan tampil tanpa animasi geser', a.alert === 'mail' && a.anim === 'none' && a.h === 40, JSON.stringify(a));
    await page.send('Emulation.setEmulatedMedia', { features: [] });
    await page.run('document.getElementById("pill").click()');
    await sleep(700);
    await page.run('document.getElementById("close").click()');
    await sleep(800);

    // Pemberitahuan dimatikan: tanpa pop-up, lencana tetap.
    const full1 = await page.run('window.notch.init()');
    const saveNotify = (value) => page.run('window.notch.saveSettings(' + JSON.stringify({ locationMode: full1.settings.locationMode, manual: full1.settings.manual, ihtiyat: full1.settings.ihtiyat, notifications: value, autostart: full1.settings.autostart }) + ')');
    await saveNotify(false);
    inject({ mail: 1 });
    await sleep(800);
    a = await alertInfo();
    check('Notch: pemberitahuan singkat dimatikan di Pengaturan: tanpa pop-up, lencana tetap', !a.alert && a.badge === '1' && a.h === 30, JSON.stringify(a));
    await saveNotify(true);
    await openTab('mail');
    check('Notch: tidak ada toast/Notification OS di renderer (izin ditolak)', await page.run('Notification.requestPermission().then((p) => p !== "granted" && Notification.permission !== "granted")'));
    check('Notch: pill kembali normal setelah semua uji', (await alertInfo()).h === 30 && !(await alertInfo()).badge);

    move(zone);
    await sleep(60);
    move(away);
    await sleep(500);
    check('kursor hanya melintas: tidak melebar', (await state()).mode === 'pill');
    move(zone);
    await sleep(40);
    const early = (await state()).mode;
    await sleep(500);
    s = await state();
    check('zona pemicu: melebar setelah jeda', early === 'pill' && s.mode === 'open' && Math.abs(s.bounds.width - 300) <= 1 && Math.abs(s.bounds.height - 225) <= 1 && centered(s.bounds), `awal ${early}, lalu ${s.mode}`);
    move(inPanel);
    await sleep(800);
    check('kursor di dalam panel: tetap terbuka', (await state()).mode === 'open');
    move(away);
    await sleep(150);
    const holding = (await state()).mode;
    await sleep(700);
    check('kursor keluar: kembali jadi pill setelah jeda', holding === 'open' && (await state()).mode === 'pill', holding);
    move({ x: zone.x - 70, y: area.y + 20 });
    await sleep(500);
    check('kursor di area pill: melebar', (await state()).mode === 'open');
    move(away);
    await sleep(900);
    move({ x: zone.x - 130, y: area.y + 20 });
    await sleep(500);
    check('di samping pill (luar area): tidak melebar', (await state()).mode === 'pill');

    move(zone);
    await sleep(500);
    await page.run('document.getElementById("pin").click()');
    move(away);
    await sleep(1000);
    check('pin aktif: tetap terbuka', (await state()).mode === 'open');
    await page.run('document.getElementById("pin").click()');
    await sleep(900);
    check('pin dilepas: kembali jadi pill', (await state()).mode === 'pill');

    move(zone);
    await sleep(500);
    await page.run('document.querySelector("[data-view=notes]").click(); document.getElementById("note-text").focus()');
    move(away);
    await sleep(1000);
    check('editor catatan fokus: tetap terbuka', (await state()).mode === 'open');
    await page.run('document.getElementById("note-text").blur()');
    await sleep(900);
    check('fokus dilepas: kembali jadi pill', (await state()).mode === 'pill');

    input({ cursor: zone, fullscreen: true });
    await sleep(600);
    s = await state();
    check('layar penuh: pill disembunyikan dan zona pemicu tidak bekerja', s.mode === 'hidden' && !s.visible, s.mode);
    input({ cursor: away, fullscreen: false });
    await sleep(500);
    s = await state();
    check('keluar layar penuh: pill kembali', s.mode === 'pill' && s.visible);

    // ---------- Mode ringkas (jendela aktif maximized; topEdge tiruan) ----------
    const top = (point, extra) => input({ cursor: point, topEdge: true, ...extra });
    const compactInfo = async () => ({ ...(await state()), ...(await page.run('(() => { const p = document.getElementById("pill"); const t = document.getElementById("pill-text").getBoundingClientRect(); return { h: p.getBoundingClientRect().height, text: document.getElementById("pill-text").textContent.trim(), inside: t.top >= 0 && t.bottom <= p.getBoundingClientRect().bottom && p.scrollWidth <= p.clientWidth }; })()')) });
    const onPill = { x: zone.x - 30, y: area.y + 12 };
    top(away);
    await sleep(600);
    let c = await compactInfo();
    check('Ringkas: pill pipih 160x22 di tengah atas, klik tembus aktif', c.mode === 'pill' && c.compact && c.clickThrough && c.h === 22 && Math.abs(c.bounds.width - 160) <= 1 && centered(c.bounds), JSON.stringify(c));
    const slimText = c.text;
    await sleep(1100);
    c = await compactInfo();
    check('Ringkas: nama salat berikutnya dan hitung mundur tetap tampil dan berjalan', /^(Subuh|Dzuhur|Ashar|Maghrib|Isya) \d\d:\d\d:\d\d$/.test(c.text) && c.text !== slimText && c.inside, `${slimText} -> ${c.text}`);
    await page.shot('7-ringkas');
    top(onPill);
    await sleep(350);
    const passing = (await state()).mode;
    top(away);
    await sleep(600);
    check('Ringkas: kursor lewat kurang dari 600 ms tidak membuka panel', passing === 'pill' && (await state()).mode === 'pill', passing);
    for (let i = 0; i < 8; i++) {
      top({ x: zone.x - 60 + i * 16, y: area.y + 12 });
      await sleep(180);
    }
    check('Ringkas: kursor yang terus bergerak di atas pill (1,4 detik) tidak membuka panel', (await state()).mode === 'pill');
    top(away);
    await sleep(300);
    top({ x: zone.x - 90, y: area.y + 1 });
    await sleep(900);
    const beside = (await state()).mode;
    top({ x: zone.x, y: area.y + 26 });
    await sleep(900);
    check('Ringkas: zona pemicu hanya pill itu (samping 90 px dan bawah 26 px tidak membuka)', beside === 'pill' && (await state()).mode === 'pill', beside);
    top(away);
    await sleep(300);
    top(onPill);
    await sleep(420);
    const waiting = (await state()).mode;
    await sleep(600);
    s = await state();
    check('Ringkas: kursor diam sekitar 600 ms membuka panel; klik kembali normal', waiting === 'pill' && s.mode === 'open' && !s.clickThrough, `${waiting} -> ${s.mode}`);
    top(away);
    await sleep(900);
    s = await state();
    check('Ringkas: setelah panel ditutup, ringkas dan klik tembus aktif lagi', s.mode === 'pill' && s.compact && s.clickThrough, JSON.stringify(s));

    // Temuan QA #8: klik (atau tombol ditahan) di pill membatalkan hitungan sampai kursor keluar.
    top(onPill);
    await sleep(250);
    top(onPill, { button: true });
    await sleep(150);
    top(onPill);
    await sleep(1400);
    check('Ringkas: klik di pill lalu kursor diam: panel tidak terbuka', (await state()).mode === 'pill');
    top({ x: onPill.x + 12, y: onPill.y });
    await sleep(900);
    check('Ringkas: setelah klik, bergeser di dalam pill pun tetap tidak membuka', (await state()).mode === 'pill');
    top(away);
    await sleep(300);
    top(onPill, { button: true });
    await sleep(1400);
    const held = (await state()).mode;
    top(onPill);
    await sleep(900);
    check('Ringkas: tombol ditahan di pill lalu dilepas: panel tidak terbuka', held === 'pill' && (await state()).mode === 'pill', held);
    top(away, { button: true });
    await sleep(300);
    top(away);
    await sleep(200);
    top(onPill);
    await sleep(1100);
    check('Ringkas: keluar lalu masuk lagi (klik di luar pill diabaikan): panel terbuka', (await state()).mode === 'open');
    top(away);
    await sleep(900);

    await page.run('window.notch.adzan.test(40)');
    await sleep(700);
    const playing = await page.run('document.body.dataset.adzan || ""');
    top(onPill);
    await sleep(1200);
    check('Ringkas: membuka panel dengan diam di atas pill menghentikan adzan', playing === 'playing' && (await page.run('!document.body.dataset.adzan')), playing);
    top(away);
    await sleep(900);

    top(away, { inject: { seq: ++seq, mail: 1 } });
    await sleep(500);
    c = await compactInfo();
    a = await alertInfo();
    check('Ringkas: pemberitahuan tampil seperti biasa (40 px) dan bisa diklik', a.alert === 'mail' && a.h === 40 && !c.compact && !c.clickThrough && Math.abs(c.bounds.width - 300) <= 3, JSON.stringify({ ...a, box: c.bounds }));
    await sleep(5600);
    c = await compactInfo();
    check('Ringkas: setelah pemberitahuan selesai kembali pipih, lencana tetap, klik tembus', c.mode === 'pill' && c.compact && c.clickThrough && c.h === 22 && (await alertInfo()).badge === '1', JSON.stringify(c));
    input({ cursor: away });
    await sleep(500);
    s = await state();
    check('Jendela tidak lagi maximized: pill kembali 30 px dan bisa diklik', s.mode === 'pill' && !s.compact && !s.clickThrough && (await alertInfo()).h === 30, JSON.stringify(s));
    await openTab('mail');

    check('Setelan "Ciutkan saat jendela di-maximize" ada di Pengaturan dan bawaannya aktif', await page.run('window.notch.init().then((v) => v.settings.collapseMaximized === true && document.getElementById("collapse-max").checked && document.getElementById("collapse-max").parentElement.textContent.trim() === "Ciutkan saat jendela di-maximize")'));
    await page.run('document.getElementById("pill").click()');
    await sleep(600);
    await page.run('showView("settings"); document.getElementById("collapse-max").checked = false; document.getElementById("settings-form").requestSubmit()');
    await sleep(900);
    await page.run('document.getElementById("close").click()');
    top(away);
    await sleep(900);
    c = await compactInfo();
    check('Setelan Off: tetap pill 30 px dan menangkap klik walau jendela maximized', c.mode === 'pill' && !c.compact && !c.clickThrough && c.h === 30 && (await page.run('window.notch.init().then((v) => v.settings.collapseMaximized === false)')), JSON.stringify(c));
    top({ x: zone.x - 90, y: area.y + 1 });
    await sleep(450);
    check('Setelan Off: perilaku lama (zona pemicu 188 px, terbuka cepat)', (await state()).mode === 'open');
    top(away);
    await sleep(900);
    await saveNotify(true); // simpan tanpa kunci collapseMaximized: nilai lama dipertahankan
    check('Simpan setelan lain tidak mengubah pilihan ringkas', await page.run('window.notch.init().then((v) => v.settings.collapseMaximized === false)'));
    await page.run('window.notch.init().then((v) => window.notch.saveSettings({ ...v.settings, adzan: undefined, collapseMaximized: true }))');
    input({ cursor: away });
    await sleep(500);

    // ---------- Parallax latar salat ----------
    const tilt = () => page.run('document.querySelector(".bg-layer").style.transform');
    const point = (x, y) => page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await page.run('document.getElementById("pill").click()');
    await sleep(500);
    await page.run('document.querySelector("[data-view=prayer]").click()');
    await point(280, 200);
    await sleep(300);
    const moved = await tilt();
    const values = (moved.match(/-?[\d.]+(?=px|deg)/g) || []).map(Number); // perspective, tx, ty, rx, ry
    check('parallax mengikuti kursor, dalam batas 6 px dan 2 derajat', values.length === 5 && values.slice(1, 3).every((v) => Math.abs(v) <= 6 && v !== 0) && values.slice(3).every((v) => Math.abs(v) <= 2) && moved.includes('scale(1.06)'), moved);
    await page.run('window.__frames = 0; const raf = window.requestAnimationFrame; window.requestAnimationFrame = (f) => { window.__frames++; return raf(f); }');
    await sleep(1000);
    check('tidak ada loop animasi saat kursor diam', (await page.run('window.__frames')) === 0);
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await point(20, 60);
    await sleep(300);
    check('prefers-reduced-motion: parallax mati', (await tilt()) === '' && (await page.run('getComputedStyle(document.querySelector(".bg-layer")).transform')) === 'none');
    await page.send('Emulation.setEmulatedMedia', { features: [] });
    await point(280, 200);
    await sleep(300);
    await page.run('document.getElementById("close").click()');
    await sleep(500);
    check('saat jadi pill: parallax direset', (await tilt()) === '');

    // ---------- Hover tab ----------
    const centre = (selector) => page.run(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    // Gerakan "asli" = posisi kursor di proses utama (file uji) + event di renderer.
    const origin = () => state().then((v) => v.bounds);
    const hover = async (selector) => {
      const p = await centre(selector);
      const b = await origin();
      move({ x: b.x + p.x, y: b.y + p.y });
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
    };
    const active = () => page.run('document.querySelector(".view.active").id.slice(5)');
    await page.run('document.getElementById("pill").click()'); // membuka dan menyematkan
    await sleep(500);
    await page.run('document.querySelector("[data-view=prayer]").click()');
    await hover('#countdown');
    await sleep(200);
    await hover('nav [data-view=notes]');
    await sleep(40);
    const before = await active();
    await sleep(250);
    check('hover ikon tab membuka panelnya setelah jeda, tanpa klik', before === 'prayer' && (await active()) === 'notes', `${before} -> ${await active()}`);
    await hover('nav [data-view=music]');
    await sleep(40);
    await hover('#view-notes');
    await sleep(300);
    check('kursor hanya melintas di ikon tab: tidak berpindah', (await active()) === 'notes');
    await hover('nav [data-view=settings]');
    await sleep(300);
    check('hover ikon pengaturan juga berpindah', (await active()) === 'settings');
    await page.run('document.querySelector("[data-view=mail]").click()');
    check('klik tab tetap berfungsi', (await active()) === 'mail');
    await page.run('document.querySelector("[data-view=notes]").click(); document.getElementById("note-text").focus()');
    await hover('#view-notes');
    await hover('nav [data-view=music]');
    await sleep(300);
    check('selagi mengetik catatan, hover tidak memindahkan tab', (await active()) === 'notes');
    await page.run('document.getElementById("note-text").blur(); document.getElementById("close").click()');
    await sleep(500);

    // ---------- Kunci hover saat panel muncul ----------
    // Tepat saat panel muncul: mouseenter/mouseover/pointermove sintetis pada tab Musik, termasuk koordinat
    // yang "meloncat" seperti event usang setelah jendela berubah ukuran.
    await page.run(`new MutationObserver((records) => {
      // hanya saat benar-benar baru muncul (atribut juga ditulis ulang pada pesan lain)
      if (document.body.dataset.mode !== 'open' || !records.some((m) => m.oldValue !== 'open')) return;
      const tab = document.querySelector('nav [data-view=music]');
      const r = tab.getBoundingClientRect();
      const fire = (dx) => ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove'].forEach((type) =>
        tab.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, clientX: r.left + 4 + dx, clientY: r.top + 4 })));
      fire(0);
      setTimeout(() => fire(12), 60);
      setTimeout(() => fire(20), 300);
    }).observe(document.body, { attributes: true, attributeFilter: ['data-mode'], attributeOldValue: true })`);
    const x = area.x + area.width / 2 - 16; // kolom ikon Musik/Catatan, seperti x=940 piksel pada 125%
    const rest = { x, y: area.y + 14 };
    let opened = 0;
    let kept = 0;
    const latencies = [];
    const misses = [];
    const rounds = 20;
    await page.run('showView("notes")');
    for (let i = 0; i < rounds; i++) {
      move(away);
      await sleep(250);
      // Penyebab flake yang ditemukan: pemberitahuan yang antre (mis. peringatan) sedang tampil di pill. Selagi tampil,
      // kursor menahannya (bukan membuka panel) dan setelah selesai panel menunggu kursor keluar dulu. Itu perilaku
      // yang disengaja, jadi uji ini menunggu pill kosong (tanpa pemberitahuan, mode pill) sebelum kursor datang.
      for (let w = 0; w < 400 && !(await page.run('document.body.dataset.mode === "pill" && !document.body.dataset.alert')); w++) await sleep(50);
      move(rest);
      // Tunggu kondisi (panel terbuka), bukan jeda tetap: pada mesin sibuk, polling kursor dan tampilan jendela bisa
      // melambat. Batas 3 detik; yang diuji tetap "selalu terbuka", dan waktu terbukanya dicatat.
      const t0 = Date.now();
      let mode = (await state()).mode;
      while (mode !== 'open' && Date.now() - t0 < 3000) {
        await sleep(25);
        mode = (await state()).mode;
      }
      if (mode === 'open') opened++;
      else misses.push(`putaran ${i + 1}: mode=${mode}, pemberitahuan=${await page.run('document.body.dataset.alert || "tidak ada"')}`);
      latencies.push(Date.now() - t0);
      await sleep(Math.max(0, 550 - (Date.now() - t0))); // sisa jeda lama supaya langkah berikutnya sama seperti dulu
      const b = await origin();
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rest.x - b.x, y: rest.y - b.y });
      await sleep(250);
      if ((await active()) === 'notes') kept++;
      move(away);
      await sleep(650);
    }
    check(`${rounds}x buka dengan kursor di atas ikon: selalu terbuka`, opened === rounds, `${opened}/${rounds}; waktu buka maks ${Math.max(...latencies)} ms, rata-rata ${Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)} ms${misses.length ? `; gagal: ${misses.join(' | ')}` : ''}`);
    check(`${rounds}x buka dengan event sintetis tepat saat muncul: tab terakhir tetap`, kept === rounds, `${kept}/${rounds}`);

    move(rest);
    await sleep(700);
    move({ x: rest.x + 2, y: rest.y + 2 });
    const spot = await centre('nav [data-view=music]');
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...spot });
    await sleep(300);
    check('gerakan di bawah 4 px: kunci belum lepas', (await active()) === 'notes', await active());
    await hover('#countdown, #note-text');
    await sleep(200);
    await hover('nav [data-view=music]');
    await sleep(350);
    check('gerakan asli setelah animasi: hover sah memindahkan tab', (await active()) === 'music', await active());
    await page.run('showView("notes")');
    move(away);
    await sleep(900);
    move(rest);
    await sleep(180);
    // gerak saat animasi masih berjalan, lalu diam: belum dihitung
    move({ x: rest.x + 30, y: rest.y });
    await sleep(60);
    check('selama kunci, tab tidak berubah oleh gerakan saat animasi', (await active()) === 'notes');
    move(away);
    await sleep(900);

    // Tutup lewat tombol lalu langsung ke pill sebelum polling berikutnya: panel harus tetap bisa terbuka.
    let reopened = 0;
    for (let i = 0; i < 10; i++) {
      move(away);
      await sleep(150);
      await page.run('document.getElementById("pill").click()');
      await sleep(250);
      await page.run('window.notch.collapse()');
      move(rest);
      await sleep(550);
      if ((await state()).mode === 'open') reopened++;
      move(away);
      await sleep(650);
    }
    check('tutup lalu langsung arahkan ke pill: 10x terbuka', reopened === 10, `${reopened}/10`);
    move(rest);
    await sleep(500);
    await page.run('window.notch.collapse()');
    await sleep(700);
    check('tutup selagi kursor di pill: tidak langsung terbuka lagi', (await state()).mode === 'pill');
    move(away);
    await sleep(300);
    await page.run('document.getElementById("pill").click()');
    await sleep(400);
    await page.run('document.getElementById("close").click()');
    await sleep(500);
    check('tombol tutup: kembali jadi pill', (await state()).mode === 'pill');

    // ---------- Adzan ----------
    const adzanInfo = () => page.run('({ playing: document.body.dataset.adzan === "playing", paused: audio.paused, src: audio.getAttribute("src") || "", volume: audio.volume, at: audio.currentTime, note: document.getElementById("pill-text").textContent, stop: getComputedStyle(document.getElementById("pill-stop")).display })');
    const untilPlaying = async (ms = 9000) => {
      for (let waited = 0; waited < ms; waited += 250) {
        const info = await adzanInfo();
        if (info.playing && !info.paused) return info;
        await sleep(250);
      }
      return adzanInfo();
    };
    const escape = () => page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    const baseSettings = (s, extra = {}) => JSON.stringify({ locationMode: s.locationMode, manual: s.manual, ihtiyat: s.ihtiyat, notifications: s.notifications, autostart: s.autostart, ...extra });
    const save = (s, extra) => page.run('window.notch.saveSettings(' + baseSettings(s, extra) + ')');
    const everyPrayer = { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true };
    const full0 = await page.run('window.notch.init()');
    const setup = full0.settings;
    check('Adzan: bawaan aktif, volume 80, semua waktu aktif, diam saat layar penuh nonaktif', setup.adzan.enabled && setup.adzan.volume === 80 && !setup.adzan.quietFullscreen && Object.values(setup.adzan.prayers).length === 5 && Object.values(setup.adzan.prayers).every(Boolean), JSON.stringify(setup.adzan));
    const times = Object.fromEntries(full0.prayer.today.map((t) => [t.key, t.time]));
    const clockAt = (key, plus, extra = {}) => input({ cursor: away, now: times[key] + plus, ...extra });

    clockAt('isha', 3000);
    const played = await untilPlaying();
    check('Adzan: diputar saat masuk waktu Isya, bersama pesan "Waktu Isya" dan tombol stop di pill', played.playing && !played.paused && played.src.endsWith('/adzan-makkah.mp3') && played.note === 'Waktu Isya' && played.stop !== 'none', JSON.stringify(played));
    await sleep(1200);
    const later = await adzanInfo();
    check('Adzan: volume 80% dan audio benar-benar berjalan', Math.abs(later.volume - 0.8) < 0.001 && later.at > played.at, 'at ' + played.at + ' -> ' + later.at);
    const fits = await page.run('(() => { const p = document.getElementById("pill"); const t = document.getElementById("pill-text"); const old = t.textContent; const res = ["Waktu Maghrib", "Maghrib 23:59:59", "Email OTP baru"].map((x) => { t.textContent = x; return p.scrollWidth <= p.clientWidth; }); t.textContent = old; return res; })()');
    check('Adzan: pill dengan tombol stop tetap muat (teks terpanjang)', fits.every(Boolean), JSON.stringify(fits));
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 120 }); // di luar pill (juga saat membesar jadi 300x40) dulu, supaya pointerenter benar-benar terjadi
    await sleep(100);
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 80, y: 15 });
    await sleep(500);
    const hovered = await adzanInfo();
    check('Adzan: hover pill menghentikan adzan', !hovered.playing && hovered.paused && hovered.src === '', JSON.stringify(hovered));
    await sleep(6000);
    check('Adzan: tidak diputar dua kali untuk waktu yang sama', !(await adzanInfo()).playing);
    await save(setup);
    await sleep(6000);
    check('Adzan: menyimpan pengaturan tidak memutar ulang', !(await adzanInfo()).playing);

    clockAt('dhuhr', 3 * 60 * 1000);
    await sleep(6000);
    check('Adzan: waktu sudah lewat lebih dari 2 menit (mis. aplikasi baru dinyalakan): tidak diputar', !(await adzanInfo()).playing);

    const saved = await save(setup, { adzanPrayers: { ...everyPrayer, maghrib: false } });
    check('Adzan: toggle per waktu salat tersimpan', saved.adzan.prayers.maghrib === false && saved.adzan.prayers.isha === true);
    clockAt('maghrib', 3000);
    await sleep(7000);
    check('Adzan: waktu yang dimatikan tidak diputar', !(await adzanInfo()).playing);
    check('Adzan: nilai tidak valid ditolak', await page.run('Promise.all([{ adzanVolume: 101 }, { adzanVolume: 1.5 }, { adzanEnabled: "ya" }, { adzanPrayers: { fajr: true } }].map((extra) => window.notch.saveSettings(Object.assign(' + baseSettings(setup) + ', extra)).then(() => false, () => true))).then((r) => r.every(Boolean))'));

    await save(setup, { adzanQuietFullscreen: true });
    clockAt('asr', 3000, { fullscreen: true });
    await sleep(7000);
    check('Adzan: "Diam saat layar penuh" aktif dan layar penuh: tidak diputar', !(await adzanInfo()).playing);
    await save(setup, { adzanQuietFullscreen: false });
    clockAt('fajr', 3000, { fullscreen: true });
    const inFull = await untilPlaying();
    check('Adzan: layar penuh tanpa "Diam saat layar penuh": tetap diputar (jendela tersembunyi)', inFull.playing && !inFull.paused, JSON.stringify(inFull));
    await escape();
    await sleep(400);
    check('Adzan: Esc menghentikan', !(await adzanInfo()).playing);
    input({ cursor: away });
    await sleep(800);

    // Tombol "Tes adzan": 10 detik, lalu berhenti sendiri.
    await page.run('window.notch.adzan.test(80)');
    const tested = await untilPlaying(3000);
    check('Adzan: tombol tes memutar', tested.playing, JSON.stringify(tested));
    await sleep(10500);
    check('Adzan: tes berhenti sendiri setelah 10 detik', !(await adzanInfo()).playing);
    // Teks status "Memutar 10 detik" harus hilang setelah adzan berhenti (Esc, selesai sendiri).
    const statusText = () => page.run('document.getElementById("adzan-status").textContent');
    await page.run('document.getElementById("adzan-test").click()');
    await untilPlaying(3000);
    await sleep(300);
    const whilePlaying = await statusText();
    await escape();
    await sleep(400);
    check('Adzan: status "Memutar 10 detik" tampil saat berbunyi dan hilang setelah Esc', /^Memutar 10 detik/.test(whilePlaying) && (await statusText()) === '', whilePlaying);
    await page.run('document.getElementById("adzan-test").click()');
    await sleep(11500);
    check('Adzan: status "Memutar 10 detik" hilang setelah adzan selesai sendiri', !(await adzanInfo()).playing && (await statusText()) === '', await statusText());

    // Suara pilihan pengguna disalin; berkas asli boleh dihapus.
    const mp3 = path.join(dataDir, 'uji.mp3');
    fs.writeFileSync(mp3, fs.readFileSync(path.join(root, 'assets', 'adzan', 'adzan-makkah.mp3')).subarray(0, 80000));
    input({ cursor: away, chooseFile: mp3 });
    const chosen = await page.run('window.notch.adzan.choose()');
    const copy = path.join(dataDir, 'adzan', 'adzan-custom.mp3');
    check('Adzan: suara pilihan disalin ke folder data aplikasi', chosen.adzan.custom === 'uji.mp3' && fs.existsSync(copy) && fs.statSync(copy).size === 80000);
    fs.rmSync(mp3);
    await page.run('window.notch.adzan.test(80)');
    const custom = await untilPlaying(3000);
    check('Adzan: suara pilihan tetap diputar walau berkas aslinya dihapus', custom.playing && custom.src.startsWith('app://notch/user/adzan.mp3'), JSON.stringify(custom));
    await escape();
    for (const [label, make] of [
      ['bukan .mp3', () => { const f = path.join(dataDir, 'uji.txt'); fs.writeFileSync(f, 'ID3xxxxxxxx'); return f; }],
      ['isi bukan MP3', () => { const f = path.join(dataDir, 'palsu.mp3'); fs.writeFileSync(f, 'ini bukan audio'); return f; }],
      ['lebih dari 20 MB', () => { const f = path.join(dataDir, 'besar.mp3'); const b = Buffer.alloc(20 * 1024 * 1024 + 1); b.write('ID3'); fs.writeFileSync(f, b); return f; }]
    ]) {
      input({ cursor: away, chooseFile: make() });
      check('Adzan: berkas ' + label + ' ditolak, pilihan lama tetap', await page.run('window.notch.adzan.choose().then(() => false, () => window.notch.init().then((s) => s.settings.adzan.custom === "uji.mp3"))'));
    }
    input({ cursor: away });
    const reset = await page.run('window.notch.adzan.reset()');
    check('Adzan: kembali ke suara bawaan', reset.adzan.custom === null && !fs.existsSync(copy));
    check('Adzan: CSP media-src hanya app:', (await page.run('document.querySelector("meta[http-equiv]").content')).includes('media-src app:'));
    for (const url of ['http://127.0.0.1:9/x.mp3', pathToFileURL(path.join(dataDir, 'notes.dat')).href]) {
      const violated = await page.run('new Promise((done) => { document.addEventListener("securitypolicyviolation", (e) => done(e.violatedDirective), { once: true }); const a = new Audio(); a.onerror = () => done("ditolak"); a.src = ' + JSON.stringify(url) + '; setTimeout(() => done("tidak ada"), 2000); })');
      check('Adzan: sumber audio ' + url.split(':')[0] + ' ditolak', url.startsWith('http') ? violated === 'media-src' : violated !== 'tidak ada', violated);
    }
    await page.run('window.notch.adzan.test(0)');
    await escape();
    input({ cursor: { x: -10000, y: -10000 } });
    await sleep(600);

    // 'frame-ancestors' wajib menurut SECURITY-REQUIREMENTS tetapi diabaikan Chromium pada <meta>.
    const errors = page.errors.filter((e) => !e.includes("'frame-ancestors' is ignored") && !/Loading media from|Not allowed to load local resource/.test(e));
    await page.run('window.notch.gmail.logout()');
    check('Keluar dari Gmail menghapus gmail.dat', !fs.existsSync(path.join(dataDir, 'gmail.dat')));
    await page.run('window.notch.gmail.setClient("123-contoh.apps.googleusercontent.com","nilai-uji")');
    await page.run('window.notch.forgetLocation()');
    check('hapus lokasi mencabut izin', (await page.run('window.notch.init()')).prayer.source === 'manual');
    await page.run('window.notch.saveSettings({locationMode:"auto",manual:{city:"Bandung",lat:-6.91,lon:107.61},ihtiyat:true,notifications:true,autostart:false})');
    const again = await page.run('window.notch.init()');
    check('memilih otomatis tanpa izin tetap bertanya dulu', again.settings.needsConsent && again.prayer.source === 'cadangan');
    await page.run('window.notch.locationConsent(false)');
    check('pilih kota manual: tidak bertanya lagi', !(await page.run('window.notch.init()')).settings.needsConsent);
    check('tidak ada error di renderer', errors.length === 0, errors.join(' | '));

    page.close();
    child.kill();
    await sleep(2000);
    child = launch();
    page = await connect();
    await sleep(2000);
    check('tidak ditanya lagi setelah restart', await page.run('document.getElementById("consent").hidden'));
    check('data bertahan setelah restart', (await page.run('window.notch.notes.list()')).length === 1 && (await page.run('window.notch.init()')).settings.manual.city === 'Bandung');
    await page.run('document.getElementById("pill").click()');
    await sleep(500);
    await page.run('document.querySelector("[data-view=notes]").click(); document.getElementById("note-delete").click(); document.getElementById("note-delete").click()');
    await sleep(800);
    check('catatan dihapus', (await page.run('window.notch.notes.list()')).length === 0);

    // ---------- Uji negatif: berkas lain tidak boleh terbaca ----------
    const marker = path.join(dataDir, 'penanda.txt');
    fs.writeFileSync(marker, 'penanda-rahasia-uji');
    const target = JSON.stringify(pathToFileURL(marker).href);
    // Hasil: 'terbaca: …' bila isinya bisa diambil, selain itu 'ditolak'.
    const viaFrame = (tag) => page.run(`new Promise((done) => {
      const f = document.createElement('${tag}');
      const read = () => { let text = ''; try { text = f.contentDocument?.body?.innerText || ''; } catch {} done(text.includes('penanda') ? 'terbaca: ' + text.trim() : 'ditolak'); };
      f.onload = read; f.onerror = read;
      f[${JSON.stringify(tag)} === 'object' ? 'data' : 'src'] = ${target};
      document.body.append(f);
      setTimeout(() => { read(); f.remove(); }, 2000);
    })`);
    const viaFetch = () => page.run(`fetch(${target}).then((r) => r.text(), () => 'ditolak').then((t) => (t.includes('penanda') ? 'terbaca' : 'ditolak'))`);
    const csp = await page.run('document.querySelector("meta[http-equiv]").content');
    check("CSP memuat frame-src 'none' dan child-src 'none'", csp.includes("frame-src 'none'") && csp.includes("child-src 'none'"));
    await page.run('window.__violations = []; document.addEventListener("securitypolicyviolation", (e) => __violations.push(e.violatedDirective))');
    for (const tag of ['iframe', 'frame', 'object']) {
      const result = await viaFrame(tag);
      check(`${tag} ke berkas lain ditolak`, result === 'ditolak', result);
    }
    await page.run('new Promise((done) => { const f = document.createElement("iframe"); f.src = location.href; document.body.append(f); setTimeout(() => { f.remove(); done(); }, 800); })');
    check('iframe diblokir oleh CSP frame-src', (await page.run('__violations')).includes('frame-src'), (await page.run('__violations.join(",")')));
    check('fetch file:// ke berkas lain ditolak', (await viaFetch()) === 'ditolak');
    // Lapis fuse diuji sendiri: CSP dimatikan lewat DevTools, berkas tetap tidak boleh terbaca.
    await page.send('Page.enable');
    await page.send('Page.setBypassCSP', { enabled: true });
    await page.send('Page.reload');
    await sleep(2500);
    const bare = [await viaFrame('iframe'), await viaFetch()];
    check('tanpa CSP pun iframe dan fetch berkas lain ditolak', bare.every((r) => r === 'ditolak'), bare.join(', '));
    // Skema app:// hanya melayani UI dan aset.
    const served = await page.run(`Promise.all(['app://notch/package.json', 'app://notch/src/main/main.js', 'app://notch/src/renderer/..%2f..%2fpackage.json'].map((url) => new Promise((done) => {
      const f = document.createElement('iframe');
      f.onload = () => done(f.contentDocument?.body?.innerText || '');
      f.src = url;
      document.body.append(f);
      setTimeout(() => done(f.contentDocument?.body?.innerText || ''), 2000);
    })))`);
    check('app:// menolak berkas di luar UI dan aset', served.every((t) => !/notch-windows|require\(/.test(t)), JSON.stringify(served));
    await page.send('Page.setBypassCSP', { enabled: false });
    await page.send('Page.reload');
    await sleep(2500);
    await page.run('document.getElementById("close").click()');
    await sleep(500);
    check('panel menciut kembali', await page.run('document.body.dataset.mode === "pill"'));
    const spyLines = fs.existsSync(notifyLog) ? fs.readFileSync(notifyLog, 'utf8').trim().split(/\r?\n/) : [];
    check('Tidak ada Notification OS (toast) yang dipanggil proses utama selama seluruh uji (pencatat aktif, 0 panggilan)', spyLines.length >= 1 && spyLines.every((l) => l === 'SPY-AKTIF'), spyLines.join(' | '));
    page.close();
    child.kill();
    await sleep(2000);
    const had = fs.existsSync(path.join(dataDir, 'gmail.dat'));
    const cleanup = spawn(exe, [root, '--uninstall-cleanup'], { env: testEnv(dataDir), stdio: 'ignore' });
    const code = await Promise.race([new Promise((r) => cleanup.on('exit', r)), sleep(20000).then(() => 'timeout')]);
    check('pembersihan uninstall menghapus gmail.dat, catatan tetap', had && code === 0 && !fs.existsSync(path.join(dataDir, 'gmail.dat')) && fs.existsSync(path.join(dataDir, 'notes.dat')), `exit ${code}`);

    // ---------- Keutuhan instalasi: folder aplikasi terbuka untuk akun lain dan MediaHelper diubah ----------
    const openDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-terbuka-'));
    fs.mkdirSync(path.join(openDir, 'resources'));
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'icacls.exe'), [openDir, '/grant', '*S-1-5-11:(OI)(CI)M']); // seperti D:\ bawaan
    const badHelper = path.join(dataDir, 'helper-diubah.ps1');
    fs.writeFileSync(badHelper, Buffer.concat([fs.readFileSync(path.join(root, 'native', 'MediaHelper.ps1')), Buffer.from('\n# diubah\n')]));
    const goodCopy = fs.readFileSync(path.join(dataDir, 'media-helper.ps1'));
    input({ cursor: { x: -10000, y: -10000 } });
    child = spawn(exe, [`--remote-debugging-port=${PORT}`, '--mute-audio', root], { env: testEnv(dataDir, { NOTCH_TEST_INSTALL_DIR: openDir, NOTCH_TEST_HELPER: badHelper }), stdio: 'ignore' });
    page = await connect();
    let sec;
    for (let i = 0; i < 40 && !(sec && sec.security.aclChecked); i++) {
      await sleep(500);
      sec = await page.run('window.notch.init().then((s) => ({ security: s.security, media: s.media, mode: s.window.mode }))');
    }
    check('Keutuhan: folder aplikasi yang bisa ditulis Authenticated Users terdeteksi saat startup, aplikasi tetap jalan', sec.security.aclWritable && sec.security.aclNames.includes('Authenticated Users') && sec.mode !== 'hidden', JSON.stringify(sec.security));
    check('Keutuhan: MediaHelper yang diubah ditolak, panel musik nonaktif, salinan lama tidak ditimpa', sec.security.helperTampered && sec.media.tampered && sec.media.unavailable && fs.readFileSync(path.join(dataDir, 'media-helper.ps1')).equals(goodCopy), JSON.stringify(sec.media));
    check('Keutuhan: perintah musik ditolak saat helper dimatikan', await page.run('window.notch.mediaCommand("toggle").then(() => false, () => true)'));
    const seenTexts = new Set();
    for (let i = 0; i < 60 && seenTexts.size < 2; i++) {
      const info = await page.run('({ alert: document.body.dataset.alert || "", text: document.getElementById("pill-text").textContent.trim(), fits: document.getElementById("pill").scrollWidth <= document.getElementById("pill").clientWidth })');
      if (info.alert === 'warn') seenTexts.add(info.text + (info.fits ? '' : ' [terpotong]'));
      await sleep(250);
    }
    check('Keutuhan: kedua peringatan tampil di notch (antre), muat tanpa terpotong', seenTexts.has('Folder aplikasi bisa diubah akun lain') && seenTexts.has('Panel musik mati: helper diubah'), [...seenTexts].join(' | '));
    await page.run('document.getElementById("pill").click()');
    await sleep(700);
    await page.run('showView("settings")');
    await sleep(300);
    const warn = await page.run('({ hidden: document.getElementById("security-warn").hidden, text: document.getElementById("security-warn").textContent, inside: document.getElementById("security-warn").getBoundingClientRect().right <= innerWidth })');
    check('Keutuhan: Pengaturan menampilkan peringatan tetap (grup, folder, saran)', !warn.hidden && warn.text.includes('Folder aplikasi bisa diubah akun lain (Authenticated Users)') && warn.text.includes(openDir) && warn.text.includes('MediaHelper.ps1') && warn.inside, warn.text);
    await page.run('showView("music")');
    await sleep(300);
    check('Keutuhan: panel musik menjelaskan kenapa dimatikan', /^Dimatikan: berkas helper musik/.test(await page.run('document.getElementById("track-artist").textContent')));
    await page.shot('8-keutuhan');
    page.close();
    child.kill();
    await sleep(2000);
    fs.rmSync(openDir, { recursive: true, force: true });
  } catch (e) {
    check('uji berjalan', false, e.message);
  } finally {
    child.kill();
    await sleep(1500);
  }
  // ---------- Skala layar 100/125/150% ----------
  for (const scale of [1, 1.25, 1.5]) {
    const label = `skala ${scale * 100}%`;
    input({ cursor: { x: -10000, y: -10000 } });
    const app = spawn(exe, [`--remote-debugging-port=${PORT}`, `--force-device-scale-factor=${scale}`, root], { env: testEnv(dataDir), stdio: 'ignore' });
    try {
      const page = await connect();
      await sleep(3000);
      const closed = await page.run(`(async () => {
        const s = await window.notch.init();
        const fits = (text) => { const el = document.getElementById('pill-text'); const old = el.textContent; el.textContent = text;
          const ok = el.getBoundingClientRect().width <= document.getElementById('pill').clientWidth - 12; el.textContent = old; return ok; };
        return { dpr: devicePixelRatio, mode: s.window.mode, bounds: s.window.bounds, area: s.window.workArea,
          fits: ['Maghrib 00:59:28', 'Dzuhur 23:59:59', 'Waktu Maghrib', 'Email OTP baru'].every(fits) };
      })()`);
      const b = closed.bounds;
      const a = closed.area;
      check(`${label}: pill muat teks terpanjang, menempel di tengah atas`, Math.abs(closed.dpr - scale) < 0.01 && closed.fits && b.y === a.y && Math.abs(b.x + b.width / 2 - (a.x + a.width / 2)) <= 1 && Math.abs(b.width - 160) <= 1, JSON.stringify(b));
      await page.shot(`skala-${scale * 100}-pill`);
      input({ cursor: { x: -10000, y: -10000 }, topEdge: true });
      await sleep(600);
      const flat = await page.run(`(() => { const p = document.getElementById('pill').getBoundingClientRect(); const el = document.getElementById('pill-text'); const old = el.textContent; el.textContent = 'Maghrib 00:59:28';
        const t = el.getBoundingClientRect(); const out = { h: p.height, font: getComputedStyle(el).fontSize, fits: t.top >= 0 && t.bottom <= p.bottom && t.left >= p.left && t.right <= p.right }; el.textContent = old; return out; })()`);
      check(`${label}: pill ringkas 22 px, hitung mundur utuh (font 12 px)`, flat.h === 22 && flat.fits && flat.font === '12px', JSON.stringify(flat));
      await page.shot(`skala-${scale * 100}-ringkas`);
      input({ cursor: { x: -10000, y: -10000 } });
      await sleep(400);
      await page.run('document.getElementById("pill").click()');
      await sleep(800);
      await page.run('document.querySelector("[data-view=prayer]").click()');
      await sleep(300);
      const layout = await page.run(`(() => {
        const box = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
        const items = [...document.querySelectorAll('#times li')];
        const rows = [0, 1].map((i) => items.map((li) => box(li.children[i])));
        const clear = rows.every((row) => row.every((r, i) => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && (i === 0 || row[i - 1].right + 2 <= r.left)));
        const gaps = rows[0].slice(1).map((r, i) => Math.round((r.left - rows[0][i].right) * 10) / 10);
        return { clear, names: items.map((li) => li.children[0].textContent).join(' '), font: getComputedStyle(items[0]).fontSize, gaps, size: innerWidth + 'x' + innerHeight };
      })()`);
      check(`${label}: nama salat lengkap, tidak terpotong atau bertumpuk`, layout.clear && layout.names === 'Subuh Dzuhur Ashar Maghrib Isya' && Math.abs(parseInt(layout.size) - 300) <= 1, JSON.stringify(layout));
      await page.shot(`skala-${scale * 100}-salat`);
      page.close();
    } catch (e) {
      check(`${label}: uji berjalan`, false, e.message);
    } finally {
      app.kill();
      await sleep(2000);
    }
  }
  // ---------- Gmail (pop-up, tandai dibaca, scope), Chrome, garis salat: Google tiruan ----------
  // E2E_SCALE=1.25 npm run e2e: jalankan cek email (termasuk scrollbar subjek) pada skala DPI tersebut
  const mailScale = process.env.E2E_SCALE ? [`--force-device-scale-factor=${Number(process.env.E2E_SCALE)}`] : [];
  await runMailChecks({ exe, args: [...mailScale, root], port: PORT, check, shots });
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(electronCopy, { recursive: true, force: true });
  if (release) {
    const { getCurrentFuseWire } = require(path.join(root, 'node_modules', '@electron', 'fuses'));
    const wire = await getCurrentFuseWire(release);
    // 48 = '0' (Disabled), 49 = '1' (Enabled)
    check('fuse GrantFileProtocolExtraPrivileges di exe rilis: Disabled', wire[FuseV1Options.GrantFileProtocolExtraPrivileges] === 48, String(wire[FuseV1Options.GrantFileProtocolExtraPrivileges]));
    check('fuse EnableEmbeddedAsarIntegrityValidation dan OnlyLoadAppFromAsar di exe rilis: Enabled', wire[FuseV1Options.EnableEmbeddedAsarIntegrityValidation] === 49 && wire[FuseV1Options.OnlyLoadAppFromAsar] === 49);
    // Tanpa NOTCH_DATA_DIR maupun dengan, build rilis harus keluar tanpa membuka port.
    for (const env of [process.env, { ...process.env, NOTCH_DATA_DIR: os.tmpdir() }]) {
      const app = spawn(release, [`--remote-debugging-port=${PORT + 1}`], { env, stdio: 'ignore' });
      let exited = false;
      let opened = false;
      app.on('exit', () => (exited = true));
      for (let i = 0; i < 30; i++) {
        await sleep(200);
        opened ||= await fetch(`http://127.0.0.1:${PORT + 1}/json`).then(() => true, () => false);
      }
      if (!exited) app.kill();
      check(`build rilis menolak port debug${env === process.env ? '' : ' (walau NOTCH_DATA_DIR diisi)'}`, exited && !opened);
    }
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed}/${results.length} lulus`);
  process.exit(failed ? 1 : 0);
})();
