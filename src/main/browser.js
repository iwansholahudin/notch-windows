'use strict';
// Membuka tautan keluar (Buka Gmail, login OAuth, tautan lain) di Google Chrome bila terpasang,
// selain itu di browser bawaan (shell.openExternal). Hanya https://, diteruskan sebagai SATU argumen
// ke chrome.exe tanpa shell, didahului "--" supaya tidak pernah dibaca sebagai opsi Chrome.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_URL = 4096;
const APP_PATHS = ['HKLM', 'HKCU'].map((hive) => `${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe`);

// Mengembalikan URL yang sudah dinormalisasi, atau melempar Error.
function safeUrl(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_URL) throw new Error('Tautan tidak valid');
  // Spasi, kutip, dan karakter kendali di teks asli ditolak (bukan diperbaiki diam-diam).
  if (/[\s"'`<>\\^{}|\u0000-\u001f\u007f]/.test(value)) throw new Error('Tautan tidak valid');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Tautan tidak valid');
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new Error('Hanya tautan https:// yang dibuka');
  if (!/^https:\/\//i.test(value)) throw new Error('Hanya tautan https:// yang dibuka');
  return url.href;
}

// Lokasi chrome.exe yang wajar: absolut, bernama chrome.exe, dan ada.
function plausibleChrome(file, exists) {
  return typeof file === 'string' && path.isAbsolute(file) && path.basename(file).toLowerCase() === 'chrome.exe' && exists(file);
}

function fileCandidates(env) {
  return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]
    .filter((base) => typeof base === 'string' && base)
    .map((base) => path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
}

// Nilai (Default) App Paths, dibaca lewat reg.exe (tanpa shell).
function readAppPath(key) {
  return new Promise((resolve) => {
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    execFile(reg, ['query', key, '/ve'], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      if (error) return resolve(null);
      const match = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(stdout);
      if (!match) return resolve(null);
      const value = match[1].replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (_, name) => process.env[name] || '');
      resolve(value);
    });
  });
}

// Urutan: Program Files, Program Files (x86), %LOCALAPPDATA%, lalu App Paths (HKLM, HKCU).
async function findChrome({ env = process.env, exists = fs.existsSync, readRegistry = readAppPath } = {}) {
  for (const file of fileCandidates(env)) if (plausibleChrome(file, exists)) return file;
  for (const key of APP_PATHS) {
    const file = await readRegistry(key);
    if (plausibleChrome(file, exists)) return file;
  }
  return null;
}

// Argumen untuk chrome.exe: "--" mengakhiri opsi, URL satu argumen utuh.
const chromeArgs = (url) => ['--', url];

/**
 * openExternal: fallback (shell.openExternal). log: opsional, hanya uji (mencatat, tidak membuka apa pun).
 */
function createBrowser({ openExternal, find = findChrome, spawnImpl = spawn, log = null }) {
  let chrome; // undefined = belum dicari; null = tidak ada
  const locate = async () => {
    if (chrome === undefined) chrome = await find();
    return chrome;
  };
  return {
    locate,
    async open(value) {
      const url = safeUrl(value);
      const exe = await locate();
      if (log) {
        log({ via: exe ? 'chrome' : 'default', exe, args: exe ? chromeArgs(url) : [url] });
        return exe ? 'chrome' : 'default';
      }
      if (exe) {
        const ok = await new Promise((resolve) => {
          try {
            const child = spawnImpl(exe, chromeArgs(url), { detached: true, stdio: 'ignore', shell: false, windowsHide: false });
            child.once('error', () => resolve(false));
            child.once('spawn', () => resolve(true));
            child.unref();
          } catch {
            resolve(false);
          }
        });
        if (ok) return 'chrome';
        chrome = null; // gagal dijalankan: pakai browser bawaan mulai sekarang
      }
      await openExternal(url);
      return 'default';
    }
  };
}

module.exports = { safeUrl, findChrome, fileCandidates, chromeArgs, createBrowser, APP_PATHS };
