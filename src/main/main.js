'use strict';
// Tidak ada notifikasi OS (toast/Action Center): semua pemberitahuan tampil di notch (alerts.js).
const { app, BrowserWindow, ipcMain, screen, shell, safeStorage, Tray, Menu, nativeImage, session, protocol, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const appProtocol = require('./appProtocol');
const adzan = require('./adzan');
const alerts = require('./alerts');
const prayer = require('./prayer');
const location = require('./location');
const { settingsStore, migrateSettings, notesStore, encryptedFile } = require('./store');
const { createGmail, GmailError } = require('./gmail');
const { createMedia, createDisabledMedia } = require('./media');
const integrity = require('./integrity');
const helperHash = require('./helperHash.json');
const { createAutohide, triggerZone, inside } = require('./autohide');

const APP_ID = 'id.notchwindows.app';
// alert = pill yang membesar sebentar untuk pemberitahuan.
const SIZE = { pill: { width: 160, height: 30 }, alert: { width: 300, height: 40 }, open: { width: 300, height: 225 } };
const PRAYER_ALERT_TTL = 10 * 60 * 1000; // pemberitahuan salat yang tertahan (layar penuh) basi setelah ini
const MAIL_ALERT_TTL = 30 * 60 * 1000;
const CURSOR_POLL_MS = 60;
const HOVER_UNLOCK_PX = 4;
const GMAIL_INTERVAL = 90 * 1000;
const root = path.join(__dirname, '..', '..');

// NOTCH_DATA_DIR hanya untuk pengujian mode dev; build rilis mengabaikannya.
const testDataDir = app.isPackaged ? null : process.env.NOTCH_DATA_DIR;
// Skrip uji menandai dirinya (NOTCH_E2E): tanpa folder data uji, berhenti sebelum menyentuh data pengguna.
if (!app.isPackaged && process.env.NOTCH_E2E && !testDataDir) app.exit(3);
app.setPath('userData', testDataDir || path.join(app.getPath('appData'), 'NotchWindows'));
app.setAppUserModelId(APP_ID);

let win;
let tray;
let settings;
let notes;
let gmail;
let media;
let mode = 'hidden'; // 'pill' | 'open' | 'hidden'
let ready = false;
let userHidden = false;
let fullscreen = false;
let loginBusy = false;
let dialogBusy = false;
let adzanId = 0;
let adzanCmd = null; // perintah putar terakhir; dikirim lagi lewat init bila renderer belum siap
let adzanVersion = Date.now();
const adzanPlayed = new Set(); // per waktu salat per hari; tidak pernah dikosongkan
const autohide = createAutohide();
// Hover tab terkunci sejak panel muncul sampai kursor ASLI bergerak setelah animasi buka selesai.
// Diputuskan di sini, bukan dari event renderer: saat ukuran jendela berubah, Chromium bisa
// mengirim event kursor dengan koordinat lama.
let openId = 0;
let hoverLock = null; // { id, anchor } ; anchor diisi setelah animasi selesai
let pinned = false;
let editing = false;
let gmailState = { summary: null, error: null, busy: false };
let gmailTimer;
let gmailGeneration = 0;
const notified = new Set();
const alertQueue = alerts.createAlerts();
const badge = alerts.createBadge();
let alertShown = null; // pemberitahuan yang sedang tampil di pill
let mailBaseline = null; // id email (INBOX dan OTP) pada pemeriksaan terakhir; hanya di memori
let reauthNotified = false;
let lastInject = 0;
// Hasil pemeriksaan keutuhan instalasi (lihat integrity.js).
let security = { aclChecked: false, aclWritable: false, aclNames: [], installDir: '', helperTampered: false };

const adzanDir = () => path.join(app.getPath('userData'), 'adzan');
const dataFile = (name) => path.join(app.getPath('userData'), name);
const rendererUrl = appProtocol.PAGE_URL;
protocol.registerSchemesAsPrivileged([{ scheme: appProtocol.SCHEME, privileges: { standard: true, secure: true, stream: true } }]);

function send(channel, value) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
}

// ---------- Jendela ----------

