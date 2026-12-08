'use strict';
// Semua teks dari luar (email, lagu, catatan) dirender lewat textContent, tidak pernah sebagai HTML.
const api = window.notch;
const $ = (id) => document.getElementById(id);
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
const timeText = (ms) => clock.format(ms).replace('.', ':');

const CITIES = [
  ['Jakarta', -6.2, 106.82], ['Bogor', -6.6, 106.8], ['Bekasi', -6.24, 106.99], ['Tangerang', -6.18, 106.63],
  ['Bandung', -6.91, 107.61], ['Semarang', -6.97, 110.42], ['Yogyakarta', -7.8, 110.36], ['Surabaya', -7.25, 112.75],
  ['Serang', -6.12, 106.15], ['Medan', 3.59, 98.67], ['Banda Aceh', 5.55, 95.32], ['Padang', -0.95, 100.35],
  ['Pekanbaru', 0.51, 101.45], ['Palembang', -2.99, 104.76], ['Bandar Lampung', -5.43, 105.26], ['Pontianak', -0.03, 109.34],
  ['Banjarmasin', -3.32, 114.59], ['Balikpapan', -1.27, 116.83], ['Denpasar', -8.65, 115.22], ['Mataram', -8.58, 116.12],
  ['Kupang', -10.17, 123.61], ['Makassar', -5.15, 119.43], ['Manado', 1.47, 124.84], ['Ambon', -3.7, 128.18], ['Jayapura', -2.53, 140.72]
];

// ---------- Jendela dan tab ----------

function showView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  if (name !== 'prayer') resetParallax();
  // Pindah ke tab salat selagi panel terbuka: busur tergambar lagi dari kiri.
  else if (mode === 'open' && !document.querySelector('#view-prayer.active.shown')) tickPrayer(true, true);
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('shown', v.id === `view-${name}` && mode === 'open'));
  document.querySelectorAll('nav [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  // Membuka tab menghapus lencana dan pemberitahuan tab itu (hanya bila memang ada).
  if (mode === 'open' && ['prayer', 'mail', 'music', 'settings'].includes(name) && (alertNow || badgeText)) api.alertSeen(name);
}

let mode = 'hidden';
// Pemberitahuan di notch ditentukan proses utama (antrean, lama tampil, hover); renderer hanya menggambar.
let alertNow = null;
let badgeText = '';
let hoverQuietUntil = 0; // sampai kapan pointerenter pill diabaikan setelah ukuran pill berubah

// Pill berisi nama salat berikutnya dan hitung mundur; saat ada pemberitahuan, ikon dan teksnya.
function drawPill() {
  const next = prayer && prayer.next;
  const value = alertNow ? alertNow.text : next ? `${next.name} ${duration(next.time - Date.now())}` : '—';
  if ($('pill-text').textContent !== value) $('pill-text').textContent = value;
  // Teks panjang (mis. "Gmail perlu dihubungkan ulang untuk fitur baru") boleh dua baris, huruf 11 px.
  $('pill-text').classList.toggle('long', Boolean(alertNow && alertNow.text.length > 34));
  if (alertNow) document.body.dataset.alert = alertNow.kind;
  else delete document.body.dataset.alert;
  $('pill-badge').hidden = !badgeText;
  if ($('pill-badge').textContent !== badgeText) $('pill-badge').textContent = badgeText;
}

function onWindow(state) {
  if ((state.alert ? state.alert.id : 0) !== (alertNow ? alertNow.id : 0)) hoverQuietUntil = performance.now() + 400;
  alertNow = state.alert || null;
  badgeText = state.badge || '';
  const opening = state.mode === 'open' && mode !== 'open';
  // Pill ringkas ditembus mouse (tidak ada pointerenter): membukanya dengan diam di atasnya menghentikan adzan.
  if (opening && state.compact) stopAdzan();
  // Timer hover yang tertunda dibuang setiap kali panel dibuka atau ditutup.
  if (state.mode !== mode) resetHover();
  if (state.mode !== 'open' && mode === 'open' && document.activeElement) document.activeElement.blur();
  // Panel tertutup: pop-up email dan konfirmasi ikut ditutup (isi dan kode yang ditampilkan dibuang).
  if (state.mode !== 'open' && mode === 'open') {
    closeConfirm();
    if (!$('mail-reader').hidden) {
      readerSeq++;
      readerId = null;
      $('mail-reader').hidden = true;
      clearReader();
    }
  }
  mode = state.mode;
  document.body.dataset.mode = mode;
  document.body.toggleAttribute('data-compact', state.compact === true);
  $('pin').setAttribute('aria-pressed', String(state.pinned));
  if (state.view) showView(state.view);
  if (mode !== 'open') resetParallax();
  if (opening) {
    tickPrayer(true, document.querySelector('#view-prayer.active') !== null);
    tickMedia();
    // Lapor setelah animasi buka benar-benar selesai (langsung bila animasi dimatikan).
    const id = state.openId;
    Promise.allSettled($('panel').getAnimations().map((a) => a.finished)).then(() => mode === 'open' && api.animated(id));
  }
  if (mode === 'open' && state.hoverReady === state.openId) unlockHover(state.point);
  drawPill();
}

