'use strict';
// Lokasi perkiraan dari IP (HTTPS). Hanya IP yang terkirim; hasil dibulatkan setingkat kota.
// Koordinat dan IP tidak pernah ditulis ke log.

const PROVIDERS = [
  { url: 'https://ipwho.is/', read: (d) => d.success !== false && { lat: d.latitude, lon: d.longitude, city: d.city } },
  { url: 'https://ipapi.co/json/', read: (d) => !d.error && { lat: d.latitude, lon: d.longitude, city: d.city } }
];

function validate(loc) {
  if (!loc) return null;
  const { lat, lon } = loc;
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 66 || Math.abs(lon) > 180) return null;
  const city = typeof loc.city === 'string' ? loc.city.slice(0, 60) : '';
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, city: city || 'Lokasi terdeteksi' };
}

async function detect(fetchImpl = fetch) {
  for (const provider of PROVIDERS) {
    try {
      const res = await fetchImpl(provider.url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const loc = validate(provider.read(await res.json()) || null);
      if (loc) return loc;
    } catch {
      // coba penyedia berikutnya
    }
  }
  return null;
}

// Persetujuan: IP hanya boleh dikirim setelah pengguna memilih "Izinkan".
const mayDetect = (settings) => settings.locationMode === 'auto' && settings.ipConsent === true;
const needsConsent = (settings) => settings.locationMode === 'auto' && settings.ipConsent !== true;

module.exports = { detect, validate, mayDetect, needsConsent };