// Menempel di tepi atas area kerja monitor utama, di tengah.
function bounds(forMode) {
  const area = screen.getPrimaryDisplay().workArea;
  const size = forMode === 'open' ? SIZE.open : alertShown ? SIZE.alert : SIZE.pill;
  return { x: Math.round(area.x + (area.width - size.width) / 2), y: area.y, ...size };
}

function windowState(extra) {
  const a = alertShown;
  return { mode, pinned, openId, alert: a ? { id: a.id, kind: a.kind, text: a.text, tab: a.tab } : null, badge: badge.text, ...extra };
}

// Windows tidak mengizinkan jendela setinggi 30 px (minimum sekitar 38 px), jadi saat pill
// bentuk jendela dipotong: di luar 160x30 tidak digambar dan klik tembus ke aplikasi di bawahnya.
function shapeWindow() {
  win.setShape(mode === 'open' ? [] : [{ x: 0, y: 0, ...(alertShown ? SIZE.alert : SIZE.pill) }]);
}

// ---------- Pemberitahuan di notch ----------

function publishAlert() {
  if (!win || win.isDestroyed()) return;
  if (mode === 'pill') {
    win.setBounds(bounds('pill'));
    shapeWindow();
  }
  send('window', windowState());
}

// Pill tidak terlihat (panel terbuka, layar penuh): yang sedang tampil kembali ke antrean.
function releaseAlert() {
  alertQueue.step({ now: Date.now(), blocked: true });
  alertShown = null;
}

function pushAlert(item) {
  alertQueue.push(item, Date.now());
}

// Dipanggil tiap polling kursor. Hover menahan pemberitahuan tetap tampil; saat selesai dan kursor masih
// di atas notch, panel tidak langsung terbuka (kursor harus keluar dulu).
function alertTick(cursor) {
  const hover = mode === 'pill' && alertShown !== null && inside(cursor, bounds('pill'));
  const result = alertQueue.step({ now: Date.now(), hover, blocked: mode !== 'pill' });
  if (!result.changed) return;
  const ended = alertShown !== null && result.current === null;
  alertShown = result.current;
  if (ended && mode === 'pill' && overNotch(cursor)) autohide.disarm();
  publishAlert();
}

// Email baru, OTP baru, atau sesi Gmail berakhir. Lencana selalu bertambah; pop-up hanya bila diizinkan.
function ingestMail({ newMail = 0, newOtp = false, reauth = false }) {
  badge.add({ newMail, newOtp, reauth });
  if (settings.get().notifications) {
    const ttl = MAIL_ALERT_TTL;
    if (reauth) pushAlert({ key: 'reauth', kind: 'warn', text: 'Gmail perlu dihubungkan ulang', tab: 'settings', ttl });
    if (newOtp) pushAlert({ key: 'otp', kind: 'otp', text: 'OTP baru', tab: 'mail', ttl });
    if (newMail > 0) pushAlert({ key: 'mail', kind: 'mail', text: alerts.mailText(badge.mail), tab: 'mail', ttl });
  }
  publishAlert();
}

// Tab dibuka (lewat klik pemberitahuan atau pengguna sendiri): lencana dan antreannya dibuang.
function markSeen(tab) {
  badge.seen(tab);
  const hadShown = alertQueue.seen(tab);
  if (hadShown) alertShown = null;
  publishAlert();
}

// Jendela selalu seukuran isinya, jadi klik di luar pill/panel tetap sampai ke aplikasi di bawahnya.
// 'hidden' hanya saat layar penuh atau disembunyikan pengguna lewat tray.
function setMode(value, extra) {
  if (!win || win.isDestroyed()) return;
  if (mode === value && !extra) return;
  if (mode !== value) {
    autohide.reset();
    hoverLock = value === 'open' ? { id: ++openId, anchor: null } : null;
  }
  mode = value;
  if (mode !== 'pill') releaseAlert();
  if (mode !== 'open') editing = false;
  if (mode === 'hidden') {
    send('window', windowState(extra));
    win.hide();
    return;
  }
  win.setBounds(bounds(mode));
  shapeWindow();
  send('window', windowState(extra));
  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
}

function openPinned(view) {
  userHidden = false;
  pinned = true;
  setMode('open', view ? { view } : {});
}

