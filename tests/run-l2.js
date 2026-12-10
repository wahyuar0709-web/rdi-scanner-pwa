#!/usr/bin/env node
/**
 * RDI L2 runner — sequential browser/CDP suites in tests/l2/
 * Level: L2 only. Requires Chrome. Exit 0 if no FAIL; exit 1 otherwise.
 * Run suites one at a time (no parallel Chrome/CDP).
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const L2_DIR = path.join(__dirname, 'l2');
const RESULTS_DIR = path.join(__dirname, 'results');
const ROOT = path.resolve(__dirname, '..');
/* 2026-10-13: cap dinaikkan 300s -> 900s.
   BUKAN karena aplikasi makin lambat: r2_browser_suite yang dijalankan SENDIRIAN
   (node tests/l2/r2_browser_suite.js, tanpa cap) SELESAI dengan 30 PASS / 0 FAIL.
   Cap 300s yang terlalu kecil membuatnya dibunuh di tengah jalan, dan suite yang
   dibunuh dilaporkan "FAIL (TIMEOUT)" walau assertion-nya hijau semua — perpetuate
   false-red yang menyamar sebagai cacat produk.
   Catatan performa yang terukur (bukan indikasi): Performance navigation timing di
   suite yang sama melaporkan dcl=6862ms, load=6919ms — sebagian besar datang dari
   <script> XLSX 861 KB yang diambil dari CDN (index.html:23). Itu issues terpisah. */
const SUITE_TIMEOUT_MS = 1800000; // 2026-10-14: 900 s -> 1800 s. Bukti: r2_browser_suite jalan sendiri 814 s, jadi cap 900 s hanya memberi margin 10% dan di dalam batch runner suite itu dibunuh lalu dilaporkan "FAIL (TIMEOUT)" padahal 32 PASS / 0 FAIL. Assertion tidak ada yang diturunkan.

// CDP/HTTP port yang dipakai suite L2. WAJIB di-update setiap menambah/mengganti port suite
// (sumber: tiap file tests/l2/*.js). Dipakai untuk membersihkan sisa proses test SAJA —
// TIDAK boleh memakai "Get-Process chrome" global karena akan menutup Chrome milik user.
const TEST_CDP_PORTS = [8781, 8782, 9337, 9338, 9371, 9372, 9373, 9374, 9375, 9376, 9392, 9393, 9423, 9424, 9425, 9426, 9430, 9431, 9432, 9433, 9582, 9583, 9584, 9585, 9627, 9628, 9629, 9630, 9631, 9632]; // 9582/83 = r2_ux_measured, 9584/85 = r2_ux_states, 9627/28 = r2_arsip_search, 9629/30 = r2_qty0_last, 9631/32 = r2_perf_pass, 9392/93 = r2_camera_qr_decode

function killTestChrome() {
  if (process.platform !== 'win32') return;
  // Hanya chrome yang punya --remote-debugging-port milik test L2.
  try {
    spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `$ports = @(${TEST_CDP_PORTS.join(',')})` +
          `; $procs = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -ErrorAction SilentlyContinue` +
          `; foreach ($p in $procs) { $cl = $p.CommandLine; if (-not $cl) { continue }` +
          `  foreach ($port in $ports) { if ($cl -match "--remote-debugging-port=$port") { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; break } } }`,
      ],
      { timeout: 15000, stdio: 'ignore' }
    );
  } catch (_) {}
}

function ensureResults() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
}

function listSuites() {
  if (!fs.existsSync(L2_DIR)) return [];
  return fs
    .readdirSync(L2_DIR)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => path.join(L2_DIR, f));
}

function killL2Ports() {
  if (process.platform !== 'win32') return;
  const ports = [8781, 8782, 9338, 9392, 9393, 9582, 9583, 9584, 9585, 9627, 9628, 9629, 9630, 9631, 9632];
  for (const port of ports) {
    try {
      spawnSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
        ],
        { timeout: 8000, stdio: 'ignore' }
      );
    } catch (_) {}
  }
}

