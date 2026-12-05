'use strict';
// Deteksi email OTP/kode verifikasi: kata kunci DAN sesuatu yang berbentuk kode.
// Kode tidak pernah disimpan; hasilnya hanya true/false.

const KEYWORD = /\b(code|kode|verifikasi|verification|verify|otp|one[\s-]?time|passcode|pin|kode\s+akses|kode\s+keamanan|sandi\s+sekali\s+pakai)\b/i;

// Angka 4-8 digit, 3+3, atau berpasangan (12 34 56).
const DIGITS = /(?<![\w.,/:-]|\d )(?:\d{4,8}|\d{3}[ -]\d{3}|\d{2}(?: \d{2}){2,3})(?![\w/:-]|[.,]\d| \d)/g;
// Berawalan huruf, mis. G-987654.
const PREFIXED = /(?<![\w-])[A-Z]{1,3}-\d{4,8}(?![\w-])/g;
// Huruf besar bercampur angka (AB12CD): hanya bila langsung disebut sebagai kodenya.
const ALNUM = /\b(?:[Kk]ode|KODE|[Cc]ode|CODE|OTP|PIN|[Pp]in|[Pp]asscode)(?:\s+(?:[Vv]erifikasi|[Vv]erification|[Ss]ecurity|OTP|[Aa]nda|[Kk]amu|is|adalah|ialah))*\s*[:=]?\s*(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}(?![\w-])/g;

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

// Apa pun yang akan disamarkan penuh: 4+ digit atau huruf besar bercampur angka.
const ANY_CODE = /\d(?:[ -]?\d){3,}|\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}\b/;

// Kata kunci di subjek, pengirim, atau cuplikan: kode berbentuk apa pun dihitung, tanpa pengecualian
// tahun, tanggal, atau nominal (N10). Kata kunci hanya di isi email: pengecualian itu tetap berlaku.
function isOtp(subject = '', body = '', from = '', snippet = '') {
  const head = `${subject}\n${from}\n${snippet}`;
  const text = `${head}\n${body}`.slice(0, 20000);
  if (KEYWORD.test(head)) return ANY_CODE.test(text) || text.search(STYLED) >= 0;
  if (!KEYWORD.test(text)) return false;
  if ([DIGITS, PREFIXED].some((pattern) => [...text.matchAll(pattern)].some((m) => looksLikeCode(text, m)))) return true;
  return [...text.matchAll(ALNUM)].length > 0;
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
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, name) => ENTITIES[name.toLowerCase()])
    .replace(/\s+/g, ' ');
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