document.querySelectorAll('nav [data-view]').forEach((b) => b.addEventListener('click', () => {
  clearTimeout(hoverTimer);
  showView(b.dataset.view);
}));

// Hover pada ikon tab membuka panelnya setelah jeda singkat. Klik dan keyboard tidak berubah.
// Terkunci setiap kali panel muncul: semua event kursor diabaikan sampai proses utama memastikan
// kursor asli bergerak setelah animasi buka selesai, supaya tab terakhir tidak berubah sendiri.
const HOVER_DELAY = 120;
const isField = (el) => el && el.matches('textarea, input:not([type="range"]), select');
let hoverReady = false;
let hoverTab = null;
let hoverTimer;

function resetHover() {
  clearTimeout(hoverTimer);
  hoverTab = null;
  hoverReady = false;
}

function hoverAt(tab) {
  if (tab === hoverTab) return;
  clearTimeout(hoverTimer);
  hoverTab = tab;
  if (!tab) return;
  hoverTimer = setTimeout(() => {
    // Jangan menarik isian yang sedang dipakai mengetik.
    if (mode === 'open' && hoverReady && !isField(document.activeElement)) showView(tab.dataset.view);
  }, HOVER_DELAY);
}

const tabOf = (el) => (el ? el.closest('nav [data-view]') : null);

// point = posisi kursor asli dari proses utama (di luar panel berarti tidak ada tab).
function unlockHover(point) {
  hoverReady = true;
  hoverAt(tabOf(document.elementFromPoint(point.x, point.y)));
}

document.addEventListener('pointermove', (e) => {
  if (hoverReady) hoverAt(tabOf(e.target));
});
document.documentElement.addEventListener('pointerleave', () => hoverAt(null));

// Parallax halus latar salat: dihitung hanya saat kursor bergerak di dalam panel (satu requestAnimationFrame
// per gerakan, tanpa loop saat diam). Mati saat pill, tab lain, atau prefers-reduced-motion.
const layers = [...document.querySelectorAll('.bg-layer')];
const still = matchMedia('(prefers-reduced-motion: reduce)');
let tiltFrame = 0;
let pointer = null;

function resetParallax() {
  cancelAnimationFrame(tiltFrame);
  tiltFrame = 0;
  for (const el of layers) el.style.transform = '';
}

function drawParallax() {
  tiltFrame = 0;
  if (mode !== 'open' || still.matches || !$('view-prayer').classList.contains('active')) return resetParallax();
  const box = $('panel').getBoundingClientRect();
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const x = clamp(((pointer.x - box.left) / box.width) * 2 - 1);
  const y = clamp(((pointer.y - box.top) / box.height) * 2 - 1);
  for (const el of layers) {
    const depth = Number(el.dataset.depth) || 0;
    const tilt = Number(el.dataset.tilt) || 0;
    el.style.transform = `perspective(600px) translate(${(-x * depth).toFixed(2)}px, ${(-y * depth).toFixed(2)}px) ` +
      `rotateX(${(-y * tilt).toFixed(2)}deg) rotateY(${(x * tilt).toFixed(2)}deg) scale(1.06)`;
  }
}

$('panel').addEventListener('pointermove', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (!tiltFrame) tiltFrame = requestAnimationFrame(drawParallax);
});
$('panel').addEventListener('pointerleave', resetParallax);
still.addEventListener('change', resetParallax);
$('pill').addEventListener('click', () => (alertNow ? api.alertOpen() : api.pin(true)));
$('pin').addEventListener('click', () => api.pin($('pin').getAttribute('aria-pressed') !== 'true'));
$('close').addEventListener('click', () => {
  document.activeElement.blur();
  api.collapse();
});
// Selagi mengetik, panel tidak boleh menutup sendiri.
document.addEventListener('focusin', (e) => isField(e.target) && api.editing(true));
document.addEventListener('focusout', (e) => isField(e.target) && !isField(e.relatedTarget) && api.editing(false));
window.addEventListener('blur', () => api.editing(false));

// ---------- Jadwal salat ----------

let prayer = null;
const SVG = 'http://www.w3.org/2000/svg';

