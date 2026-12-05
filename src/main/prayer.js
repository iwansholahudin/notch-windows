'use strict';
// Perhitungan jadwal salat lokal (offline) dengan metode Kemenag RI.
const adhan = require('adhan');

const PRAYERS = [
  ['fajr', 'Subuh'],
  ['sunrise', 'Terbit'],
  ['dhuhr', 'Dzuhur'],
  ['asr', 'Ashar'],
  ['maghrib', 'Maghrib'],
  ['isha', 'Isya']
];

function params(ihtiyat) {
  const p = new adhan.CalculationParameters('Other', 20, 18); // Subuh 20°, Isya 18°
  p.madhab = adhan.Madhab.Shafi;
  p.rounding = adhan.Rounding.Up;
  // Ihtiyat (pengaman) seperti jadwal Kemenag: +2 menit, Terbit -3, Dzuhur +3.
  if (ihtiyat) Object.assign(p.adjustments, { fajr: 2, sunrise: -3, dhuhr: 3, asr: 2, maghrib: 2, isha: 2 });
  return p;
}

function timesFor(date, lat, lon, ihtiyat = true) {
  const t = new adhan.PrayerTimes(new adhan.Coordinates(lat, lon), date, params(ihtiyat));
  return PRAYERS.map(([key, name]) => ({ key, name, time: t[key].getTime() }));
}

function addDays(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12);
}

// Jadwal hari ini + salat berikutnya (Terbit bukan waktu salat).
function schedule(now, lat, lon, ihtiyat = true) {
  const today = timesFor(now, lat, lon, ihtiyat);
  const upcoming = (list) => list.find((p) => p.key !== 'sunrise' && p.time > now.getTime());
  const next = upcoming(today) || upcoming(timesFor(addDays(now, 1), lat, lon, ihtiyat));
  return { today, next };
}

// Waktu salat yang baru saja masuk (dalam jendela toleransi) dan belum dinotifikasi.
function due(now, today, notified, windowMs = 2 * 60 * 1000) {
  return today.filter((p) => {
    const late = now.getTime() - p.time;
    return p.key !== 'sunrise' && late >= 0 && late < windowMs && !notified.has(`${p.key}:${p.time}`);
  });
}

module.exports = { timesFor, schedule, due };
