/* L1 gas_chunked_cache_exec - uji unit & kontrak Chunked CacheService (>100KB) + dataRevision + Delta Sync (Item #5) */
const fs = require('fs');
const path = require('path');
const { loadCodeGS, makeSpreadsheet, makeSheet } = require('../tools/gs_harness.js');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS | ' + name + (detail ? ' | ' + detail : '')); }
  else { fail++; console.log('FAIL | ' + name + (detail ? ' | ' + detail : '')); }
}

function makeKit(extraRows) {
  const master = [
    ['No', 'ID_Item', 'Nama Material', 'Spesifikasi', 'User/Dept', 'BC/Non BC', 'Unit', 'Kategori', 'Min_Stock', 'Status'],
    [1, 'MRO-01', 'Bearing 6205', 'SKF', 'Maint', 'BC', 'Pcs', 'Sparepart', 5, 'Aktif'],
    [2, 'MRO-02', 'Bolt M10', 'SS304 '.repeat(25), 'Prod', 'Non BC', 'Pcs', 'Fastener', 10, 'Aktif']
  ];
  (extraRows || []).forEach((r) => master.push(r));
  return makeSpreadsheet([
    makeSheet('Master_Item', master),
    makeSheet('Transaksi_Log', [['Timestamp', 'ID_Item', 'Nama_Item', 'Spesifikasi', 'Jenis', 'Qty', 'RAK', 'Vendor', 'No_Referensi', 'Saldo_Sebelum', 'Saldo_Sesudah', 'Keterangan', 'Admin']]),
    makeSheet('Stok_Saldo', [['ID_Item', 'Nama', 'Unit', 'Total_Masuk', 'Total_Keluar', 'Saldo_Akhir'], ['MRO-01', 'Bearing 6205', 'Pcs', 20, 0, 20]]),
    makeSheet('Stok_Per_Rak', [['ID_Item', 'RAK', 'Qty'], ['MRO-01', 'A-01', 20]]),
    makeSheet('Master_Kategori', [['Kategori']]),
    makeSheet('Master_UOM', [['UOM']]),
    makeSheet('Master_Vendor', [['Vendor']]),
    makeSheet('Master_Rak', [['Rak']])
  ]);
}

// 1. Chunked cache memotong payload > batas per-key (simulasi limit 100KB) dan merakit ulang utuh
(function () {
  const kit = makeKit();
  const ctx = loadCodeGS({ spreadsheet: kit, kdfIterations: 100 });
  const bigObj = { items: Array.from({ length: 120 }, (_, i) => ({ id: 'ID-' + i, txt: 'Payload panjang ' + 'X'.repeat(80) })) };
  const raw = JSON.stringify(bigObj);
  // Uji dengan chunk size 1500 char agar pasti terpecah ke >= 5 chunk
  const nChunks = ctx.putChunkedCache_('test_big_v1', raw, 120, 1500);
  const restored = ctx.getChunkedCache_('test_big_v1');
  t('putChunkedCache_ & getChunkedCache_ memecah dan merakit ulang payload multi-chunk utuh',
    nChunks >= 5 && restored === raw, 'chunks=' + nChunks + ' len=' + raw.length);

  // Simulasikan 1 chunk hilang (evicted) -> getChunkedCache_ wajib return null (tidak mengembalikan JSON korup)
  ctx.CacheService.getScriptCache().remove('test_big_v1_c_2');
  const evicted = ctx.getChunkedCache_('test_big_v1');
  t('Chunk evicted mengembalikan null (integritas data terjaga)', evicted === null);

  ctx.removeChunkedCache_('test_big_v1');
  t('removeChunkedCache_ menghapus manifest dan seluruh chunk',
    ctx.CacheService.getScriptCache().get('test_big_v1_m') === null &&
    ctx.CacheService.getScriptCache().get('test_big_v1_c_0') === null);
})();

