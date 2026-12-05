'use strict';
// Kapan notch melebar menjadi panel dan kembali menjadi pill.
// Murni logika: waktu dan posisi kursor diberikan dari luar.
const SHOW_DELAY = 150;
const HIDE_DELAY = 400;
const TRIGGER = { width: 188, height: 3 };

const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

// Zona pemicu di tepi atas-tengah area kerja (satuan DIP, jadi mengikuti skala layar).
function triggerZone(workArea) {
  return { x: Math.round(workArea.x + (workArea.width - TRIGGER.width) / 2), y: workArea.y, ...TRIGGER };
}

function createAutohide({ showDelay = SHOW_DELAY, hideDelay = HIDE_DELAY } = {}) {
  let enterAt = null;
  let leaveAt = null;
  let armed = true;
  return {
    // Buang hitungan jeda yang sedang berjalan (mode berubah).
    reset() {
      enterAt = leaveAt = null;
    },
    // Setelah ditutup paksa (tombol ✕), kursor harus keluar dulu sebelum bisa membuka lagi.
    disarm() {
      armed = false;
      enterAt = null;
    },
    // mode: 'pill' | 'open' | 'hidden'. Mengembalikan mode baru, atau null bila tidak berubah.
    // hidden = layar penuh (atau disembunyikan pengguna): pill pun tidak tampil.
    step({ now, mode, inZone, inWindow, hold, pinned, hidden }) {
      if (hidden) {
        enterAt = leaveAt = null;
        return mode === 'hidden' ? null : 'hidden';
      }
      if (mode === 'hidden') {
        enterAt = leaveAt = null;
        return 'pill';
      }
      const over = inZone || inWindow;
      if (!over) armed = true;
      if (mode === 'pill') {
        leaveAt = null;
        if (pinned) return 'open';
        if (!armed || !over) {
          enterAt = null;
          return null;
        }
        enterAt ??= now;
        if (now - enterAt < showDelay) return null;
        enterAt = null;
        return 'open';
      }
      enterAt = null;
      if (hold || over) {
        leaveAt = null;
        return null;
      }
      leaveAt ??= now;
      if (now - leaveAt < hideDelay) return null;
      leaveAt = null;
      return 'pill';
    }
  };
}

module.exports = { createAutohide, triggerZone, inside, SHOW_DELAY, HIDE_DELAY };
