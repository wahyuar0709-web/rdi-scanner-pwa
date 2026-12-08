/* L1 export_mastercode_exec - memverifikasi format export Excel/CSV Master Code 13 kolom */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.RDI_TEST_ROOT || path.resolve(__dirname, '../..');
const exp = require(path.join(ROOT, 'js', 'exportexcel.js'));
const ExcelJS = require(path.join(ROOT, 'js', 'exceljs.min.js'));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS | ' + name + (detail ? ' | ' + detail : '')); }
  else { fail++; console.log('FAIL | ' + name + (detail ? ' | ' + detail : '')); }
}

const EXPECTED_HEADERS = [
  'MASTER_SEQUENCE', 'LEVEL', 'CODE', 'CATEGORY_DESCRIPTION', 'SPECIFICATION',
  'KATEGORI KODE', 'KATEGORI', 'UNIT', 'CHECK_KEY', 'COMBINED_ITEM',
  'DUPLICATE_FLAG', 'NORMALIZED_KEY', 'SIMILAR_ITEM_FLAG'
];

t('MC_HEADERS berisi tepat 13 kolom sesuai format acuan',
  JSON.stringify(exp.MC_HEADERS) === JSON.stringify(EXPECTED_HEADERS),
  'len=' + exp.MC_HEADERS.length);

t('inferLevel mengenali Lv-1 s/d Lv-4',
  exp.inferLevel('CAPEX') === 'Lv - 1' &&
  exp.inferLevel('MRO-01') === 'Lv - 2' &&
  exp.inferLevel('MRO-01-02') === 'Lv - 3' &&
  exp.inferLevel('MRO-01-02-064') === 'Lv - 4');

t('inferKatKode & inferKatNama memetakan MRO-01..08, CAPEX, HSE, SERV',
  exp.inferKatKode('MRO-03-03-045', '') === 'MRO-03' &&
  exp.inferKatNama('MRO-03', '') === 'Pneumatic & Hydraulic' &&
  exp.inferKatKode('CAPEX-01-01-001', '') === 'CAPEX' &&
  exp.inferKatNama('CAPEX', '') === 'Fixed Asset & Machinery' &&
  exp.inferKatKode('SERV-02-01-001', '') === 'SERV');

t('normalizeSpecKey normalisasi spec koma, kali, spasi, dash, dan fallback DESC:',
  exp.normalizeSpecKey('Pad', '9096040230-02', 'Lv - 4') === '909604023002' &&
  exp.normalizeSpecKey('Belt', '5 mm × 8 mm, 16*12', 'Lv - 4') === '5MMX8MM.16X12' &&
  exp.normalizeSpecKey('Bearing For Edge', '-', 'Lv - 4') === 'DESC:BEARINGFOREDGE' &&
  exp.normalizeSpecKey('Section', '', 'Lv - 2') === '');

const sampleItems = [
  { id: 'MRO-01-01-001', nama: 'Bearing SKF', spec: '6205-2RS', kategori: 'Mechanical Spare Parts', unit: 'Pcs', status: 'Aktif' },
  { id: 'MRO-01-01-002', nama: 'Bearing SKF', spec: '6205-2RS', kategori: 'Mechanical Spare Parts', unit: 'Pcs', status: 'Aktif' },
  { id: 'MRO-01-01-003', nama: 'Bearing FAG', spec: '6205, 2RS', kategori: 'Mechanical Spare Parts', unit: 'Pcs', status: 'Aktif' },
  { id: 'MRO-01-01-004', nama: 'Bearing Nachi', spec: '6205*2RS', kategori: 'Mechanical Spare Parts', unit: 'Pcs', status: 'Aktif' },
  { id: 'MRO-01-01-005', nama: 'Bearing Arsip', spec: '6200', kategori: 'Mechanical Spare Parts', unit: 'Pcs', status: 'Arsip' }
];

const rowsAll = exp.buildMasterCodeRows(sampleItems, { scope: 'all', includeCache: false });
const lv4All = rowsAll.filter(r => r[1] === 'Lv - 4');
t('buildMasterCodeRows(all) menyertakan hierarki + item aktif tanpa item Arsip',
  rowsAll.length === 245 + 4 && lv4All.length === 4,
  'total=' + rowsAll.length + ' lv4=' + lv4All.length);

const r1 = lv4All.find(r => r[2] === 'MRO-01-01-001');
const r3 = lv4All.find(r => r[2] === 'MRO-01-01-003');
const r4 = lv4All.find(r => r[2] === 'MRO-01-01-004');
t('deteksi DUPLICATE ITEM & DUPLICATE & SIMILAR akurat',
  r1 && r1[10] === 'DUPLICATE ITEM' && r1[12] === 'DUPLICATE & SIMILAR');
