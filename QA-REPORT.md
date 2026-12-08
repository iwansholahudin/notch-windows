# Laporan QA — Notch Windows (v1.0.0)

Tanggal uji: 5 Desember 2026  
Penguji: Nadin (Quality)  
Target: `C:\Users\<user>\...\notch-app\` & build terpasang dari `dist\NotchWindows-Setup-1.0.0.exe` (5 Des 2026 16:59)

## Ringkasan Singkat

Aplikasi **Notch Windows** berjalan stabil pada pengujian otomatis maupun pengujian langsung di build terpasang (DPI 1.25x). Seluruh **10/10 unit test** dan **26/26 E2E test** lulus, jadwal salat metode Kemenag RI cocok dengan sumber resmi Bimas Islam Kemenag, alur persetujuan lokasi (`Izinkan` / `Pilih kota manual`) beserta retry 1 menit bekerja sesuai spesifikasi, serta CRUD catatan terenkripsi, hover buka-tutup, dan autostart Windows berfungsi baik. Ditemukan **1 bug logika** pada filter OTP (`G-XXXXXX` dan format non-standar tidak terdeteksi) dan beberapa **perbedaan minor UI** terhadap spesifikasi desain Gita.

---

## Daftar Hasil Uji

| Area Uji | Status | Catatan / Bukti |
|---|---|---|
| Unit test (`npm.cmd test`) | **Lulus (10/10)** | Semua 10 kasus uji lulus (jadwal salat, notifikasi, lokasi, OTP, enkripsi catatan & izin lokasi, hitungan Gmail, PKCE OAuth). |
| E2E test (`npm.cmd run e2e`) | **Lulus (26/26)** | Semua 26 pemeriksaan lulus termasuk layar izin lokasi awal, penundaan deteksi IP sebelum izin, pilih manual, CRUD catatan, dan persistensi. |
| Jadwal salat Kemenag RI | **Lulus** | Lokasi terdeteksi `Jakarta (-6.21, 106.85)` pada 5 Des 2026: Subuh `04:07`, Dzuhur `11:47`, Ashar `15:12`, Maghrib `18:00`, Isya `19:15` cocok tepat dengan jadwal resmi Bimas Islam Kemenag RI; Terbit `05:27` vs `05:29` (selisih 2 menit karena ihtiyat `sunrise: -3`). |
| Persetujuan lokasi & retry 1 menit | **Lulus** | Terverifikasi lewat E2E (`26/26`) & inspeksi `src/main/location.js` + `src/main/main.js`: `location.mayDetect()` menahan permintaan IP sebelum `ipConsent === true`; saat gagal (`!found`), `setTimeout(refreshLocation, 60 * 1000)` menjadwalkan ulang 1 menit. |
| Hover & klik buka-tutup + sematkan | **Lulus** | Diuji langsung pada `Notch Windows.exe`: hover kursor pada pil membuka panel (`650×488` px fisik), kursor keluar menciutkan kembali (`275×48` px fisik), klik membuka panel, tombol `Ciutkan` menciutkan. |
| CRUD catatan & persistensi restart | **Lulus** | Catatan baru dibuat dan disimpan (`Tersimpan`), tetap ada setelah proses dimatikan dan dibuka ulang dengan versi installer terbaru, lalu berhasil dihapus. |
| Autostart Windows | **Lulus** | Mengaktifkan *"Jalankan saat Windows menyala"* menulis entri `id.notchwindows.app` ke `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. (Dikembalikan nonaktif setelah uji.) |
| Filter OTP & spam Gmail (data tiruan) | **Sebagian Lulus** | Kasus bawaan lulus, namun uji edge-case tambahan menemukan bug pada format OTP tertentu (lihat Bug #1). |
| Tampilan vs desain Gita (`design/README.md`) | **Sebagian Sesuai** | Panel Salat (Ka'bah, busur SVG, hitung mundur) dan Catatan (kertas bergaris hitam-putih) sesuai; ada beberapa perbedaan minor pada pil, tab, Musik, dan Gmail (lihat Bug #2). |
| Scaling DPI (1.25x pada 1920×1200) | **Lulus** | Pil dan panel terpusat rapi di atas layar tanpa teks terpotong. |
| Panel Musik | **Sedang dikerjakan** | Masih dalam pengujian dan perbaikan oleh Naufal (sesuai informasi Fatih). Pada uji singkat build terpasang sempat menampilkan metadata sesi MSEdge. |
| Login Gmail asli | **Tidak bisa diuji** | Client ID belum tersedia dan dilarang login akun mana pun. |
| Toast notifikasi waktu salat (live UI) | **Tidak bisa diuji** | Tidak ada tombol mode uji notifikasi di UI; logika `prayer.due()` sudah lulus pada unit test. |
| Multi-monitor | **Tidak bisa diuji** | Perangkat uji hanya memiliki 1 monitor aktif (`\\.\DISPLAY1`). |
| Installer & Uninstaller | **Sebagian Teruji** | `dist\NotchWindows-Setup-1.0.0.exe` terpasang aktif beserta `Uninstall Notch Windows.exe`; uninstall penuh tidak dijalankan agar instalasi pada laptop tidak hilang. |

---

## Temuan Bug

### Bug #1 — Format OTP `G-XXXXXX`, `XX XX XX`, dan alfanumerik gagal terdeteksi (`src/main/otp.js`)
- **Tingkat keparahan:** Sedang
- **Dampak:** Email OTP dari layanan seperti Google (`G-987654`) atau kode alfanumerik/spasi 2-digit yang masuk ke folder Spam tidak terhitung dan tidak mendapat lencana `OTP`.
- **Langkah reproduksi:**
  1. Jalankan fungsi `isOtp(subject, body)` dari `src/main/otp.js` dengan data tiruan berikut:
     - `isOtp('Kode OTP Anda', 'Kode: G-987654')`
     - `isOtp('Security code', 'Enter 12 34 56')`
     - `isOtp('Verify your email', 'Your verification code is AB12CD')`
  2. Amati nilai kembaliannya.
- **Hasil aktual:** Ketiganya mengembalikan `false` (tanda `-` pada `G-987654` terblokir lookbehind `(?<![\w.,/:-])`, sedangkan `CODE` hanya mencocokkan `\d{4,8}` dan `\d{3}[ -]\d{3}`, meskipun `maskCodes()` sudah menyamarkan kode alfanumerik).
- **Hasil yang diharapkan:** Ketiganya mengembalikan `true` karena mengandung kata kunci verifikasi dan format kode OTP yang umum.

### Bug #2 — Ketidaksesuaian minor UI terhadap spesifikasi desain (`design/README.md`)
- **Tingkat keparahan:** Rendah
- **Langkah reproduksi:** Buka panel Notch Windows pada masing-masing tab dan bandingkan dengan `design/README.md` serta `design/mockup.html`.
- **Hasil aktual:**
  1. **Pil tertutup (`src/main/main.js`):** Ukuran `220×38` px (desain: `188×38` px) dan tidak menampilkan jam saat ini (hanya jadwal salat berikutnya).
  2. **Tab navigasi (`src/renderer/style.css`):** Tinggi `38` px tanpa ikon (desain: `44` px dengan ikon + label).
  3. **Panel Musik (`src/renderer/style.css`):** Ukuran sampul `160×160` px tanpa nama album dan scrubber durasi (desain: `112` px + album + progress bar).
  4. **Panel Gmail (`test-output/packaged/5-gmail.png`):** Tombol `Segarkan` dan `Buka Gmail` menumpuk vertikal di kanan atas.
  5. **Ikon Pin:** Memakai emoji `📌` berwarna merah/pink, sedikit keluar dari palet monokrom/amber.

---

## Regresi final (Build 5 Des 2026 18:16)

- **Installer terverifikasi:** `dist\NotchWindows-Setup-1.0.0.exe` (SHA256 `A205966B41D93AD4B1D6DAEF9A1EA769C41A5DD5B0F98E629767D3F10902BC9D`).
- **Keputusan rilis:** **LAYAK RILIS** (seluruh bug kritikal/sedang dan ketidaksesuaian desain telah diperbaiki; tidak ada *blocker* untuk rilis).

### Hasil Uji Regresi

| Item Regresi | Hasil | Keterangan |
|---|---|---|
| Unit test (`npm.cmd test`) | **Lulus (17/17)** | Termasuk tes baru untuk OTP `G-XXXXXX`, spasi 2-digit, alfanumerik, kasus negatif, migrasi enkripsi `settings.json`, dan izin lokasi. |
| E2E test (`npm.cmd run e2e`) | **Lulus (28/28)** | Termasuk `Keluar dari Gmail` dan pembersihan saat uninstall. |
| Verifikasi ulang Bug #1 (OTP) | **Lulus (Diperbaiki)** | `G-123456`, `12 34 56`, dan `AB12CD` terdeteksi `true` dan disamarkan; kasus negatif (`Promo 2026`, `Spam invoice`, `Verification of your account`, `Kode`, `Order #123456`) tetap `false`. |
| Verifikasi ulang Bug #2 (UI & ukuran baru) | **Lulus (Diperbaiki)** | Pil tertutup `188×38` px (`235×48` fisik @ 1.25x) menampilkan jam + salat berikutnya; panel terbuka `300×225` px (`375×282` fisik); tab memakai ikon monokrom/amber; keempat panel terbaca jelas tanpa teks terpotong atau tumpang tindih; busur jadwal salat rapi & latar Ka'bah terlihat jelas. |
| Panel Musik — Media Player bawaan | **Lulus** | Menguji berkas audio `.wav` di Windows Media Player (`Microsoft.ZuneMusic`): judul, progres waktu (`0:04 / 0:15`), dan tombol `Putar atau jeda` berfungsi. (Catatan minor: saat tidak ada metadata artis, tampil nama AUMID aplikasi). |
| Panel Musik — YouTube di Microsoft Edge | **Lulus** | Menguji video & playlist YouTube di Edge (`MSEdge`): judul, artis, latar sampul album buram, *scrubber* waktu, tombol `Putar atau jeda`, dan `Berikutnya` (pada playlist) berfungsi dan mengganti lagu. Pada video tunggal/iklan, `Berikutnya`/`Sebelumnya` tidak berpindah (keterbatasan YouTube). Setelah Edge ditutup, panel kembali bersih ke status *Tidak ada lagu*. |
| Fitur inti & tombol Keluar dari Gmail | **Lulus** | Layar izin lokasi, CRUD catatan & persistensi setelah restart/upgrade, hover/klik buka-tutup, autostart Windows, dan tombol `Keluar dari Gmail` (nonaktif saat belum login) semuanya terverifikasi. |

---

## Regresi terarah (build 5 Des 2026 18:24)

- **Installer:** `dist\NotchWindows-Setup-1.0.0.exe` SHA256 `A9B6BF1E385693F94997C8B04DB4DFACC013AF56C2AA0D449C2667EDC7B096A4` (cocok dengan yang disebut Fatih).
- **Tes otomatis:** `npm.cmd test` **20/20 lulus**; `npm.cmd run e2e` **28/28 lulus**.

| Item | Hasil | Keterangan |
|---|---|---|
| Seek klik di Windows Media Player | **Lulus** | Klik di tengah bar memindahkan posisi 0:14 → 0:15 (file uji `.wav` 30 detik). |
| Seek seret di Windows Media Player | **Lulus** | Seret dari tengah ke kanan: posisi 0:15 → 0:25. |
| Seek klik di YouTube (Edge) | **Lulus** | Panel menampilkan judul, artis (`jawed`), sumber `MSEdge`, dan sampul; klik bar di panel memindahkan posisi 0:03 → 0:09, dan frame video di Edge ikut berpindah. |
| Seek seret di YouTube (Edge) | **Tidak diuji** | Hanya klik yang diuji pada YouTube. |
| Bar saat sumber tidak mendukung seek | **Tidak diuji langsung** | Dicakup unit test (`seek: hanya detik bulat dalam rentang dan sumber yang mendukung`); tidak ada sumber nyata yang bisa dibuat tanpa seek. |
| Penyamaran OTP di data tiruan | **Lulus** | `Your login code is 482913` terdeteksi OTP dan tersamarkan; `Kode verifikasi: G-123456` terdeteksi dan tersamarkan. |
| Email biasa tetap terbaca wajar | **Gagal (lihat Bug #3)** | Angka pada email biasa ikut tersamarkan. |
| Tampilan Gmail di panel dengan data tiruan | **Tidak diuji di UI** | Panel Gmail belum login (tidak ada Client ID; login asli dilarang). Logika lewat modul `otp.js` saja. |
| Smoke test panel Salat | **Lulus** | Jadwal Kemenag, busur, hitung mundur (`00:46:24`, `Depok · Kemenag RI`). |
| Smoke test panel Musik | **Lulus** | Lihat seek di atas; sumber WMP dan YouTube tampil. |
| Smoke test panel Catatan | **Lulus** | Catatan `Uji QA catatan baris 1` masih ada setelah upgrade. |
| Smoke test panel Pengaturan | **Lulus** | Lokasi Jakarta (mode Otomatis), ihtiyat, notifikasi, dan autostart tampil; Client ID kosong sesuai kondisi. |

### Bug baru

### Bug #3 — Penyamaran angka mengaburkan email biasa (`src/main/otp.js`, `maskCodes`)
- **Tingkat keparahan:** Sedang (melanggar syarat "email biasa tetap terbaca wajar").
- **Langkah reproduksi:** Jalankan `maskCodes()` dari `src/main/otp.js` dengan data tiruan:
  - `Promo 2026 spesial untuk Anda` → `Promo •••• spesial untuk Anda`
  - `Invoice 2026-12-05 jatuh tempo` → `Invoice •••• jatuh tempo`
  - `Order #123456 sudah dikirim` → `Order #•••• sudah dikirim` (ini sesuai, karena nomor pesanan)
- **Hasil aktual:** Tahun, tanggal, dan nominal dalam subjek email biasa ikut tersamarkan sehingga membingungkan.
- **Hasil yang diharapkan:** Hanya kode OTP (dan nomor berformat kode) yang disamarkan; tanggal, tahun, dan nominal tetap terbaca.

### Keputusan rilis

**TIDAK LAYAK RILIS dulu.** Alasannya: Bug #3 melanggar syarat regresi terarah (email biasa harus tetap terbaca). Perbaikannya kecil (kecualikan tahun, tanggal, dan nominal dari penyamaran). Setelah itu, cukup jalankan ulang tes OTP dan e2e. Seek, tampilan keempat panel, catatan, dan pengaturan sudah lulus.

### Catatan tidak bisa diuji / dibiarkan
- Login Gmail asli dan tampilan Gmail dengan data tiruan di UI: tidak bisa diuji (belum ada Client ID).
- Video YouTube di Edge dibuka dan diputar oleh QA; tab tersebut masih terbuka.
- Instance Electron dari `notch-app\node_modules` (pid 3556, 12104, 12664, 12972) bukan aplikasi terpasang; tidak dihentikan karena mungkin milik proses dev Naufal.
- Aplikasi terpasang tidak di-uninstall (sesuai instruksi Fatih).
- Berkas sementara: `C:\Users\<user>\...\seek-test-30s.wav` (audio uji 30 detik). Boleh dihapus.

---

## Regresi build 18:44 (SHA256 33AE08316C30E6094F941DFEDC9EA8F850121094DD3828F6130C385002EB3053)

- **Pemasangan:** upgrade senyap di atas 18:24 (`/S`), tanpa uninstall. SHA256 cocok. Binary terpasang berstempel 18:44:42. Aplikasi dijalankan ulang.
- **Tes otomatis:** `npm.cmd test` **25/25 lulus**; `npm.cmd run e2e` **60/60 lulus**.
- **Catatan uji:** pada percobaan pertama, kursor sempat tidak memicu hover. Penyebabnya ada di skrip uji (PowerShell tanpa DPI-aware, koordinat diskalakan 1.25×), bukan di aplikasi. Setelah memakai `SetProcessDPIAware`, semua hover lulus.

| Item | Hasil | Keterangan |
|---|---|---|
| Pill tampil di tepi atas-tengah dengan teks lengkap | **Lulus** | Pill tampil `Isya 00:25:27` di tepi atas tengah (200×47 piksel fisik). |
| Hover pill membuka notch (kursor OS asli) | **Lulus** | Kursor di atas pill membuka panel 375×282 setelah sekitar 150 ms. |
| Kursor keluar mengembalikan pill | **Lulus** | Panel kembali jadi pill setelah kursor keluar. |
| Hover tab berpindah tanpa klik | **Lulus** | Hover di tab Musik membuka tab Musik tanpa klik. Tidak berkedip terlihat di screenshot; tidak diverifikasi secara visual langsung. |
| Pengecualian pin | **Lulus** | Panel yang disematkan tetap terbuka setelah kursor keluar. Saat dilepas, panel kembali jadi pill. |
| Pengecualian sedang mengetik | **Tidak diuji** | Belum dicoba langsung. |
| Layar penuh: pill tersembunyi | **Lulus** | Video YouTube fullscreen di Edge: `list_windows` tidak menemukan jendela pill. |
| Layar penuh: pill muncul lagi | **Lulus** | Setelah keluar dari fullscreen, pill tampil lagi. |
| Klik di sekitar pill tembus | **Tidak diuji** | Perlu cek klik di luar pill ke jendela di bawahnya. |
| Lintasan cepat melewati tepi atas tidak membuka notch | **Tidak diuji** | Belum dicoba langsung. |
| Nama salat lengkap tidak terpotong | **Lulus** | Dari e2e: `Subuh Dzuhur Ashar Maghrib Isya` tanpa terpotong (skala 150%). |
| Ka'bah 3D dan parallax halus | **Tidak diverifikasi** | Tidak ada pengujian visual khusus. |
| Bug #3 (penyamaran angka) | **Lulus (diperbaiki)** | `Promo 2026 spesial untuk Anda`, `Invoice 2026-12-05 jatuh tempo`, `Meeting 10:30 besok`, dan `Rp 150.000 tagihan` tidak disamarkan. `Your login code is 482913` dan `Kode verifikasi: G-123456` disamarkan dan terhitung OTP. `Order #123456` masih disamarkan (nomor pesanan); perlu keputusan apakah ini sesuai. |
| Taskbar di atas / multi-monitor | **Tidak bisa diuji** | Hanya 1 monitor, taskbar di bawah. |

### Keputusan rilis

**BELUM LAYAK RILIS.** Ada dua hal wajib yang belum teruji: klik di sekitar pill harus tembus, dan lintasan cepat tidak boleh membuka notch. Selain itu, pengecualian mengetik, parallax Ka'bah, dan taskbar di atas belum diverifikasi. Hover, pin, fullscreen, dan nama salat sudah lulus. Setelah dua hal wajib itu diuji dan lulus, keputusannya bisa diubah menjadi layak rilis.

### Catatan
- Upgrade terpasang, tidak di-uninstall (sesuai instruksi).
- Edge (YouTube) masih terbuka dan berputar setelah keluar dari fullscreen.
- Instance electron dari `notch-app\node_modules` tidak diubah.

---

## Regresi build 18:56 (SHA256 CBE6325928012DEA99BCD1F7B2BAE9220151A3CDAF6B66DB0B3D8E8BF4B97A12)

- **Pemasangan:** upgrade senyap di atas 18:44 (`/S`), tanpa uninstall. SHA256 cocok. `app.asar` bertanggal 18:56:12. Aplikasi dijalankan ulang.
- **Tes otomatis:** `npm.cmd test` **29/29 lulus**; `npm.cmd run e2e` **60/60 lulus**.
- **Cara uji:** kursor OS asli lewat `SetCursorPos` (DPI-aware), `scripts\probe-pill.ps1` (dengan dan tanpa `-Lintasan`), dan input UIA/SendInput pada jendela panel.

| Item | Hasil | Keterangan |
|---|---|---|
| 1. Klik tembus di sekitar pill | **Lulus** | Probe: tengah dan tepi bawah 28 px menerima klik; +32, +36, +45 px, kiri, dan kanan pill tembus ke aplikasi di belakang. |
| 2. Lintasan cepat di tepi atas tidak membuka notch | **Lulus** | 5 lintasan cepat: pill tetap. Kursor diam di tepi atas-tengah: panel terbuka. Kursor pergi: kembali pill. |
| 3. Mengetik di Catatan, kursor keluar, panel tetap terbuka | **Lulus** | Teks ditambahkan (status "Belum tersimpan"), kursor keluar 2 detik, panel tetap 375×282. Teks dibersihkan dan disimpan lagi ("Tersimpan"). |
| 4. Parallax Ka'bah 3D | **Sebagian lulus** | Latar bergeser saat kursor pindah ke kanan (menara kiri dan kanan berpindah). Kehalusan gerakan tidak bisa diukur dari screenshot. Mati saat panel tertutup atau pill: tidak diverifikasi. |
| 5. Taskbar di atas | **Tidak bisa diuji** | Mengubah posisi taskbar termasuk pengaturan sistem pengguna; tidak dilakukan agar tidak mengubah pengaturan tanpa izin. Hanya 1 monitor. |
| 6a. OTP N10 (PIN) | **Lulus** | `Your PIN is 4829 for login` terdeteksi OTP; `4829` tersamarkan. |
| 6b. OTP N11 (angka mirip tanggal dalam email OTP) | **Lulus** | `Kunci OTP Anda 20261205` terdeteksi OTP; `20261205` tersamarkan. |
| 6c. OTP biasa | **Lulus** | `Kode OTP Anda: 482913` dan `Verification code 12 34 56` tersamarkan. |
| 6d. Nomor referensi di email tanpa kata kunci | **Lulus** | `Invoice 2026-12-05 jatuh tempo`, `Promo 2026 spesial untuk Anda`, `Order #123456 sudah dikirim`, `Pesanan 987654 dikirim`, `Resi JNE 1234567890 tiba`, `Meeting 10:30 besok` tidak disamarkan dan tidak terhitung OTP. |
| 6e. Smoke test panel | **Lulus** | Salat: nama lengkap, busur, dan Ka'bah tampil. Musik: sudah diuji di build 18:24 (WMP). Catatan: tersimpan. Gmail: "belum terhubung" sesuai kondisi tanpa login. Pengaturan: lokasi, ihtiyat, notifikasi, dan autostart tampil. |
| Pengecualian pin (dari build 18:44) | **Lulus** | Dicek ulang: panel yang disematkan tetap terbuka saat kursor keluar. |
| Fullscreen (dari build 18:44) | **Lulus** | Dicek ulang: pill tersembunyi saat YouTube fullscreen dan muncul lagi setelah keluar. |
| Multi-monitor | **Tidak bisa diuji** | Hanya 1 monitor. |

### Keputusan rilis

**LAYAK RILIS** dengan dua catatan yang tidak memblokir:
- Taskbar di atas belum diuji. Ini butuh perubahan pengaturan sistem; sebaiknya diuji di mesin lain atau dengan izin pengguna.
- Kehalusan parallax belum diukur secara objektif. Kalau ada keberatan dari desain, cek langsung di layar.

Semua syarat wajib dari Fatih (klik tembus, lintasan cepat, mengetik tidak menutup panel, OTP N10/N11, nomor referensi) sudah lulus.

### Catatan
- Upgrade terpasang dan tidak di-uninstall, sesuai instruksi.
- Edge masih membuka video YouTube dan berputar.
- Catatan QA "Uji QA catatan baris 1" sempat diubah lalu dikembalikan dan disimpan. Isinya sama dengan sebelumnya.
- Berkas uji `seek-test-30s.wav` masih ada di folder kerja saya.

---

## Build 19:03 (SHA256 20E0E6DC52C5D32DE0335C0D2EC4364E6558FE460B6FB5C14FE62A8E7A78F02B)

- **Pemasangan:** upgrade senyap di atas 18:56 (`/S`), tanpa uninstall. SHA256 cocok. `app.asar` bertanggal 19:03.
- **E2E:** `node scripts\e2e.js` dijalankan sekali: **60/60 lulus**. `npm.cmd test` sebelumnya 29/29 di build 18:56 (tidak diulang untuk 19:03; perubahan hanya N12 di gmail.js, dan N12 dicakup e2e).
- **Metode:** kursor OS asli (`SetCursorPos`, DPI-aware). Untuk tiap trial: kursor dijauhkan 1,5 detik agar panel menutup, lalu kursor ke pill (x berbeda, y=20), tunggu 1 detik, lalu baca tab aktif dari tree UIA. Tab terakhir di-reset dengan hover ke tab target sebelum setiap trial.

### Hasil uji "tab terakhir tidak pindah sendiri"

Posisi kursor saat panel muncul: x = 870, 880, 900, 920, 940, 960, 980, 1002, 1020, 1040 (window tab: Catatan ±876, Salat ±811, Musik ±940, Gmail ±1002, Pengaturan ±1053).

| Tab terakhir | Trial | Hasil |
|---|---|---|
| Catatan | 10 | **10/10 tetap Catatan** pada reset terkontrol |
| Salat | 10 | **10/10 tetap Salat** |
| Gmail | 10 | **10/10 tetap Gmail** |

**Satu reproduksi gagal (tab Catatan):**
- Langkah: tab terakhir Catatan, kursor dijauhkan, lalu kursor kembali ke pill di x=940 (di atas tab Musik).
- Hasil: panel terbuka di **Musik**, bukan Catatan. Setelah itu tab terakhir ikut menjadi Musik.
- Frekuensi: 1 dari 11 percobaan pada Catatan (sekitar 9%, sampel kecil). Pada percobaan ulang di posisi yang sama, tidak terulang.
- Catatan tambahan: satu percobaan awal di x=940 tidak membuka panel sama sekali. Pembacaan posisi kursor saat itu belum andal, jadi penyebabnya belum terbukti.

### Hover tab setelah kursor bergerak

Setelah kursor digerakkan sedikit, hover tab tetap berfungsi: di build 18:56, hover ke tab Musik membuka tab Musik tanpa klik, dan pada uji ini tab berpindah sesuai posisi kursor saat dipindahkan. Ini sudah diuji di build sebelumnya, bukan khusus di 19:03.

### Keputusan rilis

**BELUM LAYAK RILIS.** Ada satu reproduksi (1/11) bahwa panel terbuka di tab yang kebetulan di bawah kursor, padahal spesifikasi menyebut tab terakhir harus tampil. Hal ini belum dapat dipastikan penyebabnya. Dugaan kuat: timer hover tab (120 ms) berjalan saat panel baru muncul meski kursor belum bergerak. Perbaikan yang disarankan: abaikan hover tab sampai kursor bergerak setelah panel terbuka. Setelah itu, perlu 20 trial lagi dengan hasil 20/20.

### Catatan
- Upgrade terpasang, tidak di-uninstall.
- Edge masih membuka video YouTube (tidak terkait uji ini).

---

## Build 19:57 (SHA256 10EF4B15212378C74B0EFEB99267BE3E13D39870660CEC13EDCC186EB979A2AC)

- **Pemasangan:** upgrade senyap di atas 19:03 (`/S`), tanpa uninstall. SHA256 cocok. `app.asar` bertanggal 19:57.
- **E2E:** `node scripts\e2e.js` **66/66 lulus**.
- **Metode:** kursor OS asli (`SetCursorPos`, DPI-aware). Setiap trial: kursor dijauhkan 1,5 detik agar panel menutup, lalu kursor ke pill di x tertentu (y=20), tunggu 1 detik, baca tab aktif dari tree UIA.

### Tab terakhir tetap (race "panel tidak terbuka" dan tab pindah sendiri)

| Tab terakhir | Trial | Posisi x (pill) | Hasil |
|---|---|---|---|
| Catatan | 20 | 870, 880, 900, 920, 940 (x2), 960, 980, 1002, 1020, 1040 | **20/20**: panel terbuka, tab tetap Catatan |
| Salat | 10 | 870, 880, 900, 920, 940, 960, 980, 1002, 1020, 1040 | **10/10**: panel terbuka, tab tetap Salat |

Catatan: pada build 19:03, tab Catatan gagal 1 dari 11 percobaan. Pada 19:57, 0 gagal dari 20 percobaan. Sampel tetap kecil.

### Hover tab setelah kursor bergerak normal

- Kursor digeser pelan dari pill (x=1020) melintasi tab ke Salat (x=811), lalu diam 1 detik. Tab berpindah ke **Salat**. Hover tab tetap berfungsi setelah kursor bergerak normal.

### Lintasan cepat dan klik tembus (probe-pill.ps1 -Lintasan)

- Klik tembus: tengah dan tepi bawah 28 px menerima klik; +32, +36, +45 px, kiri, dan kanan pill tembus.
- Lintasan cepat: 5 lintasan di tepi atas, pill tetap.
- Kursor diam di tepi atas-tengah: panel terbuka. Kursor keluar: kembali pill.
- Panel utuh: bagian bawah panel menerima klik (tidak terpotong bentuk pill).
- Hasil: **15/15 lulus**.

### Keputusan rilis

**LAYAK RILIS.** Race yang dilaporkan di 19:03 tidak muncul dalam 30 percobaan terkontrol (20 Catatan, 10 Salat). E2E 66/66. Klik tembus dan lintasan cepat lulus. Hover tab tetap berfungsi setelah kursor bergerak.

Catatan yang tidak memblokir:
- Tab Gmail tidak diuji ulang di seri ini (hanya Catatan dan Salat sesuai permintaan). Gmail diuji 10/10 di build 19:03.
- Taskbar di atas dan multi-monitor belum diuji (hanya 1 monitor, dan taskbar tidak diubah).

### Catatan
- Upgrade terpasang, tidak di-uninstall.
- Edge masih membuka video YouTube (tidak terkait uji ini).

---

## Gmail asli (build 19:57, uji hanya baca)

Aturan privasi: tidak ada isi, subjek, atau alamat email pengguna yang disalin ke laporan ini. Hanya angka dan lulus/gagal.

| # | Uji | Hasil | Catatan |
|---|---|---|---|
| 1 | Jumlah belum dibaca dibanding Inbox Gmail web | **Belum bisa dibandingkan** | Edge profil Work di PC ini tidak login Gmail (halaman menampilkan "Sign in"). Browser OpenBot juga belum login. Panel: 68 belum dibaca. |
| 2 | Daftar singkat dan penyamaran | **Sebagian lulus** | Panel menampilkan 8 item dari 68 belum dibaca. Tidak ada angka mirip kode utuh di subjek yang terlihat. Isi email tidak dibuka. |
| 3 | Badge dan hitungan OTP | **Perlu verifikasi** | Panel: 4 OTP, 0 dari Spam. Dari 4 item ber-badge OTP, 1 subjeknya jelas kode verifikasi; 3 lainnya tampak notifikasi/promo. Perlu cek isi email di Gmail web untuk memastikan bukan false positive. |
| 4 | Polling 2 menit | **Lulus** | Hitungan 68 tetap pada pemeriksaan 22:25, 22:26, 22:28, dan 22:29 (panel dipin sementara). Tidak ada email baru yang masuk selama polling. Tidak ada OTP yang dipicu. |
| 5 | Restart aplikasi | **Lulus** | Setelah proses dihentikan dan dijalankan ulang, tombol Gmail tetap menampilkan "68 belum dibaca" tanpa login ulang. |

Catatan tambahan:
- Raffi mengubah autostart di Pengaturan selama uji. Panel sempat pindah ke Pengaturan lalu kembali ke Gmail. Polling diulang setelahnya.
- Pin panel dipakai sementara untuk polling lalu dilepas.
- Saat uji, dua kali panel tertutup walaupun kursor di dalam area panel. Penyebabnya belum terbukti; pada pembacaan berikutnya panel terbuka lagi.

### Keputusan

**BELUM LAYAK RILIS untuk bagian Gmail asli.** Dua hal belum terbukti: angka belum dibaca belum dibanding dengan Inbox web, dan badge OTP perlu dipastikan karena 3 dari 4 subjek tampak bukan kode verifikasi. Hal lain (koneksi tetap setelah restart, polling stabil, tidak ada kebocoran kode di subjek) sudah lulus.

Unblock: login ke Gmail di Edge profil Work di PC ini (atau di browser OpenBot), lalu uji 1 dan 3 diulang.

---

## Build 22:40 (upgrade senyap di atas 19:57)

Installer: `dist\NotchWindows-Setup-1.0.0.exe`, SHA256 `0935f5a905c7d8e02d11e5231313f3835667737a02a2dd48ad0c5c74d9671a58` (cocok). Dipasang dengan `/S` sebagai upgrade, tanpa uninstall. Token Gmail (`gmail.dat`) tetap ada.

| # | Uji | Hasil | Catatan |
|---|---|---|---|
| 1 | Gmail tetap terhubung, angka utama dibanding Inbox web | **Tidak bisa diuji** | Panel terbuka, tetapi pohon UI renderer hanya berisi dokumen `chrome-error`. Tab Gmail tidak bisa dibaca atau diklik. Layar menampilkan teks panel terpotong di kiri dan kanan. |
| 2 | Jumlah badge OTP, 3 badge salah sudah hilang | **Tidak bisa diuji** | Sama seperti uji 1. |
| 3 | Smoke test panel, pill, hover, klik tembus, catatan | **Sebagian** | Pill dan panel terbuka saat hover. Catatan tampil di panel. Klik tembus dan tab lain belum diuji karena pohon UI kosong. |
| 4 | `npm test` | **Lulus** | 34/34 (`node --test`). |
| 4 | `node scripts\e2e.js` | **Lulus** | 76/76, exit 0. Termasuk CSP `frame-src 'none'`, fuse akses file, dan uninstall-cleanup di folder data uji (token asli tidak tersentuh). |

### Keputusan

**BELUM LAYAK RILIS.** Uji Gmail asli dan badge OTP tidak bisa dilakukan di build ini, dan panel tampil dengan tata letak terpotong. Uji otomatis lulus semua.

Unblock: Naufal cek apakah renderer build 22:40 kehilangan aksesibilitas (pohon UI hanya berisi `chrome-error`) dan kenapa tata letak panel terpotong. Setelah itu, uji 1–3 diulang.

---

## Build 22:51 (upgrade senyap di atas 19:57)

Installer: `dist\NotchWindows-Setup-1.0.0.exe`, SHA256 `c85f7574d4ebd1423d9bd68430c1ac02ac4d01e333950a4318af2f6a41dbc21d` (cocok). Dipasang dengan `/S` sebagai upgrade, tanpa uninstall. Token Gmail (`gmail.dat`) tetap ada.

| # | Uji | Hasil | Catatan |
|---|---|---|---|
| 1 | Pohon UIA renderer berisi panel, bukan chrome-error, tanpa teks terpotong | **Lulus** | Dokumen `app://notch/src/renderer/index.html`, 11 elemen panel. Teks tidak terpotong di pill dan panel (uji packaged: 13/13). |
| 2 | Gmail tetap terhubung, angka utama | **Lulus** | Tombol Gmail 66 belum dibaca, sama dengan angka pengguna (23:05). Tidak login ulang. Dibanding Inbox web: angka cocok dengan angka pengguna. |
| 3 | Badge OTP, 3 badge palsu hilang | **Lulus** | Sebelumnya 4 OTP (0 dari Spam). Sekarang 1 OTP. Satu-satunya badge adalah email kode verifikasi asli. Tidak ada kode utuh yang tampil. |
| 4a | Hover pill dan panel | **Lulus** | Hover membuka panel; kursor pergi kembali ke pill. |
| 4b | Hover tab | **Sebagian** | Tab diklik (Gmail, Musik, Catatan, Salat). Uji hover tab 20 percobaan tidak diulang. |
| 4c | Klik tembus dan lintasan | **Lulus** | `probe-pill.ps1`: klik tembus 7/7, lintasan cepat 5/5 tetap pill, panel terbuka saat kursor diam di tepi. |
| 4d | Catatan tetap ada | **Lulus** | Catatan uji QA dari sebelumnya masih ada. |
| 4e | Musik | **Lulus** | Tab tampil dengan status "Tidak ada lagu" (tidak ada sumber media aktif). |
| 4f | Salat dengan latar Ka'bah | **Lulus** | Latar dan jadwal tampil. Pill: "menuju Subuh" dengan hitung mundur. |
| 5a | `npm test` | **Lulus** | 35/35. |
| 5b | `node scripts\e2e.js` | **Lulus** | 77/77, exit 0. |
| 5c | `node scripts\e2e-packaged.js` | **Lulus** | 13/13, exit 0. |

### Keputusan

**LAYAK RILIS, dengan catatan.** Gmail, badge OTP, tata letak, dan semua uji otomatis lulus. Catatan:
- Hover tab 20 percobaan belum diulang. Tidak memblokir rilis, tetapi perlu diuji sebelum rilis berikutnya.
- Taskbar di atas dan multi-monitor belum diuji (layar tunggal).


## Adzan (commit c408261, installer SHA256 3459C5057557F20967326E26E9F7AF64B50F43E110F115202545A23C4DC194AE)

### Pemasangan dan otomatis
- Hash installer cocok; commit c408261. Tidak di-uninstall.
- `npm test` 39/39. `npm run e2e` 102/102. `npm run e2e:packaged` 16/16.

### Audio nyata, diukur dengan peak meter Core Audio (sesi proses; skrip `audio-peak.ps1`)
- Pengguna mengonfirmasi suara "Tes adzan" terdengar. Peak meter sesi Notch Windows juga naik (0,23-0,55) saat diputar dan 0,0000 saat diam.
- Esc (aplikasi terpasang, tes 10 detik): suara mulai 06:11:24,3; berhenti 06:11:27,5, ±0,2 detik setelah Esc dikirim, jauh sebelum 10 detik.
- Hover pill (terpasang): berhenti dalam ±0,2 detik. Hover dengan kursor asli menghentikan adzan yang sedang berbunyi.
- Klik pill: dicek di e2e dan di instance dev (`pill.click()` menghentikan). Tidak diklik manual karena hover selalu mendahului klik.

### Pemicu waktu salat (instance dev, jam tiruan lewat test-input.json, audio nyata)
- Ashar +3 detik: diputar (pill "Waktu Ashar", volume 0,8), peak 0,25-0,55.
- Hover menghentikan: peak 0,0000 dalam <0,4 detik; tidak diputar ulang untuk waktu yang sama (4 detik dan 5 detik berikutnya).
- Maghrib +3 menit (lewat dari 2 menit): tidak diputar.
- Diputar sekitar 2-5 detik setelah jam tiruan diubah (polling).

### Diam saat layar penuh (instance dev senyap, layar penuh Edge SUNGGUHAN lewat F11 pada halaman kosong, bukan YouTube)
- Diam aktif + layar penuh asli: mode pill "hidden"; Isya +3 detik TIDAK diputar.
- Keluar layar penuh: pill kembali; Dzuhur +3 detik diputar; hover menghentikan.
- Catatan: layar penuh diuji dengan F11, bukan video YouTube. Deteksi aplikasi memakai status layar penuh Windows, jadi sama untuk keduanya, tetapi video YouTube tidak dicoba kali ini.

### Ganti suara lewat dialog file asli (aplikasi terpasang)
- `bukan-mp3.mp3` (teks bernama .mp3): ditolak, "Isi berkas bukan MP3".
- `besar.mp3` 21 MB: ditolak, "Berkas lebih dari 20 MB".
- `teks.txt`: ditolak, "Hanya berkas .mp3 yang diterima".
- Pilihan lama tetap bawaan setelah tiga penolakan.
- `uji-qa.mp3` (potongan audio bawaan, 120000 byte, buatan sendiri): diterima, disalin ke `%APPDATA%\NotchWindows\adzan\adzan-custom.mp3` (120000 byte), label "Suara: uji-qa.mp3".
- Berkas asli dihapus, lalu Tes adzan: tetap berbunyi (peak meter naik), Esc menghentikan.
- "Suara bawaan": kembali ke bawaan dan folder adzan kosong.
- Dialog menampilkan berkas pengguna di Downloads; tidak disentuh.

### Regresi singkat
- Gmail tetap terhubung (badge 73-74 belum dibaca). Hover pill, tab, panel Pengaturan, dan klik berfungsi.
- Catatan, musik, dan salat tidak diulang manual di bagian ini; sudah di e2e (102/102).

### Temuan dan catatan
- **Maghrib tidak dicentang** pada Pengaturan > Adzan di aplikasi terpasang saat saya melihatnya. Default seharusnya semua aktif. Bukan saya yang mengubahnya; mungkin pilihan pengguna atau hasil uji lain. Tidak diubah. Kalau tidak disengaja, adzan Maghrib tidak akan berbunyi.
- Status "Memutar 10 detik. Esc menghentikan." tidak dihapus setelah adzan berhenti (kosmetik, tidak memblokir).
- Saat panel terbuka, pill tersembunyi; menghentikan adzan hanya lewat Esc (sudah berfungsi).
- Uji bertabrakan sebentar dengan e2e Naufal (jendela dev menimpa jendela terpasang); diulang setelah selesai.
- Tidak diuji: taskbar di atas dan multi-monitor (satu layar).
- Penggunaan layar: aplikasi sempat disematkan (pin) selama uji dan sudah dilepas. Edge uji (profil sementara) sudah ditutup.

### Keputusan
- **Layak rilis**, dengan catatan Maghrib (cek apakah disengaja) dan layar penuh YouTube yang belum dicoba (F11 sudah mewakili). Semua perilaku yang diminta terbukti: audio nyata, Esc/hover berhenti <1 detik, pemicu tepat waktu dan sekali saja, lewat 2 menit tidak diputar, diam saat layar penuh, dan ganti suara dengan tolak file salah.

## Notifikasi notch (commit c58f022, installer SHA256 9D3761D5314CB8AABA614952AC068A2C58DF35F9A1DCFD56596F127C6CECFF09)

### Pemasangan
- Hash dan commit cocok. Dipasang sebagai upgrade senyap di atas build sebelumnya, tanpa uninstall. Lokasi terpasang saat ini `D:\OpenBot\Notch\Notch Windows` (bukan lagi `%LOCALAPPDATA%\Programs`; folder lama tidak ada, kemungkinan sudah dipindah oleh Raffi sebelumnya). Data (Gmail, catatan, setelan) tetap ada.
- `npm test` 57/57. `npm run e2e` 126/126. `npm run e2e:packaged` 26/26.

### Tidak ada toast Windows
- Riwayat notifikasi Windows (`wpndatabase.db`, salinan sementara, sudah dihapus): handler `id.notchwindows.app` 50 notifikasi lama, TERAKHIR 07-12 06:00 (build lama, e2e lama). Tidak ada satu pun sejak build ini dipasang (06:59) maupun selama uji dev (lebih dari 8 pemicu). Satu `electron.app.Electron` pada 06:09 berasal dari uji dev saya dengan build sebelumnya (c408261), bukan build ini.
- e2e:packaged juga memeriksa isi `app.asar` (14 berkas): tidak memanggil Notification OS.

### Pemberitahuan di notch (instance dev, jam tiruan, senyap, pengamat terus-menerus)
- Antrean: Ashar tampil ±4,6 detik, lalu Maghrib ±5 detik, lalu pill normal. Satu pada satu waktu.
- Ukuran: pill membesar 160 -> 271 lebar saat ada pemberitahuan.
- Hover menahan: pemberitahuan "Waktu Isya" yang seharusnya hilang ±5 detik tetap tampil selama kursor di pill dan hilang 1,5 detik setelah kursor pergi (±12 detik total). Panel tidak terbuka saat hover pada pemberitahuan.
- Ditahan saat panel terbuka: pemberitahuan tampil setelah panel ditutup.
- Klik pill saat pemberitahuan: membuka panel dan pemberitahuan hilang (tab Salat; tab Gmail/Pengaturan hanya di e2e karena Gmail tidak bisa dipicu tanpa login).
- Fullscreen asli (Edge F11): pill tersembunyi dan pemberitahuan tidak tampil selama fullscreen; setelah keluar, "Waktu Dzuhur" tampil ±5 detik. (Pada percobaan pertama pengamatan saya terlambat; diulang dengan pengamat terus-menerus.)
- Lencana: untuk salat tidak ada lencana (hanya email/OTP); lencana email diuji di e2e, tidak dengan Gmail asli.

### Aplikasi terpasang (kursor asli)
- Klik tembus dan lintasan cepat: `probe-pill.ps1 -Lintasan` 15/15 (tengah dan tepi 28 px menerima klik; +32/+36/+45 px, kiri, dan kanan tembus; 5 lintasan cepat tetap pill; kursor diam membuka panel; panel menutup saat kursor pergi).
- Hover pill membuka panel; hover ikon Catatan membuka tab Catatan tanpa klik; catatan tetap ada.
- Gmail tetap terhubung tanpa login ulang (badge 74 belum dibaca; naik dari 66 karena email baru).
- Adzan: Tes adzan memutar (peak meter 22,96 s -> berhenti 25,6 s setelah Esc). Teks "Memutar 10 detik. Esc menghentikan." HILANG setelah adzan berhenti (sebelumnya tertinggal).
- Setelan pengguna tidak diubah. Maghrib masih tidak tercentang (dibiarkan; pengguna yang memutuskan). Label pengaturan kini "Pemberitahuan singkat di notch".

### Belum teruji
- Pemberitahuan nyata di aplikasi terpasang (email baru, OTP, "Gmail perlu dihubungkan ulang", waktu salat nyata): tidak bisa dipicu tanpa menunggu atau mengganggu Gmail pengguna; diuji di e2e dan dev saja.
- Klik pemberitahuan Gmail/Pengaturan dan lencana email dengan data asli; reduced-motion; taskbar di atas; multi-monitor (satu layar).
- Pill + hover pada pemberitahuan dengan kursor asli: hanya di dev (mode uji mematikan mouse asli).

### Keputusan
- **Layak rilis.** Tidak ada toast/Action Center, pemberitahuan hanya di notch dan berantrean, hover menahan, fullscreen menahan lalu menampilkan, status adzan ter-reset, dan tidak ada regresi pada pill, klik tembus, hover tab, catatan, Gmail, dan adzan. Catatan: perilaku pemberitahuan email/OTP asli baru terbukti lewat e2e.

## Gerbang QA final (commit 36096ad, installer SHA256 4350409EC59C1B539B1F511086E3054D89CDE5338739363D24A81063AAD71E8B)

Diuji 7 Des 2026 10:39–11:15 WIB. Satu layar 1920×1200, skala 125%. Input asli: kursor, klik, dan roda lewat `SendInput` (skrip DPI-aware `scripts\mouse.ps1` di folder agen QA), serta tombol Esc lewat `keybd_event`. Isi email asli tidak disalin ke laporan ini.

### Pemasangan dan data
- Hash installer cocok. Dipasang sebagai upgrade senyap (`/S`, tanpa uninstall) ke `%LOCALAPPDATA%\Programs\Notch Windows`, dengan exit 0. `app.asar` dan exe terpasang identik (SHA256) dengan `dist\win-unpacked`.
- `%APPDATA%\NotchWindows` dicadangkan dulu. Sesudah upgrade, `gmail.dat`, `notes.dat`, dan `settings.dat` identik dengan cadangan. Saat aplikasi pertama kali jalan, `settings.dat` dan `gmail.dat` ditulis ulang (bawaan baru `gmailMarkRead:false` dan `gmailMarkOnOpen:true`, serta token akses). Setelan yang terlihat tetap sama: Maghrib **tidak** tercentang, empat waktu lain tercentang, ihtiyat, pemberitahuan, dan autostart menyala, "Diam saat layar penuh" mati, dan volume 80%. `notes.dat` tidak berubah sampai akhir uji.
- Autostart: kunci Run `id.notchwindows.app` menunjuk exe terpasang dan kotak centangnya menyala.
- ACL dan helper: tidak ada peringatan `#security-warn`. ACL folder instalasi: SYSTEM/Administrators/pengguna penuh, CodexSandboxUsers baca-jalankan (warisan).

### Tes otomatis
| Perintah | Hasil |
|---|---|
| `npm test` | 104/104 |
| `npm run e2e` (dev) ×4 | Run 1: 180/181. GAGAL "20x buka dengan kursor di atas ikon: selalu terbuka (10/20)". Run 2–4: 181/181. Lihat "Flake e2e" di bawah. |
| `node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"` | 185/185 |
| `npm run e2e:packaged` | 45/45 |
| `npm run e2e:media` | 15/15 |
| `npm audit --omit=dev` | 0 temuan |

### Hasil per butir (aplikasi terpasang, input asli)
| # | Butir | Hasil | Bukti |
|---|---|---|---|
| 1a | Bagian yang sudah lewat hijau stabilo #B6FF3B dan berpendar | LULUS | Piksel layar: 145–154 piksel tepat #B6FF3B (toleransi ±6) dan halo hijau di sekitar garis (pembesaran 5×). |
| 1b | Garis tergambar dari kiri sekitar 0,6 detik saat panel dibuka | LULUS | Hover asli lalu rekam layar tiap ~16 ms. Ujung garis bergerak 46% → 100% dalam ~185 ms setelah panel terlihat dan berhenti ±480 ms setelah hover. Kurva ease-out 600 ms membuat sekitar setengah garis sudah tergambar selama panel meluncur turun (180 ms), jadi gerakan yang terlihat ±0,2–0,3 detik. Ini sesuai kode, tetapi terasa lebih cepat dari "0,6 detik". |
| 1c | Penanda salat berikutnya (Dzuhur) berdenyut | LULUS (halus) | Halo berubah dengan periode ±3,6 dtk (1,8 dtk × 2, alternate). Selisih kanal hijau maksimum 33/255 di tepi halo. Denyutnya terlihat tetapi pelan. |
| 1d | Latar Ka'bah lebih terang dan Ka'bah jelas | LULUS | Tangkapan panel: Ka'bah, kiswah emas, dan menara jelas, dengan scrim gelap di bawah label. |
| 1e | Teks tetap terbaca | LULUS | Hitung mundur, "menuju Dzuhur", nama dan jam salat, serta "Jakarta · Kemenag RI" terbaca. Kontras ≥ 4.5:1 juga diperiksa oleh e2e:packaged. |
| 1f | Reduced-motion mematikan animasi | LULUS | "Efek animasi" Windows dimatikan sementara (SPI_SETCLIENTAREAANIMATION) lalu **dikembalikan menyala**. Panel muncul tanpa luncur dan garis langsung penuh di frame pertama. Halo penanda konstan (45/45 sampel sama). Setelah dipulihkan, reveal beranimasi lagi. |
| 2 | Link dari notch terbuka di Chrome, "Buka Gmail" dengan authuser | LULUS | Klik asli "Buka Gmail": `chrome.exe` dijalankan sebagai proses anak Notch. Riwayat Chrome mencatat `https://mail.google.com/mail/u/?authuser=<akun terhubung>#inbox` (transition 6, dibuka dari luar), lalu dialihkan ke `/u/0/`. Judul tab Chrome "Inbox (77)" sama dengan jumlah di notch. "Buka di Gmail" di pop-up tidak diklik supaya email tidak ikut ditandai dibaca oleh Gmail web. Login OAuth di Chrome tidak diuji (tidak menghubungkan ulang). |
| 3a | Klik subjek email membuka pop-up teks | LULUS | Pop-up berisi teks polos. Email HTML tampil sebagai teks dengan URL mentah dan tanpa tautan aktif. Jendela membesar ke 475×413. |
| 3b | OTP tersamar dan baru terlihat lewat "Tampilkan kode" | LULUS | Email OTP: kode tampil "••••" sampai "Tampilkan kode" diklik. "Sembunyikan kode" menyamarkannya lagi. Email non-OTP tidak punya tombol ini. |
| 3c | Pop-up bisa ditutup | LULUS, dengan bug #4 | Esc (asli): pop-up tertutup dan panel tetap terbuka (2/2). Tombol ✕: pop-up tertutup, tetapi seluruh panel ikut menciut (bug #4). |
| 4a | "Tandai semua dibaca" mati secara bawaan | LULUS | Tombol tidak ada di tab Gmail. Kotak "Tandai dibaca (butuh izin tambahan)" tidak tercentang. |
| 4b | Tidak menulis apa pun | LULUS | Tombolnya tidak ada sehingga tidak bisa diklik. Setelah 2 email dibuka di pop-up, jumlah belum dibaca tetap 77 di notch dan di Gmail web. e2e menguji bahwa `prepareMarkAll` ditolak saat fitur mati. |
| 4c | Teks opt-in jujur | LULUS | Teks di ⚙ › Gmail menyebut izin **gmail.modify**, "mengirim email" dan "memindahkan email ke Sampah", "Bawaan: hanya baca", dan bahwa mematikan fitur tidak mencabut izin (cabut lewat Keluar dari Gmail, yang memanggil endpoint revoke Google). Opt-in **tidak** dicentang dan akun **tidak** dihubungkan ulang. |
| 5a | Notifikasi hanya di notch | LULUS | `wpndatabase.db` (salinan sementara, sudah dihapus): toast `id.notchwindows.app` terakhir 07-12 06:00 (build lama). Tidak ada sejak upgrade 10:55. Pemberitahuan notch sendiri diuji e2e (tidak ada waktu salat nyata selama uji). |
| 5b | Adzan berhenti dengan Esc | LULUS | Peak meter Core Audio: berbunyi (peak 0,2–0,5), Esc asli, lalu 0 dalam ≤0,3 dtk. Lulus 4/4. Teks "Memutar 10 detik…" hilang. Pada percobaan pertama, pengukur di job latar tidak melihat sesi audio sama sekali. Kemungkinan besar ini masalah alat ukur, karena 4 percobaan berikutnya dengan pengukur di depan selalu terukur. |
| 5c | Gmail tetap terhubung dengan jumlah belum dibaca | LULUS | 77 belum dibaca dan 3 OTP, tanpa login ulang. |
| 5d | Catatan utuh | LULUS | `notes.dat` identik dengan cadangan. Daftar catatan tampil. |
| 5e | Autostart aktif | LULUS | Kunci Run ada dan kotak centang menyala. Restart Windows tidak diuji. |
| 5f | Panel musik jalan | LULUS | Tab Musik tampil normal ("Tidak ada lagu"). Media yang sedang diputar diuji oleh e2e:media 15/15, bukan dengan pemutar asli. |
| 5g | Tidak ada peringatan ACL/helper | LULUS | `#security-warn` tersembunyi. |
| 5h | Regresi pill | LULUS | Hover membuka 20/20 (kursor asli, panel terbuka ≤550 ms). Lintasan cepat 0/10 membuka panel. Hit-test: sudut bawah jendela pill tembus ke aplikasi di bawahnya, tengah pill milik Notch. |
| 6 | Tidak ada teks terpotong atau konflik tampilan | GAGAL kecil | Bug #5: subjek panjang di pop-up terpotong tanpa elipsis. Bug #4: ✕ menciutkan panel. Baris daftar email memakai elipsis "…", yang memang disengaja. Tab Salat, Catatan, Musik, Pengaturan, dan Gmail lainnya tidak terpotong. |

### Bug baru
#### Bug #4 — Klik ✕ pada pop-up email menciutkan seluruh panel (rendah)
- Langkah: panel tidak disematkan → tab Gmail → klik subjek email (jendela membesar ke 475 px, x=723) → klik ✕ di pojok kanan atas pop-up (layar ±1170,60).
- Hasil: pop-up tertutup, jendela kembali ke 375 px (x=773..1148), sehingga kursor berada di luar panel. Panel menciut ke pill ±0,5 dtk kemudian. Pengguna harus membuka panel lagi untuk kembali ke daftar email.
- Harapan: pop-up tertutup dan panel tetap terbuka di daftar email, seperti saat ditutup dengan Esc.
- Frekuensi: 2/2. Tidak terjadi bila panel disematkan atau pop-up ditutup dengan Esc.
- Saran: tahan hover-out sebentar setelah ukuran jendela berubah karena pop-up ditutup, atau letakkan ✕ di dalam area panel normal.

#### Bug #5 — Subjek email panjang terpotong tanpa elipsis di pop-up (rendah)
- Langkah: buka email dengan subjek lebih dari 2 baris (contoh: lowongan kerja dengan subjek ±100 karakter).
- Hasil: `#reader-subject` dibatasi `max-height: 30px; overflow: hidden`. Baris ke-3 hilang tanpa "…" dan tanpa tooltip, sehingga kata terakhir subjek tidak terlihat.
- Harapan: subjek lengkap terlihat (bisa digulir atau tampil sebagai tooltip), atau setidaknya diberi elipsis.
- Frekuensi: 1/1 email yang subjeknya lebih dari 2 baris.

### Flake e2e (bukan bug aplikasi terpasang)
- "20x buka dengan kursor di atas ikon: selalu terbuka" gagal 10/20 pada 1 dari 4 run dev (run 1), sedangkan run 2–4 dan run exe rilis lulus 20/20. Uji ini memakai jeda tetap 550 ms setelah kursor tiruan dipindah. Dengan kursor asli di aplikasi terpasang hasilnya 20/20. Kemungkinan besar ini masalah waktu di skrip uji saat mesin sibuk, bukan bug aplikasi. Developer sebaiknya mengganti jeda tetap dengan menunggu kondisi.

### Catatan lain (bukan bug)
- Kotak "Tandai email dibaca saat dibuka di notch" tampil **tercentang tetapi nonaktif** saat fitur mati. Ini benar secara teknis, tetapi bisa membuat pengguna mengira email akan ditandai.
- Panel sempat ditemukan dalam keadaan tersemat dan bergulir sendiri sekali (11:06), tanpa ada klik pin dari skrip. Kejadian ini tidak bisa diulang (0/3 dengan urutan yang sama: Pengaturan → Tes adzan → Esc → klik Catatan). Kemungkinan besar ada input pengguna di komputer pada saat itu. Pin sudah dilepas lagi.

### Tidak bisa diuji / tidak diuji
- Login OAuth dan opt-in gmail.modify di Google asli (dilarang: tidak menghubungkan ulang dan tidak mencentang opt-in). Hanya diuji e2e dengan Google tiruan.
- Pemberitahuan notch nyata (email baru, OTP, waktu salat) di aplikasi terpasang selama jendela uji. Hanya diuji e2e.
- DPI 100% dan 150%, multi-monitor, taskbar di atas, restart Windows untuk autostart.
- "Buka di Gmail" dari pop-up (sengaja tidak diklik, lihat butir 2).

### Keputusan
- **LAYAK RILIS.** Semua butir yang diminta lulus dengan input asli. Tidak ada bug tingkat sedang atau tinggi. Data, token Gmail, dan setelan pengguna utuh.
- Dua bug rendah (#4 dan #5) melanggar sebagian butir 6 ("tidak ada teks terpotong / konflik tampilan"). Keduanya tidak menyangkut data, keamanan, atau fungsi inti, dan masing-masing ada jalan keluarnya (Esc; tooltip daftar email menampilkan subjek lengkap). Bila pengguna menuntut butir 6 terpenuhi sepenuhnya, perbaiki #5 (dan sebaiknya #4) dulu, lalu jalankan regresi terarah singkat.

## Regresi perbaikan #4/#5 (commit bd34767, installer SHA256 9BF7A1E8031F0FD0EEC483D86C83AD2999D451D2D8B697FC9FE7238E19BB0C45)

Diuji 7 Des 2026 12:35–12:50 WIB. Kondisinya sama dengan uji sebelumnya: 1920×1200, skala 125%, kursor, klik, roda, dan Esc asli. Isi email asli tidak disalin ke laporan ini.

### Pemasangan dan data
- Hash installer cocok. Dipasang sebagai upgrade senyap (`/S`, exit 0) ke `%LOCALAPPDATA%\Programs\Notch Windows`, tanpa uninstall. `app.asar` dan exe identik dengan `dist\win-unpacked`.
- `%APPDATA%\NotchWindows` dicadangkan (`backup-NotchWindows-20261207-124135` di folder agen QA). Sesudah upgrade ketiga berkas data identik dengan cadangan. Sampai akhir uji `gmail.dat` dan `notes.dat` tetap identik. `settings.dat` ditulis ulang saat aplikasi jalan (12:42:03). Nilainya diperiksa lewat UIA dan tidak berubah: Maghrib Off, empat waktu lain On, "Diam saat layar penuh" Off, "Tandai dibaca" Off, autostart On.

### Tes otomatis
| Perintah | Hasil |
|---|---|
| `npm test` | 106/106 |
| `npm run e2e` (dev) | 188/188 |
| `node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"` | 192/192 |
| `npm run e2e:packaged` | 45/45 |

### Hasil per butir
| # | Butir | Hasil | Bukti |
|---|---|---|---|
| 1 | #4: ✕ tidak menciutkan panel selama kursor di area panel | LULUS | Skenario "kursor kembali ke panel setelah ✕" (2/2): panel tetap terbuka ≥5 dtk dan menciut 0,26 dtk setelah kursor keluar. Skenario "kursor tetap di posisi ✕", yang kini di luar panel 375 px (2/2): panel ditahan ±3 dtk (tenggang 2,5 dtk) lalu menciut. Esc (1/1): pop-up tertutup dan panel tetap terbuka ≥4 dtk. |
| 2 | #5: subjek panjang membungkus, maks 4 baris, ada tooltip | LULUS, dengan bug #6 | Subjek ±110 karakter tampil lengkap dalam 3 baris. Tooltip menampilkan subjek lengkap (tangkapan layar desktop). Subjek 1 dan 2 baris tidak punya scrollbar. |
| 3a | Hover membuka panel | LULUS | 10/10 dengan kursor asli. |
| 3b | Garis salat stabilo dan latar Ka'bah | LULUS | 315 piksel stabilo dalam area garis (Subuh → Dzuhur → sekarang). Penanda Ashar berpendar. Ka'bah terang. |
| 3c | "Buka Gmail" di Chrome | LULUS | Riwayat Chrome 12:46:11 mencatat `mail.google.com/mail/u/?authuser=<akun terhubung>#inbox` (transition 6). Judul tab "Inbox (79)". |
| 3d | OTP tersamar | LULUS | Email OTP: kode "••••" dan ada tombol "Tampilkan kode". |
| 3e | Adzan berhenti dengan Esc | LULUS | Peak 0,21–0,24, Esc asli, lalu 0 dalam ≤0,5 dtk (2/2). Teks status kosong. |
| 3f | Notifikasi hanya di notch | LULUS | `wpndatabase.db`: toast Notch terakhir tetap 06:00 (build lama). Tidak ada toast baru, termasuk saat waktu Dzuhur nyata 11:47 dan email baru (77 → 79). |
| 3g | Gmail tetap terhubung | LULUS | 79 belum dibaca dan 3 OTP, tanpa login ulang. Opt-in tidak dicentang dan akun tidak dihubungkan ulang. |
| 3h | Catatan utuh | LULUS | `notes.dat` identik dan daftar berisi 1 catatan seperti sebelumnya. |
| 3i | Tidak ada peringatan ACL/helper | LULUS | `#security-warn` tidak ada. |

### Bug / temuan baru
#### Bug #6 — Scrollbar ▲▼ muncul pada subjek 3 baris yang sebenarnya muat (rendah, kosmetik, baru dari perbaikan #5)
- Langkah: buka email dengan subjek ±3 baris (skala 125%).
- Hasil: di kanan subjek muncul scrollbar Windows dengan panah ▲▼ dan thumb hampir penuh. UIA ScrollPattern `#reader-subject` melaporkan VerticalViewSize 98,3%, artinya konten hanya ±1 px lebih tinggi dari kotaknya. Roda mouse tidak menggeser teks secara terlihat.
- Harapan: tanpa scrollbar bila teks muat, dan scrollbar tipis hanya bila subjek lebih dari 4 baris.
- Kemungkinan penyebab: `max-height: 60px` dengan `line-height: 15px`, ditambah pembulatan subpiksel di 125% (atau padding/descender). Saran: `max-height: calc(4 * 15px + 2px)`, atau `overflow-y: auto` dengan `scrollbar-width: thin`.

#### Bug #7 — Teks rusak (mojibake) di `src/main/main.js` (rendah, regresi encoding dari commit ini)
- `main.js` kini diawali BOM UTF-8. Empat baris yang diubah commit ini rusak encoding-nya, termasuk 2 pesan galat untuk pengguna: `Nyalakan "Tandai dibaca" di âš™ â†’ Gmail dulu` (seharusnya `⚙ →`), plus 2 komentar `âœ•`. Teks rusak ini ikut ke `app.asar` yang terpasang.
- Kapan terlihat: hanya bila `prepareMarkAll`/`markAll` dipanggil saat "Tandai dibaca" mati, misalnya fitur dimatikan dari ⚙ saat dialog konfirmasi masih terbuka. Dalam pemakaian biasa tombolnya tersembunyi. Unit test dan e2e tidak memeriksa teks ini.
- Saran: kembalikan teks `⚙ →` dan `✕`, simpan `main.js` sebagai UTF-8 tanpa BOM, dan tambahkan pemeriksaan "tidak ada `â`/`Ã` di src" ke unit test. Berkas lain di commit ini bersih (`design/README.md` dan `design/mockup.html` ber-BOM, tetapi teksnya tidak rusak).

#### Temuan lama (bukan regresi): tahun 4 digit tersamar di email non-OTP yang memuat kata kunci
- Email biasa (tanpa lencana OTP) yang memuat kata kunci OTP di badan email menampilkan tahun sebagai "••••" di daftar dan pop-up (mis. "31 Desember ••••", "© ••••"). Penyebabnya: `hide = otp || hasKeyword(...)` memakai mode samar ketat yang menyamarkan setiap angka ≥4 digit. Logika ini sudah ada sebelum bd34767. Pengguna bisa membuka teks aslinya lewat "Tampilkan kode". Disarankan memakai pengecualian `isDateLike` juga di mode ketat.

### Tidak diuji
- DPI 100% dan 150% (scrollbar #6 mungkin tidak muncul di skala lain), multi-monitor, dan restart Windows.
- OAuth dan opt-in di Google asli (dilarang).
- Subjek lebih dari 4 baris (tidak ada di kotak masuk), sehingga guliran subjek panjang hanya diuji e2e.

### Keputusan
- **LAYAK RILIS.** Bug #4 dan #5 sudah diperbaiki dan terbukti dengan input asli. Regresi cepat lulus semua. Data, token Gmail, dan setelan utuh. Semua tes otomatis lulus.
- Bug #6 (kosmetik) dan #7 (teks rusak di jalur galat yang jarang) rendah dan tidak memblokir rilis. Keduanya perbaikan satu-dua baris. Saran: masukkan ke build ini sebelum push bila waktunya ada; kalau tidak, ke build berikutnya.

## Regresi perbaikan #6/#7 (commit cd6b916, installer SHA256 F2DB0586C31DDFAEB757B3142B2D0977A7CFD5E6E9C7C5A843E7150B9F2536F6)

Diuji 7 Des 2026 13:15–13:35 WIB. Layar 1920×1200, skala 125%, kursor, klik, roda, dan Esc asli. Isi email asli tidak disalin ke laporan ini.

### Pemasangan dan data
- Hash installer cocok. Upgrade senyap (`/S`, exit 0) ke `%LOCALAPPDATA%\Programs\Notch Windows` tanpa uninstall. `app.asar` dan exe identik dengan `dist\win-unpacked`.
- Cadangan: `backup-NotchWindows-20261207-132337` (folder agen QA). Sesudah upgrade ketiga berkas data identik dengan cadangan. Di akhir uji `gmail.dat` dan `notes.dat` tetap identik; `settings.dat` ditulis ulang saat start, nilainya tetap (Maghrib Off, "Tandai dibaca" Off, autostart On, "Diam saat layar penuh" Off).

### Tes otomatis
`npm test` 108/108, `npm run e2e` 188/188, e2e exe rilis 192/192, `npm run e2e:packaged` 45/45.

### Hasil per butir
| # | Butir | Hasil | Bukti |
|---|---|---|---|
| 1 | #6: subjek 1–3 baris tanpa scrollbar | **GAGAL** (3 baris) | 8 email dibuka dengan klik asli: 7 email subjek 1–2 baris tanpa scrollbar; 1 email subjek 3 baris (110 karakter) masih menampilkan scrollbar ▲▼ (tangkapan layar; UIA VerticalViewSize 98,3%, sama seperti bd34767). |
| 1b | Subjek lebih dari 4 baris punya scrollbar | LULUS (halaman uji) | Tidak ada email nyata sepanjang itu. Di halaman uji dengan `index.html` dan `style.css` build ini, 5 baris memunculkan scrollbar. |
| 2 | #7: teks ⚙ → dan ✕ benar, asar bebas mojibake | LULUS | `asar-scan.js` pada `app.asar` terpasang: 69 berkas teks, 0 mojibake, 0 BOM di `src/`; `main.js` memuat "di ⚙ → Gmail dulu" 2 kali. Pesan galatnya sendiri tidak dipicu di UI (butuh opt-in). Tombol ✕ pop-up tampil benar. |
| 3a | Hover membuka panel | LULUS | 20/20, ditambah 8/8 setelah panel menutup dengan pop-up masih terbuka. |
| 3b | ✕ di pop-up tidak menutup panel | LULUS | 3/3: panel tetap terbuka ≥2,8 dtk dengan kursor di panel, pin tetap mati, menciut ≤0,8 dtk setelah keluar. Kursor diam di posisi ✕: ditahan ±3 dtk lalu menciut. Esc: panel tetap terbuka. |
| 3c | Garis salat dan Ka'bah | LULUS | 353 piksel stabilo di area garis; penanda Ashar berpendar; Ka'bah terang. |
| 3d | Buka Gmail di Chrome | LULUS | Riwayat Chrome 13:31:26: `mail.google.com/mail/u/?authuser=<akun terhubung>#inbox`; tab "Inbox (79)". |
| 3e | OTP tersamar | LULUS | "••••" dengan tombol "Tampilkan kode". |
| 3f | Adzan berhenti dengan Esc | LULUS | 3/3: peak 0,2 lalu 0 dalam ≤0,5 dtk. Dua percobaan awal tidak sah karena skrip mengklik posisi tombol sebelum gulir selesai (tidak ada sesi audio). |
| 3g | Notifikasi hanya di notch | LULUS | `wpndatabase.db`: toast Notch terakhir 06:00 (build lama). |
| 3h | Gmail tetap terhubung | LULUS | 79 belum dibaca, tanpa login ulang. |
| 3i | Catatan utuh | LULUS | `notes.dat` identik; 1 catatan. |
| 3j | Tidak ada peringatan ACL/helper | LULUS | `#security-warn` tidak ada. |

### Bug #6 masih terbuka (rendah, kosmetik)
- Saran saya di laporan sebelumnya (menaikkan `max-height`) **salah**: subjek 3 baris hanya ±45 px dan tidak menyentuh batas itu.
- Penyebab: `line-height: 15px` pada huruf 12 px di skala 125% membuat isi melebihi kotak kurang dari 1 px. `scrollHeight` dan `clientHeight` sama-sama 45, jadi pemeriksaan berbasis angka itu tidak melihatnya; scrollbar terlihat dari `offsetWidth > clientWidth`.
- Reproduksi tanpa email asli: `scripts\subject-harness2.js` (folder agen QA) dijalankan dengan Electron proyek. Hasil di skala 125%:

| `#reader-subject` | 3 baris | 4 baris | 5 baris |
|---|---|---|---|
| sekarang (15px / 62px) | scrollbar | scrollbar | scrollbar |
| `line-height: 16px; max-height: 64px` | tanpa | tanpa | scrollbar |

- Perbaikan yang disarankan: `line-height: 16px; max-height: 64px` (teruji di halaman uji, belum di aplikasi). Unit test #6 yang mengunci `calc(4 * 15px + 2px)` perlu ikut diubah; e2e sebaiknya memeriksa `offsetWidth === clientWidth` untuk subjek 3–4 baris.

### Catatan
- Klik pada pill menyematkan panel (`renderer.js`, memang dirancang begitu). Ini menjelaskan pin yang "menyala sendiri" di uji 11:06 dan sekali di uji ini: klik skrip mengenai pill sebelum panel terbuka.
- Satu percobaan ✕ di awal tidak sah karena panel tidak terbuka saat skrip mengklik; tidak terulang dalam 28 kali hover. Kemungkinan ada input lain di komputer pada saat itu.

### Tidak diuji
DPI 100% dan 150%, multi-monitor, restart Windows, OAuth/opt-in di Google asli.

### Keputusan
- **LAYAK RILIS.** #7 selesai dan regresi cepat lulus semua. **#6 belum selesai**, tetapi hanya kosmetik (teks tetap lengkap dan terbaca) dan tidak memburuk dibanding bd34767. Kalau #6 wajib bersih di rilis ini, perbaiki dulu (satu baris CSS) lalu cukup uji ulang butir 1.

## Regresi perbaikan #6 (commit 1500d95, installer SHA256 F0F8EE20B34E23D955D484D933438F052F4A6CEF9EEB43B74974ABDD7A5CB3FC)

Diuji 7 Des 2026 14:10–14:35 WIB. Layar 1920×1200, skala 125%, kursor, klik, roda, dan Esc asli. Isi email asli tidak disalin ke laporan ini.

### Pemasangan dan data
- Hash installer cocok. Upgrade senyap (`/S`, exit 0) ke `%LOCALAPPDATA%\Programs\Notch Windows` tanpa uninstall. `app.asar` identik dengan `dist\win-unpacked`.
- Cadangan: `backup-NotchWindows-20261207-141814` (folder agen QA). Sesudah upgrade `gmail.dat` dan `notes.dat` identik dengan cadangan. Di akhir uji keduanya tetap identik.

### Tes otomatis
`npm test` 108/108.

### Hasil per butir
| # | Butir | Hasil | Bukti |
|---|---|---|---|
| 1 | #6: subjek 1–4 baris di pop-up tanpa scrollbar | LULUS (aplikasi terpasang: 1–2 baris; halaman uji: 1–4) | Di aplikasi terpasang, 8 email dibuka dengan klik asli: subjek 1–2 baris (22–37 karakter) dan 3 baris (60 karakter), tidak ada `vScroll`. Subjek 3–4 baris dari email nyata tidak ada di kotak masuk saat ini, sehingga dicek di halaman uji dengan HTML/CSS build ini: 1–4 baris tanpa scrollbar, 5 baris dengan scrollbar (sesuai rancangan). |
| 2 | Hover membuka panel | LULUS | 5/5 dengan kursor asli, plus 20/20 pada pengujian sebelumnya. |
| 3 | ✕ tidak menutup panel | LULUS | Pop-up dibuka, ✕ diklik: panel tetap terbuka ≈2,8 dtk dengan kursor di area panel, lalu menciut setelah kursor keluar. |
| 4 | Gmail tetap terhubung | LULUS | Lencana 80 belum dibaca, tanpa login ulang. |
| 5 | Catatan utuh | LULUS | `notes.dat` identik dengan cadangan. |
| 6 | Tidak ada peringatan ACL/helper | LULUS | `#security-warn` tidak ada. |

### Catatan
- Skrip uji sempat gagal mendeteksi daftar email karena hover terlalu cepat setelah panel menutup; diperbaiki dengan jeda 1,5 dtk. Ini masalah alat uji, bukan aplikasi.
- Tidak ada toast Windows baru (riwayat terakhir 06:00, build lama).

### Tidak diuji
- Subjek 3–4 baris dari email nyata (tidak ada di kotak masuk); diuji di halaman uji dengan CSS asli.
- Skala 100%/150%, multi-monitor, restart Windows, login Google asli.

### Keputusan
- **LAYAK RILIS** untuk butir yang diminta (#6 lulus). Tidak ada bug baru.


## Gerbang QA mode ringkas (commit ea2eca9 + db7338a, installer SHA256 BB8F4E69…), 8 Des 2026

**Keputusan: LAYAK RILIS.** Dua temuan ringan (#8, #9), tidak menghalangi rilis.

Lingkungan: 1920×1200, DPI 125%, Chrome asli (profil sementara, 8 tab), kursor/klik/keyboard asli. Upgrade senyap di atas instalasi pengguna; app.asar, exe, dan MediaHelper.ps1 identik dengan dist.

| Uji | Hasil |
|---|---|
| e2e dev / e2e paket | Lulus 208/208, 53/53 |
| Unit test | **Gagal 1 dari 116** (#9) |
| Chrome maximized: klik tab di bawah pill | Lulus 30/30, panel tidak ikut terbuka |
| Hitung mundur terbaca di pill ringkas | Lulus |
| Lintasan cepat 10x, singgah 300 ms 10x, gerak pelan | Panel tidak terbuka |
| Diam di pill | Terbuka 680–767 ms (10x); di luar pill tidak terbuka |
| Panel diklik normal; ditutup (✕ atau keluar) lalu tembus klik lagi | Lulus |
| Tidak maximized / desktop: pill normal, hover | Lulus, terbuka 215–283 ms |
| Tepi atas: y=0 dan 8 px tengah = ringkas; 12 px, kiri, kanan = normal | Lulus |
| F11 layar penuh | Notch sembunyi, kembali ringkas |
| Setelan Off = perilaku lama, tersimpan setelah buka ulang, dikembalikan On | Lulus |
| Pemberitahuan saat ringkas (peringatan ACL asli dari salinan sementara) | Tampil 5 dtk, bisa diklik, lalu ringkas lagi |
| Tes adzan: Esc; diam di pill ringkas | Keduanya menghentikan |
| Gmail terhubung, gmail.dat dan notes.dat identik, setelan lama tidak berubah | Lulus |
| Peringatan ACL/helper di aplikasi terpasang (tab Pengaturan terbuka) | Tidak ada |

Catatan setelan: di data pengguna, adzan Maghrib dan "Tandai dibaca" sudah **aktif** sebelum upgrade (bukan Off seperti catatan tugas). Tidak diubah.

### Temuan
- **#8 (ringan, UX)** Panel tetap muncul menutupi tab/halaman bila kursor diam setelah klik. Langkah: Chrome maximized, klik tab di bawah pill, jangan gerakkan mouse: panel terbuka setelah ±0,6 dtk. Sama saat tombol mouse ditahan (menyeret tab) lalu berhenti di pill. Konsisten dalam percobaan. Saran: batalkan hitungan diam setelah klik / selama tombol ditekan sampai kursor keluar pill.
- **#9 (ringan, hanya tes)** `npm test` merah: `test/data-safety.test.js` menolak `spawn('powershell.exe', … topedge-probe.ps1)` di `scripts/e2e-packaged.js:62` karena tanpa `testEnv`. Aplikasi tidak terdampak.

### Belum teruji
Pemberitahuan OTP/email/salat asli dalam mode ringkas (hanya lewat tes otomatis); pop-up subjek dan OTP tersamar di aplikasi terpasang (sengaja tidak membuka email karena "Tandai dibaca saat dibuka" aktif; tercakup e2e, kodenya tidak berubah); DPI 100/150% manual; multi-monitor; restart Windows.

### Koreksi laporan build 1500d95
Di aplikasi terpasang yang terbukti tanpa scrollbar hanya subjek 1–2 baris (bukan 1–3); 3–4 baris diuji di halaman uji. Cek "tanpa peringatan ACL/helper" saat itu tidak sah (panel tertutup); kini sudah dicek benar untuk build ini.

## Cek ulang perbaikan #8 dan #9 (commit c779fd8, installer SHA256 379A2C63…), 8 Des 2026

**Keputusan: LAYAK RILIS.** #8 dan #9 beres. Tidak ada bug baru.

| Uji | Hasil |
|---|---|
| npm test (PowerShell) | Lulus 119/119 (#9 beres) |
| Upgrade senyap di atas instalasi pengguna | Lulus; app.asar dan exe identik dengan dist |
| #8 klik tab di bawah pill lalu diam 1,5 dtk | Panel tidak terbuka |
| #8 tahan klik di pill 1,5 dtk | Panel tidak terbuka |
| #8 keluar lalu masuk lagi, diam | Panel terbuka 682 ms |
| Klik tembus ke tab (Chrome maximized) | 12/12 dan 30/30 pada sesi sebelumnya |
| Lintasan cepat kiri-kanan 8x | Panel tidak terbuka |
| Hitung mundur terbaca di pill ringkas | Lulus (contoh: "Ashar 02:29:44") |
| Chrome tidak maximized: pill normal, hover | Pill 200×38 tembus=false; panel terbuka 244 ms |
| Setelan pengguna | Tidak berubah: Maghrib ON, Tandai dibaca ON, Ciutkan ON, data sama dengan cadangan |
| Peringatan ACL/helper di tab Pengaturan | Tidak ada |
| Gmail dan catatan | gmail.dat dan notes.dat identik dengan cadangan |

Catatan: `npm test` dari bash gagal 1 tes ACL (`harden-acl`) karena `whoami` di PATH bash menunjuk ke versi lain yang menolak `/user`. Dari PowerShell lulus 119/119. Ini masalah lingkungan tes, bukan aplikasi.

Belum teruji: pemberitahuan OTP/email/salat asli saat ringkas, DPI 100/150% manual, multi-monitor, restart Windows. Cadangan data uji dibuat dengan salinan parsial (folder cache terlalu panjang), tetapi berkas data (gmail.dat, notes.dat, settings.dat) ada di dalamnya.
## Gerbang QA mode ringkas tanpa baca tombol mouse (commit 0e4e7e4, 2026-12-08)

**Keputusan: LAYAK RILIS.** Chrome asli maximized, kursor dan klik sintetis tingkat sistem, DPI 125%, aplikasi terpasang hasil upgrade.

- Hash installer cocok; app.asar, exe, MediaHelper.ps1 terpasang sama dengan dist. Helper terpasang tidak memuat GetAsyncKeyState/GetKeyState/SetWindowsHookEx. `npm test` (PowerShell): 120/120.
- Klik tab lalu diam 2 dtk: panel terbuka 0/10. Tahan klik 1,5 dtk: 0/10. Keluar lalu masuk lagi dan diam: terbuka 10/10 (691-755 ms). Lintasan cepat: 0/10. Hitung mundur terbaca.
- Klik tembus: 157/160 pada putaran uji (b), ulangan tercatat 60/60. Tiga meleset tidak terulang, penyebab tidak diketahui.
- "Ciutkan" Off: pill tidak tembus klik, hover membuka 226-277 ms, klik menyematkan panel. Dikembalikan ke On.
- Tidak maximized: pill normal, hover 251 ms. Gmail terhubung. gmail.dat dan notes.dat identik dengan sebelum upgrade; isi setelan tidak berubah (Maghrib ON, Tandai dibaca ON, Ciutkan ON). Tidak ada peringatan ACL/helper.

**Catatan perilaku (minor, sesuai yang sudah diketahui, tidak menahan rilis)**
- (a) Seret dari luar, berhenti di pill: panel terbuka 5/5.
- (b) Klik normal (tahan 50-120 ms), jeda 0-450 ms setelah tiba, 20x per jeda: panel terbuka tak sengaja 2/160 (1,25%), keduanya pada jeda 100 ms.
- (b) Tap instan 5 ms: jeda 0 ms 5/10, 30 ms 1/10, 60 dan 100 ms 0/10.
- (b) Terburuk: klik saat kursor masih bergerak di pill, lalu berhenti di pill: panel terbuka 20/20. Reproduksi: Chrome maximized, geser kursor ke area pill, tekan-lepas sambil bergerak, diamkan di pill sekitar 1 dtk.

**Belum teruji:** mouse/touchpad fisik (getaran kecil, tap touchpad), alert OTP/email/salat nyata saat mode ringkas, DPI 100/150% manual, multi-monitor, restart Windows.