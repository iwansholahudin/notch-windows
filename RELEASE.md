# Rilis Notch Windows 1.0.0

Status: **build terbaru (`7d21767b`, pembaruan background Ka'bah 2K pada Electron 45.8.0) sudah terpasang sebagai upgrade dan terverifikasi menyala otomatis pasca-restart Windows. Belum dibagikan.** Kode sumber disimpan di repo GitHub; installer dan rilis tidak diunggah.

## Build terbaru (`7d21767b`): pembaruan background Ka'bah 2K 3D fotorealistis (28 Des 2026)

| | |
|---|---|
| File | `dist\NotchWindows-Setup-1.0.0.exe` (28 Des 2026 04:58, 123.659.244 byte) |
| SHA256 | `7d21767b7259af5be9ca1cfd9cbf3da8d63895a62f13905c88407b988beb8d12` |
| Tanda tangan digital | Tidak ada (`NotSigned`; Windows SmartScreen dapat menampilkan peringatan pada unduhan baru) |

- Latar panel salat diperbarui ke aset Ka'bah 2K 3D fotorealistis hasil Gemini Nano Banana 3 (`design/kaaba-2k-new.jpeg`, 2.542.622 byte) yang dikonversi pada resolusi asli `2336×1752` px menjadi `assets/kaaba.webp` (622.680 byte, kualitas WebP 0,91, scrim `bright`).
- `scripts/make-background.js` mengonversi gambar desain 4:3 pada resolusi asli (native 2K, tanpa perkecil ke `600×450`) dengan prioritas sumber `design/kaaba-2k-new.jpeg`.
- `scripts/e2e-packaged.js` memverifikasi dimensi `assets/kaaba.webp` terpaket `2336×1752` px.

Hasil verifikasi: dinyatakan **LAYAK RILIS** oleh QA (tampilan latar Ka'bah 2K dan pengujian paket rilis lulus); upgrade di atas instalasi aktif (`%LOCALAPPDATA%\Programs\Notch Windows`) dengan cadangan penuh lebih dulu berjalan normal, seluruh data pengguna di `%APPDATA%\NotchWindows` (`notes.dat`, `gmail.dat`, `settings.dat`, `Local State`) tetap utuh; autostart Windows (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → `id.notchwindows.app`) tetap aktif dan terverifikasi menyalakan `Notch Windows.exe` otomatis pasca-restart Windows pada 28 Des 2026.

Belum diuji pada build ini: uninstall penuh pada instalasi aktif (sengaja tidak dijalankan), skala 100%/150%, lebih dari satu monitor.

## Build `802efaa2`: Electron 45.6.1 ke 45.8.0 (17 Des 2026)

| | |
|---|---|
| File | `dist\NotchWindows-Setup-1.0.0.exe` (17 Des 2026, 123.098.940 byte) |
| SHA256 | `802efaa2446776daf7576f98ab11e37ee6041fe8e59efa97aff60671faf841e3` |

- Electron 45.8.0 (16 Des 2026 UTC): Node.js 24.24.0 (perbaikan keamanan Node 9 Des), Chromium 156.0.8078.149, backport perbaikan V8/Skia/ANGLE. Tidak ada breaking change. Tanpa perubahan kode aplikasi.
- Catatan: versi "45.8.1" yang direncanakan tidak ada di npm; 45.8.0 adalah versi terbaru dengan Node 24.24.0.

Hasil uji: unit 120/120; e2e dev 212/212; e2e:packaged 58/58; e2e:media 15/15. Upgrade sungguhan dengan installer senyap (`/S`, exit 0): aplikasi jalan, entri autostart tetap mengarah ke exe terpasang, `notes.dat`, `gmail.dat`, `Local State` identik dengan cadangan; `settings.dat` ukuran sama (ditulis ulang saat buka karena deteksi lokasi).

Belum diuji: touchpad fisik, notifikasi nyata saat ringkas, skala 100%/150%, lebih dari satu monitor, restart Windows.

## Build `8e876f66`: perbaikan review keamanan N18 dan N19 (8 Des 2026)

| | |
|---|---|
| File | `dist\NotchWindows-Setup-1.0.0.exe` (8 Des 2026 12:53, 123.186.159 byte) |
| SHA256 | `8e876f6652fcad2e444153aa68f6f4437e6b67255a9d4c9b62b4b10e862b8fd3` |

Status: **LAYAK RILIS menurut security (`SECURITY-REVIEW.md` "Review ulang N18–N19") dan QA (`QA-REPORT.md` "Gerbang QA mode ringkas tanpa baca tombol mouse"), terpasang di komputer pengguna sebagai upgrade.** Installer belum bertanda tangan digital, jadi Windows SmartScreen bisa memberi peringatan. Arsip installer lama sudah dihapus saat pembersihan.

Catatan perilaku dari QA (minor, tidak menahan rilis): klik saat kursor masih bergerak di pill lalu berhenti di sana membuka panel (20/20); klik normal sesaat setelah tiba membuka panel tak sengaja 2 dari 160 kali.

- N18: `GetAsyncKeyState` dan loop 20 ms dihapus. Helper memakai `GetLastInputInfo` (hanya waktu input terakhir) dan `GetPhysicalCursorPos`. Input yang tidak menggerakkan kursor (klik, tombol keyboard apa pun, roda) membatalkan hitungan 600 ms sampai kursor keluar dari pill lalu masuk lagi. Yang dikirim ke aplikasi hanya "ya, ada input".
- N19: pemeriksaan input mati secara bawaan. Main mengirim `watch on` hanya selama pill ringkas ada di bawah kursor, dan `watch off` setelahnya. Setelan "Ciutkan" Off berarti tidak pernah diperiksa. Selama aktif, jeda antar pemeriksaan ±50 ms, dan berhenti setelah input pertama.
- `GetForegroundWindow` masih dipakai (tiap 500 ms) untuk deteksi layar penuh dan jendela di tepi atas; tanpa itu keduanya tidak bisa diketahui.

Perubahan perilaku dan batas:

- Menyeret (tombol sudah ditekan di luar pill) lalu berhenti di pill: panel **sekarang terbuka** setelah 600 ms. Build `379a2c63` menahannya, tetapi itu butuh membaca status tombol.
- Klik dalam ±0,15 detik pertama setelah kursor masuk pill, atau klik instan (tap) tepat saat kursor masih bergerak, bisa tidak terbaca.
- Mengetik atau menggulir selagi kursor diam di pill juga menahan panel (disengaja, sesuai saran N18).

Hasil uji: unit 120/120; e2e dev 212/212; e2e dev `E2E_SCALE=1.25` 212/212; e2e rilis 216/216; e2e:packaged 58/58, tiga run berturut-turut (mouse asli: klik, tahan, gerak sungguhan lalu diam, gerak lalu klik); e2e:media 15/15.

Belum diuji: Chrome asli, antivirus/EDR selain Defender di mesin ini, keyboard dan roda asli di atas pill, touchpad, jendela administrator, lebih dari satu monitor.

## Build `379a2c63`: perbaikan QA #8 dan #9 untuk mode ringkas (8 Des 2026)

| | |
|---|---|
| File | tidak disimpan lagi (8 Des 2026 12:30, 123.185.910 byte) |
| SHA256 | `379a2c63ed2702e1d487a285075440c9e2e6ae9cb81fa0d9c6343802fed13988` |

Status: **dinyatakan layak rilis oleh QA (lihat `QA-REPORT.md` "Cek ulang perbaikan #8 dan #9") dan dipasang sebagai upgrade**; digantikan build di atas (temuan security N18/N19).

- #8: pada mode ringkas, tombol mouse yang ditekan di atas pill (klik, klik ditahan, atau seret masuk) membatalkan hitungan 600 ms. Hitungan baru mulai setelah kursor keluar dari pill lalu masuk lagi. Klik di luar pill tidak berpengaruh.
- Cara deteksi: `MediaHelper.ps1` membaca `GetAsyncKeyState` hanya untuk tombol mouse (kiri, kanan, tengah), hanya selama mode ringkas, tiap ±20 ms. Tanpa hook global, tanpa membaca keyboard. Yang dikirim ke aplikasi hanya "ditekan / tidak".
- #9: probe uji di `scripts/e2e-packaged.js` dijalankan dengan lingkungan uji (`testEnv`). Tes data-safety tidak diubah. Catatan: laporan "116/116" pada build `bb8f4e69` keliru, karena tes unit dijalankan sebelum probe ditambahkan.

Hasil uji: unit 119/119; e2e dev 212/212; e2e dev `E2E_SCALE=1.25` 212/212; e2e rilis 216/216; e2e:packaged 57/57 (termasuk klik, tahan, dan seret dengan mouse asli pada jendela uji); e2e:media 15/15.

Belum diuji: Chrome asli dengan build ini, reaksi antivirus/EDR di komputer lain terhadap pembacaan tombol mouse, jendela yang berjalan sebagai administrator (status tombol mungkin tidak terbaca), sentuhan/pena, lebih dari satu monitor.

## Build mode ringkas (`bb8f4e69`): mode ringkas saat jendela di-maximize (8 Des 2026)

| | |
|---|---|
| File | tidak disimpan lagi (8 Des 2026 11:40, 123.185.151 byte) |
| SHA256 | `bb8f4e6911b6f358863771df5c5c6a9c9f7250bf1e5384a51d91ea2d056314bb` |

Status: **sempat terpasang dan dinyatakan layak rilis oleh QA**, dengan dua temuan (#8, #9) yang diperbaiki pada build `379a2c63`.

Keluhan pengguna: "notch menghalangi tab pada saat saya buka chrome".

- Mode ringkas: pill 160×22 (normal 160×30), isi sama (salat berikutnya, hitung mundur, lencana), **klik menembusnya**. Panel terbuka hanya bila kursor diam di atas pill 600 ms (gerak > 6 px mengulang hitungan); zona pemicu hanya pill itu.
- Panel terbuka: klik normal. Pemberitahuan: tampil dan bisa diklik seperti biasa, lalu ringkas lagi.
- Setelan ⚙ "Ciutkan saat jendela di-maximize" (bawaan On; setelan lama tidak berubah saat upgrade). Off = perilaku lama.
- Klik tembus memakai `setIgnoreMouseEvents(true)` tanpa `forward`, jadi tidak ada hook mouse global. Akibatnya adzan pada mode ringkas dihentikan dengan membuka panel (diam di atas pill).
- Deteksi: `MediaHelper.ps1` (proses yang sama) tiap 500 ms memeriksa jendela aktif di monitor utama: maximized, atau tepi atasnya ≤ 8 px dari atas area kerja dan melintasi tengah layar. Dialog di atas jendela maximized ikut dihitung. Desktop = normal. Taskbar, notch sendiri, atau jendela di monitor lain = keadaan sebelumnya dipertahankan. Yang dibaca hanya kelas, posisi, gaya, dan PID jendela (bukan judul atau isi).

Batas deteksi: jendela yang tidak maximized dan berjarak > 8 px dari atas (walau masih tertutup pill) tidak terdeteksi; Chrome maximized yang tidak aktif (ada jendela kecil aktif di depannya) tidak dihitung; jeda deteksi ±0,5 detik; bila helper diblokir kebijakan, pill selalu normal.

Hasil uji saat itu: unit 115/116 (lihat #9); e2e dev 208/208; e2e dev `E2E_SCALE=1.25` 208/208; e2e rilis 212/212; e2e:packaged 53/53 (termasuk 8 cek dengan jendela Windows asli dan klik mouse asli, `scripts/topedge-probe.ps1`); e2e:media 15/15.

Belum diuji saat itu: Chrome asli (yang dipakai jendela uji WinForms), lebih dari satu monitor, skala Windows selain 125% untuk deteksi asli, taskbar di atas layar, jendela yang berjalan sebagai administrator.

Catatan uji: `e2e:packaged` gagal beberapa cek bila dijalankan sekitar 2 menit setelah masuk waktu salat (pemberitahuan "Waktu …" ikut tampil); jalankan ulang di luar jendela itu.

## Build sebelumnya (`1500d95`): pop-up Gmail, Tandai dibaca (opt-in), Chrome, garis salat + perbaikan review N14–N17 dan bug QA #4/#5/#6/#7 (7 Des 2026)

| | |
|---|---|
| File | `dist\NotchWindows-Setup-1.0.0.exe` (7 Des 2026 13:59, 123.183.771 byte) |
| SHA256 | `f0f8ee20b34e23d955d484d933438f052f4a6cef9eeb43b74974abdd7a5cb3fc` |

Status: **lulus QA dan terpasang di komputer pengguna** (sampai build mode ringkas `bb8f4e69` dipasang). Arsip build yang lebih lama sudah dihapus saat pembersihan.

Perubahan:

- Panel salat: garis melengkung baru sesuai `design/README.md` (stabilo `#B6FF3B` dengan glow, tergambar 600 ms saat dibuka, transisi 350 ms, tanda berikutnya berdenyut 1,8 s, tanpa gerak bila reduced-motion). Latar `kaaba-bright-bg.png` dengan scrim lokal: atas 40%, tengah 15%, bawah 53% (dinaikkan dari 36% supaya label waktu salat tetap kontras ≥ 4.5:1).
- Gmail: klik subjek membuka pop-up teks polos di notch (OTP tetap tersamar sampai "Tampilkan kode").
- **Tandai dibaca (opt-in, N14):** login bawaan tetap `gmail.readonly`. `gmail.modify` baru diminta (incremental auth) saat pengguna mencentang ⚙ → Gmail → **Tandai dibaca**, dengan teks: izin itu juga memungkinkan mengirim email dan memindahkan email ke Sampah. Setelah aktif: tombol **Tandai semua dibaca** (dengan konfirmasi) dan opsi "Tandai email dibaca saat dibuka". Endpoint tulis tetap hanya `batchModify` `removeLabelIds: ["UNREAD"]`. Pengguna lama tidak perlu menghubungkan ulang.
- Tautan keluar dibuka di Google Chrome bila terpasang, selain itu di browser bawaan. Tautan Gmail memakai akun yang terhubung (`authuser=<alamat>`, N17).
- N15: pengurai HTML email linear (potong 50 KB, blok style/script/head/komentar dibuang dengan `indexOf`, pola tag `[^<>]`). Pola 200 KB yang dulu memakan 9–39 detik kini < 100 ms.
- N16: `harden-acl.ps1` hanya mengubah ACL (termasuk `icacls /reset /T`) bila nama folder instalasi persis "Notch Windows". Folder lain dilewati (kode 11) dan installer menampilkan peringatan.
- Bug QA #4: ✕ di pop-up email tidak lagi menciutkan panel. Setelah pop-up ditutup, panel ditahan terbuka 2,5 detik (jendela kembali 300 px sehingga kursor yang tadi di ✕ ada di luar panel); bila kursor tetap di luar, panel menciut seperti biasa.
- Bug QA #5: subjek panjang di pop-up membungkus penuh (maks 4 baris, lebih dari itu bisa digulir) dan tooltip memuat subjek lengkap; tidak ada lagi teks terpotong.
- Bug QA #6 (regresi pada 125% DPI): `#reader-subject` memakai `line-height: 16px` dan `max-height: 64px` (4 baris pasti muat, tanpa scrollbar). Subjek 5+ baris bisa digulir. E2e memeriksa subjek 1, 3, 4 baris (scrollHeight ≤ clientHeight, offsetWidth = clientWidth) dan 6 baris (bisa digulir), dan dijalankan juga dengan `E2E_SCALE=1.25` (`--force-device-scale-factor=1.25`).
- Bug QA #7: teks rusak (mojibake) di `src/main/main.js` diperbaiki (pesan galat `⚙ →`, komentar `✕`); berkas disimpan UTF-8 tanpa BOM. Unit test menjaga src/ dari BOM dan pola mojibake.
- Tes e2e "20x buka dengan kursor di atas ikon" dibuat deterministik: menunggu kondisi (panel terbuka, batas 3 dtk) dan menunggu pill kosong sebelum kursor datang, bukan jeda tetap 550 ms. Penyebab flake yang ditemukan: pemberitahuan yang sedang tampil di pill menahan hover dan, setelah selesai, panel menunggu kursor keluar dulu (perilaku yang disengaja). Satu kegagalan (19/20, satu putaran tidak terbuka dalam 3 dtk) terjadi pada versi tes lama sebelum perbaikan, jadi penyebabnya tidak dibuktikan langsung; dengan tes baru 6 run dev berturut-turut lulus 20/20 (waktu buka maks 284 ms).
- Hook uji (`NOTCH_TEST_GOOGLE`, `NOTCH_TEST_BROWSER_LOG`, `NOTCH_TEST_HELPER`, `NOTCH_TEST_INSTALL_DIR`) lewat `src/main/testhooks.js`: mati bila dimuat dari `app.asar`, tanpa folder uji, atau bila folder uji = `%APPDATA%\NotchWindows`. Google tiruan hanya `http://127.0.0.1:<port>`.

### Izin Gmail dan keadaan galat

| Keadaan | Yang terlihat pengguna | Fitur |
|---|---|---|
| Bawaan (baru atau lama), hanya `gmail.readonly` | Normal; tidak ada peringatan. Tombol Tandai semua tidak ada | Baca, hitungan, pop-up |
| Mencentang Tandai dibaca | Status: "Berikan izin di browser (maks. 2 menit)…" lalu layar izin Google di Chrome | — |
| Izin `gmail.modify` diberikan | "Tandai dibaca aktif." Tombol Tandai semua muncul | + Tandai dibaca |
| Persetujuan parsial (`gmail.modify` tidak dicentang) | "Izin "Tandai dibaca" tidak diberikan. Gmail tetap hanya dibaca." Centang kembali kosong | Tetap hanya baca |
| Izin baca pun tidak dicentang | "Izin membaca Gmail tidak diberikan". Token baru tidak disimpan | Koneksi lama tetap |
| Login dibatalkan / 2 menit habis | "Login dibatalkan" / "Waktu login habis" | Koneksi lama tetap |
| Fitur dinyalakan tetapi izin hilang (mis. dicabut di akun Google; terlihat saat refresh token) | Tab Gmail: "Izin "Tandai dibaca" tidak ada; Gmail hanya dibaca. Nyalakan lagi di ⚙." | Tetap hanya baca |
| Google menolak tulis (HTTP 403) | Tandai semua: "Google menolak menandai dibaca: izin "Tandai dibaca" tidak ada". Pop-up tetap terbuka tanpa "Ditandai dibaca" | Membaca tetap jalan |
| Mematikan centang | "Tandai dibaca mati. Izin di Google tetap ada sampai Anda Keluar dari Gmail." | Hanya baca |
| Keluar dari Gmail | Token dicabut; Tandai dibaca ikut mati | — |
| Konfirmasi Tandai semua > 2 menit atau token salah | "Konfirmasi kedaluwarsa, ulangi" | Tidak ada yang ditandai |
| Sesi berakhir (`invalid_grant`) | Pill: "Gmail perlu dihubungkan ulang" (seperti sebelumnya) | Semua Gmail berhenti sampai dihubungkan ulang |

### Hasil uji build kandidat

| Uji | Hasil |
|---|---|
| `npm test` (unit: `gmail-modify`, `review-fixes` (N15, hook), `browser`, `integrity` (N16), dan lainnya) | 106/106 lulus |
| `npm run e2e` (mode dev; `scripts/e2e-mail.js`: Google tiruan, login hanya baca, opt-in parsial dan disetujui, pop-up, OTP, Tandai semua, matikan/keluar, Chrome, authuser, URL, garis salat, kontras) | 188/188 lulus ×6 (stabil) |
| `npm run e2e:media` | 15/15 lulus |
| `npm run e2e:packaged` ×3 (paket rilis: garis salat, kontras, hook uji diabaikan) | 45/45 lulus ×3 |
| `node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"` ×3 | 194/194 lulus ×3 |
| `npm audit --omit=dev` | 0 temuan |
| QA pada aplikasi terpasang (upgrade senyap, `npm test` 108/108, pop-up, hover, Gmail, catatan) | Layak rilis ([QA-REPORT.md](QA-REPORT.md)) |
| Review security | Lulus untuk `36096ad`; perubahan sesudahnya hanya UI pop-up, encoding teks, dan tes |

### Batasan dan belum teruji

- **Belum teruji dengan Google asli**: login hanya-baca, incremental auth `gmail.modify`, persetujuan parsial, Tandai dibaca, dan `authuser` hanya diuji dengan Google tiruan lokal (`scripts/fake-google.js`). Perlu: pemilik akun menambah `gmail.modify` di Google Cloud → Data Access, lalu mencentang Tandai dibaca. Bila scope itu belum ditambahkan di Data Access, perilaku layar izin Google belum diketahui.
- **Paket rilis tidak menguji Gmail dan Chrome**: hook uji sengaja mati di `app.asar`, jadi alur Gmail/Chrome hanya diuji di mode dev (kode sumber sama). Paket rilis menguji bahwa hook diabaikan.
- **Chrome asli tidak dibuka saat uji**: pemilihan Chrome dan argumen `--` + URL diuji; peluncuran sungguhan dicatat alih-alih dijalankan. Fallback `shell.openExternal` hanya diuji unit.
- Hook `test-input.json` (posisi kursor, layar penuh, pemberitahuan tiruan) masih aktif di salinan paket yang exe-nya dinamai `electron.exe` dengan `NOTCH_DATA_DIR`, karena `e2e:packaged` memakainya. Hook ini tidak mengirim data ke luar dan mati bila folder uji = data pengguna.
- Mematikan Tandai dibaca tidak mencabut izin `gmail.modify` di Google (Google tidak mendukung pencabutan sebagian); pencabutan lewat Keluar dari Gmail.
- Akun Google Workspace bisa memblokir `gmail.modify` lewat kebijakan admin.
- Pop-up memotong isi di 20.000 karakter (HTML di 50 KB). Lampiran tidak ditampilkan. Email yang ditandai dibaca hilang dari daftar (daftar hanya email belum dibaca).
- Kontras teks diukur otomatis (latar + scrim di kanvas); belum dicek visual oleh desainer. Scrim bawah 53%, bukan 36%.
- N16: folder yang dipilih pengguna dengan nama lain (mis. `D:\Apps`) tidak diperketat sama sekali; hanya peringatan installer dan peringatan ACL di notch.
- Belum diuji: wizard non-senyap (termasuk tampilan peringatan N16), skala layar 100% dan 150% pada aplikasi terpasang, multi-monitor, restart Windows.

### Aman untuk review?

Ya, untuk review ulang Security dan uji QA. Fokus: N14 (`src/main/gmail.js` login/scope, `src/main/main.js` `gmail:enableMarkRead`, teks izin di `index.html`), N15 (`src/main/otp.js` `dropBlocks`/`stripHtml`), N16 (`build/harden-acl.ps1`, `build/installer.nsh`), N17 (`mailUrl`), dan `src/main/testhooks.js`. `design/kaaba-bright-bg.png`, `design/README.md`, dan `design/mockup.html` milik Desainer dan tidak ikut commit ini.

## Build final sebelumnya (`c58f022`)

| | |
|---|---|
| File | `dist\NotchWindows-Setup-1.0.0.exe` (7 Des 2026 06:36, 123.162.920 byte; commit `c58f022`) |
| SHA256 | `9d3761d5314cb8aaba614952ac068a2c58df35f9a1dcfd56596f127c6cecff09` |
| Tanda tangan digital | tidak ada |

## Perubahan pada build final

- Adzan otomatis di waktu salat (commit `c408261`): pengaturan, tombol tes, dan ganti suara. Berkas suara bawaan tidak ada di repo (lihat bagian Adzan).
- Semua pemberitahuan tampil di notch; toast Windows dihapus (commit `c58f022`).
- Fuse akses file (`GrantFileProtocolExtraPrivileges`) dimatikan; halaman dimuat lewat `app://notch`.
- CSP ditambah `frame-src 'none'`.
- Badge OTP hanya diberikan bila kode berada dekat kata kunci; badge palsu pada email notifikasi/promo hilang.
- Angka utama Gmail menghitung thread belum dibaca di Inbox, ditampilkan sebagai "66 belum dibaca · +N OTP dari Spam" (angka contoh).

## Hasil uji build final (5 Des 2026)

| Uji | Hasil |
|---|---|
| SHA256 cocok | Lulus |
| `npm test` / `scripts/e2e.js` / `scripts/e2e-packaged.js` | Lulus (57/57, 126/126, 26/26) |
| Upgrade senyap dari build sebelumnya: catatan dan koneksi Gmail tetap | Lulus |
| Autostart: entri Run mengarah ke exe yang aktif | Lulus (lihat Lokasi instalasi) |
| Gmail akun asli: tetap terhubung, angka utama cocok dengan angka dari pengguna, badge OTP | Lulus |
| Review security (statis) | Layak rilis, tanpa temuan sedang/tinggi |
| `npm audit --omit=dev` | Lulus (0 temuan) |

Rincian: [QA-REPORT.md](QA-REPORT.md) dan [SECURITY-REVIEW.md](SECURITY-REVIEW.md).

### Uji pemasangan yang dilakukan pada build 19:57 (tidak diulang pada build final)

| Uji (mode senyap `/S`) | Hasil |
|---|---|
| Pasang ulang di atas instalasi: catatan, pengaturan, autostart tetap | Lulus |
| Entri autostart mengarah ke exe terpasang; hilang saat dimatikan | Lulus |
| Uninstall: program, entri autostart, pintasan, entri Installed apps, proses hilang | Lulus |
| Uninstall: `notes.dat`, `settings.dat`, `Local State` tetap, identik byte per byte | Lulus |
| Pasang kembali: aplikasi berjalan, catatan utuh | Lulus |

Belum diuji: penghapusan `gmail.dat` dan pencabutan token saat uninstall (waktu itu Gmail belum login); peringatan "izin akses Gmail BELUM dicabut" saat offline; wizard install dan uninstall lewat Settings; aplikasi benar-benar menyala setelah logout/login.

### Lokasi instalasi

Pembaruan: aplikasi sudah dipindahkan kembali ke `%LOCALAPPDATA%\Programs\Notch Windows` (lokasi aktif sekarang). Catatan di bawah adalah riwayat saat build itu.

Pada mesin uji, aplikasi terpasang di `D:\OpenBot\Notch\Notch Windows`, bukan folder bawaan. Installer ini per pengguna dan mengizinkan memilih folder; NSIS mengingat folder di `HKCU\Software\<GUID aplikasi>\InstallLocation`, jadi upgrade berikutnya memakai folder itu. Penyebabnya pemasangan manual ke D:\ (wizard atau `/D=`), bukan bug installer. Folder `%LOCALAPPDATA%\Programs\Notch Windows` sudah tidak ada. Entri autostart, pintasan, dan entri Installed apps mengarah ke lokasi D:\.

### Izin folder instalasi (N13)

Folder di luar `%LOCALAPPDATA%` (misalnya `D:\...`) biasanya mewarisi izin drive, seperti `Authenticated Users: Modify` pada `D:\`. Akibatnya akun lain di komputer bisa mengganti berkas aplikasi. Sejak commit hardening N13:

- **Installer**, setelah instal maupun upgrade: bila folder pilihan BUKAN di bawah `%LOCALAPPDATA%`, `build\harden-acl.ps1` memutus pewarisan ACL folder itu. Full Control hanya diberikan ke pengguna yang memasang (SID), SYSTEM, dan Administrators, dan isi folder direset agar hanya mewarisi ACL baru. Folder pilihan tetap dipakai. Folder di bawah `%LOCALAPPDATA%` tidak diubah, karena ACL-nya sudah benar.
- **Bila gagal** (misalnya folder dibuat admin, sehingga pengguna biasa tidak berhak mengubah izinnya): wizard menampilkan peringatan "Izin folder instalasi tidak bisa diperketat". Pada pemasangan senyap (`/S`) peringatan ini tidak tampil, dan aplikasi tetap terpasang. Perbaiki dengan pasang ulang ke lokasi bawaan, atau minta admin menjalankan `icacls "<folder>" /inheritance:r /grant:r "*<SID pengguna>:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"`.
- **Aplikasi**, setiap startup: memeriksa ACL folder aplikasi, `resources\`, exe, `app.asar`, dan `MediaHelper.ps1`. Bila Users, Authenticated Users, Everyone, Interactive, atau Guests bisa menulis, notch menampilkan "Folder aplikasi bisa diubah akun lain" dan Pengaturan menampilkan peringatan tetap. Aplikasi tidak diblokir.
- **Fuse** `EnableEmbeddedAsarIntegrityValidation` aktif, bersama `OnlyLoadAppFromAsar`. Bila `app.asar` diubah, aplikasi menolak berjalan.
- **MediaHelper.ps1**: SHA256-nya dibakukan saat build (`src\main\helperHash.json`). Isi helper yang cocok disalin ke `%APPDATA%\NotchWindows\media-helper.ps1`, dan salinan itulah yang dijalankan. Bila tidak cocok, panel musik dan deteksi layar penuh mati, lalu notch menampilkan "Panel musik mati: helper diubah".
- **Tidak tertutup:** penggantian `Notch Windows.exe` atau DLL yang ditaruh di folder SEBELUM ACL diperketat. Berkas tambahan milik akun lain juga tidak dihapus. Bila folder pernah terbuka, pasang ulang ke folder baru.

## Persyaratan sistem

- Windows 11 64-bit (x64). Versi Windows lain belum diuji.
- Sekitar 360 MB ruang untuk aplikasi terpasang, ditambah salinan installer sekitar 120 MB di cache updater.
- Tidak perlu hak administrator (pemasangan per pengguna) dan tidak perlu Node.js.
- Panel Musik memerlukan Windows PowerShell bawaan yang boleh menjalankan skrip lokal.
- Internet untuk lokasi otomatis dan Gmail. Jadwal salat dihitung offline.

## Install

1. Cocokkan SHA256 installer dengan nilai di atas:
   `Get-FileHash .\NotchWindows-Setup-1.0.0.exe -Algorithm SHA256`
2. Jalankan `NotchWindows-Setup-1.0.0.exe` dan ikuti wizard. Folder bawaan: `%LOCALAPPDATA%\Programs\Notch Windows`.
3. Installer tidak bertanda tangan digital. SmartScreen bisa memberi peringatan; lanjutkan hanya jika file berasal dari sumber tepercaya dan SHA256 cocok. Jangan mematikan SmartScreen atau Smart App Control.
4. Aplikasi muncul sebagai pill kecil di tepi atas-tengah layar, dengan ikon di system tray.

## Upgrade

1. Tutup aplikasi: klik kanan ikon tray → **Keluar**.
2. Cadangkan data (lihat di bawah).
3. Jalankan installer baru tanpa uninstall dulu, ke folder yang sama.
4. Buka aplikasi dan periksa catatan, pengaturan, dan koneksi Gmail.

Data berada di luar folder aplikasi dan tetap ada (diuji: upgrade senyap dari build 19:57 ke build final; upgrade antar nomor versi belum diuji). Pemasangan senyap menutup aplikasi dan tidak membukanya kembali.

### Cadangkan dan pulihkan data

Dengan aplikasi tertutup, salin `Local State`, `notes.dat`, `settings.dat`, dan `gmail.dat` (bila ada) dari `%APPDATA%\NotchWindows`. `Local State` menyimpan kunci enkripsi: tanpa file itu, file `.dat` tidak bisa dibuka. Pemulihan hanya berlaku untuk akun Windows yang sama. Pemulihan dari cadangan belum diuji.

## Uninstall

1. Tutup aplikasi lewat tray → **Keluar**.
2. *Settings → Apps → Installed apps → Notch Windows → Uninstall*.

Uninstaller mencabut token Gmail di Google, menghapus `gmail.dat`, `settings.json` lama, dan entri autostart. Bila sedang offline, pencabutan gagal dan uninstaller menampilkan peringatan (kecuali uninstall senyap): cabut manual di <https://myaccount.google.com/permissions>, atau klik **Keluar dari Gmail** di ⚙ sebelum uninstall. Upgrade tidak menjalankan pembersihan ini.

**Sengaja dipertahankan:** catatan (`notes.dat`), pengaturan termasuk lokasi (`settings.dat`), dan kunci enkripsinya (`Local State`), supaya catatan tidak hilang saat pasang ulang.

Yang tertinggal setelah uninstall (diperiksa):

- `%APPDATA%\NotchWindows`: `notes.dat`, `settings.dat`, `Local State`, serta cache dan data bawaan Electron/Chromium (`Cache`, `Code Cache`, `GPUCache`, `Local Storage`, `Session Storage`, `Network`, `Preferences`, `DIPS`, dan sejenisnya)
- `%LOCALAPPDATA%\notch-windows-updater\installer.exe` (sekitar 116 MB)

Untuk bersih total, hapus kedua folder itu. Menghapus `%APPDATA%\NotchWindows` menghilangkan semua catatan secara permanen.

Karena pengaturan dipertahankan, pasang ulang akan **mengaktifkan lagi autostart** saat aplikasi pertama dibuka bila sebelumnya aktif.

Credential Manager: tidak ada entri Notch setelah uninstall.

## Adzan

Berkas `assets/adzan/adzan-makkah.mp3` ikut di installer lokal tetapi tidak di repo (hak cipta, pemakaian pribadi). Suara pilihan pengguna disimpan di `%APPDATA%\NotchWindows\adzan\` dan dipertahankan saat uninstall seperti catatan; hapus manual bila ingin bersih total.

## Lokasi data dan log

| Lokasi | Isi |
|---|---|
| `%APPDATA%\NotchWindows\notes.dat` | Catatan (terenkripsi) |
| `%APPDATA%\NotchWindows\settings.dat` | Pengaturan dan lokasi (terenkripsi) |
| `%APPDATA%\NotchWindows\gmail.dat` | Client ID, Client Secret, token (terenkripsi); ada setelah Gmail diisi |
| `%APPDATA%\NotchWindows\Local State` | Kunci enkripsi (dilindungi DPAPI) |
| `%APPDATA%\NotchWindows\` lainnya | Cache bawaan Electron/Chromium |
| `%LOCALAPPDATA%\Programs\Notch Windows` | File aplikasi dan uninstaller |
| `%LOCALAPPDATA%\notch-windows-updater` | Salinan installer |
| Start Menu dan Desktop | Pintasan `Notch Windows` |

**Log:** aplikasi tidak menulis file log. Untuk masalah crash, lihat Event Viewer → *Windows Logs → Application*.

`settings.json` lama (teks biasa, memuat lokasi) dipindahkan ke `settings.dat` saat aplikasi pertama dibuka, lalu ditimpa dan dihapus (upaya terbaik; SSD tidak menjamin data lama hilang).

## Mematikan autostart

Autostart mati secara bawaan. Untuk mematikan:

- Di aplikasi: ⚙ → hilangkan centang **Jalankan saat Windows menyala** → **Simpan**; atau
- *Settings → Apps → Startup* (atau Task Manager → *Startup apps*) → matikan Notch Windows.

Nama entri registry: `id.notchwindows.app` di `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`.

## Setup Client ID Gmail

Ikuti bagian **Setup Gmail** di [README.md](README.md#setup-gmail-sekali-saja-dilakukan-pemilik-akun): buat project Google Cloud, aktifkan Gmail API, tambahkan akun sebagai *Test user*, pilih scope `gmail.readonly` (tambah `gmail.modify` hanya untuk fitur Tandai dibaca), buat client **Desktop app**, lalu tempel Client ID dan Client Secret di ⚙ → *Gmail* → **Simpan** → **Hubungkan**.

Jangan kirim Client Secret lewat chat atau file teks.

## Batasan yang diketahui

- Gmail memerlukan Client ID milik pengguna. Dengan akun asli baru diuji hanya-baca pada satu akun.
- Salinan exe yang diganti nama bisa melewati guard port debug; risiko rendah, butuh akses akun Windows yang sama.
- Uji hover tab 20 percobaan belum diulang pada build final.
- Taskbar di atas dan multi-monitor belum diuji.
- Installer tidak bertanda tangan digital; SmartScreen bisa memperingatkan dan Smart App Control bisa memblokir.
- Badge OTP berbasis kedekatan: kode yang jauh dari kata kunci bisa tidak diberi badge (tetap disamarkan, dan bila di Spam tidak dihitung).
- Angka utama Gmail = thread belum dibaca di INBOX; bila tab kategori aktif, angka Gmail web bisa berbeda.
- Penyamaran: email OTP disamarkan penuh (4+ angka, kode huruf+angka); email biasa hanya angka 6–8 digit berdiri sendiri dan kode bergaya OTP. Kode 4–5 digit pada email yang tidak dikenali sebagai OTP akan terlihat; nomor pesanan 6–8 digit tetap terbaca hanya bila langsung didahului `#`, No., Nomor, Order, Pesanan, Invoice, Resi, atau Tagihan.
- Pill selalu tampil di tepi atas-tengah (30 px) dan menutupi bagian kecil title bar/tab browser di bawahnya; sembunyikan lewat tray bila mengganggu.
- Bila diinstal di luar `%LOCALAPPDATA%`, installer memperketat izin folder itu. Bila gagal, wizard memperingatkan (tidak tampil saat `/S`) dan aplikasi memperingatkan di notch. Lihat "Izin folder instalasi (N13)".
- Adzan: berkas suara tidak ikut repo; build dari clone bersih tidak memuatnya sampai berkas ditaruh di `assets/adzan/`.
- Deteksi layar penuh hanya untuk monitor utama, bergantung pada PowerShell (sama dengan panel Musik), dan bisa terlambat ±0,5 detik.
- Deteksi layar penuh dengan game/video sungguhan belum diuji. Toast Windows sudah dihapus; semua pemberitahuan kini tampil di notch (lihat README).
- Deteksi OTP memakai pola: format yang tidak lazim bisa terlewat, atau angka lain dalam email verifikasi bisa terhitung sebagai kode. Pencarian isi email dibatasi 30 kandidat INBOX dan 300 Spam.
- Posisi lagu bisa diklik atau diseret hanya bila sumber media mendukungnya; selain itu bar hanya indikator.
- Pengguna Windows yang sama dapat mengubah `MediaHelper.ps1` di folder aplikasi.
- Panel Musik tidak tersedia bila kebijakan komputer melarang skrip PowerShell.
- Dalam status OAuth *Testing*, sesi Gmail berakhir setelah 7 hari. Akun Google Workspace mungkin butuh izin admin.
- Lokasi dari IP bisa meleset satu-dua kota.
- Tidak ada pembaruan otomatis; upgrade dilakukan manual.
- `npm audit` penuh: 12 temuan (1 high, 11 moderate) pada alat build (`electron-builder`/`tar`); dependensi produksi 0 temuan. Lihat [SECURITY-REVIEW.md](SECURITY-REVIEW.md).
- Advisori keamanan Electron belum diperiksa (terpasang 45.6.1, sama dengan versi terbaru di npm saat diperiksa).

## Checklist rilis

Build
- [x] Adzan dan notifikasi di notch masuk build 06:36 (commit c58f022)
- [ ] Nomor versi diputuskan; naikkan bila 1.0.0 sudah pernah dibagikan ke orang lain
- [x] `npm test` 35/35, E2E 77/77, E2E paket 13/13 (QA-REPORT.md)
- [x] `npm audit --omit=dev`: 0 temuan
- [ ] Advisori Electron diperiksa

Persetujuan
- [x] Security lulus (Dizan, disampaikan Fatih)
- [x] Uji fungsi lulus (Nadin, QA-REPORT.md)
- [ ] Tampilan disetujui (Gita): belum ada konfirmasi

Uji pemasangan
- [ ] Install bersih tanpa data lama
- [x] Upgrade ke build final: catatan dan koneksi Gmail tetap ada
- [x] Entri autostart muncul saat dicentang dan hilang saat dimatikan (build 19:57)
- [x] Uninstall: sisa dicatat di bagian Uninstall (build 19:57)
- [x] Aplikasi terpasang untuk pengguna

Penerbitan
- [x] `powershell -NoProfile -File scripts\hash-installer.ps1` (menghasilkan `dist\NotchWindows-Setup-<versi>.exe.sha256`)
- [x] Dokumen ini diperbarui (status, versi, batasan, hasil uji)
- [ ] Persetujuan pengguna sebelum membagikan installer