function node(tag, attrs, text) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

// Busur 232x40 (design/README.md "Prayer timeline"), lima tanda berjarak 56px sejajar label di bawahnya.
// Elemen SVG dibuat sekali lalu diperbarui, supaya pergantian waktu bisa bertransisi halus.
// Bagian yang sudah lewat: stabilo hijau berpendar; dibuka = tergambar dari kiri (kecuali reduced-motion).
const { point, position, lengthAt, markStates } = window.arcMath;
const arc = {};

function buildArc() {
  arc.track = node('path', { d: arcMath.D, class: 'track' });
  arc.done = node('path', { d: arcMath.D, class: 'done', pathLength: 1 });
  arc.sunrise = node('circle', { r: 1.5, class: 'sunrise' });
  arc.sunriseTitle = node('title', {});
  arc.sunrise.append(arc.sunriseTitle);
  arc.marks = [0, 1, 2, 3, 4].map((i) => {
    const p = point(i / 4);
    return node('circle', { cx: p.x, cy: p.y, r: 3, class: 'mark future' });
  });
  arc.now = node('circle', { r: 2.5, class: 'now' });
  $('arc').replaceChildren(arc.track, arc.done, arc.sunrise, ...arc.marks, arc.now);
}

function drawArc(now, reveal = false) {
  if (!arc.done) buildArc();
  const list = prayer.today.filter((p) => p.key !== 'sunrise');
  const sunrise = prayer.today.find((p) => p.key === 'sunrise');
  const t = position(now, list);
  const dash = `${lengthAt(t).toFixed(4)} 1`;
  const here = point(t);
  const animate = reveal && !still.matches;
  arc.done.getAnimations().forEach((a) => a.cancel());
  if (animate) {
    // Tergambar dari kiri sampai posisi sekarang, 600 ms. Transisi CSS dimatikan sesaat supaya tidak bertumpuk.
    arc.done.style.transition = 'none';
    arc.done.style.strokeDasharray = dash;
    arc.done.animate([{ strokeDasharray: '0 1' }, { strokeDasharray: dash }], { duration: 600, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    requestAnimationFrame(() => arc.done.style.removeProperty('transition'));
  } else {
    arc.done.style.strokeDasharray = dash; // transisi 350 ms ease-out lewat CSS
  }
  arc.done.dataset.progress = t.toFixed(4);
  arc.now.style.cx = `${here.x.toFixed(2)}px`;
  arc.now.style.cy = `${here.y.toFixed(2)}px`;
  markStates(now, list, prayer.next && prayer.next.time).forEach((state, i) => {
    const mark = arc.marks[i];
    if (!mark.classList.contains(state)) mark.setAttribute('class', `mark ${state}`);
  });
  const rise = point(position(sunrise.time, list));
  arc.sunrise.setAttribute('cx', rise.x);
  arc.sunrise.setAttribute('cy', rise.y);
  arc.sunriseTitle.textContent = `Terbit ${timeText(sunrise.time)}`;

  $('times').replaceChildren(...list.map((item) => {
    const li = document.createElement('li');
    li.classList.toggle('next', Boolean(prayer.next && prayer.next.time === item.time));
    for (const text of [item.name, timeText(item.time)]) {
      const span = document.createElement('span');
      span.textContent = text;
      li.append(span);
    }
    return li;
  }));
}

function duration(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

let lastDraw = 0;
// reveal: panel baru dibuka, busur tergambar dari kiri.
function tickPrayer(force, reveal = false) {
  if (!prayer || !prayer.next) return;
  const now = Date.now();
  const left = duration(prayer.next.time - now);
  drawPill();
  if (mode !== 'open' && !force) return; // saat pill, panel tidak perlu digambar ulang
  $('countdown').textContent = left;
  if (force || now - lastDraw > 15000) {
    lastDraw = now;
    drawArc(now, reveal);
  }
}

function onPrayer(state) {
  prayer = state;
  const source = { auto: 'terdeteksi otomatis', manual: 'manual', cadangan: 'cadangan, lokasi otomatis belum aktif' }[state.source];
  $('city').textContent = `${state.city} · Kemenag RI`;
  $('city').title = `${state.city} · ${source} · Kemenag RI`;
  $('next-name').textContent = `menuju ${state.next.name} ${timeText(state.next.time)}`;
  tickPrayer(true);
}

// ---------- Catatan ----------

let notes = [];
let current = null; // id catatan yang sedang dibuka, null = baru
let dirty = false;
let saveTimer;
let saving = Promise.resolve();

const noteTitle = (n) => n.text.trim().split('\n')[0] || '(kosong)';

function renderNotes() {
  $('note-list').replaceChildren(...notes.map((n) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = noteTitle(n);
    button.classList.toggle('active', n.id === current);
    button.addEventListener('click', () => openNote(n.id));
    li.append(button);
    return li;
  }));
  $('note-delete').disabled = !current;
}

async function persist() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  const body = $('note-text').value;
  try {
    if (current) await api.notes.update(current, body);
    else if (body.trim()) current = (await api.notes.add(body)).id;
    notes = await api.notes.list();
    $('note-status').textContent = 'Tersimpan';
    renderNotes();
  } catch {
    dirty = true;
    $('note-status').textContent = 'Gagal menyimpan';
  }
}

// Penyimpanan diurutkan supaya catatan baru tidak terbuat dua kali.
const save = () => (saving = saving.then(persist));

async function openNote(id) {
  await save();
  current = id;
  const found = notes.find((n) => n.id === id);
  $('note-text').value = found ? found.text : '';
  $('note-status').textContent = '';
  disarmDelete();
  renderNotes();
}

$('note-text').addEventListener('input', () => {
  dirty = true;
  $('note-status').textContent = 'Belum tersimpan';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 800);
});
$('note-text').addEventListener('blur', save);
$('note-save').addEventListener('click', save);
$('note-new').addEventListener('click', async () => {
  await openNote(null);
  $('note-text').focus();
});

