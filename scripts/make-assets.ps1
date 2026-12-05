# Buat ikon aplikasi. Latar Ka'bah dibuat terpisah: npx electron scripts/make-background.js
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force "$root\assets", "$root\build" | Out-Null

# Ikon sementara: notch hitam dengan titik emas, 512x512.
$icon = New-Object System.Drawing.Bitmap 512, 512
$g = [System.Drawing.Graphics]::FromImage($icon)
$g.SmoothingMode = 'AntiAlias'
$g.FillEllipse([System.Drawing.Brushes]::Black, 8, 8, 496, 496)
$gold = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(232, 194, 82))
$g.FillRectangle($gold, 96, 150, 320, 84)
$g.FillEllipse($gold, 96, 192, 84, 84)
$g.FillEllipse($gold, 332, 192, 84, 84)
$g.FillRectangle($gold, 138, 192, 236, 84)
$g.FillEllipse($gold, 220, 330, 72, 72)
$icon.Save("$root\assets\icon.png", [System.Drawing.Imaging.ImageFormat]::Png)
Copy-Item "$root\assets\icon.png" "$root\build\icon.png" -Force
$g.Dispose(); $icon.Dispose()
Write-Output 'OK'