// Hanya untuk e2e mode dev: posisi kursor dan status layar penuh dari file di folder data uji.
let lastTestInput = {};
function testInput() {
  if (!testDataDir) return null;
  try {
    lastTestInput = JSON.parse(fs.readFileSync(path.join(testDataDir, 'test-input.json'), 'utf8'));
    // Saat diuji, mouse asli tidak boleh ikut masuk ke jendela (event uji dikirim lewat DevTools).
    if (win && !win.isDestroyed()) win.setIgnoreMouseEvents(true);
    return lastTestInput;
  } catch (e) {
    // Tanpa file uji, kursor asli dipakai; file yang sedang ditulis: pakai isi terakhir.
    return e.code === 'ENOENT' ? null : lastTestInput;
  }
}

// Saat diuji (file uji ada), kursor asli diabaikan.
function cursorPoint(test = testInput()) {
  return test ? test.cursor || { x: -10000, y: -10000 } : screen.getCursorScreenPoint();
}

const overNotch = (point) => inside(point, triggerZone(screen.getPrimaryDisplay().workArea)) || inside(point, bounds('pill'));

// Kursor dipantau lewat polling, bukan lewat jendela transparan yang bisa menghalangi klik.
function watchCursor() {
  setInterval(() => {
    if (!ready || !win || win.isDestroyed()) return;
    const test = testInput();
    const area = screen.getPrimaryDisplay().workArea;
    const cursor = cursorPoint(test);
    if (hoverLock && hoverLock.anchor && Math.hypot(cursor.x - hoverLock.anchor.x, cursor.y - hoverLock.anchor.y) >= HOVER_UNLOCK_PX) {
      const { id } = hoverLock;
      hoverLock = null;
      // Posisi kursor asli di dalam jendela, supaya renderer tidak memakai posisi lama.
      const box = bounds('open');
      send('window', windowState({ hoverReady: id, point: { x: cursor.x - box.x, y: cursor.y - box.y } }));
    }
    const full = test && typeof test.fullscreen === 'boolean' ? test.fullscreen : fullscreen;
    // Selagi pemberitahuan tampil, kursor di atasnya menahannya (tidak membuka panel); kliklah untuk membuka tab.
    const calm = mode === 'pill' && alertShown !== null;
    // Hanya mode dev: peristiwa Gmail tiruan dari file uji (build rilis tidak pernah membacanya).
    if (test && test.inject && test.inject.seq > lastInject) {
      lastInject = test.inject.seq;
      ingestMail({ newMail: Number(test.inject.mail) || 0, newOtp: test.inject.otp === true, reauth: test.inject.reauth === true });
    }
    const next = autohide.step({
      now: Date.now(),
      mode,
      inZone: !calm && inside(cursor, triggerZone(area)),
      inWindow: !calm && mode !== 'hidden' && inside(cursor, bounds(mode)),
      // Pengecualian: disematkan, sedang mengetik, atau ada dialog.
      hold: pinned || editing || loginBusy || dialogBusy || location.needsConsent(settings.get()),
      pinned,
      hidden: userHidden || full
    });
    if (next) setMode(next);
    alertTick(cursor);
  }, CURSOR_POLL_MS);
}

