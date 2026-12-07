'use strict';
// Pemeriksaan keutuhan instalasi: ACL folder aplikasi dan hash MediaHelper.ps1.
// Logika penilaian murni (bisa diuji unit); pembacaan ACL lewat PowerShell memakai SID, bukan nama akun
// (nama akun berbeda per bahasa Windows).
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// Grup luas: bila salah satunya boleh menulis, akun lain di komputer ini bisa mengganti berkas aplikasi.
const BROAD_SIDS = {
  'S-1-1-0': 'Everyone',
  'S-1-5-11': 'Authenticated Users',
  'S-1-5-32-545': 'Users',
  'S-1-5-4': 'Interactive',
  'S-1-5-32-546': 'Guests'
};

// Hak yang memungkinkan mengubah isi, membuat berkas/folder, menghapus/mengganti nama, atau mengubah izin.
const WRITE_MASK =
  0x2 | // WriteData / CreateFiles
  0x4 | // AppendData / CreateDirectories
  0x10 | // WriteExtendedAttributes
  0x40 | // DeleteSubdirectoriesAndFiles
  0x10000 | // Delete
  0x40000 | // ChangePermissions (WRITE_DAC)
  0x80000 | // TakeOwnership (WRITE_OWNER)
  0x10000000 | // GENERIC_ALL
  0x40000000; // GENERIC_WRITE

// entries: [{ path, rules: [{ sid, rights, type }] }] -> [{ path, sid, name }]
// ACE inherit-only ikut dihitung: berlaku untuk berkas di dalam folder.
function broadWriters(entries) {
  const found = [];
  for (const entry of entries || []) {
    for (const rule of entry.rules || []) {
      const name = BROAD_SIDS[rule.sid];
      if (!name || rule.type !== 'Allow') continue;
      if (((Number(rule.rights) >>> 0) & WRITE_MASK) === 0) continue;
      found.push({ path: entry.path, sid: rule.sid, name });
    }
  }
  return found;
}

// Ringkasan untuk ditampilkan: nama grup unik.
const writerNames = (found) => [...new Set(found.map((f) => f.name))];

// Path dikirim lewat variabel lingkungan (JSON), bukan disisipkan ke perintah.
const ACL_SCRIPT = `
$ErrorActionPreference = 'Stop'
$list = foreach ($p in @($env:NOTCH_ACL_PATHS | ConvertFrom-Json)) {
  try {
    $acl = (Get-Item -LiteralPath $p -Force).GetAccessControl('Access')
    $rules = foreach ($r in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
      @{ sid = $r.IdentityReference.Value; rights = [int64][int]$r.FileSystemRights; type = [string]$r.AccessControlType }
    }
    @{ path = $p; rules = @($rules) }
  } catch { @{ path = $p; error = $_.Exception.Message; rules = @() } }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($list) -Depth 5 -Compress))
`;

function readAcl(paths, { timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', ACL_SCRIPT], {
      windowsHide: true,
      timeout,
      env: { ...process.env, NOTCH_ACL_PATHS: JSON.stringify(paths) }
    }, (error, stdout) => {
      if (error) return reject(error);
      try {
        const parsed = JSON.parse(stdout.trim());
        resolve(Array.isArray(parsed) ? parsed : [parsed]);
      } catch (e) {
        reject(e);
      }
    });
  });
}

// Folder aplikasi dan berkas yang dijalankan dari sana.
function installTargets(installDir, exeName) {
  const resources = path.join(installDir, 'resources');
  return [installDir, path.join(installDir, exeName), resources, path.join(resources, 'app.asar'), path.join(resources, 'MediaHelper.ps1')]
    .filter((p) => fs.existsSync(p));
}

// { writable: bool, names: [...], error } ; tidak pernah melempar (aplikasi tidak boleh terblokir).
async function checkInstallAcl(installDir, exeName, options) {
  try {
    const entries = await readAcl(installTargets(installDir, exeName), options);
    const found = broadWriters(entries);
    return { writable: found.length > 0, names: writerNames(found), error: null };
  } catch (e) {
    return { writable: false, names: [], error: String(e.message || e) };
  }
}

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

// Baca helper SEKALI ke memori dan cocokkan hash-nya. Bila cocok, isi yang sama (bukan berkas aslinya)
// disalin ke folder data pengguna dan salinan itu yang dijalankan: berkas asli yang diganti setelah
// diperiksa tidak ikut dijalankan.
function verifyHelper(source, expected) {
  let buffer;
  try {
    buffer = fs.readFileSync(source);
  } catch {
    return { ok: false, reason: 'tidak ada' };
  }
  const actual = sha256(buffer);
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected) || actual !== expected) return { ok: false, reason: 'hash berbeda', actual };
  return { ok: true, buffer, actual };
}

function installVerifiedHelper(buffer, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, target);
  return target;
}

module.exports = { BROAD_SIDS, WRITE_MASK, broadWriters, writerNames, readAcl, installTargets, checkInstallAcl, sha256, verifyHelper, installVerifiedHelper };
