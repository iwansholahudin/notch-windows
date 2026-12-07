# Persyaratan Keamanan — Notch Windows

Dokumen ini wajib dipenuhi sebelum rilis. Setiap poin bisa diverifikasi lewat kode, konfigurasi, atau tes. Status awal semua poin: **belum diterapkan**.

Cakupan aplikasi: jadwal salat (lokasi via IP geolocation), catatan lokal, kontrol musik (Windows media session), notifikasi Gmail (OAuth, scope `gmail.readonly`; `gmail.modify` opt-in untuk "Tandai dibaca"; filter spam, hitung email OTP, pop-up teks polos).

---

## 1. OAuth Desktop (Gmail)

- **OAUTH-1** Gunakan Authorization Code flow dengan **PKCE** (`code_challenge_method=S256`). Jangan pakai implicit flow.
- **OAUTH-2** Redirect memakai **loopback**: `http://127.0.0.1:<port-acak>/callback`. Jangan pakai custom URI scheme atau webview untuk login.
- **OAUTH-3** Parameter `state` acak (minimal 128-bit), dibuat per login, dan **wajib dicocokkan** saat callback. Tolak callback jika tidak cocok.
- **OAUTH-4** Scope bawaan: hanya `https://www.googleapis.com/auth/gmail.readonly`. `https://www.googleapis.com/auth/gmail.modify` bersifat **opt-in** (N14): hanya diminta lewat incremental auth (`include_granted_scopes=true`) saat pengguna menyalakan "Tandai dibaca" di Pengaturan, dengan teks yang menyebutkan bahwa izin itu **juga memungkinkan mengirim email dan memindahkan email ke Sampah** (`users.messages.send` dan `trash` menerimanya; hanya hapus permanen yang tidak). Alasan memakai `gmail.modify`: `gmail.readonly` tidak bisa mengubah label, dan Google tidak punya scope yang lebih sempit untuk menghapus label UNREAD. Endpoint tulis yang dipakai hanya `users.messages.batchModify` dengan `removeLabelIds: ["UNREAD"]`. Jangan tambah `mail.google.com`, `gmail.send`, atau scope lain tanpa persetujuan keamanan.
- **OAUTH-8** Persetujuan parsial ditangani: bila `gmail.modify` tidak dicentang, token baru tetap dipakai sebagai hanya-baca dan "Tandai dibaca" tetap mati. Bila izin baca pun tidak diberikan, token baru tidak disimpan dan koneksi lama tetap. Scope token dicatat dari respons Google (login dan refresh); tanpa catatan scope = hanya baca. Fitur aktif hanya bila pengguna menyalakannya DAN token memuat `gmail.modify`. Mematikan fitur menghentikan pemakaian izin; mencabutnya di Google lewat "Keluar dari Gmail" (logout juga mematikan fitur).
- **OAUTH-9** "Tandai semua dibaca" dua langkah: proses utama menghitung id dan memberi token konfirmasi sekali pakai (berlaku 2 menit); hanya id yang dihitung itu yang ditandai setelah pengguna mengonfirmasi "Tandai N email sebagai dibaca?". Renderer tidak bisa mengirim daftar id sendiri.
- **OAUTH-5** Server loopback hanya mendengar di `127.0.0.1`, hanya menerima satu request, lalu ditutup (timeout ±2 menit).
- **OAUTH-6** Client secret tidak boleh dianggap rahasia di aplikasi desktop. Jangan menaruhnya di kode atau repo. Gunakan PKCE dan client ID dari konfigurasi; jika Google memberi client secret untuk tipe Desktop, simpan di luar repo (lihat bagian 2).
- **OAUTH-7** Logout menghapus token lokal dan memanggil endpoint revoke Google.

## 2. Penyimpanan Token dan Secret

