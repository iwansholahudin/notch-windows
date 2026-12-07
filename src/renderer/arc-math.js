'use strict';
// Geometri busur waktu salat (SVG 232x40, kurva kuadrat). Murni hitungan: dipakai renderer (window.arcMath)
// dan unit test (require). Spesifikasi: design/README.md bagian "Prayer timeline".
(function (root) {
  const P0 = { x: 4, y: 36 };
  const P1 = { x: 116, y: -20 };
  const P2 = { x: 228, y: 36 };
  const D = `M${P0.x} ${P0.y} Q${P1.x} ${P1.y} ${P2.x} ${P2.y}`;

  // x(t) linear, jadi t sebanding dengan posisi mendatar (label nama salat sejajar tanda).
  const point = (t) => ({
    x: (1 - t) ** 2 * P0.x + 2 * (1 - t) * t * P1.x + t ** 2 * P2.x,
    y: (1 - t) ** 2 * P0.y + 2 * (1 - t) * t * P1.y + t ** 2 * P2.y
  });

  // Panjang busur kumulatif (dinormalisasi 0..1), untuk stroke-dasharray dengan pathLength="1".
  const STEPS = 400;
  const table = [0];
  for (let i = 1, prev = point(0); i <= STEPS; i++) {
    const p = point(i / STEPS);
    table.push(table[i - 1] + Math.hypot(p.x - prev.x, p.y - prev.y));
    prev = p;
  }
  const total = table[STEPS];
  function lengthAt(t) {
    const clamped = Math.min(1, Math.max(0, Number(t) || 0));
    const f = clamped * STEPS;
    const i = Math.floor(f);
    if (i >= STEPS) return 1;
    return (table[i] + (table[i + 1] - table[i]) * (f - i)) / total;
  }

  // Posisi waktu sekarang di antara lima waktu salat (0 = Subuh, 1 = Isya).
  function position(ms, prayers) {
    if (!prayers.length || ms <= prayers[0].time) return 0;
    for (let i = 1; i < prayers.length; i++) {
      const from = prayers[i - 1].time;
      if (ms <= prayers[i].time) return (i - 1 + (ms - from) / (prayers[i].time - from)) / (prayers.length - 1);
    }
    return 1;
  }

  // Status tiap tanda: 'past' (sudah masuk), 'next' (berikutnya), 'future'.
  function markStates(ms, prayers, nextTime) {
    return prayers.map((p) => (nextTime !== undefined && p.time === nextTime ? 'next' : p.time <= ms ? 'past' : 'future'));
  }

  const api = { P0, P1, P2, D, point, lengthAt, position, markStates };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.arcMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
