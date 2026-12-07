# Rilis Notch Windows 1.0.0

Status: **build final lulus QA dan security; belum dibagikan.** Kode sumber disimpan di repo GitHub private; installer dan rilis tidak diunggah.

## Build final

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

Ikuti bagian **Setup Gmail** di [README.md](README.md#setup-gmail-sekali-saja-dilakukan-pemilik-akun): buat project Google Cloud, aktifkan Gmail API, tambahkan akun sebagai *Test user*, pilih scope `gmail.readonly`, buat client **Desktop app**, lalu tempel Client ID dan Client Secret di ⚙ → *Gmail* → **Simpan** → **Hubungkan**.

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