function createWindow() {
  win = new BrowserWindow({
    ...bounds('pill'),
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    icon: path.join(root, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      autoplayPolicy: 'no-user-gesture-required', // adzan otomatis tanpa klik
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
      spellcheck: false,
      backgroundThrottling: false
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.loadURL(rendererUrl);
  screen.on('display-metrics-changed', () => {
    win.setBounds(bounds(mode));
    shapeWindow();
  });
  // Saat pertama dibuka tanpa jawaban izin lokasi, panel terbuka dan bertanya.
  win.once('ready-to-show', () => {
    ready = true;
    if (location.needsConsent(settings.get())) openPinned();
    else setMode('pill');
  });
}

function closeWindow() {
  pinned = false;
  setMode('pill');
  // Tahan buka-ulang hanya bila kursor memang masih di pill/zona pemicu. Tanpa syarat ini,
  // kursor yang pindah ke pill sebelum polling berikutnya membuat panel tidak mau terbuka.
  if (overNotch(cursorPoint())) autohide.disarm();
}

function toggleHidden() {
  userHidden = !userHidden;
  pinned = false;
  setMode(userHidden ? 'hidden' : 'pill');
}

function createTray() {
  const image = nativeImage.createFromPath(path.join(root, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  tray.setToolTip('Notch Windows');
  const open = (view) => () => openPinned(view);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Buka', click: open() },
    { label: 'Pengaturan', click: open('settings') },
    { label: 'Tampilkan/Sembunyikan', click: toggleHidden },
    { type: 'separator' },
    { label: 'Keluar', click: () => app.quit() }
  ]));
  tray.on('click', open());
}

// ---------- Jadwal salat ----------

function activeLocation() {
  const s = settings.get();
  if (location.mayDetect(s) && s.detected) return { ...s.detected, source: 'auto' };
  return { ...s.manual, source: s.locationMode === 'auto' ? 'cadangan' : 'manual' };
}

function prayerState() {
  const loc = activeLocation();
  const { today, next } = prayer.schedule(clock(), loc.lat, loc.lon, settings.get().ihtiyat);
  return { today, next, city: loc.city, source: loc.source };
}

// Waktu sekarang; mode dev boleh menggantinya lewat file uji (rilis mengabaikannya).
function clock() {
  const test = testInput();
  return new Date(test && typeof test.now === 'number' ? test.now : Date.now());
}

const isFullscreen = () => {
  const test = testInput();
  return test && typeof test.fullscreen === 'boolean' ? test.fullscreen : fullscreen;
};

function adzanSource() {
  const custom = settings.get().adzanCustom;
  if (custom && fs.existsSync(path.join(adzanDir(), adzan.CUSTOM_FILE))) return `${appProtocol.CUSTOM_ADZAN}?v=${adzanVersion}`;
  return fs.existsSync(path.join(root, 'assets', 'adzan', 'adzan-makkah.mp3')) ? appProtocol.DEFAULT_ADZAN : null;
}

// Pemutaran dilakukan renderer, yang tetap hidup walau jendela tersembunyi.
function playAdzan(volume, seconds = 0) {
  const src = adzanSource();
  if (!src) return false;
  adzanCmd = { id: ++adzanId, src, volume, seconds, at: Date.now() };
  send('adzan', adzanCmd);
  return true;
}

function prayerTick() {
  const now = clock();
  const state = prayerState();
  for (const item of prayer.due(now, state.today, notified)) {
    notified.add(`${item.key}:${item.time}`);
    const decision = adzan.plan({ item, settings: settings.get(), fullscreen: isFullscreen(), played: adzanPlayed });
    // Pesan "Waktu X" di notch: bila pemberitahuan aktif, atau bila adzan ikut diputar.
    if (settings.get().notifications || decision.play) {
      pushAlert({ key: `prayer:${item.key}:${item.time}`, kind: 'prayer', text: `Waktu ${item.name}`, tab: 'prayer', ttl: PRAYER_ALERT_TTL });
    }
    if (decision.play) playAdzan(decision.volume);
  }
  send('prayer', state);
}

let locationRetry;

async function refreshLocation() {
  clearTimeout(locationRetry);
  // Tanpa persetujuan tidak ada satu pun permintaan jaringan.
  if (!location.mayDetect(settings.get())) return;
  const found = await location.detect();
  // Pengguna bisa saja beralih ke manual selagi menunggu.
  if (found && location.mayDetect(settings.get())) settings.set({ detected: found });
  // Penyedia bisa gagal sesaat: coba lagi semenit kemudian.
  if (!found) locationRetry = setTimeout(refreshLocation, 60 * 1000);
  send('prayer', prayerState());
}

// ---------- Gmail ----------

function gmailView() {
  return { ...gmail.status(), ...gmailState };
}

function publishGmail() {
  send('gmail', gmailView());
}

async function pollGmail() {
  if (gmailState.busy || !gmail.status().connected) return publishGmail();
  const generation = gmailGeneration;
  gmailState = { ...gmailState, busy: true };
  publishGmail();
  try {
    const { otpIds, inboxIds, ...summary } = await gmail.summary();
    if (generation === gmailGeneration) {
      gmailState = { summary, error: null, busy: false };
      // Pemeriksaan pertama hanya jadi patokan. Pemberitahuan tidak memuat kode, pengirim, atau subjek.
      const events = alerts.mailEvents(mailBaseline, { inboxIds, otpIds });
      mailBaseline = events.baseline;
      if (reauthNotified) {
        badge.clearReauth();
        publishAlert();
      }
      reauthNotified = false;
      if (events.newMail || events.newOtp) ingestMail(events);
    }
  } catch (e) {
    const error = e instanceof GmailError ? e.message : 'Tidak bisa menghubungi Gmail';
    if (generation === gmailGeneration) {
      gmailState = { ...gmailState, error, busy: false };
      // Sesi berakhir: beri tahu sekali di notch sampai berhasil terhubung lagi.
      if (e instanceof GmailError && e.code === 'reauth' && !reauthNotified) {
        reauthNotified = true;
        ingestMail({ reauth: true });
      }
    }
  }
  publishGmail();
}

function resetGmail() {
  gmailGeneration++;
  mailBaseline = null;
  reauthNotified = false;
  badge.clear();
  for (const tab of ['mail', 'settings']) if (alertQueue.seen(tab)) alertShown = null;
  publishAlert();
  gmailState = { summary: null, error: null, busy: false };
}

// ---------- IPC ----------

function text(value, max) {
  if (typeof value !== 'string' || value.length > max) throw new Error('Argumen tidak valid');
  return value;
}

function number(value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('Angka di luar rentang');
  return value;
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!event.senderFrame || event.senderFrame.url !== rendererUrl) throw new Error('Pengirim ditolak');
    return fn(...args);
  });
}

