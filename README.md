# Notch Windows

Notch yang menempel di tepi atas-tengah layar untuk Windows 11: jadwal salat, catatan, kontrol musik, dan notifikasi Gmail.

> Panel Musik memakai skrip `MediaHelper.ps1` yang dijalankan Windows PowerShell bawaan (`-ExecutionPolicy RemoteSigned` hanya untuk proses itu). Kebijakan kantor yang melarang skrip akan membuat panel Musik tidak tersedia.

## Install

1. Jalankan `dist\NotchWindows-Setup-1.0.0.exe`.
2. Installer belum ditandatangani; di komputer lain Windows SmartScreen atau Smart App Control bisa memperingatkan atau memblokirnya.
3. Aplikasi muncul sebagai pill kecil di tepi atas-tengah layar, dengan ikon di system tray.

Uninstall: *Settings → Apps → Installed apps → Notch Windows*.

## Pemakaian

- **Diam:** pill kecil menempel di tepi atas-tengah, hanya berisi nama salat berikutnya dan hitung mundur (mis. `Isya 00:59:28`). Klik di luar pill tetap sampai ke aplikasi di bawahnya.
- **Membuka:** arahkan kursor ke pill atau ke tepi atas-tengah; setelah jeda ±150 ms panel melebar di tab terakhir. Setelah kursor keluar ±400 ms, kembali menjadi pill. Klik pill juga membuka dan menyematkan.
- **Mode ringkas** (⚙ "Ciutkan saat jendela di-maximize", bawaan aktif): bila jendela aktif di layar utama maximized atau menempel di tepi atas-tengah (mis. Chrome), pill menjadi lebih pipih (160×22), tetap menampilkan salat berikutnya dan hitung mundur, dan **klik menembusnya** ke aplikasi di bawah. Panel baru terbuka bila kursor **diam** di atas pill ±600 ms; klik atau tombol apa pun selagi kursor di atas pill membatalkan hitungan sampai kursor keluar lalu masuk lagi. Pemberitahuan tampil dan bisa diklik seperti biasa. Deteksi memakai `MediaHelper.ps1` (hanya selagi kursor di pill ringkas, ia juga memeriksa kapan input terakhir terjadi, tanpa tahu tombol mana, tanpa hook); bila skrip diblokir kebijakan kantor, pill tetap normal.
- **Tetap terbuka** selama disematkan (📌), selagi mengetik, atau ada dialog (izin lokasi, login Gmail). ✕ menciutkan.
- **Layar penuh** (game, video, presentasi) di monitor utama: pill disembunyikan dan tidak muncul.
- **Pemberitahuan:** saat masuk waktu salat pill menampilkan "Waktu …" beberapa detik; email OTP baru menampilkan "Email OTP baru" (tanpa kode, pengirim, atau subjek).
- **Tab:** cukup arahkan kursor ke ikon (jeda ±120 ms) atau klik. Saat panel baru muncul, hover terkunci sampai kursor digerakkan (minimal 4 px), jadi tab terakhir tetap tampil. Selagi mengetik, hover tidak memindahkan tab.
- Tray: Buka, Pengaturan, Tampilkan/Sembunyikan, Keluar.
- **Salat:** metode Kemenag RI (Subuh 20°, Isya 18°, mazhab Syafi'i), dihitung lokal (offline). Opsi ihtiyat (pengaman menit) aktif bawaan. Jam ditampilkan menurut zona waktu Windows; jika memilih kota di zona lain, sesuaikan zona waktu Windows.
- **Lokasi:** saat pertama dibuka, aplikasi bertanya dulu (**Izinkan** atau **Pilih kota manual**). Setelah diizinkan, mode otomatis mengirim alamat IP ke `ipwho.is` (cadangan `ipapi.co`). Pilih mode Manual, atau "Hapus lokasi terdeteksi", untuk mematikannya. Lokasi IP bisa meleset satu-dua kota.
- **Catatan:** tersimpan otomatis dan terenkripsi di `%APPDATA%\NotchWindows\notes.dat`. Catatan tetap disimpan saat uninstall.
- **Gmail:** angka utama = percakapan (thread) belum dibaca di INBOX, seperti di Gmail web; email OTP belum dibaca di Spam ditampilkan terpisah ("66 belum dibaca · +1 OTP dari Spam") dan badge tab menjumlahkan keduanya. Trash tidak dihitung. Badge OTP hanya diberikan bila kode (angka 4–8 digit, `123 456`, `12 34 56`, `G-123456`, atau huruf besar+angka) berada dekat kata kunci (kode, verifikasi, OTP, PIN, passcode, …): sekitar 40 karakter sebelum atau sesudahnya dalam kalimat yang sama, atau sendirian di satu baris dekat kata kunci. Tahun, tanggal, nominal, dan nomor referensi tidak dihitung kecuali tepat setelah kata kunci; kode promo/voucher/diskon bukan OTP. Penyamaran terpisah dari badge dan lebih ketat: email yang memuat kata kunci disamarkan semua angkanya. Penyamaran di subjek dan pengirim: pada email OTP semua deretan 4+ angka dan kode huruf+angka disamarkan; pada email biasa hanya angka 6–8 digit yang berdiri sendiri dan kode bergaya OTP (`G-123456`, `ABC-123`), sehingga tahun, tanggal, nominal, jam, dan angka pendek tetap terbaca. Di email tanpa kata kunci, angka yang langsung didahului `#`, No., Nomor, Order, Pesanan, Invoice, Resi, atau Tagihan juga tetap terbaca. Diperiksa tiap 90 detik.
- **Membaca email:** klik subjek → pop-up di dalam notch (panel melebar sementara, bisa di-scroll) berisi pengirim, subjek, waktu, dan isi sebagai **teks polos**. Email yang hanya punya versi HTML diubah jadi teks, jadi tidak ada gambar remote, skrip, atau tautan aktif. Kode OTP tetap disamarkan sampai Anda klik **Tampilkan kode**; kode tersembunyi lagi saat pop-up ditutup. Isi email tidak disimpan ke disk. Esc atau ✕ menutup. Bila **Tandai dibaca** aktif, membuka email menandainya dibaca (⚙ → "Tandai email dibaca saat dibuka di notch"; tidak berlaku saat klik Tampilkan kode).
- **Tandai dibaca (opt-in, bawaan mati):** ⚙ → *Gmail* → centang **Tandai dibaca**. Google lalu meminta izin tambahan `gmail.modify` di browser. **Izin itu juga memungkinkan aplikasi mengirim email dan memindahkan email ke Sampah**; Notch Windows hanya memakainya untuk menghapus tanda "belum dibaca". Bila izin itu tidak dicentang di layar Google, fitur tetap mati dan Gmail tetap hanya dibaca. Setelah aktif, tab Gmail punya tombol **Tandai semua dibaca** → konfirmasi "Tandai N email sebagai dibaca?" → semua email belum dibaca di Kotak Masuk ditandai dibaca (Spam tidak). Mematikan centang menghentikan pemakaian izin; untuk mencabutnya di Google, klik **Keluar dari Gmail** lalu **Hubungkan** lagi.
- **Tautan keluar** (Buka Gmail, Buka di Gmail, login Google) dibuka di **Google Chrome** bila terpasang (dicari di Program Files, Program Files (x86), %LOCALAPPDATA%, lalu App Paths di registry). Tanpa Chrome, browser bawaan Windows yang dipakai. Hanya alamat `https://` yang dibuka, diteruskan sebagai satu argumen tanpa shell. Tautan Gmail memakai akun yang terhubung (`authuser=<alamat>`), bukan selalu akun pertama di browser.

## Pemberitahuan (hanya di notch)

Aplikasi **tidak memakai notifikasi Windows** (toast di pojok kanan bawah atau Action Center). Semua pemberitahuan tampil di notch:

- Pill membesar sebentar (sekitar 5 detik) dengan ikon dan teks singkat: "Waktu Maghrib", "2 email baru", "OTP baru" (tanpa kode), "Gmail perlu dihubungkan ulang". Beberapa pemberitahuan antre berurutan, tidak saling menimpa.
- Hover menahannya tetap tampil (panel tidak terbuka selama itu); klik membuka tab terkait (Salat, Gmail, atau Pengaturan).
- Lencana di pill (angka email baru, titik untuk OTP, atau `!` bila Gmail perlu dihubungkan ulang) bertahan sampai tab terkait dibuka.
- Saat layar penuh, pemberitahuan disimpan dan tampil setelah keluar dari layar penuh (pemberitahuan salat basi setelah 10 menit, email setelah 30 menit; lencana tetap). Adzan tetap mengikuti "Diam saat layar penuh".
- Gerak animasi geser mengikuti setelan Windows "Animation effects": bila dimatikan (prefers-reduced-motion), pemberitahuan muncul tanpa animasi.
- ⚙ → "Pemberitahuan singkat di notch" mematikan pop-up (lencana tetap tampil). Pengaturan lama bernama "Notifikasi masuk waktu" kini berarti ini.

## Adzan

- Saat masuk Subuh, Dzuhur, Ashar, Maghrib, dan Isya (Terbit tidak), adzan Masjidil Haram diputar otomatis, bersamaan dengan "Waktu …" di pill. Pemutaran berjalan di dalam aplikasi walau panel tertutup atau jendela tersembunyi.
- Hentikan dengan hover atau klik pill (ikon ■ tampil selama adzan), atau tombol Esc. Pada mode ringkas klik menembus pill: diamkan kursor di atasnya sampai panel terbuka.
- ⚙ → *Adzan*: toggle "Putar adzan" (bawaan aktif), toggle per waktu, volume (bawaan 80%), "Diam saat layar penuh" (bawaan mati; bila mati, adzan tetap berbunyi saat game atau video layar penuh), **Tes adzan** (10 detik), dan **Ganti suara adzan**.
- Suara pilihan (.mp3, maks. 20 MB, dicek ekstensi dan isinya) disalin ke `%APPDATA%\NotchWindows\adzan\`, jadi tetap jalan walau berkas aslinya dihapus. **Suara bawaan** mengembalikan adzan Masjidil Haram.
- Satu kali per waktu salat per hari. Bila aplikasi baru dinyalakan lebih dari 2 menit setelah waktu salat, tidak diputar.
- Volume Windows atau mode mute tidak diubah aplikasi: bila sistem sedang mute, tidak terdengar.

**Hak cipta:** berkas adzan hanya untuk pemakaian pribadi dan tidak ikut repo (`assets/adzan/*.mp3` ada di `.gitignore`). Saat membangun dari repo, taruh sendiri berkas MP3 di `assets/adzan/adzan-makkah.mp3` sebelum `npm run dist`; installer lokal akan memuatnya. Tanpa berkas itu, adzan bawaan tidak berbunyi (Tes adzan menampilkan pesan) dan `npm run e2e:packaged` serta e2e adzan akan gagal.

## Setup Gmail (sekali saja, dilakukan pemilik akun)

1. Buka <https://console.cloud.google.com/> dan buat project.
2. **APIs & Services → Library** → cari **Gmail API** → **Enable**.
3. **Google Auth Platform** (OAuth consent screen): isi nama aplikasi dan email; Audience **External**; tambahkan alamat Gmail Anda di **Test users**.
4. **Data Access → Add or remove scopes** → `https://www.googleapis.com/auth/gmail.readonly` (wajib). Tambahkan juga `https://www.googleapis.com/auth/gmail.modify` **hanya bila** Anda ingin memakai fitur **Tandai dibaca**. Izin itu bisa membaca, mengubah label, **mengirim email, dan memindahkan email ke Sampah** (tidak bisa menghapus permanen). Aplikasi hanya memakainya untuk menghapus label UNREAD, dan baru memintanya saat Anda mencentang Tandai dibaca.
5. **Clients → Create client** → Application type **Desktop app**.
6. Salin **Client ID** dan **Client Secret**.
7. Di Notch Windows: ⚙ → *Gmail* → tempel keduanya → **Simpan** → **Hubungkan** → login di browser (maksimal 2 menit).

Catatan:
- Jangan simpan atau kirim Client Secret lewat chat atau file teks. Aplikasi menyimpannya terenkripsi (DPAPI) di `%APPDATA%\NotchWindows\gmail.dat`.
- Dalam status *Testing*, Google mengakhiri sesi setelah 7 hari; klik **Hubungkan ulang**.
- Akun kantor (Google Workspace) mungkin butuh izin admin.
- **Keluar dari Gmail** mencabut token di Google dan menghapus `gmail.dat`.
- **Sudah terhubung sebelum versi ini?** Tidak perlu apa-apa: koneksi lama tetap hanya baca. Untuk memakai Tandai dibaca, tambahkan `gmail.modify` di Data Access (langkah 4) lalu centang **Tandai dibaca**.

## Pengembangan

Butuh Node.js 22+ di Windows.

```powershell
npm ci
npm start          # mode dev
npm test           # uji unit
npm run e2e        # uji asap mode dev (membuka jendela sebentar, memakai folder data sementara)
                   # + cek build rilis: node scripts/e2e.js "dist\win-unpacked\Notch Windows.exe"
npm run e2e:media  # uji panel musik dengan pemutar tiruan (jeda musik lain dulu)
npm run dist       # installer di dist\
npm run e2e:packaged # WAJIB setelah dist: menjalankan paket rilis (halaman termuat, teks tidak terpotong)
npm run assets     # buat ulang ikon
# Semua skrip uji memakai folder data sementara lewat scripts/testenv.js (menolak %APPDATA%\NotchWindows).
npx electron scripts/make-background.js   # latar salat (WebP 600x450): design\kaaba-bright-bg.png bila ada, selain itu design\kaaba-3d-bg.png
                                          # berkas lain: npx electron scripts/make-background.js path\ke\gambar.png (rasio 4:3)
```

Struktur: `src/main` (proses utama), `src/renderer` (UI), `native` (skrip GSMTC), `test`, `scripts`, `design` (dari Designer).

## Keamanan

- Build rilis menolak `--remote-debugging-port`.
- Fuse `EnableEmbeddedAsarIntegrityValidation` dan `OnlyLoadAppFromAsar` aktif, sehingga `app.asar` yang diubah ditolak.
- Installer memperketat izin folder instalasi di luar `%LOCALAPPDATA%` (`build/harden-acl.ps1`). Aplikasi memperingatkan di notch bila folder itu bisa diubah akun lain.
- `MediaHelper.ps1` hanya dijalankan bila SHA256-nya sama dengan yang dibakukan saat build (`npm run dist` menjalankan `scripts/helper-hash.js`). Setelah mengubah helper, jalankan `node scripts/helper-hash.js`. Rinciannya ada di `RELEASE.md` bagian "Izin folder instalasi (N13)".
- `npm audit` melaporkan temuan di rantai `electron-builder` (termasuk `tar`, high). Hanya dipakai saat build dan tidak masuk installer; diterima untuk 1.0.0. Jalankan build hanya di mesin tepercaya dan perbarui begitu versi perbaikan tersedia.

Lihat `SECURITY-REQUIREMENTS.md`. Renderer di-sandbox tanpa Node; token hanya ada di proses utama; tidak ada secret di source atau installer; tidak ada log data pengguna.
