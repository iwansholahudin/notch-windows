'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const integrity = require('../src/main/integrity');
const { createDisabledMedia } = require('../src/main/media');

const root = path.join(__dirname, '..');
const windows = process.platform === 'win32';
const USER = 'S-1-5-21-1-2-3-1001';
const rule = (sid, rights, type = 'Allow') => ({ sid, rights, type });

test('ACL: grup luas dengan hak tulis terdeteksi, hak baca saja tidak', () => {
  const MODIFY = 0x1301bf;
  const READ_EXECUTE = 0x1200a9;
  const entries = [
    { path: 'D:\\App', rules: [rule('S-1-5-18', 0x1f01ff), rule(USER, 0x1f01ff), rule('S-1-5-11', MODIFY), rule('S-1-5-32-545', READ_EXECUTE)] }
  ];
  assert.deepEqual(integrity.broadWriters(entries), [{ path: 'D:\\App', sid: 'S-1-5-11', name: 'Authenticated Users' }]);
  // Hanya baca/eksekusi untuk Users, Everyone: aman.
  assert.deepEqual(integrity.broadWriters([{ path: 'x', rules: [rule('S-1-5-32-545', READ_EXECUTE), rule('S-1-1-0', READ_EXECUTE)] }]), []);
  // Pengguna sendiri, SYSTEM, Administrators boleh Full.
  assert.deepEqual(integrity.broadWriters([{ path: 'x', rules: [rule(USER, 0x1f01ff), rule('S-1-5-32-544', 0x1f01ff)] }]), []);
  // Hak khusus yang tetap berbahaya: buat folder (C:\ bawaan untuk Users), ubah izin, generic write/all.
  for (const rights of [0x4, 0x40000, 0x80000, 0x10000, 0x40000000, 0x10000000, 0x2]) {
    assert.equal(integrity.broadWriters([{ path: 'x', rules: [rule('S-1-1-0', rights)] }]).length, 1, `hak ${rights.toString(16)}`);
  }
  // Deny tidak dihitung sebagai izin; GENERIC_READ (angka negatif dari PowerShell) bukan tulis.
  assert.deepEqual(integrity.broadWriters([{ path: 'x', rules: [rule('S-1-5-11', MODIFY, 'Deny'), rule('S-1-5-32-545', -2147483648)] }]), []);
  assert.deepEqual(integrity.writerNames([...integrity.broadWriters(entries), ...integrity.broadWriters(entries)]), ['Authenticated Users']);
  assert.deepEqual(integrity.broadWriters(undefined), []);
});

test('MediaHelper: hash dibakukan saat build sama dengan berkas di repo', () => {
  const baked = require('../src/main/helperHash.json');
  const actual = integrity.sha256(fs.readFileSync(path.join(root, 'native', 'MediaHelper.ps1')));
  assert.match(baked.sha256, /^[0-9a-f]{64}$/);
  assert.equal(baked.sha256, actual, 'jalankan: node scripts/helper-hash.js');
  assert.match(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.dist, /helper-hash\.js && electron-builder/);
  assert.match(fs.readFileSync(path.join(root, '.gitattributes'), 'utf8'), /native\/MediaHelper\.ps1 -text/);
});

test('MediaHelper: hanya isi yang cocok yang dipasang dan dijalankan; berkas berubah ditolak', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notch-helper-'));
  const source = path.join(dir, 'MediaHelper.ps1');
  fs.writeFileSync(source, 'Write-Output 1\n');
  const good = integrity.sha256(Buffer.from('Write-Output 1\n'));
  const ok = integrity.verifyHelper(source, good);
  assert.equal(ok.ok, true);
  const target = integrity.installVerifiedHelper(ok.buffer, path.join(dir, 'data', 'media-helper.ps1'));
  fs.writeFileSync(source, 'Write-Output 2\n'); // diganti setelah diperiksa: salinan tetap isi yang sudah diverifikasi
  assert.equal(fs.readFileSync(target, 'utf8'), 'Write-Output 1\n');
  assert.deepEqual([integrity.verifyHelper(source, good).ok, integrity.verifyHelper(source, good).reason], [false, 'hash berbeda']);
  assert.equal(integrity.verifyHelper(path.join(dir, 'tidak-ada.ps1'), good).reason, 'tidak ada');
  assert.equal(integrity.verifyHelper(source, undefined).ok, false);
  assert.equal(integrity.verifyHelper(source, 'abc').ok, false);
  const off = createDisabledMedia({ tampered: true });
  assert.deepEqual(off.get(), { active: false, unavailable: true, tampered: true });
  assert.throws(() => off.send('toggle'), /dimatikan/);
  assert.throws(() => off.seek(1), /dimatikan/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fuse: integritas asar dan hanya-asar aktif di konfigurasi build', () => {
  const fuses = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).build.electronFuses;
  assert.equal(fuses.enableEmbeddedAsarIntegrityValidation, true);
  assert.equal(fuses.onlyLoadAppFromAsar, true);
  assert.equal(fuses.grantFileProtocolExtraPrivileges, false);
  assert.equal(fuses.runAsNode, false);
});

