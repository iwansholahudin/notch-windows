'use strict';
// Skema app:// untuk halaman renderer. Fuse grantFileProtocolExtraPrivileges dimatikan, dan tanpa
// fuse itu halaman file:// di dalam app.asar tidak bisa dimuat. Hanya folder UI dan aset yang dilayani,
// ditambah satu berkas suara adzan pilihan pengguna (app://notch/user/adzan.mp3).
const path = require('node:path');
const fs = require('node:fs/promises');

const SCHEME = 'app';
const PAGE_URL = 'app://notch/src/renderer/index.html';
const DEFAULT_ADZAN = 'app://notch/assets/adzan/adzan-makkah.mp3';
const CUSTOM_ADZAN = 'app://notch/user/adzan.mp3';
const CUSTOM_FILE = 'adzan-custom.mp3';
const FOLDERS = ['src/renderer/', 'assets/'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg'
};

function parse(url) {
  try {
    const parsed = new URL(url);
    const pathname = decodeURIComponent(parsed.pathname);
    if (parsed.protocol !== `${SCHEME}:` || parsed.host !== 'notch' || /[\0\\:]/.test(pathname)) return null;
    return pathname;
  } catch {
    return null;
  }
}

// Path berkas untuk URL app://notch/..., atau null bila di luar yang diizinkan.
function resolveAppPath(url, root, userDir) {
  const pathname = parse(url);
  if (pathname === null) return null;
  if (pathname === '/user/adzan.mp3') return userDir ? path.join(userDir, CUSTOM_FILE) : null;
  const file = path.resolve(root, `.${pathname}`);
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (!FOLDERS.some((folder) => relative.startsWith(folder)) || !TYPES[path.extname(file).toLowerCase()]) return null;
  return file;
}

// Bytes a-b dari header Range (satu rentang saja); null bila tidak ada atau tidak valid.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
  let end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  start = Math.max(0, start);
  return start <= end && start < size ? { start, end } : null;
}

async function serve(request, root, userDir) {
  const file = request.method === 'GET' ? resolveAppPath(request.url, root, userDir) : null;
  if (!file) return new Response('Tidak ditemukan', { status: 404 });
  try {
    const data = await fs.readFile(file);
    const headers = { 'content-type': TYPES[path.extname(file).toLowerCase()], 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' };
    const range = parseRange(request.headers.get('range'), data.length);
    // content-length wajib: tanpa itu Chromium menganggap durasi audio tak hingga.
    if (!range) return new Response(data, { headers: { ...headers, 'content-length': String(data.length) } });
    return new Response(data.subarray(range.start, range.end + 1), {
      status: 206,
      headers: { ...headers, 'content-length': String(range.end - range.start + 1), 'content-range': `bytes ${range.start}-${range.end}/${data.length}` }
    });
  } catch {
    return new Response('Tidak ditemukan', { status: 404 });
  }
}

module.exports = { SCHEME, PAGE_URL, DEFAULT_ADZAN, CUSTOM_ADZAN, resolveAppPath, parseRange, serve };