function settingsView() {
  const s = settings.get();
  return {
    locationMode: s.locationMode,
    manual: s.manual,
    ihtiyat: s.ihtiyat,
    notifications: s.notifications,
    autostart: s.autostart,
    adzan: { enabled: s.adzanEnabled, prayers: s.adzanPrayers, volume: s.adzanVolume, quietFullscreen: s.adzanQuietFullscreen, custom: s.adzanCustom },
    needsConsent: location.needsConsent(s)
  };
}

// ---------- Keutuhan instalasi ----------

// Kode berjalan dari app.asar (paket rilis, juga salinan uji yang exe-nya dinamai electron.exe).
const fromAsar = /[\\/]app\.asar[\\/]/.test(__dirname);

// MediaHelper.ps1 hanya dijalankan bila SHA256-nya sama dengan yang dibakukan saat build.
// Yang dijalankan adalah salinan isi yang sudah diperiksa (di folder data pengguna), bukan berkas asli.
function startMedia() {
  const onState = (state) => send('media', state);
  let source = fromAsar ? path.join(process.resourcesPath, 'MediaHelper.ps1') : path.join(root, 'native', 'MediaHelper.ps1');
  if (testDataDir && process.env.NOTCH_TEST_HELPER) source = process.env.NOTCH_TEST_HELPER; // hanya uji mode dev
  const verified = integrity.verifyHelper(source, helperHash.sha256);
  let helperPath = null;
  if (verified.ok) {
    try {
      helperPath = integrity.installVerifiedHelper(verified.buffer, dataFile('media-helper.ps1'));
    } catch {
      helperPath = null;
    }
  }
  if (!helperPath) {
    security = { ...security, helperTampered: true };
    media = createDisabledMedia({ tampered: true });
    pushAlert({ key: 'helper', kind: 'warn', text: 'Panel musik mati: helper diubah', tab: 'music' });
    return;
  }
  media = createMedia({ helperPath, onState, onFullscreen: (value) => (fullscreen = value) });
}

