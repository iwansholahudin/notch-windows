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
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "id.notchwindows.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Notch Windows"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "id.notchwindows.app"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Notch Windows"
  ${endif}
!macroend