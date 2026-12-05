# Uji DPI-aware untuk aplikasi TERPASANG (atau yang sedang berjalan) bernama "Notch Windows".
#   powershell -NoProfile -File scripts\probe-pill.ps1             klik tembus (mouse tidak digerakkan)
#   powershell -NoProfile -File scripts\probe-pill.ps1 -Lintasan   juga lintasan cepat di tepi atas (MENGGERAKKAN mouse ~10 detik;
#                                                                  jangan sentuh mouse selama uji, posisi dikembalikan)
# Syarat: pill tampil (tidak disematkan, tidak ada layar penuh).
param([switch]$Lintasan, [string]$Proses = 'Notch Windows')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class Pill {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern uint GetDpiForSystem();
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
}
"@
[void][Pill]::SetProcessDPIAware()
$scale = [Pill]::GetDpiForSystem() / 96
$ids = @(Get-Process $Proses -ErrorAction SilentlyContinue | ForEach-Object Id)
if (-not $ids) { throw "Proses '$Proses' tidak berjalan" }

function Get-Notch {
  $script:found = $null
  $callback = [Pill+EnumProc]{ param($h, $l)
    $id = 0; [void][Pill]::GetWindowThreadProcessId($h, [ref]$id)
    if ($ids -contains $id -and [Pill]::IsWindowVisible($h)) {
      $r = New-Object Pill+Rect; [void][Pill]::GetWindowRect($h, [ref]$r)
      if (($r.Right - $r.Left) -ge 100 * $scale) { $script:found = $r }
    }
    return $true
  }
  [void][Pill]::EnumWindows($callback, [IntPtr]::Zero)
  $script:found
}
function Test-Owned([double]$x, [double]$y) {
  $p = New-Object Pill+Point; $p.X = [int]$x; $p.Y = [int]$y
  $id = 0; [void][Pill]::GetWindowThreadProcessId([Pill]::WindowFromPoint($p), [ref]$id)
  $ids -contains $id
}
$script:failed = 0
function Write-Check($name, $ok) { if (-not $ok) { $script:failed++ }; "$(if ($ok) { 'LULUS' } else { 'GAGAL' })  $name" }

$r = Get-Notch
if (-not $r) { throw 'Jendela notch tidak terlihat' }
$w = ($r.Right - $r.Left) / $scale; $h = ($r.Bottom - $r.Top) / $scale
"skala $([int]($scale * 100))%; jendela ${w}x${h} DIP di x=$($r.Left) y=$($r.Top)"
if ($w -gt 200) { throw 'Panel sedang terbuka; tutup dulu supaya yang diuji pill' }
$cx = ($r.Left + $r.Right) / 2; $top = $r.Top
Write-Check 'tengah pill menerima klik' (Test-Owned $cx ($top + 15 * $scale))
Write-Check 'tepi bawah pill (28 px) menerima klik' (Test-Owned $cx ($top + 28 * $scale))
foreach ($dy in 32, 36, 45) { Write-Check "di bawah pill (+$dy px): klik tembus" (-not (Test-Owned $cx ($top + $dy * $scale))) }
Write-Check 'kiri pill: klik tembus' (-not (Test-Owned ($r.Left - 4 * $scale) ($top + 10 * $scale)))
Write-Check 'kanan pill: klik tembus' (-not (Test-Owned ($r.Right + 4 * $scale) ($top + 10 * $scale)))

if ($Lintasan) {
  $old = New-Object Pill+Point; [void][Pill]::GetCursorPos([ref]$old)
  function Test-Open { $n = Get-Notch; $n -and (($n.Right - $n.Left) / $scale) -gt 250 }
  $away = [int]($top + 500 * $scale)
  try {
    [void][Pill]::SetCursorPos([int]($cx - 400 * $scale), $top); Start-Sleep -Milliseconds 600
    foreach ($run in 1..5) {
      foreach ($dx in -400, -250, -60, 0, 60, 250, 400) { [void][Pill]::SetCursorPos([int]($cx + $dx * $scale), $top); Start-Sleep -Milliseconds 15 }
      Start-Sleep -Milliseconds 500
      Write-Check "lintasan cepat ke-${run}: tetap pill" (-not (Test-Open))
    }
    [void][Pill]::SetCursorPos([int]$cx, $top); Start-Sleep -Milliseconds 600
    Write-Check 'kursor diam di tepi atas-tengah: panel terbuka' (Test-Open)
    Write-Check 'panel utuh (tidak terpotong bentuk pill): bagian bawah menerima klik' (Test-Owned $cx ($top + 200 * $scale))
    [void][Pill]::SetCursorPos([int]($cx - 500 * $scale), $away); Start-Sleep -Milliseconds 1000
    Write-Check 'kursor pergi: kembali jadi pill' (-not (Test-Open))
  } finally { [void][Pill]::SetCursorPos($old.X, $old.Y) }
}
"gagal: $script:failed"
exit $script:failed
