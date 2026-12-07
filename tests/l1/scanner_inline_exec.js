/* L1 scanner_inline_exec — uji unit & kontrak unifikasi scanner inline + BarcodeDetector + Torch (Item #2) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.RDI_TEST_ROOT || path.resolve(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, ev) {
  if (ok) { pass++; console.log('PASS | ' + name + (ev ? ' | ' + ev : '')); }
  else { fail++; console.log('FAIL | ' + name + (ev ? ' | ' + ev : '')); }
}

const mStart = html.indexOf('// ===== SECTION: SCANNER KAMERA INLINE (transaksi, riwayat, rak, master) =====');
const mEnd = html.indexOf('function refitAcDropdownIfOpen(');
t('Blok scanner inline ditemukan di index.html', mStart > 0 && mEnd > mStart);
const block = html.slice(mStart, mEnd);

// Simulasi environment DOM minimal untuk menguji torch + BarcodeDetector + jsQR fallback
let torchCalls = [];
let createdBtn = null;
const wrapChildren = [];
const mockWrap = {
  querySelector: (sel) => (sel === '.qr-torch-btn' ? createdBtn : null),
  appendChild: (el) => { createdBtn = el; wrapChildren.push(el); }
};
const ctx = vm.createContext({
  window: { BarcodeDetector: undefined },
  navigator: {},
  performance: { now: () => 1000 },
  _buzz: () => {},
  _playScanSuccessSound: () => {},
  _acWatchStart: () => {},
  _acWatchSync: () => {},
  refitAcDropdownIfOpen: () => {},
  xe: (s) => s,
  jsQR: () => ({ data: 'RDI-2026-009|TestItem' }),
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
  console,
  document: {
    getElementById: (id) => (id === 'qr-wrap' ? mockWrap : { classList: { add: () => {}, remove: () => {}, contains: () => false }, style: {} }),
    createElement: () => {
      const attrs = {};
      return {
        type: '', className: '', textContent: '',
        classList: { toggle: () => {} },
        setAttribute: (k, v) => { attrs[k] = v; },
        getAttribute: (k) => attrs[k],
        remove: () => { createdBtn = null; },
        onclick: null
      };
    }
  }
});
ctx.window = ctx;
vm.runInContext('var _scanStream=null,_scanRaf=null,_scanCaller=null,_scanStreamHist=null,_scanRafHist=null,_scanStreamRak=null,_scanRafRak=null;\n' + block, ctx);

// 1. Error messages
t('_qrCamErrMsg: NotAllowedError -> Izin kamera ditolak', /ditolak/i.test(ctx._qrCamErrMsg({ name: 'NotAllowedError' })));
t('_qrCamErrMsg: NotFoundError -> Kamera tidak ditemukan', /tidak ditemukan/i.test(ctx._qrCamErrMsg({ name: 'NotFoundError' })));

// 2. Torch attach & toggle & detach
const fakeTrack = {
  getCapabilities: () => ({ torch: true }),
  applyConstraints: (c) => { torchCalls.push(c); return Promise.resolve(); }
};
ctx._qrAttachTorch({ getVideoTracks: () => [fakeTrack] }, 'qr-wrap');
t('_qrAttachTorch: membuat tombol .qr-torch-btn saat capabilities.torch=true', !!createdBtn && createdBtn.className === 'qr-torch-btn');
createdBtn.onclick();
t('_qrAttachTorch: klik tombol memanggil applyConstraints torch=true', torchCalls.length === 1 && torchCalls[0].advanced[0].torch === true);
ctx._qrDetachTorch('qr-wrap');
t('_qrDetachTorch: membersihkan tombol senter saat kamera berhenti', createdBtn === null);

// 3. jsQR fallback decode + dedup cooldown
let decodedVal = '';
const res1 = ctx._qrDecodeStep(
  { videoWidth: 640, videoHeight: 480 },
  { width: 0, height: 0, getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: [], width: 480, height: 360 }) }) },
  { textContent: '', classList: { add: () => {} } },
  (raw) => { decodedVal = raw; }
);
t('_qrDecodeStep: fallback jsQR berhasil decode QR', res1 === true && decodedVal === 'RDI-2026-009|TestItem');

// 4. Cooldown mencegah trigger ganda dalam <900ms
let decoded2 = 0;
const res2 = ctx._qrAcceptRaw('RDI-2026-009|TestItem', () => { decoded2++; });
t('_qrAcceptRaw: cooldown <900ms menahan deteksi berulang', res2 === false && decoded2 === 0);

// 5. CSS target sentuh >=44px & kontrak highlight
t('UI: .qr-torch-btn >= 44x44px dan .qr-frame.detected tersedia',
  /\.qr-torch-btn\{[^}]*min-width:44px;min-height:44px/.test(html) && /\.qr-frame\.detected/.test(html));

// 6. Async BarcodeDetector path + 2-miss fallback + closed video guard + hist reopen
(async () => {
  let bdHits = [];
  const bdCanvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => {}, getImageData: () => ({ data: [], width: 480, height: 360 }) }) };
  const bdLabel = { textContent: '', classList: { add: () => {} } };
  const bdVideo = { videoWidth: 640, videoHeight: 480, _bdBusy: false, _bdMisses: 0, _qrClosed: false };

  // Hit lewat BarcodeDetector
  ctx._qrNativeDetector = { detect: async () => [{ rawValue: 'RDI-BD-777|NativeQR' }] };
  ctx._qrDecodeStep(bdVideo, bdCanvas, bdLabel, (raw) => bdHits.push(raw));
  await new Promise((r) => setTimeout(r, 10));
  t('BarcodeDetector async resolve memicu onDecoded', bdHits.length === 1 && bdHits[0] === 'RDI-BD-777|NativeQR');

  // Guard saat kamera sudah ditutup sebelum Promise detect() selesai
  bdVideo._qrClosed = true;
  ctx._qrDecodeStep(bdVideo, bdCanvas, bdLabel, (raw) => bdHits.push(raw));
  await new Promise((r) => setTimeout(r, 10));
  t('BarcodeDetector mengabaikan hasil async jika video._qrClosed=true', bdHits.length === 1);

  // Fallback ke jsQR setelah 2 kali miss BarcodeDetector
  bdVideo._qrClosed = false;
  bdVideo._bdMisses = 0;
  ctx._qrNativeDetector = { detect: async () => [] };
  ctx._qrDecodeStep(bdVideo, bdCanvas, bdLabel, (raw) => bdHits.push(raw));
  await new Promise((r) => setTimeout(r, 5));
  ctx._qrDecodeStep(bdVideo, bdCanvas, bdLabel, (raw) => bdHits.push(raw));
  await new Promise((r) => setTimeout(r, 5));
  const fallbackOk = ctx._qrDecodeStep(bdVideo, bdCanvas, bdLabel, (raw) => bdHits.push(raw));
  t('BarcodeDetector 2x miss otomatis fallback ke jsQR', fallbackOk === true && bdHits[1] === 'RDI-2026-009|TestItem');

  // showScannerContainer mereset style.display='none' sisa stopInlineScannerHist
  let histClasses = new Set(['u-hide']);
  const histEl = {
    style: { display: 'none' },
    classList: {
      remove: (c) => histClasses.delete(c),
      add: (c) => histClasses.add(c),
      contains: (c) => histClasses.has(c)
    }
  };
  const shBlock = html.slice(html.indexOf('function showScannerContainer('), html.indexOf('// ===== SECTION: SCANNER KAMERA INLINE'));
  const shCtx = vm.createContext({});
  vm.runInContext(shBlock, shCtx);
  shCtx.showScannerContainer(histEl);
  t('showScannerContainer membersihkan style.display=none saat buka ulang scanner hist', histEl.style.display === '' && !histClasses.has('u-hide'));

  console.log('---- scanner_inline_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
  process.exit(fail ? 1 : 0);
})();
