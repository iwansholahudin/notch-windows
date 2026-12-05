'use strict';
// Audio 30 detik yang sangat pelan (nada 40 Hz) dibuat di memori.
const rate = 8000;
const samples = rate * 30;
const view = new DataView(new ArrayBuffer(44 + samples * 2));
const ascii = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
ascii(0, 'RIFF');
view.setUint32(4, 36 + samples * 2, true);
ascii(8, 'WAVEfmt ');
view.setUint32(16, 16, true);
view.setUint16(20, 1, true);
view.setUint16(22, 1, true);
view.setUint32(24, rate, true);
view.setUint32(28, rate * 2, true);
view.setUint16(32, 2, true);
view.setUint16(34, 16, true);
ascii(36, 'data');
view.setUint32(40, samples * 2, true);
for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 40) * 30, true);

const canvas = document.createElement('canvas');
canvas.width = canvas.height = 300;
const g = canvas.getContext('2d');
const gradient = g.createLinearGradient(0, 0, 300, 300);
gradient.addColorStop(0, '#e0a64e');
gradient.addColorStop(1, '#2a5c9a');
g.fillStyle = gradient;
g.fillRect(0, 0, 300, 300);
const art = canvas.toDataURL('image/png');

const audio = document.getElementById('audio');
audio.src = URL.createObjectURL(new Blob([view.buffer], { type: 'audio/wav' }));

let track = 1;
const show = () => {
  navigator.mediaSession.metadata = new MediaMetadata({
    title: `Lagu Uji Notch ${track}`,
    artist: 'Artis Uji é',
    album: 'Album Uji',
    artwork: [{ src: art, sizes: '300x300', type: 'image/png' }]
  });
};
const action = (name, fn) => navigator.mediaSession.setActionHandler(name, fn);
action('seekto', (details) => (audio.currentTime = details.seekTime));
action('play', () => audio.play());
action('pause', () => audio.pause());
action('nexttrack', () => { track++; show(); });
action('previoustrack', () => { track--; show(); });
show();
audio.play();
