'use strict';
// Logika adzan: kapan diputar, validasi pengaturan, dan penyalinan suara pilihan pengguna.
// Pemutaran sendiri dilakukan renderer (selalu hidup, walau jendela tersembunyi).
const fs = require('node:fs');
const path = require('node:path');

const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']; // Terbit tidak diadzankan
const MAX_BYTES = 20 * 1024 * 1024;
const CUSTOM_FILE = 'adzan-custom.mp3';
const TEST_SECONDS = 10;

const DEFAULTS = {
  adzanEnabled: true,
  adzanPrayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
  adzanVolume: 80,
  adzanQuietFullscreen: false,
  adzanCustom: null // nama berkas asli yang dipilih pengguna (hanya untuk tampilan)
};

// Pengaturan yang tersimpan bisa kosong/tidak lengkap (versi lama, berkas rusak): yang belum ada atau bukan
// true/false dianggap aktif, sedangkan pilihan eksplisit pengguna (termasuk mematikan satu waktu) dihormati.
function normalizePrayers(saved) {
  const source = saved && typeof saved === 'object' ? saved : {};
  return Object.fromEntries(PRAYER_KEYS.map((k) => [k, typeof source[k] === 'boolean' ? source[k] : true]));
}

// Ambil dan validasi bagian adzan dari input pengaturan; yang tidak diisi memakai nilai saat ini.
function parseSettings(input, current) {
  const out = {};
  if (input.adzanEnabled !== undefined) {
    if (typeof input.adzanEnabled !== 'boolean') throw new Error('Setelan adzan tidak valid');
    out.adzanEnabled = input.adzanEnabled;
  }
  if (input.adzanQuietFullscreen !== undefined) {
    if (typeof input.adzanQuietFullscreen !== 'boolean') throw new Error('Setelan adzan tidak valid');
    out.adzanQuietFullscreen = input.adzanQuietFullscreen;
  }
  if (input.adzanVolume !== undefined) {
    const v = input.adzanVolume;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100) throw new Error('Volume harus 0-100');
    out.adzanVolume = v;
  }
  if (input.adzanPrayers !== undefined) {
    const p = input.adzanPrayers;
    if (!p || typeof p !== 'object' || PRAYER_KEYS.some((k) => typeof p[k] !== 'boolean')) throw new Error('Setelan adzan tidak valid');
    out.adzanPrayers = Object.fromEntries(PRAYER_KEYS.map((k) => [k, p[k]]));
  }
  return { ...pick(current), ...out };
}

function pick(s) {
  return {
    adzanEnabled: s.adzanEnabled,
    adzanPrayers: s.adzanPrayers,
    adzanVolume: s.adzanVolume,
    adzanQuietFullscreen: s.adzanQuietFullscreen
  };
}

// Putar atau tidak untuk satu waktu salat. `played` dicatat per waktu salat per hari (key:waktu),
// dan tidak pernah dikosongkan, jadi tidak pernah diputar dua kali.
function plan({ item, settings, fullscreen, played }) {
  const id = `${item.key}:${item.time}`;
  if (played.has(id)) return { play: false, reason: 'sudah' };
  played.add(id);
  if (!PRAYER_KEYS.includes(item.key)) return { play: false, reason: 'bukan waktu salat' };
  if (!settings.adzanEnabled) return { play: false, reason: 'dimatikan' };
  if (!settings.adzanPrayers[item.key]) return { play: false, reason: 'waktu ini dimatikan' };
  if (fullscreen && settings.adzanQuietFullscreen) return { play: false, reason: 'layar penuh' };
  return { play: true, volume: settings.adzanVolume };
}

// MP3 sungguhan diawali tag ID3 atau frame audio (sync 11 bit).
function looksLikeMp3(head) {
  if (head.length < 4) return false;
  if (head.subarray(0, 3).toString('latin1') === 'ID3') return true;
  return head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
}

// Salin berkas pilihan ke folder data aplikasi. Melempar Error berpesan jelas bila tidak valid.
function installCustom(source, dir) {
  if (typeof source !== 'string' || !path.isAbsolute(source)) throw new Error('Berkas tidak valid');
  if (path.extname(source).toLowerCase() !== '.mp3') throw new Error('Hanya berkas .mp3 yang diterima');
  const stat = fs.statSync(source);
  if (!stat.isFile()) throw new Error('Berkas tidak valid');
  if (stat.size === 0) throw new Error('Berkas kosong');
  if (stat.size > MAX_BYTES) throw new Error('Berkas lebih dari 20 MB');
  const data = fs.readFileSync(source);
  if (!looksLikeMp3(data.subarray(0, 4))) throw new Error('Isi berkas bukan MP3');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, CUSTOM_FILE);
  fs.writeFileSync(`${target}.tmp`, data);
  fs.renameSync(`${target}.tmp`, target);
  return path.basename(source).slice(0, 60);
}

module.exports = { PRAYER_KEYS, MAX_BYTES, CUSTOM_FILE, TEST_SECONDS, DEFAULTS, normalizePrayers, parseSettings, plan, installCustom, looksLikeMp3 };
