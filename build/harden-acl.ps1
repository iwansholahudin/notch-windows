# Dijalankan installer (customInstall) setelah berkas terpasang, juga saat upgrade.
# Bila folder instalasi BUKAN di bawah %LOCALAPPDATA%, pewarisan ACL diputus dan hanya pengguna yang
# memasang (SID), SYSTEM, dan Administrators yang mendapat Full Control. Isi folder direset supaya hanya
# mewarisi ACL baru itu (ACE eksplisit lama, mis. dari akun lain, dibuang).
# Pengaman (N16): ACL hanya diubah bila nama folder terakhir persis "Notch Windows". Folder lain (mis. D:\ atau
# D:\Program bila pengguna memilih folder induk) TIDAK diubah, karena icacls /reset /T akan mereset semua isinya.
# Kode keluar: 0 = diperketat, 10 = dilewati (di bawah %LOCALAPPDATA%), 11 = dilewati (nama folder bukan
# "Notch Windows"; installer memperingatkan), 1 = gagal (mis. butuh admin).
param([Parameter(Mandatory = $true)][string]$Path, [string]$AppFolder = 'Notch Windows')
$ErrorActionPreference = 'Stop'
try {
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $local = [IO.Path]::GetFullPath($env:LOCALAPPDATA).TrimEnd('\')
    if ($full -ieq $local -or $full.StartsWith("$local\", [StringComparison]::OrdinalIgnoreCase)) { exit 10 }
    if (-not [IO.Directory]::Exists($full)) { throw "Folder tidak ada: $full" }
    if ([IO.Path]::GetFileName($full) -ine $AppFolder) {
        [Console]::Error.WriteLine("Dilewati: nama folder bukan '$AppFolder': $full")
        exit 11
    }

    $owners = @(
        [Security.Principal.WindowsIdentity]::GetCurrent().User,
        (New-Object Security.Principal.SecurityIdentifier 'S-1-5-18'),      # SYSTEM
        (New-Object Security.Principal.SecurityIdentifier 'S-1-5-32-544')   # Administrators
    )
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false) # putus pewarisan, jangan salin ACE warisan
    foreach ($sid in $owners) {
        $rule = New-Object Security.AccessControl.FileSystemAccessRule($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($rule)
    }
    (Get-Item -LiteralPath $full -Force).SetAccessControl($acl)

    # Isi folder: hanya ACL warisan dari folder di atas.
    $icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
    $items = @(Get-ChildItem -LiteralPath $full -Force)
    if ($items.Count -gt 0) {
        & $icacls "$full\*" /reset /T /C /Q | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "icacls /reset gagal ($LASTEXITCODE)" }
    }

    # Periksa hasil: tidak ada ACE untuk selain tiga pemilik di atas.
    $allowed = $owners | ForEach-Object { $_.Value }
    $check = (Get-Item -LiteralPath $full -Force).GetAccessControl('Access')
    $extra = $check.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object { $allowed -notcontains $_.IdentityReference.Value }
    if (-not $check.AreAccessRulesProtected -or $extra) { throw 'ACL belum sesuai setelah diubah' }
    exit 0
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
