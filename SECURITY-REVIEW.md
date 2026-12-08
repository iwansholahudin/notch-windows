# Laporan Review Keamanan — Notch Windows 1.0.0

Reviewer: Dizan (Security). Acuan: `SECURITY-REQUIREMENTS.md`. Kode Naufal **tidak diubah**; semua saran di bawah adalah rekomendasi.

Cara review: baca semua `src/`, `native/`, `package.json`, `.gitignore`, `README.md`; pencarian secret di folder dan di `dist/win-unpacked/resources/app.asar`; `node --test` (9/9 lulus).

## Ringkasan

| Tingkat | Jumlah | Keputusan |
|---|---|---|
| Tinggi | 0 | — |
| Sedang | 2 | Perbaiki sebelum rilis |
| Rendah | 3 | Perbaiki bila sempat; boleh dicatat sebagai risiko |
| Info | 3 | Catatan |

Jawaban untuk pertanyaan Naufal/Fatih:
- **Bypass debug di build rilis (`NOTCH_DATA_DIR`)**: tidak aman untuk rilis. Lihat M1.
- **Dependensi `tar` (high) lewat `electron-builder`**: hanya ikut build-time, tidak masuk installer. Boleh diterima untuk 1.0.0 dengan syarat di L1.
- **Smart App Control / MediaHelper tidak ditandatangani**: tidak dibahas cara mengakalinya. Keputusan ada di pengguna (lihat I3).

---

## Sedang

### M1. Bypass debug di build rilis lewat `NOTCH_DATA_DIR`
- **File**: `src/main/main.js:17-19` dan `src/main/main.js:317-319`
- **Masalah**: build rilis menolak `--remote-debugging-port` kecuali `NOTCH_DATA_DIR` diisi. Artinya, siapa pun yang bisa menjalankan proses dengan env var itu bisa membuka port debug di aplikasi rilis yang sudah terpasang. Port debug memberi akses ke renderer (`window.notch`: ganti settings, putus Gmail, dll.). Pengguna lokal yang sudah punya hak sama bisa melakukan ini juga, jadi dampaknya terbatas, tapi ini melanggar hardening yang dijanjikan (ELC-10) dan `NOTCH_DATA_DIR` juga bisa mengalihkan folder data.
- **Dampak**: sedang (defense-in-depth). Token tetap di main process dan terenkripsi DPAPI.
- **Saran**:
  1. Hapus pengecualian `!process.env.NOTCH_DATA_DIR` dari `main.js:319` dan override `userData` dari `main.js:18` untuk build rilis (`app.isPackaged`).
  2. Untuk `scripts/e2e.js:18-19`, jalankan `electron .` (build tidak dipaket, `!app.isPackaged`) alih-alih `.exe` paket, sehingga e2e tidak butuh bypass.
  3. Tambahkan tes: build paket dengan `--remote-debugging-port` harus keluar tanpa membuka port.

### M2. Lokasi dikirim ke pihak ketiga sebelum pengguna diberi tahu (GEO-2 belum terpenuhi)
- **File**: `src/main/store.js:39` (default `locationMode: 'auto'`), `src/main/main.js:353` (`refreshLocation()` saat start), `src/renderer/index.html:92` (pemberitahuan hanya di Pengaturan).
- **Masalah**: saat pertama dijalankan, aplikasi langsung memanggil `ipwho.is` (atau `ipapi.co`) dengan IP pengguna. Pemberitahuan hanya ada di tab Pengaturan, yang tidak dibuka saat start. Ini sesuai dengan pengakuan Naufal (GEO-2 sebagian).
- **Dampak**: sedang (privasi, persetujuan tidak diperoleh).
- **Saran** (pilih salah satu):
  - (a) Ubah default ke `manual` (`store.js:39`) dan tampilkan tombol "Gunakan lokasi otomatis" dengan pemberitahuan di dekatnya; atau
  - (b) Tampilkan dialog persetujuan satu kali sebelum panggilan pertama ke `location.detect()`. Simpan persetujuan di settings. Tanpa persetujuan, jangan panggil jaringan.
  - Di kedua opsi, pemberitahuan harus menyebut layanan pihak ketiga dan data yang dikirim (IP saja).

---

## Rendah

### L1. Dependensi dev: 12 temuan (1 high, 11 moderate)
- **File**: `package-lock.json` (`node_modules/tar` 7.5.24 di `:3260`; `node_modules/electron-builder` 26.18.1 di `:1476`).
- **Hasil `npm audit --json` (jalankan sekarang)**: high `tar <=8.0.1` (transitif); moderate `electron-builder`, `app-builder-lib`, `dmg-builder`, `@electron/asar`, `@electron/universal`, `glob`, `minimatch`, `rimraf`, `temp`, dan lainnya. Semuanya ada di rantai `electron-builder`.
- **Catatan**: run `npm audit --omit=dev` gagal di sandbox ini karena tidak ada akses ke registry (ENOTFOUND). Jadi klaim "npm audit produksi 0" dari Naufal belum saya verifikasi langsung. Namun daftar 12 temuan di atas tidak memuat `adhan` atau `electron`, jadi dependensi produksi tidak muncul di sana.
- **Dampak**: rendah untuk installer, karena `electron-builder`/`tar` hanya jalan saat build di mesin pengembang.
- **Saran**:
  1. Saat online, cek versi perbaikan: `npm audit fix --dry-run` atau naikkan `electron-builder` ke rilis 26.x terbaru yang diberi `fixAvailable`. Commit lockfile baru.
  2. Jika belum ada perbaikan untuk `tar`, terima risiko ini untuk 1.0.0 dan catat di README bahwa build dijalankan di mesin tepercaya.
  3. Periksa advisori untuk Electron `^45.6.1` sebelum rilis; saya tidak bisa memeriksanya tanpa internet.

### L2. Email spam diambil dengan `format=full` (MAIL-4)
- **File**: `src/main/gmail.js:186`, `src/main/gmail.js:218` (hingga 300 email Spam per siklus, sampai cache kosong).
- **Masalah**: isi lengkap ratusan email spam diunduh hanya untuk mendeteksi OTP. Isi hanya di memori (tidak disimpan), tapi tetap lebih banyak data daripada yang dibutuhkan.
- **Saran**: untuk email yang belum pernah dicek, pakai `snippet` dari `format=metadata` dulu; ambil `format=full` hanya jika snippet atau subjek mengandung kata kunci OTP (`otp.js:5`) dan angka.

### L3. `settings.json` tidak terenkripsi dan memuat lokasi terdeteksi
- **File**: `src/main/store.js:58` (`writeAtomic` tanpa enkripsi); isi `detected` dari `location.js:16`.
- **Masalah**: nama kota dan koordinat (dibulatkan 0.01°, sekitar 1 km) disimpan teks biasa di `%APPDATA%`. Ini sesuai GEO-4 (presisi kota), jadi risikonya kecil. Tidak ada secret di file ini.
- **Saran**: tidak wajib. Jika ingin lebih ketat, simpan lewat `encryptedFile` seperti catatan. Tombol "Hapus lokasi terdeteksi" (`main.js:281`) sudah berfungsi.

---

## Info (catatan, tidak wajib)

### I1. Handler izin hanya `setPermissionRequestHandler`
- **File**: `src/main/main.js:331`.
- **Saran**: tambahkan `session.defaultSession.setPermissionCheckHandler(() => false)` agar pengecekan izin sinkron juga ditolak.

### I2. DEP-1 dan DEP-6 belum berlaku penuh
- `.github/dependabot.yml` dan `package-lock.json` sudah ada, tetapi belum ada repo git. Dependabot baru aktif setelah repo di GitHub. Jalankan `git init`, commit lockfile, dan push ke repo privat sebelum rilis.

### I3. MediaHelper.exe tidak ditandatangani (Smart App Control)
- Ini masalah operasional, bukan celah kode. Jalur yang benar: tandatangani `MediaHelper.exe` dengan sertifikat code-signing, atau biarkan fitur Musik nonaktif dan dijelaskan di README (sudah tertulis). Jangan memakai cara untuk melewati Smart App Control. Keputusan ada pada pengguna.

---

## Yang sudah sesuai persyaratan (diverifikasi dari kode)

- Electron: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true` (`main.js:97-106`); `electronFuses` mematikan `runAsNode`, `NODE_OPTIONS`, dan inspect CLI (`package.json`).
- Navigasi dan jendela baru ditolak (`main.js:109-110`); permission request ditolak (`main.js:331`); hanya `https://accounts.google.com/` dan URL Gmail tetap yang dibuka lewat `shell.openExternal` (`main.js:311, 337`).
- IPC: setiap handler memeriksa pengirim (`main.js:216`) dan memvalidasi tipe dan panjang argumen (`main.js:204-212`).
- CSP di `index.html:5`: `connect-src 'none'`, `object-src 'none'`, tanpa `unsafe-inline`/`unsafe-eval`.
- Renderer: semua teks dari luar (email, lagu, catatan) lewat `textContent` (`renderer.js`); thumbnail lagu divalidasi dengan regex data-URL (`renderer.js:218`).
- OAuth: PKCE S256 (`gmail.js:100-110`), state acak 256-bit dan dicocokkan (`gmail.js:43`), loopback `127.0.0.1` dengan port acak dan satu callback (`gmail.js:57`), timeout 2 menit, scope `gmail.readonly` (`gmail.js:8`), revoke saat logout (`gmail.js:129-149`).
- Token: hanya di main process dan di `gmail.dat` terenkripsi DPAPI (`store.js:16-36`); renderer hanya menerima `hasSecret` berupa boolean (`gmail.js:242`). Tulis ditolak bila enkripsi tidak tersedia (`store.js:29`).
- Catatan terenkripsi DPAPI (`store.js:66-92`), file `.dat` di `.gitignore`.
- OTP: kode tidak disimpan; subjek dan pengirim disamarkan bila email terdeteksi OTP (`gmail.js:196-197`, `otp.js:19-21`); isi email hanya teks biasa, HTML dibuang (`otp.js:25-47`); subjek dipotong 100 karakter.
- Log: tidak ada `console.*` di `src/`; error Gmail hanya pesan generik (`main.js:191`).
- Lokasi: IP saja yang dikirim; hasil divalidasi dan dibulatkan (`location.js:10-17`); tidak ada koordinat di log.
- Secret: pencarian pola (`client_secret`, `refresh_token`, `GOCSPX-`, `ya29.`, `1//`) di folder dan `app.asar` tidak menemukan nilai nyata. Hanya nama field dan contoh di dokumen.
- Screenshot di `test-output/` (termasuk `5-gmail.png`) tidak menampilkan data email; folder itu sudah di `.gitignore`.
- Unit test: `node --test` 9/9 lulus (termasuk PKCE, state, scope, OTP, enkripsi catatan).

## Yang belum bisa saya cek

- `npm audit --omit=dev` live (tidak ada akses registry).
- Advisori Electron terbaru dan versi perbaikan `electron-builder`/`tar`.
- Perilaku nyata di Windows: DPAPI, Smart App Control, dan `npm run e2e` (tidak dijalankan).
- Tes OAuth dengan akun Google sungguhan (hanya tes dengan mock).

---

## Review ulang

Dasar: kode sekarang di `src/`, `native/MediaHelper.ps1`, `package.json`; installer dan aplikasi terpasang (build 16:59); e2e rilis dan dev; `node --test` 10/10. `native/` hanya berisi `MediaHelper.ps1`; `MediaHelper.exe` tidak ada lagi di kode maupun installer, jadi hanya skrip itu yang direview.

### Status temuan sebelumnya

| ID | Status | Bukti |
|----|--------|-------|
| M1 bypass debug di rilis | **Tertutup** | `main.js:18` (`testDataDir` hanya saat `!app.isPackaged`); `main.js:335-337` keluar bila `isPackaged && debugRequested`, tanpa pengecualian. `node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"`: 28/28 lulus, termasuk "build rilis menolak port debug" dengan dan tanpa `NOTCH_DATA_DIR`. |
| M2 lokasi tanpa persetujuan | **Tertutup** | `location.js:34-35` (`mayDetect` mensyaratkan `ipConsent === true`); `main.js:169-170` tidak ada permintaan jaringan tanpa persetujuan; dialog di `index.html:27-34`; `location:consent` di `main.js:297-304`. E2e: "sebelum izin lokasi belum dideteksi", "setelah Izinkan terdeteksi", "tidak ditanya lagi setelah restart" lulus. |
| L1 dependensi `tar`/`electron-builder` | **Diterima** (tercatat di README) | `README.md:60`. Tidak berubah. |
| L2 isi email spam | **Tertutup** | `gmail.js:189-191`: ambil `format=metadata` dulu; `format=full` hanya bila pratinjau (header + snippet) mengandung kata kunci. |
| L3 settings terenkripsi | **Sebagian, terbuka (baru)** | `settings.dat` sekarang DPAPI (`store.js:49-60`; `main.js:353`). Tetapi `settings.json` lama (251 byte, berisi kota dan koordinat, dengan `detected`) masih ada di `%APPDATA%\NotchWindows`. Kode tidak membacanya dan tidak menghapusnya. Lihat N5. |
| I1 handler izin | **Tertutup** | `main.js:351-352`: `setPermissionRequestHandler` dan `setPermissionCheckHandler(() => false)`. Keduanya ada di `app.asar` build 16:59. |

### Temuan baru

**N1 (Sedang, terbuka): uninstaller menyimpan token Gmail.**
- Bukti: `node_modules\app-builder-lib\templates\nsis\uninstaller.nsh:216-232`. Data aplikasi hanya dihapus bila uninstaller dijalankan dengan `--delete-app-data`, atau bila `DELETE_APP_DATA_ON_UNINSTALL` didefinisikan. `package.json` (blok `nsis`) tidak mengaturnya, jadi default-nya **menyimpan** data.
- Dampak: `%APPDATA%\NotchWindows\gmail.dat` (refresh token, terenkripsi DPAPI untuk pengguna yang sama) tetap ada setelah uninstall. Token masih berlaku di Google sampai dicabut manual.
- Saran: sebelum uninstall, cabut token (`gmail.logout`) dan hapus `gmail.dat`. Dua cara: (a) NSIS `customUnInstall` yang menjalankan `"$INSTDIR\Notch Windows.exe" --revoke-gmail` lalu menghapus file; atau (b) minimal, tampilkan di README: "Putuskan Gmail sebelum uninstall". Jangan hanya mengandalkan `RMDir` tanpa pencabutan.