test('installer: ACL diperketat setelah instal/upgrade; gagal = peringatan (senyap saat /S); folder pilihan dipertahankan', () => {
  const nsh = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8');
  const custom = nsh.match(/!macro customInstall\b([\s\S]*?)!macroend/);
  assert.ok(custom, 'customInstall ada');
  assert.match(custom[1], /harden-acl\.ps1" -Path "\$INSTDIR"/);
  assert.match(custom[1], /\$PLUGINSDIR\\harden-acl\.ps1/);
  assert.match(custom[1], /\$0 == 11[\s\S]*MessageBox[^\n]*bukan 'Notch Windows'[^\n]*\/SD IDOK[\s\S]*\$0 == 10[\s\S]*\$0 != 0/);
  assert.match(custom[1], /MessageBox[^\n]*\/SD IDOK/);
  assert.match(nsh, /Delete "\$APPDATA\\NotchWindows\\media-helper\.ps1"/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.build.nsis.allowToChangeInstallationDirectory, true);
  assert.equal(pkg.build.nsis.perMachine, false);
});

// Uji nyata di Windows: folder di luar %LOCALAPPDATA% (folder profil pengguna), dibuat dan dihapus sendiri.
test('harden-acl.ps1 + pemeriksaan startup: folder terbuka terdeteksi, lalu diperketat dan bersih', { skip: !windows }, async () => {
  const script = path.join(root, 'build', 'harden-acl.ps1');
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const run = (target) => spawnSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', target], { encoding: 'utf8' });
  const dir = fs.mkdtempSync(path.join(os.homedir(), '.notch-acl-uji-'));
  const app = path.join(dir, 'Notch Windows');
  try {
    fs.mkdirSync(path.join(app, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(app, 'Notch Windows.exe'), 'x');
    fs.writeFileSync(path.join(app, 'resources', 'MediaHelper.ps1'), 'x');
    const icacls = path.join(process.env.SystemRoot, 'System32', 'icacls.exe');
    // Seperti D:\ bawaan: Authenticated Users Modify diwarisi; plus ACE eksplisit Everyone pada satu berkas.
    execFileSync(icacls, [app, '/grant', '*S-1-5-11:(OI)(CI)M']);
    execFileSync(icacls, [path.join(app, 'resources', 'MediaHelper.ps1'), '/grant', '*S-1-1-0:M']);
    const before = await integrity.checkInstallAcl(app, 'Notch Windows.exe');
    assert.equal(before.error, null);
    assert.equal(before.writable, true);
    assert.deepEqual(before.names.sort(), ['Authenticated Users', 'Everyone']);

    const hardened = run(app);
    assert.equal(hardened.status, 0, hardened.stderr);
    const after = await integrity.checkInstallAcl(app, 'Notch Windows.exe');
    assert.deepEqual([after.error, after.writable, after.names], [null, false, []]);
    const entries = await integrity.readAcl([app, path.join(app, 'resources', 'MediaHelper.ps1')]);
    const me = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).trim().split(',').pop().replace(/"/g, '');
    const sids = new Set(entries.flatMap((e) => e.rules.map((r) => r.sid)));
    assert.deepEqual([...sids].sort(), ['S-1-5-18', 'S-1-5-32-544', me].sort(), 'hanya pengguna ini, SYSTEM, Administrators');
    assert.equal(run(app).status, 0, 'upgrade (jalan ulang) tetap berhasil');

    assert.equal(run(path.join(process.env.LOCALAPPDATA, 'Programs', 'Notch Windows')).status, 10, 'di bawah %LOCALAPPDATA%: dilewati');
    assert.equal(run(path.join(dir, 'tidak-ada')).status, 1, 'folder tidak ada: gagal');
    // N16: folder yang namanya bukan "Notch Windows" (mis. folder induk atau D:\) tidak pernah direset.
    const other = path.join(dir, 'Folder Lain');
    fs.mkdirSync(path.join(other, 'isi'), { recursive: true });
    fs.writeFileSync(path.join(other, 'isi', 'berkas.txt'), 'x');
    execFileSync(icacls, [path.join(other, 'isi', 'berkas.txt'), '/grant', '*S-1-1-0:M']);
    const aclBefore = execFileSync(icacls, [path.join(other, 'isi', 'berkas.txt')], { encoding: 'utf8' });
    const skipped = run(other);
    assert.equal(skipped.status, 11, 'nama folder lain: dilewati dengan kode 11');
    assert.match(skipped.stderr, /Dilewati/);
    assert.equal(execFileSync(icacls, [path.join(other, 'isi', 'berkas.txt')], { encoding: 'utf8' }), aclBefore, 'isi folder lain tidak diubah');
    assert.equal(run(dir).status, 11, 'folder induk tidak direset');
    const denied = run(path.join(process.env.LOCALAPPDATA, '..', '..', 'Notch Windows'));
    assert.equal(denied.status, 1, 'folder Notch Windows yang tidak ada: gagal');
    const system = run(path.join(process.env.SystemRoot, 'System32'));
    assert.equal(system.status, 11, 'System32: dilewati (nama bukan Notch Windows), tidak disentuh');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pemeriksaan ACL tidak pernah melempar (aplikasi tidak terblokir)', { skip: !windows }, async () => {
  const result = await integrity.checkInstallAcl(path.join(os.tmpdir(), 'tidak-ada-sama-sekali-123'), 'x.exe');
  assert.equal(result.writable, false);
  const temp = await integrity.checkInstallAcl(fs.mkdtempSync(path.join(os.tmpdir(), 'notch-acl-')), 'x.exe');
  assert.deepEqual([temp.error, temp.writable], [null, false], 'folder sementara pengguna: tidak terbuka');
});