- **SEC-1** Refresh token dan access token disimpan terenkripsi: **Windows DPAPI** (`safeStorage` Electron, yang memakai DPAPI di Windows) atau **Windows Credential Manager**.
- **SEC-2** Jangan simpan token di `localStorage`, `electron-store` tanpa enkripsi, file JSON, atau `.env` di folder aplikasi.
- **SEC-3** Token tidak boleh masuk ke renderer. Renderer hanya meminta data (misalnya "ambil ringkasan notifikasi") lewat IPC; main process yang memegang token.
- **SEC-4** Tidak ada secret, token, API key, atau client secret di source code, commit, installer, atau file yang ikut build. Tambahkan `.env` dan file kredensial ke `.gitignore`.
- **SEC-5** Hapus token dari memori secepat mungkin; jangan mencatatnya ke variabel global atau objek yang diserialisasi.
- **SEC-6** (N13) Folder instalasi tidak boleh bisa ditulis akun lain. Untuk folder di luar `%LOCALAPPDATA%`, installer memutus pewarisan ACL dan memberi Full hanya ke pengguna, SYSTEM, dan Administrators. Aplikasi memeriksa ACL itu saat startup dan memperingatkan di notch. `app.asar` dilindungi fuse integritas. `MediaHelper.ps1` dicocokkan dengan SHA256 yang dibakukan saat build sebelum dijalankan; bila tidak cocok, panel musik mati.

## 3. Tidak Ada Secret di Log

- **LOG-1** Jangan mencetak token, authorization code, `Authorization` header, isi email, atau kode OTP ke console, file log, crash report, atau telemetry.
- **LOG-2** Untuk error API Google, log hanya status code dan pesan generik. Jangan log body response yang mungkin berisi data pengguna.
- **LOG-3** Lokasi (lat/long) dan alamat IP jangan dilog.
- **LOG-4** Isi email untuk pop-up hanya ada di memori selama pop-up terbuka: tidak disimpan ke disk, cache, atau log. Kode OTP di pop-up disamarkan; kode asli hanya dikirim ke renderer setelah klik eksplisit "Tampilkan kode", tidak disimpan, dan dihapus dari tampilan saat pop-up ditutup.

## 3a. Tautan Keluar (Chrome)

- **URL-1** Hanya `https://` yang boleh dibuka. URL ditolak bila memuat spasi, tanda kutip, `\`, `^`, `{`, `}`, `|`, `<`, `>`, backtick, karakter kendali, kredensial (`user@`), atau lebih dari 4096 karakter (`src/main/browser.js`, `safeUrl`).
- **URL-2** Chrome dijalankan dengan `spawn` tanpa shell (`shell: false`), argumen `--` lalu URL sebagai satu argumen, sehingga URL tidak bisa menjadi opsi Chrome. Lokasi Chrome: Program Files, Program Files (x86), %LOCALAPPDATA%, lalu App Paths (HKLM/HKCU); hasil harus path absolut bernama `chrome.exe` yang ada. Tanpa Chrome: `shell.openExternal`.
- **URL-3** Renderer tidak pernah mengirim URL: hanya id email (`[A-Za-z0-9_-]{1,64}`); URL Gmail dirangkai di proses utama. URL login harus diawali `https://accounts.google.com/`.

## 4. Hardening Electron

- **ELC-1** `contextIsolation: true` (wajib, default sejak Electron 12).
- **ELC-2** `nodeIntegration: false` di semua `BrowserWindow` dan `webPreferences`.
- **ELC-3** `sandbox: true` di semua renderer.
- **ELC-4** Preload hanya mengekspos API minimal lewat `contextBridge`. Jangan ekspor `ipcRenderer` mentah, `require`, `shell`, atau `fs`.
- **ELC-5** IPC: validasi setiap argumen di main process (tipe dan panjang). Jangan terima path file atau URL dari renderer tanpa validasi.
- **ELC-6** Content-Security-Policy di HTML renderer, minimal:
  `default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`.
  Jangan pakai `'unsafe-inline'` atau `'unsafe-eval'`.
- **ELC-7** Tidak ada remote code: `remote` module dimatikan, tidak ada `loadURL` ke situs eksternal untuk UI utama, tidak ada `eval`, `new Function`, atau pemuatan script dari CDN.
- **ELC-8** Tangani `will-navigate` dan `setWindowOpenHandler`: tolak navigasi ke luar origin aplikasi. Link eksternal dibuka dengan `shell.openExternal` hanya untuk skema `https:`.
- **ELC-9** Hanya buka `shell.openExternal` untuk URL yang sudah divalidasi (skema `https`); jangan teruskan string mentah dari email.
- **ELC-10** Nonaktifkan DevTools di build rilis; hapus atau nonaktifkan `enableRemoteModule`.