// Hapus butuh dua klik supaya tidak terhapus tak sengaja.
let armed;
function disarmDelete() {
  clearTimeout(armed);
  armed = null;
  $('note-delete').textContent = 'Hapus';
}
$('note-delete').addEventListener('click', async () => {
  if (!armed) {
    $('note-delete').textContent = 'Klik lagi untuk hapus';
    armed = setTimeout(disarmDelete, 3000);
    return;
  }
  disarmDelete();
  clearTimeout(saveTimer);
  await saving;
  dirty = false;
  if (current) await api.notes.remove(current);
  notes = await api.notes.list();
  await openNote(notes[0] ? notes[0].id : null);
});

// ---------- Musik ----------

let media = { active: false };
const songTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Posisi dari Windows, dimajukan sendiri selama memutar. Bar bisa digeser hanya bila sumbernya mendukung.
let dragging = false;
function showPosition(at) {
  $('progress').style.setProperty('--done', `${(at / Math.floor(media.duration || 1)) * 100}%`);
  $('progress').setAttribute('aria-valuetext', `${songTime(at)} dari ${songTime(media.duration)}`);
  $('elapsed').textContent = songTime(at);
}

function tickMedia() {
  const has = media.active && media.duration > 0;
  $('seek').hidden = !has;
  $('progress').disabled = !(has && media.canSeek);
  if (!has || $('progress').disabled) dragging = false;
  if (!has || dragging) return;
  const drift = media.playing && media.updated > 0 ? Math.max(0, (Date.now() - media.updated) / 1000) : 0;
  const at = Math.min(media.duration, Math.max(0, media.position + drift));
  $('progress').max = Math.floor(media.duration);
  $('progress').value = Math.floor(at);
  showPosition(Math.min(at, Math.floor(media.duration)));
  $('total').textContent = songTime(media.duration);
}

function onMedia(m) {
  const active = Boolean(m.active);
  $('track-title').textContent = active ? m.title || '(tanpa judul)' : 'Tidak ada lagu';
  $('track-artist').textContent = active
    ? m.artist || ''
    : m.tampered
      ? 'Dimatikan: berkas helper musik tidak cocok dengan build.'
      : m.unavailable ? 'Pembaca musik tidak bisa dijalankan di Windows ini.' : 'Putar musik dari aplikasi apa pun.';
  $('track-app').textContent = active ? m.album || (m.app || '').replace(/\.exe$/i, '') : '';
  $('track-title').title = $('track-title').textContent;
  $('track-artist').title = $('track-artist').textContent;
  $('track-app').title = $('track-app').textContent;
  media = m;
  tickMedia();
  const thumb = active && /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/.test(m.thumbnail) ? m.thumbnail : '';
  $('cover-img').hidden = !thumb;
  $('cover-empty').hidden = Boolean(thumb);
  if (thumb) $('cover-img').src = thumb;
  else $('cover-img').removeAttribute('src');
  $('music-bg').style.backgroundImage = thumb ? `url("${thumb}")` : '';
  $('toggle').textContent = active && m.playing ? '⏸' : '▶';
  $('toggle').disabled = !active;
  $('prev').disabled = !active || !m.canPrev;
  $('next').disabled = !active || !m.canNext;
}

