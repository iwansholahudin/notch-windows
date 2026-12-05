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
      return money || isDateLike(code) || REFERENCE_BEFORE.test(all.slice(0, offset)) ? code : '••••';
    })
    // Huruf dan angka berselang (AB12CD); kata berekor angka seperti HEMAT50 dibiarkan.
    .replace(/\b(?=[A-Z0-9]*\d[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}\b/g, '••••');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function stripHtml(html) {
  return html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|td|li|h[1-6]|table)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, name) => ENTITIES[name.toLowerCase()])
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
