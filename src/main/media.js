'use strict';
// Menjalankan MediaHelper.ps1 lewat Windows PowerShell bawaan dan meneruskan status lagu.
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const COMMANDS = new Set(['prev', 'toggle', 'next', 'refresh']);

// Validasi sebelum apa pun dikirim ke helper: detik bulat, dalam rentang lagu, dan sumber mendukung.
function seekCommand(state, seconds) {
  if (!state.active || state.canSeek !== true || !(state.duration > 0)) throw new Error('Sumber ini tidak mendukung geser posisi');
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > Math.floor(state.duration)) throw new Error('Posisi tidak valid');
  return `seek ${seconds}`;
}

function createMedia({ helperPath, onState, onFullscreen = () => {}, onTopEdge = () => {}, onInput = () => {} }) {
  let child = null;
  let state = { active: false };
  let stopped = false;
  let failures = 0;
  let watching = false; // helper diminta memeriksa input (kursor di pill ringkas)

  function start() {
    try {
      // RemoteSigned: hanya mengizinkan skrip lokal ini, berlaku untuk proses ini saja.
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'RemoteSigned', '-File', helperPath];
      // NOTCH_PID: helper mengabaikan jendela notch sendiri saat membaca jendela aktif.
      child = spawn(POWERSHELL, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, NOTCH_PID: String(process.pid) } });
    } catch {
      // Windows menolak menjalankan helper (mis. diblokir Smart App Control): jangan dicoba ulang.
      state = { active: false, unavailable: true };
      onState(state);
      return;
    }
    child.stdin.on('error', () => {});
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const data = JSON.parse(line);
        if (data.type === 'error') {
          state = { active: false, unavailable: true };
          onState(state);
        }
        if (data.type === 'fullscreen') onFullscreen(data.value === true);
        if (data.type === 'topEdge') onTopEdge(data.value === true);
        if (data.type === 'input' && data.value === true && watching) onInput();
        if (data.type !== 'media') return;
        failures = 0;
        state = data;
        onState(state);
      } catch {
        // baris tidak lengkap: abaikan
      }
    });
    let ended = false;
    const restart = () => {
      if (ended) return;
      ended = true;
      child = null;
      onFullscreen(false);
      onTopEdge(false);
      watching = false;
      // Gagal berulang (mis. skrip diblokir kebijakan Windows) ditandai tidak tersedia.
      state = { active: false, unavailable: failures >= 2 };
      if (stopped) return;
      onState(state);
      if (++failures <= 5) setTimeout(() => !stopped && start(), 2000 * failures);
    };
    child.on('error', restart);
    child.on('exit', restart);
  }

  start();
  return {
    get: () => state,
    send(command) {
      if (!COMMANDS.has(command)) throw new Error('Perintah media tidak dikenal');
      if (child) child.stdin.write(`${command}\n`);
    },
    // Dipanggil tiap polling kursor; hanya perubahan yang dikirim.
    watch(on) {
      if (!child || on === watching) return;
      watching = on;
      child.stdin.write(`watch ${on ? 'on' : 'off'}\n`);
    },
    seek(seconds) {
      const command = seekCommand(state, seconds);
      if (child) child.stdin.write(`${command}\n`);
    },
    kill() {
      stopped = true;
      if (child && child.exitCode === null) child.kill();
    },
    stop() {
      stopped = true;
      const running = child;
      if (!running) return;
      running.stdin.end();
      // Cadangan bila skrip macet: paksa berhenti setelah 2 detik atau saat proses utama keluar.
      const kill = () => running.exitCode === null && running.kill();
      const timer = setTimeout(kill, 2000);
      process.once('exit', kill);
      running.once('exit', () => {
        clearTimeout(timer);
        process.removeListener('exit', kill);
      });
    }
  };
}

// Panel musik dimatikan (mis. helper gagal diverifikasi): tidak ada proses yang dijalankan.
function createDisabledMedia(extra = {}) {
  const state = { active: false, unavailable: true, ...extra };
  const refuse = () => {
    throw new Error('Panel musik dimatikan');
  };
  return { get: () => state, send: refuse, seek: refuse, watch() {}, kill() {}, stop() {} };
}

module.exports = { createMedia, createDisabledMedia, seekCommand, COMMANDS };