**N2 (Rendah, terbuka): entri autostart tertinggal setelah uninstall.**
- Bukti: `main.js:283` memanggil `setLoginItemSettings({ openAtLogin })`, yang menulis `HKCU\...\CurrentVersion\Run\Notch Windows`. Template NSIS tidak menghapus nilai Run (tidak ada `CurrentVersion\Run` di template). Saat ini autostart mati dan nilai Run tidak ada di mesin ini (diverifikasi).
- Dampak: jika autostart aktif saat uninstall, Windows mencoba menjalankan exe yang sudah hilang saat login.
- Saran: `customUnInstall` menghapus `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` value `Notch Windows`.

**N3 (Info): path autostart.** Electron menulis path `process.execPath`. Jika aplikasi dipindah atau diperbarui ke folder lain, entri lama tidak ikut berubah. Sekarang hanya terjadi bila `autostart` aktif. Tidak ada argumen tambahan (aman).

**N4 (Rendah, terbuka): helper tidak dihentikan paksa.**
- Bukti: `media.js:65-68` `stop()` hanya menutup stdin. Helper keluar sendiri saat EOF (`MediaHelper.ps1:117` `if ($null -eq $line) { break }`), dan saat aplikasi mati paksa pipe juga tertutup, jadi proses anak tidak tertinggal selamanya. Tetapi tidak ada `child.kill()` cadangan; bila PowerShell macet (misalnya di operasi WinRT), proses bisa bertahan.
- Saran: di `stop()`, jadwalkan `child.kill()` setelah 2 detik bila belum keluar.

**N5 (Info): sisa file lama di AppData.**
- `settings.json` (plaintext, 16:52) dan `DevToolsActivePort` (4:38 PM, port 9334) ada di `%APPDATA%\NotchWindows`. Port 9334 sudah tidak mendengarkan (diperiksa dengan netstat). `DevToolsActivePort` berasal dari uji lama yang menjalankan build rilis tanpa `NOTCH_DATA_DIR`.
- Saran: saat start, bila `settings.json` ada, migrasikan ke `settings.dat` lalu hapus file lama. Untuk e2e, pakai `NOTCH_DATA_DIR` juga pada iterasi pertama agar tidak menulis ke AppData pengguna.

**N6 (Info): helper bisa ditimpa pengguna yang sama.**
- `%LOCALAPPDATA%\Programs\Notch Windows\resources`: ACL hanya memberi Full Control ke pemilik (pengguna), SYSTEM, dan Administrators. Pengguna Windows lain tidak punya akses tulis. Pengguna yang sama (atau malware dengan hak pengguna itu) bisa mengganti `MediaHelper.ps1`; ini sifat aplikasi per-pengguna dan tidak bisa dicegah sepenuhnya di sini. Dampaknya sama dengan malware yang sudah berjalan sebagai pengguna itu.

### Review helper musik (`native/MediaHelper.ps1`, `src/main/media.js`)

| Area | Hasil |
|------|-------|
| Pemanggilan | **Aman.** Path `powershell.exe` absolut dari `SystemRoot` (`media.js:7`); argumen dikirim sebagai array tanpa shell (`media.js:19-20`); `-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File <path>`. `RemoteSigned` hanya berlaku untuk proses ini. Path skrip dari `process.resourcesPath` atau folder proyek, bukan input pengguna (`main.js:362-364`). Bila kebijakan grup (GPO) menimpa, helper gagal dan panel musik ditandai tidak tersedia. |
| Injeksi argumen | **Tidak ada.** Perintah stdin hanya 4 nilai (`media.js:8,62`); di skrip, `switch` berisi literal (`MediaHelper.ps1:103-107`), perintah lain menjadi no-op. Tidak ada `Invoke-Expression`, `iex`, `cmd /c`, atau `-EncodedCommand` (diperiksa dengan grep). |
| Data ke aplikasi | Judul, artis, album, AppUserModelId, status putar, tombol prev/next, dan thumbnail base64 (maks. 4 MB, `MediaHelper.ps1:44`). Dikirim lewat stdout, hanya ke proses utama; tidak ada jaringan. Renderer menampilkan dengan `textContent`; thumbnail divalidasi regex `renderer.js` (data:image base64). Catatan: AppUserModelId dari aplikasi desktop bisa berisi path exe; hanya ditampilkan lokal dengan `.exe` dihapus. |
| Output | JSON diserialisasi `ConvertTo-Json`, sehingga karakter kontrol di judul ter-escape. Error hanya berupa tipe `error` tanpa detail sensitif (`media.js:31-34`). |
| Berhenti saat aplikasi ditutup | **Sebagian.** `will-quit` memanggil `media.stop()` (`main.js`, `media.js:65-68`), lalu EOF menghentikan skrip. Lihat N4 untuk cadangan kill. |
| Encoding | ASCII saja (diperiksa). Aman untuk PowerShell 5.1 tanpa BOM. |
| Penimpaan file | Lihat N6. |

Catatan: `elevate.exe` ada di `resources` (bawaan electron-builder untuk instalasi per-mesin). Instalasi ini per-pengguna, jadi tidak dipakai di jalur normal. Tidak dianalisis lebih jauh.

### Ringkasan status

- **Tertutup:** M1, M2, L2, I1. Helper: pemanggilan, injeksi, data, encoding.
- **Diterima:** L1 (di README).
- **Terbuka:** L3 (sisa `settings.json`, lihat N5), N1 (sedang), N2, N4 (rendah), N5, N6 (info).
- **Baru:** N1–N6.

Belum dicek: uninstall sungguhan (sengaja tidak dijalankan karena mengubah mesin pengguna); `Notch Windows.exe` terpasang tidak dijalankan ulang; `npm audit` live.

---

## Review final

**Keputusan: belum layak rilis.** Ada satu temuan sedang yang wajib diperbaiki (N7): kode OTP bisa tampil utuh di UI. Perbaikannya kecil. Setelah N7 beres dan tes ulang lulus, build bisa dirilis. Sisanya rendah atau info.

Dasar: installer `dist\NotchWindows-Setup-1.0.0.exe` 18:16, SHA256 `a205966b41d93ad4b1d6daef9a1ea769c41a5dd5b0f98e629767d3f10902bc9d` (cocok dengan yang diberikan Fatih).

### Verifikasi build

| Cek | Hasil |
|-----|-------|
| `app.asar` di `dist\win-unpacked` vs source | `src/` **identik** (diff `-rq`). `package.json` di asar berbeda hanya karena electron-builder menambahkan blok `scripts` dan `build`; itu normal. |
| `app.asar` terpasang vs dist | SHA256 sama: `da3cc29b…c8a7a`. Aplikasi terpasang = build 18:16. |
| `MediaHelper.ps1` terpasang vs source | SHA256 sama: `3617eee9…2fda`. Tidak ada `MediaHelper.exe`. |
| Run key `Notch Windows` di HKCU | **Tidak ada** (diperiksa). Entri lain di Run milik aplikasi lain. |
| `node --test` | 17/17 lulus. |
| `node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"` | 30/30 lulus, termasuk cek port debug. |
| Log | Tidak ada `console.*`, `appendFile`, atau stream log di `src/` dan `native/`. |

### Status temuan sebelumnya

| ID | Status | Bukti |
|----|--------|-------|
| L3 settings terenkripsi | **Tertutup** | `store.js:49-86`: `settings.dat` DPAPI; `migrateSettings` menimpa file lama dengan nol, lalu menghapusnya. Bila enkripsi gagal, `settings.set` melempar dan file lama tidak dihapus. |
| N1 token Gmail saat uninstall | **Sebagian** (lihat N8) | `build/installer.nsh:3-7`: `customUnInstall` melewati upgrade (`isUpdated`), menjalankan `--uninstall-cleanup`, lalu menghapus `gmail.dat*`. `main.js:339-347`: cleanup memanggil `logout()` → revoke. |
| N2 entri Run | **Tertutup** | `installer.nsh:11-14` menghapus Run dan StartupApproved untuk kedua nama. |
| N3 path autostart | **Tertutup** | `main.js:376`: `setLoginItemSettings` dipanggil ulang saat start bila autostart aktif. |
| N4 kill helper | **Tertutup** | `media.js:65-80`: `stop()` menutup stdin, lalu `kill()` setelah 2 detik, plus `process.once('exit')`. |
| N5 sisa file lama | **Tertutup** | `main.js:373-374` menghapus `DevToolsActivePort` saat start (build rilis). `settings.json` dihapus oleh migrasi. Uninstall juga menghapus keduanya (`installer.nsh:9-10`). |
| N6 helper bisa ditimpa | **Diterima** (dicatat). ACL folder `resources` tidak berubah (pemilik, SYSTEM, Administrators). |
| L2 isi email | **Tertutup** | `gmail.js:14-15, 114-117`: `q` mencari di sisi Gmail; `format=full` hanya untuk kandidat. Lihat N7 untuk celah di pola kata kunci. |
| I1 handler izin | **Tertutup** | `main.js:351-352`. |

### Uninstall: token dan keamanan

- **Tidak bocor ke command line.** `ExecWait` hanya mengirim `--uninstall-cleanup`. Token dibaca dari `gmail.dat` oleh proses itu sendiri.
- **Tidak bocor ke log.** Tidak ada logging di kode. Body revoke berisi token dalam POST HTTPS, bukan di URL.
- **Tidak menggantung saat offline.** `revoke` memakai `AbortSignal.timeout(10000)` (`gmail.js:66`). Bila gagal, `logout()` tetap menghapus `gmail.dat` dan mengembalikan `revoked: false`. Proses selesai dengan `app.exit(0)` di blok `finally`.
- **Tetapi offline berarti token tidak tercabut dan tidak ada pesan.** Itu dicatat sebagai N8.

### Uji kebocoran regex OTP

Saya menjalankan `summary()` dengan Gmail tiruan (fetch tiruan, tanpa jaringan) dan memeriksa subjek yang tampil di UI. Berkas uji dibuat di folder sementara dan sudah dihapus.

| Subjek | OTP terdeteksi | Kode tampil di UI |
|--------|----------------|-------------------|
| Kode verifikasi Anda | ya | tidak (disamarkan) |
| G-771204 is your Google verification code | ya | tidak (`G-••••`) |
| Kode login Anda 384719 | ya | tidak (`••••`) |
| **Your login code is 482913** | **tidak** | **ya, utuh** |
| **Sign-in code: 591038** | **tidak** | **ya, utuh** |
| **Your code is 220871** | **tidak** | **ya, utuh** |
| Diskon 50% hari ini | tidak | — (bukan kode) |
| Invoice INV-449920, Pesanan #88213 | tidak | angka tampil, tapi bukan kode OTP |

Catatan: dalam output ada baris ganda untuk setiap pesan. Itu artefak dari fetch tiruan yang mengembalikan pesan yang sama untuk INBOX dan SPAM, bukan bug aplikasi.

### Temuan terbuka

**N7 (Sedang, wajib diperbaiki sebelum rilis): kode OTP tampil utuh di subjek.**
- Penyebab: `otp.js:5` (`KEYWORD`) dan `gmail.js:15` (`OTP_QUERY`) tidak memuat kata `code`. Subjek seperti "Your login code is …" tidak dianggap OTP. Akibatnya subjek ditampilkan apa adanya (`gmail.js:203`, `renderer.js:248`), dan kode tidak dihitung dalam jumlah OTP.
- Melanggar OTP-3 (tampilkan kode seminimal mungkin).
- Saran (dua lapis, pilih keduanya):
  1. Tambahkan `code` ke `KEYWORD` (`otp.js:5`) dan `"code"` ke `OTP_QUERY` (`gmail.js:15`), termasuk `login code`, `sign-in code`, `your code`.
  2. Di `gmail.js:203`, samarkan angka ≥4 digit pada subjek dan pengirim untuk **semua** email, bukan hanya OTP: `maskCodes(subject)` tanpa syarat `otp`. Pengirim yang tampil pun ikut disamarkan.
- Tambahkan kasus ini ke `test/app.test.js` (tiga subjek di atas harus tidak menampilkan digit).

**N8 (Rendah): uninstall saat offline tidak memberi tahu.**
- `installer.nsh:7` tidak memeriksa kode keluar `ExecWait` (hasilnya di `$0`). `gmail.dat` tetap dihapus, jadi token tetap berlaku di Google tanpa peringatan.
- Saran: periksa `$0`; bila bukan 0, tampilkan `MessageBox` yang menyebut `myaccount.google.com/permissions` untuk mencabut akses manual. Jangan menunda penghapusan `gmail.dat`, karena itu menyimpan token di disk.

**N9 (Info): komentar `installer.nsh:2` tidak akurat.** Kunci enkripsi `safeStorage` di Windows berasal dari DPAPI, bukan dari `Local State`. Ini tidak mengubah keamanan. `notes.dat` dan `settings.dat` sengaja dipertahankan setelah uninstall dan tetap terenkripsi DPAPI untuk pengguna yang sama.

### Keputusan

- **Belum layak rilis:** N7 (sedang), wajib diperbaiki dan diuji ulang (`node --test`, e2e rilis).
- **Boleh dirilis setelah N7:** N8 dan N9 rendah/info. N8 sebaiknya masuk, karena biayanya kecil.
- **Di luar cakupan review ini:** uninstall sungguhan (akan diuji Raffi), `npm audit` live, advisori Electron.

---

## Review build 18:24 (upgrade)

**Keputusan keamanan: tidak ada temuan keamanan sedang atau tinggi yang terbuka.** Temuan rendah N8 bisa dirapikan tanpa menunda rilis.
**Keputusan rilis: belum layak rilis.** Alasannya bukan keamanan, tapi bug fungsional di renderer (lihat F1) yang membuat suite e2e gagal 5 dari 28 cek.

### Pencocokan file terpasang dengan build

| Berkas | Terpasang | Build (`dist`) | Source |
|--------|-----------|----------------|--------|
| Installer | `a9b6bf1e…b096a4` (SHA256 cocok dengan yang diberikan) | sama | — |
| `resources\app.asar` | `70c39af7…69731` | `70c39af7…69731` (sama) | `src/` identik dengan isi asar |
| `resources\MediaHelper.ps1` | `de100702…1fcdc` | — | sudah **tidak sama** (lihat F2) |
| `Notch Windows.exe` | `14dc50e0…26d30` | `14dc50e0…26d30` (sama) | — |

### Verifikasi perbaikan