// Klik, seret, atau tombol panah. Perintah dikirim saat dilepas.
$('progress').addEventListener('pointerdown', () => api.editing(true)); // jangan menutup selagi menyeret
for (const type of ['pointerup', 'pointercancel']) $('progress').addEventListener(type, () => api.editing(false));
$('progress').addEventListener('input', () => {
  dragging = true;
  showPosition(Number($('progress').value));
});
$('progress').addEventListener('change', () => {
  dragging = false;
  const seconds = Math.round(Number($('progress').value));
  media = { ...media, position: seconds, updated: Date.now() };
  api.mediaSeek(seconds).catch(() => api.mediaCommand('refresh'));
  tickMedia();
});

for (const command of ['prev', 'toggle', 'next']) $(command).addEventListener('click', () => api.mediaCommand(command));

// ---------- Gmail ----------

function mailItem(m) {
  const li = document.createElement('li');
  const span = (cls, value) => {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = value;
    return el;
  };
  const sender = m.from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || m.from;
  const line = span('line', '');
  const who = document.createElement('b');
  who.textContent = sender;
  line.append(who, ` · ${m.subject}`);
  li.title = `${m.from}\n${m.subject}${m.time ? `\n${timeText(m.time)}` : ''}`;
  li.append(line);
  if (m.spam) li.append(span('tag spam', 'SPAM'));
  if (m.otp) li.append(span('tag', 'OTP'));
  if (m.time) li.append(span('muted', timeText(m.time)));
  if (m.id) {
    li.dataset.id = m.id;
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    li.addEventListener('click', () => openMail(m.id));
    li.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openMail(m.id)));
  }
  return li;
}

// ---------- Pop-up email ----------
// Isi hanya lewat textContent (tidak ada HTML). Kode asli hanya dari klik "Tampilkan kode", dan dibuang saat ditutup.
let readerId = null;
let readerSeq = 0;

function fillReader(m) {
  $('reader-subject').textContent = m.subject;
  $('reader-subject').title = m.subject;
  $('reader-from').textContent = m.from;
  $('reader-time').textContent = m.time ? new Date(m.time).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  $('reader-body').textContent = m.body;
  $('reader-reveal').hidden = !m.masked;
  $('reader-reveal').textContent = m.revealed ? 'Sembunyikan kode' : 'Tampilkan kode';
  $('reader-reveal').setAttribute('aria-pressed', String(Boolean(m.revealed)));
}

function clearReader() {
  for (const id of ['reader-subject', 'reader-from', 'reader-time', 'reader-body', 'reader-status']) $(id).textContent = '';
  $('reader-reveal').hidden = true;
  $('reader-subject').removeAttribute('title');
}

async function openMail(id, reveal = false) {
  const seq = ++readerSeq;
  readerId = id;
  if (!reveal) clearReader();
  $('mail-reader').hidden = false;
  $('reader-status').textContent = 'Memuat…';
  if (!reveal) await api.reader(true);
  try {
    const m = await api.gmail.read(id, reveal);
    if (seq !== readerSeq || readerId !== id) return;
    fillReader(m);
    $('reader-status').textContent = m.marked ? 'Ditandai dibaca' : '';
    $('reader-body').scrollTop = 0;
    $('reader-close').focus({ preventScroll: true });
  } catch (e) {
    if (seq === readerSeq) $('reader-status').textContent = errorText(e);
  }
}

function closeReader() {
  if ($('mail-reader').hidden) return false;
  readerSeq++;
  readerId = null;
  $('mail-reader').hidden = true;
  clearReader(); // kode yang ditampilkan ikut hilang
  if (mode === 'open') api.reader(false);
  return true;
}

$('reader-close').addEventListener('click', closeReader);
$('reader-reveal').addEventListener('click', () => {
  if (!readerId) return;
  const revealed = $('reader-reveal').getAttribute('aria-pressed') === 'true';
  openMail(readerId, !revealed);
});
$('reader-gmail').addEventListener('click', () => readerId && api.gmail.open(readerId).catch((e) => ($('reader-status').textContent = errorText(e))));