function countStatuses(output) {
  const counts = { PASS: 0, FAIL: 0, OTHER: 0 };
  for (const line of output.split(/\r?\n/)) {
    if (/^===\s/.test(line) || /PASS \/ \d+ FAIL/.test(line)) continue;
    if (/^PASS\b/.test(line)) counts.PASS++;
    else if (/^FAIL\b/.test(line)) counts.FAIL++;
    else if (
      /^(NOT TESTED|ENVIRONMENT-DEPENDENT|DEVICE-DEPENDENT|UNVERIFIED|ACCEPTED LIMITATION|STRUCTURAL)\b/.test(
        line
      )
    )
      counts.OTHER++;
  }
  return counts;
}

function runSuite(file) {
  const name = path.basename(file);
  const started = Date.now();
  killL2Ports();
  killTestChrome();
  const res = spawnSync(process.execPath, [file], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: SUITE_TIMEOUT_MS,
    env: { ...process.env, RDI_TEST_ROOT: ROOT, RDI_TEST_LEVEL: 'L2' },
  });
  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  const output = stdout + (stderr ? '\n' + stderr : '');
  // hitung dari stdout+stderr: assertion yang tercetak ke stderr ikut dihitung
  const counts = countStatuses(output);
  // ASSERTION FLOOR: suite tanpa assertion (mis. Chrome/CDP gagal start) = TIDAK boleh hijau
  const allowZero = process.env.RDI_ALLOW_ZERO_ASSERT === '1';
  const noAssert = counts.PASS === 0;
  const ok = res.status === 0 && counts.FAIL === 0 && (counts.PASS > 0 || allowZero);
  killL2Ports();
  killTestChrome();
  return {
    suite: name,
    ok,
    noAssert: noAssert && !allowZero,
    timedOut: !!(res.error && res.error.code === 'ETIMEDOUT'),
    exitCode: res.status,
    counts,
    durationMs: Date.now() - started,
    tail: output.split(/\r?\n/).filter(Boolean).slice(-20),
  };
}

function dirSize(dir) {
  let total = 0;
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return 0; }
  for (const it of items) {
    const p = path.join(dir, it.name);
    if (it.isDirectory()) total += dirSize(p);
    else { try { total += fs.statSync(p).size; } catch (e) { /* sudah hilang */ } }
  }
  return total;
}

/* Pembersihan profil Chrome yang tertinggal dari run sebelumnya.
 * 2026-09-27: disk C: habis (0 GB free) karena 210 folder profil Chrome (~4.2 GB)
 * menumpuk di Temp — Chrome dibunuh paksa saat suite gagal/timeout sehingga folder
 * profilnya tidak terhapus. Sekarang dibersihkan di awal tiap run.
 * Hanya folder dengan awalan milik suite L2/CDP yang disentuh. */
/* Bunuh Chrome yang tertinggal dari suite sebelumnya. Tanpa ini, suite
 * berikutnya gagal bind karena port --remote-debugging-port masih dipegang, dan
 * ia akan timeout lalu meninggalkan Chrome lagi — rantai yang bikin L2 gagal
 * 3 dari 4 run. Hanya menyentuh chrome.exe yang punya flag debug, jadi Chrome
 * milik user tidak pernah ikut tertutup. */
function killOrphanTestChrome() {
  if (process.platform !== 'win32') return;
  try {
    const { execFileSync } = require('child_process');
    const ps = 'Get-CimInstance Win32_Process -Filter "Name=\'chrome.exe\'"'
      + ' | Where-Object { $_.CommandLine -like \'*remote-debugging-port*\' }'
      + ' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }';
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { stdio: 'ignore', timeout: 20000 });
  } catch (e) { /* tidak fatal: kalau gagal, suite tetap jalan */ }
}

