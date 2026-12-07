'use strict';
// Deteksi email OTP (badge) dan penyamaran DIPISAH.
// Badge: kode harus berada dekat kata kunci. Penyamaran (maskCodes) tetap ketat untuk email berkata kunci.
// Kode tidak pernah disimpan; hasilnya hanya true/false.

const KEYWORD = /\b(code|kode|verifikasi|verification|verify|otp|one[\s-]?time|passcode|pin|kode\s+akses|kode\s+keamanan|sandi\s+sekali\s+pakai)\b/i;

// Angka 4-8 digit, 3+3, atau berpasangan (12 34 56).
const DIGITS = /(?<![\w.,/-]|\d:|\d )(?:\d{4,8}|\d{3}[ -]\d{3}|\d{2}(?: \d{2}){2,3})(?![\w/-]|:\d|[.,]\d| \d)/g;
// Berawalan huruf, mis. G-987654.
const PREFIXED = /(?<![\w-])[A-Z]{1,3}-\d{4,8}(?![\w-])/g;
// Huruf besar bercampur angka (AB12CD), 5-8 karakter.
const TOKEN = /(?<![\w-])(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}(?![\w-])/g;

// Angka yang diawali kata seperti ini bukan kode OTP.
const NOT_CODE_BEFORE = /(?:(?:promo|coupon|discount|referral|zip|postal|area|product|tracking)\s+code|pesanan|order|invoice|faktur|resi|tagihan|transaksi|referensi|ref|rekening|booking|kode\s+(?:pos|promo|voucher|produk|booking)|promo|voucher|kupon|pelanggan|rp|idr|usd|\$|#)(?:\s*(?:id|no|nomor|number|anda)\b)?\s*[.:#=-]*\s*$/i;
const MONEY_AFTER = /^\s*(?:rupiah|ribu|juta|poin|points|idr|usd)\b/i;
const NOT_CODE_PREFIX = /^(?:INV|ORD|PO|TRX|TX|REF|ID|NO|RP)-/;

function isDateLike(code) {
  return /^(19|20)\d\d$/.test(code) || /^20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(code) || /^(19|20) \d\d(?: \d\d){1,2}$/.test(code);
}

function looksLikeCode(text, match) {
  const before = text.slice(Math.max(0, match.index - 40), match.index);
  const after = text.slice(match.index + match[0].length, match.index + match[0].length + 12);
  return !isDateLike(match[0]) && !NOT_CODE_PREFIX.test(match[0]) && !NOT_CODE_BEFORE.test(before) && !MONEY_AFTER.test(after);
}

const NEAR = 40; // jarak maksimal kata kunci dan kode
const KEYWORDS = new RegExp(KEYWORD.source, 'gi');
const SENTENCE_END = /[.!?](?=\s|\u0001|$)/;
const PROMO = /\b(?:promo|voucher|diskon|discount|kupon|coupon)\b/i;
const PROMO_AFTER = /^\s*(?:promo|voucher|diskon|kupon)\b/i;
// Hanya kata penghubung di antara kata kunci dan angka: angka itu kode, walau mirip tahun atau tanggal.
const DIRECT = /^(?:\s|[:=-]|\b(?:login|log-in|masuk|sign-?in|verifikasi|verification|akses|keamanan|security|otp|pin|anda|kamu|your|is|adalah|ialah)\b)*$/i;

// Dari subjek ke isi (dua "kalimat" berbeda) hanya boleh oleh kata yang menyebut kodenya, bukan "verify".
const NAMES_CODE = /^(?:code|kode.*|otp|pin|passcode|one[\s-]?time|sandi.*)$/i;
const codesIn = (text) => [DIGITS, PREFIXED, TOKEN].flatMap((pattern) => [...text.matchAll(pattern)]);

// Ada kode dalam ~40 karakter sebelum atau sesudah kata kunci, pada kalimat yang sama.
function nearKeyword(text) {
  const codes = codesIn(text);
  const split = text.indexOf('\u0001');
  return [...text.matchAll(KEYWORDS)].some((word) => {
    const start = word.index;
    const end = start + word[0].length;
    // "promo/voucher/diskon ... kode" atau "kode promo": bukan OTP.
    if (PROMO.test(text.slice(Math.max(0, start - 60), start)) || PROMO_AFTER.test(text.slice(end, end + 12))) return false;
    return codes.some((code) => {
      const after = code.index >= end;
      if (!after && code.index + code[0].length > start) return false;
      const crosses = (code.index < split) !== (start < split);
      if (crosses && !(after && NAMES_CODE.test(word[0]))) return false;
      const gap = after ? text.slice(end, code.index) : text.slice(code.index + code[0].length, start);
      if (gap.length > NEAR || SENTENCE_END.test(gap)) return false;
      if (after && DIRECT.test(gap)) return !NOT_CODE_PREFIX.test(code[0]);
      return looksLikeCode(text, code);
    });
  });
}

// Tata letak umum email OTP: kode sendirian di satu baris, dengan kata kunci di subjek atau dua baris sebelumnya.
function codeOnOwnLine(subject, body) {
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.some((line, i) => {
    const [code] = codesIn(line);
    if (!code || code[0] !== line || isDateLike(line) || NOT_CODE_PREFIX.test(line)) return false;
    if (NOT_CODE_BEFORE.test(`${lines[i - 1] || ''} `)) return false;
    return [subject, ...lines.slice(Math.max(0, i - 2), i)].some((t) => KEYWORD.test(t) && !PROMO.test(t));
  });
}

function isOtp(subject = '', body = '', from = '', snippet = '') {
  // \u0001 memisahkan subjek dari isi: tetap boleh berdekatan, tetapi tidak dianggap "tepat setelah".
  const near = [body, snippet].some((rest) => nearKeyword(`${subject}\u0001${rest}`.slice(0, 20000)));
  return near || codeOnOwnLine(subject, body.slice(0, 20000));
}

const hasKeyword = (text = '') => KEYWORD.test(text);

// Penyamaran subjek dan pengirim.
// Email OTP: semua deretan 4+ angka dan kode alfanumerik.
// Email biasa: hanya angka 6-8 digit yang berdiri sendiri (bukan bagian tanggal atau nominal)
// dan kode bergaya OTP (G-123456, ABC-123, AB12CD), supaya tahun, tanggal, nominal, dan jam tetap terbaca.
const STYLED = /(?<![\w-])[A-Z]{1,4}-\d{3,8}(?![\w-])/g;
const STANDALONE = /(?<![A-Za-z0-9_]|\d[.,/:-])(?:\d{6,8}|\d{3}[ -]\d{3})(?![A-Za-z0-9_]|[.,/:-]\d)/g;
const MONEY_BEFORE = /(?:\brp|\bidr|\busd|\$|€|£)\s*\.?\s*$/i;

// Nomor referensi: angka yang langsung didahului penanda ini tetap terbaca di email tanpa kata kunci OTP.
const REFERENCE_BEFORE = /(?:#|\b(?:no\.|nomor|order|pesanan|invoice|resi|tagihan))\s*[:#]?\s*$/i;

function maskCodes(text = '', otp = false) {
  const styled = text.replace(STYLED, '••••');
  if (otp) {
    return styled.replace(/\d(?:[ -]?\d){3,}/g, '••••').replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}\b/g, '••••');
  }
  return styled
    .replace(STANDALONE, (code, offset, all) => {
      const before = all.slice(Math.max(0, offset - 8), offset);
      const money = MONEY_BEFORE.test(before) || MONEY_AFTER.test(all.slice(offset + code.length, offset + code.length + 12));
      return money || isDateLike(code) || REFERENCE_BEFORE.test(all.slice(Math.max(0, offset - 40), offset)) ? code : '••••';
    })
    // Huruf dan angka berselang (AB12CD); kata berekor angka seperti HEMAT50 dibiarkan.
    .replace(/\b(?=[A-Z0-9]*\d[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}\b/g, '••••');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// N15: HTML dari email bisa dibuat jahat supaya regex menjadi kuadratik dan membekukan proses utama.
// Karena itu: dipotong dulu ke 50 KB, blok style/script/head/komentar dibuang dengan indexOf (linear), dan
// pola tag tidak pernah melewati '<' berikutnya ([^<>]).
const MAX_HTML = 50000;
const DROP = [['<style', '</style'], ['<script', '</script'], ['<head', '</head'], ['<!--', '-->']];
const NAME_END = /[\s/>]/;

function dropBlocks(html) {
  const lower = html.toLowerCase();
  // Pembuka berikutnya untuk jenis k mulai dari posisi from; '<style' harus diakhiri batas nama tag (bukan '<styles').
  const find = (k, from) => {
    const open = DROP[k][0];
    let at = lower.indexOf(open, from);
    while (at !== -1 && k !== 3 && at + open.length < lower.length && !NAME_END.test(lower[at + open.length])) at = lower.indexOf(open, at + 1);
    return at;
  };
  const next = DROP.map(() => -2); // -2 = belum dicari, -1 = tidak ada lagi
  let out = '';
  let i = 0;
  while (i < html.length) {
    let pick = -1;
    for (let k = 0; k < DROP.length; k++) {
      if (next[k] !== -1 && next[k] < i) next[k] = find(k, i);
      if (next[k] !== -1 && (pick === -1 || next[k] < next[pick])) pick = k;
    }
    if (pick === -1) {
      out += html.slice(i);
      break;
    }
    const start = next[pick];
    out += `${html.slice(i, start)} `;
    const end = lower.indexOf(DROP[pick][1], start + DROP[pick][0].length);
    if (end === -1) break; // tidak ditutup: sisanya dibuang
    if (pick === 3) i = end + 3;
    else {
      const gt = lower.indexOf('>', end);
      if (gt === -1) break;
      i = gt + 1;
    }
  }
  return out;
}

function stripHtml(html) {
  return dropBlocks(String(html).slice(0, MAX_HTML))
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|td|li|h[1-6]|table)>/gi, '\n')
    // Tag format sebaris tidak memisahkan kata ("<b>Budi</b>," -> "Budi,"); tag lain jadi spasi.
    .replace(/<\/?(?:a|b|i|u|s|em|strong|span|font|small|big|sup|sub|mark|abbr|code|label)\b[^<>]*>/gi, '')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/<[^<>]*$/, '') // tag terpotong di ujung (batas 50 KB)
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, name) => ENTITIES[name.toLowerCase()])
    // Entitas angka (&#39; &#x2019;); karakter kendali dan nilai di luar Unicode dibuang.
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (_, code) => {
      const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
      return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ';
    })
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[ \n]*/g, '\n');
}

// Ambil teks biasa dari payload Gmail (format=full). text/plain diutamakan.
function extractText(payload) {
  const found = { plain: [], html: [] };
  (function walk(part, depth) {
    if (!part || depth > 10) return;
    const data = part.body && part.body.data;
    if (data && !part.filename) {
      const text = Buffer.from(data, 'base64url').toString('utf8').slice(0, 200000);
      if (part.mimeType === 'text/plain') found.plain.push(text);
      else if (part.mimeType === 'text/html') found.html.push(stripHtml(text));
    }
    for (const child of part.parts || []) walk(child, depth + 1);
  })(payload, 0);
  return (found.plain.length ? found.plain : found.html).join('\n').slice(0, 20000);
}

module.exports = { isOtp, hasKeyword, maskCodes, stripHtml, extractText };
