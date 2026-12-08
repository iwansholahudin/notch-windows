'use strict';
// Penyimpanan lokal di %APPDATA%\NotchWindows. Catatan dan secret dienkripsi DPAPI
// lewat objek `crypto` (safeStorage Electron).
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DEFAULTS: ADZAN_DEFAULTS, normalizePrayers } = require('./adzan');

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// File terenkripsi berisi JSON. Menolak menyimpan kalau enkripsi tidak tersedia.
function encryptedFile(file, crypto) {
  return {
    read(fallback) {
      if (!fs.existsSync(file)) return fallback;
      try {
        return JSON.parse(crypto.decryptString(fs.readFileSync(file)));
      } catch {
        // Simpan salinan file yang rusak supaya tidak tertimpa.
        fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`);
        return fallback;
      }
    },
    write(value) {
      if (!crypto.isEncryptionAvailable()) throw new Error('Enkripsi Windows (DPAPI) tidak tersedia');
      writeAtomic(file, crypto.encryptString(JSON.stringify(value)));
    },
    remove() {
      fs.rmSync(file, { force: true });
    }
  };
}

const DEFAULT_SETTINGS = {
  locationMode: 'auto',
  manual: { city: 'Jakarta', lat: -6.2, lon: 106.82 },
  detected: null,
  ipConsent: null,
  ihtiyat: true,
  notifications: true,
  autostart: false,
  collapseMaximized: true, // pill pipih yang ditembus klik saat jendela aktif maximized / menyentuh tepi atas
  gmailMarkRead: false, // "Tandai dibaca" opt-in: butuh izin gmail.modify (diminta saat dinyalakan)
  gmailMarkOnOpen: true, // bila "Tandai dibaca" aktif: membuka email di notch menandainya dibaca
  ...ADZAN_DEFAULTS
};

// Pengaturan memuat lokasi, jadi ikut dienkripsi.
function settingsStore(file, crypto) {
  const store = encryptedFile(file, crypto);
  const load = () => {
    const merged = { ...DEFAULT_SETTINGS, ...store.read({}) };
    if (typeof merged.adzanEnabled !== 'boolean') merged.adzanEnabled = true;
    merged.adzanPrayers = normalizePrayers(merged.adzanPrayers); // salinan baru: bawaan tidak ikut berubah
    return merged;
  };
  let data = load();
  return {
    get: () => data,
    set(patch) {
      data = { ...data, ...patch };
      store.write(data);
      return data;
    }
  };
}

// Pindahkan settings.json (teks biasa, versi lama) ke penyimpanan terenkripsi, lalu hapus.
// Bila penyimpanan terenkripsi sudah ada, isinya yang lebih baru dan file lama cukup dihapus.
function migrateSettings(oldFile, newFile, settings) {
  if (!fs.existsSync(oldFile)) return false;
  if (!fs.existsSync(newFile)) {
    let old = {};
    try {
      old = JSON.parse(fs.readFileSync(oldFile, 'utf8')) || {};
    } catch {
      // rusak: tidak ada yang bisa dipindahkan, tetapi tetap dihapus
    }
    const patch = {};
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
      const value = old[key];
      const nullable = fallback === null && typeof value !== 'undefined';
      if (nullable || (value !== null && typeof value === typeof fallback)) patch[key] = value;
    }
    settings.set(patch); // melempar bila enkripsi gagal: file lama tidak dihapus
  }
  // Timpa dulu sebelum dihapus (upaya terbaik; SSD tidak menjamin).
  fs.writeFileSync(oldFile, Buffer.alloc(fs.statSync(oldFile).size));
  fs.rmSync(oldFile, { force: true });
  fs.rmSync(`${oldFile}.tmp`, { force: true });
  return true;
}

const MAX_NOTE = 20000;

function notesStore(file, crypto) {
  const store = encryptedFile(file, crypto);
  const clean = (text) => {
    if (typeof text !== 'string' || text.length > MAX_NOTE) throw new Error('Isi catatan tidak valid');
    return text;
  };
  const list = () => store.read([]);
  return {
    list,
    add(text) {
      const note = { id: randomUUID(), text: clean(text), updated: Date.now() };
      store.write([note, ...list()]);
      return note;
    },
    update(id, text) {
      const notes = list();
      const note = notes.find((n) => n.id === id);
      if (!note) throw new Error('Catatan tidak ditemukan');
      Object.assign(note, { text: clean(text), updated: Date.now() });
      store.write(notes);
      return note;
    },
    remove(id) {
      store.write(list().filter((n) => n.id !== id));
    }
  };
}

module.exports = { writeAtomic, encryptedFile, settingsStore, migrateSettings, notesStore, DEFAULT_SETTINGS };
