# Hitung SHA256 installer rilis dan simpan di sebelahnya (<installer>.sha256).
# Hanya membaca installer; tidak mengunggah apa pun.
# Pakai: powershell -NoProfile -File scripts\hash-installer.ps1 [-Installer <path>] [-OutFile <path>]
param(
    [string]$Installer,
    [string]$OutFile
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

if (-not $Installer) {
    $version = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
    $Installer = Join-Path $root "dist\NotchWindows-Setup-$version.exe"
}
if (-not (Test-Path -LiteralPath $Installer -PathType Leaf)) {
    throw "Installer tidak ditemukan: $Installer (jalankan 'npm run dist' dulu)"
}

$file = Get-Item -LiteralPath $Installer
$hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLower()
$signature = (Get-AuthenticodeSignature -LiteralPath $file.FullName).Status
if (-not $OutFile) { $OutFile = "$($file.FullName).sha256" }

# Format "hash  nama-file", tanpa BOM.
[IO.File]::WriteAllText($OutFile, "$hash  $($file.Name)`n", (New-Object Text.UTF8Encoding $false))

"File      : $($file.Name)"
"Ukuran    : $($file.Length) byte"
"Dibangun  : $($file.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'))"
"SHA256    : $hash"
"Tanda tangan: $signature"
"Disimpan  : $OutFile"
