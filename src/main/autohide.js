'use strict';
// Kapan notch melebar menjadi panel dan kembali menjadi pill.
// Murni logika: waktu dan posisi kursor diberikan dari luar.
const SHOW_DELAY = 150;
const HIDE_DELAY = 400;
const TRIGGER = { width: 188, height: 3 };
// Mode ringkas (jendela aktif maximized / menyentuh tepi atas): pill lebih pipih, klik menembusnya,
// dan panel baru terbuka bila kursor DIAM di atasnya, supaya lewat ke tab aplikasi tidak membuka panel.
const COMPACT = { width: 160, height: 22 };
const COMPACT_SHOW_DELAY = 600;
const REST_TOLERANCE = 6; // DIP: getaran tangan masih dihitung diam

const inside = (p, r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;

// Zona pemicu di tepi atas-tengah area kerja (satuan DIP, jadi mengikuti skala layar).
function triggerZone(workArea) {
  return { x: Math.round(workArea.x + (workArea.width - TRIGGER.width) / 2), y: workArea.y, ...TRIGGER };
}

// Pill ringkas: sekaligus bentuk yang digambar dan satu-satunya zona pemicu.
function compactZone(workArea) {
  return { x: Math.round(workArea.x + (workArea.width - COMPACT.width) / 2), y: workArea.y, ...COMPACT };
}

function createAutohide({ showDelay = SHOW_DELAY, hideDelay = HIDE_DELAY } = {}) {
  let enterAt = null;
  let leaveAt = null;
  let armed = true;
  let restAt = null;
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
    // rest = posisi kursor bila kursor harus diam (mode ringkas): bergerak mengulang hitungan jeda.
    // pressed = tombol mouse ditekan: klik atau seret di pill bukan niat membuka panel, jadi
    // kursor harus keluar dulu lalu masuk lagi.
    step({ now, mode, inZone, inWindow, hold, pinned, hidden, delay = showDelay, rest, pressed }) {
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
      else if (pressed && mode === 'pill') armed = false;
      if (mode === 'pill') {
        leaveAt = null;
        if (pinned) return 'open';
        if (!armed || !over) {
          enterAt = null;
          return null;
        }
        if (enterAt === null || (rest && Math.hypot(rest.x - restAt.x, rest.y - restAt.y) > REST_TOLERANCE)) {
          enterAt = now;
          restAt = rest || { x: 0, y: 0 };
        }
        if (now - enterAt < delay) return null;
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

module.exports = { createAutohide, triggerZone, compactZone, inside, SHOW_DELAY, HIDE_DELAY, COMPACT_SHOW_DELAY, REST_TOLERANCE, COMPACT };