## 5. Konten Email dan OTP

- **MAIL-1** Isi email **tidak pernah dirender sebagai HTML**. Ambil hanya teks biasa (`text/plain`); jika hanya HTML, strip semua tag di main process. Jangan pakai `innerHTML` atau `dangerouslySetInnerHTML` untuk isi email.
- **MAIL-2** Tampilkan di UI hanya field yang perlu: pengirim (nama + alamat), subjek yang dipotong (maks. 100 karakter), dan waktu. Jangan tampilkan isi lengkap.
- **MAIL-3** Semua teks dari email diperlakukan sebagai data tidak tepercaya (termasuk subjek dan nama pengirim). Escape saat ditampilkan.
- **MAIL-4** Gunakan format `format=metadata` atau `format=full` hanya bila perlu. Ambil `snippet`/`payload` seminimal mungkin.
- **MAIL-5** Filter spam berjalan di main process; jangan kirim daftar email lengkap ke renderer.
- **OTP-1** Deteksi OTP memakai pola ketat (misalnya 4–8 digit dengan kata kunci "kode", "OTP", "verification code") dan hanya dihitung, bukan disimpan.
- **OTP-2** **Kode OTP tidak disimpan** di database, file, cache, atau log. Tidak boleh masuk ke riwayat, clipboard otomatis, atau notifikasi yang bertahan. Pemberitahuan di notch hanya berisi teks tetap ("OTP baru", "N email baru"); yang dilacak di memori hanya id email, tanpa kode, pengirim, atau subjek. Aplikasi tidak memanggil notifikasi OS (toast) sama sekali; unit test dan e2e:packaged memeriksanya.
- **OTP-3** Jika kode ditampilkan, tampilkan seminimal mungkin (misalnya hanya jumlah email OTP baru, tanpa nilai kode). Jika perlu menyalin, salin hanya atas aksi pengguna dan hapus clipboard setelah 30 detik.
- **OTP-4** Hitungan OTP disimpan hanya sebagai angka dan timestamp, tanpa isi dan tanpa pengirim pribadi.

## 6. Privasi Geolocation (Jadwal Salat)

- **GEO-1** Lokasi diambil dari **IP geolocation** (tidak meminta izin lokasi Windows). Jadikan opsi yang bisa dimatikan pengguna, dengan pilihan kota manual.
- **GEO-2** Tampilkan kepada pengguna dengan jelas bahwa lokasi perkiraan dikirim ke layanan IP geolocation pihak ketiga.
- **GEO-3** Hanya kirim IP ke layanan geolocation; jangan kirim token, ID akun, atau data Gmail.
- **GEO-4** Simpan hasil lokasi lokal saja, dan izinkan pengguna menghapusnya. Simpan koordinat dengan presisi kota (dibulatkan), bukan koordinat presisi tinggi, bila cukup.
- **GEO-5** Gunakan HTTPS untuk semua permintaan ke layanan geolocation dan API jadwal salat. Validasi respons (tipe dan rentang angka) sebelum dipakai.

## 7. Catatan Lokal dan Penyimpanan

- **NOTE-1** Catatan disimpan di folder pengguna (`%APPDATA%`), tidak di folder instalasi.
- **NOTE-2** Jika catatan bisa berisi data sensitif, pertimbangkan enkripsi dengan DPAPI.
- **NOTE-3** Render catatan sebagai teks (bukan HTML); jika perlu format markdown, gunakan sanitizer dan tetap patuhi CSP.

## 8. Kontrol Musik (Media Session)

- **MEDIA-1** Hanya izinkan perintah yang didefinisikan (play, pause, next, previous). Tolak perintah lain dari renderer.
- **MEDIA-2** Metadata judul dan artis dari media session diperlakukan sebagai teks tidak tepercaya; tampilkan sebagai teks biasa.

