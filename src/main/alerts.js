'use strict';
// Pemberitahuan di notch (pengganti toast Windows). Murni logika: waktu dan kursor diberikan dari luar.
// Satu pemberitahuan tampil pada satu waktu, sisanya antre. Saat layar penuh (atau panel terbuka)
// pemberitahuan disimpan dan baru tampil setelah pill terlihat lagi.
const DURATION = 5000; // lama tampil (4-6 detik)
const HOVER_HOLD = 1500; // selagi kursor di atasnya, tampil sekurangnya segini lagi
const TABS = ['prayer', 'mail', 'music', 'settings'];
const TEXT_MAX = 60;

function createAlerts({ duration = DURATION, holdMs = HOVER_HOLD } = {}) {
  let queue = [];
  let current = null;
  let until = 0;
  let nextId = 0;
  const expired = (item, now) => item.expires !== null && now >= item.expires;

  return {
    // item: { key, kind, text, tab, ttl? } ; ttl (ms) = batas usia sebelum tampil; lewat itu dibuang diam-diam.
    // Kunci yang sama dan masih mengantre diganti isinya (hitungan email digabung), tidak ditumpuk.
    push(item, now) {
      if (!item || typeof item.text !== 'string' || !item.text || !TABS.includes(item.tab)) return false;
      const entry = {
        key: String(item.key || item.kind),
        kind: String(item.kind),
        text: item.text.slice(0, TEXT_MAX),
        tab: item.tab,
        expires: item.ttl ? now + item.ttl : null
      };
      const at = queue.findIndex((q) => q.key === entry.key);
      if (at >= 0) queue[at] = { ...entry, id: queue[at].id };
      else queue.push({ ...entry, id: ++nextId });
      return true;
    },
    // blocked: pill tidak terlihat (layar penuh, disembunyikan, atau panel terbuka).
    // Mengembalikan { current, changed }.
    step({ now, hover = false, blocked = false }) {
      let changed = false;
      queue = queue.filter((q) => !expired(q, now));
      if (blocked) {
        if (current) {
          queue.unshift(current); // yang sedang tampil tidak hilang: tampil lagi nanti
          current = null;
          changed = true;
        }
        return { current, changed };
      }
      if (current) {
        if (hover) until = Math.max(until, now + holdMs);
        if (now >= until) {
          current = null;
          changed = true;
        }
      }
      if (!current && queue.length) {
        current = queue.shift();
        until = now + duration;
        changed = true;
      }
      return { current, changed };
    },
    // Tab terkait sudah dibuka: pemberitahuannya (tampil maupun antre) dibuang.
    seen(tab) {
      queue = queue.filter((q) => q.tab !== tab);
      if (current && current.tab === tab) {
        current = null;
        return true;
      }
      return false;
    },
    dismiss() {
      const had = current !== null;
      current = null;
      return had;
    },
    get current() {
      return current;
    },
    get pending() {
      return queue.length;
    },
    clear() {
      queue = [];
      current = null;
    }
  };
}

// Penanda yang bertahan sampai tabnya dibuka: jumlah email baru, OTP baru, atau Gmail perlu dihubungkan ulang.
function createBadge() {
  const state = { mail: 0, otp: false, reauth: false };
  return {
    add({ newMail = 0, newOtp = false, reauth = false }) {
      state.mail = Math.min(999, state.mail + Math.max(0, newMail));
      state.otp = state.otp || newOtp;
      state.reauth = state.reauth || reauth;
    },
    // Pembukaan tab 'mail' menghapus email dan OTP; tab 'settings' (tempat menghubungkan ulang) menghapus tanda '!'.
    seen(tab) {
      if (tab === 'mail') {
        state.mail = 0;
        state.otp = false;
      }
      if (tab === 'settings') state.reauth = false;
    },
    clearReauth() {
      state.reauth = false;
    },
    clear() {
      state.mail = 0;
      state.otp = false;
      state.reauth = false;
    },
    get mail() {
      return state.mail;
    },
    // Teks lencana di pill; kosong = tidak ada. Tidak pernah memuat kode OTP atau isi email.
    get text() {
      if (state.reauth) return '!';
      if (state.mail > 0) return state.mail > 99 ? '99+' : String(state.mail);
      return state.otp ? '•' : '';
    }
  };
}

// Bandingkan ringkasan Gmail dengan pemeriksaan sebelumnya. prev = null berarti pemeriksaan pertama:
// hanya jadi patokan, tidak memunculkan apa pun. Hanya id yang dipakai, tidak ada kode, pengirim, atau subjek.
function mailEvents(prev, next) {
  const inbox = new Set(next.inboxIds);
  const otp = new Set(next.otpIds);
  if (!prev) return { newMail: 0, newOtp: false, baseline: { inbox, otp } };
  const freshOtp = [...otp].filter((id) => !prev.otp.has(id));
  const freshMail = [...inbox].filter((id) => !prev.inbox.has(id) && !otp.has(id));
  return { newMail: freshMail.length, newOtp: freshOtp.length > 0, baseline: { inbox, otp } };
}

const mailText = (n) => `${n} email baru`;

module.exports = { createAlerts, createBadge, mailEvents, mailText, DURATION, HOVER_HOLD, TABS };
