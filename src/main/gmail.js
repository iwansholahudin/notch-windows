'use strict';
// OAuth desktop (PKCE + loopback) dan ringkasan Gmail. Token hanya ada di main process
// dan di file terenkripsi DPAPI. Tidak ada yang ditulis ke log.
const http = require('node:http');
const { randomBytes, createHash } = require('node:crypto');
const { isOtp, hasKeyword, maskCodes, extractText, stripHtml } = require('./otp');

// Bawaan: hanya gmail.readonly. gmail.modify OPT-IN (N14): baru diminta lewat incremental auth saat pengguna menyalakan
// "Tandai dibaca". Catatan jujur: gmail.modify juga MENGIZINKAN mengirim email (users.messages.send) dan memindahkan
// email ke Sampah (trash); hanya hapus permanen yang tidak. Aplikasi ini hanya memakai users.messages.batchModify dengan
// removeLabelIds ["UNREAD"].
const READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const MODIFY_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const SCOPE = READONLY_SCOPE; // scope login bawaan
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const ENDPOINTS = {
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://gmail.googleapis.com/gmail/v1/users/me'
};
const MESSAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BATCH = 1000; // batas ids per users.messages.batchModify
const LOGIN_TIMEOUT = 2 * 60 * 1000;
// Pencarian sisi Gmail (mencakup isi email) untuk menemukan kandidat OTP tanpa mengunduh semua isi.
const OTP_QUERY = 'code OR "sandi sekali pakai" OR kode OR verifikasi OR verification OR verify OR otp OR "one-time" OR "one time" OR passcode OR "security code" OR pin OR "kode akses" OR "kode keamanan"';

class GmailError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

function page(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close', 'cache-control': 'no-store' });
  res.end(text);
}

// Server loopback sekali pakai di 127.0.0.1; hanya satu callback yang diterima.
function waitForCode(state, openBrowser, buildUrl, timeout = LOGIN_TIMEOUT) {
  return new Promise((resolve, reject) => {
    let done = false;
    let redirectUri;
    const finish = (error, code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      server.close();
      if (error) reject(error);
      else resolve({ code, redirectUri });
    };
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/callback' || done) return page(res, 404, 'Tidak ditemukan');
      if (url.searchParams.get('state') !== state) {
        page(res, 400, 'Login ditolak: state tidak cocok.');
        return finish(new GmailError('State OAuth tidak cocok', 'state'));
      }
      const code = url.searchParams.get('code');
      if (!code) {
        page(res, 400, 'Login dibatalkan.');
        return finish(new GmailError('Login dibatalkan', 'denied'));
      }
      page(res, 200, 'Login berhasil. Tab ini boleh ditutup.');
      finish(null, code);
    });
    const timer = setTimeout(() => finish(new GmailError('Waktu login habis', 'timeout')), timeout);
    server.on('error', (e) => finish(e));
    server.listen(0, '127.0.0.1', async () => {
      redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
      try {
        await openBrowser(buildUrl(redirectUri));
      } catch (e) {
        finish(e);
      }
    });
  });
}

/**
 * @param store { read(fallback), write(value), remove() } terenkripsi, berisi
 *              { clientId, clientSecret, refreshToken }
 */
