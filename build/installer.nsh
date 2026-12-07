; Setelah berkas terpasang (juga saat upgrade): bila folder pilihan pengguna BUKAN di bawah %LOCALAPPDATA%,
; ACL-nya diperketat (hanya pengguna ini, SYSTEM, Administrators). Folder pilihan tetap dipakai.
; harden-acl.ps1 dijalankan dari $PLUGINSDIR (folder sementara installer, hanya milik pengguna ini).
!macro customInstall
  Push $0
  InitPluginsDir
  File "/oname=$PLUGINSDIR\harden-acl.ps1" "${BUILD_RESOURCES_DIR}\harden-acl.ps1"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\harden-acl.ps1" -Path "$INSTDIR"'
  Pop $0
  ${if} $0 == 11
    MessageBox MB_OK|MB_ICONEXCLAMATION "Izin folder instalasi TIDAK diubah, karena nama foldernya bukan 'Notch Windows':$\r$\n$INSTDIR$\r$\n$\r$\nSupaya isi folder lain tidak ikut diubah, installer hanya memperketat folder bernama 'Notch Windows'. Bila folder ini bisa diubah akun lain, Notch Windows akan menampilkan peringatan. Disarankan pasang ulang ke lokasi bawaan." /SD IDOK
  ${elseIf} $0 == 10
    ; di bawah %LOCALAPPDATA%: ACL sudah benar, tidak diubah
  ${elseIf} $0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "Izin folder instalasi tidak bisa diperketat:$\r$\n$INSTDIR$\r$\n$\r$\nAkun lain di komputer ini mungkin bisa mengubah berkas aplikasi. Pasang ulang ke lokasi bawaan (folder Programs milik Anda), atau minta admin memperketat izin folder ini. Notch Windows juga akan menampilkan peringatan." /SD IDOK
  ${endif}
  Pop $0
!macroend

; Pembersihan saat uninstall. Dilewati saat upgrade (isUpdated) supaya data tidak hilang.
; Catatan (notes.dat) dan pengaturan (settings.dat) sengaja dipertahankan, berikut "Local State"
; yang menyimpan kunci AES safeStorage (kunci itu sendiri dilindungi DPAPI pengguna ini).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    SetShellVarContext current
    ; Cabut token Gmail di Google (butuh internet), baru hapus file-nya.
    ; Beri tahu pengguna bila pencabutan gagal (mis. offline). /SD: tanpa pesan saat uninstall senyap.
    Push $0
    ${if} ${FileExists} "$APPDATA\NotchWindows\gmail.dat"
      StrCpy $0 "gagal"
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall-cleanup' $0
      ${if} $0 != 0
        MessageBox MB_OK|MB_ICONEXCLAMATION "Izin akses Gmail BELUM dicabut di Google (mungkin komputer sedang offline).$\r$\n$\r$\nCabut secara manual di:$\r$\nhttps://myaccount.google.com/permissions" /SD IDOK
      ${endif}
    ${endif}
    Pop $0
    Delete "$APPDATA\NotchWindows\gmail.dat*"
    Delete "$APPDATA\NotchWindows\settings.json*"
    Delete "$APPDATA\NotchWindows\DevToolsActivePort"
    Delete "$APPDATA\NotchWindows\media-helper.ps1"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "id.notchwindows.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Notch Windows"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "id.notchwindows.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Notch Windows"
  ${endif}
!macroend