// 2. getSheetData() cache hit + delta sync sinceRev + bumpDataRevision_ otomatis saat mutasi
(function () {
  const kit = makeKit();
  const ctx = loadCodeGS({ spreadsheet: kit, kdfIterations: 100 });
  // Turunkan chunk char ke 200 supaya payload Master_Item ter-chunk di CacheService
  ctx.DATA_CACHE_CHUNK_CHARS = 200;

  const r1 = ctx.getSheetData({});
  t('getSheetData pertama memuat data lengkap + rev valid + cached=false',
    r1 && r1.status === 'ok' && Array.isArray(r1.rows) && r1.rows.length === 2 && r1.cached === false && !!r1.rev,
    'rev=' + (r1 && r1.rev) + ' rows=' + (r1 && r1.rows && r1.rows.length));

  const r2 = ctx.getSheetData({});
  t('getSheetData kedua melayani dari chunked CacheService (cached=true) tanpa ubah jumlah baris',
    r2 && r2.status === 'ok' && r2.cached === true && r2.rows.length === 2 && r2.rev === r1.rev);

  const deltaHit = ctx.getSheetData({ sinceRev: r1.rev });
  t('Delta sync (sinceRev sama) mengembalikan unchanged:true tanpa kirim rows',
    deltaHit && deltaHit.status === 'ok' && deltaHit.unchanged === true && deltaHit.rows === undefined && deltaHit.rev === r1.rev);

  const forced = ctx.getSheetData({ sinceRev: r1.rev, force: true });
  t('force:true melewati delta sync & cache server untuk pembacaan segar',
    forced && forced.status === 'ok' && !forced.unchanged && forced.cached === false && forced.rows.length === 2);

  // Mutasi via updateItem -> harus menaikkan dataRevision dan membatalkan unchanged
  const up = ctx.updateItem({ id: 'MRO-01', spec: 'SKF Explorer' });
  t('updateItem menaikkan dataRevision > rev lama',
    up && up.status === 'ok' && Number(up.dataRevision) > Number(r1.rev),
    'old=' + r1.rev + ' new=' + (up && up.dataRevision));

  const afterMut = ctx.getSheetData({ sinceRev: r1.rev });
  t('getSheetData(sinceRev lama) pasca mutasi TIDAK return unchanged dan mengirim data terbaru',
    afterMut && afterMut.status === 'ok' && !afterMut.unchanged && afterMut.rev !== r1.rev &&
    afterMut.rows.find((x) => x.id === 'MRO-01').spec === 'SKF Explorer');

  // Mutasi via postTransaksi juga menaikkan dataRevision
  const prevRev = afterMut.rev;
  const trx = ctx.postTransaksi({ itemId: 'MRO-01', jenis: 'MASUK', qty: 5, rak: 'A-01', requestId: 'rev-trx-1' });
  const afterTrx = ctx.getSheetData({ sinceRev: prevRev });
  t('postTransaksi menaikkan dataRevision & menyegarkan saldo pada getSheetData',
    trx && trx.status === 'ok' && Number(trx.dataRevision) > Number(prevRev) &&
    afterTrx && !afterTrx.unchanged && afterTrx.rows.find((x) => x.id === 'MRO-01').qty === '25');
})();

// 3. Kontrak UI Delta Sync + Skeleton + Revision Timestamp di index.html & js/outbox.js
(function () {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const outbox = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'outbox.js'), 'utf8');
  t('Frontend: delta sync sinceRev/unchanged, skeletonTableRows, _renderSyncTimestamp, dan simpan rev di IDB tersedia',
    /_q\.sinceRev=_serverDataRev/.test(html) &&
    /result&&result\.unchanged&&allRows\.length/.test(html) &&
    /function skeletonTableRows\(/.test(html) &&
    /function _renderSyncTimestamp\(/.test(html) &&
    /saveCatalogCache\(rows,\s*rev\)/.test(outbox));
})();

console.log('---- gas_chunked_cache_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
process.exit(fail ? 1 : 0);
