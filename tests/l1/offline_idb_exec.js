/* L1 offline_idb_exec — uji unit & kontrak IndexedDB outbox + cache katalog + sheet antrean (Item #4) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.RDI_TEST_ROOT || path.resolve(__dirname, '..', '..');
const outboxSrc = fs.readFileSync(path.join(ROOT, 'js', 'outbox.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, ev) {
  if (ok) { pass++; console.log('PASS | ' + name + (ev ? ' | ' + ev : '')); }
  else { fail++; console.log('FAIL | ' + name + (ev ? ' | ' + ev : '')); }
}

// Mock IndexedDB in-memory store
function makeFakeIDB() {
  const stores = { outbox: new Map(), catalog: new Map() };
  function makeDB() {
    return {
      objectStoreNames: { contains: (n) => n in stores },
      createObjectStore: (n) => { stores[n] = new Map(); },
      transaction: (names) => {
        const tx = {
          oncomplete: null,
          onerror: null,
          objectStore: (name) => ({
            clear: () => { stores[name].clear(); },
            put: (val) => {
              const k = name === 'outbox' ? val.rid : val.key;
              stores[name].set(k, JSON.parse(JSON.stringify(val)));
            },
            delete: (k) => { stores[name].delete(k); },
            get: (k) => {
              const req = { result: stores[name].has(k) ? JSON.parse(JSON.stringify(stores[name].get(k))) : undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); });
              return req;
            },
            getAll: () => {
              const vals = [...stores[name].values()].map((v) => JSON.parse(JSON.stringify(v)));
              const req = { result: vals, onsuccess: null, onerror: null };
              queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); });
              return req;
            }
          })
        };
        queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
        return tx;
      }
    };
  }
  return {
    stores,
    indexedDB: {
      open: () => {
        const db = makeDB();
        const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
        queueMicrotask(() => {
          if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } });
          if (req.onsuccess) req.onsuccess({ target: { result: db } });
        });
        return req;
      }
    }
  };
}

(async () => {
  const ls = new Map();
  let lsQuotaThrow = false;
  let fullWarned = null;
  let changedCount = 0;
  const fakeIdb = makeFakeIDB();

  const ctx = vm.createContext({
    window: {
      __rdiConfig: {
        getGasUrl: () => 'https://script.google.com/macros/s/demo/exec',
        isViewerMode: () => false,
        onOutboxFull: (info) => { fullWarned = info; },
        onOutboxChanged: () => { changedCount++; }
      }
    },
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => {
        if (lsQuotaThrow) throw new Error('QuotaExceededError');
        ls.set(k, String(v));
      },
      removeItem: (k) => { ls.delete(k); }
    },
    indexedDB: fakeIdb.indexedDB,
    navigator: { onLine: true },
    fetch: async () => ({ text: async () => JSON.stringify({ status: 'ok' }) }),
    setTimeout, clearTimeout, console
  });
  ctx.window.localStorage = ctx.localStorage;
  ctx.window.indexedDB = ctx.indexedDB;
  vm.runInContext(outboxSrc, ctx);

  // 1. pushOutbox writes to both localStorage & IndexedDB
  ctx.pushOutbox({ action: 'postTransaksi', itemId: 'RDI-01', jenis: 'KELUAR', qty: 4, rak: 'A-01', requestId: 'idb-1' });
  await new Promise((r) => setTimeout(r, 20));
  t('pushOutbox menyimpan ke localStorage dan IndexedDB outbox store',
    ctx.readOutbox().length === 1 && fakeIdb.stores.outbox.has('idb-1') && changedCount >= 1);

  // 2. Simulasi localStorage kosong/evicted -> hydrateOutboxFromIDB memulihkan dari IndexedDB
  ls.clear();
  const hydrated = await ctx.hydrateOutboxFromIDB();
  t('hydrateOutboxFromIDB memulihkan antrean saat localStorage terhapus/evicted',
    Array.isArray(hydrated) && hydrated.length === 1 && ctx.readOutbox()[0].payload.requestId === 'idb-1');

  // 3. Simulasi localStorage quota penuh -> fallback _memOutbox + IDB tetap menyimpan & memicu onOutboxFull(storage-error)
  lsQuotaThrow = true;
  ctx.pushOutbox({ action: 'postTransaksi', itemId: 'RDI-02', jenis: 'MASUK', qty: 9, rak: 'B-02', requestId: 'idb-2' });
  await new Promise((r) => setTimeout(r, 20));
  t('Quota localStorage penuh tetap menjaga 2 antrean via memori + IndexedDB dan memanggil peringatan',
    ctx.readOutbox().length === 2 && fakeIdb.stores.outbox.has('idb-2') && fullWarned && fullWarned.note === 'storage-error');
  lsQuotaThrow = false;

  // 4. saveCatalogCache & loadCatalogCache
  const savedRec = await ctx.saveCatalogCache([
    { id: 'RDI-2026-001', nama: 'Baut M8', spec: 'SS304', kategori: 'MRO', rak: 'A-01', unit: 'pcs', qty: 25, minStock: 5 }
  ]);
  const loadedRec = await ctx.loadCatalogCache();
  t('saveCatalogCache & loadCatalogCache menyimpan & membaca katalog offline di IndexedDB',
    savedRec && savedRec.count === 1 && loadedRec && loadedRec.rows.length === 1 && loadedRec.rows[0].id === 'RDI-2026-001');

  // 5. removeOutboxByRequestId menyinkronkan IndexedDB
  ctx.removeOutboxByRequestId('idb-1');
  await new Promise((r) => setTimeout(r, 20));
  t('removeOutboxByRequestId menghapus entri di localStorage & IndexedDB',
    ctx.readOutbox().length === 1 && !fakeIdb.stores.outbox.has('idb-1') && fakeIdb.stores.outbox.has('idb-2'));

  // 6. Kontrak UI Sheet Antrean & lookup offline di index.html
  t('UI: #outbox-sheet, .ob-banner-btn, #btn-more-outbox, dan fallback offline lookup tersedia',
    /id="outbox-sheet"/.test(html) &&
    /class="ob-banner-btn"/.test(html) &&
    /id="btn-more-outbox"/.test(html) &&
    /function _restoreCatalogFromIDB\(/.test(html) &&
    /offlineCached:true/.test(html) &&
    /\.ob-del-btn\{[^}]*min-height:44px/.test(html));

  console.log('---- offline_idb_exec: ' + pass + ' PASS / ' + fail + ' FAIL ----');
  process.exit(fail ? 1 : 0);
})();