function cleanupStaleChromeProfiles(tag) {
  const os = require('os');
  const tmp = os.tmpdir();
  const patterns = [/^rdi-/, /^cdp-probe/, /^cdp-/];
  let entries = [];
  try { entries = fs.readdirSync(tmp, { withFileTypes: true }); } catch (e) { return; }
    /* Sebagian tool menaruh profil Chrome di SUBDIREKTORI temp (mis. <temp>\opencode\),
     * bukan di root temp. readdirSync + isDirectory() hanya melihat root, jadi
     * 231 profil cdp-r2d-* (5,31 GB) pernah lolos dari sweeper ini. */
    try {
      for (const sub of ['opencode']) {
        const subPath = path.join(tmp, sub);
        if (!fs.existsSync(subPath)) continue;
        for (const e2 of fs.readdirSync(subPath, { withFileTypes: true })) {
          if (e2.isDirectory()) entries.push({ name: e2.name, _base: e2.name, _full: path.join(subPath, e2.name), isDirectory: () => true });
        }
      }
    } catch (e) { /* abaikan */ }
  let removed = 0, freed = 0;
  for (const e of entries) {
    if (!e.isDirectory() || !patterns.some(p => p.test(e._base || e.name))) continue;
    const full = e._full || path.join(tmp, e.name);
    try {
      freed += dirSize(full);
      fs.rmSync(full, { recursive: true, force: true });
      removed++;
    } catch (err) { /* sedang dipakai suite lain? abaikan */ }
  }
  if (removed) {
    if (removed > 0) console.log('CLEANUP ' + (tag ? tag : 'awal') + ' | ' + removed + ' folder, ' + (freed / 1024 / 1024).toFixed(1) + ' MB dihapus');
  }
}

function main() {
  ensureResults();
  cleanupStaleChromeProfiles();
  const suites = listSuites();
  if (suites.length === 0) {
    console.error('FAIL | no suites in tests/l2');
    process.exit(1);
  }

  console.log('RDI L2 runner — ' + suites.length + ' suite(s) | root=' + ROOT);
  console.log('Level L2 (browser/CDP). Sequential. Chrome required.');
  console.log('---');

  const results = [];
  let totalPass = 0;
  let totalFail = 0;
  let suitesFailed = 0;

  for (const file of suites) {
    killOrphanTestChrome();
    process.stdout.write('RUN  | ' + path.basename(file) + ' ... ');
    const r = runSuite(file);
    results.push(r);
    totalPass += r.counts.PASS;
    totalFail += r.counts.FAIL;
    if (!r.ok) {
      suitesFailed++;
      if (r.noAssert) console.log('FAIL (NO ASSERTIONS EXECUTED, exit=' + r.exitCode + ')');
      else if (r.timedOut) console.log('FAIL (TIMEOUT, exit=' + r.exitCode + ')');
      else console.log(
        'FAIL (' + r.counts.PASS + 'P/' + r.counts.FAIL + 'F, exit=' + r.exitCode + ')'
      );
      for (const line of r.tail) console.log('       ' + line);
    } else {
      console.log(
        'ok (' + r.counts.PASS + 'P/' + r.counts.FAIL + 'F, ' + r.durationMs + 'ms)'
      );
    }
    // Bersihkan profil Chrome suite ini sekarang juga. Di dalam suite, rmSync
    // sering gagal karena Chrome masih memegang profile-lock beberapa saat
    // setelah process exit; di sini proses sudah benar-benar selesai, jadi
    // hapusannya berhasil. Tanpa ini, tiap run meninggalkan 130-500 MB yang
    // hanya dibersihkan di awal run berikutnya.
    cleanupStaleChromeProfiles('setelah ' + path.basename(file));
  }

  const summary = {
    level: 'L2',
    root: ROOT,
    date: new Date().toISOString(),
    suites: results.length,
    suitesFailed,
    assertionsPass: totalPass,
    assertionsFail: totalFail,
    ok: suitesFailed === 0 && totalFail === 0,
    results,
  };

  const outPath = path.join(RESULTS_DIR, 'l2_' + Date.now() + '.json');
  fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
  const latestPath = path.join(RESULTS_DIR, 'l2_latest.json');
  fs.writeFileSync(latestPath, JSON.stringify(summary, null, 2));

  console.log('---');
  console.log(
    (summary.ok ? 'L2 PASS' : 'L2 FAIL') +
      ' | suites=' +
      results.length +
      ' failedSuites=' +
      suitesFailed +
      ' assertPass=' +
      totalPass +
      ' assertFail=' +
      totalFail
  );
  console.log('results: ' + latestPath);
  process.exit(summary.ok ? 0 : 1);
}

main();