// Tandai semua dibaca: konfirmasi dengan jumlah yang akan ditandai.
let markToken = null;
$('mail-markall').addEventListener('click', async () => {
  $('mail-status').textContent = 'Menghitung…';
  try {
    const { count, token } = await api.gmail.prepareMarkAll();
    if (!count) {
      $('mail-status').textContent = 'Tidak ada email belum dibaca di Kotak Masuk';
      return;
    }
    markToken = token;
    $('confirm-text').textContent = `Tandai ${count} email sebagai dibaca?`;
    $('mail-status').textContent = '';
    $('mail-confirm').hidden = false;
    $('confirm-no').focus({ preventScroll: true });
  } catch (e) {
    $('mail-status').textContent = errorText(e);
  }
});
function closeConfirm() {
  if ($('mail-confirm').hidden) return false;
  $('mail-confirm').hidden = true;
  markToken = null;
  return true;
}
$('confirm-no').addEventListener('click', closeConfirm);
$('confirm-yes').addEventListener('click', async () => {
  const token = markToken;
  closeConfirm();
  $('mail-status').textContent = 'Menandai…';
  try {
    const { marked } = await api.gmail.markAll(token);
    $('mail-status').textContent = `${marked} email ditandai dibaca`;
  } catch (e) {
    $('mail-status').textContent = errorText(e);
  }
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && (closeConfirm() || closeReader()));

let markReadBusy = false;
let lastGmail = null;
function onGmail(g) {
  lastGmail = g;
  const s = g.summary;
  const mark = g.markRead || {};
  const spam = s ? s.spamOtpCount : 0;
  const count = s ? s.count + spam : 0; // badge tab = percakapan INBOX + OTP dari Spam
  $('mail-count').textContent = !g.connected
    ? 'Gmail belum terhubung'
    : s ? `${s.count} belum dibaca${spam ? ` · +${spam} OTP dari Spam` : ''}` : 'Memeriksa…';
  $('mail-count').title = $('mail-count').textContent;
  $('mail-sub').textContent = !g.connected
    ? 'Buka ⚙ untuk memasukkan Client ID dan menghubungkan.'
    : mark.enabled && !mark.granted
      ? 'Izin "Tandai dibaca" tidak ada; Gmail hanya dibaca. Nyalakan lagi di ⚙.'
      : s ? `${s.otpCount} OTP · diperiksa ${timeText(s.checked)}` : '';
  // Opt-in: tombol hanya ada bila "Tandai dibaca" aktif (dinyalakan dan izinnya diberikan).
  $('mail-markall').hidden = !(g.connected && mark.active);
  $('gmail-markread').checked = Boolean(g.connected && mark.active);
  $('gmail-markread').disabled = !g.connected || markReadBusy;
  $('gmail-mark-open').checked = mark.onOpen !== false;
  $('gmail-mark-open').disabled = !(g.connected && mark.active);
  $('mail-error').hidden = !g.error;
  $('mail-error').textContent = g.error || '';
  $('mail-list').replaceChildren(...(s ? s.items.map(mailItem) : []));
  for (const id of ['tab-mail']) {
    $(id).hidden = !count;
    $(id).textContent = count > 99 ? '99+' : String(count);
  }
  const tab = document.querySelector('nav [data-view="mail"]');
  tab.title = count ? `Gmail, ${count} belum dibaca` : 'Gmail';
  tab.setAttribute('aria-label', tab.title);
  $('mail-refresh').disabled = !g.connected || g.busy;
  if (document.activeElement !== $('client-id')) $('client-id').value = g.clientId;
  $('client-secret').placeholder = g.hasSecret ? 'tersimpan (isi untuk mengganti)' : '';
  $('gmail-login').disabled = !g.clientId;
  $('gmail-logout').disabled = !g.connected && !g.clientId;
  $('gmail-login').textContent = g.connected ? 'Hubungkan ulang' : 'Hubungkan';
}

const errorText = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');

async function gmailAction(label, action) {
  $('gmail-status').textContent = label;
  try {
    $('gmail-status').textContent = await action();
  } catch (e) {
    $('gmail-status').textContent = errorText(e);
  }
}

$('gmail-form').addEventListener('submit', (e) => {
  e.preventDefault();
  gmailAction('Menyimpan…', async () => {
    await api.gmail.setClient($('client-id').value, $('client-secret').value);
    $('client-secret').value = '';
    return 'Tersimpan';
  });
});
$('gmail-login').addEventListener('click', () => gmailAction('Selesaikan login di browser (maks. 2 menit)…', async () => {
  await api.gmail.login();
  return 'Terhubung';
}));
$('gmail-logout').addEventListener('click', () => gmailAction('Memutuskan…', async () => {
  const { revoked } = await api.gmail.logout();
  $('client-id').value = '';
  return revoked ? 'Sudah keluar; data Gmail dihapus' : 'Token lokal dihapus, tetapi pencabutan di Google gagal. Cabut di myaccount.google.com/permissions.';
}));
$('mail-refresh').addEventListener('click', () => api.gmail.refresh());

// "Tandai dibaca" (opt-in): mencentang meminta izin gmail.modify di browser; ditolak = tetap mati.
$('gmail-markread').addEventListener('change', async () => {
  const on = $('gmail-markread').checked;
  markReadBusy = true;
  $('gmail-markread').disabled = true;
  $('markread-status').textContent = on ? 'Berikan izin di browser (maks. 2 menit)…' : '';
  try {
    if (on) {
      const { granted } = await api.gmail.enableMarkRead();
      $('markread-status').textContent = granted ? 'Tandai dibaca aktif.' : 'Izin "Tandai dibaca" tidak diberikan. Gmail tetap hanya dibaca.';
    } else {
      await api.gmail.disableMarkRead();
      $('markread-status').textContent = 'Tandai dibaca mati. Izin di Google tetap ada sampai Anda Keluar dari Gmail.';
    }
  } catch (e) {
    $('markread-status').textContent = errorText(e);
  } finally {
    markReadBusy = false;
    if (lastGmail) onGmail(lastGmail);
  }
});
$('gmail-mark-open').addEventListener('change', () => api.gmail.setMarkOnOpen($('gmail-mark-open').checked).catch((e) => ($('markread-status').textContent = errorText(e))));
$('mail-open').addEventListener('click', () => api.gmail.open());

// ---------- Pengaturan ----------

const ADZAN_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

function fillSettings(s) {
  $('adzan-enabled').checked = s.adzan.enabled;
  for (const key of ADZAN_KEYS) $(`adzan-p-${key}`).checked = s.adzan.prayers[key];
  $('adzan-volume').value = s.adzan.volume;
  $('adzan-volume-out').textContent = `${s.adzan.volume}%`;
  $('adzan-quiet').checked = s.adzan.quietFullscreen;
  $('adzan-custom-name').textContent = s.adzan.custom ? `Suara: ${s.adzan.custom}` : 'Suara: bawaan (Masjidil Haram)';
  $('adzan-reset').hidden = !s.adzan.custom;
  $('consent').hidden = !s.needsConsent;
  $('loc-mode').value = s.locationMode;
  $('loc-city').value = s.manual.city;
  $('loc-lat').value = s.manual.lat;
  $('loc-lon').value = s.manual.lon;
  $('city-preset').value = CITIES.some(([n]) => n === s.manual.city) ? s.manual.city : '';
  $('ihtiyat').checked = s.ihtiyat;
  $('notifications').checked = s.notifications;
  $('autostart').checked = s.autostart;
  $('collapse-max').checked = s.collapseMaximized;
}

$('city-preset').append(new Option('Lainnya', ''), ...CITIES.map(([name]) => new Option(name, name)));
$('city-preset').addEventListener('change', () => {
  const found = CITIES.find(([n]) => n === $('city-preset').value);
  if (!found) return;
  [$('loc-city').value, $('loc-lat').value, $('loc-lon').value] = found;
  $('loc-mode').value = 'manual';
});

$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    fillSettings(await api.saveSettings({
      locationMode: $('loc-mode').value,
      manual: { city: $('loc-city').value, lat: Number($('loc-lat').value), lon: Number($('loc-lon').value) },
      ihtiyat: $('ihtiyat').checked,
      notifications: $('notifications').checked,
      autostart: $('autostart').checked,
      collapseMaximized: $('collapse-max').checked,
      adzanEnabled: $('adzan-enabled').checked,
      adzanPrayers: Object.fromEntries(ADZAN_KEYS.map((key) => [key, $(`adzan-p-${key}`).checked])),
      adzanVolume: Number($('adzan-volume').value),
      adzanQuietFullscreen: $('adzan-quiet').checked
    }));
    $('settings-status').textContent = 'Tersimpan';
  } catch (err) {
    $('settings-status').textContent = errorText(err);
  }
});
$('loc-forget').addEventListener('click', async () => {
  fillSettings(await api.forgetLocation());
  $('settings-status').textContent = 'Lokasi dihapus; deteksi IP dimatikan.';
});