// ACL folder aplikasi: bila bisa ditulis grup luas (Users, Authenticated Users, Everyone, ...), beri peringatan
// di notch. Aplikasi tetap berjalan.
async function checkInstall() {
  if (process.platform !== 'win32') return;
  let dir = path.dirname(process.execPath);
  if (testDataDir && process.env.NOTCH_TEST_INSTALL_DIR) dir = process.env.NOTCH_TEST_INSTALL_DIR; // hanya uji mode dev
  const result = await integrity.checkInstallAcl(dir, path.basename(process.execPath));
  security = { ...security, aclChecked: !result.error, aclWritable: result.writable, aclNames: result.names, installDir: dir };
  if (result.writable) pushAlert({ key: 'acl', kind: 'warn', text: 'Folder aplikasi bisa diubah akun lain', tab: 'settings' });
  send('security', security);
}

function registerIpc() {
  handle('init', () => ({
    security,
    window: { ...windowState(), visible: win.isVisible(), bounds: win.getBounds(), workArea: screen.getPrimaryDisplay().workArea },
    prayer: prayerState(),
    settings: settingsView(),
    gmail: gmailView(),
    media: media.get(),
    adzan: adzanCmd && Date.now() - adzanCmd.at < 15000 ? adzanCmd : null
  }));

  handle('window:pin', (value) => {
    pinned = value === true;
    if (pinned) setMode('open', {});
    else send('window', windowState());
  });
  handle('window:collapse', () => closeWindow());
  // Klik pemberitahuan: buka tab terkait. Tab yang dibuka pengguna sendiri melapor lewat alert:seen.
  handle('alert:open', () => {
    const shown = alertShown;
    if (!shown) return openPinned();
    alertQueue.dismiss();
    alertShown = null;
    markSeen(shown.tab);
    openPinned(shown.tab);
  });
  handle('alert:seen', (tab) => {
    if (!alerts.TABS.includes(tab)) throw new Error('Argumen tidak valid');
    markSeen(tab);
  });
  handle('window:animated', (id) => {
    if (hoverLock && hoverLock.id === id) hoverLock.anchor = cursorPoint();
  });
  handle('window:editing', (value) => {
    editing = value === true;
  });

  handle('notes:list', () => notes.list());
  handle('notes:add', (body) => notes.add(text(body, 20000)));
  handle('notes:update', (id, body) => notes.update(text(id, 64), text(body, 20000)));
  handle('notes:remove', (id) => notes.remove(text(id, 64)));

  handle('settings:save', (input) => {
    if (!input || typeof input !== 'object') throw new Error('Argumen tidak valid');
    if (!['auto', 'manual'].includes(input.locationMode)) throw new Error('Mode lokasi tidak valid');
    const manual = input.manual || {};
    settings.set({
      locationMode: input.locationMode,
      manual: {
        city: text(manual.city, 60),
        lat: number(manual.lat, -66, 66),
        lon: number(manual.lon, -180, 180)
      },
      ihtiyat: input.ihtiyat === true,
      notifications: input.notifications === true,
      autostart: input.autostart === true,
      ...adzan.parseSettings(input, settings.get())
    });
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.get().autostart });
    notified.clear();
    refreshLocation();
    send('prayer', prayerState());
    return settingsView();
  });
  handle('adzan:test', (volume) => {
    if (!playAdzan(Math.round(number(volume, 0, 100)), adzan.TEST_SECONDS)) throw new Error('Berkas adzan tidak ditemukan');
  });
  handle('adzan:choose', async () => {
    const test = testInput();
    let file;
    if (test && test.chooseFile) {
      file = test.chooseFile; // hanya mode dev (testInput() selalu null di build rilis)
    } else {
      dialogBusy = true;
      try {
        const picked = await dialog.showOpenDialog({ title: 'Pilih suara adzan (.mp3, maks. 20 MB)', properties: ['openFile'], filters: [{ name: 'MP3', extensions: ['mp3'] }] });
        if (picked.canceled || !picked.filePaths[0]) return null;
        file = picked.filePaths[0];
      } finally {
        dialogBusy = false;
      }
    }
    const name = adzan.installCustom(file, adzanDir());
    adzanVersion = Date.now();
    settings.set({ adzanCustom: name });
    return settingsView();
  });
  handle('adzan:reset', () => {
    fs.rmSync(path.join(adzanDir(), adzan.CUSTOM_FILE), { force: true });
    settings.set({ adzanCustom: null });
    return settingsView();
  });
  handle('location:forget', () => {
    // Menghapus lokasi tersimpan sekaligus mematikan deteksi IP.
    settings.set({ detected: null, locationMode: 'manual', ipConsent: false });
    send('prayer', prayerState());
    return settingsView();
  });

  // Satu-satunya jalan memberi izin: pengguna memilih di layar persetujuan.
  handle('location:consent', (allow) => {
    if (allow === true) settings.set({ ipConsent: true, locationMode: 'auto' });
    else settings.set({ ipConsent: false, locationMode: 'manual', detected: null });
    notified.clear();
    refreshLocation();
    send('prayer', prayerState());
    return settingsView();
  });

  handle('media:command', (command) => media.send(text(command, 10)));
  handle('media:seek', (seconds) => media.seek(seconds));

  handle('gmail:setClient', async (clientId, clientSecret) => {
    const id = text(clientId, 200).trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error('Format Client ID tidak dikenali');
    resetGmail();
    await gmail.setClient(id, text(clientSecret, 200).trim());
    publishGmail();
  });
  handle('gmail:login', async () => {
    loginBusy = true;
    try {
      await gmail.login();
    } finally {
      loginBusy = false;
    }
    resetGmail();
    pollGmail();
  });
  handle('gmail:logout', async () => {
    resetGmail();
    const result = await gmail.logout();
    publishGmail();
    return result;
  });
  handle('gmail:refresh', () => {
    pollGmail();
  });
  handle('gmail:open', () => shell.openExternal('https://mail.google.com/mail/u/0/#inbox'));
}

