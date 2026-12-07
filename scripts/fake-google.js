'use strict';
// Google tiruan untuk uji (token OAuth + Gmail API), hanya di 127.0.0.1. DATA CONTOH, bukan email asli.
// Aplikasi mode dev memakainya lewat NOTCH_TEST_GOOGLE (build rilis mengabaikannya).
const http = require('node:http');

const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
const MODIFY = 'https://www.googleapis.com/auth/gmail.modify';
const READONLY = 'https://www.googleapis.com/auth/gmail.readonly';

function sampleMessages() {
  const now = Date.now();
  return [
    {
      id: 'm-html', labelIds: ['INBOX', 'UNREAD'], internalDate: String(now - 60000), snippet: 'Jadwal rapat minggu depan',
      headers: { From: 'Tim Contoh <tim@contoh.test>', Subject: 'Jadwal rapat' },
      parts: [{ mimeType: 'text/html', data: '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><p>Halo <b>Budi</b>,</p><p>Rapat <a href="https://jahat.test/x">di sini</a> pukul 10.00.</p><img src="https://pelacak.test/pixel.gif"><p>Salam</p></body></html>' }]
    },
    {
      id: 'm-otp', labelIds: ['INBOX', 'UNREAD'], internalDate: String(now - 30000), snippet: 'Kode verifikasi Anda',
      headers: { From: 'Bank Contoh <noreply@bank.test>', Subject: 'Kode verifikasi Anda' },
      parts: [{ mimeType: 'text/plain', data: 'Kode verifikasi Anda adalah 482913. Jangan berikan kode ini kepada siapa pun.' }]
    },
    {
      id: 'm-plain', labelIds: ['INBOX', 'UNREAD'], internalDate: String(now - 90000), snippet: 'Catatan belanja',
      headers: { From: 'Ani <ani@contoh.test>', Subject: 'Catatan belanja' },
      parts: [{ mimeType: 'text/plain', data: 'Beli beras 5 kg tahun 2026.\nTotal Rp 75.000' }, { mimeType: 'text/html', data: '<p>versi HTML tidak dipakai</p>' }]
    },
    {
      id: 'm-read', labelIds: ['INBOX'], internalDate: String(now - 120000), snippet: 'Sudah dibaca',
      headers: { From: 'Lama <lama@contoh.test>', Subject: 'Sudah dibaca' },
      parts: [{ mimeType: 'text/plain', data: 'Email lama.' }]
    }
  ];
}

function payloadOf(m, format) {
  const headers = Object.entries(m.headers).map(([name, value]) => ({ name, value }));
  if (format !== 'full') return { headers };
  return { mimeType: 'multipart/alternative', headers, parts: m.parts.map((p) => ({ mimeType: p.mimeType, body: { data: b64(p.data) } })) };
}

// scope = izin yang "diberikan pengguna" pada login berikutnya (uji persetujuan parsial: ubah state.scope).
function startFakeGoogle({ scope = READONLY, messages = sampleMessages(), email = 'uji.notch@contoh.test' } = {}) {
  const state = { scope, messages, email, calls: [], tokens: new Map(), revoked: false };
  const body = (req) => new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });
  const send = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const text = await body(req);
    state.calls.push({ method: req.method, path: url.pathname, query: url.search, body: text });
    if (url.pathname === '/token') {
      const form = new URLSearchParams(text);
      if (state.revoked) return send(res, 400, { error: 'invalid_grant' });
      const token = `akses-${state.tokens.size + 1}`;
      state.tokens.set(token, state.scope);
      const reply = { access_token: token, expires_in: 3600, scope: state.scope, token_type: 'Bearer' };
      if (form.get('grant_type') === 'authorization_code') reply.refresh_token = 'segar-uji';
      return send(res, 200, reply);
    }
    if (url.pathname === '/revoke') return send(res, 200, {});
    const prefix = '/gmail/v1/users/me';
    if (!url.pathname.startsWith(prefix)) return send(res, 404, {});
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const granted = state.tokens.get(token);
    if (!granted) return send(res, 401, {});
    const route = url.pathname.slice(prefix.length);
    if (route === '/profile') return send(res, 200, { emailAddress: state.email, messagesTotal: state.messages.length });
    if (route === '/labels/INBOX') {
      return send(res, 200, { threadsUnread: state.messages.filter((m) => m.labelIds.includes('INBOX') && m.labelIds.includes('UNREAD')).length });
    }
    if (route === '/messages' && req.method === 'GET') {
      const labels = url.searchParams.getAll('labelIds');
      const list = state.messages.filter((m) => labels.every((l) => m.labelIds.includes(l)));
      return send(res, 200, { messages: list.map((m) => ({ id: m.id })) });
    }
    const write = req.method === 'POST';
    if (write && !granted.includes('gmail.modify')) return send(res, 403, { error: { message: 'insufficient scope' } });
    if (route === '/messages/batchModify' && write) {
      const { ids = [], removeLabelIds = [] } = JSON.parse(text || '{}');
      for (const m of state.messages) if (ids.includes(m.id)) m.labelIds = m.labelIds.filter((l) => !removeLabelIds.includes(l));
      res.writeHead(204);
      return res.end();
    }
    const one = /^\/messages\/([\w-]+)(\/modify)?$/.exec(route);
    const m = one && state.messages.find((x) => x.id === one[1]);
    if (!m) return send(res, 404, {});
    if (one[2] && write) {
      const { removeLabelIds = [] } = JSON.parse(text || '{}');
      m.labelIds = m.labelIds.filter((l) => !removeLabelIds.includes(l));
      return send(res, 200, { id: m.id, labelIds: m.labelIds });
    }
    return send(res, 200, { id: m.id, labelIds: m.labelIds, internalDate: m.internalDate, snippet: m.snippet, payload: payloadOf(m, url.searchParams.get('format')) });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    close: () => new Promise((r) => server.close(r))
  })));
}

module.exports = { startFakeGoogle, sampleMessages, MODIFY, READONLY };