async function answerConsent(allow) {
  fillSettings(await api.locationConsent(allow));
  showView(allow ? 'prayer' : 'settings');
  if (!allow) $('city-preset').focus();
}
$('consent-allow').addEventListener('click', () => answerConsent(true));
$('consent-manual').addEventListener('click', () => answerConsent(false));

// ---------- Adzan ----------

// Pemutaran di renderer: halaman ini selalu hidup walau jendela tersembunyi. Proses utama hanya
// memutuskan kapan (jadwal, setelan, debounce) dan mengirim perintah ber-id urut.
const audio = new Audio();
let adzanTimer;
let lastAdzanId = 0;

// Teks status "Memutar…" di Pengaturan hanya berlaku selama adzan berbunyi.
function clearPlayingStatus() {
  if ($('adzan-status').dataset.playing) {
    $('adzan-status').textContent = '';
    delete $('adzan-status').dataset.playing;
  }
}

function stopAdzan() {
  clearTimeout(adzanTimer);
  if (!audio.getAttribute('src')) return clearPlayingStatus();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  delete document.body.dataset.adzan;
  $('pill').removeAttribute('title');
  clearPlayingStatus(); // Esc, hover, klik, selesai sendiri, atau waktu tes habis
}

async function playAdzan(cmd) {
  if (!cmd || cmd.id <= lastAdzanId || !/^app:\/\/notch\//.test(cmd.src)) return;
  lastAdzanId = cmd.id;
  stopAdzan();
  $('adzan-status').textContent = '';
  audio.src = cmd.src;
  audio.volume = Math.min(1, Math.max(0, cmd.volume / 100));
  try {
    await audio.play();
    if (lastAdzanId !== cmd.id) return;
    document.body.dataset.adzan = 'playing';
    $('pill').title = 'Hentikan adzan';
    if (cmd.seconds) adzanTimer = setTimeout(stopAdzan, cmd.seconds * 1000);
  } catch {
    if (lastAdzanId !== cmd.id) return;
    stopAdzan();
    $('adzan-status').textContent = 'Adzan tidak bisa diputar';
  }
}

audio.addEventListener('ended', stopAdzan);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  stopAdzan();
  $('adzan-status').textContent = 'Berkas adzan tidak bisa dibaca';
});
// Hover atau klik pill dan tombol Esc menghentikan adzan.
// Pill yang membesar/mengecil karena pemberitahuan bisa memicu pointerenter palsu di bawah kursor yang diam:
// jeda singkat, supaya hanya kursor yang benar-benar masuk yang menghentikan adzan.
$('pill').addEventListener('pointerenter', () => performance.now() >= hoverQuietUntil && stopAdzan());
$('pill').addEventListener('click', stopAdzan);
document.addEventListener('keydown', (e) => e.key === 'Escape' && stopAdzan());