| ID | Status | Bukti |
|----|--------|-------|
| N7 subjek OTP | **Tertutup** | `otp.js:5` (`code` masuk KEYWORD); `gmail.js:15` (OTP_QUERY); `gmail.js:207-208` (`maskCodes` untuk subjek dan pengirim di semua email). Uji kebocoran ulang (Gmail tiruan, 9 subjek OTP termasuk "Your login code is …", "Sign-in code: …", "Your code is …", "Security code …", "Sandi sekali pakai …"): **semua kode tersamarkan, 0 digit tersisa di subjek.** Catatan: skrip uji saya sempat melaporkan "8 of 9" karena pencocokan nama yang keliru; hasil di atas sudah dicek ulang per baris. Email non-OTP seperti nomor invoice juga ikut tersamarkan. Itu berlebihan tapi aman. `node --test`: 20/20 lulus; `test/app.test.js:253-257` memuat kasus N7. |
| N8 pencabutan Gmail | **Tertutup dengan catatan** (lihat N8 di bawah) | `main.js:336-352`: kode keluar 0 (dicabut), 2 (belum dicabut), 3 (gagal). `installer.nsh:9-16`: `ExecWait` menyimpan kode keluar di `$0`; peringatan hanya bila `$0 != 0`; `/SD IDOK` berarti uninstall senyap tanpa pesan. Token tidak masuk command line (hanya `--uninstall-cleanup`), tidak ada logging, dan timeout 10 detik (`gmail.js:145`) mencegah macet saat offline. |
| N9 Local State | **Ditarik.** Klaim saya salah. `Local State` memang berisi `os_crypt.encrypted_key` (diperiksa; hanya nama kunci yang saya baca). Kunci itu dilindungi DPAPI, jadi isi `installer.nsh:2-3` dan `RELEASE.md` benar. |

### N8: HTTP 400 dianggap sudah tercabut (`gmail.js:148`)

- Kode: `revoked = res.ok || res.status === 400`.
- Google biasanya membalas 400 `invalid_token` untuk token yang sudah dicabut atau kedaluwarsa. Saya tidak bisa memverifikasi ini secara online di sandbox ini, jadi berlaku sebagai dugaan.
- Risikonya: 400 untuk alasan lain (misalnya permintaan rusak) akan membuat aplikasi melaporkan "tercabut" padahal token masih berlaku di Google. Permintaan kami well-formed, jadi kemungkinannya kecil.
- Saran: terima 400 hanya bila body JSON berisi `error: "invalid_token"`. Selain itu `revoked = false`. Perubahan ini kecil dan tidak memblokir rilis.

### Tinjauan IPC seek (MEDIA-1)

Jalur: renderer (`renderer.js:286-287`, hanya dari seret atau klik bar) → `preload.js:18` → `media:seek` (`main.js:308`, lewat `handle()` sehingga pengirim diperiksa) → `seekCommand` (`media.js:11-15`) → stdin helper.

- **Validasi:** `state.active`, `state.canSeek`, dan `state.duration` berasal dari helper, bukan dari renderer. Argumen harus `Number.isInteger`, `0 ≤ s ≤ floor(duration)`. String, NaN, Infinity, dan angka besar seperti 1e21 ditolak sebelum apa pun dikirim.
- **Injeksi:** string yang dikirim hanya `seek <bilangan bulat>`, tanpa karakter baris baru atau teks dari pengguna. Helper memakai regex ketat `^seek ([0-9]{1,6})$` (`MediaHelper.ps1:117`); perintah lain jadi no-op. Tidak ada `Invoke-Expression`.
- **Batas di helper:** target = `StartTime + s` dan ditolak bila melewati `EndTime` (`MediaHelper.ps1:105-113`).
- **Kegagalan:** renderer memanggil `mediaCommand('refresh')` bila seek gagal, sehingga UI kembali ke posisi nyata.
- **Terhadap MEDIA-1:** seek menambah satu perintah dengan argumen di luar daftar `play/pause/next/previous`. Perintah ini terdefinisi dan argumennya tervalidasi, jadi saya nilai **aman**. Persyaratan `SECURITY-REQUIREMENTS.md` (MEDIA-1) perlu diperbarui agar mencantumkan seek dengan aturan validasi di atas.

### Temuan fungsional (bukan keamanan) yang memblokir rilis

**F1 (wajib diperbaiki, pemilik: Naufal): `ReferenceError: SHORT is not defined`.**
- Lokasi: `src/renderer/renderer.js:145` memakai `SHORT[state.next.key]`, tapi `SHORT` tidak didefinisikan di mana pun.
- Dampak: setiap pembaruan jadwal salat melempar error sebelum label pil diisi. Label pil tetap "—". Ini sudah ikut terpasang di build 18:24.
- Akibat di e2e (suite dev, 23/28 lulus): "pil ringkas tampil" gagal; "tidak ada error di renderer" gagal (error berulang); "catatan dihapus" dan "panel menciut kembali" gagal, kemungkinan efek lanjutan dari error yang sama. Tidak saya pastikan satu per satu.
- Juga gagal: "pertama dibuka: panel menanyakan izin lokasi" dan "panel melebar … (520x391)". Ukuran panel sekarang 300x226 (`main.js:14`), jadi cek ukuran di e2e sudah tidak sesuai. Penyebab pastinya belum saya pastikan.

**F2 (wajib dicatat, pemilik: Naufal): source berubah setelah build 18:24.**
- `src/main/autohide.js` (baru), `main.js`, `media.js`, `gmail.js`, `renderer.js`, `index.html`, `style.css`, dan `native/MediaHelper.ps1` (18:31) berbeda dari yang ada di `app.asar` build 18:24. Build 18:24 dan installer yang sudah terpasang **tidak** memuat fitur ini.
- Fitur baru: auto-sembunyi panel; deteksi aplikasi layar penuh lewat `SHQueryUserNotificationState` dan Win32 (`GetForegroundWindow`, `GetWindowRect`, `MonitorFromWindow`) yang dideklarasikan di memori lewat `DefineDynamicAssembly` (tidak ditulis ke disk). Pesan baru `{type:'fullscreen'}` dari helper.
- Saya memindai cepat, tanpa tinjauan penuh: tidak ada `exec`, `eval`, `Function(`, atau `shell.*` baru di `autohide.js`. Hook uji di `main.js:99-123` (`test-input.json`, cursor/fullscreen palsu) hanya aktif bila `NOTCH_DATA_DIR` terisi, sehingga mati di build rilis (`testInput` mengembalikan `null` untuk build terpaket). Pesan `fullscreen` dari helper diterima lewat callback internal, bukan IPC renderer.
- Tindakan: build berikutnya harus ditinjau ulang secara penuh. Tinjauan ini hanya berlaku untuk build 18:24.

### Yang belum bisa diverifikasi pada build ini

- **M1 pada build ini (port debug rilis):** kode tidak berubah (`main.js:408-410`), tetapi cek e2e rilis belum bisa dijalankan. Aplikasi terpasang sedang aktif (sejak 18:27) dan memegang kunci instance tunggal pada profil `%APPDATA%\NotchWindows` yang juga dipakai build rilis (karena build rilis mengabaikan `NOTCH_DATA_DIR`). Uji rilis di `scripts/e2e.js` bisa menjalankan aplikasi dengan profil asli. Saran: tutup aplikasi, lalu jalankan cek port debug rilis, atau ubah `e2e.js` agar build rilis hanya menjalankan cek port debug tanpa profil.
- **Uninstall:** tidak dijalankan (sesuai instruksi; untuk Raffi).
- **`npm audit` live**, advisori Electron.

### Keputusan

- **Keamanan:** tidak ada temuan sedang atau tinggi yang terbuka. N7 tertutup. N8 rendah (saran pada `gmail.js:148`). N9 ditarik. Seek aman, dengan pembaruan MEDIA-1.
- **Rilis:** **belum layak.** Blokir: F1 dan suite e2e harus lulus penuh (28/28). Setelah F1 beres, jalankan ulang suite dan cek port debug rilis dengan aplikasi tertutup. Setelah itu build bisa dirilis dari sisi keamanan.

---

## Review build 18:44

**Keputusan rilis: belum layak.** Satu blokir keamanan baru (N10): kode OTP yang terlihat seperti tanggal atau tahun tidak tersamarkan, padahal aturan Anda mewajibkan kode 6–8 digit tersamarkan. Perbaikannya kecil. Sisanya tidak memblokir. Uji port debug rilis belum dijalankan (lihat bagian "Belum dicek").

### Pencocokan file

| Berkas | Hasil |
|--------|-------|
| Installer `NotchWindows-Setup-1.0.0.exe` 18:44 | SHA256 `33ae0831…eb3053` **cocok** dengan yang diberikan Fatih. Isi installer tidak saya ekstrak (tidak ada 7z); pencocokan isinya lewat `dist` yang dibangun pada menit yang sama. |
| `dist\win-unpacked\resources\app.asar` 18:44 | `src/` dan `assets/` identik dengan source saat ini (diff `-rq`). |
| `resources\MediaHelper.ps1` build | SHA256 `3a78f86e…` **sama** dengan `native/MediaHelper.ps1` saat ini. |
| `Notch Windows.exe` (dist) | Dibangun 18:44. |
| Aplikasi terpasang | **Masih 18:24** (Nadin sedang memasang upgrade). Empat proses `Notch Windows` aktif. Belum dicocokkan. |

### Verifikasi perbaikan dan bagian baru

| Item | Status | Catatan |
|------|--------|---------|
| F1 `SHORT is not defined` | **Tertutup** | Tidak ada lagi `SHORT` di `src/`. |
| N8 (`gmail.js:37`) | **Tertutup** | Hanya `400` dengan `error === "invalid_token"` yang dianggap tercabut. Galat lain, termasuk body non-JSON, dianggap gagal (`.catch(() => ({}))`). |
| autohide (`autohide.js`) | **Aman** | Murni logika waktu dan posisi; tidak ada I/O, jaringan, atau proses. Sembunyi saat layar penuh atau `userHidden`. |
| Deteksi fullscreen Win32 | **Aman** | Lihat detail di bawah. Tidak ada proses atau skrip baru: masih proses helper yang sama. |
| Polling kursor (`main.js:113-133`, 60 ms) | **Aman** | Membaca posisi kursor secara lokal, tidak dicatat, tidak dikirim. Hook uji (`testInput`) hanya aktif bila `testDataDir` terisi, yaitu mode dev (`main.js:99-110`); pada build terpaket `testDataDir` null, jadi hook tidak aktif. |
| `setShape` dan klik tembus (`main.js:67-69`) | **Aman (statis)** | Mode pill: bentuk 160×30; mode open: `setShape([])`, yang menurut dokumentasi Electron mengembalikan jendela ke persegi. Klik di luar pill diteruskan ke aplikasi di bawahnya. Verifikasi runtime belum dilakukan. |
| Parallax (`renderer.js:98-131`) | **Aman** | Hanya perhitungan `transform` CSS dari posisi kursor di dalam panel. Tidak ada `innerHTML`, tidak ada jaringan, dan `prefers-reduced-motion` dihormati. |
| Hover tab (`renderer.js:79-96`) | **Aman** | Hanya memanggil `showView` lokal. |
| Aset baru | **Aman** | `assets/kaaba.webp` masuk asar dan identik dengan source; tanpa metadata GPS atau pengarang (diperiksa). `design/` tidak masuk asar maupun installer. |
| CSP | **Tidak berubah** | `index.html:5`: `connect-src 'none'`, `img-src 'self' data:`. Latar `url("../../assets/kaaba.webp")` lolos CSP. |

### Deteksi fullscreen Win32 (`MediaHelper.ps1`)

- **Cara memanggil:** P/Invoke dideklarasikan lewat `DefineDynamicAssembly` dan `DefinePInvokeMethod` di memori (`Run`, tidak ditulis ke disk). DLL yang dipakai hanya sistem: `shell32.dll` (`SHQueryUserNotificationState`) dan `user32.dll` (`GetForegroundWindow`, `GetWindowRect`, `GetClassName`, `GetWindowLong`, `MonitorFromWindow`, `GetMonitorInfo`).
- **Hanya membaca:** tidak ada panggilan yang mengubah jendela atau proses lain.
- **Tidak ada proses atau skrip baru:** tetap satu helper PowerShell yang sama, dengan argumen yang sama (`media.js:26`).
- **Data:** hasilnya hanya boolean `{type:'fullscreen', value}` ke stdout helper, lalu ke `onFullscreen` di proses utama (`media.js:42`). Tidak sampai ke renderer lewat IPC. Nama kelas jendela dibaca hanya untuk dibandingkan di memori dan tidak dicatat.
- **Catatan minor (Info):** buffer `AllocHGlobal` (16 dan 40 byte) tidak dibebaskan. Hanya sekali per proses helper, tidak berpengaruh ke keamanan.

### Seek (ulang, sejak 18:24)

Tidak berubah sejak tinjauan 18:24, dan tetap aman: validasi di `media.js:11-15`, regex helper `^seek ([0-9]{1,6})$` (`MediaHelper.ps1:176`), dan target dibatasi `EndTime` (`MediaHelper.ps1:169`). Perubahan `media.js` 18:31 hanya menambahkan `onFullscreen`.

### Uji kebocoran OTP (bagian Bug #3)

Setiap kasus diuji dalam satu run tersendiri (satu pesan per Gmail tiruan), sehingga tidak ada kontaminasi antar kasus. Uji dibuat di folder sementara dan sudah dihapus.

| Subjek | OTP | Hasil yang tampil | Status |
|--------|-----|-------------------|--------|
| Kode verifikasi Anda (kode di body) | ya | Kode verifikasi Anda | ok (kode tidak di subjek) |
| Your verification code is 7751234 | ya | …is •••• | ok (7 digit) |
| Kode: 90211833 | ya | Kode: •••• | ok (8 digit) |
| Verification code 1234 | ya | …code •••• | ok (4 digit) |
| Kode OTP 12345 | ya | Kode OTP •••• | ok (5 digit) |
| Sign-in code: 591038 | ya | Sign-in code: •••• | ok |
| Your login code 384 719 | ya | …code •••• | ok (3+3) |
| G-771204 is your Google verification code | ya | •••• is your Google … | **ok, pola G-XXXXXX tersamarkan** |
| Kode AB12CD untuk login | ya | Kode •••• untuk login | ok (alfanumerik) |
| Sandi sekali pakai 662017 | ya | …pakai •••• | ok |
| Security code 553311 | ya | Security code •••• | ok |
| Kode login 4821 | ya | Kode login •••• | ok |
| **Kode login 20240517** | **tidak** | **Kode login 20240517** | **BOCOR (N10)** |
| **Kode login 2024** | **tidak** | **Kode login 2024** | **BOCOR (N10)** |
| Login 482913 dari perangkat baru | tidak | Login •••• dari … | ok |
| Tagihan 482913 jatuh tempo | tidak | Tagihan •••• … | ok |
| Kode promo 123456 | tidak | Kode promo •••• | ok |
| Verify your email, order 482913 | tidak | …order •••• | ok |
| Kode ref G-123456 | tidak | Kode ref •••• | ok |
| Your PIN is 4821 | tidak | Your PIN is 4821 | **BOCOR (N11)** (4 digit, tanpa kata kunci) |
| Total Rp 482913 | tidak | Total Rp 482913 | tampil (uang, disengaja) |

