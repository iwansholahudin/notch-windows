'use strict';
// Skema app:// untuk halaman renderer. Fuse grantFileProtocolExtraPrivileges dimatikan, dan tanpa
// fuse itu halaman file:// di dalam app.asar tidak bisa dimuat. Hanya folder UI dan aset yang dilayani.
const path = require('node:path');
const fs = require('node:fs/promises');

const SCHEME = 'app';
const PAGE_URL = 'app://notch/src/renderer/index.html';
const FOLDERS = ['src/renderer/', 'assets/'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

// Path berkas untuk URL app://notch/..., atau null bila di luar yang diizinkan.
function resolveAppPath(url, root) {
  let parsed;
  let pathname;
  try {
    parsed = new URL(url);
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${SCHEME}:` || parsed.host !== 'notch' || /[\0\\:]/.test(pathname)) return null;
  const file = path.resolve(root, `.${pathname}`);
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (!FOLDERS.some((folder) => relative.startsWith(folder)) || !TYPES[path.extname(file).toLowerCase()]) return null;
  return file;
}

async function serve(request, root) {
  const file = request.method === 'GET' ? resolveAppPath(request.url, root) : null;
  if (!file) return new Response('Tidak ditemukan', { status: 404 });
  try {
    return new Response(await fs.readFile(file), {
      headers: { 'content-type': TYPES[path.extname(file).toLowerCase()], 'x-content-type-options': 'nosniff' }
    });
  } catch {
    return new Response('Tidak ditemukan', { status: 404 });
  }
}

module.exports = { SCHEME, PAGE_URL, resolveAppPath, serve };