function createGmail({ store, openBrowser, fetchImpl = fetch, endpoints = ENDPOINTS }) {
  const { token: TOKEN_URL, revoke: REVOKE_URL, api: API } = { ...ENDPOINTS, ...endpoints };
  let access = null; // { token, expires }
  let account = null; // alamat Gmail yang terhubung (hanya di memori), untuk authuser= di tautan Gmail
  const cache = new Map(); // id -> ringkasan tanpa isi email dan tanpa kode

  const saved = () => store.read({});

  async function tokenRequest(body) {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.error === 'invalid_grant') throw new GmailError('Sesi berakhir, hubungkan ulang Gmail', 'reauth');
      if (data.error === 'invalid_client') throw new GmailError('Client ID atau Client Secret salah', 'client');
      throw new GmailError(`Google menolak permintaan token (HTTP ${res.status})`, 'token');
    }
    access = { token: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
    // Catat scope yang benar-benar diberikan (token lama: readonly). Token tidak ikut dicatat di sini.
    const current = saved();
    // Hanya respons refresh: itulah scope token yang tersimpan. Respons login dicatat oleh login() setelah diperiksa.
    if (body.grant_type === 'refresh_token' && typeof data.scope === 'string' && current.refreshToken && current.scope !== data.scope) store.write({ ...current, scope: data.scope });
    return data;
  }

  const credentials = (s) => ({ client_id: s.clientId, ...(s.clientSecret ? { client_secret: s.clientSecret } : {}) });

  // modify=true: incremental auth (include_granted_scopes) untuk menambah gmail.modify. Persetujuan parsial didukung:
  // bila gmail.modify tidak dicentang, token baru tetap hanya-baca dan hasilnya { modify: false }.
  async function login({ modify = false } = {}) {
    const s = saved();
    if (!s.clientId) throw new GmailError('Isi Client ID dulu di Pengaturan', 'client');
    const verifier = randomBytes(48).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const { code, redirectUri } = await waitForCode(state, openBrowser, (uri) => {
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: s.clientId,
        redirect_uri: uri,
        response_type: 'code',
        scope: modify ? `${READONLY_SCOPE} ${MODIFY_SCOPE}` : READONLY_SCOPE,
        include_granted_scopes: 'true',
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent'
      }).toString();
      return url.toString();
    });
    const data = await tokenRequest({
      ...credentials(s),
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code'
    });
    if (!data.refresh_token) throw new GmailError('Google tidak memberi refresh token', 'token');
    const granted = typeof data.scope === 'string' ? data.scope.split(/\s+/) : [READONLY_SCOPE];
    // Izin baca tidak dicentang sama sekali: token baru tidak disimpan, koneksi lama (bila ada) tetap.
    if (!granted.includes(READONLY_SCOPE) && !granted.includes(MODIFY_SCOPE)) {
      access = null;
      throw new GmailError('Izin membaca Gmail tidak diberikan', 'denied');
    }
    store.write({ ...saved(), refreshToken: data.refresh_token, scope: granted.join(' ') });
    cache.clear();
    account = null;
    return { modify: granted.includes(MODIFY_SCOPE) };
  }

  async function logout() {
    const s = saved();
    access = null;
    account = null;
    cache.clear();
    if (!s.refreshToken) {
      store.remove();
      return { revoked: true };
    }
    let revoked = false;
    try {
      const res = await fetchImpl(REVOKE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: s.refreshToken }).toString(),
        signal: AbortSignal.timeout(10000)
      });
      // Hanya invalid_token yang berarti token memang sudah tidak berlaku; galat 400 lain dianggap gagal.
      revoked = res.ok || (res.status === 400 && (await res.json().catch(() => ({}))).error === 'invalid_token');
    } catch {
      revoked = false;
    }
    store.remove(); // hapus gmail.dat (token, Client ID, Client Secret)
    return { revoked };
  }

  async function api(path, { method = 'GET', body } = {}, retried = false) {
    if (!access || Date.now() >= access.expires) {
      const s = saved();
      await tokenRequest({ ...credentials(s), refresh_token: s.refreshToken, grant_type: 'refresh_token' });
    }
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${access.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000)
    });
    if (res.status === 401 && !retried) {
      access = null;
      return api(path, { method, body }, true);
    }
    if (res.status === 403 && method !== 'GET') throw new GmailError('Google menolak menandai dibaca: izin "Tandai dibaca" tidak ada', 'scope');
    if (!res.ok) throw new GmailError(`Gmail API error (HTTP ${res.status})`, res.status === 404 ? 'gone' : 'api');
    if (res.status === 204) return {};
    if (typeof res.text !== 'function') return res.json();
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  }

  async function listIds(label, max, search) {
    const ids = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams([['labelIds', label], ['labelIds', 'UNREAD'], ['maxResults', '100']]);
      if (label === 'SPAM') query.set('includeSpamTrash', 'true');
      if (search) query.set('q', search);
      if (pageToken) query.set('pageToken', pageToken);
      const data = await api(`/messages?${query}`);
      ids.push(...(data.messages || []).map((m) => m.id));
      pageToken = data.nextPageToken;
    } while (pageToken && ids.length < max);
    return ids.slice(0, max);
  }

  async function message(id, candidate) {
    if (cache.has(id)) return cache.get(id);
    const fetchMessage = (query) => api(`/messages/${encodeURIComponent(id)}?${query}`);
    let data;
    let full = null;
    try {
      // Cukup header dan cuplikan dulu; isi lengkap hanya untuk kandidat OTP.
      data = await fetchMessage('format=metadata&metadataHeaders=Subject&metadataHeaders=From');
      const preview = `${(data.payload?.headers || []).map((h) => h.value).join('\n')}\n${data.snippet || ''}`;
      if (candidate || hasKeyword(preview)) full = await fetchMessage('format=full');
    } catch (e) {
      if (e.code === 'gone') return null;
      throw e;
    }
    const headers = (data.payload && data.payload.headers) || [];
    const header = (name) => (headers.find((h) => h.name.toLowerCase() === name) || {}).value || '';
    const subject = header('subject');
    const body = full ? extractText(full.payload) : '';
    const snippet = stripHtml(data.snippet || '');
    const otp = isOtp(subject, body, header('from'), snippet);
    // Penyamaran terpisah dari badge: email berkata kunci di mana pun disamarkan penuh (N10, N12),
    // walau tidak diberi badge OTP.
    const hide = otp || [subject, header('from'), snippet, body].some((t) => hasKeyword(t));
    const summary = {
      from: maskCodes(header('from'), hide).slice(0, 120),
      subject: maskCodes(subject, hide).slice(0, 100) || '(tanpa subjek)',
      time: Number(data.internalDate) || 0,
      otp,
      trash: (data.labelIds || []).includes('TRASH')
    };
    // id ikut ke renderer (untuk membuka email); id Gmail tidak memuat isi.
    cache.set(id, { id, ...summary });
    return cache.get(id);
  }

  async function messages(ids, candidates) {
    const out = [];
    for (let i = 0; i < ids.length; i += 5) {
      out.push(...(await Promise.all(ids.slice(i, i + 5).map((id) => message(id, candidates.has(id))))));
    }
    return out.filter((m) => m && !m.trash);
  }

  // Angka utama = percakapan (thread) belum dibaca di INBOX, seperti Gmail web. Email OTP belum dibaca
  // di SPAM dihitung terpisah. TRASH tidak dihitung.
  async function summary(listSize = 8) {
    const label = await api('/labels/INBOX');
    if (!account) {
      // users.getProfile (boleh dengan gmail.readonly). Hanya alamat yang wajar yang dipakai.
      const email = String((await api('/profile').catch(() => ({}))).emailAddress || '');
      account = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/.test(email) ? email : null;
    }
    const inboxIds = await listIds('INBOX', 30);
    const spamIds = await listIds('SPAM', 300);
    const candidates = new Set([...(await listIds('INBOX', 30, OTP_QUERY)), ...(await listIds('SPAM', 300, OTP_QUERY))]);
    const inbox = await messages(inboxIds, candidates);
    const spamOtp = (await messages(spamIds, candidates)).filter((m) => m.otp).map((m) => ({ ...m, spam: true }));
    const live = new Set([...inboxIds, ...spamIds]);
    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
    const items = [...inbox, ...spamOtp]
      .sort((a, b) => Number(b.otp) - Number(a.otp) || b.time - a.time)
      .slice(0, listSize)
      .map(({ trash, ...item }) => item);
    return {
      // Id saja (tanpa isi/kode), dipakai proses utama untuk mengenali email OTP baru.
      otpIds: [...cache].filter(([, m]) => m.otp && !m.trash).map(([id]) => id),
      inboxIds: inboxIds.filter((id) => !cache.get(id) || !cache.get(id).trash), // juga hanya id, untuk mengenali email baru
      count: label.threadsUnread || 0,
      otpCount: spamOtp.length + inbox.filter((m) => m.otp).length,
      spamOtpCount: spamOtp.length,
      items,
      checked: Date.now()
    };
  }

  const modifyAllowed = (s = saved()) => typeof s.scope === 'string' && s.scope.split(/\s+/).includes(MODIFY_SCOPE);

  // Satu email untuk pop-up: teks polos (text/plain; HTML diubah jadi teks, tanpa gambar dan tautan aktif).
  // Kode OTP disamarkan kecuali reveal=true (klik eksplisit). Tidak ada yang disimpan ke disk atau cache.
  async function read(id, { reveal = false } = {}) {
    if (typeof id !== 'string' || !MESSAGE_ID.test(id)) throw new GmailError('Email tidak valid', 'input');
    const data = await api(`/messages/${encodeURIComponent(id)}?format=full`);
    const headers = (data.payload && data.payload.headers) || [];
    const header = (name) => (headers.find((h) => h.name.toLowerCase() === name) || {}).value || '';
    const from = header('from');
    const subject = header('subject');
    const snippet = stripHtml(data.snippet || '');
    const body = extractText(data.payload).trim();
    const otp = isOtp(subject, body, from, snippet);
    const hide = otp || [subject, from, snippet, body].some((t) => hasKeyword(t));
    const view = (text, max) => (reveal ? text : maskCodes(text, hide)).slice(0, max);
    const masked = [from, subject, body].some((t) => maskCodes(t, hide) !== t);
    return {
      id,
      from: view(from, 200),
      subject: view(subject, 300) || '(tanpa subjek)',
      time: Number(data.internalDate) || 0,
      body: view(body, 20000) || '(isi kosong)',
      otp,
      masked,
      revealed: Boolean(reveal && masked),
      unread: (data.labelIds || []).includes('UNREAD')
    };
  }

  // Id semua email (bukan thread) belum dibaca di INBOX, untuk "Tandai semua dibaca".
  const unreadInboxIds = () => listIds('INBOX', 5000);

  // Hapus label UNREAD lewat users.messages.batchModify (maks. 1000 id per panggilan).
  async function markRead(ids) {
    if (!modifyAllowed()) throw new GmailError('Izin "Tandai dibaca" belum diberikan', 'scope');
    const clean = [...new Set(ids)].filter((id) => typeof id === 'string' && MESSAGE_ID.test(id));
    for (let i = 0; i < clean.length; i += BATCH) {
      await api('/messages/batchModify', { method: 'POST', body: { ids: clean.slice(i, i + BATCH), removeLabelIds: ['UNREAD'] } });
    }
    for (const id of clean) cache.delete(id);
    return clean.length;
  }

  return {
    login,
    logout,
    summary,
    read,
    unreadInboxIds,
    markRead,
    account: () => account,
    status() {
      const s = saved();
      const connected = Boolean(s.refreshToken);
      // modify: izin gmail.modify ada di token (scope tercatat). Token lama tanpa catatan scope = hanya baca.
      return { clientId: s.clientId || '', hasSecret: Boolean(s.clientSecret), connected, modify: connected && modifyAllowed(s) };
    },
    async setClient(clientId, clientSecret) {
      const s = saved();
      if (s.refreshToken && s.clientId !== clientId) await logout();
      const next = { ...saved(), clientId };
      if (clientSecret) next.clientSecret = clientSecret;
      store.write(next);
    }
  };
}

module.exports = { createGmail, waitForCode, GmailError, SCOPE, READONLY_SCOPE, MODIFY_SCOPE, ENDPOINTS };
