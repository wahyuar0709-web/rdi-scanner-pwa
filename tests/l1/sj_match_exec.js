/* L1 sj_match_exec — uji unit & kontrak Scan Surat Jalan AI (Item #1)
 * Menjalankan helper murni js/format.js di Node VM + memeriksa kontrak UI/XSS/handler di index.html. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.RDI_TEST_ROOT || path.resolve(__dirname, '..', '..');
const formatJs = fs.readFileSync(path.join(ROOT, 'js', 'format.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, ev) {
  if (ok) { pass++; console.log('PASS | ' + name + (ev ? ' | ' + ev : '')); }
  else { fail++; console.log('FAIL | ' + name + (ev ? ' | ' + ev : '')); }
}

const ctx = vm.createContext({});
vm.runInContext(formatJs, ctx);

const rows = [
  { id: 'RDI-2026-001', nama: 'Sarung Tangan Safety', spec: 'Karet Ukuran L', qty: '10', unit: 'Pasang', status: 'Aktif' },
  { id: 'RDI-2026-002', nama: 'Sarung Tangan Las', spec: 'Kulit Tebal', qty: '4', unit: 'Pasang', status: 'Aktif' },
  { id: 'RDI-2026-003', nama: 'Masker N95', spec: '3M 8210', qty: '2', unit: 'Box', status: 'Aktif' },
  { id: 'RDI-2026-004', nama: 'Sarung Tangan Safety', spec: 'Karet Ukuran L', qty: '0', unit: 'Pasang', status: 'Arsip' },
  { id: 'RDI-2026-005', nama: 'Baut M10', spec: 'Stainless 304', qty: '50', unit: 'Pcs', status: 'Aktif' },
];

// 1. Cocok nama + spec walau kode vendor berbeda dari ID internal
const c1 = ctx.sjMatchCandidates({ kode: 'SUP-999', nama: 'Sarung Tangan Safety', spec: 'Karet Ukuran L' }, rows, 3);
t('sjMatchCandidates: cocok nama+spec walau kode vendor beda', c1.length >= 1 && c1[0].item.id === 'RDI-2026-001' && c1[0].pct >= 75, c1[0] ? c1[0].item.id + ' (' + c1[0].pct + '%)' : 'kosong');

// 2. Item berstatus Arsip tidak ikut sebagai kandidat
const hasArsip = c1.some(c => c.item.id === 'RDI-2026-004');
t('sjMatchCandidates: item Arsip dikecualikan', !hasArsip);

// 3. Cocok berdasarkan kode ID internal jika tersedia di SJ
const c2 = ctx.sjMatchCandidates({ kode: 'RDI-2026-003', nama: 'Masker Debu', spec: '' }, rows, 3);
t('sjMatchCandidates: cocok lewat kode ID >= 75%', c2.length >= 1 && c2[0].item.id === 'RDI-2026-003' && c2[0].pct >= 75, c2[0] ? c2[0].pct + '%' : 'kosong');

// 4. Batas maksimal top-3 kandidat
const c3 = ctx.sjMatchCandidates({ kode: '', nama: 'Sarung Tangan', spec: '' }, rows, 3);
t('sjMatchCandidates: kandidat dibatasi maksimal 3', c3.length <= 3 && c3.length >= 2, 'dapat=' + c3.length);

// 5. Konversi faktor satuan (desimal koma & fallback aman)
t('sjCalcEffectiveQty: 2,5 x 12 = 30', ctx.sjCalcEffectiveQty('2,5', '12') === 30);
t('sjCalcEffectiveQty: faktor kosong/invalid fallback 1', ctx.sjCalcEffectiveQty('4', 'abc') === 4);

// 6. Kontrak UI/UX & aksesibilitas #step-sj di index.html
t('UI: #sj-no-input editable + #sj-dup-warn role="alert"', /id="sj-no-input"/.test(html) && /id="sj-dup-warn"[^>]*role="alert"/.test(html));
t('UI: kartu review .sj-card + sticky bar .sj-sticky-bar ada', /\.sj-card\{/.test(html) && /\.sj-sticky-bar\{/.test(html) && /class="sj-sticky-bar"/.test(html));
t('UI: target sentuh chip kandidat .sj-cand-chip >= 44px', /\.sj-cand-chip\{[^}]*min-height:44px/.test(html));
t('Export global: sjPickCandidate, sjSetFactor, sjNoInput diekspor ke window',
  /window\.sjPickCandidate=sjPickCandidate/.test(html) && /window\.sjSetFactor=sjSetFactor/.test(html) && /window\.sjNoInput=sjNoInput/.test(html));
t('XSS: _sjBuildCardHtml dan sjCheckDuplicateRef memakai xe()/xeJs()',
  /function _sjBuildCardHtml[\s\S]*?\bxe\(/.test(html) && /function sjCheckDuplicateRef[\s\S]*?\bxe\(/.test(html));

console.log('---- sj_match_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
process.exit(fail ? 1 : 0);