$('adzan-volume').addEventListener('input', () => ($('adzan-volume-out').textContent = `${$('adzan-volume').value}%`));
$('adzan-test').addEventListener('click', async () => {
  try {
    await api.adzan.test(Number($('adzan-volume').value));
    // Hanya bila memang sedang berbunyi (bisa saja sudah dihentikan sebelum jawaban tiba).
    if (audio.getAttribute('src')) {
      $('adzan-status').textContent = 'Memutar 10 detik. Esc menghentikan.';
      $('adzan-status').dataset.playing = '1';
    }
  } catch (e) {
    $('adzan-status').textContent = errorText(e);
  }
});
$('adzan-choose').addEventListener('click', async () => {
  try {
    const next = await api.adzan.choose();
    if (!next) return;
    fillSettings(next);
    $('adzan-status').textContent = 'Suara adzan diganti';
  } catch (e) {
    $('adzan-status').textContent = errorText(e);
  }
});
$('adzan-reset').addEventListener('click', async () => {
  fillSettings(await api.adzan.reset());
  $('adzan-status').textContent = 'Memakai suara bawaan';
});

// ---------- Keutuhan instalasi ----------

// Peringatan tetap di Pengaturan (pemberitahuan di notch hanya sebentar). Semua teks lewat textContent.
function onSecurity(s) {
  if (!s) return;
  const lines = [];
  if (s.aclWritable) {
    lines.push(`Folder aplikasi bisa diubah akun lain (${s.aclNames.join(', ')}): ${s.installDir}. ` +
      'Pasang ulang ke lokasi bawaan, atau minta admin memperketat izin folder ini.');
  }
  if (s.helperTampered) lines.push('Panel musik dimatikan: MediaHelper.ps1 tidak cocok dengan build. Pasang ulang aplikasi.');
  $('security-warn').textContent = lines.join(' ');
  $('security-warn').hidden = lines.length === 0;
}

// ---------- Mulai ----------

(async () => {
  api.onWindow(onWindow);
  api.onPrayer(onPrayer);
  api.onMedia(onMedia);
  api.onGmail(onGmail);
  api.onAdzan(playAdzan);
  api.onSecurity(onSecurity);
  const state = await api.init();
  onSecurity(state.security);
  onWindow(state.window);
  onPrayer(state.prayer);
  onMedia(state.media);
  onGmail(state.gmail);
  playAdzan(state.adzan);
  fillSettings(state.settings);
  notes = await api.notes.list();
  await openNote(notes[0] ? notes[0].id : null);
  // Selaras dengan pergantian detik: satu pembaruan per detik.
  (function tick() {
    tickPrayer(false);
    if (mode === 'open') tickMedia();
    setTimeout(tick, 1005 - (Date.now() % 1000));
  })();
})();