Ringkasan: 6–8 digit dan pola `G-XXXXXX` tersamarkan di semua kasus kecuali yang terlihat seperti tahun atau tanggal (N10).

### Temuan baru

**N10 (Sedang, blokir rilis): kode yang terlihat seperti tahun atau tanggal tidak tersamarkan.**
- Penyebab: `otp.js:19-21` (`isDateLike`) menganggap `19xx`/`20xx` (4 digit) dan `20YYMMDD` (8 digit) sebagai tanggal, sehingga `looksLikeCode` gagal. Akibatnya email dengan kata kunci tetapi kodenya seperti tanggal **tidak** dianggap OTP (`otp.js:32-33`), dan masking non-OTP (`otp.js:48-60`) juga melewatinya karena `isDateLike`.
- Dampak: kode 8 digit berpola `20YYMMDD` atau 4 digit `19xx`/`20xx` tampil utuh di subjek. Peluangnya kecil, tapi melanggar aturan Anda (6–8 digit harus tersamarkan).
- Saran: bila subjek memuat kata kunci OTP (`KEYWORD`), jangan terapkan pengecualian tanggal. Pada `maskCodes(…, false)`, jika `hasKeyword(text)`, samarkan semua deret 4–8 digit. Lalu tambahkan kasus `Kode login 20240517` dan `Kode login 2024` ke `test/app.test.js`.

**N11 (Rendah): kode 4 digit tanpa kata kunci tampil.**
- Contoh: `Your PIN is 4821`. Di luar aturan 6–8 digit, dan email semacam ini bukan OTP menurut definisi. Tidak wajib, tapi perbaikan N10 juga bisa menyamarkan 4 digit bila ada kata sandi seperti `PIN`/`password`.

### Keputusan

- **Keamanan (kode baru, fullscreen, polling, setShape, parallax, aset):** tidak ada temuan keamanan baru selain N10 dan N11.
- **Rilis: belum layak** karena N10. Setelah N10 diperbaiki dan kasus uji ditambahkan, build bisa dirilis dari sisi keamanan.

### Belum dicek

- **Uji port debug rilis:** tidak dijalankan. Aplikasi terpasang (18:24) masih aktif dengan empat proses dan memegang kunci instance tunggal. `Notch Windows.exe` di `dist` memakai profil asli (`NOTCH_DATA_DIR` diabaikan build terpaket), jadi menjalankannya sekarang bentrok dengan kunci atau menyentuh data pengguna. Sesuai instruksi, menunggu kabar Fatih setelah Nadin selesai.
- **Verifikasi runtime** untuk `setShape` (klik tembus) dan parallax: belum.
- **Aplikasi terpasang vs build 18:44:** belum, karena upgrade belum selesai.
- **Uninstall:** tidak dijalankan (untuk Raffi).
- **`npm audit` live** dan advisori Electron: belum.
- **e2e dev:** 60/60 lulus (data sementara, tidak menyentuh profil asli). `e2e-media` tidak dijalankan karena menjeda musik pengguna.

---

## Review build 18:56 (statis)

**Keputusan (bagian statis): belum layak rilis.** Satu temuan sedang baru (N12): nomor referensi bisa membocorkan kode OTP di kasus sempit. Perbaikannya satu baris dan sejalan dengan N10 yang sudah diblokir. Setelah itu, bagian statis layak. Bagian runtime menunggu kabar Fatih setelah Nadin selesai.

### Pencocokan file

| Berkas | Hasil |
|--------|-------|
| Installer `NotchWindows-Setup-1.0.0.exe` 18:56 | SHA256 `cbe63259…4b97a12` **cocok** dengan yang diberikan. Isinya tidak diekstrak (tanpa 7z). |
| `dist\win-unpacked\resources\app.asar` 18:55 | `src/` dan `assets/` identik dengan source saat ini. |
| `app.asar` terpasang (18:56) | SHA256 prefix `ab3d08f8…` **sama** dengan `dist`. |
| `MediaHelper.ps1` build | `3a78f86e…` **sama** dengan `native/MediaHelper.ps1`. |
| `npm test` | 28/28 lulus. |

### Verifikasi perbaikan

| ID | Status | Bukti |
|----|--------|-------|
| N10 kode seperti tahun/tanggal | **Tertutup** | `otp.js:34-37`: jika kata kunci ada di subjek, pengirim, atau cuplikan, email dianggap OTP bila ada deret 4+ digit (`ANY_CODE`) atau kode `G-…`, tanpa pengecualian tanggal. Uji: `Kode login 20240517` dan `Kode login 2024` → tersamarkan. |
| N11 PIN, passcode, kode akses | **Tertutup** | `otp.js:5` (KEYWORD) dan `otp.js:12` (ALNUM) memuat `pin`, `passcode`, `kode akses`, `kode keamanan`. Uji: `Your PIN is 4821`, `PIN 482913`, `Passcode 4821 …`, `Kode akses 662017` → tersamarkan. |
| Pengecualian nomor referensi | **Sebagian: ada celah (N12)** | Lihat di bawah. |

### Uji kebocoran OTP (satu pesan per run)

| Subjek (body/cuplikan/pengirim) | Hasil tampil | Status |
|---|---|---|
| Kode verifikasi Anda (kode 482913 di body) | Kode verifikasi Anda | ok (kode tidak di subjek) |
| Kode login 20240517 | Kode login •••• | ok (N10) |
| Kode login 2024 | Kode login •••• | ok (N10) |
| Your PIN is 4821 | Your PIN is •••• | ok (N11) |
| PIN 482913 | PIN •••• | ok (N11) |
| Passcode 4821 untuk masuk | Passcode •••• untuk masuk | ok (N11) |
| Kode akses 662017 | Kode akses •••• | ok (N11) |
| **Order #123456 kode login 482913** | Order #•••• kode login •••• | ok |
| **Resi 20240517 OTP** | Resi •••• OTP | ok |
| Kode login 482913 | Kode login •••• | ok |
| Login 482913 dari perangkat baru (tanpa kata kunci) | Login •••• dari perangkat baru | ok |
| G-771204 is your Google verification code | •••• is your Google verification code | ok (G-XXXXXX) |
| Kode AB12CD untuk login | Kode •••• untuk login | ok (alfanumerik) |
| Your login code 384 719 | Your login code •••• | ok (3+3) |
| Kode: 90211833 | Kode: •••• | ok (8 digit) |
| Verification code 1234 | Verification code •••• | ok (4 digit) |
| Kode promo 123456 | Kode promo •••• | ok (over-mask) |
| Kode ref G-123456 | Kode ref •••• | ok |
| Verify your email, order 482913 | (masked) | ok |
| Hai (cuplikan: "Kode Anda 482913") | Hai | ok (kata kunci di cuplikan) |
| Hai (pengirim: "Kode 482913") | pengirim tersamarkan | ok (kata kunci di pengirim) |
| **Order #482913 dikirim** (body: "Kode verifikasi: " tanpa angka) | **Order #482913 dikirim** | **BOCOR (N12)** |
| Order #482913 untuk login (tanpa kata kunci sama sekali) | tampil | disengaja (nomor referensi) |
| No. 482913 - login / Tagihan 482913 jatuh tempo / Pesanan #88213 | tampil | disengaja |
| Pembayaran 20240517 berhasil (tanpa kata kunci) | tampil | disengaja (tanggal) |
| Total Rp 482913 | tampil | disengaja (nominal) |

Ringkasan: 6–8 digit dan `G-XXXXXX` tersamarkan di semua kasus OTP. Kata kunci di subjek, pengirim, atau cuplikan membuat semua angka tersamarkan. Nomor referensi hanya terbaca bila email tidak memuat kata kunci di subjek, pengirim, atau cuplikan.

### Analisis penyalahgunaan pengecualian nomor referensi

**Bisa disalahgunakan, tapi sempit.** Pengecualian (`otp.js:54`, `REFERENCE_BEFORE`, dipakai di `otp.js:65`) hanya berlaku di jalur masking non-OTP. Ia gagal bila:
1. Kode ditulis setelah penanda (`#`, `No.`, `Order`, `Resi`, `Tagihan`, dan seterusnya) di subjek, **dan**
2. Subjek, pengirim, dan cuplikan tidak memuat kata kunci, **dan**
3. Body memuat kata kunci tetapi **tidak memuat angka sama sekali**, sehingga `isOtp` (`otp.js:38-40`) tetap `false`.

Contoh `Order #482913 dikirim` dengan body `Kode verifikasi: ` tampil utuh. Kasus ini jarang, tetapi pengirim bisa membuatnya, dan melanggar aturan 6–8 digit tersamarkan.

**N12 (Sedang, blokir rilis): pengecualian referensi tetap berlaku padahal email memuat kata kunci di body.**
- Penyebab: `gmail.js:207-208` memanggil `maskCodes(subject, otp)` dengan `otp` saja, tanpa melihat kata kunci di body.
- Saran (satu baris, dua pemanggilan): `const hide = otp || hasKeyword(body);` lalu `maskCodes(subject, hide)` dan `maskCodes(from, hide)`. Dengan begitu, pengecualian referensi hanya berlaku bila tidak ada kata kunci sama sekali di email.
- Tambahkan uji `Order #482913 dikirim` + body `Kode verifikasi: ` → tersamarkan, dan `Order #482913 untuk login` tanpa kata kunci → tetap terbaca.

### Keputusan (bagian statis)

- **N10 dan N11: tertutup.**
- **N12: sedang, blokir rilis.** Setelah satu baris perbaikan dan uji tambahan, bagian statis layak.
- Pengecualian nomor referensi itu sendiri (tanpa kata kunci sama sekali) tidak membocorkan OTP sesuai definisi. Ini keputusan desain yang disetujui Fatih.

### Belum dicek (runtime, menunggu kabar Fatih setelah Nadin selesai)

- Port debug rilis (aplikasi terpasang masih berjalan; build terpaket mengabaikan `NOTCH_DATA_DIR`, jadi uji rilis memakai profil asli).
- Klik tembus (`setShape`) dan parallax.
- Isi installer (tidak diekstrak).
- Uninstall (untuk Raffi), `npm audit` live.

## Review build 19:57 (final)

**Keputusan: layak rilis dari sisi keamanan**, dengan dua catatan di bawah. Semua temuan sedang sudah tertutup. N12 tertutup, dan uji runtime rilis lulus.

### Pencocokan file

| Berkas | Hasil |
|--------|-------|
| Installer `NotchWindows-Setup-1.0.0.exe` | SHA256 `10ef4b15…79a2ac` **cocok** dengan yang diberikan. Isinya tidak diekstrak (tanpa 7z). |
| `dist\win-unpacked\resources\app.asar` | SHA256 prefix `dcffd01b…` **sama** dengan `app.asar` terpasang. |
| `src/` dan `assets/` dibanding asar | 12 berkas `src/`, semua **identik** (diekstrak ke folder sementara, lalu dihapus). |
| `npm test` | **29/29 lulus**, termasuk uji N12 (`test/app.test.js:454`). |

### Hook uji mati di build terpaket

- `main.js:21`: `testDataDir = app.isPackaged ? null : …`. Di build terpaket, `testInput()` (`main.js:113-114`) mengembalikan `null`, sehingga `cursorPoint()` memakai kursor asli.
- Bukti runtime: hover dengan kursor asli membuka panel (`618,0-918,226`) dan menutupnya lagi setelah kursor pergi (`688,0-848,38`). Tidak ada file uji yang dipakai.

### Uji runtime (build rilis, aplikasi terpasang ditutup dulu atas izin Fatih)

| Uji | Hasil |
|-----|-------|
| Port debug di rilis (`--remote-debugging-port=9333`) | Proses keluar dengan **exit 1**, tidak ada port yang listen. |
| Pipe debug (`--remote-debugging-pipe`) | Keluar dengan **exit 1**. |
| Klik tembus (`setShape`, `main.js:74`) | Pill 160×30 (region `0,0-160,30`). Titik di dalam region (768,10) mengenai notch. Titik di dalam kotak jendela tetapi di luar region (700,35) dan (840,33) mengenai desktop (`Progman`). **Lulus.** |
| Parallax | Kontrol: kursor sama, selang 1,5 s, berbeda **3 dari 7.600** sampel piksel (noise timer). Kursor dipindah: berbeda **47 dari 7.600**. Ada perubahan kecil, tetapi bukti ini **lemah**; saya tidak bisa memastikan efeknya dari screenshot. Kode `renderer.js:98-131` hanya memakai `transform` CSS. |

### N12 dan tabel kebocoran OTP

Memakai `isOtp`, `hasKeyword`, dan `maskCodes(subject, hide)` dengan `hide = otp || hasKeyword(body) || hasKeyword(snippet)`, seperti `gmail.js:210-213`.

| Subjek (body/cuplikan) | Tampil | Status |
|---|---|---|
| Order #482913 dikirim (body "Kode verifikasi: ") | Order #•••• dikirim | **ok (N12 tertutup)** |
| Order #482913 dikirim (body "Kode verifikasi: 482913") | Order #•••• dikirim | ok |
| Order #482913 dikirim (cuplikan "Kode verifikasi") | Order #•••• dikirim | ok |
| Order #482913 untuk login (tanpa kata kunci) | tampil | disengaja |
| Kode login 20240517 / Kode login 2024 | Kode login •••• | ok (N10) |
| Your PIN is 4821 / PIN 482913 / Passcode 4821 untuk masuk / Kode akses 662017 | tersamarkan | ok (N11) |
| Resi 20240517 OTP | Resi •••• OTP | ok |
| Order #123456 kode login 482913 | Order #•••• kode login •••• | ok |
| Pesanan #88213 dikirim / Pembayaran 20240517 berhasil / Total Rp 482913 / No. 482913 - login / Tagihan 482913 jatuh tempo | tampil | disengaja (tanpa kata kunci) |