Catatan implementasi (akses berkas renderer): fuse `grantFileProtocolExtraPrivileges` dimatikan dan CSP memuat `frame-src 'none'; child-src 'none'`; renderer tidak boleh membaca berkas lain. Halaman dimuat lewat `app://notch/` (`src/main/appProtocol.js`) yang hanya melayani `src/renderer` dan `assets`.

Catatan implementasi (adzan): audio hanya dimuat dari `app://notch` (CSP `media-src app:`); `app://notch/user/adzan.mp3` hanya melayani satu berkas `adzan-custom.mp3` di folder data aplikasi. Berkas pilihan pengguna dicek ekstensi `.mp3`, ukuran ≤ 20 MB, dan header MP3, lalu disalin; jalur berkas hanya dari dialog pilih-berkas di proses utama (renderer tidak mengirim path).

Catatan implementasi (seek, bagian dari MEDIA-1):
- Seek hanya menerima integer dari 0 sampai floor(durasi), dengan durasi dari helper (bukan dari renderer), dan hanya bila sumber mendukung seek (`seekCommand` di `src/main/media.js`).
- String perintah ke helper dibangun hanya dari integer yang sudah divalidasi: `seek <int>`. Nilai lain ditolak.
- Helper memakai regex ketat `^seek ([0-9]{1,6})$`, lalu memeriksa lagi dukungan sumber dan batas akhir lagu.

## 9. Dependensi dan Supply Chain

- **DEP-1** Kunci versi dengan lockfile (`package-lock.json`) dan commit lockfile.
- **DEP-2** Jalankan `npm audit --omit=dev` sebelum rilis. Tidak boleh ada temuan **high** atau **critical** yang belum diputuskan.
- **DEP-3** Jalankan `npm audit signatures` bila tersedia. Batasi dependensi ke yang benar-benar diperlukan.
- **DEP-4** Electron dan `electron-builder` harus versi yang masih didukung. Perbarui jika ada advisory.
- **DEP-5** Jangan pakai paket dengan skrip `postinstall` yang tidak jelas tanpa ditinjau.
- **DEP-6** Aktifkan Dependabot atau sejenisnya untuk alert keamanan.

## 10. Checklist Verifikasi (sebelum rilis)

| No | Cek | Cara verifikasi |
|----|-----|-----------------|
| 1 | Tidak ada secret di repo | `git grep -iE "client_secret|refresh_token|access_token|api[_-]?key"` |
| 2 | CSP aktif | Periksa header/meta di HTML |
| 3 | `nodeIntegration` false, `contextIsolation` true, `sandbox` true | Periksa `BrowserWindow` config |
| 4 | Scope bawaan `gmail.readonly`; `gmail.modify` hanya opt-in; satu-satunya endpoint tulis `messages.batchModify` (removeLabelIds UNREAD) | `test/gmail-modify.test.js` (N14) dan panggilan `api(..., { method: 'POST' })` di `gmail.js` |
| 10 | Pengurai HTML email linear (N15) | `test/review-fixes.test.js`: pola 200 KB masing-masing < 100 ms |
| 11 | Hook uji mati di paket rilis | `test/review-fixes.test.js`; `src/main/testhooks.js` (`!fromAsar`, hanya `http://127.0.0.1:<port>`) |
| 5 | Token tidak ada di renderer | Coba `window.require` dan `localStorage` dari DevTools; harus gagal/kosong |
| 6 | OTP tidak tersimpan | Cari tulis file/DB untuk kode OTP |
| 7 | `npm audit` bersih untuk high/critical | `npm audit --omit=dev` |
| 8 | Isi email tidak di-HTML | Cari `innerHTML`, `dangerouslySetInnerHTML`; pop-up memakai `textContent` di `<pre>` |
| 9 | Tautan keluar aman | `node --test test/browser.test.js` (validasi URL, argumen Chrome, urutan pencarian) |

---

Catatan: persyaratan ini disusun dari kode yang belum ada. Setelah Naufal membuat kode, Dizan akan mereview dan membuat laporan temuan di folder yang sama.