// ---------- Siklus hidup ----------

// Dipanggil uninstaller: cabut token di Google, hapus gmail.dat, lalu keluar tanpa jendela.
// Kode keluar: 0 = beres, 2 = token belum tercabut (mis. offline), 3 = gagal.
function uninstallCleanup() {
  app.whenReady().then(async () => {
    let code = 3;
    try {
      const { revoked } = await createGmail({ store: encryptedFile(dataFile('gmail.dat'), safeStorage), openBrowser: () => {} }).logout();
      code = revoked ? 0 : 2;
    } finally {
      app.exit(code);
    }
  });
}

// Build rilis selalu menolak opsi debug jarak jauh.
const debugRequested = ['remote-debugging-port', 'remote-debugging-pipe'].some((name) => app.commandLine.hasSwitch(name));

if (app.isPackaged && debugRequested) {
  app.exit(1); // langsung keluar, sebelum port debug sempat dibuka
} else if (process.argv.includes('--uninstall-cleanup')) {
  uninstallCleanup();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    openPinned();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle(appProtocol.SCHEME, (request) => appProtocol.serve(request, root, adzanDir()));
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    settings = settingsStore(dataFile('settings.dat'), safeStorage);
    try {
      migrateSettings(dataFile('settings.json'), dataFile('settings.dat'), settings);
    } catch {
      // dicoba lagi saat aplikasi dibuka berikutnya
    }
    // Sisa uji lama; build rilis tidak pernah memakai port debug.
    if (app.isPackaged) fs.rmSync(dataFile('DevToolsActivePort'), { force: true });
    // Perbarui path autostart bila aplikasi dipindah atau diperbarui.
    if (app.isPackaged && settings.get().autostart) app.setLoginItemSettings({ openAtLogin: true });
    notes = notesStore(dataFile('notes.dat'), safeStorage);
    gmail = createGmail({
      store: encryptedFile(dataFile('gmail.dat'), safeStorage),
      openBrowser: (url) => {
        if (!url.startsWith('https://accounts.google.com/')) throw new Error('URL login tidak valid');
        return shell.openExternal(url);
      }
    });
    startMedia();

    registerIpc();
    createWindow();
    checkInstall();
    createTray();
    watchCursor();

    prayerTick();
    setInterval(prayerTick, 5000);
    refreshLocation();
    setInterval(refreshLocation, 6 * 60 * 60 * 1000);
    pollGmail();
    gmailTimer = setInterval(pollGmail, GMAIL_INTERVAL);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    clearInterval(gmailTimer);
    if (media) media.stop();
  });
  // Electron bisa keluar sebelum timer berjalan: hentikan helper saat itu juga.
  app.on('quit', () => media && media.kill());
}