Hasil: 6–8 digit dan kode `G-XXXXXX` tersamarkan di semua kasus OTP. Tidak ada kebocoran dalam tabel ini.

### Pemeriksaan IPC

- Ada 19 handler `ipcMain` (`handle()` di `main.js:324`, memeriksa pengirim dan membatasi tipe dan panjang argumen): `init`, `window:pin`, `window:collapse`, `window:animated`, `window:editing`, `notes:list/add/update/remove`, `settings:save`, `location:forget`, `location:consent`, `media:command`, `media:seek`, `gmail:setClient/login/logout/refresh/open`.
- Preload (`preload.js`) hanya memanggil `invoke` dan `on` yang dibungkus dengan nama kanal tetap. `ipcRenderer` tidak diekspor mentah.
- Catatan: saya tidak punya daftar handler tertulis dari build sebelumnya, jadi "tidak ada handler baru" saya nyatakan dari membaca kode, bukan dari diff.

### Catatan keputusan

1. **`npm audit --omit=dev` belum dijalankan live** (tidak ada akses registry). Temuan L1 hanya di rantai dev `electron-builder`, dan sudah diterima di README. Jalankan sekali saat online sebelum rilis, sesuai DEP-2.
2. **Uninstall** belum diuji (untuk Raffi). Advisori Electron juga belum dicek.

### Belum dicek

- Isi installer (tidak diekstrak).
- Uninstall sungguhan (Raffi).
- `npm audit` live dan advisori Electron.

## Pasca-login Gmail (build 19:57, akun Gmail asli tersambung)

Batasan: isi email tidak dibuka, token tidak didekripsi, dan akun Google pengguna tidak diakses.

| No | Poin | Hasil | Bukti |
|----|------|-------|-------|
| 1 | Penyimpanan terenkripsi | **Lulus** | `gmail.dat` (316 byte) diawali `v10` (format safeStorage/DPAPI). Pencarian pola token dan secret (`refresh_token`, `access_token`, `client_secret`, `ya29.`, `1//`, `GOCSPX`, `Bearer`) di seluruh `%APPDATA%\NotchWindows` (rekursif, termasuk `settings.dat`, `Local State`, Local Storage, Code Cache, GPUCache, Session Storage, Network): **0 berkas cocok**. |
| 2 | Log, command line, source, dist | **Lulus** | Tidak ada file log di `%APPDATA%\NotchWindows`. `console.*` di `src/`: 0. Command line 4 proses: tidak ada pola token, hanya flag Chromium standar. Source dan asar: hanya nama field (`client_secret`, `access_token`, `refresh_token`), tanpa nilai. Tidak ada client ID atau secret literal di source. Tiga match `1//` di `Notch Windows.exe` berupa string 15–17 karakter tanpa kata kunci auth di sekitarnya, bukan token. |
| 3 | Scope | **Lulus** | Satu-satunya scope: `https://www.googleapis.com/auth/gmail.readonly` (`src/main/gmail.js:8`), dipakai di URL otorisasi (`gmail.js:110`). |
| 4 | Port loopback setelah login | **Lulus** | Server dibuat dengan `listen(0, '127.0.0.1')` (`gmail.js:59`) dan ditutup setelah callback atau timeout (`gmail.js:38`). Tidak ada socket LISTEN yang dimiliki proses Notch (`Get-NetTCPConnection` dan `netstat`). |
| 5 | Pindai sebelum push | **Belum siap push** | Lihat temuan di bawah. |

### Catatan dari poin 1

- `%TEMP%` berisi 93 folder sisa uji `notch-test-*` dan `notch-e2e-*`. Pencarian rekursif di sana: 0 cocok. Namun `notch-e2e-zivPBb` memuat `gmail.dat`, `settings.dat`, dan `test-input.json` dari profil uji. Disarankan dibersihkan; saya tidak menghapusnya.

### Pindai repo sebelum push (commit `dab0e68`, branch `main`, 57 file, sekitar 21,7 MB)

**Harus diubah atau dikeluarkan sebelum push:**
- `QA-REPORT.md` baris 5: path user Windows lokal. Ganti dengan `C:\Users\<user>\...`.
- `QA-REPORT.md` baris 120: path user lokal dan path folder agent. Hapus atau samarkan.

**Perlu peninjauan manusia (belum saya buka):**
- `screenshots/` (7 PNG) dan `design/*.png` (sekitar 17 MB dari total). Isinya tidak saya periksa karena aturan tidak membaca isi email. Yang perlu dilihat: `screenshots/4-gmail.png` (mungkin memuat email asli) dan `screenshots/1-salat.png` (mungkin memuat kota atau lokasi). Bila ada data asli, ganti dengan data demo atau keluarkan dari repo.

**Sudah aman:**
- `.gitignore` sudah memuat `node_modules/`, `dist/`, `test-output/`, `.env`, `.env.*`, `client_secret*.json`, `credentials*.json`, `token*.json`, dan `*.dat`. Tidak ada berkas dari daftar itu yang ter-track.
- Tidak ada secret, token, atau email pengguna di file yang ter-track. Pencarian nama pengguna, domain email, dan pola token: nihil (kecuali nama field dan teks contoh di dokumen review).

**Disarankan ditambahkan ke `.gitignore`:** `*.log`, `*.wav` (`QA-REPORT.md:120` menyebut audio uji), dan `screenshots/` bila tidak lolos peninjauan.

### Temuan baru (informasi, tidak memblokir)

- **Flag `--allow-file-access-from-files` pada proses renderer.** Terlihat di command line proses renderer. Tidak ada di source; `webSecurity: true` (`src/main/main.js:182`). String flag itu ada di biner Electron, jadi kemungkinan default Electron saat `loadFile` (`main.js:191`), tetapi belum saya konfirmasi. Dampak: renderer bisa membaca berkas `file://` lain. Mitigasi yang ada: CSP `connect-src 'none'` dan sandbox. Minta Naufal memverifikasi.

### Belum dicek

- Isi screenshot dan `design/*.png` (perlu peninjauan manusia).
- Uninstall (Raffi), `npm audit` live, dan advisori Electron.

## Review build 22:40 (statis)

Build: `dist\NotchWindows-Setup-1.0.0.exe`, SHA256 `0935f5a9…9671a58` (cocok dengan yang diberikan). Commit `620a8db` di cabang `fix/akses-file-dan-otp`, belum di-push. Review statis, tanpa menjalankan aplikasi dan tanpa mengakses Gmail. Nadin menguji Gmail asli.

**Keputusan keamanan: layak.** Fuse, CSP, scope, dan penyamaran OTP lulus. **Siap push: belum**, menunggu peninjauan manusia atas `screenshots/4-gmail.png` (lihat poin 5).