t('deteksi NORMALIZED_KEY (koma vs titik) & POTENTIAL SIMILAR akurat',
  r3 && r3[11] === '6205.2RS' && r4 && r4[11] === '6205X2RS' &&
  r1[11] === '62052RS');

const rowsItemsOnly = exp.buildMasterCodeRows(sampleItems, { scope: 'items_only' });
t('buildMasterCodeRows(items_only) hanya berisi baris Lv - 4',
  rowsItemsOnly.length === 4 && rowsItemsOnly.every(r => r[1] === 'Lv - 4'));

const rowsFiltered = exp.buildMasterCodeRows(sampleItems, {
  scope: 'filtered',
  filteredRows: [sampleItems[0]]
});
t('buildMasterCodeRows(filtered) menyertakan leluhur Lv-1/2/3 + item terfilter',
  rowsFiltered.length === 4 &&
  rowsFiltered.map(r => r[2]).join(',') === 'MRO,MRO-01,MRO-01-01,MRO-01-01-001',
  rowsFiltered.map(r => r[2]).join(','));

const csvStr = exp.formatMasterCodeCsv(rowsFiltered);
t('formatMasterCodeCsv dimulai BOM UTF-8 dan memiliki header 13 kolom',
  csvStr.charCodeAt(0) === 0xFEFF && csvStr.indexOf(EXPECTED_HEADERS.join(',')) === 1 && csvStr.trim().split(/\r\n/).length === 5);

const injRow = [1, 'Lv - 4', 'MRO-01-01-099', '=CMD|calc', '-', 'MRO-01', 'Mechanical Spare Parts', 'Pcs', 'K', 'C', 'OK', 'N', 'OK'];
const injCsv = exp.formatMasterCodeCsv([injRow]);
t('formatMasterCodeCsv menetralkan formula injection dan mempertahankan "-" apa adanya',
  injCsv.includes("'=CMD|calc") && injCsv.includes(',-,'));

(function testArchiveAndEmptyFiltered() {
  const prevWindow = global.window;
  const prevDoc = global.document;
  const store = {};
  const sbar = { className: '', innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const btn = { disabled: false };
  const modal = { setAttribute() {}, removeAttribute() {} };
  global.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); } };
  exp.mcSaveFromSheetRows([
    ['Lv - 4', 'Lv - 4', 'MRO-01-01-005', 'Bearing Arsip', '6200', 'MRO-01', 'Mechanical Spare Parts', 'Pcs']
  ].map((r, i) => [i + 1].concat(r.slice(1))), 'test');
  const rowsNoArchive = exp.buildMasterCodeRows(sampleItems, { scope: 'all' });
  t('item Arsip di allRows menghapus salinan basi di cache lokal mcLoad',
    !rowsNoArchive.some(r => r[2] === 'MRO-01-01-005'));

  global.document = { getElementById: (id) => id === 'sbar-export' ? sbar : id === 'btn-do-export' ? btn : modal };
  exp.masterCodeCsv({ scope: 'filtered', allRows: sampleItems, filteredRows: [] });
  t('masterCodeCsv menolak filteredRows kosong dan menyetel role=alert',
    sbar.className.includes('s-err') && sbar.attrs.role === 'alert');
  global.document = prevDoc;
  if (prevWindow === undefined) delete global.window;
})();

t('index.html memiliki UI pilih format Master Code & sidebar Export Excel',
  html.includes('id="exp-format"') &&
  html.includes('id="exp-mc-scope"') &&
  html.includes('function onExportFormatChange(') &&
  html.includes('window.onExportFormatChange=onExportFormatChange') &&
  html.includes('id="nav-item-export-excel"'));

(async function () {
  const wb = new ExcelJS.Workbook();
  const info = exp.writeMasterCode(wb, sampleItems, { scope: 'filtered', filteredRows: sampleItems.slice(0, 2) });
  const buf = await wb.xlsx.writeBuffer();
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(buf);
  const ws = wb2.getWorksheet('Master Code');
  const hdrs = ws ? ws.getRow(1).values.slice(1) : [];
  t('writeMasterCode menghasilkan sheet "Master Code" 13 kolom valid di ExcelJS',
    !!ws && info.count === 5 && JSON.stringify(hdrs) === JSON.stringify(EXPECTED_HEADERS) && buf.byteLength > 5000,
    'rows=' + (ws ? ws.rowCount : 0) + ' bytes=' + buf.byteLength);
  console.log('---- export_mastercode_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
  process.exit(fail ? 1 : 0);
})().catch(e => {
  fail++;
  console.log('FAIL | writeMasterCode async | ' + (e && e.message ? e.message : e));
  process.exit(1);
});