| No | Poin | Hasil | Bukti |
|----|------|-------|-------|
| 1 | Fuse di exe | **Lulus** | `GrantFileProtocolExtraPrivileges` **Disabled**. Dibaca dengan `@electron/fuses read` dari `dist\win-unpacked\Notch Windows.exe`: RunAsNode, EnableNodeOptionsEnvironmentVariable, EnableNodeCliInspectArguments, EnableCookieEncryption: Disabled. OnlyLoadAppFromAsar: Enabled. EnableEmbeddedAsarIntegrityValidation: Disabled (tidak diatur di `package.json`). Satu fuse tanpa nama di alat ini: Enabled. |
| 2 | CSP baru | **Lulus** | `index.html:5`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Tanpa `unsafe-inline` dan `unsafe-eval`. Catatan: `frame-ancestors` di meta diabaikan browser; tidak berdampak karena tidak ada pembingkaian. |
| 3 | Penyamaran tidak melemah | **Lulus** | Lihat tabel di bawah dan `npm test` **34/34** lulus. |
| 4 | Scope | **Lulus** | Hanya `gmail.readonly` (`gmail.js:8`). Endpoint yang dipakai: `GET /labels/INBOX` (labels.get, termasuk `threadsUnread`), `GET /messages` (daftar), `GET /messages/{id}` (metadata atau full), dan `POST` ke token dan revoke OAuth. Tidak ada endpoint tulis Gmail (modify, send, trash, batchModify) dan tidak ada `threads` list. |
| 5 | Pindai secret di `620a8db` | **Lulus, dengan satu catatan** | Baris tambahan: 0 cocok (GOCSPX, ya29., 1//, client ID, PEM, client_secret atau refresh_token berisi nilai, path user, nama pribadi). HEAD: hanya nama pola di dokumen review. Path user di `QA-REPORT.md` sudah `<user>` di HEAD. **Catatan:** `screenshots/4-gmail.png` berubah di commit ini (21711 → 22359 byte). Isinya belum saya buka (aturan: tidak membaca isi email). Perlu peninjauan manusia sebelum push. |

### Poin 3: perubahan `otp.js` dan `gmail.js`

- **Penyamaran (`gmail.js:210`):** `hide = otp || [subject, from, snippet, body].some(hasKeyword)`. Sebelumnya `hide` tidak memperhitungkan kata kunci di subjek dan pengirim, jadi sekarang lebih ketat. Badge OTP (`isOtp`) tidak lagi menjadi syarat penyamaran.
- **Kandidat isi penuh:** pencarian Gmail `OTP_QUERY` kini memuat `pin`, sehingga semua kata kunci di `KEYWORD` tercakup. Email yang memuat kata kunci di isi selalu diambil dalam format penuh, jadi `hide` konsisten dengan isi yang ditampilkan.
- **Uji:** `npm test` 34/34. Tabel di bawah dihitung dengan fungsi yang sama seperti `gmail.js:210`.

| Mode | Subjek (isi) | Badge | Tampil | Status |
|---|---|---|---|---|
| [penuh] | Order #482913 dikirim (`Kode verifikasi: `, tanpa angka) | tidak | Order #•••• dikirim | **ok, tanpa badge tetap tersamar** |
| [penuh] | Order #482913 dikirim (`Kode verifikasi: 482913`) | ya | Order #•••• dikirim | ok |
| [penuh] | Order #482913 dikirim (`Your PIN: 4821`) | ya | Order #•••• dikirim | ok |
| [penuh] | Update tagihan (`Tagihan 482913 dan kode verifikasi: Anda`) | tidak | Update tagihan | ok (digit tidak ditampilkan) |
| [penuh] | Kode verifikasi Anda (`Masukkan 482913 dalam 5 menit`) | ya | Kode verifikasi Anda | ok (kode di isi) |
| [penuh] | Halo (`Kode verifikasi Anda 665544.`) | ya | Halo | ok |
| tanpa isi | Kode login 20240517 | ya | Kode login •••• | ok |
| tanpa isi | Your PIN is 4821 | ya | Your PIN is •••• | ok |
| tanpa isi | Resi 20240517 OTP | tidak | Resi •••• OTP | ok |
| tanpa isi | Order #123456 kode login 482913 | ya | Order #•••• kode login •••• | ok |
| tanpa isi | Passcode 4821 untuk masuk | ya | Passcode •••• untuk masuk | ok |
| tanpa isi | Kode akses 662017 | ya | Kode akses •••• | ok |
| tanpa isi | Kode verifikasi Order #123456 | tidak | Kode verifikasi Order #•••• | ok |
| tanpa isi | Promo 482913 | tidak | Promo •••• | ok |
| tanpa isi | Order #482913 untuk login (tanpa kata kunci) | tidak | tampil | disengaja (nomor referensi) |
| tanpa isi | Pesanan #88213 dikirim / Pembayaran 20240517 berhasil / Total Rp 482913 | tidak | tampil | disengaja (tanpa kata kunci) |

Hasil: tidak ada digit OTP yang tampil di baris mana pun. Nomor referensi hanya tampil bila email tidak memuat kata kunci sama sekali, sesuai desain. Untuk email tanpa badge yang memuat kata kunci (baris pertama), subjek tetap tersamar.

Catatan: "tanpa isi" berarti isi tidak diambil. Ringkasan hanya menampilkan subjek dan pengirim, tidak pernah isi, jadi isi yang tidak diambil tidak bisa bocor. Baris "tanpa isi" dengan kata kunci hanya di isi tidak diperlukan selama `OTP_QUERY` mencakup kata kunci tersebut (sudah demikian).

### Poin 5: yang perlu ditinjau sebelum push

- `screenshots/4-gmail.png`: diubah di commit `620a8db`. Perlu dicek manusia: bila berisi email atau pengirim asli, ganti dengan data demo atau keluarkan.
- `QA-REPORT.md` (perubahan belum di-commit, 25 baris dari uji Gmail Raffi): tidak memuat path pribadi maupun isi email. Keputusan ada di tangan Raffi apakah dimasukkan ke commit. Isinya menyatakan "BELUM LAYAK RILIS" untuk bagian Gmail asli.
- `scripts/e2e.js` menyalin Electron ke folder sementara untuk menguji fuse. Tidak ada path pengguna di dalamnya.

### Belum dicek

- Isi installer tidak diekstrak (tanpa 7z). Fuse dibaca dari exe di `dist\win-unpacked`, bukan dari exe di dalam installer.
- Pengujian runtime Gmail asli: Nadin.
- Uninstall (Raffi), `npm audit` live, dan advisori Electron.

## Review build 22:51 (statis)

Build: `dist\NotchWindows-Setup-1.0.0.exe`, SHA256 `c85f7574…dbc21d` (cocok dengan yang diberikan). Commit `50a062a` di `fix/akses-file-dan-otp`, belum di-push. Halaman dimuat lewat `app://notch` (`src/main/appProtocol.js`), fuse `GrantFileProtocolExtraPrivileges` tetap Disabled.

**Keputusan keamanan: layak.** Protokol `app://` aman: traversal ditolak, hak istimewa skema minimal, CSP tetap berlaku, dan navigasi ke skema lain diblokir. Temuan flag debug (poin 3) risikonya rendah dan tidak memblokir. **Siap push: belum.** Dua hal dari 22:40 masih terbuka: `screenshots/4-gmail.png` perlu ditinjau manusia, dan `QA-REPORT.md` berubah di working tree belum di-commit.

| No | Poin | Hasil | Bukti |
|----|------|-------|-------|
| 1 | Path traversal `appProtocol.js` | **Lulus** | URL harus `app:` dengan host `notch`. Path didekode satu kali, lalu ditolak bila mengandung `\`, `:`, atau NUL. `path.resolve` dicek ulang: hasil harus berada di `src/renderer/` atau `assets/`, dan ekstensi harus ada di daftar. Uji 35/35 (`test/app.test.js:540-554`). Ditolak: `../`, `%2e%2e`, `%2e%2e%2f`, `%252e%252e` (tetap literal), `%5C` dan `\`, `C:/`, `:ads`, `src/main/`, `node_modules/`, `dist/`, `file://`, `https://`, dan `src/renderer/%2e%2e/main/main.js`. Diizinkan: `index.html`, `style.css`, `kaaba.webp`. |
| 1b | Symlink | **Tidak diperiksa dengan `realpath`** | Dalam paket asar tidak ada symlink. Risiko rendah: menyiapkan symlink butuh tulis ke folder aplikasi, yang sudah berarti hak user yang sama. |
| 1c | MIME | **Lulus** | Tipe tetap per ekstensi dan `x-content-type-options: nosniff`. SVG ada di daftar, tetapi tidak ada SVG di folder yang dilayani (`assets/`: `icon.png`, `kaaba.webp`; `src/renderer/`: html, js, css). |
| 1d | Skema privileged | **Lulus (minimal)** | `registerSchemesAsPrivileged`: hanya `standard: true, secure: true` (`main.js:52`). Tidak ada `supportFetchAPI`, `corsEnabled`, atau `bypassCSP`. |
| 1e | CSP untuk `app://` | **Lulus** | Meta CSP di `index.html:5` berlaku untuk dokumen `app://` karena tidak di-bypass. |
| 2 | Navigasi dan `window.open` | **Lulus** | `setWindowOpenHandler` → `deny` (`main.js:189`). `will-navigate` → `preventDefault` (`main.js:190`). Semua permission ditolak (`main.js:474-475`). `frame-src` dan `child-src` `'none'`, jadi subframe ke skema lain tidak bisa dimuat. Pemeriksa pengirim IPC (`main.js:326`) cocok dengan `rendererUrl` = `app://notch/src/renderer/index.html`. |
| 4 | Diff `50a062a` dan pindai secret | **Lulus** | Baris tambahan: 0 cocok (GOCSPX, ya29., 1//, client ID, PEM, nilai client_secret atau refresh_token, path user, nama pribadi). HEAD: hanya nama pola di dokumen review. |

### Poin 3: `e2e:packaged` dan flag debug

**Fakta dari kode:**
- `scripts/e2e-packaged.js:39` mengganti nama salinan paket menjadi `electron.exe`, lalu menjalankannya dengan `--remote-debugging-port` (baris 43) dan `NOTCH_DATA_DIR` (baris 43).
- Guard `app.isPackaged && debugRequested` (`main.js:459`) dan pengabaian `NOTCH_DATA_DIR` (`main.js:21`) bergantung pada `app.isPackaged`. Salinan dengan nama itu menjalankan debug port dan memakai `NOTCH_DATA_DIR`, jadi guard tidak aktif. Sesuai temuan Naufal.
- Mekanisme internal `app.isPackaged` di Electron tidak bisa saya verifikasi offline. Yang saya verifikasi: pola nama di skrip dan konfirmasi dari skrip itu sendiri.

**Penilaian risiko: rendah (defense-in-depth), tidak memblokir rilis.** Penyerang perlu eksekusi kode sebagai user yang sama. Dengan hak itu, DPAPI sudah bisa didekripsi (per-user), dan berkas data bisa dibaca langsung. Guard ini melindungi dari kesalahan dan dari penyerang tanpa hak user, bukan dari penyerang dengan hak user. Dampak salinan: CDP ke renderer memberi akses ke `window.notch` (`init`, `gmail:logout`, `gmail:setClient`). Token tetap di proses utama, jadi tidak terbaca dari renderer. `NOTCH_DATA_DIR` membuat salinan memakai data sendiri.

**Mitigasi proporsional (pilihan untuk Naufal):**
- **(a) Guard tidak bergantung nama exe:** anggap paket bila `app.isPackaged || fs.existsSync(path.join(process.resourcesPath, 'app.asar'))`. Salinan dengan nama apa pun tetap punya `app.asar`, jadi guard aktif. Dev (`electron .`) tidak punya `app.asar` di `resourcesPath`. Dipakai untuk `testDataDir` dan guard debug. Perlu diuji ulang di dev dan rilis.
- **(b) Fuse:** `EnableNodeCliInspectArguments`, `RunAsNode`, dan `EnableNodeOptionsEnvironmentVariable` sudah Disabled (dibaca dari exe pada 22:40). Ini menutup `--inspect` dan `ELECTRON_RUN_AS_NODE`, tetapi tidak menutup `--remote-debugging-port` (switch Chromium). `OnlyLoadAppFromAsar` Enabled tidak mencegah salinan dengan asar sendiri.
- **(c) `e2e-packaged`:** setelah (a), skrip ini tidak bisa lagi memakai rename. Pilihan: (i) uji CDP dijalankan pada build uji yang ditandai terpisah, bukan rilis; atau (ii) uji port debug tetap di e2e rilis (exit 1, sudah ada), dan uji layout dan IPC dipindah ke mode dev yang sudah 60/60.

### Catatan lain

- Metadata author commit memuat alamat email pribadi. Itu bukan secret, tetapi keputusan ada di pemilik repo sebelum push.

### Belum dicek

- Runtime build 22:51 (Nadin).
- Isi installer tidak diekstrak (tanpa 7z).
- Uninstall (Raffi), `npm audit` live, dan advisori Electron.

## Review adzan

Commit: `c408261` di `main` (belum di-push). Installer: `dist\NotchWindows-Setup-1.0.0.exe`, SHA256 `3459c505…4dc194ae` (cocok). `app.asar` terpasang di `%LOCALAPPDATA%\Programs\Notch Windows\resources\app.asar` sama dengan `dist\win-unpacked\resources\app.asar` (`7857afe5…`). Review statis dan uji unit/protokol (`node --test` **39/39** lulus + uji tambahan 17 kasus traversal/ADS); aplikasi terpasang sedang berjalan sehingga uji e2e runtime tidak dijalankan ulang.

**Keputusan keamanan: layak rilis** (tidak ada temuan sedang atau tinggi). Siap push untuk fitur adzan, dengan catatan lama dari review 22:40/22:51 tetap berlaku jika belum dipastikan (`screenshots/4-gmail.png` sudah diperbarui lewat `scripts/screenshots.js` berdata contoh, dan `npm audit` live / advisori Electron belum dijalankan).

| No | Poin | Hasil | Bukti & Catatan |
|----|------|-------|------------------|
| 1 | CSP `media-src` | **Lulus** | `src/renderer/index.html:5` memakai `media-src app:` (tanpa `http:`, `https:`, `file:`, `data:`, atau `blob:`). Di `src/renderer/renderer.js:566`, `playAdzan` juga memvalidasi `/^app:\/\/notch\//.test(cmd.src)`. Catatan info: `media-src 'self'` lebih ketat lagi, namun `appProtocol.js` sudah menolak host selain `notch`. |
| 2 | Ganti suara adzan (`adzan:choose` & `installCustom`) | **Lulus** (2 catatan info) | **Dialog:** `main.js:433-452` tidak menerima path dari renderer; path diambil dari `dialog.showOpenDialog` (hook `test.chooseFile` nonaktif di build rilis karena `testDataDir` `null` saat `app.isPackaged`). **Ekstensi & ADS:** `adzan.js:76` mewajibkan `.mp3` (`path.extname(source).toLowerCase() === '.mp3'`), sehingga ADS seperti `a.mp3:stream` atau `a.mp3:$DATA` ditolak. **Ukuran:** `adzan.js:79-80` menolak berkas kosong (`0`) dan `> 20 MB` (`MAX_BYTES`). **Magic bytes & MIME:** `looksLikeMp3` (`adzan.js:67-71`) mengecek panjang ≥ 4 serta header `ID3` atau sync 11-bit MPEG (`0xff` & `0xe0`); saat disajikan `appProtocol.js:61` mengirim `content-type: audio/mpeg` + `x-content-type-options: nosniff`. **Nama file & penyalinan:** `installCustom` menyalin secara atomik (`.tmp` → `renameSync`) ke nama tetap `adzan-custom.mp3` di `%APPDATA%\NotchWindows\adzan\`, bukan merujuk berkas asli. Nama asli (`basename.slice(0, 60)`) hanya disimpan untuk tampilan via `textContent` (`renderer.js:494`). Penolakan tidak menimpa berkas lama. **Penyajian:** hanya lewat `app://notch/user/adzan.mp3`; `connect-src 'none'` mencegah JS membaca isinya lewat `fetch`/XHR. **Info:** `fs.statSync` (`adzan.js:77`) mengikuti symlink dan ada jeda teoretis sebelum `readFileSync`, namun risiko rendah karena path dipilih pengguna lokal lewat dialog OS dan isi tetap harus lolos `looksLikeMp3` + tidak bisa dibaca JS. |
| 3 | IPC baru (play, stop, test, volume, settings) | **Lulus** | Semua handler memakai `handle()` (`main.js:360-365`) yang memverifikasi `event.senderFrame.url === 'app://notch/src/renderer/index.html'`. Tidak ada IPC renderer → main untuk `play` atau `stop`: `play` satu arah main → renderer (`send('adzan', adzanCmd)` / `init`), `stop` lokal di renderer. `adzan:test` (`main.js:430-432`) memvalidasi `volume` dengan `number(volume, 0, 100)` + `Math.round`. `adzan:choose` dan `adzan:reset` tanpa argumen renderer. `settings:save` (`main.js:408-429`) memakai `adzan.parseSettings` (`adzan.js:21-42`): `adzanEnabled` & `adzanQuietFullscreen` boolean, `adzanVolume` integer `0..100`, `adzanPrayers` objek 5 key wajib (`fajr`, `dhuhr`, `asr`, `maghrib`, `isha`) boolean (key ekstra dibuang), dan `adzanCustom` diabaikan sehingga tidak bisa dipalsukan renderer. |
| 4 | `appProtocol.js` untuk audio | **Lulus** | `parse()` (`appProtocol.js:24-33`) mewajibkan `app://notch` dan menolak `\`, `:`, serta `\0` setelah satu kali `decodeURIComponent`. `/user/adzan.mp3` dipetakan tetap ke `path.join(userDir, 'adzan-custom.mp3')`; URL `/user/...` lain ditolak (`null` → 404). Path lain dibatasi ke `src/renderer/` atau `assets/` dengan ekstensi whitelist (`.mp3` ditambahkan sebagai `audio/mpeg`). Hanya metode `GET` dilayani; `parseRange` (`appProtocol.js:47-54`) memvalidasi satu rentang `bytes=a-b` dalam batas berkas (206 Partial Content). Uji 17 URL traversal/ADS/skema luar ditolak. |
| 5 | `.gitignore` & pindai secret/path pribadi | **Lulus** | `.gitignore:43` memuat `assets/adzan/*.mp3`; `git ls-files` mengonfirmasi tidak ada `.mp3` yang ter-track (tetap ikut `app.asar` build lokal). Pindai diff `c408261` untuk secret (`GOCSPX`, `ya29.`, `1//`, `AIza`, `client_secret`, `refresh_token`) dan path user Windows lokal: nihil. `screenshots/5b-adzan.png` dicek visual dan bersih dari data pribadi. (Catatan: metadata author commit tetap memuat email pengembang seperti commit sebelumnya.) |

### Belum dicek pada review adzan

- Uji e2e adzan di runtime (`npm run e2e` dan `npm run e2e:packaged`) tidak dijalankan karena aplikasi terpasang sedang aktif; cakupan e2e dilihat dari kode `scripts/e2e.js` dan `scripts/e2e-packaged.js`.
- `npm audit` live dan advisori Electron belum dicek.

## Review notifikasi notch

Commit: `c58f022` di `main` (belum di-push). Installer `dist\NotchWindows-Setup-1.0.0.exe` SHA256 `9d3761d5…6cecff09` (cocok). Isi `dist\win-unpacked\resources\app.asar` (`aea93bc0…`) diekstrak ke folder sementara (sudah dihapus): semua berkas `src/` dan `assets/` **identik** dengan source commit. Aplikasi terpasang saat review masih build adzan (`7857afe5…`), jadi upgrade Nadin belum tercermin di `%LOCALAPPDATA%\Programs\Notch Windows`. Review statis; `npm test` **57/57** lulus. `otp.js` tidak berubah sejak `50a062a`, jadi tabel kebocoran OTP sebelumnya tetap berlaku.

**Keputusan keamanan: layak rilis** (tidak ada temuan sedang atau tinggi). Siap push dari sisi secret.

| No | Poin | Hasil | Bukti & Catatan |
|----|------|-------|------------------|
| 1 | Teks pemberitahuan tanpa OTP/subjek/pengirim, dirender sebagai teks | **Lulus** | Semua teks konstan di proses utama: `'OTP baru'` (`main.js:136`), `'Gmail perlu dihubungkan ulang'`, `` `${n} email baru` `` (`alerts.js:136`), `` `Waktu ${item.name}` `` (nama dari konstanta `PRAYERS`, `prayer.js:25`). Kota tidak lagi ikut. `gmail.summary()` hanya menambah `inboxIds` (id saja); `mailEvents` hanya membandingkan id. Lencana hanya `!`, angka (maks `99+`), atau `•`. Renderer memakai `textContent` untuk `pill-text` dan `pill-badge` (`renderer.js:37,41`); tidak ada `innerHTML`/`insertAdjacentHTML` di renderer. Teks dipotong 60 karakter (`alerts.js:8,25`). |
| 2 | Hook uji mati di build terpaket | **Lulus** (residu rendah lama) | `testDataDir = app.isPackaged ? null : NOTCH_DATA_DIR` (`main.js:27`); `testInput()` mengembalikan `null` tanpa `testDataDir`, sehingga `inject`, kursor/fullscreen/jam uji, dan `chooseFile` tidak aktif. Guard `NOTCH_E2E` (`main.js:29`) hanya di dev. Tidak ada argumen CLI yang mengaktifkan hook. `scripts/testenv.js`, `spy-*.js`, dan `e2e*.js` tidak ada di `app.asar` (`files` = `src`, `assets`, `package.json`). Fuse: `RunAsNode`, `EnableNodeOptionsEnvironmentVariable`, `EnableNodeCliInspectArguments`, `GrantFileProtocolExtraPrivileges` Disabled; `OnlyLoadAppFromAsar` Enabled. **Residu (rendah, sama seperti review 22:51):** salinan folder aplikasi dengan exe diganti nama `electron.exe` membuat `app.isPackaged` false, sehingga hook aktif kembali (justru cara kerja `e2e-packaged`). Butuh hak tulis/eksekusi user yang sama, yang sudah bisa membaca DPAPI; dampak `inject` hanya teks konstan. Mitigasi tetap opsional (guard berbasis `resourcesPath/app.asar`). |
| 3 | IPC `alert:open` dan `alert:seen` | **Lulus** | Keduanya lewat `handle()` (`main.js:445`) yang memeriksa `event.senderFrame.url === rendererUrl`. `alert:open` (`main.js:482`) tanpa argumen; tab diambil dari antrean di proses utama, bukan dari renderer. `alert:seen` (`main.js:490`) memvalidasi `tab` terhadap whitelist `['prayer','mail','settings']`; dampak penyalahgunaan maksimal menghapus lencana. `push()` di `alerts.js` juga menolak `tab` di luar whitelist. |
| 4 | `app.asar` bebas Notification/toast | **Lulus** | Grep `Notification|toast|showNotification` di `src/` asar: hanya komentar dan nama pengaturan `notifications`. `Notification` dihapus dari `require('electron')`. Notification web tetap ditolak oleh `setPermissionRequestHandler`/`setPermissionCheckHandler` → `false` (`main.js:639-640`). |
| 5 | `npm audit` penuh | **Lulus** (dev-only) | Live: 12 temuan (11 moderate, 1 high `tar`), semuanya rantai `electron-builder` (`app-builder-lib`, `@electron/asar`, `glob`, `minimatch`, `rimraf`, `temp`, `tar`, dll.). `npm audit --omit=dev`: **0**. `npm ls --omit=dev`: hanya `adhan@4.4.6`; `node_modules` di asar hanya `adhan`. Catatan: `tar` high berisiko di mesin build (ekstraksi arsip saat build), bukan di aplikasi; perbarui `electron-builder` bila ada versi tanpa temuan. |
| 6 | Secret dan path pribadi di diff | **Lulus** | Pindai `git show c58f022` (`GOCSPX`, `ya29.`, `1//0`, `AIza`, `client_secret`, `refresh_token`, `BEGIN`, path `C:\Users\…`, email): nihil di isi diff. `assets/adzan/*.mp3` tetap di-ignore (`.gitignore:43`), tidak ada `.mp3`/`.dat`/`.env` di `git ls-files`. Metadata author commit tetap memuat email pengembang (keputusan pemilik repo). |

### Belum dicek pada review notifikasi notch

- Runtime build ini (Nadin sedang memasang): tampilan pemberitahuan, klik ke tab, dan hash `app.asar` terpasang setelah upgrade.
- Isi installer (tidak ada 7z); fuse dibaca dari `dist\win-unpacked\Notch Windows.exe`.
- Advisori Electron 45.x.
- Uninstall (bagian Raffi).

## Review runtime build c58f022 (instalasi di D:\)

Build `c58f022` terpasang (upgrade Nadin) di `D:\OpenBot\Notch\Notch Windows` (per-user, entri uninstall `/currentuser`). ACL hanya dibaca, tidak diubah.

**Keputusan: boleh push.** Kode commit bersih. Satu temuan **sedang** (N13) ada di lokasi instalasi pada mesin ini, bukan di kode. Perbaiki ACL/lokasi sebelum mesin ini dipakai sehari-hari, dan pertimbangkan perubahan konfigurasi installer untuk rilis.

| No | Poin | Hasil | Bukti & Catatan |
|----|------|-------|------------------|
| 1 | ACL folder instalasi dan induknya | **Gagal → N13 (sedang)** | `D:\` memakai ACL bawaan root: `Authenticated Users` **Modify** (mewarisi ke subfolder/berkas), `Users` Read/Execute. `D:\OpenBot`, `D:\OpenBot\Notch`, folder aplikasi, `resources\`, `Notch Windows.exe`, `app.asar`, dan `MediaHelper.ps1` semuanya mewarisi **Modify untuk Authenticated Users**. Mesin ini punya dua akun lokal aktif lain (akun sandbox, anggota `Users`, otomatis Authenticated Users). |
| 2 | Instalasi lama di `%LOCALAPPDATA%\Programs\Notch Windows` | **Lulus** | Folder sudah tidak ada. Entri `HKCU\...\Run` `id.notchwindows.app` menunjuk ke `D:\OpenBot\Notch\Notch Windows\Notch Windows.exe`; tidak ada entri HKLM Run, RunOnce, atau shortcut Startup. Hanya satu entri uninstall. Semua proses yang berjalan dari path D:\. |
| 3a | Hash terpasang = dist | **Lulus** | `app.asar` `aea93bc0…` = dist; `Notch Windows.exe` `174e86e0…` = dist; `MediaHelper.ps1` `3a78f86e…` = `native/`. Installer `9d3761d5…` sesuai. |
| 3b | Port debug ditolak | **Lulus** | Exe terpasang dengan `--remote-debugging-port=9333` dan `--remote-debugging-pipe`: exit **1**, port 9333 tidak pernah listen (guard berjalan sebelum kunci instance tunggal). Kontrol tanpa flag: exit 0 (instance kedua). Tidak ada port listen milik proses aplikasi. |
| 3c | Tidak ada toast, pemberitahuan hanya teks | **Lulus (statis pada asar terpasang)** | Asar terpasang identik dengan asar dist yang sudah dipindai di "Review notifikasi notch": tidak ada `Notification`/toast, teks pemberitahuan konstan dirender lewat `textContent`. Tampilan visual tidak saya amati; QA Nadin lulus. |

### N13 (sedang): folder instalasi bisa diubah semua akun terautentikasi

**Risiko:** akun lain di mesin ini (termasuk akun sandbox) dapat mengganti `app.asar` (fuse `EnableEmbeddedAsarIntegrityValidation` mati, jadi asar palsu diterima), `MediaHelper.ps1` (dijalankan PowerShell oleh aplikasi), `Notch Windows.exe`, atau menaruh DLL di folder aplikasi. Kodenya lalu berjalan sebagai pengguna utama saat login (entri Run), dengan akses ke DPAPI dan token Gmail. Ini eskalasi antarakun, termasuk keluar dari sandbox. Penyerang dengan akun yang sama tidak bertambah kemampuannya (di `%LOCALAPPDATA%` pun ia bisa menulis).

**Rekomendasi (tidak saya jalankan):**
1. Paling sederhana: uninstall lalu pasang ulang ke lokasi bawaan `%LOCALAPPDATA%\Programs\Notch Windows` (ACL hanya user, SYSTEM, Administrators).
2. Atau perketat ACL folder induk aplikasi, misalnya `D:\OpenBot\Notch`, dari PowerShell/CMD admin: putus pewarisan (`icacls "D:\OpenBot\Notch" /inheritance:r`), lalu beri `(OI)(CI)F` hanya untuk akun pengguna (pakai SID), `SYSTEM`, dan `Administrators`, plus `Users:(OI)(CI)RX` bila perlu. Periksa dulu apakah folder itu dipakai aplikasi lain.
3. Untuk installer rilis (Naufal): pada mode per-user, set `nsis.allowToChangeInstallationDirectory: false`, atau tambahkan langkah di `build/installer.nsh` yang memperketat ACL direktori pilihan. Pertimbangkan juga fuse `EnableEmbeddedAsarIntegrityValidation` dan verifikasi hash `MediaHelper.ps1` sebelum dijalankan (pertahanan berlapis, tidak menutup penggantian exe/DLL).

**Info:** renderer masih membawa `--allow-file-access-from-files` (bawaan Electron). Hak tambahan `file://` sudah dimatikan oleh fuse `GrantFileProtocolExtraPrivileges`, dan halaman dimuat lewat `app://`, jadi tidak ada perubahan risiko.

### Efek samping uji

- Satu instance kedua tanpa flag dijalankan sebagai kontrol. Akibatnya panel aplikasi yang berjalan terbuka (handler `second-instance` → `openPinned`). Aplikasi tidak ditutup dan tidak di-uninstall.

### Belum dicek

- Tampilan pemberitahuan dan klik ke tab secara visual (mengandalkan QA Nadin).
- Riwayat notifikasi Windows (Action Center) untuk app id ini.
- Advisori Electron 45.x dan uninstall (Raffi).

## Review ulang N14–N17 (commit 36096ad)

Commit `36096ad` di `main` (belum di-push). Installer `dist\NotchWindows-Setup-1.0.0.exe` SHA256 `4350409e…1d81063aad71e8b` (cocok). `dist\win-unpacked\resources\app.asar` (`2059db54…`) diekstrak ke folder sementara (sudah dihapus): semua berkas `src/` dan `assets/` yang di-track **identik** dengan commit. `MediaHelper.ps1` build = `native/`, dan `helperHash.json` cocok. Fuse: `EnableEmbeddedAsarIntegrityValidation` dan `OnlyLoadAppFromAsar` Enabled; `RunAsNode`, `NODE_OPTIONS`, inspect CLI, dan `GrantFileProtocolExtraPrivileges` Disabled. `npm test` **104/104** lulus. Review hanya-baca; build ini tidak dipasang (aplikasi terpasang saat review masih build `c58f022`, `aea93bc0…`, di `%LOCALAPPDATA%\Programs`).

**Keputusan: LAYAK** untuk lanjut QA (tidak ada temuan sedang/tinggi terbuka).

| Temuan | Status | Bukti |
|--------|--------|-------|
| **N14** `gmail.modify` bisa mengirim/memindahkan ke Sampah | **Tertutup** (residu rendah) | Login bawaan hanya `gmail.readonly` (`gmail.js` `SCOPE = READONLY_SCOPE`). `gmail.modify` hanya diminta lewat `gmail:enableMarkRead` (incremental auth, `include_granted_scopes=true`). Persetujuan parsial: scope dicatat dari respons Google; tanpa `gmail.modify` fitur tetap mati, dan tanpa izin baca token baru tidak disimpan. Fitur aktif hanya bila `gmailMarkRead === true` **dan** token memuat `gmail.modify` (`markReadState`); `settings:save` tidak bisa menyalakannya. `markRead` dengan token readonly ditolak (`code: 'scope'`, diuji). Endpoint tulis tetap hanya `batchModify` + `removeLabelIds: ["UNREAD"]`. Teks UI (`index.html:188`), komentar `gmail.js`, dan `SECURITY-REQUIREMENTS.md` OAUTH-4/8 kini jujur menyebut kirim email dan Sampah. **Residu (rendah):** mematikan fitur tidak mencabut `gmail.modify` di Google (sudah dijelaskan di UI; pencabutan lewat Keluar → Hubungkan lagi). Saran opsional: tombol "Cabut izin" = revoke + login ulang readonly. |
| **N15** ReDoS `stripHtml` | **Tertutup** | HTML dipotong 50 KB, blok style/script/head/komentar dibuang dengan `indexOf`, dan pola tag memakai `[^<>]`. Uji ulang 200 KB adversarial (`<`, `<b`, `<style`, `<styles`, `<!--`, campuran, `<br`, `&#`, atribut tak tertutup): **0–3 ms** (sebelumnya 9,6–39 detik). `extractText` dengan 50 bagian HTML × 200 KB: 41 ms. `REFERENCE_BEFORE` kini hanya memeriksa 40 karakter sebelum angka; regex-nya ber-anchor `$`, jadi hasil penyamaran tidak berubah (diuji). |
| **N16** `icacls /reset /T` pada folder pilihan | **Tertutup** | `harden-acl.ps1` keluar dengan kode 11 bila nama folder terakhir bukan persis `Notch Windows`; installer menampilkan peringatan khusus kode 11. Pemeriksaan ACL saat runtime (`integrity.js`) tetap memberi peringatan di notch. |
| **N17** Gmail selalu `/u/0` | **Tertutup** | `mailUrl()` memakai `https://mail.google.com/mail/u/?authuser=<alamat>` dari `users.getProfile` (boleh dengan readonly). Alamat divalidasi regex, hanya disimpan di memori, dan di-`encodeURIComponent`. Tanpa alamat, jatuh ke `/u/0`. Tetap lewat `browser.open` → `safeUrl`. |
| **Hook uji** (`testhooks.js`) | **Tertutup** | Hook `google`, `browserLog`, `helper`, dan `installDir` mati bila `fromAsar`, tanpa folder uji, atau bila folder uji = `%APPDATA%\NotchWindows` (diuji). `fakeGoogleUrl` hanya menerima `http://127.0.0.1:<1-65535>` tanpa path (8 variasi uji: path, subdomain `127.0.0.1.evil`, https, localhost, port 0/70000, newline → ditolak). |
| **Residu `test-input.json`** di salinan paket (`electron.exe` + `NOTCH_DATA_DIR`) | **Diterima (rendah)** | Hanya aktif bila exe disalin dan diganti nama sehingga `app.isPackaged` false. Itu butuh proses dengan hak user yang sama, yang sudah bisa membaca DPAPI dan juga sudah bisa membuka port debug di salinan itu (residu lama review 22:51). Hook ini hanya mengatur kursor, jam, layar penuh, pemberitahuan konstan, dan pilihan berkas adzan (tetap lewat validasi `.mp3`/magic bytes), serta tidak mengirim data keluar. Saran perbaikan nanti (tidak memblokir): beri `testInput()` guard yang sama terhadap folder data asli seperti `testhooks.js`. |

**Lain-lain:** tabel kebocoran OTP di pop-up (`gmail.read`, Gmail tiruan) — 13/13 kasus tersamarkan, termasuk 8 digit mirip tanggal, `G-XXXXXX`, PIN, kode di pengirim, kode berspasi, `<b>`, entitas `&#55;`, kode dipecah `<span>`, kode setelah 50 KB sampah, `<style>` tak tertutup, dan referensi lebih dari 40 karakter sebelum kode. Pindai secret dan path pribadi `36096ad`: hanya path contoh `C:\Users\x` di tes; tidak ada `.png`, `.mp3`, `.dat`, atau `.env` di commit. `design/` (`kaaba-bright-bg.png`, preview) masih di luar commit.

### Belum bisa dicek statis

- Layar persetujuan Google sungguhan: incremental auth, persetujuan parsial, dan scope yang benar-benar diberikan.
- Chrome sungguhan dengan beberapa akun (`authuser=`), dan perlakuan argumen `--`.
- `harden-acl.ps1` di installer terpasang (kode 0/10/11) dan fuse integritas asar saat runtime.
- UI pop-up dan teks izin (QA Nadin).
- Isi installer (tidak ada 7z), advisori Electron 45, dan uninstall (Raffi).

## Review mode ringkas (ea2eca9..c779fd8, origin/main 4555191)

Review statis hanya-baca terhadap `ea2eca9` sampai `c779fd8`, ditambah commit dokumen `db7338a` dan `4555191`. Tidak ada build yang dipasang dan tidak ada yang di-push. `package.json` dan lockfile tidak berubah di rentang ini, jadi tidak ada dependensi baru. `npm test` lulus **119/119**. Pindai secret dan path pribadi di diff: 0 temuan. `helperHash.json` cocok dengan `native/MediaHelper.ps1` (`e2924a9e…`).

**Keputusan: LAYAK RILIS, dengan catatan.** Tidak ada temuan tinggi. N18 (sedang) tidak membocorkan data, tetapi sebaiknya diganti sebelum aplikasi dibagikan lebih luas atau dipakai di perangkat kantor yang memakai EDR (alat pemantau keamanan perusahaan).

| ID | Keparahan | Temuan | Lokasi | Saran |
|----|-----------|--------|--------|-------|
| **N18** | Sedang | **Pola helper mirip keylogger PowerShell bagi antivirus/EDR.** Helper berjalan sebagai PowerShell tersembunyi dan mendeklarasikan Win32 di memori (`DefineDynamicAssembly` + `DefinePInvokeMethod`). Isinya `GetAsyncKeyState` + `GetForegroundWindow`, lalu `GetAsyncKeyState` dipanggil berulang tiap sekitar 20 ms. Kombinasi ini hampir sama dengan pola keylogger PowerShell yang umum dikenal (misalnya `Get-Keystrokes` di PowerSploit), walaupun yang dibaca hanya tombol mouse 1, 2, dan 4. Di mesin ini Microsoft Defender (signature 1.463.656.0) tidak mendeteksi apa pun: pindai berkas bersih dan tidak ada deteksi dalam 14 hari selama e2e berjalan. EDR lain belum diuji. Dampaknya bisa berupa peringatan keamanan, helper diblokir atau dikarantina (panel musik, deteksi layar penuh, dan mode ringkas ikut mati), dan citra aplikasi yang tampak seperti "keylogger". Tidak ada dampak kerahasiaan. | `native/MediaHelper.ps1:40-56`, `157-190` | Hapus `GetAsyncKeyState`. Gunakan `GetLastInputInfo` (hanya waktu input terakhir, tanpa identitas tombol): bila ada input baru selagi kursor diam di atas pill, batalkan hitungan buka. Alternatif lain: biarkan klik di pill membatalkan lewat perubahan jendela aktif atau gerak kursor saja. Bila tetap memakai `GetAsyncKeyState`, lakukan setidaknya N19 dan uji di EDR target sebelum dibagikan. |
| **N19** | Rendah | **Status tombol dibaca lebih sering daripada yang diklaim.** Polling tombol aktif selama `topEdge`, yaitu setiap kali jendela aktif di monitor utama di-maximize, yang untuk banyak orang berarti hampir sepanjang waktu. Polling tetap berjalan walau setelan "Ciutkan saat jendela di-maximize" **Off** dan walau kursor jauh dari pill. Komentar dan commit menyebut "hanya selama mode ringkas", padahal helper tidak tahu setelan itu. Main memang mengabaikan nilainya bila setelan Off atau `!slim()`. | `MediaHelper.ps1:157-190`, `main.js:233-244, 268-272` | Main mengirim perintah `compact on/off` ke helper sesuai `slim()`. Helper hanya membaca tombol bila mode ringkas aktif **dan** kursor (`GetCursorPos`) ada di zona pill. Hasilnya data minimal, beban CPU 50 Hz hilang, dan jejak bagi EDR lebih kecil. |
| **N20** | Info | Klik tembus tidak membuka celah klik di dialog izin atau login. `clickThrough()` hanya true bila `mode === 'pill'`, mode ringkas aktif, dan tidak ada pemberitahuan (`main.js:105-106`). `shapeWindow()` memanggil `setIgnoreMouseEvents` setiap kali mode, ringkas, atau pemberitahuan berubah. Persetujuan lokasi membuka panel tersemat (`openPinned`, mode `open`), login Gmail menahan panel (`loginBusy`) dan berjalan di Chrome, dan dialog berkas adzan adalah jendela sistem terpisah. Pemberitahuan (termasuk "Gmail perlu dihubungkan ulang") tetap bisa diklik. Tidak dipakai `forward: true`, jadi tidak ada hook mouse. Residu UX: klik di atas pill ringkas jatuh ke aplikasi di bawahnya (memang dirancang begitu). | `main.js:104-124, 181-202, 324-327` | Tidak perlu tindakan. |

### Fokus yang diminta

- **Keyboard dan keystroke:** tidak ada. `GetAsyncKeyState` hanya dipanggil satu kali di kode, dengan konstanta tetap `1, 2, 4` (VK_LBUTTON, VK_RBUTTON, VK_MBUTTON). Tidak ada `SetWindowsHookEx`, `GetKeyboardState`, `GetKeyState`, Raw Input, atau `globalShortcut` di `src/` maupun `native/`. Tes `compact.test.js` menjaga hal ini.
- **Judul dan data jendela lain:** tidak dibaca dan tidak dikirim. Helper hanya memakai `GetClassName` (dibandingkan dengan `Progman`, `WorkerW`, dan `Shell_TrayWnd`), PID pemilik (dibandingkan dengan `NOTCH_PID`), posisi jendela, status maximize, dan info monitor. Semua itu diproses di dalam helper. Yang keluar ke main hanya `{type:'topEdge', value:bool}` dan `{type:'button', down:bool}`. Tidak ada `GetWindowText`. Nilai ini tidak disimpan ke disk, tidak di-log, dan ke renderer hanya diteruskan `compact` dan `clickThrough` (boolean).
- **Validasi input helper ke main:** ketat. `media.js:44-45` hanya menerima `=== true`, tipe lain diabaikan, dan JSON rusak dibuang. Helper tetap dijalankan dari salinan yang hash-nya diverifikasi (`startMedia`). Saat helper mati, `onTopEdge(false)` dan `onButton(false)` dipanggil (gagal aman). Setelan `collapseMaximized` hanya menerima boolean (`main.js:630`).
- **Tes data-safety:** tidak dilonggarkan. `test/data-safety.test.js` tidak berubah sejak `c58f022`, dan regex pengecualiannya (`test-fixtures`, `release,`, `process.execPath`) tetap sama. QA #9 diperbaiki dengan menambahkan `env: testEnv(work)` ke spawn `topedge-probe.ps1`, bukan dengan menambah pengecualian.
- **Kode uji di build rilis:** `testInput()` mengembalikan null bila `app.isPackaged` (`testDataDir` null), sehingga `topEdge` dan `button` tiruan mati. `scripts/` (termasuk `topedge-probe.ps1`, yang memakai `mouse_event`, `SetCursorPos`, dan `AttachThreadInput`) tidak termasuk `build.files`, jadi tidak ikut dikirim. Probe hanya menekan tombol bila titik uji mengenai jendela ujinya sendiri. Residu lama `test-input.json` di salinan ber-nama `electron.exe` kini juga bisa memaksa mode ringkas atau klik tembus. Tetap rendah, dan saran guard folder data asli tetap berlaku.

### Belum diperiksa

- Paket rilis: `dist/` tidak ada saat review, jadi asar, fuse, dan helper di paket tidak dicocokkan dengan commit. Belum ada build yang dipasang.
- Perilaku N18 di EDR lain (Defender for Endpoint mode perilaku, CrowdStrike, SentinelOne, dan lainnya) dan AMSI di mesin lain.
- `e2e-packaged.js` tidak saya jalankan karena menggerakkan dan mengklik mouse asli.
- Multi-monitor dan DPI non-100% untuk mode ringkas (QA).
- Advisori Node.js Desember 2026 untuk Node 24.23.0 di Electron 45.6.1 (dari riset harian) masih menunggu detail CVE.

## Review ulang N18–N19 (commit 0e4e7e4, belum di-push)

Commit lokal `0e4e7e4`. Review ini hanya membaca berkas. Tidak ada yang dipasang, mouse tidak digerakkan, dan `e2e-packaged` tidak dijalankan. Hasil pemeriksaan dasar:

- `npm test` lulus **120/120**.
- `package.json` dan lockfile tidak berubah.
- `test/data-safety.test.js` masih sama seperti di `c58f022`.

**Keputusan: LAYAK RILIS.** N18 dan N19 sudah tertutup. Tidak ada temuan sedang atau tinggi yang masih terbuka.

| ID | Status | Bukti |
|----|--------|-------|
| **N18** pola mirip keylogger | **Tertutup** | `GetAsyncKeyState` sudah dihapus. Di `src/`, `native/`, dan renderer tidak ada `GetKeyState`, `GetKeyboardState`, `SetWindowsHookEx`, Raw Input, `GetWindowText`, `MapVirtualKey`, `ToUnicode`, maupun `globalShortcut`. P/Invoke helper sekarang hanya: `SHQueryUserNotificationState`, `GetForegroundWindow`, `GetWindowRect`, `GetClassName`, `GetWindowLong`, `MonitorFromWindow`, `GetMonitorInfo`, `GetWindowThreadProcessId`, `GetAncestor`, `IsIconic`, `GetLastInputInfo`, dan `GetPhysicalCursorPos`. `GetLastInputInfo` hanya mengembalikan waktu input terakhir, tanpa jenis tombol atau kunci. Helper membandingkannya dengan posisi kursor, lalu mengirim satu `{type:'input', value:true}` per hover dan langsung berhenti memeriksa (`MediaHelper.ps1` `Update-Input`). Waktu, posisi, dan jenis input tidak pernah dikirim. Pindai Defender (signature 1.463.656.0) bersih pada `native/MediaHelper.ps1`, `dist/win-unpacked/resources/MediaHelper.ps1`, dan installer. Tidak ada deteksi dalam 14 hari terakhir. |
| **N19** polling terlalu luas | **Tertutup** | Helper mulai dengan `watching = false` dan hanya memeriksa input setelah menerima `watch on`. Main mengirim perintah itu hanya bila `clickThrough()` (pill ringkas, setelan aktif, tanpa pemberitahuan) dan kursor ada di zona pill, tidak pernah dalam mode uji (`main.js:263`). Saat berjalan, interval pemeriksaan 50 ms. Di luar itu helper kembali ke `Wait(500)` tanpa membaca input. `media.watch()` hanya mengirim perubahan status. Saat helper berhenti, `watching = false`, dan laporan `input` diabaikan bila main tidak sedang meminta (`media.js:46`). |

### Perintah main → helper

- `watch on` dan `watch off` hanya berasal dari main sebagai teks tetap hasil boolean. Helper memeriksanya dengan regex ber-anchor `^watch (on|off)$`.
- Renderer tidak bisa mengirim `watch`. IPC `media:command` dipotong 10 karakter lalu dicocokkan persis dengan `COMMANDS` (`prev`, `toggle`, `next`, `refresh`). `media:seek` harus berupa bilangan bulat dalam durasi lagu, dan helper hanya menerima `^seek ([0-9]{1,6})$`.
- Baris lain di helper tidak menjalankan apa pun: `Invoke-MediaCommand` hanya mengenal `prev`, `next`, `toggle`, dan `seek`. Tidak ada `Invoke-Expression`, akses berkas, atau proses baru.

### Paket rilis (`dist`, dibuat 12:53)

- **Installer:** SHA256 `8e876f66…10e862b8fd3`, cocok dengan nilai dari Fatih dan dengan `.sha256`.
- **Helper:** `MediaHelper.ps1` di paket dan di `native/` sama-sama `6280daa3…`, cocok dengan `helperHash.json`.
- **Isi asar** (`c1d9d8e3…`, diekstrak ke folder sementara yang sudah dihapus):
  - 20 berkas `src/` identik dengan `0e4e7e4`. `gmail.js` dan `index.html` hanya berbeda akhir baris CRLF dari `core.autocrlf`; isinya tanpa perbedaan.
  - `package.json` adalah versi ringkas dari electron-builder: `scripts`, `build`, dan `devDependencies` dibuang, dependensi tetap `adhan` saja.
  - `adzan-makkah.mp3` adalah aset yang memang tidak di-track.
- **Tanpa kode uji:** tidak ada `scripts/`, `test/`, probe, e2e, atau `*.test.js` di asar. `testhooks.js` dan `testInput()` ikut terkirim, tetapi mati bila `app.isPackaged` (sudah dinilai sebelumnya).
- **Fuse:** RunAsNode, NODE_OPTIONS, inspect CLI, dan GrantFileProtocolExtraPrivileges **Disabled**. EmbeddedAsarIntegrityValidation dan OnlyLoadAppFromAsar **Enabled**.

### Catatan (info, tidak memblokir)

- **I-1:** helper tetap berupa PowerShell tersembunyi yang mendeklarasikan Win32 di memori (`DefineDynamicAssembly`) dan memanggil `GetForegroundWindow` tiap 500 ms. Pola ini sudah ada sejak fitur layar penuh. Kini isinya hanya deteksi jendela dan kehadiran, bukan pembacaan tombol, jadi risikonya kecil. Bila nanti dibagikan luas, helper native yang ditandatangani (signed) akan mengurangi peringatan heuristik EDR.
- **I-2:** mengetik selagi kursor diam di atas pill ringkas juga membatalkan pembukaan panel, karena `GetLastInputInfo` tidak membedakan sumber input. Ini perilaku yang wajar dan tidak membocorkan data.
- **I-3:** `dist` dibuat pukul 12:53, sebelum commit dibuat (13:31). Isinya tetap sama dengan commit, seperti dibuktikan di atas.

### Belum diperiksa

- Perilaku saat aplikasi berjalan sungguhan (helper hanya aktif di atas pill dan pemeriksaan berhenti setelah satu input). Ini bagian QA Nadin, dan saya tidak menggerakkan mouse.
- Isi installer NSIS (tidak ada 7z). Yang dicocokkan hanya `win-unpacked` dan hash installer.
- EDR selain Defender dan AMSI di mesin lain.
- Advisori Node.js Desember 2026 untuk Node 24.23.0 di Electron 45.6.1 masih menunggu detail CVE.
