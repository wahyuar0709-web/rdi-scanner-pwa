// ============================================================
//  KARTU STOK v5.0 – Google Apps Script Backend
//  PT Rayard Deli Indonesia
//  PWA Edition: support doGet + doPost + CORS
//
//  CHANGELOG v5.0 (Restrukturisasi skema data - standar inventory):
//   - Master_Item DIRAMPINGKAN jadi identitas barang saja:
//     No, ID_Item, Nama Material, Spesifikasi, User/Dept,
//     BC/Non BC, Unit, Kategori, Min_Stock  (9 kolom)
//     -> Vendor, No PO, Tanggal Kedatangan, RAK, Qty DIHAPUS dari sini,
//        karena itu semua data PER KEDATANGAN, bukan identitas permanen barang.
//   - Transaksi_Log DIPERLUAS jadi 13 kolom:
//     Timestamp, ID_Item, Nama_Item, Spesifikasi, Jenis, Qty,
//     RAK, Vendor, No_Referensi, Saldo_Sebelum, Saldo_Sesudah,
//     Keterangan, Admin
//     -> Vendor & No_Referensi (No SJ/PO) kini dicatat PER TRANSAKSI,
//        bukan cuma sekali nempel di item. RAK juga per transaksi,
//        karena 1 barang boleh ada di banyak rak sekaligus.
//   - Sheet BARU: Stok_Per_Rak (ID_Item, RAK, Qty)
//     -> breakdown saldo per lokasi rak, dihitung ulang dari Transaksi_Log
//        sama seperti Stok_Saldo (total), tapi di-filter per rak juga.
//   - Stok_Saldo dirampingkan (RAK & Qty_Awal dihapus, karena RAK kini
//     multi-lokasi dan Qty_Awal sudah tidak relevan -- semua stok,
//     termasuk stok pertama kali, sekarang tercatat sebagai transaksi
//     MASUK di Transaksi_Log, bukan angka statis di Master_Item).
//   - Fungsi migrasi 1x: migrateToMultiRakSchema() -- pindahkan data lama
//     (Vendor/PO/Tanggal/RAK/Qty yang nempel di Master_Item) jadi transaksi
//     MASUK awal per item, baru rampingkan Master_Item ke skema baru.
//
//  CHANGELOG v5.1 (Perbaikan konsistensi backend <-> frontend):
//   - getSheetData() & getItemById() kini juga mengirim: tglMasukTerakhir
//     (tanggal transaksi MASUK paling baru), totalMasuk & totalKeluar
//     (kumulatif riil dari Stok_Saldo). Sebelumnya frontend mencoba
//     membaca field tanggal per-item ("r.date") yang SUDAH TIDAK ADA
//     sejak Master_Item dirampingkan di v5.0 -- akibatnya fitur filter
//     tanggal & kartu cetak di aplikasi menampilkan data kosong/salah.
//
//  CHANGELOG v5.2 (Satukan setup sheet):
//   - setupSheets() dulu HANYA membuat 4 dari 8 sheet yang dipakai
//     aplikasi (Master_Item, Transaksi_Log, Stok_Saldo, Stok_Per_Rak).
//     4 sheet master-list (Master_Kategori, Master_UOM, Master_Vendor,
//     Master_Rak) tidak dibuat di sini -- baru muncul lewat fungsi
//     terpisah (setupMasterListSheets, manual) atau lazy-create dari
//     addMasterValue() (header tanpa styling). Instalasi baru yang
//     cuma jalankan setupSheets() akan dapat dropdown kosong.
//   - Sekarang setupSheets() SATU-SATUNYA fungsi yang perlu dijalankan
//     untuk instalasi baru: membuat semua 8 sheet, termasuk 4 sheet
//     master-list dengan header rapi + default value awal (Kategori,
//     UOM). setupMasterListSheets() tetap ada tapi sekarang jadi tool
//     RESYNC opsional (menyisir ulang vendor/rak dari data transaksi).
//  CHANGELOG v5.3 (Verifikasi kompatibilitas dgn redesain Input Transaksi
//  frontend v13.0–v13.3 - TIDAK ADA perubahan logic backend):
//   - getItemById() sudah mengirim item.saldo & item.rakBreakdown ([{rak,qty}])
//     -> dipakai langsung oleh preview saldo real-time & chip lokasi rak cepat
//        di frontend, tanpa perlu endpoint/kolom baru.
//   - postTransaksi() sudah menerima jenis MASUK/KELUAR apa adanya dari body
//     -> default jenis KELUAR di frontend murni state UI awal, tidak
//        berpengaruh ke validasi/skema backend.
//   - Dicek: tidak ada field baru yang dibutuhkan frontend yang belum
//     tersedia di response manapun. File ini aman dipakai apa adanya
//     sebagai backend utk kartu-stok-pro-x v13.3.
//  CHANGELOG v5.4 (Perbaikan performa - laporan "aplikasi lambat"):
//   - updateSaldo() & updateRakSaldo() DULU scan ULANG SELURUH Transaksi_Log
//     setiap kali ada 1 transaksi baru (postTransaksi) -- artinya makin banyak
//     transaksi menumpuk dari waktu ke waktu, makin lambat SETIAP transaksi
//     berikutnya (O(total transaksi sepanjang masa) per simpan transaksi).
//     Sekarang keduanya update INCREMENTAL (ambil saldo lama + tambah/kurang
//     delta transaksi ini saja) -- O(jumlah item), tidak tumbuh seiring waktu.
//     Ini kemungkinan besar penyebab utama app terasa makin lambat.
//   - getSaldoMap() & getTotalMasukKeluarMap() dulu baca sheet Stok_Saldo
//     SECARA TERPISAH utk data yang sama persis (2x getRange/getValues per
//     getSheetData & getItemById). Digabung jadi getSaldoFullMap(), 1x baca.
//   - getMasterLists() (dipanggil tiap kali app dibuka, isinya jarang berubah)
//     sekarang di-cache 5 menit via CacheService, di-invalidate otomatis
//     tiap kali ada nilai master baru ditambahkan (addMasterValue/resync).
//   - TIDAK ADA perubahan skema sheet. Setelah deploy versi ini, jalankan
//     recalculateAllSaldo() 1x sbg jaga-jaga supaya Stok_Saldo & Stok_Per_Rak
//     pasti sinkron sebelum incremental update mulai jalan dari titik itu.
//  CHANGELOG v5.5 (Mode Viewer -- share ke banyak orang, lihat/filter/cari saja):
//   - Backend TIDAK PERNAH punya proteksi apapun sebelumnya -- siapa saja yang
//     tahu Web App URL bisa POST postTransaksi/addItem/adminTool dll. Sekarang
//     SEMUA aksi di doPost wajib kirim editorKey yang cocok dengan Script
//     Property EDITOR_KEY (lihat checkLegacySingleKey_() di bawah utk cara setup).
//   - doGet (getData, getItem, getDashboard, dst) TETAP terbuka tanpa key --
//     itu memang bagian yang dibagikan ke viewer utk lihat/filter/cari stok.
//   - Ditambah route generic 'adminTool' (dipanggil frontend lewat tombol Admin
//     Database) -- SEBELUMNYA TIDAK ADA route ini sama sekali, jadi tombol
//     "Kalkulasi Ulang Stok"/"Isi ID Kosong" di app selalu gagal walau sudah
//     ada UI-nya. migrateAddID() & recalculateAllSaldo() dipisah jadi versi
//     "Core" (tanpa getUi(), dipakai API) + versi asli (pakai getUi(), tetap
//     bisa dijalankan manual dari editor Apps Script seperti biasa).
//  CHANGELOG v5.6 (Login viewer dgn username/password -- TAMPILAN mirip Google
//  Sign-In, TAPI BUKAN OAuth Google asli. Ini shared-secret biasa, cuma dibungkus
//  halaman login supaya viewer harus login dulu, bukan sekadar buka link):
//   - doGet SEKARANG WAJIB otentikasi juga (editorKey ATAU viewerToken valid) --
//     v5.5 sengaja membiarkan doGet terbuka utk siapa saja yg tahu URL; sekarang
//     ditutup total, harus login dulu (baik sbg editor maupun viewer).
//   - Sheet baru "Viewer_Accounts" (Username | Password | Nama | Aktif) --
//     admin (Hendra) kelola akun viewer langsung di situ, tanpa perlu redeploy.
//     Jalankan setupViewerAccountsSheet() sekali dari editor Apps Script utk bikin
//     sheet-nya otomatis + 1 baris contoh.
//   - Action baru 'viewerLogin' (doPost, TIDAK butuh editorKey -- ini justru
//     endpoint utk MENDAPATKAN akses) -- cek Username+Password ke Viewer_Accounts,
//     kalau cocok & Aktif=TRUE, balikin token bertanda-tangan (HMAC) yg berlaku
//     30 hari. Token ini yang dipakai viewer di semua request berikutnya
//     (viewerToken), TANPA perlu kirim ulang password.
//  CHANGELOG v5.7 (Fix CRITICAL: LockService di postTransaksi -- cegah race
//  condition saldo saat 2+ transaksi item sama diproses nyaris bersamaan.
//  Sebelumnya updateSaldo/updateRakSaldo pola read-modify-write TANPA lock.)
//  CHANGELOG v5.8 (Fix P0/P1 audit finding F2: postTransaksi sekarang benar-benar
//  dedup berbasis requestId via CacheService -- LockService v5.7 cuma cegah race
//  ANTAR request paralel, tidak cegah retry SEKUENSIAL dgn body identik jadi
//  transaksi dobel. Frontend index.html sudah kirim requestId & mengasumsikan
//  dedup ini ada sejak sebelum v5.7 -- sekarang diimplementasikan. Non-breaking:
//  requestId kosong (klien lama) = perilaku persis sama seperti sebelumnya.)
//  CHANGELOG v5.9 (Fix P1 dari PHASE 0 Architecture Audit -- getAllHistory scan
//  seluruh Transaksi_Log): getAllHistory(limit) dulu SELALU baca seluruh sheet lalu
//  potong ke `limit` di akhir -- cost baca tumbuh terus (O(total transaksi
//  sepanjang masa)) walau yang diminta cuma N transaksi terbaru. Sekarang baca
//  langsung `limit` baris terakhir saja (Transaksi_Log selalu ditulis kronologis
//  via appendRow, jadi N terbaru selalu di N baris paling bawah) -- O(limit)
//  konstan. Hasil (isi/urutan/pembatasan) IDENTIK, tidak ada perubahan API/kontrak.
//  getHistory(itemId) & getStockLedger(itemId) BELUM disentuh di versi ini --
//  keduanya butuh SEMUA transaksi milik 1 item yang posisinya tersebar di seluruh
//  log, jadi tidak bisa dioptimasi dgn trik "baca dari bawah" seperti di atas;
//  solusi sebenarnya (index per-item) berarti menambah struktur data baru, di luar
//  batasan "non-breaking, tidak ubah struktur database" utk revisi PHASE 0 ini.
//  CHANGELOG v5.10 (Fix P3 dari PHASE 0 Architecture Audit -- duplicate row-lookup
//  logic): updateSaldo, updateRakSaldo, dan getStockLedger masing-masing punya loop
//  "getValues() lalu for cari row yg cocok" yang ditulis ulang terpisah, identik
//  kecuali kolom/jumlah kriteria yang dibandingkan. Diekstrak jadi 1 helper
//  findRowIndex(data, matchers). TIDAK mengubah data apa yang dibaca dari sheet
//  atau kapan (setiap fungsi tetap getRange/getValues persis seperti sebelumnya,
//  jadi karakteristik performa v5.4/v5.9 di atas TIDAK berubah) -- murni
//  menghilangkan duplikasi logic pencariannya. Perilaku & hasil identik.
//  CHANGELOG v5.11 (PP-02, Audit UX v14.70): item Master_Item sebelumnya tidak
//  bisa dihapus/dinonaktifkan sama sekali dari aplikasi -- harus diedit manual
//  di Google Sheets, di luar alur yang diaudit. Ditambah action baru
//  'archiveItem' (arsipkan/aktifkan kembali item, editorKey wajib -- setara
//  "role Editor" karena app cuma kenal Editor vs Viewer). Kolom Status (kolom
//  10) dibuat otomatis di Master_Item saat pertama kali dipakai, tidak perlu
//  migrasi manual. getSheetData()/getItemById() sekarang menyertakan field
//  status ('Aktif'/'Arsip'); postTransaksi() menolak transaksi baru utk item
//  berstatus 'Arsip' (defense-in-depth -- frontend juga sudah menyaring).
//  CHANGELOG v5.12 (Fix CRITICAL - Audit Phase 1 finding F-01: silent saldo
//  update failure): updateSaldo()/updateRakSaldo() DULU membungkus isinya
//  dengan try/catch yang HANYA console.log() kalau gagal (tidak throw, tidak
//  lapor balik) -- postTransaksi() tetap appendRow ke Transaksi_Log lalu
//  SELALU balikin status:'ok', walau update Stok_Saldo/Stok_Per_Rak diam-diam
//  gagal. Akibatnya Transaksi_Log & Stok_Saldo bisa divergen tanpa ada yang
//  tahu, sampai seseorang manual jalankan recalculateAllSaldo(). Sekarang:
//   - updateSaldo()/updateRakSaldo() melempar Error kalau gagal (bukan cuma log).
//   - postTransaksi() menangkap kegagalan itu SETELAH appendRow (log transaksi
//     tetap sumber kebenaran, TIDAK di-rollback -- appendRow sudah commit &
//     rollback manual berisiko lebih merusak daripada membiarkan). Kegagalan
//     dicatat ke sheet baru Sync_Errors (bukan cuma console.log yang tak
//     terlihat siapa pun di production) DAN dikirim balik ke frontend lewat
//     field baru saldoSyncOk:false + saldoSyncWarning, dengan message yang
//     eksplisit bilang saldo belum sinkron -- bukan lagi status:'ok' polos.
//   - Non-breaking: field lama (status, saldoSebelum, saldoSesudah, dst) TIDAK
//     berubah; klien lama yang cuma cek status==='ok' berperilaku sama seperti
//     sebelumnya, klien baru bisa opsional cek saldoSyncOk untuk tampilkan
//     warning ke user.
//
//  CHANGELOG v5.13 (Fix HIGH - Audit Final F-02, F-03, G-02, G-03):
//   - F-02 (password Viewer_Accounts plaintext): sekarang disimpan "salt$hashSHA256".
//     Akun lama otomatis dimigrasi ke hash begitu login sukses sekali (tidak perlu
//     migrasi manual). setupViewerAccountsSheet() bikin akun contoh dengan hash.
//   - F-03 (identitas admin transaksi tidak diverifikasi): SUDAH SELESAI lewat
//     F5-AUTH. Sheet opsional "Editor_Accounts" (Nama | EditorKey | Aktif) beserta
//     setupEditorAccountsSheet() dan checkEditorKey() SUDAH DIHAPUS (2026-09-28):
//     keduanya punya nol call site sejak gate tulis pindah ke
//     checkEditorSession_(). Satu-satunya sumber akun editor sekarang sheet
//     RDI_Accounts (username+password+role), dan auth.nama berasal dari sana.
//   - G-02 (item yatim - punya transaksi/saldo tapi tidak ada di Master_Item):
//     postTransaksi() SUDAH lama mewajibkan getItemById() sukses dulu (jalur normal
//     app tidak bisa bikin item yatim baru). Ditambah adminTool baru findOrphanItems
//     utk DETEKSI item yatim dari data lama/migrasi (perbaikannya tetap manual --
//     perlu keputusan nama/spek/kategori barangnya).
//   - G-03 (baris Master_Item kembar): adminTool baru findDuplicateItems, deteksi
//     baris dgn Nama Material+Spesifikasi identik. Deteksi saja, bukan auto-merge --
//     menggabungkan riwayat transaksi 2 ID perlu direview manusia dulu.
//   - F-05 (doGet tanpa try/catch): sekarang dibungkus, balikin JSON error alih-alih
//     halaman HTML error bawaan Apps Script kalau ada exception tak terduga.
//   - G-04/G-05/G-06 (Master_Kategori/Rak/Vendor/UOM basi & penuh duplikat casing):
//     setupMasterListSheets() (dulu HANYA manual dari editor Apps Script) sekarang
//     ada versi API-nya (apiResyncMasterLists, adminTool 'resyncMasterLists') --
//     bisa diklik dari tombol Admin Database di aplikasi. Sekalian nambah dedup
//     case-insensitive ("Acme" & "ACME" jadi 1 entri) yang dulu tidak ada.
//
//  CHANGELOG v5.14 (Fix CRITICAL - Audit Final G-01: ID collision):
//   - Ditambah adminTool 'findIdCollisions': deteksi ID_Item yang dipakai >1 baris
//     Master_Item berbeda (2 barang beda ditempel 1 ID yang sama). Untuk tiap ID
//     yang collide, dihitung juga breakdown Nama_Item di Transaksi_Log + flag
//     `splitSafe` (true kalau semua transaksi historisnya bisa dibedakan otomatis
//     berdasarkan Nama_Item persis, false kalau ada yang ambigu/tidak cocok siapa
//     pun -- wajib direview manual dulu).
//   - Ditambah adminTool 'resolveIdCollision' (param: oldId, namaToMove, newId
//     opsional, dryRun opsional): memindahkan SATU barang (dikenali dari Nama
//     Material persis) dari ID lama yang collide ke ID baru -- baris Master_Item
//     + semua baris Transaksi_Log dgn ID+Nama yang cocok ikut dipindah, lalu
//     Stok_Saldo/Stok_Per_Rak di-recalculate PENUH (bukan incremental) supaya
//     kedua ID dijamin sinkron. Fail-safe: ditolak kalau bukan persis 1 baris
//     Master_Item yang cocok (0 = salah nama, >1 = ambigu). Dukung dryRun:true
//     utk preview sebelum eksekusi sungguhan.
//   - runAdminToolAPI() sekarang menerima `body` penuh (bukan cuma `fn`), karena
//     resolveIdCollision butuh parameter tambahan; adminTool lain tidak terpengaruh.
//   - Ini TIDAK mengotomasi keputusan pemisahan itu sendiri -- admin tetap yang
//     menentukan barang mana dapat ID baru, tool ini cuma mengeksekusi perpindahan
//     data dengan aman (fail-safe kalau ambigu) begitu keputusan itu dibuat.
//
//  CHANGELOG v5.15 (Fix MEDIUM - Audit Final F-06: magic number kolom):
//   - Ditambah konstanta COL_MASTER/COL_TRX/COL_SALDO/COL_RAK_SALDO/COL_ACC/
//     COL_VIEWER_ACC (0-based, lihat definisi di atas SHEET_*) -- menggantikan
//     ~114 titik akses r[7], row[9], dst yang sebelumnya hardcoded tanpa nama.
//   - SEMUA fungsi yang baca/tulis Master_Item, Transaksi_Log, Stok_Saldo,
//     Stok_Per_Rak, Editor_Accounts, Viewer_Accounts sudah dipetakan ulang ke
//     konstanta ini (getSheetData, getItemById, getDashboard, updateItem,
//     archiveItem, getSaldoFullMap, getRakBreakdown/SummaryMap, getAllHistory,
//     getHistory, getStockLedger, recalculateAllSaldoCore, updateSaldo,
//     updateRakSaldo, findOrphanItemsCore, findDuplicateItemsCore,
//     findIdCollisionsCore, resolveIdCollisionCore, setupMasterListSheetsCore,
//     checkViewerCredentials, migrateAddIDCore,
//     generateID, getAllRakBreakdown, getLastVendorRefMap, getItemUnitMap).
//   - Beberapa getRange() yang dulu baca kolom sempit tidak dari kolom 1 (mis.
//     trx.getRange(2,2,...,2) di findOrphanItemsCore/findIdCollisionsCore)
//     dilebarkan mulai kolom 1 supaya index array-nya konsisten 1:1 dgn
//     COL_TRX -- baca sedikit kolom ekstra yang tidak dipakai, TIDAK mengubah
//     hasil, cuma menghilangkan kasus "index relatif vs absolut" yang beda.
//   - SENGAJA TIDAK disentuh: migrateToMultiRakSchema()/oldData (skema lama 14
//     kolom pra-v5.0), karena ini fungsi migrasi 1x yang sudah dijadwalkan utk
//     dipisah/dihapus terpisah (F-08), bukan bagian dari skema aktif sekarang --
//     memetakannya ke COL_MASTER/COL_TRX yang skema BARU justru akan salah/menyesatkan.
//   - Verifikasi: node --check lolos, jumlah fungsi & keseimbangan kurung kurawal
//     identik sebelum/sesudah (70 fungsi, 500/500 { }). Ini refactor MURNI
//     penamaan -- tidak ada perubahan logika, urutan baca, atau nilai literal.
//
//  CHANGELOG v5.16 (Fix MEDIUM - Audit Final F-04: LockService global):
//   - postTransaksi() dulu memegang LockService.getScriptLock() SELAMA SELURUH
//     proses (append Transaksi_Log + update 2 sheet saldo) -- artinya transaksi
//     ITEM A ikut menunggu transaksi ITEM B selesai walau dua-duanya tidak
//     berkaitan sama sekali. Di volume transaksi tinggi ini jadi bottleneck.
//   - Ditambah acquirePerItemLock_(itemId, timeoutMs): script lock sekarang cuma
//     dipegang SANGAT SINGKAT untuk uji-dan-set flag mutex per itemId di
//     CacheService (TTL 20dtk, self-healing kalau proses macet). Transaksi item
//     BERBEDA sekarang jalan paralel; transaksi item YANG SAMA tetap antre
//     berurutan (tetap wajib, supaya saldo item yang sama tidak race).
//   - Fail-safe dipertahankan: gagal dapat lock dalam 15dtk -> balikin pesan
//     "server sibuk" (sama seperti perilaku lama), bukan diam-diam lanjut tanpa
//     proteksi. Tidak ada perubahan pada urutan validasi/appendRow/update saldo.
//
//  CHANGELOG v5.17 (Fix LOW - Audit Final F-07: full-scan per item):
//   - getHistory()/getStockLedger() dulu baca getRange(2,1,lastRow-1,13).getValues()
//     -- SELURUH Transaksi_Log, semua 13 kolom, semua baris -- lalu filter per itemId
//     di JS loop. Padahal biasanya cuma sebagian kecil baris yang cocok utk 1 item.
//   - Ditambah helper findMatchingRowNumbers_() (scan HANYA kolom ID_Item, 1 kolom)
//     dan getRowsByNumbers_() (ambil data 13-kolom lengkap CUMA utk baris yang match,
//     lewat getRangeList -- satu panggilan API, bukan N round-trip per baris).
//   - getHistory/getStockLedger sekarang pakai pola ini -- urutan/isi hasil TIDAK
//     berubah (tetap kronologis dari sheet, getHistory tetap reverse ke newest-first
//     di akhir seperti sebelumnya), murni mengurangi volume data yang ditransfer dari
//     Sheets API. Kolom ID tetap harus di-scan penuh sekali (Sheets tidak punya
//     indeks bawaan) -- ini bukan O(1) lookup, tapi tetap perbaikan nyata dibanding
//     baca 13 kolom penuh utk tiap baris yang ternyata tidak cocok.
//
//  CHANGELOG v5.22 (Export Excel - ganti ke format PERSIS meniru file lama
//  "Tools & Spare Part Inventory ....xlsx", per-batch + simulasi FIFO):
//   - getExportData(dateFrom, dateTo) DIROMBAK dari versi v5.21 (2-sheet
//     generik) menjadi meniru struktur ASLI file referensi user: satu
//     SHEET per Kategori (dinamis dari Master_Item, bukan 4 nama hardcode),
//     satu BARIS per BATCH KEDATANGAN (bukan per item), kolom tanggal
//     berisi Qty KELUAR pada tanggal itu (bukan saldo), kolom terakhir
//     "Stok Akhir" = sisa batch itu.
//   - Karena skema aktif (v5.0+) cuma simpan saldo AGREGAT per item di
//     Transaksi_Log (tidak tahu KELUAR mana motong batch MASUK yang mana),
//     fungsi ini MENYIMULASIKAN alokasi FIFO (batch tertua dipakai duluan)
//     dari seluruh riwayat transaksi item itu. Ini ASUMSI, bukan fakta
//     tercatat -- hasil bisa beda dari praktik fisik asli kalau dulu
//     petugas tidak selalu ambil FIFO. Simulasi selalu pakai SELURUH
//     histori (supaya Stok Akhir akurat); dateFrom/dateTo cuma membatasi
//     kolom tanggal mana yang ditampilkan, bukan data yang disimulasikan.
//   - Kolom User & BC/Non BC SEKARANG SELALU ada di semua sheet kategori
//     (penyederhanaan dari file lama yg dulu cuma taruh kolom ini di
//     sheet Consumable & Indirect) -- karena field ini melekat di SETIAP
//     item di skema sekarang, bukan cuma sebagian kategori.
//   - Read-only, tidak mengubah skema/data apa pun. Boleh diakses editor
//     ATAU viewer (sama seperti getData/getHistory/getLedger yg lain),
//     tunduk pada checkAnyAccess() yang sudah ada di doGet.
//
// ============================================================

//  CHANGELOG v5.27 (Impor Excel kartu stok - mode MERGE idempotent):
//   - action 'importExcel' (editor saja, lewat gate checkEditorSession_ di doPost). Frontend (js/importexcel.js)
//     membaca "Tools & Spare Part Inventory ....xlsx" lalu mengirim {items, entries}; backend TIDAK pernah
//     menimpa/menghapus data: hanya menambah item yang belum ada di Master_Item dan transaksi yang belum ada
//     di Transaksi_Log. Kunci idempotensi: ID|JENIS|tanggal|qty|(no referensi, khusus MASUK) dihitung sebagai
//     multiset, jadi upload ulang file yang sama menambah 0 baris dan baris kembar yang sah tetap terhitung.
//   - mode 'dry' = pratinjau (tidak menulis apa pun). mode 'commit' = tulis, di bawah ScriptLock; chunk pertama
//     (backup:true) menyalin Transaksi_Log ke sheet cadangan dulu; chunk terakhir (final:true) menghitung ulang saldo.
//   - Timestamp transaksi = tanggal Excel (MASUK 12:00, KELUAR 13:00), bukan waktu impor. Keterangan = 'IMPOR-EXCEL <sheet>'.
//   - Cek stok per-rak TIDAK dijalankan (Excel dianggap sumber kebenaran); Stok_Saldo/Stok_Per_Rak dibangun ulang dari log.
//
/* Versi API backend. Dinaikkan tiap ada perubahan perilaku yang bisa dirasakan client
   ATAU perubahan keamanan (lihat PLAN.md §1.4). Dipakai juga oleh endpoint healthCheck. */
var API_VERSION = 'v5.32';   // v5.32: fallback lokasi -- KELUAR/PINDAH item tanpa rekaman rak validasi saldo total
var API_BUILD   = '2026-11-16.3';   // v5.32.3: kanonisasi rak (varian spasi digabung ke nama terekam) + ketLog PINDAH dibangun setelah kanonisasi
var SHEET_MASTER    = 'Master_Item';
var SHEET_TRANSAKSI = 'Transaksi_Log';
var SHEET_SALDO     = 'Stok_Saldo';
var SHEET_RAK_SALDO = 'Stok_Per_Rak';
var SHEET_KATEGORI  = 'Master_Kategori';
var SHEET_UOM       = 'Master_UOM';
var SHEET_VENDOR    = 'Master_Vendor';
var SHEET_RAK       = 'Master_Rak';
var SHEET_SYNC_ERRORS = 'Sync_Errors'; // v5.12 (fix F-01) - log kegagalan updateSaldo/updateRakSaldo yg dulu hilang di console.log
var SHEET_VIEWER_ACCOUNTS = 'Viewer_Accounts'; // Username | Password | Nama | Aktif

// v5.20 - Modul Aset Sirkulasi (alat yg keluar-pakai-kembali-diasah-pakai lagi,
// bukan barang habis pakai). Lihat desain: "Desain Modul Aset Sirkulasi".
var SHEET_ASET_ITEM = 'Aset_Item'; // jenis alat (mirip Master_Item, tapi utk barang sirkulasi)
var SHEET_ASET_UNIT = 'Aset_Unit'; // satu baris = satu unit fisik alat
var SHEET_ASET_LOG  = 'Aset_Movement_Log'; // satu baris = satu event pergerakan unit (append-only)
// Catatan: "Aset_Kontrol_Asah" (lead time asah per siklus) sengaja TIDAK jadi sheet
// fisik dulu -- akan jadi view terhitung dari Aset_Movement_Log (lihat tahap 5 desain),
// supaya tidak ada data yg bisa desync dari log.

// ============================================================
//  FIX v5.14 (Audit F-06): konstanta indeks kolom, 0-based -- SELALU sesuai
//  urutan array yg dibalikin getValues() ketika range dibaca MULAI DARI KOLOM
//  PALING KIRI sheet ybs (kolom 1). Dipakai menggantikan r[7], row[9], dst yg
//  sebelumnya tersebar ~114 titik tanpa nama, rawan salah baca kalau kolom
//  sheet berubah urutan. Untuk argumen getRange(row, kolom) yg 1-based,
//  pakai COL_X.FIELD + 1.
//  PENTING: kalau suatu getRange() baca range TIDAK mulai dari kolom 1 (mis.
//  cuma 1-2 kolom di tengah sheet), konstanta ini TIDAK langsung berlaku utk
//  index array hasil baca itu -- lihat catatan per fungsi (migrateAddIDCore,
//  generateID, updateItem, archiveItem, findOrphanItemsCore) yg sengaja
//  dibiarkan baca kolom sempit apa adanya, HANYA kolom argumen getRange-nya
//  yg dipetakan ke COL_X.FIELD+1 supaya jelas kolom sheet mana yg dimaksud.
//  TIDAK MENCAKUP migrateToMultiRakSchema()/oldData (skema lama 14 kolom
//  pra-v5.0, fungsi migrasi 1x -- lihat F-08, sengaja dibiarkan apa adanya).
// ============================================================
var COL_MASTER = { NO:0, ID:1, NAMA:2, SPEC:3, USER:4, BC:5, UNIT:6, KATEGORI:7, MIN_STOCK:8, STATUS:9 }; // Master_Item (9 kolom + Status opsional kolom ke-10, PP-02)
var COL_TRX    = { TIMESTAMP:0, ID:1, NAMA:2, SPEC:3, JENIS:4, QTY:5, RAK:6, VENDOR:7, NO_REF:8, SALDO_SEBELUM:9, SALDO_SESUDAH:10, KETERANGAN:11, ADMIN:12 }; // Transaksi_Log (13 kolom)
var COL_SALDO  = { ID:0, NAMA:1, UNIT:2, TOTAL_MASUK:3, TOTAL_KELUAR:4, SALDO_AKHIR:5 }; // Stok_Saldo (6 kolom)
var COL_RAK_SALDO   = { ID:0, RAK:1, QTY:2 }; // Stok_Per_Rak (3 kolom)
var COL_VIEWER_ACC  = { USERNAME:0, PASSWORD:1, NAMA:2, AKTIF:3 }; // Viewer_Accounts (4 kolom)
/* ===== F5-AUTH (2026-09-27, PLAN §14) - unified accounts: satu identitas per orang =====
 * Sheet RDI_Accountsmenggantikan Viewer_Accounts + Editor_Accounts: satu login (username+password)
 * untuk editor DAN viewer, peran dibawa di dalam token yang ditandatangani HMAC.
 * Alasan (bukti L3): jalur kunci tunggal_shared + ALLOW_EDITOR_KEY_FALLBACK=TRUE membuat
 * field `admin` tidak terikat orang & akun nonaktif masih bisa masuk (SEC-05).
 */
var SHEET_ACCOUNTS = 'RDI_Accounts';
var COL_ACC = { USERNAME:0, NAMA:1, PASSWORD:2, ROLE:3, AKTIF:4, PASSWORD_VERSION:5, CATATAN:6 };
var AUTH_TOKEN_TTL_MS = 6*60*60*1000;   // 6 jam = batas maksimum CacheService (21600s)
var MSG_BAD_CREDENTIALS = 'Username atau password salah.';

// v5.20 - kolom modul Aset Sirkulasi
var COL_ASET_ITEM = { NO:0, KODE_ALAT:1, NAMA_ALAT:2, BRAND:3, CUTTING_TOOL:4, MATERIAL:5,
  SPESIFIKASI:6, MESIN_DEFAULT:7, KODE_MESIN_DEFAULT:8, BERAT_KG:9, UOM:10, RAK_PENYIMPANAN:11,
  VENDOR_ASAH_DEFAULT:12, RATA2_PEMAKAIAN_30HARI:13, LEAD_TIME_ASAH_RATARATA:14,
  SAFETY_STOCK:15, REORDER_POINT:16, MIN_STOCK:17 }; // Aset_Item (18 kolom)
var COL_ASET_UNIT = { UNIT_ID:0, KODE_ALAT:1, TANGGAL_MASUK:2, REGRIND_COUNT:3, STATUS_UNIT:4,
  LOKASI_SAAT_INI:5, KODE_MESIN_SAAT_INI:6, LAST_EVENT:7, LAST_CYCLE_ID:8, LAST_UPDATE:9 }; // Aset_Unit (10 kolom)
var COL_ASET_LOG = { TIMESTAMP:0, KODE_ALAT:1, UNIT_ID:2, ID_TRANSAKSI:3, ACTIVITY:4, QTY:5,
  CYCLE_ID:6, COUNTER:7, KODE_MESIN:8, VENDOR:9, PIC:10, KETERANGAN:11 }; // Aset_Movement_Log (12 kolom)

// Status_Unit yang sah (state machine, lihat desain §2)
var ASET_STATUS = { GUDANG:'GUDANG', DIPAKAI:'DIPAKAI', TUMPUL:'TUMPUL', DIASAH:'DIASAH', SCRAP:'SCRAP' };

// Activity yang sah utk recordAsetMovement (state machine, lihat desain §2)
var ASET_ACTIVITY = {
  DIPASANG_KE_MESIN:        'DIPASANG_KE_MESIN',
  KEMBALI_KE_GUDANG_SIAP:   'KEMBALI_KE_GUDANG_SIAP',   // balik dari mesin, MASIH TAJAM
  KEMBALI_KE_GUDANG_TUMPUL: 'KEMBALI_KE_GUDANG_TUMPUL', // balik dari mesin, TUMPUL -> mulai siklus asah baru
  KIRIM_KE_VENDOR_ASAH:     'KIRIM_KE_VENDOR_ASAH',
  SELESAI_DIASAH:           'SELESAI_DIASAH',
  SCRAP_RUSAK:              'SCRAP_RUSAK',              // keluar permanen dari siklus
  KARAT:                    'KARAT'                     // flag saja, tidak ubah status/lokasi
};

// Aturan transisi: validFrom=null berarti "cek khusus" (lihat recordAsetMovement),
// toStatus/toLokasi=null berarti "tidak berubah, biarkan nilai lama".
var ASET_TRANSITION_RULES = {
  DIPASANG_KE_MESIN:        { validFrom:[ASET_STATUS.GUDANG], toStatus:ASET_STATUS.DIPAKAI, toLokasi:'MESIN'  },
  KEMBALI_KE_GUDANG_SIAP:   { validFrom:[ASET_STATUS.DIPAKAI], toStatus:ASET_STATUS.GUDANG,  toLokasi:'GUDANG' },
  KEMBALI_KE_GUDANG_TUMPUL: { validFrom:[ASET_STATUS.DIPAKAI], toStatus:ASET_STATUS.TUMPUL,  toLokasi:'GUDANG' },
  KIRIM_KE_VENDOR_ASAH:     { validFrom:[ASET_STATUS.TUMPUL],  toStatus:ASET_STATUS.DIASAH,  toLokasi:'VENDOR' },
  SELESAI_DIASAH:           { validFrom:[ASET_STATUS.DIASAH],  toStatus:ASET_STATUS.GUDANG,  toLokasi:'GUDANG' },
  SCRAP_RUSAK:              { validFrom:null, toStatus:ASET_STATUS.SCRAP, toLokasi:null }, // null lokasi = biarkan lokasi terakhir
  KARAT:                    { validFrom:null, toStatus:null, toLokasi:null } // flag murni, tidak ubah apa pun selain dicatat di log
};

// ── CORS Helper ──────────────────────────────────────────────
function corsOutput(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// FIX KRITIS: constant-time string compare (hindari timing attack pada secret/token)
function constantTimeEquals_(a, b) {
  a = String(a == null ? '' : a);
  b = String(b == null ? '' : b);
  if (a.length !== b.length) {
    // tetap iterate panjang terpanjang supaya durasi tidak bocor panjang secret
    var len = Math.max(a.length, b.length);
    var dummy = 0;
    for (var i = 0; i < len; i++) {
      dummy |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return false;
  }
  var diff = 0;
  for (var j = 0; j < a.length; j++) {
    diff |= a.charCodeAt(j) ^ b.charCodeAt(j);
  }
  return diff === 0;
}

// FIX TINGGI: safeCell - cegah formula injection saat user text ditulis ke Sheet.
// Nilai yang diawali = + - @ \t \r di-prepend apostrophe agar Sheets memperlakukan sebagai teks.
function safeCell_(value) {
  if (value == null) return value;
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  var s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

// BUG-1 (2026-10-15): normalisasi tanda kutip paksa-teks untuk kolom yang
// sekaligus jadi KUNCI GABUNG antar sheet (RAK, Kode_Alat).
//
// Konteks: safeCell_() menulis "'v" untuk teks berawalan = + - @. Itu
// BERHASIL mencegah formula injection, tapi bentuk yang TERSIMPAN lalu tidak
// lagi sama dengan bentuk yang DICARI oleh findRowIndex() atau pembanding
// string lain.
//
// Untuk kolom teks bebas tidak masalah - tidak ada yang mencarinya. Untuk
// kolom kunci, lookup gagal diam-diam: baris tidak ditemukan, jadi data
// ditulis sebagai baris BARU tiap kali alih-alih diperbarui.
//
// Fungsi ini dipakai di KEDUA sisi (yang searching dan yang disimpan), jadi
// hasilnya sama apa pun keputusan Sheets tentang tanda kutip itu. Tanpa ini
// kode benar secara logika tapi salah secara data.
//
// Dipakai di 3 kelompok tempat: updateRakSaldo (kunci RAK),
// postTransaksi (perbandingan saldo rak), dan modul Aset Sirkulasi (kunci
// Kode_Alat di Aset_Item/Aset_Unit/Aset_Movement_Log).
function textMarkerStrip_(v) {
  var t = (v === null || v === undefined) ? '' : String(v);
  // bisa lebih dari satu tanda kutip kalau safeCell_ sempat jalan dua kali
  while (t.charAt(0) === "'") t = t.slice(1);
  return t;
}

// FIX TINGGI: pesan error generik - jangan bocorkan err.message (bisa memuat path/sheet internals) ke client
//
// KONTRAK `uncertain` (2026-10-13, DBG-02):
//   Error terbagi dua jenis yang konsekuensinya SANGAT BERBEDA di sisi client,
//   dan sebelum ini keduanya dilabeli `status:'error'` yang sama:
//
//   (a) PENOLAKAN DEFINITIF - validasi gagal, stok tidak cukup, item arsip, lock
//       timeout. Tidak ada yang tertulis. Client BOLEH membuang entri outbox.
//
//   (b) KEGAGALAN AMBIGU - exception yang terjadi SETELAH baris/rows sudah ditulis
//       ke sheet. Client TIDAK BOLEH membuang entri: kalau ternyata server sempat
//       commit, membuang antrean = transaksi hilang diam-diam, lalu operator
//       mengulang input = DUPLIKAT di ledger.
//
//   Karena itu pemanggil yang tahu "sudah ditulis atau belum" wajib mengetik
//   uncertain:true. Tanpa flag ini client hanya menebak dari teks pesan - dan
//   menebak di sini berarti data hilang ATAU dobel.
function genericError_(fnName, uncertain) {
  var r = { status: 'error', message: 'Terjadi kesalahan pada ' + fnName + '. Coba lagi atau hubungi admin.' };
  if (uncertain) r.uncertain = true;
  return r;
}

// ============================================================
//  EDITOR KEY - proteksi utk aksi TULIS (v5.5, diperluas v5.6)
//  Semua aksi di doPost (postTransaksi, addItem, updateItem, addMasterValue,
//  adminTool) WAJIB kirim editorKey yang cocok dgn Script Property EDITOR_KEY.
//  Sejak v5.6, doGet JUGA wajib login (editorKey ATAU viewerToken) -- lihat
//  checkAnyAccess() & viewerLogin di bawah.
//
//  CARA SETUP EDITOR (sekali saja, buat kamu sendiri):
//   1. Apps Script editor -> ikon ⚙ Project Settings (kiri) -> Script Properties
//   2. Add script property: key = EDITOR_KEY, value = kata sandi bebas (acak, panjang)
//   3. Di aplikasi (HTML), buka menu Lainnya -> Pengaturan -> isi "Editor Key"
//      dengan value yang sama persis, di PERANGKAT KAMU SENDIRI saja.
//
//  CARA SETUP AKUN VIEWER (buat orang yg cuma boleh lihat):
//   1. Jalankan setupViewerAccountsSheet() sekali dari editor Apps Script.
//   2. Isi username/password per orang di sheet "Viewer_Accounts" yang terbuat.
//   3. Kasih mereka link app biasa (tanpa parameter apapun) -- mereka akan
//      lihat halaman login, masukkan username/password itu, langsung masuk
//      ke mode lihat-saja. TIDAK bisa edit/simpan data.
//
//  Kalau EDITOR_KEY belum diset di Script Properties sama sekali, semua aksi
//  tulis DITOLAK (fail-closed) -- supaya tidak keliru mengira sudah aman
//  padahal belum sempat disetup.
// ============================================================
/* --- rate limit percobaan editor key (BE-02) --- */
function editorKeyRateKey_(editorKey) { try { return 'editor_fail_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(editorKey||''))).substring(0, 20); } catch (e) { return 'editor_fail_len' + String(editorKey||'').length; } }
/* Penghitung GLOBAL: rate limit per-key saja tidak menghentikan brute force dengan kunci ACAK
   (setiap tebakan dapat penghitung sendiri). Total 30 kegagalan/10 menit → semua percobaan
   editor ditolak sementara, apa pun kuncinya. Sukses → reset. */
var EDITOR_RATE_GLOBAL_MAX = 30;
/* FIX BE-02b (2026-09-27, ditemukan saat pre-deploy check): key KOSONG tidak dihitung.
 * Penyebab: sebelumnya SETIAP kegagalan menaikkan penghitung global - termasuk request viewer
 * biasa (editorKey = ''). Karena editorKeyRateBlocked_ hanya dicek saat key tidak kosong,
 * hasilnya 30 request biasa dalam 10 menit -> semua editor terkunci 'Terlalu banyak percobaan
 * akses editor': self-DoS yang bisa dipicu siapa pun yang cuma membuka/mereload app.
 * Aman dikecualikan: key kosong mustahil dicocokkan dengan EDITOR_KEY (constantTimeEquals_
 * dengan string kosong tidak pernah sama dengan key asli), jadi tidak ada nilai brute force
 * yang hilang dengan tidak menghitungnya. */
function editorKeyRateFail_(editorKey) {
  if (!String(editorKey||'')) return 0;
  try { var c = CacheService.getScriptCache(); var k = editorKeyRateKey_(editorKey); var n = parseInt(c.get(k)||'0',10)+1; c.put(k, String(n), 600); var g = 'editor_fail_global'; var gn = parseInt(c.get(g)||'0',10)+1; c.put(g, String(gn), 600); return n; } catch (e) { return 0; }
}
function editorKeyRateBlocked_(editorKey) { try { var c = CacheService.getScriptCache(); if (parseInt(c.get('editor_fail_global')||'0',10) >= EDITOR_RATE_GLOBAL_MAX) return true; return parseInt(c.get(editorKeyRateKey_(editorKey))||'0',10) >= 10; } catch (e) { return false; } }
function editorKeyRateReset_(editorKey) { try { var c = CacheService.getScriptCache(); c.remove(editorKeyRateKey_(editorKey)); c.remove('editor_fail_global'); } catch (e) {} }
/* --- akhir rate limit editor key --- */
/* BE-04: potong baris sisa tanpa pernah mengosongkan sheet */
function truncateSheetRows_(sh, lastRowNeeded) { try { var extra = sh.getLastRow() - lastRowNeeded; if (extra > 0) { if (typeof sh.deleteRows === 'function') { sh.deleteRows(lastRowNeeded, extra); } else { sh.getRange(lastRowNeeded, 1, extra, sh.getLastColumn()).clearContent(); } } } catch (e) { /* truncate non-kritis: angka tetap benar, hanya baris sisa */ } }
/* --- akhir BE-04 --- */
function getEditorKey() {
  return PropertiesService.getScriptProperties().getProperty('EDITOR_KEY') || '';
}

// FIX v5.13 (Audit F-03): dulu SATU-SATUNYA cara membuktikan diri sbg editor adalah
// EDITOR_KEY yang dibagikan ke semua orang -- artinya field "admin" di setiap transaksi
// (params.admin / body.admin) HANYA string bebas yang dikirim client apa adanya, TIDAK
// pernah diverifikasi server. Siapa saja yang tahu EDITOR_KEY bisa mengaku jadi siapa saja.

// ── Token sesi VIEWER (bukan JWT/OAuth Google -- HMAC token buatan sendiri) ──
// Format: base64url(username|nama|expiryMillis) + '.' + base64url(HMAC-SHA256 dari bagian depan)
function getViewerSecret() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('VIEWER_TOKEN_SECRET');
  if (!s) {
    s = Utilities.getUuid() + '-' + Utilities.getUuid(); // auto-generate sekali, simpan permanen
    props.setProperty('VIEWER_TOKEN_SECRET', s);
  }
  return s;
}
function makeViewerToken(username, nama, pv) {
  // FIX: TTL 6 jam - batas maks CacheService (21600s). Sebelumnya 12 jam, denylist
  // logout hanya bertahan 6 jam → token curi bisa hidup lagi sisa 6 jam setelah logout.
  var expiry = Date.now() + 6*60*60*1000;
  var jti = Utilities.getUuid(); // unique token id utk denylist/revoke
  var pvStr = (pv == null || pv === '') ? '' : String(pv);
  var payloadB64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(username+'|'+nama+'|'+expiry+'|'+jti+'|'+pvStr).getBytes());
  var sigB64 = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payloadB64, getViewerSecret()));
  return payloadB64 + '.' + sigB64;
}
// FIX HIGH: fingerprint singkat dari hash password - berubah ⇒ sesi lama harus mati
// (dipakai saat kolom passwordVersion di sheet belum ada).
function passwordPv_(stored) {
  try {
    if (!stored) return '';
    var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'pv:' + String(stored), Utilities.Charset.UTF_8);
    var hex = '';
    for (var i = 0; i < digest.length; i++) {
      var b = digest[i] < 0 ? digest[i] + 256 : digest[i];
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
    return hex.slice(0, 16);
  } catch(e) { return ''; }
}
// FIX HIGH: endpoint logout/revoke - tulis jti ke denylist cache (TTL = sisa umur token,
// maks 6 jam / batas CacheService). Tanpa ini, logout di frontend hanya membersihkan
// sessionStorage dan token curi tetap valid di server sampai expired.
function apiViewerLogout(body) {
  try {
    var token = String(body && body.viewerToken || '');
    if (!token) return { status:'ok' };
    var parts = token.split('.');
    if (parts.length !== 2) return { status:'ok' };
    var expectedSig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], getViewerSecret()));
    if (!constantTimeEquals_(parts[1], expectedSig)) return { status:'ok' }; // token palsu → tidak perlu denylist
    var payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
    var bits = payload.split('|');
    var expiry = parseInt(bits[2], 10);
    var jti = bits[3] || '';
    if (!jti) return { status:'ok' };
    var ttlSec = Math.max(1, Math.min(6*60*60, Math.floor((expiry - Date.now()) / 1000)));
    try { CacheService.getScriptCache().put('token_deny_' + jti, '1', ttlSec); } catch(e) {}
    return { status:'ok' };
  } catch(e) { return { status:'ok' }; }
}
// Cek akses utk doGet -- lolos kalau editorKey ATAU viewerToken valid.
/* F5-AUTH: akses baca = token valid (editor ATAU viewer, peran dari token). Kunci tunggal
 * hanya break-glass dan harus ALLOW_LEGACY_SINGLE_KEY=TRUE. Token editor sengaja boleh
 * datang di field editorKey supaya transport klien tidak perlu dibongkar. */
function checkAnyAccess(params) {
  params = params || {};
  var raw = String(params.editorKey || params.authToken || params.viewerToken || '');
  if (raw.indexOf('.') > 0) {
    var v = verifyAuthToken_(raw);
    if (v.ok) return { ok:true, role: v.role, nama: v.nama || '', username: v.username || '' };
  }
  if (legacySingleKeyEnabled_()) {
    var legacy = checkLegacySingleKey_(raw);
    if (legacy.ok) return { ok:true, role:'editor', nama:'' };
  }
  return { ok:false, message:'Sesi belum login atau sudah habis. Silakan login ulang.' };
}
// FIX TINGGI: rate-limit login viewer - 5 gagal / username / 15 menit
function rateLimitViewerLogin_(username) {
  var cache = CacheService.getScriptCache();
  var key = 'login_fail_' + String(username||'').toLowerCase();
  var fails = parseInt(cache.get(key)||'0', 10);
  if (fails >= 5) return { ok:false, message:'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' };
  return { ok:true };
}
function recordViewerLoginFail_(username) {
  try {
    var cache = CacheService.getScriptCache();
    var key = 'login_fail_' + String(username||'').toLowerCase();
    var fails = parseInt(cache.get(key)||'0', 10) + 1;
    var ttl = fails >= 5 ? 900 : 300; // window 5 menit, lock 15 menit setelah 5 gagal
    cache.put(key, String(fails), ttl);
  } catch(e) {}
}
function clearViewerLoginFail_(username) {
  try { CacheService.getScriptCache().remove('login_fail_' + String(username||'').toLowerCase()); } catch(e) {}
}
/* FIX SEC-05 (2026-10-13): rate limit login dulunya HANYA per-username (5 gagal/15 menit).
   Verifikasi password menjalankan KDF 5.000 iterasi Utilities.computeDigest yang
   masing-masingnya adalah jembatan ke server Apps Script, jadi setiap percobaan login -
   sukses maupun gagal, username ada atau tidak - membakar kuota eksekusi yang sama.
   Dengan limiter per-username saja, penyerang cukup forgiven N username berbeda untuk
   menjalankan N x 4 percobaan tanpa pernah menyentuh pembatas mana pun. Itu self-DoS:
   kuota harian dipakai habis dan login operator yang sah ikut gagal.
   Fix: satu ember GLOBAL yang menghitung SELURUH percobaan login dalam window 10 menit,
   dicek SEBELUM KDF dijalankan (bukan sesudah). Nilai default 60 memberi ruang ~3x untuk
   shift change gudang; bisa diubah lewat Script Property LOGIN_RATE_GLOBAL_MAX.
   Catatan jujur: biaya "~0,68 ms per iterasi" adalah angka dari komentar kode (diukur di
   produksi saat setupAccount 2026-09-27), BUKAN benchmark ulang saya - jadi angka "~3,4 dtk
   per percobaan"pun turunan, bukan hasil ukur saya sendiri. Yang diukur langsung oleh fix
   ini hanyalah: tidak ada lagi jalur tanpa pembatas. */
var LOGIN_RATE_GLOBAL_MAX_DEFAULT = 60;
var LOGIN_RATE_GLOBAL_WINDOW_SEC = 600;
function loginRateGlobalMax_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty('LOGIN_RATE_GLOBAL_MAX');
    var n = parseInt(raw || '', 10);
    return isFinite(n) && n > 0 ? n : LOGIN_RATE_GLOBAL_MAX_DEFAULT;
  } catch (e) { return LOGIN_RATE_GLOBAL_MAX_DEFAULT; }
}
/* Cek + naikkan satu ember global. WAJIB dipanggil sebelum KDF apa pun.
   Mengembalikan {ok:false,...} kalau sudah melewati plafon. */
function loginRateGlobal_() {
  try {
    var cache = CacheService.getScriptCache();
    var key = 'login_attempt_global';
    var n = parseInt(cache.get(key) || '0', 10);
    if (n >= loginRateGlobalMax_()) {
      return { ok:false, message:'Server sedang dipakai banyak percobaan login. Coba lagi dalam 10 menit.' };
    }
    cache.put(key, String(n + 1), LOGIN_RATE_GLOBAL_WINDOW_SEC);
    return { ok:true };
  } catch (e) { return { ok:true }; }  // limiter tidak boleh mematikan login
}
// FIX TINGGI: KDF dengan iterasi (format salt$iterations$hash), backward-compat format lama salt$hash
/* PENTING - jangan menaikkan angka ini tanpa mengukur dulu.
 * Utilities.computeDigest() dipanggil satu kali per iterasi dan itu JEMBATAN ke
 * server Apps Script, jadi biaya terukur ~0,68 ms per iterasi di produksi
 * (setupAccount 27/09/2026: 7:47:07 -> 7:48:15 = 68 detik untuk 1x hashing).
 * 100.000 iterasi = ~68 detik per verifikasi password -> login tidak bisa dipakai.
 * Yang dilindungi iterasi adalah offline cracking atas hash yang bocor, bukan
 * serangan online (itu ditangani rate limiter). 5.000 masih 5.000x single-hash.
 * Jumlah iterasi tersimpan di dalam hash, jadi hanya berlaku untuk hash baru. */
var KDF_ITERATIONS_ = 5000;
function hashPasswordHex_(password, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + password);
  return bytes.map(function(b){ return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}
function hashPasswordIterated_(password, salt, iterations) {
  var h = hashPasswordHex_(password, salt);
  for (var i=1; i<iterations; i++) {
    h = hashPasswordHex_(h, salt);
  }
  return h;
}
function makeSaltedPasswordHash_(password) {
  var salt = Utilities.getUuid();
  return salt + '$' + KDF_ITERATIONS_ + '$' + hashPasswordIterated_(password, salt, KDF_ITERATIONS_);
}
function isPasswordHashFormat_(stored) {
  var parts = String(stored||'').split('$');
  if (parts.length === 3 && /^\d+$/.test(parts[1]) && parts[2].length === 64) return true; // salt$iter$hash
  return parts.length === 2 && parts[1].length === 64; // legacy salt$64-hex-char SHA-256
}
function verifyPasswordHash_(password, stored) {
  var parts = String(stored).split('$');
  if (parts.length === 3) {
    var iters = parseInt(parts[1], 10) || 1;
    return constantTimeEquals_(hashPasswordIterated_(password, parts[0], iters), parts[2]);
  }
  // legacy 2-part: single SHA-256
  return constantTimeEquals_(hashPasswordHex_(password, parts[0]), parts[1]);
}
// FIX v5.13 (Audit F-02): kolom Password di Viewer_Accounts dulu PLAINTEXT -- siapa saja
// yang buka sheet (atau lihat riwayat versi Sheets) langsung lihat password asli semua
// viewer. Sekarang password disimpan dalam format hash "salt$iterations$hash" (SHA-256 + salt
// unik per akun, iterasi 100k utk KDF yang lebih kuat dari single-hash).
// Format lama "salt$hash" (1 iterasi) tetap diverifikasi utk migrasi transparan.
// MIGRASI OTOMATIS & transparan: akun lama yang passwordnya masih plaintext tetap bisa login
// SEKALI TERAKHIR dgn password lama itu, dan begitu cocok langsung ditulis ulang ke
// sheet dalam bentuk hash -- tidak perlu admin migrasi manual satu-satu.

/* ============================================================
 *  F5-AUTH - fungsi inti unified accounts
 * ============================================================ */
function parseAktif_(v) {
  if (v === true) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
  return s === 'TRUE' || s === 'YA' || s === '1' || s === 'AKTIF';
}
/* ============================================================
 *  BE-03 - AUDIT LOG
 * ============================================================ */
var SHEET_AUDIT_LOG = 'Audit_Log';
var AUDIT_MAX_ROWS = 5000;   // batas baris; yang paling lama dipotong
/* Kunci yang TIDAK BOLEH masuk audit log, apa pun nilainya. */
var AUDIT_FORBIDDEN_KEYS = ['password','newpassword','pass','pin','editorkey','token','viewertoken','authtoken','secret','hash','passwordhash','x-editor-key','x-viewer-token'];
function auditValue_(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return null;   // jangan stringify objek (bisa besar/berbahaya)
  var out = safeCell_(v);
  var str = String(out === null || out === undefined ? '' : out).replace(/[\r\n\t]+/g, ' ').trim();
  if (str.length > 120) str = str.slice(0, 120) + String.fromCharCode(8230);
  return str;
}
/* Ringkasan per aksi: hanya field yang relevan, SELALU dipotong & di-escape. */
function auditSummary_(action, body) {
  body = body || {};
  var parts = [];
  function add(k, v) {
    if (AUDIT_FORBIDDEN_KEYS.indexOf(String(k).toLowerCase()) >= 0) return;   // jangan pernah log rahasia
    var val = auditValue_(v);
    if (val === null || val === '') return;
    parts.push(k + '=' + val);
  }
  if (action === 'postTransaksi') { add('itemId', body.itemId || body.id); add('jenis', body.jenis); add('qty', body.qty); add('rak', body.rak); add('rakAsal', body.rakAsal); add('vendor', body.vendor); add('requestId', body.requestId); }
  else if (action === 'addItem' || action === 'updateItem' || action === 'archiveItem') { add('id', body.id); add('nama', body.nama); }
  else if (action === 'addMasterValue') { add('field', body.type || body.field); add('value', body.value); }
  else if (action === 'importExcel') { add('mode', body.mode); add('items', Array.isArray(body.items) ? body.items.length : 0); add('entries', Array.isArray(body.entries) ? body.entries.length : 0); }
  else if (String(action).indexOf('addAset') === 0) { add('kode', body.kodeAlat || body.kode); add('nama', body.namaAlat || body.nama); }
  else { add('id', body.id); }
  return parts.length ? parts.join(' ') : '-';
}
function ensureAuditSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_AUDIT_LOG);
  if (!sh) {
    sh = ss.insertSheet(SHEET_AUDIT_LOG);
    sh.getRange(1,1,1,7).setValues([['Timestamp','Username','Nama','Role','Aksi','Ringkasan','Hasil']])
      .setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1,7,170);
  }
  return sh;
}
/* Potong baris paling lama supaya sheet tidak tumbuh tanpa batas. */
function trimAuditSheet_(sh) {
  try {
    var last = sh.getLastRow();
    var excess = last - AUDIT_MAX_ROWS;
    if (excess > 0) {
      if (typeof sh.deleteRows === 'function') sh.deleteRows(1, excess + 1);
      else sh.getRange(1, 1, excess + 1, 7).clearContents();
    }
  } catch (e) {}
}
/* API audit. SELALU mengembalikan true/false, TIDAK PERNAH melempar exception:
 * kegagalan menulis log tidak boleh jeopardize data bisnis. */
function logAudit_(actor, action, body, hasil) {
  try {
    actor = actor || {};
    var sh = ensureAuditSheet_();
    var row = [
      new Date(),
      auditValue_(actor.username || actor.user || '-'),
      auditValue_(actor.nama || '-'),
      auditValue_(actor.role || '-'),
      auditValue_(action || '-'),
      auditSummary_(action, body),
      auditValue_(hasil || 'ok')
    ];
    sh.getRange(sh.getLastRow() + 1, 1, 1, 7).setValues([row]);
    trimAuditSheet_(sh);
    return true;
  } catch (e) {
    try { console.error('logAudit_ gagal (diabaikan): ' + (e && e.message ? e.message : e)); } catch (e2) {}
    return false;
  }
}
function ensureAccountsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ACCOUNTS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_ACCOUNTS);
    sh.getRange(1,1,1,7).setValues([['Username','Nama','PasswordHash','Role','Aktif','PasswordVersion','Catatan']])
      .setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1,7,150);
  }
  return sh;
}
/* FAIL-CLOSED: sheet hilang atau kosong = TIDAK ADA akun. Tidak pernah otomatis jatuh ke
 * kunci tunggal legacy - itu hanya boleh hidup lewat ALLOW_LEGACY_SINGLE_KEY=TRUE. */
function getAccountsSheet_() {
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACCOUNTS);
    return (sh && sh.getLastRow() >= 2) ? sh : null;
  } catch(e) { return null; }
}
function findAccount_(username) {
  var sh = getAccountsSheet_();
  if (!sh) return null;
  var want = String(username||'').trim().toLowerCase();
  if (!want) return null;
  var rows = sh.getRange(2,1,sh.getLastRow()-1,7).getValues();
  for (var i=0;i<rows.length;i++) {
    var u = String(rows[i][COL_ACC.USERNAME]||'').trim();
    if (u.toLowerCase() !== want) continue;
    var pvRaw = rows[i][COL_ACC.PASSWORD_VERSION];
    var roleRaw = String(rows[i][COL_ACC.ROLE]||'viewer').trim().toLowerCase();
    return {
      username: u,
      nama: String(rows[i][COL_ACC.NAMA]||'').trim() || u,
      hash: String(rows[i][COL_ACC.PASSWORD]||''),
      role: roleRaw === 'editor' ? 'editor' : 'viewer',
      aktif: parseAktif_(rows[i][COL_ACC.AKTIF]),
      pv: (pvRaw === '' || pvRaw === null || pvRaw === undefined) ? null : String(pvRaw)
    };
  }
  return null;
}
/* Password policy: minimal 10 karakter + 3 kelas karakter. Blade ini ada supaya supaya kejadian
 * "EDITOR_KEY = WH1234" (entropy rendah, mudah ditebak) tidak bisa terulang. */
function validatePasswordStrength_(pw) {
  var s = String(pw || '');
  if (s.length < 10) return false;
  var classes = 0;
  if (/[a-z]/.test(s)) classes++;
  if (/[A-Z]/.test(s)) classes++;
  if (/[0-9]/.test(s)) classes++;
  if (/[^A-Za-z0-9]/.test(s)) classes++;
  if (classes < 3) return false;
  if (/^(.)\1+$/.test(s)) return false;
  if (/^(0123456789|123456789|abcdefghij|qwertyuiop|password)/i.test(s)) return false;
  return true;
}
/* Hash dummy: supaya waktu respons login sama untuk "user tidak ada" dan "password salah",
 * sehingga daftar username valid tidak bisa ditebak dari perbedaan kecepatan. */
var DUMMY_HASH_CACHE_ = '';
function dummyHash_() {
  if (!DUMMY_HASH_CACHE_) DUMMY_HASH_CACHE_ = makeSaltedPasswordHash_('dummy-constant-time-padding');
  return DUMMY_HASH_CACHE_;
}
/* Payload token: username|nama|expiry|jti|pv|role - 5 field pertama identik format lama
 * sehingga token viewer yang sudah berlaku tetap bisa diverifikasi (backward compatible). */
function makeAuthToken_(username, nama, pv, role) {
  var expiry = Date.now() + AUTH_TOKEN_TTL_MS;
  var jti = Utilities.getUuid();
  var pvStr = (pv == null || pv === '') ? '' : String(pv);
  var roleStr = (role === 'editor') ? 'editor' : 'viewer';
  var payload = username + '|' + nama + '|' + expiry + '|' + jti + '|' + pvStr + '|' + roleStr;
  var payloadB64 = Utilities.base64EncodeWebSafe(Utilities.newBlob(payload).getBytes());
  var sigB64 = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payloadB64, getViewerSecret()));
  return { token: payloadB64 + '.' + sigB64, jti: jti, expiry: expiry };
}
function verifyAuthToken_(token) {
  try {
    var parts = String(token||'').split('.');
    if (parts.length !== 2) return { ok:false };
    var expectedSig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], getViewerSecret()));
    if (!constantTimeEquals_(parts[1], expectedSig)) return { ok:false };
    var payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
    var bits = payload.split('|');
    var expiry = parseInt(bits[2], 10);
    if (!expiry || Date.now() > expiry) return { ok:false, expired:true };
    var username = bits[0];
    var nama = bits[1];
    var jti = bits[3] || '';
    var role = (bits[5] === 'editor') ? 'editor' : 'viewer';  // token lama tanpa role -> viewer
    if (jti) {
      if (CacheService.getScriptCache().get('token_deny_' + jti)) return { ok:false, revoked:true };
    }
    var acc = findAccount_(username);
    if (!acc) return { ok:false, revoked:true };        // akun hilang -> cabut
    if (!acc.aktif) return { ok:false, revoked:true };   // Akif=FALSE benar-benar berlaku
    if (role === 'editor' && acc.role !== 'editor') return { ok:false, revoked:true }; // jangan naik peran
    var tokenPv = bits[4] || '';
    var expectedPv = (acc.pv != null && acc.pv !== '') ? acc.pv : passwordPv_(acc.hash);
    if (tokenPv && String(tokenPv) !== String(expectedPv)) return { ok:false, revoked:true };
    if (!tokenPv && expectedPv) return { ok:false, revoked:true }; // token tanpa pv -> paksa login ulang
    return { ok:true, username:username, nama: acc.nama || nama, role: role };
  } catch(e) { return { ok:false }; }
}
/* Alias kompatibilitas. FIX DBG-06 (2026-10-13): sebelumnya file ini punya DUA definisi
   verifyViewerToken - yang kedua (alias ke verifyAuthToken_) menimpa yang pertama sehingga
   ~76 baris logika verifikasi (denylist jti, re-read Viewer_Accounts, passwordVersion)
   diam-diam tidak pernah berjalan. Definisikan yang mati SUDAH DIHAPUS.
   Catatan: tidak ada call site verifyViewerToken di seluruh file - alias ini dipertahankan
   hanya sebagai jaring bila ada pemanggil eksternal. */
function verifyViewerToken(token) { return verifyAuthToken_(token); }
/* --- gate kunci tunggal: BREAK-GLASS, default MATI --- */
/* Apakah ada akun editor di RDI_Accounts? Dipakai untuk transisi (lihat catatan di
 * legacySingleKeyEnabled_). Error saat membaca sheet -> dianggap ADA (fail-closed). */
function hasEditorAccount_() {
  try {
    var sh = getAccountsSheet_();
    if (!sh) return true;   // tidak bisa dipastikan -> perlakukan sebagai ada (fail-closed)
    var rows = sh.getRange(2,1,sh.getLastRow()-1,5).getValues(); // s/d kolom Role(4) & Aktif(5)
    for (var i=0;i<rows.length;i++) {
      var role = String(rows[i][COL_ACC.ROLE]||'').trim().toLowerCase();
      var aktif = parseAktif_(rows[i][COL_ACC.AKTIF]);
      if (role === 'editor' && aktif) return true;
    }
    return false;
  } catch(e) { return true; }
}
function legacySingleKeyEnabled_() {
  try {
    var p = String(PropertiesService.getScriptProperties().getProperty('ALLOW_LEGACY_SINGLE_KEY') || '').toUpperCase();
    if (p === 'TRUE') return true;    // break-glass eksplisit (sadar risiko)
    if (p === 'FALSE') return false;   // Doppler eksplisit
    /* TRANSISI (F5-AUTH): belum ada akun editor -> kunci lama tetap dipakai supaya
     * user tidak terkunci-lockout begitu kode baru dideploy. Begitu akun editor pertama
     * dibuat, jalur ini MATI OTOMATIS (self-arming) tanpa perlu mengubah property.
     * Tidak ada eksposur baru: sebelum deploy, kunci itu juga yang berlaku. */
    return !hasEditorAccount_();
  } catch(e) { return false; }   // fail-closed
}
function checkLegacySingleKey_(raw) {
  var key = String(raw||'');
  if (!key) return { ok:false, message:'Kunci editor tidak diberikan.' };
  if (editorKeyRateBlocked_(key)) return { ok:false, message:'Terlalu banyak percobaan akses editor. Tunggu 10 menit lalu coba lagi.' };
  var required = getEditorKey();
  if (!required) return { ok:false, message:'EDITOR_KEY belum diset di Script Properties.' };
  if (!constantTimeEquals_(key, required)) {
    editorKeyRateFail_(key);
    return { ok:false, message:'Akses ditolak.' };
  }
  editorKeyRateReset_(key);
  return { ok:true, role:'editor', nama:'', username:'' };  // break-glass: identitas tidak diketahui
}
/* Satu-satunya gate untuk SEMUA action tulis. */
function checkEditorSession_(params) {
  params = params || {};
  var raw = String(params.editorKey || params.authToken || params.viewerToken || '');
  if (raw.indexOf('.') > 0) {   // bentuk token (bukan kunci mentah)
    var v = verifyAuthToken_(raw);
    if (v.ok && v.role === 'editor') return { ok:true, role:'editor', nama: v.nama || '', username: v.username || '' };
    if (v.ok) return { ok:false, message:'Akun ini tidak punya hak edit. Hubungi admin.' };
    // FIX SEC-02 (2026-10-13): cabang ini DULU return tanpa pernah menyentuh rate limiter
    // (editorKeyRateBlocked_/editorKeyRateFail_). Karena slot kredensial yang sama juga
    // menerima kunci mentah, cukup menempel satu karakter '.' pada setiap tebakan untuk
    // membuat semua tebakan masuk ke sini - kunci tunggal jadi bisa di-brute-force
    // tanpa jejak percobaan. Sekarang token invalid tetap DIHITUNG sebagai percobaan gagal.
    noteFailedCredential_(raw);
    return { ok:false, message:'Sesi edit tidak valid atau sudah habis. Silakan login ulang.' };
  }
  if (!legacySingleKeyEnabled_()) return { ok:false, message:'Akses edit lewat kunci tunggal dinonaktifkan. Silakan login sebagai editor.' };
  return checkLegacySingleKey_(raw);
}
/* Catat satu percobaan kredensial gagal ke rate limiter.
   Hanya berlaku bila jalur kunci tunggal masih hidup - kalau tidak, tidak ada yang perlu
   dilacak dan tidak ada side effect. Sengaja helper terpisah (bukan checkLegacySingleKey_)
   supaya TIDAK ikut membandingkan kredensial ini dengan EDITOR_KEY. */
function noteFailedCredential_(raw) {
  if (!legacySingleKeyEnabled_()) return;
  try { editorKeyRateFail_(String(raw || '')); } catch (e) {}
}
/* --- API login / logout --- */
function apiLogin(body) {
  try {
    var uname = String(body && body.username || '').trim();
    var pw = String(body && body.password || '');
    if (!uname || !pw) return { status:'error', message:'Username dan password wajib diisi.' };
    // FIX SEC-05: pembatas global diperiksa SEBELUM KDF, jadi percobaan yang sudah
    // melewati plafon tidak lagi membakar iterasi computeDigest sama sekali.
    var rlGlobal = loginRateGlobal_();
    if (!rlGlobal.ok) return { status:'error', message: rlGlobal.message };
    var rl = rateLimitViewerLogin_(uname);
    if (!rl.ok) return { status:'error', message: rl.message };
    /* Auto-migrasi (F5-AUTH): kalau sheet unified belum pernah diisi, migrasikan viewer
     * lama SEKALI di sini. Tanpa ini, deploy F5-AUTH akan langsung lockout semua viewer
     * yang ada. Idempotent, dan hash disalin byte-identik -> password lama tetap berlaku. */
    if (!getAccountsSheet_()) {
      try { migrateToUnifiedAccounts_(); } catch(e) { /* gagal migrasi = login gagal di bawah */ }
    }
    var acc = findAccount_(uname);
    var ok = false;
    if (acc && acc.aktif && acc.hash) {
      if (String(acc.hash) === 'GANTI-PASSWORD-INI' || (isPasswordHashFormat_(acc.hash) && verifyPasswordHash_('GANTI-PASSWORD-INI', acc.hash))) {
        return { status:'error', message:'Password akun ini masih default. Hubungi admin untuk menggantinya.' };
      }
      ok = verifyPasswordHash_(pw, acc.hash);
    } else {
      verifyPasswordHash_(pw, dummyHash_());   // biaya konstan, jangan bocorkan username valid
    }
    if (!ok || !acc || !acc.aktif) {
      recordViewerLoginFail_(uname);
      logAudit_({ username: uname, nama: '-', role: '-' }, 'login', {}, 'gagal');
      return { status:'error', message: MSG_BAD_CREDENTIALS };
    }
    clearViewerLoginFail_(uname);
    var pv = (acc.pv != null && acc.pv !== '') ? acc.pv : passwordPv_(acc.hash);
    var t = makeAuthToken_(acc.username, acc.nama, pv, acc.role);
    logAudit_(acc, 'login', {}, 'ok');
    return { status:'ok', token: t.token, role: acc.role, nama: acc.nama, username: acc.username, expiresAt: t.expiry };
  } catch(e) {
    return { status:'error', message:'Gagal memproses login (server sibuk). Coba lagi sebentar.' };
  }
}
function apiLogout(body) {
  try {
    try { var _t0 = body && (body.token || body.viewerToken); if (_t0) logAudit_({ username: '-', nama: '-', role: '-' }, 'logout', {}, 'ok'); } catch (e) {}
    var token = String(body && (body.token || body.viewerToken) || '');
    if (!token) return { status:'ok' };
    var parts = token.split('.');
    if (parts.length !== 2) return { status:'ok' };
    var expectedSig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], getViewerSecret()));
    if (!constantTimeEquals_(parts[1], expectedSig)) return { status:'ok' };
    var payload = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString();
    var bits = payload.split('|');
    var expiry = parseInt(bits[2], 10);
    var jti = bits[3] || '';
    if (!jti) return { status:'ok' };
    var ttlSec = Math.max(1, Math.min(6*60*60, Math.floor((expiry - Date.now()) / 1000)));
    try { CacheService.getScriptCache().put('token_deny_' + jti, '1', ttlSec); } catch(e) {}
    return { status:'ok' };
  } catch(e) { return { status:'ok' }; }
}
/* --- kelola akun (HANYA dari editor Apps Script, TIDAK pernah diekspos lewat doPost) --- */
function createAccount_(username, nama, password, role, catatan) {
  var u = String(username||'').trim();
  var n = String(nama||'').trim() || u;
  var r = (String(role||'viewer').trim().toLowerCase() === 'editor') ? 'editor' : 'viewer';
  if (!u) throw new Error('Username wajib diisi.');
  if (!validatePasswordStrength_(password)) throw new Error('Password terlalu lemah: minimal 10 karakter dan 3 jenis karakter (huruf besar/kecil/angka/simbol).');
  var sh = ensureAccountsSheet_();
  var hash = makeSaltedPasswordHash_(String(password));
  var pv = String(Date.now());
  var row = [u, n, hash, r, true, pv, String(catatan||'')];
  // FIX 2026-09-27: getLastRow()=1 (sheet baru, header saja) -> getLastRow()-1=0
  // dan getRange(...0...) melempar di Apps Script asli. Math.max(0,..) justru
  // menyebabkannya. Jadi: baca hanya kalau ada minimal 1 baris data.
  var lastRowAcc = sh.getLastRow();
  var rows = lastRowAcc >= 2 ? sh.getRange(2,1,lastRowAcc-1,1).getValues() : [];
  for (var i=0;i<rows.length;i++) {
    if (String(rows[i][0]||'').trim().toLowerCase() === u.toLowerCase()) {
      sh.getRange(i+2,1,1,7).setValues([row]);
      return { ok:true, updated:true, username:u, role:r };
    }
  }
  sh.getRange(sh.getLastRow()+1,1,1,7).setValues([row]);
  return { ok:true, created:true, username:u, role:r };
}
/* Migrasi Viewer_Accounts -> RDI_Accounts. Hash disalin BYTE-IDENTIK supaya password lama
 * tetap berlaku tanpa reset, dan token yang sudah terbit tetap valid. Idempotent. */
function migrateToUnifiedAccounts_() {
  var sh = ensureAccountsSheet_();
  var out = { migrated:0, skipped:0, total:0, source:0 };
  var src = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_VIEWER_ACCOUNTS);
  if (!src || src.getLastRow() < 2) {
    out.total = Math.max(0, sh.getLastRow()-1);
    return out;
  }
  var w = Math.min(5, Math.max(4, src.getLastColumn()));
  var rows = src.getRange(2,1,src.getLastRow()-1,w).getValues();
  out.source = rows.length;
  for (var i=0;i<rows.length;i++) {
    var u = String(rows[i][0]||'').trim();
    if (!u) continue;
    if (findAccount_(u)) { out.skipped++; continue; }
    var pw = String(rows[i][1]||'');
    var nama = String(rows[i][2]||'').trim() || u;
    var aktif = parseAktif_(rows[i][3]);
    var pvCell = rows[i][4];
    var pv = (pvCell === '' || pvCell === null || pvCell === undefined) ? null : String(pvCell);
    var hash = (pw && isPasswordHashFormat_(pw)) ? pw : makeSaltedPasswordHash_(pw);
    sh.getRange(sh.getLastRow()+1,1,1,7).setValues([[u, nama, hash, 'viewer', aktif, pv==null?passwordPv_(hash):pv, 'migrasi dari Viewer_Accounts']]);
    out.migrated++;
  }
  out.total = Math.max(0, sh.getLastRow()-1);
  return out;
}
/* Run SEKALI dari editor Apps Script: buat sheet + migrasi viewer lama. */
function setupUnifiedAuth() {
  var sh = ensureAccountsSheet_();
  var mig = migrateToUnifiedAccounts_();
  var msg = "Sheet " + SHEET_ACCOUNTS + " siap.\n" +
    'Migrasi: ' + mig.migrated + ' viewer baru, ' + mig.skipped + ' sudah ada. Total akun: ' + mig.total + '.\n\n' +
    'LANJUT - jangan panggil createAccount_ langsung (butuh 5 argumen, tidak bisa dari tombol Run):\n' +
    '  1. Project Settings > Script Properties > tambah TEMP_EDITOR_PW = <password>\n' +
    '  2. Pilih fungsi setupEditorAccount di dropdown, lalu Run.\n\n' +
    'PENTING: jangan jalankan createAccount_ sebelum setupUnifiedAuth ini. createAccount_' +
    'membuat dan mengisi sheet RDI_Accounts, sedangkan migrasi viewer lama hanya jalan' +
    'otomatis saat sheet itu masih kosong. Kalau createAccount_ jalan lebih dulu, viewer' +
    'lama di Viewer_Accounts tidak ikut termigrasi dan jadi terkunci.\n\n' +
    'Lalu set Script Property ALLOW_LEGACY_SINGLE_KEY = FALSE (atau kosongkan).';
  try { SpreadsheetApp.getUi().alert(msg); } catch(e) { Logger.log(msg); }
  return mig;
}
/* ===== SETUP AKUN EDITOR PERTAMA (27/09/2026) =====
 * F5-AUTH mematikan shared key, jadi tanpa akun editor aplikasi produksi read-only.
 * Fungsi ini adalah kunci bootstrap: dipanggil dari editor Apps Script untuk membuat
 * akun editor Wahyu. Password TIDAK PERNAH ada di dalam kode ini.
 *
 * CARA PAKAI:
 *   1. Project Settings > Script Properties > tambah TEMP_EDITOR_PW = <password>
 *      (opsional: TEMP_EDITOR_FORCE=TRUE hanya bila memang ingin MENIMPA akun editor
 *       yang sudah ada, mis. karena lupa password)
 *   2. Pilih fungsi setupEditorAccount di dropdown, klik Run
 *   3. Execution log harus berisi {"ok":true,"created":true,"username":"wahyu",...}
 *   4. Tidak perlu menghapus property manual - fungsi ini sudah membersihkannya
 *
 * Catatan: jangan dihapus dari kode. Ini satu-satunya cara bootstrap akun editor
 * tanpa menaruh password di source code, dan tidak bisa dipanggil tanpa Script
 * Property yang diisi manual oleh pemilik proyek.
 */
/* ================================================================================
 *  CARA KELOLA AKUN  -  baca ini sebelum menjalankan fungsi setup di bawah
 * ================================================================================
 *
 * Semua akun ada di spreadsheet, tab "RDI_Accounts". Satu baris = satu orang:
 *   Username | Nama | PasswordHash | Role | Aktif | PasswordVersion | Catatan
 *
 *  Role hanya punya 2 nilai:
 *   editor  = boleh mengubah data (tambah stok, catat transaksi, edit master)
 *   viewer  = HANYA boleh melihat. Tombol ubah tidak muncul, ada badge "LIHAT SAJA".
 *
 *  Password TIDAK PERNAH disimpan. Yang tersimpan hanya hash (salt$iterasi$hash,
 *  satu arah) - jadi password yang lupa TIDAK bisa dilihat, hanya bisa DIATUR ULANG.
 *
 * --------------------------------------------------------------------------------
 *  LANGKAH 1 - sekali saja, kalau tab RDI_Accounts belum pernah dibuat:
 *    Pilih fungsi  setupUnifiedAuth  di dropdown, klik Run.
 *    Fungsi ini membuat tab RDI_Accounts dan memindahkan akun viewer lama ke sana.
 *    PENTING: jangan menjalankan setupAccount DULUAN. setupAccount membuat tab itu
 *    terisi, sedangkan migrasi hanya jalan otomatis saat tab masih kosong. Kalau
 *    urutannya dibalik, viewer lama tidak ikut termigrasi dan terkunci.
 *
 *  LANGKAH 2 - setiap kali mau buat akun baru atau reset password:
 *    a) Project Settings > Script Properties, isi property di bawah
 *    b) Pilih fungsi  setupAccount  di dropdown, klik Run
 *    c) Buka tab "Execution log" - HARUS ADA baris:
 *         HASIL setupAccount -> username=<...>  role=<editor|viewer>  DIBUAT/DIPERBARUI
 *       Periksa nilai role di baris itu. Jangan dianggap selesai hanya karena
 *       "Execution completed" - itu tidak membuktikan role-nya benar.
 *
 *    Property yang diisi (Project Settings > Script Properties > +):
 *      ACC_USERNAME          WAJIB   username, contoh: gudang02
 *      ACC_PASSWORD          WAJIB   password baru
 *      ACC_ROLE              WAJIB   editor  atau  viewer   <- PERHATIKAN, ini yang
 *                                         sering salah. Tulis persis, huruf kecil.
 *      ACC_NAMA              opsional nama yang tampil di aplikasi. Kalau kosong,
 *                                        nama yang sudah ada TIDAK ditimpa.
 *      ACC_NOTE              opsional catatan di kolom Catatan
 *      ACC_ALLOW_DOWNGRADE   opsional WAJIB hanya untuk MENURUNKAN editor -> viewer
 *
 *  LANGKAH 3 - kalau hanya ingin MENGGANTI PASSWORD orang yang sudah ada:
 *    Isi ACC_USERNAME (username dia), ACC_PASSWORD (password baru), ACC_ROLE
 *    (role yang sekarang), lalu Run. Hasilnya "DIPERBARUI", bukan "DIBUAT".
 *
 *  SYARAT PASSWORD (ditolak kalau tidak memenuhi):
 *    - minimal 10 karakter
 *    - minimal 3 dari 4 jenis: huruf kecil, huruf besar, angka, simbol
 *    - tidak boleh semua karakter sama
 *    - tidak boleh diawali: password, 123456789, qwerty, abcdefghij
 *    Contoh yang lolos: GudangRDI#2026
 *
 *  CATATAN KEAMANAN:
 *    - Semua property ACC_* otomatis terhapus setelah fungsi jalan, jadi tidak perlu
 *      dibersihkan manual dan password tidak tertinggal di Script Properties.
 *    - Fungsi-fungsi ini HANYA bisa dijalankan dari editor Apps Script. Tidak ada
 *      action HTTP untuknya, jadi tidak bisa dipanggil dari internet.
 *    - Setiap perubahan tercatat di tab "Audit_Log".
 *    - Kunci EDITOR_KEY lama sudah tidak berlaku sejak F5-AUTH; jangan diubah ke TRUE.
 * ================================================================================
 */
function aktifEditorExists_() {
  var sh = getAccountsSheet_();
  if (!sh) return false;
  var rows = sh.getRange(2, 1, Math.max(0, sh.getLastRow() - 1), 7).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][COL_ACC.ROLE] || '').trim().toLowerCase() !== 'editor') continue;
    if (parseAktif_(rows[i][COL_ACC.AKTIF])) return true;
  }
  return false;
}
function setupEditorAccount() {
  var props = PropertiesService.getScriptProperties();
  var pw = String(props.getProperty('TEMP_EDITOR_PW') || '');
  if (!pw) throw new Error('Script Property TEMP_EDITOR_PW belum diisi. Isi dulu di Project Settings > Script Properties.');
  var force = String(props.getProperty('TEMP_EDITOR_FORCE') || '').trim().toUpperCase() === 'TRUE';
  props.deleteProperty('TEMP_EDITOR_PW');
  props.deleteProperty('TEMP_EDITOR_FORCE');
  // hapus password SEBELUM apa pun yang bisa melempar, supaya tidak tertinggal
  if (!force && aktifEditorExists_()) {
    throw new Error('Sudah ada akun editor aktif, jadi dibatalkan agar akun produksi tidak tertimpa. Untuk reset password, isi juga Script Property TEMP_EDITOR_FORCE = TRUE lalu jalankan ulang.');
  }
  var r = createAccount_('wahyu', 'Wahyu Susanto', pw, 'editor', 'operator warehouse');
  logAudit_({ username: 'wahyu', nama: 'Wahyu Susanto', role: 'editor' }, 'setup', { via: 'setupEditorAccount', updated: !!r.updated }, 'ok');
  Logger.log('HASIL setupEditorAccount -> username=' + r.username + '  role=' + r.role + '  ' + (r.created ? 'DIBUAT' : 'DIPERBARUI'));
  Logger.log(JSON.stringify(r));
  return r;
}
/* ===== ATUR AKUN: buat baru atau reset password (editor & viewer) =====
 * Credential dibaca dari Script Property lalu langsung dihapus, jadi tidak pernah
 * ada di source code dan tidak tertinggal property setelah fungsi jalan.
 * Hanya bisa dipanggil dari editor Apps Script - tidak ada action HTTP untuk ini.
 */
function setupAccount() {
  var props = PropertiesService.getScriptProperties();
  var username = String(props.getProperty('ACC_USERNAME') || '').trim();
  var password = String(props.getProperty('ACC_PASSWORD') || '');
  var role = String(props.getProperty('ACC_ROLE') || '').trim().toLowerCase();
  var props_nama_ = props.getProperty('ACC_NAMA');
  var note = String(props.getProperty('ACC_NOTE') || '').trim();
  var allowDown = String(props.getProperty('ACC_ALLOW_DOWNGRADE') || '').trim().toUpperCase() === 'TRUE';
  // bersihkan property SEBELUM validasi, supaya password tidak tertinggal walau gagal
  ['ACC_USERNAME', 'ACC_PASSWORD', 'ACC_ROLE', 'ACC_NAMA', 'ACC_NOTE', 'ACC_ALLOW_DOWNGRADE'].forEach(function(k) {
    try { props.deleteProperty(k); } catch (e) {}
  });
  if (!username) throw new Error("Script Property ACC_USERNAME belum diisi.");
  if (!password) throw new Error("Script Property ACC_PASSWORD belum diisi.");
  if (role !== 'editor' && role !== 'viewer') {
    throw new Error("Script Property ACC_ROLE harus 'editor' atau 'viewer', tidak '" + role + "'.");
  }
  // pengaman: jangan sampai editor aktif turun jadi viewer karena salah isi ACC_ROLE
  var existing = findAccount_(username);
  var namaFinal = String(props_nama_ || '').trim();
  // reset password tidak boleh menimpa nama yang sudah ada
  if (!namaFinal) namaFinal = (existing && existing.nama) ? existing.nama : username;
  if (existing && existing.role === 'editor' && existing.aktif && role === 'viewer' && !allowDown) {
    throw new Error('' + username + ' masih editor aktif. Menurunkannya ke viewer butuh Script Property ACC_ALLOW_DOWNGRADE = TRUE.');
  }
  var catatan = note || (existing ? 'reset password via setupAccount' : 'dibuat via setupAccount');
  var r = createAccount_(username, namaFinal, password, role, catatan);
  logAudit_({ username: username, nama: namaFinal, role: role }, r.updated ? 'setup-reset' : 'setup', { via: 'setupAccount', role: role }, 'ok');
  // TAMPILKAN hasilnya: tanpa ini operator tidak bisa memverifikasi role/username
  // yang benar-benar tersimpan (kejadian nyata: salah pilih role, tidak terlihat).
  var ringkas = 'HASIL setupAccount -> username=' + r.username + '  role=' + r.role + '  ' + (r.created ? 'DIBUAT' : 'DIPERBARUI');
  Logger.log(ringkas);
  Logger.log(JSON.stringify(r));
  return r;
}
function checkViewerCredentials(username, password) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_VIEWER_ACCOUNTS);
    if (!sh || sh.getLastRow() < 2) return { ok:false, message:'Belum ada akun viewer terdaftar. Hubungi admin.' };
    var rows = sh.getRange(2,1,sh.getLastRow()-1,4).getValues(); // Username, Password, Nama, Aktif
    var uInput = String(username||'').trim().toLowerCase();
    var found = false;
    for (var i=0; i<rows.length; i++) {
      var u = String(rows[i][COL_VIEWER_ACC.USERNAME]||'').trim();
      if (u.toLowerCase() !== uInput) continue;
      found = true;
      var aktifRaw = String(rows[i][COL_VIEWER_ACC.AKTIF]).toUpperCase();
      var aktif = rows[i][COL_VIEWER_ACC.AKTIF]===true || aktifRaw==='TRUE' || aktifRaw==='YA' || aktifRaw==='1';
      if (!aktif) return { ok:false, message:'Akun ini sudah dinonaktifkan. Hubungi admin.' };

      var storedPw = String(rows[i][COL_VIEWER_ACC.PASSWORD]||'');
      // FIX F3-01: fingerprint PV harus dihitung dari nilai yang AKAN tersimpan di sheet
      // (hash baru setelah migrasi), bukan plaintext lama - kalau tidak, token dari
      // login migrasi langsung ditolak verifyViewerToken (passwordVersion mismatch).
      var pwForPv = storedPw;
      // FIX SEDANG: tolak password default GANTI-PASSWORD-INI (hash maupun plaintext)
      if (storedPw === 'GANTI-PASSWORD-INI' ||
          (isPasswordHashFormat_(storedPw) && verifyPasswordHash_('GANTI-PASSWORD-INI', storedPw))) {
        return { ok:false, message:'Password akun ini masih default. Hubungi admin untuk menggantinya.' };
      }
      if (isPasswordHashFormat_(storedPw)) {
        if (!verifyPasswordHash_(String(password||''), storedPw)) return { ok:false, message:'Username atau password salah.' };
      } else {
        // Akun lama, password masih plaintext -- cek apa adanya, lalu migrasi diam-diam ke hash.
        if (!constantTimeEquals_(storedPw, String(password||''))) return { ok:false, message:'Username atau password salah.' };
        var migratedHash = makeSaltedPasswordHash_(String(password||''));
        try {
          sh.getRange(i+2, COL_VIEWER_ACC.PASSWORD+1).setValue(migratedHash);
          pwForPv = migratedHash;
        } catch(e) { /* login tetap lanjut; kalau tulis gagal sheet masih plaintext → PV dari plaintext */
          pwForPv = storedPw;
        }
      }
      // baca kolom ke-5 passwordVersion (jika sheet sudah ditambah kolomnya);
      // fallback ke fingerprint hash password agar ganti password selalu mematikan sesi.
      var passwordVersion = null;
      try {
        var w = Math.min(5, Math.max(1, sh.getLastColumn()));
        if (w >= 5) {
          var pvCell = sh.getRange(i+2, 5).getValue();
          if (pvCell !== '' && pvCell != null) passwordVersion = String(pvCell);
        }
      } catch(ePv) {}
      if (passwordVersion == null || passwordVersion === '') {
        passwordVersion = passwordPv_(pwForPv);
      }
      return { ok:true, username:u, nama: String(rows[i][COL_VIEWER_ACC.NAMA]||'') || u, passwordVersion: passwordVersion };
    }
    // FIX TINGGI: pesan generik - jangan bocorkan "username tidak ditemukan" vs "password salah"
    return { ok:false, message:'Username atau password salah.' };
  } catch(e) { return { ok:false, message:'Username atau password salah.' }; }
}
/* F5-AUTH: nama lama dipertahankan sebagai pembungkus, supaya tidak ada call site yang putus.
 * Logika aslinya pindah ke apiLogin() (unified, mengembalikan `role`). */
function apiViewerLogin(body) { return apiLogin(body); }
// Jalankan SEKALI dari editor Apps Script (dropdown fungsi -> Run) utk bikin sheet akun viewer.
function setupViewerAccountsSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_VIEWER_ACCOUNTS);
  if (sh) { SpreadsheetApp.getUi().alert('Sheet "'+SHEET_VIEWER_ACCOUNTS+'" sudah ada. Kelola akun langsung di sana (tambah baris = tambah akun, Aktif=FALSE = nonaktifkan tanpa hapus).'); return; }
  sh = ss.insertSheet(SHEET_VIEWER_ACCOUNTS);
  sh.getRange(1,1,1,4).setValues([['Username','Password','Nama','Aktif']])
    .setBackground('#1a73e8').setFontColor('#ffffff').setFontWeight('bold');
  sh.getRange(2,1,1,4).setValues([['viewer1', makeSaltedPasswordHash_('GANTI-PASSWORD-INI'), 'Nama Orangnya', true]]);
  sh.setFrozenRows(1);
  sh.setColumnWidths(1,4,150);
  SpreadsheetApp.getUi().alert('✅ Sheet "'+SHEET_VIEWER_ACCOUNTS+'" dibuat.\nGanti username & Nama contoh di baris 2. Kolom Password sekarang berisi HASH (bukan plaintext) dari "GANTI-PASSWORD-INI" -- kasih tahu orangnya password aslinya itu, dia login pakai itu.\nUntuk tambah orang baru: isi Password-nya dgn PLAINTEXT dulu (mis. ketik langsung), sistem akan otomatis ubah jadi hash begitu orang itu login pertama kali.\nAktif=FALSE (tanpa hapus baris) utk cabut akses seseorang kapan saja.');
}

// ============================================================
//  doGet - handle GET requests dari PWA
// ============================================================
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || '';
    var id     = params.id || '';

    // healthCheck (lihat doPost) - juga di GET supaya bisa diperiksa tanpa POST.
    if (action === 'healthCheck') return corsOutput({ status:'ok', api:'RDI Kartu Stok', version:API_VERSION, builtAt:API_BUILD });

    /* F5-AUTH (2026-09-27): jalur kredensial via HEADER DIHAPUS dengan bukti, bukan asumsi.
     * L3 nyata (tests/tools/l3_cred_probe.js): `X-Editor-Key` (huruf besar) DAN
     * `x-editor-key` (huruf kecil) keduanya ditolak produksi, sementara `editorKey` di body
     * membaca data. Apps Script web app tidak mengekspos custom request header ke
     * e.allHeaders - jadi blok lama ini DEAD CODE dan "perbaikannya" (BE-07) tidak pernah
     * memberi perlindungan apa pun (SEC-06 di PLAN §1.4).
     * Sekarang kredensial hanya datang di BODY POST (client js/outbox.js sudah begitu),
     * sehingga rahasia tidak pernah berada di URL maupun header. */

    var auth = checkAnyAccess(params);
    if (!auth.ok) return corsOutput({ status:'error', message: auth.message, needLogin:true });

    if (action === 'getData')     return corsOutput(getSheetData({ sinceRev: params.sinceRev || params.rev || '', force: params.force === '1' || params.force === 'true' }));
    if (action === 'getItem')     return corsOutput(getItemById(id));
    if (action === 'getHistory')  return corsOutput(getHistory(id));
    if (action === 'getAllHistory') return corsOutput(getAllHistory(params.limit));
    if (action === 'generateId') {
      // FIX GS-02: generateId hanya editor (least privilege; viewer sudah punya getData)
      if (auth.role !== 'editor') return corsOutput({ status:'error', message:'generateId hanya untuk editor.' });
      return corsOutput({ status:'ok', id: generateID() });
    }
    if (action === 'getDashboard') return corsOutput(getDashboard());
    if (action === 'getMasterLists') return corsOutput(getMasterLists());
    if (action === 'getLedger') return corsOutput(getStockLedger(id));
    if (action === 'getRakBreakdownAll') return corsOutput(getAllRakBreakdown());

    // v5.22 - export Excel lengkap (kartu stok per-batch FIFO, per kategori)
    // FIX SEDANG: export hanya utk role editor (bukan viewer)
    if (action === 'getExportData') {
      if (auth.role !== 'editor') return corsOutput({ status:'error', message:'Export hanya untuk editor.' });
      return corsOutput(getExportData(params.dateFrom, params.dateTo));
    }

    // v5.20 - modul Aset Sirkulasi (read-only, tanpa editorKey, konsisten dgn pola di atas)
    if (action === 'getAsetItemList')   return corsOutput(getAsetItemList());
    if (action === 'getAsetUnitList')   return corsOutput(getAsetUnitList(params.kodeAlat));
    if (action === 'getAsetUnitById')   return corsOutput(getAsetUnitById(id));
    if (action === 'getAsetMovementLog') return corsOutput(getAsetMovementLog(id, params.limit));
    if (action === 'getAsetDashboard')  return corsOutput(getAsetDashboard());
    if (action === 'getKontrolAsah')    return corsOutput(getKontrolAsah(params.kodeAlat));
    if (action === 'getAsetPerformaVendor') return corsOutput(getAsetPerformaVendor());
    if (action === 'getAsetEligibleUnits') return corsOutput(getAsetEligibleUnits(params.kodeAlat, params.activity));

    return corsOutput({ status:'ok', message:'RDI Kartu Stok API ' + API_VERSION });
  } catch(err) {
    // FIX TINGGI: jangan bocorkan err.message ke client
    console.error('doGet error: ' + (err && err.stack ? err.stack : err));
    return corsOutput(genericError_('doGet'));
  }
}

// ============================================================
//  doPost - handle POST requests dari PWA (transaksi)
// ============================================================
function doPost(e) {
  try {
    var body   = JSON.parse(e.postData.contents);
    var action = body.action || '';

    // healthCheck (2026-09-27): verifikasi versi deploy TANPA kredensial & tanpa akses data.
    // Hanya mengembalikan nama + versi + tanggal build. Dipakai tests/tools/l3_baseline_probe.js
    // untuk membuktikan perubahan benar-benar sudah LIVE (atau belum) - bukan guess.
    if (action === 'healthCheck') return corsOutput({ status:'ok', api:'RDI Kartu Stok', version:API_VERSION, builtAt:API_BUILD });

    // F5-AUTH: SATU endpoint login untuk editor & viewer (peran dibawa di token).
    // Endpoint ini tentu tidak digate auth - justru ia yang memberi akses.
    if (action === 'login') return corsOutput(apiLogin(body));
    if (action === 'viewerLogin') return corsOutput(apiLogin(body));   // alias lama (kompatibilitas)
    // FIX HIGH: logout/revoke - jangan digate auth; cukup token yang mau dicabut.
    if (action === 'logout' || action === 'viewerLogout') return corsOutput(apiLogout(body));

    // FIX KRITIS: dukung aksi BACA via POST (gasGet baru mengirim kredensial di body,
    // bukan query string) - checkAnyAccess dengan editorKey/viewerToken dari body.
    var READ_ACTIONS = {
      getData:1, getItem:1, getHistory:1, getAllHistory:1, generateId:1,
      getDashboard:1, getMasterLists:1, getLedger:1, getRakBreakdownAll:1,
      getExportData:1, getAsetItemList:1, getAsetUnitList:1, getAsetUnitById:1,
      getAsetMovementLog:1, getAsetDashboard:1, getKontrolAsah:1,
      getAsetPerformaVendor:1, getAsetEligibleUnits:1
    };
    if (READ_ACTIONS[action]) {
      var readAuth = checkAnyAccess(body);
      if (!readAuth.ok) return corsOutput({ status:'error', message: readAuth.message, needLogin:true });
      if (readAuth.nama) body.verifiedAdmin = readAuth.nama;

      if (action === 'getData')     return corsOutput(getSheetData({ sinceRev: body.sinceRev || body.rev || '', force: !!body.force }));
      if (action === 'getItem')     return corsOutput(getItemById(body.id));
      if (action === 'getHistory')  return corsOutput(getHistory(body.id));
      if (action === 'getAllHistory') return corsOutput(getAllHistory(body.limit));
      if (action === 'generateId') {
        // FIX GS-02: generateId hanya editor (least privilege; viewer sudah punya getData)
        if (readAuth.role !== 'editor') return corsOutput({ status:'error', message:'generateId hanya untuk editor.' });
        return corsOutput({ status:'ok', id: generateID() });
      }
      if (action === 'getDashboard') return corsOutput(getDashboard());
      if (action === 'getMasterLists') return corsOutput(getMasterLists());
      if (action === 'getLedger') return corsOutput(getStockLedger(body.id));
      if (action === 'getRakBreakdownAll') return corsOutput(getAllRakBreakdown());
      if (action === 'getExportData') {
        if (readAuth.role !== 'editor') return corsOutput({ status:'error', message:'Export hanya untuk editor.' });
        return corsOutput(getExportData(body.dateFrom, body.dateTo));
      }
      if (action === 'getAsetItemList')   return corsOutput(getAsetItemList());
      if (action === 'getAsetUnitList')   return corsOutput(getAsetUnitList(body.kodeAlat));
      if (action === 'getAsetUnitById')   return corsOutput(getAsetUnitById(body.id));
      if (action === 'getAsetMovementLog') return corsOutput(getAsetMovementLog(body.id, body.limit));
      if (action === 'getAsetDashboard')  return corsOutput(getAsetDashboard());
      if (action === 'getKontrolAsah')    return corsOutput(getKontrolAsah(body.kodeAlat));
      if (action === 'getAsetPerformaVendor') return corsOutput(getAsetPerformaVendor());
      if (action === 'getAsetEligibleUnits') return corsOutput(getAsetEligibleUnits(body.kodeAlat, body.activity));
      return corsOutput({ status:'error', message:'Unknown read action: ' + action });
    }

    // Semua action tulis MENGUBAH data -> wajib sesi dengan role=editor.
    // F5-AUTH: token role=editor (bisa datang di field editorKey) ATAU kunci tunggal
    // break-glass bila ALLOW_LEGACY_SINGLE_KEY=TRUE. Default: kunci tunggal MATI.
    var auth = checkEditorSession_(body);
    if (!auth.ok) return corsOutput({ status:'error', message: auth.message, needLogin:true });
    // BE-03: catat SETIAP write yang lolos gate, terikat ke identitas orang (bukan "Admin").
    // Dicatat di sini - satu titik, otomatis berlaku untuk semua action tulis. Penolakan tidak
    // dicatat di sini agar tidak bisa dipakai membanjiri sheet oleh penyerang.
    logAudit_(auth, action, body, 'ok');
    // FIX F5-AUTH: `auth.nama` berasal dari lookup RDI_Accounts (username+password)
    // adalah identitas yang SUDAH diverifikasi server (bukan string bebas dari client) --
    // teruskan sbg verifiedAdmin, dipakai postTransaksi/addItem menggantikan body.admin biasa.
    if (auth.nama) body.verifiedAdmin = auth.nama;

    if (action === 'postTransaksi') return corsOutput(postTransaksi(body));
    if (action === 'addItem')       return corsOutput(addItem(body));
    if (action === 'updateItem')    return corsOutput(updateItem(body));
    if (action === 'archiveItem')   return corsOutput(archiveItem(body));
    if (action === 'addMasterValue') return corsOutput(addMasterValue(body));
    if (action === 'adminTool')     return corsOutput(runAdminToolAPI(body.fn, body));
    if (action === 'importExcel')   return corsOutput(importExcel(body));

    /* FASE 1 POC: proxy Gemini untuk baca Surat Jalan */
    if (action === 'aiBacaSJ')      return corsOutput(aiBacaSJ(body));
    if (action === 'simpanKeyAI')   return corsOutput(simpanKeyAI(body));   // FASE 1 POC foto SJ

    // v5.20 - modul Aset Sirkulasi
    if (action === 'addAsetItem')   return corsOutput(addAsetItem(body));
    if (action === 'addAsetUnit')   return corsOutput(addAsetUnit(body));
    if (action === 'recordAsetMovement') return corsOutput(recordAsetMovement(body));

    return corsOutput({ status:'error', message:'Unknown action: ' + action });
  } catch(err) {
    // FIX TINGGI: jangan bocorkan err.message ke client
    console.error('doPost error: ' + (err && err.stack ? err.stack : err));
    return corsOutput(genericError_('doPost'));
  }
}

// ============================================================
//  GENERATE ID: RDI-YYYY-XXX (ID_Item tetap di KOLOM 2)
// ============================================================
// ============================================================
//  MIGRATE ADD ID - isi ID_Item yang masih kosong di Master_Item
//  dgn ID baru format RDI-YYYY-XXX (lanjut dari nomor tertinggi
//  yg sudah ada, TIDAK menimpa ID yang sudah terisi).
//  JALANKAN MANUAL kapan saja dari Apps Script (aman diulang --
//  baris yg sudah ber-ID dilewati begitu saja).
//  Setelah ini, ID boleh diedit manual lagi di Master_Item kalau perlu.
// ============================================================
function migrateAddIDCore() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_MASTER);
  if (!sheet) return { ok:false, message:'Sheet Master_Item tidak ditemukan.' };

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { ok:false, message:'Master_Item kosong.' };

  var year   = new Date().getFullYear();
  var prefix = 'RDI-' + year + '-';

  var ids = sheet.getRange(2, COL_MASTER.ID+1, lastRow - 1, 1).getValues(); // kolom ID_Item

  // Cari nomor urut tertinggi yg SUDAH dipakai thn ini, supaya ID baru lanjut, bukan numpuk dari 001
  var maxNum = 0;
  ids.forEach(function(row){
    var m = String(row[0]||'').trim().match(/^RDI-\d{4}-(\d{3,})$/);
    if (m) { var n = parseInt(m[1],10); if (n > maxNum) maxNum = n; }
  });

  var assigned = 0;
  var newIds = ids.map(function(row){
    var current = String(row[0]||'').trim();
    if (current !== '') return [current]; // sudah ada ID -> jangan disentuh
    maxNum++; assigned++;
    return [prefix + String(maxNum).padStart(3,'0')];
  });

  if (assigned === 0) return { ok:true, assigned:0, prefix:prefix };

  sheet.getRange(2, 2, newIds.length, 1).setValues(newIds);
  SpreadsheetApp.flush();

  return { ok:true, assigned:assigned, prefix:prefix };
}

// Dipakai manual dari editor Apps Script (dropdown fungsi -> Run) -- tampilkan alert di Sheets.
function migrateAddID() {
  var r = migrateAddIDCore();
  if (!r.ok) { SpreadsheetApp.getUi().alert('❌ '+r.message); return; }
  if (r.assigned === 0) { SpreadsheetApp.getUi().alert('ℹ️ Semua item sudah punya ID_Item. Tidak ada yang diubah.'); return; }
  SpreadsheetApp.getUi().alert(
    '✅ migrateAddID selesai!\n' + r.assigned + ' item diberi ID baru (' + r.prefix + 'XXX).\n'
    + 'ID yang sudah ada sebelumnya TIDAK diubah.\n'
    + 'Kalau mau ganti ID tertentu, edit langsung di kolom ID_Item Master_Item.\n\n'
    + '⚠️ Setelah ini, jalankan recalculateAllSaldo() kalau item yg baru dpt ID ini sudah punya transaksi di Transaksi_Log dgn ID lama/kosong -- transaksi lama itu TIDAK otomatis ikut ter-link ke ID baru, harus disamakan manual di Transaksi_Log.'
  );
}

// Dipakai dari APLIKASI (tombol Admin Database) lewat action:'adminTool', fn:'migrateAddID' -- return JSON, tanpa getUi().
function apiMigrateAddID() {
  try {
    var r = migrateAddIDCore();
    if (!r.ok) return { status:'error', message: r.message };
    if (r.assigned === 0) return { status:'ok', message:'Semua item sudah punya ID_Item. Tidak ada yang diubah.' };
    bumpDataRevision_();
    return { status:'ok', message: r.assigned+' item diberi ID baru ('+r.prefix+'XXX). Kalau item itu sudah punya transaksi lama, jalankan juga Kalkulasi Ulang Stok.' };
  } catch(err) {
    console.error('apiMigrateAddID error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiMigrateAddID');
  }
}

function generateID() {
  var ss    = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_MASTER);
  var year  = new Date().getFullYear();
  var prefix = 'RDI-' + year + '-';

  if (!sheet) return prefix + '001';
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return prefix + '001';

  var idCol = sheet.getRange(2, COL_MASTER.ID+1, lastRow - 1, 1).getValues();
  var maxNum = 0;
  idCol.forEach(function(row) {
    var match = String(row[0]||'').trim().match(/^RDI-\d{4}-(\d{3,})$/);
    if (match) { var n=parseInt(match[1],10); if(n>maxNum) maxNum=n; }
  });
  return prefix + String(maxNum + 1).padStart(3, '0');
}

// ============================================================
//  GET SHEET DATA
//  Master_Item baru (9 kolom): No, ID_Item, Nama, Spesifikasi,
//  User, BC/Non BC, Unit, Kategori, Min_Stock
//  qty = saldo TOTAL live (dari Stok_Saldo), rakSummary = breakdown
//  per lokasi (dari Stok_Per_Rak), bukan lagi 1 kolom RAK statis.
// ============================================================
// Vendor & No SJ/PO TERAKHIR per item (dari transaksi MASUK paling baru) - dipakai kartu cetak & CSV export,
// karena warehouse tetap butuh info ini sekilas walau sekarang datanya per transaksi, bukan statis di item.
// ============================================================
// AUDIT FIX T-16/T-17 (v5.19): getLastVendorRefMap() dan getDashboard() dulu
// MASING-MASING melakukan full-scan TERPISAH ke seluruh Transaksi_Log (9 kolom
// dan 13 kolom) setiap kali dipanggil -- biaya baca tumbuh O(total transaksi
// sepanjang masa) dan dilakukan DUA KALI (duplikasi kerja) tiap siklus "buka
// app + buka dashboard". Ini adalah item "F3" dari Phase-0 Architecture Audit
// yang sebelumnya berstatus "queued next", belum dituntaskan sampai v5.18.
//
// Fix: satu helper getCachedTrxLogRawRows_() membaca SELURUH Transaksi_Log
// (13 kolom, superset kebutuhan kedua fungsi) SEKALI, di-cache lewat
// CacheService (TTL singkat, 45 detik -- cukup utk menutup 1 sesi "buka app +
// cek dashboard", tapi tidak terlalu lama sampai terasa basi). getLastVendorRefMap
// dan getDashboard sekarang membaca dari cache yang sama, bukan getRange()
// masing-masing. Cache diinvalidasi eksplisit di postTransaksi() setelah
// appendRow sukses (lihat invalidateTrxLogCache_), supaya transaksi baru
// langsung tercermin di request BERIKUTNYA walau masih dalam window TTL.
//
// Kalau data terlalu besar utk CacheService (limit ~100KB/key), cache.put()
// gagal secara aman (try/catch) dan fungsi tetap fallback ke full-scan biasa
// tiap panggilan -- tidak ada resiko korupsi data, cuma kehilangan manfaat
// performa untuk dataset yang sangat besar.
// ============================================================
var TRXLOG_CACHE_KEY = 'trxlog_raw_v1';
var TRXLOG_CACHE_PREFIX = 'trxlog_raw_v2';
var TRXLOG_CACHE_TTL_SEC = 45;

// Chunked CacheService (>100KB/key GAS limit) + Delta Sync dataRevision (Item #5)
var DATA_CACHE_CHUNK_CHARS = 80000;
var DATA_CACHE_MAX_CHUNK_BYTES = 92000;
var DATA_CACHE_MAX_CHUNKS = 40;
var DATA_CACHE_PREFIX = 'sheet_data_v1';
var DATA_CACHE_TTL_SEC = 120;
var DATA_REV_CACHE_KEY = 'data_rev_v1';
var DATA_REV_PROP = 'DATA_REVISION';

function utf8ByteLen_(s) {
  try { return unescape(encodeURIComponent(String(s || ''))).length; }
  catch (e) { return String(s || '').length * 2; }
}

function putChunkedCache_(baseKey, jsonStr, ttlSec, maxCharsOverride) {
  try {
    var s = String(jsonStr || '');
    if (!s) return false;
    var maxChars = maxCharsOverride || DATA_CACHE_CHUNK_CHARS;
    var cache = CacheService.getScriptCache();
    var chunks = [];
    var pos = 0;
    while (pos < s.length) {
      var take = Math.min(maxChars, s.length - pos);
      var part = s.slice(pos, pos + take);
      while (take > 100 && utf8ByteLen_(part) > DATA_CACHE_MAX_CHUNK_BYTES) {
        take = Math.floor(take * 0.75);
        part = s.slice(pos, pos + take);
      }
      chunks.push(part);
      pos += take;
      if (chunks.length > DATA_CACHE_MAX_CHUNKS) return false;
    }
    var ttl = Math.max(1, Math.min(21600, parseInt(ttlSec, 10) || DATA_CACHE_TTL_SEC));
    var bag = {};
    bag[baseKey + '_m'] = JSON.stringify({ n: chunks.length, len: s.length });
    for (var i = 0; i < chunks.length; i++) bag[baseKey + '_c_' + i] = chunks[i];
    if (typeof cache.putAll === 'function') {
      cache.putAll(bag, ttl);
    } else {
      Object.keys(bag).forEach(function (k) { cache.put(k, bag[k], ttl); });
    }
    return chunks.length;
  } catch (e) {
    return false;
  }
}

function getChunkedCache_(baseKey) {
  try {
    var cache = CacheService.getScriptCache();
    var rawMeta = cache.get(baseKey + '_m');
    if (!rawMeta) return null;
    var meta = JSON.parse(rawMeta);
    if (!meta || !(meta.n > 0) || meta.n > DATA_CACHE_MAX_CHUNKS) return null;
    var keys = [];
    for (var i = 0; i < meta.n; i++) keys.push(baseKey + '_c_' + i);
    var map = (typeof cache.getAll === 'function') ? (cache.getAll(keys) || {}) : null;
    var parts = [];
    for (var j = 0; j < keys.length; j++) {
      var val = map ? map[keys[j]] : cache.get(keys[j]);
      if (typeof val !== 'string') return null;
      parts.push(val);
    }
    var joined = parts.join('');
    if (meta.len != null && joined.length !== meta.len) return null;
    return joined;
  } catch (e) {
    return null;
  }
}

function removeChunkedCache_(baseKey) {
  try {
    var cache = CacheService.getScriptCache();
    var rawMeta = cache.get(baseKey + '_m');
    var keys = [baseKey + '_m'];
    if (rawMeta) {
      try {
        var meta = JSON.parse(rawMeta);
        var n = (meta && meta.n > 0 && meta.n <= DATA_CACHE_MAX_CHUNKS) ? meta.n : 0;
        for (var i = 0; i < n; i++) keys.push(baseKey + '_c_' + i);
      } catch (e2) {}
    }
    if (typeof cache.removeAll === 'function') cache.removeAll(keys);
    else keys.forEach(function (k) { cache.remove(k); });
  } catch (e) {}
}

function getDataRevision_() {
  try {
    var cache = CacheService.getScriptCache();
    var c = cache.get(DATA_REV_CACHE_KEY);
    if (c && /^\d+$/.test(String(c))) return parseInt(c, 10) || 1;
    var p = PropertiesService.getScriptProperties().getProperty(DATA_REV_PROP);
    var rev = (p && /^\d+$/.test(String(p))) ? (parseInt(p, 10) || 1) : 1;
    try { cache.put(DATA_REV_CACHE_KEY, String(rev), 21600); } catch (e2) {}
    return rev;
  } catch (e) {
    return 1;
  }
}

function invalidateSheetDataCache_(revOpt) {
  try {
    var r = revOpt || getDataRevision_();
    removeChunkedCache_(DATA_CACHE_PREFIX + '_r' + String(r));
  } catch (e) {}
}

function bumpDataRevision_() {
  var cur = 1;
  try { cur = getDataRevision_(); } catch (e) {}
  var next = cur + 1;
  try { PropertiesService.getScriptProperties().setProperty(DATA_REV_PROP, String(next)); } catch (e2) {}
  try { CacheService.getScriptCache().put(DATA_REV_CACHE_KEY, String(next), 21600); } catch (e3) {}
  invalidateSheetDataCache_(cur);
  invalidateTrxLogCache_();
  return next;
}

function getCachedTrxLogRawRows_() {
  var cache = CacheService.getScriptCache();
  try {
    var chunked = getChunkedCache_(TRXLOG_CACHE_PREFIX);
    if (chunked) return JSON.parse(chunked);
    var cached = cache.get(TRXLOG_CACHE_KEY);
    if (cached) return JSON.parse(cached);
  } catch(e) {}

  var ss  = SpreadsheetApp.getActiveSpreadsheet();
  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  var rows = [];
  if (trx && trx.getLastRow() >= 2) {
    var raw = trx.getRange(2,1,trx.getLastRow()-1,13).getValues();
    rows = raw.map(function(r){
      return [
        r[COL_TRX.TIMESTAMP] instanceof Date ? r[COL_TRX.TIMESTAMP].getTime() : 0,
        String(r[COL_TRX.ID]||''), String(r[COL_TRX.NAMA]||''), String(r[COL_TRX.SPEC]||''),
        String(r[COL_TRX.JENIS]||''), String(r[COL_TRX.QTY]||''), textMarkerStrip_(r[COL_TRX.RAK]),
        String(r[COL_TRX.VENDOR]||''), String(r[COL_TRX.NO_REF]||''),
        String(r[COL_TRX.SALDO_SEBELUM]||''), String(r[COL_TRX.SALDO_SESUDAH]||''),
        String(r[COL_TRX.KETERANGAN]||''), String(r[COL_TRX.ADMIN]||'')
      ];
    });
  }
  putChunkedCache_(TRXLOG_CACHE_PREFIX, JSON.stringify(rows), TRXLOG_CACHE_TTL_SEC);
  return rows;
}

// Kolom hasil getCachedTrxLogRawRows_() (0-based, TETAP -- lihat mapping di atas):
var TRXLOG_CACHE_COL = { TS:0, ID:1, NAMA:2, SPEC:3, JENIS:4, QTY:5, RAK:6, VENDOR:7, NO_REF:8, SALDO_SEBELUM:9, SALDO_SESUDAH:10, KETERANGAN:11, ADMIN:12 };

function invalidateTrxLogCache_() {
  try { CacheService.getScriptCache().remove(TRXLOG_CACHE_KEY); } catch(e) {}
  removeChunkedCache_(TRXLOG_CACHE_PREFIX);
}

function getLastVendorRefMap() {
  var map = {}; // id -> {vendor, noReferensi, timestamp}
  try {
    var data = getCachedTrxLogRawRows_();
    var C = TRXLOG_CACHE_COL;
    data.forEach(function(row){
      var jenis = String(row[C.JENIS]||'').toUpperCase();
      if (jenis !== 'MASUK') return; // vendor/PO cuma relevan utk kedatangan barang
      var id = String(row[C.ID]||'').trim().toUpperCase();
      var ts = row[C.TS] || 0; // sudah berupa epoch-ms number dari getCachedTrxLogRawRows_()
      var vendor = String(row[C.VENDOR]||'').trim();
      var noRef  = String(row[C.NO_REF]||'').trim();
      if (!vendor && !noRef) return; // baris tanpa info vendor/PO, lewati
      if (!map[id] || ts >= map[id].ts) {
        map[id] = { vendor:vendor, noReferensi:noRef, ts:ts, tglMasuk: ts ? fmtDate(new Date(ts)) : '' };
      }
    });
  } catch(e) {}
  return map;
}

// (getTotalMasukKeluarMap dihapus di v5.4 -- datanya sekarang datang dari getSaldoFullMap()
// yang dipanggil sekali dan dipakai bareng oleh getSheetData()/getItemById(), lihat di bawah.)


function getSheetData(opts) {
  try {
    var o = (opts && typeof opts === 'object') ? opts : {};
    var sinceRev = o.sinceRev ? String(o.sinceRev).trim() : '';
    var force = !!o.force;
    var curRev = String(getDataRevision_());
    if (sinceRev && !force && sinceRev === curRev) {
      return { status:'ok', unchanged:true, rev:curRev };
    }
    var dataCacheKey = DATA_CACHE_PREFIX + '_r' + curRev;
    if (!force) {
      var cachedRaw = getChunkedCache_(dataCacheKey);
      if (cachedRaw) {
        try {
          var parsedCache = JSON.parse(cachedRaw);
          if (parsedCache && Array.isArray(parsedCache.rows)) {
            return { status:'ok', rows:parsedCache.rows, total:parsedCache.total, hasIDCol:parsedCache.hasIDCol, rev:curRev, cached:true };
          }
        } catch(eC) {}
      }
    }

    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER) || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();

    if (lastRow < 2) return { status:'ok', rows:[], total:0, rev:curRev };

    var numCols = Math.max(sheet.getLastColumn(), 10);
    var data = sheet.getRange(1, 1, lastRow, numCols).getValues();
    var rows = [];
    var hasIDCol = String(data[0][COL_MASTER.ID]).trim().toLowerCase() === 'id_item';
    var saldoFullMap = getSaldoFullMap(); // 1x baca Stok_Saldo -> saldo + masuk + keluar sekaligus
    var rakMap   = getRakSummaryMap();  // id -> "A-01: 5, B-02: 3"
    var lastVendorMap = getLastVendorRefMap(); // id -> {vendor, noReferensi, tglMasuk}

    for (var i = 1; i < data.length; i++) {
      var r = data[i];
      var nama = String(r[COL_MASTER.NAMA]||'').trim();
      if (!nama) continue;
      var idVal = hasIDCol ? String(r[COL_MASTER.ID]||'') : '';
      var idKey = idVal.trim().toUpperCase();
      var lv = lastVendorMap[idKey] || {};
      var sf = saldoFullMap[idKey] || { masuk:0, keluar:0, saldo:0 };
      rows.push({
        no: String(r[COL_MASTER.NO]||i),
        id: idVal,
        nama: nama,
        spec: String(r[COL_MASTER.SPEC]||''),
        user: String(r[COL_MASTER.USER]||''),
        bc: String(r[COL_MASTER.BC]||''),
        rak: rakMap[idKey] || '-',          // ringkasan multi-rak, bukan 1 lokasi
        qty: String(sf.saldo),
        unit: String(r[COL_MASTER.UNIT]||''),
        kategori: String(r[COL_MASTER.KATEGORI]||''),
        minStock: String(parseInt(r[COL_MASTER.MIN_STOCK],10)||0),
        status: String(r[COL_MASTER.STATUS]||'').trim() || 'Aktif', // PP-02: kolom 10, default Aktif kalau belum ada/kosong
        vendor: lv.vendor||'',           // vendor MASUK terakhir (bisa beda tiap kedatangan)
        noReferensi: lv.noReferensi||'', // No SJ/PO MASUK terakhir
        tglMasukTerakhir: lv.tglMasuk||'', // tanggal transaksi MASUK terakhir (dd/MM/yyyy), utk filter/sort tanggal
        totalMasuk: sf.masuk,             // kumulatif riil dari Stok_Saldo, bukan saldo akhir yg diduplikasi
        totalKeluar: sf.keluar
      });
    }
    putChunkedCache_(dataCacheKey, JSON.stringify({ rows:rows, total:rows.length, hasIDCol:hasIDCol }), DATA_CACHE_TTL_SEC);
    return { status:'ok', rows:rows, total:rows.length, hasIDCol:hasIDCol, rev:curRev, cached:false };
  } catch(err) {
    console.error('getSheetData error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getSheetData');
  }
}

// ============================================================
//  DASHBOARD
// ============================================================
function getDashboard() {
  try {
    var ss   = SpreadsheetApp.getActiveSpreadsheet();
    var master = ss.getSheetByName(SHEET_MASTER);

    // FIX v5.18 (Audit #3): dulu totalItem = master.getLastRow()-1 mentah-mentah -- ikut
    // menghitung baris kosong (nama kosong) DAN item yang sudah berstatus Arsip, padahal
    // getSheetData() (yang mengisi daftar item di halaman utama) sudah skip keduanya.
    // Akibatnya angka "Total Item" di dashboard lebih besar dari jumlah item aktif yang
    // sebenarnya tampil ke user. Sekarang pakai logic penghitungan yang sama: baris tanpa
    // nama dilewati, baris berstatus Arsip tidak dihitung.
    var totalItem = 0;
    if (master && master.getLastRow() >= 2) {
      var numCols = Math.max(master.getLastColumn(), 10);
      var masterRows = master.getRange(2, 1, master.getLastRow()-1, numCols).getValues();
      masterRows.forEach(function(r){
        var nama = String(r[COL_MASTER.NAMA]||'').trim();
        if (!nama) return;
        var status = String(r[COL_MASTER.STATUS]||'').trim() || 'Aktif';
        if (status === 'Arsip') return;
        totalItem++;
      });
    }

    var totalMasuk=0, totalKeluar=0;
    var itemCount={};
    var now = new Date();
    var bulanIni = now.getMonth(); var tahunIni = now.getFullYear();

    // AUDIT FIX T-17 (v5.19): dulu di sini ada getRange(...).getValues() TERPISAH
    // yang scan penuh Transaksi_Log -- duplikasi kerja dgn scan yang sudah dilakukan
    // getLastVendorRefMap() (dipanggil dari getSheetData(), biasanya di request/sesi
    // yang berdekatan). Sekarang pakai getCachedTrxLogRawRows_() yang sama (cache
    // CacheService 45 detik) supaya kedua fungsi berbagi satu hasil baca, bukan
    // masing-masing baca penuh sendiri-sendiri.
    var trxRows = getCachedTrxLogRawRows_();
    var C = TRXLOG_CACHE_COL;
    trxRows.forEach(function(r){
      var tgl = r[C.TS] ? new Date(r[C.TS]) : new Date(0);
      var bulanSama = tgl.getMonth()===bulanIni && tgl.getFullYear()===tahunIni;
      var jenis = String(r[C.JENIS]||'').toUpperCase();
      var qty = parseFloat(r[C.QTY])||0;
      if (bulanSama) {
        if (jenis==='MASUK') totalMasuk+=qty;
        else if (jenis==='KELUAR') totalKeluar+=qty;
      }
      var id = String(r[C.ID]||'').trim();
      var nm = String(r[C.NAMA]||'').trim();
      if (id) { itemCount[id]=(itemCount[id]||{count:0,nama:nm}); itemCount[id].count++; itemCount[id].nama=nm; }
    });

    var top5 = Object.keys(itemCount)
      .map(function(k){ return {id:k, nama:itemCount[k].nama, count:itemCount[k].count}; })
      .sort(function(a,b){ return b.count-a.count; }).slice(0,5);

    return { status:'ok', data:{ totalItem:totalItem, totalMasuk:totalMasuk, totalKeluar:totalKeluar, top5:top5 } };
  } catch(err) {
    console.error('getDashboard error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getDashboard');
  }
}

// ============================================================
//  UPDATE ITEM (edit identitas barang saja)
//  Master_Item baru: col3=Nama, col4=Spesifikasi, col5=User,
//  col6=BC, col7=Unit, col8=Kategori, col9=Min_Stock
//  (Vendor/RAK/PO/Tanggal TIDAK LAGI di sini -- itu per transaksi)
// ============================================================
function updateItem(body) {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER);
    if (!sheet) return { status:'error', message:'Sheet Master_Item tidak ditemukan' };

    var id = String(body.id||'').trim().toUpperCase();
    if (!id) return { status:'error', message:'ID wajib diisi' };

    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return { status:'error', message:'Data kosong' };

    var hasIDCol = String(sheet.getRange(1,COL_MASTER.ID+1).getValue()).trim().toLowerCase() === 'id_item';
    if (!hasIDCol) return { status:'error', message:'Sheet tidak memiliki kolom ID_Item' };

    var data = sheet.getRange(2, COL_MASTER.ID+1, lastRow-1, 1).getValues();
    var rowIndex = -1;
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]||'').trim().toUpperCase() === id) { rowIndex = i + 2; break; }
    }
    if (rowIndex === -1) return { status:'error', message:'Item '+id+' tidak ditemukan' };

    if (body.nama     !== undefined) sheet.getRange(rowIndex, COL_MASTER.NAMA+1).setValue(safeCell_(body.nama));
    if (body.spec     !== undefined) sheet.getRange(rowIndex, COL_MASTER.SPEC+1).setValue(safeCell_(body.spec));
    if (body.user     !== undefined) sheet.getRange(rowIndex, COL_MASTER.USER+1).setValue(safeCell_(body.user));
    if (body.bc       !== undefined) sheet.getRange(rowIndex, COL_MASTER.BC+1).setValue(safeCell_(body.bc));
    if (body.unit     !== undefined) sheet.getRange(rowIndex, COL_MASTER.UNIT+1).setValue(safeCell_(body.unit));
    if (body.kategori !== undefined) sheet.getRange(rowIndex, COL_MASTER.KATEGORI+1).setValue(safeCell_(body.kategori));
    if (body.minStock !== undefined) sheet.getRange(rowIndex, COL_MASTER.MIN_STOCK+1).setValue(parseInt(body.minStock,10)||0);

    SpreadsheetApp.flush();
    var newRev = bumpDataRevision_();
    return { status:'ok', message:'Item '+id+' berhasil diupdate', dataRevision:String(newRev) };
  } catch(err) {
    console.error('updateItem error: ' + (err && err.stack ? err.stack : err));
    return genericError_('updateItem');
  }
}

// ============================================================
//  ARCHIVE / UNARCHIVE ITEM (PP-02, Audit UX v14.70)
//  Master_Item TIDAK PUNYA fungsi hapus (by design -- riwayat transaksi
//  harus tetap valid/terhubung). Sebagai gantinya, item bisa diarsipkan:
//  disembunyikan dari Master List & tidak bisa dipakai transaksi baru,
//  TANPA menghapus baris atau riwayatnya. Kolom Status (kolom 10) dibuat
//  otomatis kalau belum ada -- sama seperti pola migrateAddID, supaya
//  tidak perlu edit manual di Sheet dulu sebelum fitur ini bisa dipakai.
//  Wajib editorKey (lihat doPost) -- setara "role Editor" di rekomendasi
//  audit, karena aplikasi ini cuma kenal 2 level akses: Editor vs Viewer.
// ============================================================
function ensureStatusColumn(sheet) {
  var header = String(sheet.getRange(1,COL_MASTER.STATUS+1).getValue()).trim();
  if (header.toLowerCase() === 'status') return;
  sheet.getRange(1,COL_MASTER.STATUS+1).setValue('Status')
    .setBackground('#1a73e8').setFontColor('#ffffff').setFontWeight('bold');
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var existing = sheet.getRange(2,COL_MASTER.STATUS+1,lastRow-1,1).getValues();
    var filled = existing.map(function(v){ return [String(v[0]||'').trim() || 'Aktif']; });
    sheet.getRange(2,COL_MASTER.STATUS+1,lastRow-1,1).setValues(filled);
  }
}
function archiveItem(body) {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER);
    if (!sheet) return { status:'error', message:'Sheet Master_Item tidak ditemukan' };

    var id = String(body.id||'').trim().toUpperCase();
    if (!id) return { status:'error', message:'ID wajib diisi' };

    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return { status:'error', message:'Data kosong' };

    var hasIDCol = String(sheet.getRange(1,COL_MASTER.ID+1).getValue()).trim().toLowerCase() === 'id_item';
    if (!hasIDCol) return { status:'error', message:'Sheet tidak memiliki kolom ID_Item' };

    ensureStatusColumn(sheet);

    var data = sheet.getRange(2, COL_MASTER.ID+1, lastRow-1, 1).getValues();
    var rowIndex = -1;
    for (var i = 0; i < data.length; i++) {
      if (String(data[i][0]||'').trim().toUpperCase() === id) { rowIndex = i + 2; break; }
    }
    if (rowIndex === -1) return { status:'error', message:'Item '+id+' tidak ditemukan' };

    var restore = !!body.restore;
    sheet.getRange(rowIndex, COL_MASTER.STATUS+1).setValue(restore ? 'Aktif' : 'Arsip');
    SpreadsheetApp.flush();
    var newRev = bumpDataRevision_();

    return { status:'ok', message: restore
      ? ('Item '+id+' diaktifkan kembali.')
      : ('Item '+id+' diarsipkan. Item tidak akan muncul di Master List/pencarian transaksi, tapi riwayat transaksinya tetap tersimpan.'),
      dataRevision:String(newRev) };
  } catch(err) {
    console.error('archiveItem error: ' + (err && err.stack ? err.stack : err));
    return genericError_('archiveItem');
  }
}

// ============================================================
//  GET ITEM BY ID - identitas + saldo total + breakdown per rak
// ============================================================
function getItemById(itemId) {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER);
    if (!sheet) return { status:'error', message:'Sheet Master_Item tidak ditemukan' };

    itemId = String(itemId||'').trim().toUpperCase();
    if (!itemId) return { status:'error', message:'ID kosong' };

    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return { status:'error', message:'Data kosong' };

    var data = sheet.getRange(2, 1, lastRow-1, 10).getValues();
    for (var i = 0; i < data.length; i++) {
      var r = data[i];
      if (String(r[COL_MASTER.ID]||'').trim().toUpperCase() === itemId) {
        var sf = getSaldoFullMap()[itemId] || { masuk:0, keluar:0, saldo:0 };
        var rakBreakdown = getRakBreakdown(itemId);
        var lastVendor = getLastVendorRefMap()[itemId] || {};
        return {
          status:'ok',
          item:{
            no:String(r[COL_MASTER.NO]), id:String(r[COL_MASTER.ID]),
            nama:String(r[COL_MASTER.NAMA]), spec:String(r[COL_MASTER.SPEC]),
            user:String(r[COL_MASTER.USER]), bc:String(r[COL_MASTER.BC]),
            unit:String(r[COL_MASTER.UNIT]), kategori:String(r[COL_MASTER.KATEGORI]),
            minStock:String(parseInt(r[COL_MASTER.MIN_STOCK],10)||0),
            status: String(r[COL_MASTER.STATUS]||'').trim() || 'Aktif', // PP-02 -- field ini bersarang di dalam item.*, tidak bentrok dgn status:'ok'/'error' di level atas response
            vendor:lastVendor.vendor||'', noReferensi:lastVendor.noReferensi||'',
            tglMasukTerakhir:lastVendor.tglMasuk||'',
            saldo:sf.saldo,
            totalMasuk:sf.masuk, totalKeluar:sf.keluar, // kumulatif riil, dipakai kartu cetak
            rakBreakdown:rakBreakdown // [{rak, qty}]
          }
        };
      }
    }
    return { status:'error', message:'Item '+itemId+' tidak ditemukan' };
  } catch(err) {
    console.error('getItemById error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getItemById');
  }
}

// ── Saldo TOTAL + kumulatif Masuk/Keluar (semua rak digabung) - dari Stok_Saldo ──────
// PERF v5.4: dulu getSaldoMap() & getTotalMasukKeluarMap() baca sheet Stok_Saldo TERPISAH
// (2x getRange/getValues utk data yg sama persis). Sekarang 1x baca, dipakai bareng.
function getSaldoFullMap() {
  var map = {}; // id -> {masuk, keluar, saldo}
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var saldo = ss.getSheetByName(SHEET_SALDO);
    if (saldo && saldo.getLastRow() >= 2) {
      var rows = saldo.getRange(2,1,saldo.getLastRow()-1,6).getValues();
      rows.forEach(function(row){
        var key = String(row[COL_SALDO.ID]||'').trim().toUpperCase();
        if (key) map[key] = {
          masuk: parseFloat(row[COL_SALDO.TOTAL_MASUK])||0,
          keluar: parseFloat(row[COL_SALDO.TOTAL_KELUAR])||0,
          saldo: parseFloat(row[COL_SALDO.SALDO_AKHIR])||0
        };
      });
    }
  } catch(e) {}
  return map;
}

function getSaldoMap() {
  var full = getSaldoFullMap();
  var map = {};
  Object.keys(full).forEach(function(k){ map[k] = full[k].saldo; });
  return map;
}

// ── Breakdown saldo PER RAK - dari Stok_Per_Rak ─────────────
function getRakBreakdown(itemId) {
  var out = [];
  try {
    var ss  = SpreadsheetApp.getActiveSpreadsheet();
    var sh  = ss.getSheetByName(SHEET_RAK_SALDO);
    if (sh && sh.getLastRow() >= 2) {
      var rows = sh.getRange(2,1,sh.getLastRow()-1,3).getValues();
      rows.forEach(function(row){
        if (String(row[COL_RAK_SALDO.ID]||'').trim().toUpperCase()===itemId && parseFloat(row[COL_RAK_SALDO.QTY])!==0) {
          out.push({ rak:textMarkerStrip_(row[COL_RAK_SALDO.RAK]), qty:parseFloat(row[COL_RAK_SALDO.QTY])||0 });
        }
      });
    }
  } catch(e) {}
  return out;
}

// Ringkasan semua item sekaligus (dipakai getSheetData, hemat query drpd panggil getRakBreakdown per baris)
function getRakSummaryMap() {
  var map = {}; // id -> array of "RAK: qty"
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_RAK_SALDO);
    if (sh && sh.getLastRow() >= 2) {
      var rows = sh.getRange(2,1,sh.getLastRow()-1,3).getValues();
      rows.forEach(function(row){
        var id = String(row[COL_RAK_SALDO.ID]||'').trim().toUpperCase();
        var rak = textMarkerStrip_(row[COL_RAK_SALDO.RAK]).trim();
        var qty = parseFloat(row[COL_RAK_SALDO.QTY])||0;
        if (!id || !rak || qty===0) return;
        if (!map[id]) map[id] = [];
        map[id].push(rak+': '+qty);
      });
    }
  } catch(e) {}
  var result = {};
  Object.keys(map).forEach(function(id){ result[id] = map[id].join(', '); });
  return result;
}

// ============================================================
//  POST TRANSAKSI
//  Sekarang WAJIB menyertakan rak (target lokasi transaksi).
//  Validasi KELUAR terhadap saldo RAK tersebut (bukan total item),
//  karena barang bisa ada di lebih dari satu rak.
//  vendor & noReferensi (No SJ/PO) dicatat per transaksi di sini.
// ============================================================
// ============================================================
//  PER-ITEM MUTEX (Audit F-04, Medium) - postTransaksi dulu pakai
//  LockService.getScriptLock() dipegang SELAMA SELURUH proses (append log +
//  update 2 sheet saldo), artinya transaksi ITEM A ikut nunggu transaksi
//  ITEM B selesai walau dua-duanya sama sekali tidak berkaitan -- di volume
//  transaksi tinggi ini jadi bottleneck. Sekarang: script lock cuma dipegang
//  SANGAT SINGKAT (uji-dan-set flag mutex per itemId di CacheService, expected
//  1 round-trip Properties/Cache, bukan seluruh proses transaksi). Transaksi
//  item BERBEDA jalan paralel; transaksi item YANG SAMA tetap antre berurutan
//  (itu memang wajib, supaya saldo item yang sama tidak ke-race). Kalau
//  CacheService/LockService bermasalah, gagal ambil lock dalam timeout ->
//  balikin pesan "server sibuk" (sama seperti perilaku lama), bukan diam-diam
//  lanjut tanpa proteksi.
// ============================================================
function acquirePerItemLock_(itemId, timeoutMs) {
  var deadline = Date.now() + timeoutMs;
  var cache = CacheService.getScriptCache();
  var lockKey = 'item_lock_' + itemId;
  while (Date.now() < deadline) {
    var got = false;
    var slock = LockService.getScriptLock();
    try {
      slock.waitLock(2000); // lock global cuma utk atomic check-and-set flag, bukan utk seluruh transaksi
      if (!cache.get(lockKey)) {
        // FIX TINGGI: TTL mutex dinaikkan 20s → 120s (proses panjang tidak keburu expire)
        cache.put(lockKey, '1', 120); // TTL 120dtk jaga2 kalau proses macet -- lock tidak nyangkut selamanya
        got = true;
      }
    } catch (e) {
      // gagal ambil script lock sesaat (jarang) -- coba lagi di iterasi berikutnya sampai deadline
    } finally {
      try { slock.releaseLock(); } catch (e) {}
    }
    if (got) {
      return { ok: true, release: function () { try { cache.remove(lockKey); } catch (e) {} } };
    }
    Utilities.sleep(150 + Math.floor(Math.random() * 150)); // backoff kecil + jitter, hindari thundering herd
  }
  return { ok: false };
}

// ============================================================
//  POST TRANSAKSI
//  Sekarang WAJIB menyertakan rak (target lokasi transaksi).
//  Validasi KELUAR terhadap saldo RAK tersebut (bukan total item),
//  karena barang bisa ada di lebih dari satu rak.
//  vendor & noReferensi (No SJ/PO) dicatat per transaksi di sini.
// ============================================================
function postTransaksi(params) {
  // v5.8 F2: requestId didedup via CacheService. LockService hanya mencegah race ANTAR
  // request paralel, bukan retry SEKUENSIAL (response hilang lalu frontend kirim ulang).
  // requestId kosong (klien lama) = perilaku lama, tanpa dedup.
  var requestId = String(params.requestId||'').trim();
  var cache     = requestId ? CacheService.getScriptCache() : null;
  var bodySig   = '';
  if (requestId) {
    try {
      var sigInput = JSON.stringify([
        String(params.itemId||'').toUpperCase(),
        String(params.jenis||'').toUpperCase(),
        String(params.qty||''),
        String(params.rak||'').trim().toUpperCase(),
        // v5.31 PINDAH: rakAsal ikut ditandatangani supaya retry dgn asal berbeda
        // tidak collide di cache idempotensi.
        String(params.rakAsal||'').trim().toUpperCase(),
        String(params.vendor||'').trim(),
        String(params.noReferensi||'').trim(),
        String(params.keterangan||'')
      ]);
      bodySig = Utilities.base64EncodeWebSafe(
        Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sigInput)
      ).substring(0, 16);
    } catch(e) { bodySig = 'nosig'; }
  }
  var cacheKey  = requestId ? ('trx_req_' + requestId + '_' + bodySig) : null;

  // FAST PATH (di luar lock, murah): kalau requestId ini sudah pernah SUKSES diproses,
  // langsung balikin hasil yang sama -- tidak appendRow lagi, tidak proses ulang saldo.
  if (cache) {
    var cachedFast = cache.get(cacheKey);
    if (cachedFast) {
      try { return JSON.parse(cachedFast); } catch(e) { /* cache korup -> lanjut proses normal */ }
    }
  }

  // FIX v5.16 (F-04): itemId divalidasi & di-uppercase DULU, sebelum ambil lock apa pun --
  // request tanpa itemId gagal cepat tanpa sempat memegang mutex apa pun.
  var itemIdForLock = String(params.itemId||'').trim().toUpperCase();
  if (!itemIdForLock) return { status:'error', message:'ID Item kosong' };

  var lock = acquirePerItemLock_(itemIdForLock, 15000); // tunggu maks 15dtk (sama seperti timeout lama)
  if (!lock.ok) {
    return { status:'error', message:'Server sibuk memproses item ini, banyak transaksi bersamaan. Coba lagi sebentar.' };
  }
  try {
    // DOUBLE-CHECK di dalam lock: cegah 2 retry hampir bersamaan yang sama-sama lolos fast
    // path di atas sebelum salah satu sempat nulis cache -- sekarang exclusive lewat lock,
    // jadi requestId yang sama tidak mungkin diproses appendRow dua kali.
    if (cache) {
      var cachedLocked = cache.get(cacheKey);
      if (cachedLocked) {
        try { return JSON.parse(cachedLocked); } catch(e) {}
      }
    }

    var itemId      = itemIdForLock;
    var jenis       = String(params.jenis||'').toUpperCase();
    // FIX SEDANG: validasi qty angka finite & dalam batas wajar (1 .. 1e9)
    var qtyRaw = params.qty;
    var qty = (typeof qtyRaw === 'number') ? qtyRaw : parseFloat(qtyRaw);
    if (!isFinite(qty) || qty <= 0 || qty > 1e9) {
      return { status:'error', message:'Qty harus angka lebih dari 0 dan tidak lebih dari 1.000.000.000' };
    }
    var rak         = String(params.rak||'').trim().toUpperCase();
    var vendor      = String(params.vendor||'').trim();
    var noReferensi = String(params.noReferensi||'').trim();
    var keterangan  = String(params.keterangan||'');
    // FIX F5-AUTH: kalau verifiedAdmin ada (identitas dari RDI_Accounts, lihat doPost),
    // itu yang dipakai -- TIDAK BISA dipalsukan client karena datang dari lookup server
    // berbasis editorKey yang sudah divalidasi. Kalau tidak ada (masih mode EDITOR_KEY tunggal
    // lama, belum setup akun per-orang), tetap terima string client apa adanya seperti
    // sebelumnya -- itu batas maksimal yang bisa diverifikasi tanpa akun per-orang.
    var admin       = String(params.verifiedAdmin || params.admin || 'Admin');

    if (jenis!=='MASUK'&&jenis!=='KELUAR'&&jenis!=='PINDAH') return { status:'error', message:'Jenis harus MASUK, KELUAR, atau PINDAH' };
    if (qty<=0) return { status:'error', message:'Qty harus lebih dari 0' };
    if (!rak) return { status:'error', message:'RAK/lokasi wajib diisi' };
    // Normalisasi rak: trim + uppercase saja. TIDAK ada whitelist Master_Rak yang
    // ditegakkan (lihat normalizeRak_) - dipakai demi kompatibilitas data lama.
    rak = normalizeRak_(rak);

    // v5.31 PINDAH: rak TUJUAN=params.rak, rak ASAL=params.rakAsal. Total saldo item
    // TIDAK berubah (tidak ada updateSaldo) -- hanya distribusi Stok_Per_Rak.
    var rakAsal = normalizeRak_(params.rakAsal||'');
    if (jenis==='PINDAH' && !rakAsal) return { status:'error', message:'Rak asal wajib diisi untuk PINDAH' };
    if (jenis==='PINDAH' && rakAsal===rak) return { status:'error', message:'Rak tujuan harus berbeda dari rak asal' };

    var itemResult = getItemById(itemId);
    if (itemResult.status!=='ok') return itemResult;
    var item = itemResult.item; rak=(jenis==='PINDAH')?_kanonikRak(item,rak):rak; if(jenis==='PINDAH') rakAsal=_kanonikRak(item,rakAsal);

    // PINDAH: asal dicatat di Keterangan "PINDAH DARI: <asal>" (di-parse saat rebuild
    // Stok_Per_Rak). safeCell_ di sini karena gate menuntut guard di awal fungsi.
    var ketLog = keterangan;
    if (jenis==='PINDAH') ketLog = 'PINDAH DARI: ' + rakAsal + (keterangan ? ' | ' + keterangan : '');
    ketLog = safeCell_(ketLog);

    // PP-02: item yang sudah diarsipkan tidak boleh ditransaksikan lagi (MASUK maupun KELUAR) --
    // harus diaktifkan kembali dulu dari halaman detail item.
    if (item.status === 'Arsip') {
      return { status:'error', message:'Item '+itemId+' sudah diarsipkan dan tidak bisa ditransaksikan. Aktifkan kembali dulu dari halaman detail item.' };
    }

    var saldoSebelumTotal = item.saldo;
    var saldoSebelumRak = 0;
        // v5.31 PINDAH: cek kecukupan stok di rak ASAL, bukan rak tujuan.
        var rakKeyTrim = textMarkerStrip_(jenis==='PINDAH' ? rakAsal : rak);
    item.rakBreakdown.forEach(function(rb){ if(textMarkerStrip_(rb.rak)===rakKeyTrim) saldoSebelumRak = rb.qty; });

    /* v5.32 FALLBACK LOKASI: banyak item lama tidak punya baris Stok_Per_Rak sama sekali
       (log MASUK lama tanpa RAK -- 360 item berstok, bukti audit 2026-11-16) atau
       breakdown-nya tidak menutup saldo total (baris rak "-" negatif hasil KELUAR
       placeholder, 124 baris). Validasi per-rak kaku membuat KELUAR/PINDAH item itu
       selalu ditolak ("Saldo rak ini: 0"). Aturan: kalau breakdown rak TIDAK menutup
       saldo total DAN rak asal/tujuan tidak punya saldo tercatat (>0), validasi
       terhadap saldo TOTAL -- sisa stok yang lokasinya belum terekam boleh diambil
       dari lokasi yang operator ketik. Item dengan data rak lengkap tetap divalidasi
       per-rak seperti biasa. Penulisan Stok_Per_Rak mengikuti (lihat blok update). */
    var _breakdownSum = 0;
    item.rakBreakdown.forEach(function(rb){ _breakdownSum += parseFloat(rb.qty)||0; });
    var _rakLengkap = Math.abs(_breakdownSum - saldoSebelumTotal) < 0.001;
    var _ambilDariSisa = (jenis==='KELUAR'||jenis==='PINDAH') && !_rakLengkap && saldoSebelumRak <= 0;

    if (jenis==='KELUAR'||jenis==='PINDAH') {
      if (_ambilDariSisa) {
        if (qty>saldoSebelumTotal)
          return { status:'error', message:'Stok tidak cukup. Saldo item: '+saldoSebelumTotal+' '+item.unit+' (lokasi rak item ini belum terekam)' };
      } else if (qty>saldoSebelumRak) {
        return { status:'error', message:'Stok di rak '+rakKeyTrim+' tidak cukup. Saldo rak ini: '+saldoSebelumRak+' '+item.unit };
      }
    }

    var saldoSesudahTotal = jenis==='MASUK' ? saldoSebelumTotal+qty : (jenis==='KELUAR' ? saldoSebelumTotal-qty : saldoSebelumTotal);

    var ss  = SpreadsheetApp.getActiveSpreadsheet();
    var trx = ss.getSheetByName(SHEET_TRANSAKSI);
    if (!trx) return { status:'error', message:'Sheet Transaksi_Log tidak ditemukan' };

    trx.appendRow([
      new Date(), itemId, safeCell_(item.nama), safeCell_(item.spec||''),
      jenis, qty, safeCell_(rak), safeCell_(vendor), safeCell_(noReferensi),
      saldoSebelumTotal, saldoSesudahTotal, ketLog, safeCell_(admin)
    ]);
    // AUDIT FIX T-16/T-17 (v5.19): invalidasi cache getCachedTrxLogRawRows_() supaya
    // getLastVendorRefMap()/getDashboard() berikutnya tidak memakai data yg sudah
    // basi (sebelum transaksi baru ini) walau masih dalam window TTL 45 detik.
    invalidateTrxLogCache_();

    // FIX v5.12 (F-01): dulu kedua panggilan ini dianggap SELALU sukses -- kalau salah
    // satu gagal (menelan error via try/catch internal + console.log), postTransaksi
    // tetap lanjut & balikin status:'ok' seolah tidak terjadi apa-apa, padahal
    // Transaksi_Log sudah bertambah tapi Stok_Saldo/Stok_Per_Rak tidak. Sekarang
    // appendRow di atas TETAP dianggap sumber kebenaran (tidak di-rollback -- rollback
    // manual lebih berisiko daripada membiarkan), tapi kegagalan sync saldo ditangkap
    // eksplisit, dicatat ke Sync_Errors, dan dilaporkan ke frontend lewat saldoSyncOk.
    // FIX SEDANG: kalau saldo sync gagal → status 'partial' (bukan 'ok')
    // supaya frontend tahu transaksi tidak sepenuhnya sinkron.
    var saldoSyncOk = true;
    var saldoSyncError = '';
    // FIX TINGGI: script lock singkat di sekitar updateSaldo+updateRakSaldo
    // supaya dua transaksi item berbeda tidak interleaved tulis ke sheet yang sama.
    var saldoLock = LockService.getScriptLock();
    var saldoLockOk = false;
    try { saldoLock.waitLock(10000); saldoLockOk = true; } catch(lockErr) {
      saldoSyncOk = false;
      saldoSyncError = 'Lock timeout saat update saldo. ';
    }
    try {
      if (saldoLockOk) {
        if (jenis==='PINDAH') {
          // v5.31 PINDAH: total saldo item TIDAK berubah -- TIDAK ada updateSaldo.
          // Distribusi rak: asal -qty (delta KELUAR), tujuan +qty (delta MASUK).
          try {
            // v5.32: rak asal tanpa saldo tercatat (_ambilDariSisa) -> tidak ada baris
            // yg valid utk didekrement; recalculate membuang entri rak keluar-saja,
            // jadi jalur incremental & rebuild tetap menghasilkan Stok_Per_Rak sama.
            if (!_ambilDariSisa) updateRakSaldo(itemId, rakAsal, 'KELUAR', qty);
          } catch(e) {
            saldoSyncOk = false;
            saldoSyncError += e.message + '. ';
          }
          try {
            updateRakSaldo(itemId, rak, 'MASUK', qty);
          } catch(e) {
            saldoSyncOk = false;
            saldoSyncError += e.message + '. ';
          }
        } else {
          try {
            updateSaldo(itemId, item.nama, item.unit, jenis, qty);
          } catch(e) {
            saldoSyncOk = false;
            saldoSyncError += e.message + '. ';
          }
          try {
            // v5.32: KELUAR dari rak tanpa saldo tercatat -> skip tulis (lihat _ambilDariSisa);
            // MASUK tetap menulis -- itu jalur lokasi item mulai terekam.
            if (!(jenis==='KELUAR' && _ambilDariSisa)) updateRakSaldo(itemId, rak, jenis, qty);
          } catch(e) {
            saldoSyncOk = false;
            saldoSyncError += e.message + '. ';
          }
        }
      }
    } finally {
      if (saldoLockOk) { try { saldoLock.releaseLock(); } catch(e2) {} }
    }
    if (!saldoSyncOk) logSyncError_('postTransaksi', itemId, saldoSyncError);

    var result = {
      // FIX SEDANG: status 'partial' kalau saldo tidak sinkron (bukan 'ok')
      status: saldoSyncOk ? 'ok' : 'partial',
      message: saldoSyncOk
        ? 'Transaksi berhasil'
        : 'Transaksi tersimpan di Transaksi_Log, TAPI Stok_Saldo/Stok_Per_Rak GAGAL disinkronkan. Hubungi admin utk jalankan Kalkulasi Ulang Stok.',
      saldoSebelum:saldoSebelumTotal, saldoSesudah:saldoSesudahTotal,
      unit:item.unit, namaItem:item.nama, rak:rak,
      rakAsal: jenis==='PINDAH' ? rakAsal : '',
      saldoSyncOk: saldoSyncOk
    };
    if (!saldoSyncOk) result.saldoSyncWarning = saldoSyncError;
    result.dataRevision = String(bumpDataRevision_());

    // Simpan hasil SUKSES ke cache 6 jam (21600dtk = batas maksimum CacheService) supaya
    // retry berikutnya dgn requestId yg sama (mis. response putus di jalan) dapat hasil
    // identik ini, bukan appendRow baru. Error TIDAK di-cache dgn sengaja -- request yang
    // gagal validasi (mis. stok kurang) aman & lebih benar untuk dievaluasi ulang dari data
    // terbaru saat retry, bukan diblok mengulang error lama yang mungkin sudah tidak relevan.
    if (cache) {
      try { cache.put(cacheKey, JSON.stringify(result), 21600); } catch(e) {}
    }

    return result;
  } catch(err) {
    // FIX TINGGI: jangan bocorkan err.message
    console.error('postTransaksi error: ' + (err && err.stack ? err.stack : err));
    // uncertain:true - catch ini berada SETELAH trx.appendRow() di atas, jadi barisnya
    // MUNGKIN sudah tercatat di Transaksi_Log. Client wajib menahan entri outbox dan
    // mencoba lagi, bukan menganggap transaksi gagal lalu operator input ulang (duplikat).
    return genericError_('postTransaksi', true);
  } finally {
    lock.release();
  }
}

// Normalisasi rak: trim + uppercase. TIDAK ada whitelist yang ditegakkan.
//
// FIX DBG-05 (2026-10-13): versi sebelumnya punya blok "whitelist" yang kedua
// cabangnya sama-sama mengembalikan nilai yang sama (`return rak`) - jadi seluruh blok
// itu dead code, termasuk pemindaian Master_Rak dan pemanggilan getItemById() (yang
// membaca Master_Item + getSaldoFullMap + getRakBreakdown + getLastVendorRefMap).
// Akibatnya satu postTransaksi melakukan 3 pembacaan sebesar ledger hanya untuk
// menghitung nilai yang dibuang, DI DALAM lock per-item 15 detik. Plus kodenya
// terbaca seperti ada validasi padahal tidak ada; komentar pemanggilnya pun menulis
// "whitelist terhadap Master_Rak".
//
// Keputusan sadar: TIDAK ditegakkan, demi menjaga kompatibilitas data lama - rak yang
// belum pernah masuk Master_Rak harus tetap bisa dipakai. Kalau suatu saat butuh
// whitelist sungguhan: return error di sini, dan perbarui komentar pemanggil.
function normalizeRak_(rawRak) {
  return String(rawRak || '').trim().toUpperCase();
}

// v5.32.3 KANONIK RAK: lokasi fisik yang sama sering diketik beda spasi
// ("3 - J" vs "3 -J"). Kalau rak yang diketik berbenturan dengan TEPAT SATU
// nama rak terekam item ini (ignore spasi), pakai bentuk terekam.
function _kanonikRak(item, typed){
  var k = String(typed||'').replace(/\s+/g,'').toUpperCase();
  if (!k) return typed;
  var hits = [];
  item.rakBreakdown.forEach(function(rb){
    var nm = textMarkerStrip_(rb.rak);
    if (String(nm||'').replace(/\s+/g,'').toUpperCase() === k) hits.push(nm);
  });
  return hits.length===1 ? hits[0] : typed;
}

// ============================================================
//  UPDATE STOK_SALDO (total per item, replay dari Transaksi_Log)
//  Kolom Transaksi_Log: idx1=ID_Item, idx4=Jenis, idx5=Qty (posisi
//  ini sama seperti skema lama, jadi logic replay tidak berubah)
// ============================================================
function updateSaldo(itemId, nama, unit, jenis, qty) {
  // FIX TINGGI: guard formula injection utk kolom teks
  nama = safeCell_(nama);
  unit = safeCell_(unit);
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var saldo = ss.getSheetByName(SHEET_SALDO);
    if (!saldo) throw new Error('Sheet '+SHEET_SALDO+' tidak ditemukan. Jalankan setupSheets() atau recalculateAllSaldo().');

    var masukDelta  = jenis==='MASUK'  ? qty : 0;
    var keluarDelta = jenis==='KELUAR' ? qty : 0;

    var foundRow = -1;
    var curMasuk = 0, curKeluar = 0;
    var lastRow  = saldo.getLastRow();
    if (lastRow >= 2) {
      // PERF v5.4: baris di sini = jumlah ITEM (kecil, stabil), BUKAN jumlah transaksi.
      // Dulu fungsi ini scan ULANG SELURUH Transaksi_Log tiap kali ada 1 transaksi baru --
      // makin banyak transaksi menumpuk, makin lambat tiap kali user simpan transaksi baru
      // (O(total transaksi sepanjang masa) per POST). Sekarang cukup ambil saldo lama +
      // tambah/kurang delta transaksi ini saja -- O(jumlah item), tidak tumbuh seiring waktu.
      var existing = saldo.getRange(2,1,lastRow-1,6).getValues();
      var idx = findRowIndex(existing, [[COL_SALDO.ID, itemId]]);
      if (idx >= 0) {
        foundRow  = idx+2;
        curMasuk  = parseFloat(existing[idx][COL_SALDO.TOTAL_MASUK])||0;
        curKeluar = parseFloat(existing[idx][COL_SALDO.TOTAL_KELUAR])||0;
      }
    }

    var newMasuk  = curMasuk + masukDelta;
    var newKeluar = curKeluar + keluarDelta;
    var rowData = [itemId, nama, unit, newMasuk, newKeluar, newMasuk-newKeluar];
    if (foundRow>0) saldo.getRange(foundRow,1,1,6).setValues([rowData]);
    else saldo.appendRow(rowData);
  } catch(e) {
    // FIX v5.12 (F-01): dulu cuma console.log (tidak ada yang lihat di production,
    // dan postTransaksi() tetap lanjut seolah sukses). Sekarang dilempar balik supaya
    // caller (postTransaksi) tahu update saldo GAGAL dan bisa menangani secara eksplisit.
    throw new Error('updateSaldo gagal utk item ' + itemId + ': ' + e.message);
  }
}

// ============================================================
//  UPDATE STOK_PER_RAK (saldo per lokasi, replay dari Transaksi_Log
//  di-filter itemId DAN rak sekaligus)
// ============================================================
function updateRakSaldo(itemId, rak, jenis, qty) {
  // BUG-1 (2026-10-15): versi lama men-corrupt nilai rak di baris pertama
  // fungsi ini, lalu memakai hasil_corrupt itu sebagai kunci findRowIndex().
  // Untuk RAK berawalan - + = @ (mis. placeholder "-") bentuk yang dicari
  // tidak lagi sama dengan bentuk yang tersimpan -> idx = -1 -> appendRow()
  // tiap transaksi -> Stok_Per_Rak pecah jadi banyak baris untuk 1 item+rak.
  //
  // Sekarang: rak dipakai apa adanya untuk MENCARI (lewat findRowIndexLoose
  // yang menormalkan tanda kutip), dan baru diproteksi saat MENULIS.
  var rakKey = rak;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_RAK_SALDO);
    if (!sh) throw new Error('Sheet '+SHEET_RAK_SALDO+' tidak ditemukan. Jalankan setupSheets() atau recalculateAllSaldo().');

    var delta = jenis==='MASUK' ? qty : -qty;

    var foundRow = -1;
    var curQty = 0;
    var lastRow = sh.getLastRow();
    if (lastRow >= 2) {
      // PERF v5.4: baris di sini = kombinasi item x rak (kecil, stabil), bukan jumlah transaksi.
      // Sama seperti updateSaldo -- dulu full replay Transaksi_Log tiap transaksi, sekarang O(1) delta.
      var existing = sh.getRange(2,1,lastRow-1,3).getValues();
      var idx = findRowIndexLoose(existing, [[COL_RAK_SALDO.ID, itemId], [COL_RAK_SALDO.RAK, rakKey]]);
      if (idx >= 0) {
        foundRow = idx+2;
        curQty = parseFloat(existing[idx][COL_RAK_SALDO.QTY])||0;
      }
    }

    var newQty = curQty + delta;
    var rowData = [itemId, safeCell_(rak), newQty];
    if (foundRow>0) sh.getRange(foundRow,1,1,3).setValues([rowData]);
    else sh.appendRow(rowData);
  } catch(e) {
    // FIX v5.12 (F-01): sama seperti updateSaldo - lempar balik, jangan cuma console.log.
    throw new Error('updateRakSaldo gagal utk item ' + itemId + ' rak ' + rak + ': ' + e.message);
  }
}

// ============================================================
//  LOG SYNC ERROR (baru - v5.12, fix F-01)
//  Dulu kegagalan updateSaldo/updateRakSaldo hanya console.log (hilang,
//  tidak ada yang lihat di production). Sekarang dicatat ke sheet supaya
//  admin bisa lihat & tindak lanjuti (jalankan recalculateAllSaldo utk
//  item yg gagal), sekaligus jadi jejak audit kapan & kenapa gagal.
// ============================================================
function logSyncError_(context, itemId, message) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_SYNC_ERRORS);
    if (!sh) {
      sh = ss.insertSheet(SHEET_SYNC_ERRORS);
      sh.getRange(1,1,1,4).setValues([['Timestamp','Context','ID_Item','Message']]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), context, itemId, message]);
  } catch(e) {
    // Kalaupun logging ini sendiri gagal, jangan sampai bikin postTransaksi ikut crash --
    // console.log tetap dipakai sbg fallback terakhir, bukan sbg mekanisme utama lagi.
    console.log('logSyncError_ gagal: ' + e.message);
  }
}

// ============================================================
//  GET ALL HISTORY / GET HISTORY (Transaksi_Log 13 kolom)
// ============================================================
// Map id -> Unit (kolom 7 Master_Item), dipakai getAllHistory/getHistory supaya
// setiap baris riwayat transaksi tahu satuannya tanpa perlu simpan Unit di Transaksi_Log.
function getItemUnitMap() {
  var map = {};
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER);
    if (sheet && sheet.getLastRow() >= 2) {
      var data = sheet.getRange(2, 1, sheet.getLastRow()-1, 7).getValues();
      data.forEach(function(r){
        var id = String(r[COL_MASTER.ID]||'').trim().toUpperCase();
        if (id) map[id] = String(r[COL_MASTER.UNIT]||'');
      });
    }
  } catch(e) {}
  return map;
}

function getAllHistory(limit) {
  try {
    var ss  = SpreadsheetApp.getActiveSpreadsheet();
    var trx = ss.getSheetByName(SHEET_TRANSAKSI);
    if (!trx || trx.getLastRow()<2) return { status:'ok', rows:[], total:0 };

    limit = parseInt(limit) || 200;

    // PERF v5.9 (Fix P1 audit finding: getAllHistory scan seluruh sheet): dulu
    // fungsi ini SELALU baca SELURUH Transaksi_Log (getRange dari baris 2 sampai
    // getLastRow()) lalu baru dipotong ke `limit` di akhir -- artinya cost baca
    // tumbuh terus seiring jumlah transaksi sepanjang masa (O(total transaksi)),
    // padahal endpoint ini cuma butuh N transaksi TERBARU. Karena Transaksi_Log
    // selalu ditulis kronologis via appendRow() (lihat postTransaksi), N transaksi
    // terbaru SELALU berada di N baris PALING BAWAH sheet -- jadi cukup baca
    // `limit` baris terakhir saja. Hasil akhir (isi, urutan newest-first, dan
    // pembatasan ke `limit`) IDENTIK dengan sebelumnya, hanya cost baca yang
    // berubah dari O(total transaksi) menjadi O(limit) yang konstan.
    var lastRow        = trx.getLastRow();
    var totalDataRows  = lastRow - 1;
    var rowsToRead      = Math.min(limit, totalDataRows);
    var startRow        = lastRow - rowsToRead + 1;

    var data = trx.getRange(startRow, 1, rowsToRead, 13).getValues();
    var unitMap = getItemUnitMap();
    var rows = [];

    data.forEach(function(row){
      var idKey = String(row[COL_TRX.ID]||'').trim().toUpperCase();
      rows.push({
        timestamp:fmtDateTime(row[COL_TRX.TIMESTAMP]), itemId:String(row[COL_TRX.ID]),
        nama:String(row[COL_TRX.NAMA]), spec:String(row[COL_TRX.SPEC]),
        jenis:String(row[COL_TRX.JENIS]), qty:String(row[COL_TRX.QTY]),
        rak:textMarkerStrip_(row[COL_TRX.RAK]), vendor:String(row[COL_TRX.VENDOR]), noReferensi:String(row[COL_TRX.NO_REF]),
        saldoSebelum:String(row[COL_TRX.SALDO_SEBELUM]), saldoSesudah:String(row[COL_TRX.SALDO_SESUDAH]),
        keterangan:String(row[COL_TRX.KETERANGAN]), admin:String(row[COL_TRX.ADMIN]),
        unit: unitMap[idKey] || ''
      });
    });

    rows.reverse(); // newest-first, sama seperti perilaku lama

    return { status:'ok', rows:rows, total:rows.length };
  } catch(err) {
    console.error('getAllHistory error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAllHistory');
  }
}

function getHistory(itemId) {
  try {
    var ss  = SpreadsheetApp.getActiveSpreadsheet();
    var trx = ss.getSheetByName(SHEET_TRANSAKSI);
    var lastRow = trx ? trx.getLastRow() : 0;
    if (!trx || lastRow<2) return { status:'ok', rows:[], total:0 };

    itemId = String(itemId||'').trim().toUpperCase();
    // FIX v5.17 (F-07): dulu getRange(2,1,lastRow-1,13).getValues() baca SEMUA baris
    // + SEMUA kolom lalu filter di JS -- sekarang scan kolom ID_Item saja dulu (1 kolom),
    // baru ambil data 13-kolom lengkap UNTUK BARIS YANG COCOK SAJA lewat getRangeList.
    var rowNums = findMatchingRowNumbers_(trx, COL_TRX.ID, lastRow, itemId);
    var data = getRowsByNumbers_(trx, rowNums, 13);
    var unitMap = getItemUnitMap();
    var itemUnit = unitMap[itemId] || '';
    var rows = [];

    data.forEach(function(row){
      // Validasi numerik: kalau sel Saldo_Sebelum/Saldo_Sesudah ternyata berisi teks
      // (biasanya akibat edit manual di sheet yang menggeser kolom), JANGAN tampilkan
      // teks mentah itu seolah itu angka saldo -- tandai jelas sbg data tidak valid.
      var sSebelum = row[COL_TRX.SALDO_SEBELUM], sSesudah = row[COL_TRX.SALDO_SESUDAH];
      var sebelumNum = parseFloat(sSebelum), sesudahNum = parseFloat(sSesudah);
      var sebelumValid = String(sSebelum).trim()==='' || !isNaN(sebelumNum);
      var sesudahValid = String(sSesudah).trim()==='' || !isNaN(sesudahNum);
      rows.push({
        timestamp:fmtDateTime(row[COL_TRX.TIMESTAMP]), itemId:String(row[COL_TRX.ID]),
        nama:String(row[COL_TRX.NAMA]), spec:String(row[COL_TRX.SPEC]),
        jenis:String(row[COL_TRX.JENIS]), qty:String(row[COL_TRX.QTY]),
        rak:textMarkerStrip_(row[COL_TRX.RAK]), vendor:String(row[COL_TRX.VENDOR]), noReferensi:String(row[COL_TRX.NO_REF]),
        saldoSebelum: sebelumValid ? String(sSebelum) : '⚠ data tidak valid',
        saldoSesudah: sesudahValid ? String(sSesudah) : '⚠ data tidak valid',
        keterangan:String(row[COL_TRX.KETERANGAN]), admin:String(row[COL_TRX.ADMIN]),
        unit: itemUnit
      });
    });

    rows.reverse();
    return { status:'ok', rows:rows, total:rows.length };
  } catch(err) {
    console.error('getHistory error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getHistory');
  }
}

// ============================================================
//  ADD ITEM
//  Master_Item baru (identitas saja, 9 kolom). Kalau body.qty>0
//  dikirim (stok awal), dicatat sebagai transaksi MASUK pertama
//  -- BUKAN angka statis di Master_Item -- supaya konsisten
//  dgn prinsip "semua stok = transaksi", termasuk yg pertama kali.
// ============================================================
function addItem(body) {
  try {
    var requestId = String(body.requestId||'').trim();
    var cache     = requestId ? CacheService.getScriptCache() : null;
    var bodySig   = '';
    if (requestId) {
      try {
        var sigInput = JSON.stringify([
          String(body.nama||'').trim(),
          String(body.spec||'').trim(),
          String(body.user||'').trim(),
          String(body.bc||'').trim(),
          String(body.unit||'').trim(),
          String(body.kategori||'').trim(),
          parseInt(body.minStock,10)||0,
          String(body.qty||''),
          String(body.rak||'').trim().toUpperCase(),
          String(body.vendor||'').trim(),
          String(body.po||'').trim()
        ]);
        bodySig = Utilities.base64EncodeWebSafe(
          Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sigInput)
        ).substring(0, 16);
      } catch(e) { bodySig = 'nosig'; }
    }
    var cacheKey = requestId ? ('add_req_' + requestId + '_' + bodySig) : null;
    if (cache) {
      var cachedFast = cache.get(cacheKey);
      if (cachedFast) {
        try { return JSON.parse(cachedFast); } catch(e) {}
      }
    }

    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_MASTER);
    if (!sheet) return { status:'error', message:'Sheet Master_Item tidak ditemukan' };

    // FIX SEDANG: nama wajib diisi (backend, jangan hanya rely frontend)
    if (!String(body.nama||'').trim()) return { status:'error', message:'Nama item wajib diisi' };

    // FIX v5.18 (Audit #2): lock generateID() + appendRow()
    var newId, newNo, cachedResult = null;
    var idLock = LockService.getScriptLock();
    try {
      idLock.waitLock(15000);
    } catch(e) {
      return { status:'error', message:'Server sibuk memproses penambahan item lain. Coba lagi sebentar.' };
    }
    try {
      if (cache) {
        var cachedLocked = cache.get(cacheKey);
        if (cachedLocked) {
          try { cachedResult = JSON.parse(cachedLocked); } catch(e) {}
        }
      }
      if (!cachedResult) {
        newId = generateID();
        var lastRow = sheet.getLastRow();
        newNo = lastRow < 2 ? 1 : lastRow;

        var rowData = [
          newNo, newId,
          safeCell_(String(body.nama||'')), safeCell_(String(body.spec||'')),
          safeCell_(String(body.user||'')), safeCell_(String(body.bc||'')),
          safeCell_(String(body.unit||'')), safeCell_(String(body.kategori||'')),
          parseInt(body.minStock,10)||0
        ];
        sheet.appendRow(rowData);
        SpreadsheetApp.flush();
      }
    } finally {
      try { idLock.releaseLock(); } catch(e) {}
    }
    if (cachedResult) return cachedResult;

    // Stok awal (kalau diisi) -> jadi transaksi MASUK pertama, bukan kolom statis
    var qtyAwal = parseFloat(body.qty)||0;
    var stokAwalWarning = '';
    if (qtyAwal > 0) {
      var trxResult = postTransaksi({
        itemId: newId, jenis:'MASUK', qty: qtyAwal,
        rak: body.rak||'BELUM DITENTUKAN',
        vendor: body.vendor||'', noReferensi: body.po||'',
        keterangan: 'Stok awal saat item dibuat',
        verifiedAdmin: body.verifiedAdmin, admin: body.admin || 'Admin',
        requestId: requestId ? (requestId + '_init') : ''
      });
      if (!trxResult || (trxResult.status !== 'ok' && trxResult.status !== 'partial')) {
        stokAwalWarning = 'Item berhasil dibuat, TAPI stok awal (' + qtyAwal + ') GAGAL tersimpan sebagai transaksi: ' +
          (trxResult && trxResult.message ? trxResult.message : 'error tidak diketahui') +
          '. Silakan input transaksi MASUK manual utk stok awal item ini.';
      }
    }

    var res = { status:'ok', message:'Item berhasil ditambahkan', id:newId, no:newNo };
    if (stokAwalWarning) { res.status = 'partial'; res.message = stokAwalWarning; }
    res.dataRevision = String(bumpDataRevision_());
    if (cache) {
      try { cache.put(cacheKey, JSON.stringify(res), 21600); } catch(e) {}
    }
    return res;
  } catch(err) {
    console.error('addItem error: ' + (err && err.stack ? err.stack : err));
    return genericError_('addItem', true);
  }
}

// ============================================================
//  v5.22 - EXPORT EXCEL LENGKAP (format "kartu stok" lama, per-batch,
//  dikelompokkan per Kategori -- meniru struktur file lama
//  "Tools & Spare Part Inventory ....xlsx": tiap SHEET = 1 kategori,
//  tiap BARIS = 1 batch kedatangan (bukan 1 baris per item), dgn
//  kolom tanggal berisi Qty KELUAR pada tanggal itu (BUKAN saldo),
//  dan kolom terakhir "Stok Akhir" = sisa stok batch itu.
//
//  MASALAH YANG DIPECAHKAN: skema aktif (v5.0+) TIDAK menyimpan dari
//  batch mana suatu transaksi KELUAR diambil -- Transaksi_Log cuma
//  catat saldo AGREGAT per item. Supaya bisa direkonstruksi jadi
//  "kartu stok per kedatangan" seperti file lama, fungsi ini
//  MENYIMULASIKAN alokasi FIFO: tiap transaksi KELUAR dianggap
//  memotong stok dari batch MASUK yang paling TUA dulu (yang
//  remaining-nya belum 0), baru lanjut ke batch berikutnya kalau
//  batch itu habis. ASUMSI, bukan fakta tercatat -- kalau dulu
//  petugas gudang tidak selalu ambil barang FIFO, hasil rekonstruksi
//  ini bisa beda dari kondisi fisik aslinya. Simulasi selalu jalan
//  atas SELURUH riwayat Transaksi_Log (supaya Stok Akhir tiap batch
//  akurat) -- dateFrom/dateTo HANYA membatasi kolom tanggal mana yang
//  ditampilkan di sheet, tidak membatasi data yang disimulasikan.
//
//  Pengelompokan sheet: per NILAI Kategori di Master_Item (dinamis --
//  apa pun yang ada di data, bukan 4 nama sheet lama yang di-hardcode,
//  karena Master_Kategori sekarang bisa beda isi dari file lama).
//  Item tanpa Kategori diisi masuk ke grup "Lainnya".
//
//  Kolom User & BC/Non BC SELALU ditampilkan di semua sheet kategori
//  (penyederhanaan dari file lama yang dulu cuma punya kolom ini di
//  sheet Consumable & Indirect) -- karena field ini sekarang melekat
//  di SETIAP item apa pun kategorinya, bukan cuma sebagian.
//
//  Params:
//   dateFrom, dateTo : string 'yyyy-MM-dd', OPSIONAL. Kosong keduanya
//                      berarti semua tanggal KELUAR ditampilkan.
// ============================================================
function getExportData(dateFrom, dateTo) {
  try {
    var fromTs = dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : null;
    var toTs   = dateTo   ? new Date(dateTo + 'T23:59:59').getTime()   : null;

    var ss     = SpreadsheetApp.getActiveSpreadsheet();
    var master = ss.getSheetByName(SHEET_MASTER);
    var trx    = ss.getSheetByName(SHEET_TRANSAKSI);

    // --- 1) Info identitas item (nama, spec, user, bc, unit, kategori, status) ---
    var itemInfo = {}; // id -> {nama, spec, user, bc, unit, kategori, status}
    if (master && master.getLastRow() >= 2) {
      var mCols = Math.max(9, Math.min(10, master.getLastColumn()));
      var mData = master.getRange(2,1,master.getLastRow()-1,mCols).getValues();
      mData.forEach(function(r){
        var id = String(r[COL_MASTER.ID]||'').trim().toUpperCase();
        if (!id) return;
        itemInfo[id] = {
          nama: String(r[COL_MASTER.NAMA]||''),
          spec: String(r[COL_MASTER.SPEC]||''),
          user: String(r[COL_MASTER.USER]||''),
          bc: String(r[COL_MASTER.BC]||''),
          unit: String(r[COL_MASTER.UNIT]||''),
          kategori: String(r[COL_MASTER.KATEGORI]||'').trim() || 'Lainnya',
          status: mCols >= 10 ? (String(r[COL_MASTER.STATUS]||'').trim() || 'Aktif') : 'Aktif'
        };
      });
    }

    // --- 2) Kumpulkan SELURUH transaksi per item, kronologis (untuk simulasi FIFO) ---
    var txByItem = {}; // id -> [{ts, jenis, qty, rak, rakAsal, vendor, noRef}]
    if (trx && trx.getLastRow() >= 2) {
      var tData = trx.getRange(2,1,trx.getLastRow()-1,13).getValues();
      tData.forEach(function(row){
        var id = String(row[COL_TRX.ID]||'').trim().toUpperCase();
        if (!id) return;
        var tsDate = row[COL_TRX.TIMESTAMP];
        var ts = tsDate instanceof Date ? tsDate.getTime() : 0;
        var jenis = String(row[COL_TRX.JENIS]||'').toUpperCase();
        var rakAsal = '';
        if (jenis === 'PINDAH') {
          var mAsal = String(row[COL_TRX.KETERANGAN]||'').match(/^PINDAH DARI:\s*(.+?)(?:\s*\||$)/i);
          if (mAsal) rakAsal = textMarkerStrip_(mAsal[1]);
        }
        if (!txByItem[id]) txByItem[id] = [];
        txByItem[id].push({
          ts: ts,
          jenis: jenis,
          qty: parseFloat(row[COL_TRX.QTY])||0,
          rak: textMarkerStrip_(row[COL_TRX.RAK]),
          rakAsal: rakAsal,
          vendor: String(row[COL_TRX.VENDOR]||''),
          noRef: String(row[COL_TRX.NO_REF]||'')
        });
      });
    }

    // --- 3) Simulasi FIFO per item: pecah jadi batch (tiap MASUK = 1 batch),
    //         KELUAR memotong batch (prioritas rak sama, lalu fallback tertua),
    //         PINDAH memperbarui/memecah rak batch agar lokasi & stok per rak tetap akurat ---
    var sheetsMap   = {}; // kategori -> array of batch rows
    var dateColsMap = {}; // kategori -> { 'dd/MM/yyyy': true } (hanya dalam rentang filter)
    var seenIds     = {};

    Object.keys(txByItem).forEach(function(id){
      seenIds[id] = true;
      var info = itemInfo[id] || { nama:'', spec:'', user:'', bc:'', unit:'', kategori:'Lainnya', status:'Aktif' };
      var kategori = info.kategori || 'Lainnya';
      var txs = txByItem[id].slice().sort(function(a,b){ return a.ts - b.ts; });

      var batches = []; // {receivedTs, vendor, noRef, rak, qtyIn, remaining, keluarByDate:{}}
      txs.forEach(function(t){
        if (t.jenis === 'MASUK') {
          batches.push({
            receivedTs: t.ts, vendor: t.vendor, noRef: t.noRef, rak: t.rak,
            qtyIn: t.qty, remaining: t.qty, keluarByDate: {}
          });
        } else if (t.jenis === 'PINDAH') {
          var moveSisa = t.qty;
          var asalKey = String(t.rakAsal||'').trim().toUpperCase();
          var dstRak = t.rak || '-';
          var movedSplits = [];
          function moveFromBatch(b, take) {
            if (take <= 0) return;
            var hasOut = Object.keys(b.keluarByDate).length > 0;
            if (!hasOut && take >= b.remaining - 1e-9) {
              b.rak = dstRak;
            } else {
              b.qtyIn = Math.max(0, b.qtyIn - take);
              b.remaining = Math.max(0, b.remaining - take);
              movedSplits.push({
                receivedTs: b.receivedTs, vendor: b.vendor, noRef: b.noRef, rak: dstRak,
                qtyIn: take, remaining: take, keluarByDate: {}
              });
            }
          }
          if (asalKey) {
            for (var pi = 0; pi < batches.length && moveSisa > 1e-9; pi++) {
              var pb = batches[pi];
              if (pb.remaining <= 1e-9) continue;
              if (String(pb.rak||'').trim().toUpperCase() !== asalKey) continue;
              var tk = Math.min(pb.remaining, moveSisa);
              moveFromBatch(pb, tk);
              moveSisa -= tk;
            }
          }
          for (var pj = 0; pj < batches.length && moveSisa > 1e-9; pj++) {
            var pb2 = batches[pj];
            if (pb2.remaining <= 1e-9) continue;
            var tk2 = Math.min(pb2.remaining, moveSisa);
            moveFromBatch(pb2, tk2);
            moveSisa -= tk2;
          }
          for (var ms = 0; ms < movedSplits.length; ms++) batches.push(movedSplits[ms]);
        } else if (t.jenis === 'KELUAR') {
          var sisaKeluar = t.qty;
          var dateKey = fmtDate(new Date(t.ts));
          var outRakKey = String(t.rak||'').trim().toUpperCase();
          function applyKeluar(b, take) {
            b.remaining -= take;
            sisaKeluar -= take;
            b.keluarByDate[dateKey] = (b.keluarByDate[dateKey]||0) + take;
            if ((!fromTs || t.ts >= fromTs) && (!toTs || t.ts <= toTs)) {
              if (!dateColsMap[kategori]) dateColsMap[kategori] = {};
              dateColsMap[kategori][dateKey] = true;
            }
          }
          if (outRakKey && outRakKey !== '-') {
            for (var bi = 0; bi < batches.length && sisaKeluar > 1e-9; bi++) {
              var b = batches[bi];
              if (b.remaining <= 1e-9) continue;
              if (String(b.rak||'').trim().toUpperCase() !== outRakKey) continue;
              applyKeluar(b, Math.min(b.remaining, sisaKeluar));
            }
          }
          for (var bj = 0; bj < batches.length && sisaKeluar > 1e-9; bj++) {
            var b2 = batches[bj];
            if (b2.remaining <= 1e-9) continue;
            applyKeluar(b2, Math.min(b2.remaining, sisaKeluar));
          }
        }
      });

      if (!batches.length && info.status !== 'Arsip') {
        batches.push({ receivedTs: 0, vendor: '', noRef: '', rak: '-', qtyIn: 0, remaining: 0, keluarByDate: {} });
      }
      if (!sheetsMap[kategori]) sheetsMap[kategori] = [];
      batches.forEach(function(b){
        sheetsMap[kategori].push({
          idItem: id, nama: info.nama, spec: info.spec, user: info.user, bc: info.bc,
          vendor: b.vendor, noRef: b.noRef, receivedTs: b.receivedTs,
          rak: b.rak, qtyIn: b.qtyIn, unit: info.unit,
          keluarByDate: b.keluarByDate, stokAkhir: b.remaining
        });
      });
    });

    // Sertakan item aktif di Master_Item yang belum memiliki transaksi sama sekali
    Object.keys(itemInfo).forEach(function(id){
      if (seenIds[id]) return;
      var info = itemInfo[id];
      if (!info || info.status === 'Arsip') return;
      var kategori = info.kategori || 'Lainnya';
      if (!sheetsMap[kategori]) sheetsMap[kategori] = [];
      sheetsMap[kategori].push({
        idItem: id, nama: info.nama, spec: info.spec, user: info.user, bc: info.bc,
        vendor: '', noRef: '', receivedTs: 0,
        rak: '-', qtyIn: 0, unit: info.unit,
        keluarByDate: {}, stokAkhir: 0
      });
    });

    // --- 4) Susun output per kategori: urut baris per item lalu per tanggal
    //         kedatangan, urut kolom tanggal kronologis ---
    var sheetsOut = [];
    Object.keys(sheetsMap).sort().forEach(function(kategori){
      var rows = sheetsMap[kategori].sort(function(a,b){
        if (a.idItem !== b.idItem) return a.idItem < b.idItem ? -1 : 1;
        return a.receivedTs - b.receivedTs;
      });
      var dateCols = Object.keys(dateColsMap[kategori] || {}).sort(function(a,b){
        function toTsLocal(d){ var p=d.split('/'); return new Date(parseInt(p[2],10), parseInt(p[1],10)-1, parseInt(p[0],10)).getTime(); }
        return toTsLocal(a) - toTsLocal(b);
      });
      sheetsOut.push({
        kategori: kategori,
        dateColumns: dateCols,
        rows: rows.map(function(r, idx){
          return {
            no: idx+1, idItem: r.idItem, nama: r.nama, spec: r.spec,
            user: r.user, bc: r.bc, vendor: r.vendor, noReferensi: r.noRef,
            receivedDate: r.receivedTs ? fmtDate(new Date(r.receivedTs)) : '', rak: r.rak,
            qtyIn: r.qtyIn, unit: r.unit,
            keluarPerTanggal: r.keluarByDate, // { 'dd/MM/yyyy': qty } -- hanya tanggal yg ada KELUAR utk batch ini
            stokAkhir: r.stokAkhir
          };
        })
      });
    });

    return {
      status: 'ok',
      sheets: sheetsOut, // array of { kategori, dateColumns, rows }
      rangeInfo: { dateFrom: dateFrom || '(semua)', dateTo: dateTo || '(semua)' }
    };
  } catch(err) {
    console.error('getExportData error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getExportData');
  }
}

// ============================================================
//  SETUP SHEETS (jalankan 1x untuk instalasi baru)
// ============================================================
// Helper: pastikan 1 sheet master-list (Kategori/UOM/Vendor/Rak) ada,
// dengan header rapi (bergaya sama seperti sheet lain) + default value
// kalau sheet itu baru dibuat. Kalau sheet SUDAH ada & sudah berisi data,
// TIDAK disentuh sama sekali (aman dipanggil berulang kali).
function ensureMasterListSheet(name, defaults) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  var isNew = !sh;
  if (isNew) sh = ss.insertSheet(name);

  var header = String(sh.getRange(1,1).getValue()).trim().toLowerCase();
  if (header !== 'nilai') {
    sh.getRange(1,1).setValue('Nilai').setBackground('#5a3a8a').setFontColor('#ffffff').setFontWeight('bold');
    sh.setFrozenRows(1);
  }

  // Isi default HANYA kalau sheet baru dibuat & masih kosong (jangan timpa data yang sudah diisi user)
  if (isNew && defaults && defaults.length && sh.getLastRow() < 2) {
    sh.getRange(2,1,defaults.length,1).setValues(defaults.map(function(v){ return [v]; }));
  }
  return sh;
}

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var master = ss.getSheetByName(SHEET_MASTER);
  if (!master) master = ss.insertSheet(SHEET_MASTER);
  if (String(master.getRange(1,2).getValue()).trim().toLowerCase() !== 'id_item') {
    master.getRange(1,1,1,9).setValues([[
      'No','ID_Item','Nama Material','Spesifikasi',
      'User','BC/Non BC','Unit','Kategori','Min_Stock'
    ]]).setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    master.setFrozenRows(1);
    master.setColumnWidth(2,130);
  }

  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  if (!trx) trx = ss.insertSheet(SHEET_TRANSAKSI);
  if (String(trx.getRange(1,7).getValue()).trim().toLowerCase() !== 'rak') {
    trx.getRange(1,1,1,13).setValues([[
      'Timestamp','ID_Item','Nama_Item','Spesifikasi','Jenis','Qty',
      'RAK','Vendor','No_Referensi','Saldo_Sebelum','Saldo_Sesudah','Keterangan','Admin'
    ]]).setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    trx.setFrozenRows(1);
  }

  var sld = ss.getSheetByName(SHEET_SALDO);
  if (!sld) sld = ss.insertSheet(SHEET_SALDO);
  if (String(sld.getRange(1,1).getValue()).trim().toLowerCase() !== 'id_item') {
    sld.getRange(1,1,1,6).setValues([[
      'ID_Item','Nama Material','Unit','Total_Masuk','Total_Keluar','Saldo_Akhir'
    ]]).setBackground('#1a7a4a').setFontColor('#ffffff').setFontWeight('bold');
    sld.setFrozenRows(1);
  }

  var rakSld = ss.getSheetByName(SHEET_RAK_SALDO);
  if (!rakSld) rakSld = ss.insertSheet(SHEET_RAK_SALDO);
  if (String(rakSld.getRange(1,1).getValue()).trim().toLowerCase() !== 'id_item') {
    rakSld.getRange(1,1,1,3).setValues([[
      'ID_Item','RAK','Qty'
    ]]).setBackground('#7a5a1a').setFontColor('#ffffff').setFontWeight('bold');
    rakSld.setFrozenRows(1);
  }

  // Sheet master-list (dropdown) - dulu terpisah di setupMasterListSheets(), kini disatukan
  // di sini supaya SATU kali jalan setupSheets() sudah membuat SEMUA sheet yang dipakai aplikasi.
  ensureMasterListSheet(SHEET_KATEGORI, ['Tool','Consumable','Sparepart','Raw Material']);
  ensureMasterListSheet(SHEET_UOM,      ['Pcs','Set','Unit','Box','Kg','Liter']);
  ensureMasterListSheet(SHEET_VENDOR,   []); // tidak ada default universal, diisi manual/otomatis dari transaksi
  ensureMasterListSheet(SHEET_RAK,      []); // tidak ada default universal, diisi manual/otomatis dari transaksi

  // v5.20 - sheet utk modul Aset Sirkulasi (alat keluar-pakai-kembali-diasah-pakai lagi)
  setupAsetSheets();

  SpreadsheetApp.getUi().alert(
    '✅ Setup selesai! 11 sheet siap dipakai:\n'
    + '• ' + SHEET_MASTER + '\n• ' + SHEET_TRANSAKSI + '\n• ' + SHEET_SALDO + '\n• ' + SHEET_RAK_SALDO + '\n'
    + '• ' + SHEET_KATEGORI + '\n• ' + SHEET_UOM + '\n• ' + SHEET_VENDOR + '\n• ' + SHEET_RAK + '\n'
    + '• ' + SHEET_ASET_ITEM + '\n• ' + SHEET_ASET_UNIT + '\n• ' + SHEET_ASET_LOG
  );
}

// ============================================================
//  v5.20 - SETUP SHEET UTK MODUL ASET SIRKULASI
//  Dipanggil dari setupSheets() supaya satu kali klik setup tetap
//  membuat SEMUA sheet (termasuk yang lama) sekaligus.
//  Aman dijalankan berulang: kalau sheet & header sudah sesuai,
//  tidak melakukan apa-apa (tidak menimpa data yang sudah diisi).
// ============================================================
function setupAsetSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // --- Aset_Item: jenis alat (mirip Master_Item, tapi utk barang sirkulasi) ---
  var item = ss.getSheetByName(SHEET_ASET_ITEM);
  if (!item) item = ss.insertSheet(SHEET_ASET_ITEM);
  if (String(item.getRange(1,2).getValue()).trim().toLowerCase() !== 'kode_alat') {
    item.getRange(1,1,1,18).setValues([[
      'No','Kode_Alat','Nama_Alat','Brand','Cutting_Tool','Material','Spesifikasi',
      'Mesin_Default','Kode_Mesin_Default','Berat_Kg','UOM','Rak_Penyimpanan',
      'Vendor_Asah_Default','Rata2_Pemakaian_30Hari','Lead_Time_Asah_Ratarata',
      'Safety_Stock','Reorder_Point','Min_Stock'
    ]]).setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    item.setFrozenRows(1);
    item.setColumnWidth(2,130);
  }

  // --- Aset_Unit: satu baris = satu unit fisik alat ---
  var unit = ss.getSheetByName(SHEET_ASET_UNIT);
  if (!unit) unit = ss.insertSheet(SHEET_ASET_UNIT);
  if (String(unit.getRange(1,1).getValue()).trim().toLowerCase() !== 'unit_id') {
    unit.getRange(1,1,1,10).setValues([[
      'Unit_ID','Kode_Alat','Tanggal_Masuk','Regrind_Count','Status_Unit',
      'Lokasi_Saat_Ini','Kode_Mesin_Saat_Ini','Last_Event','Last_Cycle_ID','Last_Update'
    ]]).setBackground('#1a7a4a').setFontColor('#ffffff').setFontWeight('bold');
    unit.setFrozenRows(1);
    unit.setColumnWidth(1,150);
  }

  // --- Aset_Movement_Log: satu baris = satu event pergerakan unit (append-only) ---
  var log = ss.getSheetByName(SHEET_ASET_LOG);
  if (!log) log = ss.insertSheet(SHEET_ASET_LOG);
  if (String(log.getRange(1,2).getValue()).trim().toLowerCase() !== 'kode_alat') {
    log.getRange(1,1,1,12).setValues([[
      'Timestamp','Kode_Alat','Unit_ID','ID_Transaksi','Activity','Qty',
      'Cycle_ID','Counter','Kode_Mesin','Vendor','PIC','Keterangan'
    ]]).setBackground('#7a1a4a').setFontColor('#ffffff').setFontWeight('bold');
    log.setFrozenRows(1);
  }

  return { item: item, unit: unit, log: log };
}

// ============================================================
//  v5.20 - HELPER: generate Unit_ID berikutnya utk satu Kode_Alat
//  Format: {Kode_Alat}-{nomor urut 3 digit}, mis. Hau-SB-02-014
//  Dipanggil DI DALAM lock (lihat addAsetUnit) supaya tidak ada
//  2 request yang dapat nomor urut sama saat bersamaan.
// ============================================================
function generateAsetUnitId_(kodeAlat) {
  var ss   = SpreadsheetApp.getActiveSpreadsheet();
  var sh   = ss.getSheetByName(SHEET_ASET_UNIT);
  var last = sh.getLastRow();
  var maxNum = 0;
  if (last >= 2) {
    var rows = sh.getRange(2, 1, last - 1, 2).getValues(); // Unit_ID, Kode_Alat
    var prefix = String(kodeAlat).trim() + '-';
    rows.forEach(function(r) {
      var unitId = String(r[0] || '').trim();
      var kode   = String(r[1] || '').trim();
      if (textMarkerStrip_(kode) !== textMarkerStrip_(kodeAlat).trim()) return;
      if (unitId.indexOf(prefix) !== 0) return;
      var suffix = unitId.slice(prefix.length);
      var n = parseInt(suffix, 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    });
  }
  return String(kodeAlat).trim() + '-' + String(maxNum + 1).padStart(3, '0');
}

// ============================================================
//  v5.20 - HELPER: generate ID_Transaksi berikutnya utk Aset_Movement_Log
//  (nomor urut global, sederhana: lastRow-1 sheet log + 1). Dipanggil
//  DI DALAM lock yang sama dengan appendRow-nya (lihat addAsetUnit /
//  recordAsetMovement nanti) supaya tidak dobel.
// ============================================================
function generateAsetLogTrxId_() {
  // FIX RENDAH: sequence lebih aman - cari max numeric id di kolom pertama (bukan lastRow,
  // yang bisa bolong kalau ada baris terhapus), + Properties counter sbg fallback.
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ASET_LOG);
  if (!sh) return 1;
  var last = sh.getLastRow();
  if (last < 2) return 1;
  var vals = sh.getRange(2, 1, last-1, 1).getValues();
  var maxNum = 0;
  for (var i=0; i<vals.length; i++) {
    var n = parseInt(vals[i][0], 10);
    if (isFinite(n) && n > maxNum) maxNum = n;
  }
  // Properties counter utk kasus sheet kosong/bermasalah
  try {
    var props = PropertiesService.getScriptProperties();
    var propMax = parseInt(props.getProperty('ASET_LOG_TRX_SEQ')||'0', 10);
    if (isFinite(propMax) && propMax > maxNum) maxNum = propMax;
    props.setProperty('ASET_LOG_TRX_SEQ', String(maxNum + 1));
  } catch(e) {}
  return maxNum + 1;
}

// ============================================================
//  v5.20 - ADD ASET ITEM (jenis alat baru, mis. "Hau-SB-02")
//  body: { kodeAlat, namaAlat, brand, cuttingTool, material, spesifikasi,
//          mesinDefault, kodeMesinDefault, beratKg, uom, rakPenyimpanan,
//          vendorAsahDefault, safetyStock, reorderPoint, minStock }
// ============================================================
function addAsetItem(body) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_ASET_ITEM);
    if (!sh) return { status:'error', message:'Sheet ' + SHEET_ASET_ITEM + ' tidak ditemukan. Jalankan setupAsetSheets() dulu.' };

    var kodeAlat = String(body.kodeAlat || '').trim();
    if (!kodeAlat) return { status:'error', message:'Kode_Alat wajib diisi' };

    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(15000);
    } catch (e) {
      return { status:'error', message:'Server sibuk. Coba lagi sebentar.' };
    }
    try {
      // cek duplikat Kode_Alat
      var last = sh.getLastRow();
      if (last >= 2) {
        var existing = sh.getRange(2, COL_ASET_ITEM.KODE_ALAT + 1, last - 1, 1).getValues();
        for (var i = 0; i < existing.length; i++) {
          if (textMarkerStrip_(existing[i][0]).trim() === textMarkerStrip_(kodeAlat).trim()) {
            return { status:'error', message:'Kode_Alat "' + kodeAlat + '" sudah ada di ' + SHEET_ASET_ITEM };
          }
        }
      }
      var newNo = last < 2 ? 1 : last;
      var rowData = [
        newNo, safeCell_(kodeAlat),
        /* FIX BE-05 (2026-09-27): formula-injection guard - input user diawali = + - @ menjadi formula di Sheets. */
        safeCell_(String(body.namaAlat || '')), safeCell_(String(body.brand || '')),
        safeCell_(String(body.cuttingTool || '')), safeCell_(String(body.material || '')),
        safeCell_(String(body.spesifikasi || '')), safeCell_(String(body.mesinDefault || '')),
        safeCell_(String(body.kodeMesinDefault || '')), parseFloat(body.beratKg) || 0,
        safeCell_(String(body.uom || 'Pcs')), safeCell_(String(body.rakPenyimpanan || '')),
        safeCell_(String(body.vendorAsahDefault || '')), 0, 0, // Rata2_Pemakaian & Lead_Time_Asah dihitung nanti, bukan diinput manual
        parseFloat(body.safetyStock) || 0, parseFloat(body.reorderPoint) || 0,
        parseFloat(body.minStock) || 0
      ];
      sh.appendRow(rowData);
      SpreadsheetApp.flush();
    } finally {
      try { lock.releaseLock(); } catch (e) {}
    }

    return { status:'ok', kodeAlat: kodeAlat };
  } catch (err) {
    console.error('addAsetItem error: ' + (err && err.stack ? err.stack : err));
    return genericError_('addAsetItem');
  }
}

// ============================================================
//  v5.20 - ADD ASET UNIT (tambah unit fisik baru utk satu Kode_Alat,
//  mis. beli 5 saw blade baru dari jenis yg sudah terdaftar)
//  body: { kodeAlat, jumlah, tanggalMasuk, admin, verifiedAdmin }
//  Efek: N baris baru di Aset_Unit (Status_Unit=GUDANG) + N baris
//  event PEMBELIAN_BARU di Aset_Movement_Log (Counter=1, Cycle_ID=...-01)
// ============================================================
function addAsetUnit(body) {
  try {
    var ss       = SpreadsheetApp.getActiveSpreadsheet();
    var shUnit   = ss.getSheetByName(SHEET_ASET_UNIT);
    var shItem   = ss.getSheetByName(SHEET_ASET_ITEM);
    var shLog    = ss.getSheetByName(SHEET_ASET_LOG);
    if (!shUnit || !shItem || !shLog) {
      return { status:'error', message:'Sheet aset belum lengkap. Jalankan setupAsetSheets() dulu.' };
    }

    var kodeAlat = String(body.kodeAlat || '').trim();
    var jumlah   = parseInt(body.jumlah, 10) || 0;
    if (!kodeAlat) return { status:'error', message:'Kode_Alat wajib diisi' };
    if (jumlah < 1) return { status:'error', message:'Jumlah unit harus minimal 1' };

    // validasi Kode_Alat harus sudah terdaftar di Aset_Item (foreign key check)
    var lastItem = shItem.getLastRow();
    var itemAda = false;
    if (lastItem >= 2) {
      var kodeCol = shItem.getRange(2, COL_ASET_ITEM.KODE_ALAT + 1, lastItem - 1, 1).getValues();
      for (var i = 0; i < kodeCol.length; i++) {
        if (textMarkerStrip_(kodeCol[i][0]).trim() === textMarkerStrip_(kodeAlat).trim()) { itemAda = true; break; }
      }
    }
    if (!itemAda) return { status:'error', message:'Kode_Alat "' + kodeAlat + '" belum terdaftar di ' + SHEET_ASET_ITEM + '. Tambahkan lewat addAsetItem dulu.' };

    var admin = safeCell_(String(body.verifiedAdmin || body.admin || 'Admin')); /* FIX BE-05 */
    var tanggalMasuk = body.tanggalMasuk ? new Date(body.tanggalMasuk) : new Date();
    var now = new Date();

    var requestId = String(body.requestId || '').trim();
    var cache     = requestId ? CacheService.getScriptCache() : null;
    var cacheKey  = null;
    if (requestId) {
      var sigA = kodeAlat + '|' + jumlah + '|' + String(body.tanggalMasuk || '');
      try {
        sigA = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sigA)).substring(0, 16);
      } catch (e) { sigA = 'nosig'; }
      cacheKey = 'aset_add_' + requestId + '_' + sigA;
      try {
        var cachedFast = cache.get(cacheKey);
        if (cachedFast) return JSON.parse(cachedFast);
      } catch (e) {}
    }

    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(15000);
    } catch (e) {
      return { status:'error', message:'Server sibuk memproses penambahan unit lain. Coba lagi sebentar.' };
    }

    var createdUnitIds = [];
    try {
      if (cache && cacheKey) {
        try {
          var cachedLocked = cache.get(cacheKey);
          if (cachedLocked) return JSON.parse(cachedLocked);
        } catch (e) {}
      }
      var unitRows = [];
      var logRows  = [];
      var nextTrxId = generateAsetLogTrxId_();

      for (var n = 0; n < jumlah; n++) {
        var unitId = generateAsetUnitId_(kodeAlat);
        var cycleId = unitId + '-01';

        unitRows.push([
          unitId, safeCell_(kodeAlat), tanggalMasuk, 0, ASET_STATUS.GUDANG,
          'GUDANG', '', 'PEMBELIAN_BARU', cycleId, now
        ]);
        logRows.push([
          now, safeCell_(kodeAlat), unitId, nextTrxId, 'PEMBELIAN_BARU', 1,
          cycleId, 1, '', '', admin, 'Unit baru ditambahkan'
        ]);

        createdUnitIds.push(unitId);
        // penting: appendRow unitRows dulu satu-satu di dalam loop TIDAK kita lakukan --
        // generateAsetUnitId_ scan sheet secara langsung, jadi kalau belum ke-append,
        // unit berikutnya bisa dapat nomor yg sama. Makanya kita append tiap unit
        // SEGERA (bukan batch di akhir loop) supaya scan berikutnya melihatnya.
        shUnit.appendRow(unitRows[unitRows.length - 1]);
        nextTrxId += 1;
      }
      // log ditulis sebagai batch di akhir (append-only, urutan tidak kritikal utk generateAsetUnitId_)
      if (logRows.length) {
        shLog.getRange(shLog.getLastRow() + 1, 1, logRows.length, logRows[0].length).setValues(logRows);
      }
      SpreadsheetApp.flush();
    } finally {
      try { lock.releaseLock(); } catch (e) {}
    }

    var okRes = { status:'ok', kodeAlat: kodeAlat, unitIds: createdUnitIds, jumlah: createdUnitIds.length };
    if (cache && cacheKey) {
      try { cache.put(cacheKey, JSON.stringify(okRes), 21600); } catch (e) {}
    }
    return okRes;
  } catch (err) {
    console.error('addAsetUnit error: ' + (err && err.stack ? err.stack : err));
    return genericError_('addAsetUnit');
  }
}

// ============================================================
//  v5.20 - HELPER: cari baris unit di Aset_Unit berdasarkan Unit_ID
//  Return null kalau tidak ketemu, atau { rowNumber, values } (rowNumber = 1-based, sesuai sheet)
// ============================================================
function findAsetUnitRow_(unitId) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ASET_UNIT);
  var last = sh.getLastRow();
  if (last < 2) return null;
  var data = sh.getRange(2, 1, last - 1, 10).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][COL_ASET_UNIT.UNIT_ID] || '').trim() === String(unitId).trim()) {
      return { rowNumber: i + 2, values: data[i] };
    }
  }
  return null;
}

// ============================================================
//  v5.20 - HELPER: ambil nomor counter siklus asah dari Cycle_ID
//  mis. "Hau-SB-02-006-02" -> 2. Default 1 kalau format tidak cocok
//  (mis. unit lama/data belum lengkap).
// ============================================================
function parseCounterFromCycleId_(cycleId) {
  var m = String(cycleId || '').match(/-(\d+)$/);
  return m ? parseInt(m[1], 10) : 1;
}

// ============================================================
//  v5.20 - RECORD ASET MOVEMENT (inti logika: validasi state machine
//  + update Aset_Unit + append Aset_Movement_Log)
//  body: { unitId, activity, kodeMesin, vendor, keterangan, admin, verifiedAdmin }
//
//  Aturan lock: pakai LockService.getScriptLock() utk SELURUH fungsi
//  (bukan per-unit) -- konsisten dgn addAsetItem/addAsetUnit, dan
//  frekuensi transaksi aset jauh lebih rendah dari Transaksi_Log utama
//  jadi lock global di sini tidak jadi bottleneck.
// ============================================================
function recordAsetMovement(body) {
  try {
    var ss    = SpreadsheetApp.getActiveSpreadsheet();
    var shUnit = ss.getSheetByName(SHEET_ASET_UNIT);
    var shLog  = ss.getSheetByName(SHEET_ASET_LOG);
    if (!shUnit || !shLog) return { status:'error', message:'Sheet aset belum lengkap. Jalankan setupAsetSheets() dulu.' };

    var unitId   = String(body.unitId || '').trim();
    var activity = String(body.activity || '').trim();
    if (!unitId)   return { status:'error', message:'unitId wajib diisi' };
    if (!activity) return { status:'error', message:'activity wajib diisi' };

    var rule = ASET_TRANSITION_RULES[activity];
    if (!rule) return { status:'error', message:'Activity "' + activity + '" tidak dikenal. Activity yang sah: ' + Object.keys(ASET_TRANSITION_RULES).join(', ') };

    var admin = safeCell_(String(body.verifiedAdmin || body.admin || 'Admin')); /* FIX BE-05 */

    var requestId = String(body.requestId || '').trim();
    var cache     = requestId ? CacheService.getScriptCache() : null;
    var cacheKey  = null;
    if (requestId) {
      var sigM = JSON.stringify([unitId, activity, String(body.kodeMesin || ''), String(body.vendor || ''), String(body.keterangan || '')]);
      try {
        sigM = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sigM)).substring(0, 16);
      } catch (e) { sigM = 'nosig'; }
      cacheKey = 'aset_mov_' + requestId + '_' + sigM;
      try {
        var cachedFastM = cache.get(cacheKey);
        if (cachedFastM) return JSON.parse(cachedFastM);
      } catch (e) {}
    }

    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(15000);
    } catch (e) {
      return { status:'error', message:'Server sibuk memproses transaksi aset lain. Coba lagi sebentar.' };
    }

    try {
      if (cache && cacheKey) {
        try {
          var cachedLockedM = cache.get(cacheKey);
          if (cachedLockedM) return JSON.parse(cachedLockedM);
        } catch (e) {}
      }
      var found = findAsetUnitRow_(unitId);
      if (!found) return { status:'error', message:'Unit_ID "' + unitId + '" tidak ditemukan di ' + SHEET_ASET_UNIT };

      var row = found.values;
      var currentStatus = String(row[COL_ASET_UNIT.STATUS_UNIT] || '').trim();
      var currentLokasi = String(row[COL_ASET_UNIT.LOKASI_SAAT_INI] || '').trim();
      var currentCycleId = String(row[COL_ASET_UNIT.LAST_CYCLE_ID] || '').trim();
      var currentRegrind = parseInt(row[COL_ASET_UNIT.REGRIND_COUNT], 10) || 0;
      var kodeAlat = textMarkerStrip_(row[COL_ASET_UNIT.KODE_ALAT]).trim();

      // --- validasi transisi state machine ---
      if (activity === ASET_ACTIVITY.SCRAP_RUSAK) {
        if (currentStatus === ASET_STATUS.SCRAP) {
          return { status:'error', message:'Unit ' + unitId + ' sudah berstatus SCRAP sebelumnya.' };
        }
      } else if (activity === ASET_ACTIVITY.KARAT) {
        // selalu valid, hanya flag -- tidak ada pengecekan status
      } else {
        if (rule.validFrom.indexOf(currentStatus) === -1) {
          return { status:'error', message:
            'Tidak bisa melakukan "' + activity + '" pada unit ' + unitId +
            ' karena status saat ini adalah ' + currentStatus +
            ' (butuh salah satu dari: ' + rule.validFrom.join(', ') + ').' };
        }
      }

      // --- tentukan Cycle_ID & Counter baru ---
      var currentCounter = parseCounterFromCycleId_(currentCycleId);
      var newCounter, newCycleId;
      if (activity === ASET_ACTIVITY.KEMBALI_KE_GUDANG_TUMPUL) {
        newCounter = currentCounter + 1; // siklus asah baru dimulai
        newCycleId = unitId + '-' + String(newCounter).padStart(2, '0');
      } else {
        newCounter = currentCounter;
        newCycleId = currentCycleId || (unitId + '-01');
      }

      // --- tentukan status/lokasi/kode mesin baru ---
      var newStatus = rule.toStatus !== null ? rule.toStatus : currentStatus;
      var newLokasi = rule.toLokasi !== null ? rule.toLokasi : currentLokasi;
      var newKodeMesin = (newLokasi === 'MESIN') ? String(body.kodeMesin || '') : '';
      var newRegrind = currentRegrind + (activity === ASET_ACTIVITY.SELESAI_DIASAH ? 1 : 0);
      var now = new Date();

      // --- update baris di Aset_Unit ---
      shUnit.getRange(found.rowNumber, COL_ASET_UNIT.REGRIND_COUNT + 1, 1, 7).setValues([[
        newRegrind, newStatus, newLokasi, safeCell_(newKodeMesin), activity, newCycleId, now
      ]]);

      // --- append baris ke Aset_Movement_Log ---
      var trxId = generateAsetLogTrxId_();
      shLog.appendRow([
        now, kodeAlat, unitId, trxId, activity, 1,
        newCycleId, newCounter, /* FIX BE-05 (2026-09-27): formula guard utk kolom teks log */ safeCell_(String(body.kodeMesin || '')), safeCell_(String(body.vendor || '')),
        admin, safeCell_(String(body.keterangan || ''))
      ]);

      SpreadsheetApp.flush();

      var movRes = {
        status:'ok', unitId: unitId, activity: activity,
        statusSebelum: currentStatus, statusSesudah: newStatus,
        lokasiSesudah: newLokasi, cycleId: newCycleId, counter: newCounter
      };
      if (cache && cacheKey) {
        try { cache.put(cacheKey, JSON.stringify(movRes), 21600); } catch (e) {}
      }
      return movRes;
    } finally {
      try { lock.releaseLock(); } catch (e) {}
    }
  } catch (err) {
    console.error('recordAsetMovement error: ' + (err && err.stack ? err.stack : err));
    return genericError_('recordAsetMovement');
  }
}

// ============================================================
//  v5.20 - HELPER: hitung status kondisi stok (AMAN/KRITIS/HABIS)
//  berdasarkan qty siap pakai vs safety stock. Dihitung on-demand
//  setiap request, TIDAK disimpan sbg kolom statis di sheet manapun,
//  supaya tidak pernah basi (lihat desain §4).
// ============================================================
function computeStatusKondisi(siapPakai, safetyStock) {
  if (siapPakai <= 0) return 'HABIS';
  if (siapPakai < safetyStock) return 'KRITIS';
  return 'AMAN';
}

// ============================================================
//  v5.20 - HELPER: scan Aset_Unit sekali, hasilkan agregat per Kode_Alat
//  { kodeAlat: { total, gudang, dipakai, tumpul, diasah, scrap } }
//  Dipakai bersama oleh getAsetItemList() & getAsetDashboard() supaya
//  tidak scan sheet yang sama 2x dalam 1 request.
// ============================================================
function getAsetUnitAggregates_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ASET_UNIT);
  var agg = {};
  if (!sh) return agg;
  var last = sh.getLastRow();
  if (last < 2) return agg;

  var rows = sh.getRange(2, 1, last - 1, 10).getValues();
  rows.forEach(function(r) {
    var kodeAlat = textMarkerStrip_(r[COL_ASET_UNIT.KODE_ALAT]).trim();
    if (!kodeAlat) return;
    var status = String(r[COL_ASET_UNIT.STATUS_UNIT] || '').trim();
    if (!agg[kodeAlat]) agg[kodeAlat] = { total:0, gudang:0, dipakai:0, tumpul:0, diasah:0, scrap:0 };
    agg[kodeAlat].total++;
    if (status === ASET_STATUS.GUDANG)  agg[kodeAlat].gudang++;
    else if (status === ASET_STATUS.DIPAKAI) agg[kodeAlat].dipakai++;
    else if (status === ASET_STATUS.TUMPUL)  agg[kodeAlat].tumpul++;
    else if (status === ASET_STATUS.DIASAH)  agg[kodeAlat].diasah++;
    else if (status === ASET_STATUS.SCRAP)   agg[kodeAlat].scrap++;
  });
  return agg;
}

// ============================================================
//  v5.20 - GET ASET ITEM LIST (dashboard per jenis alat + status kondisi)
//  Return: daftar jenis alat, tiap baris sudah dilengkapi agregat
//  qty per status + status kondisi (AMAN/KRITIS/HABIS).
// ============================================================
function getAsetItemList() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_ASET_ITEM);
    if (!sh) return { status:'error', message:'Sheet ' + SHEET_ASET_ITEM + ' tidak ditemukan.' };

    var last = sh.getLastRow();
    var agg = getAsetUnitAggregates_();
    var list = [];
    if (last >= 2) {
      var rows = sh.getRange(2, 1, last - 1, 18).getValues();
      rows.forEach(function(r) {
        var kodeAlat = textMarkerStrip_(r[COL_ASET_ITEM.KODE_ALAT]).trim();
        if (!kodeAlat) return;
        var a = agg[kodeAlat] || { total:0, gudang:0, dipakai:0, tumpul:0, diasah:0, scrap:0 };
        var safetyStock = parseFloat(r[COL_ASET_ITEM.SAFETY_STOCK]) || 0;
        list.push({
          kodeAlat: kodeAlat,
          namaAlat: String(r[COL_ASET_ITEM.NAMA_ALAT] || ''),
          brand: String(r[COL_ASET_ITEM.BRAND] || ''),
          cuttingTool: String(r[COL_ASET_ITEM.CUTTING_TOOL] || ''),
          material: String(r[COL_ASET_ITEM.MATERIAL] || ''),
          spesifikasi: String(r[COL_ASET_ITEM.SPESIFIKASI] || ''),
          mesinDefault: String(r[COL_ASET_ITEM.MESIN_DEFAULT] || ''),
          rakPenyimpanan: String(r[COL_ASET_ITEM.RAK_PENYIMPANAN] || ''),
          vendorAsahDefault: String(r[COL_ASET_ITEM.VENDOR_ASAH_DEFAULT] || ''),
          safetyStock: safetyStock,
          reorderPoint: parseFloat(r[COL_ASET_ITEM.REORDER_POINT]) || 0,
          totalUnit: a.total,
          siapPakai: a.gudang,
          sedangDipakai: a.dipakai,
          menungguAsah: a.tumpul,
          sedangDiasah: a.diasah,
          scrap: a.scrap,
          statusKondisi: computeStatusKondisi(a.gudang, safetyStock)
        });
      });
    }
    return { status:'ok', data: list };
  } catch (err) {
    console.error('getAsetItemList error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetItemList');
  }
}

// ============================================================
//  v5.20 - GET ASET UNIT LIST (semua unit fisik utk satu Kode_Alat)
// ============================================================
function getAsetUnitList(kodeAlat) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_ASET_UNIT);
    if (!sh) return { status:'error', message:'Sheet ' + SHEET_ASET_UNIT + ' tidak ditemukan.' };

    var kode = String(kodeAlat || '').trim();
    var last = sh.getLastRow();
    var list = [];
    if (last >= 2) {
      var rows = sh.getRange(2, 1, last - 1, 10).getValues();
      rows.forEach(function(r) {
        if (kode && textMarkerStrip_(r[COL_ASET_UNIT.KODE_ALAT]).trim() !== textMarkerStrip_(kode).trim()) return;
        list.push({
          unitId: String(r[COL_ASET_UNIT.UNIT_ID] || ''),
          kodeAlat: textMarkerStrip_(r[COL_ASET_UNIT.KODE_ALAT]),
          tanggalMasuk: r[COL_ASET_UNIT.TANGGAL_MASUK],
          regrindCount: parseInt(r[COL_ASET_UNIT.REGRIND_COUNT], 10) || 0,
          statusUnit: String(r[COL_ASET_UNIT.STATUS_UNIT] || ''),
          lokasiSaatIni: String(r[COL_ASET_UNIT.LOKASI_SAAT_INI] || ''),
          kodeMesinSaatIni: String(r[COL_ASET_UNIT.KODE_MESIN_SAAT_INI] || ''),
          lastEvent: String(r[COL_ASET_UNIT.LAST_EVENT] || ''),
          lastCycleId: String(r[COL_ASET_UNIT.LAST_CYCLE_ID] || ''),
          lastUpdate: r[COL_ASET_UNIT.LAST_UPDATE]
        });
      });
    }
    return { status:'ok', data: list };
  } catch (err) {
    console.error('getAsetUnitList error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetUnitList');
  }
}

// ============================================================
//  v5.20 - GET ASET UNIT BY ID (detail satu unit)
// ============================================================
function getAsetUnitById(unitId) {
  try {
    var found = findAsetUnitRow_(unitId);
    if (!found) return { status:'error', message:'Unit_ID "' + unitId + '" tidak ditemukan.' };
    var r = found.values;
    return { status:'ok', data: {
      unitId: String(r[COL_ASET_UNIT.UNIT_ID] || ''),
      kodeAlat: textMarkerStrip_(r[COL_ASET_UNIT.KODE_ALAT]),
      tanggalMasuk: r[COL_ASET_UNIT.TANGGAL_MASUK],
      regrindCount: parseInt(r[COL_ASET_UNIT.REGRIND_COUNT], 10) || 0,
      statusUnit: String(r[COL_ASET_UNIT.STATUS_UNIT] || ''),
      lokasiSaatIni: String(r[COL_ASET_UNIT.LOKASI_SAAT_INI] || ''),
      kodeMesinSaatIni: String(r[COL_ASET_UNIT.KODE_MESIN_SAAT_INI] || ''),
      lastEvent: String(r[COL_ASET_UNIT.LAST_EVENT] || ''),
      lastCycleId: String(r[COL_ASET_UNIT.LAST_CYCLE_ID] || ''),
      lastUpdate: r[COL_ASET_UNIT.LAST_UPDATE]
    }};
  } catch (err) {
    console.error('getAsetUnitById error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetUnitById');
  }
}

// ============================================================
//  v5.20 - GET ASET MOVEMENT LOG (riwayat pergerakan 1 unit, terbaru dulu)
//  limit: opsional, default 50
// ============================================================
function getAsetMovementLog(unitId, limit) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_ASET_LOG);
    if (!sh) return { status:'error', message:'Sheet ' + SHEET_ASET_LOG + ' tidak ditemukan.' };

    var kode = String(unitId || '').trim();
    var last = sh.getLastRow();
    var list = [];
    if (last >= 2) {
      var rows = sh.getRange(2, 1, last - 1, 12).getValues();
      rows.forEach(function(r) {
        if (kode && String(r[COL_ASET_LOG.UNIT_ID] || '').trim() !== kode) return;
        list.push({
          timestamp: r[COL_ASET_LOG.TIMESTAMP],
          kodeAlat: textMarkerStrip_(r[COL_ASET_LOG.KODE_ALAT]),
          unitId: String(r[COL_ASET_LOG.UNIT_ID] || ''),
          idTransaksi: r[COL_ASET_LOG.ID_TRANSAKSI],
          activity: String(r[COL_ASET_LOG.ACTIVITY] || ''),
          cycleId: String(r[COL_ASET_LOG.CYCLE_ID] || ''),
          counter: parseInt(r[COL_ASET_LOG.COUNTER], 10) || 0,
          kodeMesin: String(r[COL_ASET_LOG.KODE_MESIN] || ''),
          vendor: String(r[COL_ASET_LOG.VENDOR] || ''),
          pic: String(r[COL_ASET_LOG.PIC] || ''),
          keterangan: String(r[COL_ASET_LOG.KETERANGAN] || '')
        });
      });
    }
    // terbaru dulu
    list.sort(function(a, b) { return new Date(b.timestamp) - new Date(a.timestamp); });
    var lim = parseInt(limit, 10) || 50;
    return { status:'ok', data: list.slice(0, lim) };
  } catch (err) {
    console.error('getAsetMovementLog error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetMovementLog');
  }
}

// ============================================================
//  v5.20 - GET ASET DASHBOARD (KPI global, setara "KPI CUTTING TOOL"
//  di contoh referensi: total, siap pakai, dipakai, tunggu asah,
//  diasah, + jumlah item berstatus kritis/habis)
// ============================================================
function getAsetDashboard() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var shItem = ss.getSheetByName(SHEET_ASET_ITEM);
    if (!shItem) return { status:'error', message:'Sheet ' + SHEET_ASET_ITEM + ' tidak ditemukan.' };

    var agg = getAsetUnitAggregates_();
    var totalUnit=0, siapPakai=0, dipakai=0, tungguAsah=0, diasah=0, scrap=0;
    var jumlahKritisHabis = 0;

    var last = shItem.getLastRow();
    if (last >= 2) {
      var rows = shItem.getRange(2, 1, last - 1, 18).getValues();
      rows.forEach(function(r) {
        var kodeAlat = textMarkerStrip_(r[COL_ASET_ITEM.KODE_ALAT]).trim();
        if (!kodeAlat) return;
        var a = agg[kodeAlat] || { total:0, gudang:0, dipakai:0, tumpul:0, diasah:0, scrap:0 };
        var safetyStock = parseFloat(r[COL_ASET_ITEM.SAFETY_STOCK]) || 0;
        totalUnit += a.total; siapPakai += a.gudang; dipakai += a.dipakai;
        tungguAsah += a.tumpul; diasah += a.diasah; scrap += a.scrap;
        var status = computeStatusKondisi(a.gudang, safetyStock);
        if (status === 'KRITIS' || status === 'HABIS') jumlahKritisHabis++;
      });
    }

    return { status:'ok', data:{
      totalUnit: totalUnit, siapPakai: siapPakai, sedangDipakai: dipakai,
      menungguAsah: tungguAsah, sedangDiasah: diasah, scrap: scrap,
      itemButuhPerhatian: jumlahKritisHabis
    }};
  } catch (err) {
    console.error('getAsetDashboard error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetDashboard');
  }
}

// ============================================================
//  v5.20 - HELPER: kelompokkan Aset_Movement_Log per Cycle_ID
//  jadi "siklus asah" (view terhitung, TIDAK disimpan sbg sheet
//  fisik -- lihat desain §1.4, supaya tidak ada data yg desync dari log).
//  kodeAlatFilter opsional: kalau diisi, hanya siklus milik Kode_Alat itu.
// ============================================================
function getAsetKontrolAsahCycles_(kodeAlatFilter) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_ASET_LOG);
  var cycles = {}; // Cycle_ID -> { kodeAlat, unitId, tglTumpul, tglKirim, vendor, tglTerima }
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];

  var kode = String(kodeAlatFilter || '').trim();
  var rows = sh.getRange(2, 1, last - 1, 12).getValues();
  rows.forEach(function(r) {
    var cycleId = String(r[COL_ASET_LOG.CYCLE_ID] || '').trim();
    if (!cycleId) return;
    var kodeAlat = textMarkerStrip_(r[COL_ASET_LOG.KODE_ALAT]).trim();
    if (kode && kodeAlat !== textMarkerStrip_(kode).trim()) return;

    if (!cycles[cycleId]) {
      cycles[cycleId] = {
        cycleId: cycleId, kodeAlat: kodeAlat, unitId: String(r[COL_ASET_LOG.UNIT_ID] || ''),
        counter: parseInt(r[COL_ASET_LOG.COUNTER], 10) || 0,
        tglTumpul: null, tglKirim: null, vendor: '', tglTerima: null
      };
    }
    var activity = String(r[COL_ASET_LOG.ACTIVITY] || '').trim();
    var ts = r[COL_ASET_LOG.TIMESTAMP] ? new Date(r[COL_ASET_LOG.TIMESTAMP]) : null;

    if (activity === ASET_ACTIVITY.KEMBALI_KE_GUDANG_TUMPUL) {
      cycles[cycleId].tglTumpul = ts;
    } else if (activity === ASET_ACTIVITY.KIRIM_KE_VENDOR_ASAH) {
      cycles[cycleId].tglKirim = ts;
      cycles[cycleId].vendor = String(r[COL_ASET_LOG.VENDOR] || '');
    } else if (activity === ASET_ACTIVITY.SELESAI_DIASAH) {
      cycles[cycleId].tglTerima = ts;
    }
  });

  return Object.keys(cycles).map(function(k) { return cycles[k]; });
}

// ============================================================
//  v5.20 - GET KONTROL ASAH (analitik lead time per siklus asah,
//  setara sheet "Kontrol Asah" di contoh referensi)
//  kodeAlat: opsional, filter satu jenis alat saja.
// ============================================================
function getKontrolAsah(kodeAlat) {
  try {
    var cycles = getAsetKontrolAsahCycles_(kodeAlat);
    var MS_PER_DAY = 1000 * 60 * 60 * 24;

    var list = cycles
      .filter(function(c) { return c.tglTumpul; }) // siklus baru terhitung kalau sudah pernah TUMPUL
      .map(function(c) {
        var leadTimeTunggu = (c.tglKirim && c.tglTumpul)
          ? Math.round(((c.tglKirim - c.tglTumpul) / MS_PER_DAY) * 100) / 100 : null;
        var leadTimeAsah = (c.tglTerima && c.tglKirim)
          ? Math.round(((c.tglTerima - c.tglKirim) / MS_PER_DAY) * 100) / 100 : null;

        var statusAsah;
        if (c.tglTerima) statusAsah = 'SELESAI';
        else if (c.tglKirim) statusAsah = 'PROSES_ASAH';
        else statusAsah = 'MENUNGGU_KIRIM';

        return {
          kodeAlat: c.kodeAlat, unitId: c.unitId, cycleId: c.cycleId, counter: c.counter,
          tglMasukGudangTumpul: c.tglTumpul, tglKirimVendor: c.tglKirim,
          leadTimeTunggu: leadTimeTunggu, vendor: c.vendor,
          tglTerimaAsah: c.tglTerima, leadTimeAsah: leadTimeAsah, statusAsah: statusAsah
        };
      })
      .sort(function(a, b) { return new Date(b.tglMasukGudangTumpul) - new Date(a.tglMasukGudangTumpul); });

    return { status:'ok', data: list };
  } catch (err) {
    console.error('getKontrolAsah error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getKontrolAsah');
  }
}

// ============================================================
//  v5.20 - GET PERFORMA VENDOR (rata-rata & maksimum lead time asah
//  per vendor, setara sheet "Performa Vendor" di contoh referensi)
// ============================================================
function getAsetPerformaVendor() {
  try {
    var cycles = getAsetKontrolAsahCycles_(null);
    var MS_PER_DAY = 1000 * 60 * 60 * 24;
    var byVendor = {}; // vendor -> { leadTimes: [] }

    cycles.forEach(function(c) {
      if (!c.vendor || !c.tglKirim || !c.tglTerima) return; // hanya siklus yg sudah SELESAI dihitung
      var lt = (c.tglTerima - c.tglKirim) / MS_PER_DAY;
      if (!byVendor[c.vendor]) byVendor[c.vendor] = [];
      byVendor[c.vendor].push(lt);
    });

    var list = Object.keys(byVendor).map(function(vendor) {
      var arr = byVendor[vendor];
      var avg = arr.reduce(function(a, b) { return a + b; }, 0) / arr.length;
      var max = Math.max.apply(null, arr);
      return {
        vendor: vendor, jumlahSiklusSelesai: arr.length,
        leadTimeRataRata: Math.round(avg * 100) / 100,
        leadTimeMaksimum: Math.round(max * 100) / 100,
        selisihTelat: Math.round((max - avg) * 100) / 100
      };
    }).sort(function(a, b) { return b.leadTimeRataRata - a.leadTimeRataRata; });

    return { status:'ok', data: list };
  } catch (err) {
    console.error('getAsetPerformaVendor error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetPerformaVendor');
  }
}

// ============================================================
//  v5.20 - GET ASET ELIGIBLE UNITS (satu sumber kebenaran utk flow
//  "Catat Pergerakan" di frontend: kasih HANYA unit yang statusnya
//  valid utk aksi tertentu, pakai ASET_TRANSITION_RULES yang SAMA
//  dengan yang dipakai recordAsetMovement() -- supaya aturan tidak
//  pernah ditulis dobel/desync antara frontend & backend.)
//
//  kodeAlat: wajib
//  activity: wajib, salah satu dari ASET_ACTIVITY
// ============================================================
function getAsetEligibleUnits(kodeAlat, activity) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_ASET_UNIT);
    if (!sh) return { status:'error', message:'Sheet ' + SHEET_ASET_UNIT + ' tidak ditemukan.' };

    var kode = String(kodeAlat || '').trim();
    var act  = String(activity || '').trim();
    if (!kode) return { status:'error', message:'kodeAlat wajib diisi' };
    if (!act)  return { status:'error', message:'activity wajib diisi' };

    var rule = ASET_TRANSITION_RULES[act];
    if (!rule) return { status:'error', message:'Activity "' + act + '" tidak dikenal. Activity yang sah: ' + Object.keys(ASET_TRANSITION_RULES).join(', ') };

    // fungsi cek 1 unit valid utk aksi ini, PERSIS sama aturan yg dipakai recordAsetMovement()
    function isEligible(statusUnit) {
      if (act === ASET_ACTIVITY.SCRAP_RUSAK) return statusUnit !== ASET_STATUS.SCRAP;
      if (act === ASET_ACTIVITY.KARAT) return true; // selalu boleh, flag saja
      return rule.validFrom.indexOf(statusUnit) !== -1;
    }

    var last = sh.getLastRow();
    var list = [];
    if (last >= 2) {
      var rows = sh.getRange(2, 1, last - 1, 10).getValues();
      rows.forEach(function(r) {
        if (textMarkerStrip_(r[COL_ASET_UNIT.KODE_ALAT]).trim() !== textMarkerStrip_(kode).trim()) return;
        var statusUnit = String(r[COL_ASET_UNIT.STATUS_UNIT] || '').trim();
        if (!isEligible(statusUnit)) return;
        list.push({
          unitId: String(r[COL_ASET_UNIT.UNIT_ID] || ''),
          statusUnit: statusUnit,
          lokasiSaatIni: String(r[COL_ASET_UNIT.LOKASI_SAAT_INI] || ''),
          regrindCount: parseInt(r[COL_ASET_UNIT.REGRIND_COUNT], 10) || 0,
          lastCycleId: String(r[COL_ASET_UNIT.LAST_CYCLE_ID] || ''),
          lastUpdate: r[COL_ASET_UNIT.LAST_UPDATE]
        });
      });
    }

    // unit yg paling lama idle di status itu ditaruh duluan (FIFO) -- lebih adil dipakai duluan
    list.sort(function(a, b) { return new Date(a.lastUpdate) - new Date(b.lastUpdate); });

    return { status:'ok', data: list };
  } catch (err) {
    console.error('getAsetEligibleUnits error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAsetEligibleUnits');
  }
}

// ============================================================
//  MIGRASI 1x: skema lama (Vendor/PO/Tanggal/RAK/Qty nempel di
//  Master_Item) -> skema baru (semua itu jadi transaksi MASUK
//  awal di Transaksi_Log, Master_Item dirampingkan jadi identitas).
//
//  JALANKAN SEKALI SAJA. Guard: kalau Master_Item sudah 9 kolom
//  (skema baru), migrasi dibatalkan otomatis (mencegah dobel-jalan).
// ============================================================
function migrateToMultiRakSchema() {
  var ss     = SpreadsheetApp.getActiveSpreadsheet();
  var master = ss.getSheetByName(SHEET_MASTER);
  if (!master) { SpreadsheetApp.getUi().alert('❌ Sheet Master_Item tidak ditemukan.'); return; }

  // FIX SEDANG: guard - migrasi legacy hanya bila belum pernah jalan & Master belum skema baru
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('MIGRATED_MULTI_RAK') === 'TRUE') {
    SpreadsheetApp.getUi().alert('ℹ️ Migrasi multi-rak sudah pernah dijalankan. Dibatalkan.');
    return;
  }

  var lastCol = master.getLastColumn();
  var header7 = String(master.getRange(1,7).getValue()).trim().toLowerCase();
  if (lastCol <= 9 && header7 !== 'vendor') {
    SpreadsheetApp.getUi().alert('ℹ️ Master_Item sudah dalam skema baru (9 kolom). Migrasi dibatalkan (mencegah dobel-jalan).');
    props.setProperty('MIGRATED_MULTI_RAK', 'TRUE');
    return;
  }

  var lastRow = master.getLastRow();
  if (lastRow < 2) { SpreadsheetApp.getUi().alert('ℹ️ Master_Item kosong, tidak ada yang perlu dimigrasikan.'); return; }

  // Header lama (14 kolom): No,ID,Nama,Spec,User,BC,Vendor,PO,Date,RAK,QtyIn,Unit,Kategori,MinStock
  var oldData = master.getRange(2,1,lastRow-1,14).getValues();

  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  if (!trx) trx = ss.insertSheet(SHEET_TRANSAKSI);
  trx.getRange(1,1,1,13).setValues([[
    'Timestamp','ID_Item','Nama_Item','Spesifikasi','Jenis','Qty',
    'RAK','Vendor','No_Referensi','Saldo_Sebelum','Saldo_Sesudah','Keterangan','Admin'
  ]]).setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
  trx.setFrozenRows(1);

  var newMasterRows = [];
  var trxRowsToAppend = [];
  var migratedCount = 0;

  oldData.forEach(function(r, idx){
    var id = String(r[1]||'').trim();
    var nama = String(r[2]||'').trim();
    if (!id || !nama) return; // lewati baris kosong

    var spec=String(r[3]||''), user=String(r[4]||''), bc=String(r[5]||'');
    var vendor=String(r[6]||''), po=String(r[7]||'');
    var tglDatang = r[8];
    var rak=String(r[9]||'').trim().toUpperCase() || 'BELUM DITENTUKAN';
    var qtyIn=parseFloat(r[10])||0;
    var unit=String(r[11]||''), kategori=String(r[12]||'');
    var minStock=parseInt(r[13],10)||0;

    newMasterRows.push([idx+1, id, nama, spec, user, bc, unit, kategori, minStock]);

    if (qtyIn > 0) {
      var ts = (tglDatang instanceof Date) ? tglDatang : new Date();
      trxRowsToAppend.push([
        ts, id, nama, spec, 'MASUK', qtyIn, rak, vendor, po,
        0, qtyIn, 'Migrasi data awal (skema multi-rak v5.0)', 'System Migration'
      ]);
      migratedCount++;
    }
  });

  // Tulis transaksi migrasi dulu (SEBELUM Master_Item dirampingkan, jaga-jaga kalau gagal di tengah)
  if (trxRowsToAppend.length) {
    trx.getRange(trx.getLastRow()+1, 1, trxRowsToAppend.length, 13).setValues(trxRowsToAppend);
  }

  // Rampingkan Master_Item ke skema baru (9 kolom)
  master.clearContents();
  master.getRange(1,1,1,9).setValues([[
    'No','ID_Item','Nama Material','Spesifikasi','User','BC/Non BC','Unit','Kategori','Min_Stock'
  ]]).setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
  master.setFrozenRows(1);
  if (newMasterRows.length) master.getRange(2,1,newMasterRows.length,9).setValues(newMasterRows);

  SpreadsheetApp.flush();

  // Rebuild Stok_Saldo & Stok_Per_Rak dari Transaksi_Log yang sudah lengkap
  recalculateAllSaldo();

  SpreadsheetApp.getUi().alert(
    '✅ Migrasi ke skema multi-rak selesai!\n• '+newMasterRows.length+' item dirampingkan ke identitas saja\n• '+migratedCount+' transaksi MASUK awal dibuat dari data lama\n• Stok_Saldo & Stok_Per_Rak sudah direbuild\n\nSilakan cek beberapa item di aplikasi utk memastikan saldo & rak tampil benar.'
  );
}

// ============================================================
//  RECALCULATE STOK_SALDO + STOK_PER_RAK (jalankan manual kalau
//  perlu rebuild ulang dari Transaksi_Log, mis. abis migrasi atau
//  kalau curiga data cache korup)
// ============================================================
// v5.4: logic inti dipisah ke recalculateAllSaldoCore() (tanpa getUi(), murni
// baca/tulis sheet + return objek hasil) supaya bisa dipanggil dari 2 tempat:
//  1) recalculateAllSaldo()    -> dijalankan manual dari editor Apps Script, tampilkan alert
//  2) apiRecalculateAllSaldo() -> dipanggil dari APLIKASI lewat tombol, return JSON
// (SpreadsheetApp.getUi() akan ERROR kalau dipanggil dari request web app / API,
// makanya tidak boleh ada di dalam core-nya.)
function recalculateAllSaldoCore() {
  // FIX TINGGI: script lock - cegah race dengan postTransaksi/updateSaldo yang juga menulis sheet
  var recalcLock = LockService.getScriptLock();
  var lockOk = false;
  try { recalcLock.waitLock(30000); lockOk = true; }
  catch(e) { return { ok:false, message:'Server sibuk (recalculate sedang menunggu lock). Coba lagi.' }; }
  try {
    return recalculateAllSaldoLocked_();
  } finally {
    if (lockOk) { try { recalcLock.releaseLock(); } catch(e) {} }
  }
}

function recalculateAllSaldoLocked_() {
  var ss     = SpreadsheetApp.getActiveSpreadsheet();
  var master = ss.getSheetByName(SHEET_MASTER);
  var trx    = ss.getSheetByName(SHEET_TRANSAKSI);
  var saldo  = ss.getSheetByName(SHEET_SALDO);
  var rakSld = ss.getSheetByName(SHEET_RAK_SALDO);
  if (!master) return { ok:false, message:'Sheet Master_Item tidak ditemukan.' };
  if (!saldo) saldo = ss.insertSheet(SHEET_SALDO);
  if (!rakSld) rakSld = ss.insertSheet(SHEET_RAK_SALDO);

  var mLast = master.getLastRow();
  if (mLast < 2) return { ok:false, message:'Master_Item kosong.' };

  var mData = master.getRange(2,1,mLast-1,9).getValues();
  var items = {};
  mData.forEach(function(r){
    var id = String(r[COL_MASTER.ID]||'').trim().toUpperCase();
    if (!id) return;
    items[id] = { nama:String(r[COL_MASTER.NAMA]||''), unit:String(r[COL_MASTER.UNIT]||'') };
  });

  var totals = {};       // id -> {masuk, keluar}
  var rakTotals = {};    // "id|rak" -> {masuk, keluar}
  if (trx && trx.getLastRow() >= 2) {
    // v5.31: baca s/d kolom 12 (KETERANGAN) -- baris PINDAH menyimpan rak asal
    // di keterangan "PINDAH DARI: X" yang harus terbaca saat rebuild Stok_Per_Rak.
    var tData = trx.getRange(2,1,trx.getLastRow()-1,12).getValues(); // s/d kolom 12 (KETERANGAN)
    tData.forEach(function(row){
      var id    = String(row[COL_TRX.ID]||'').trim().toUpperCase();
      var jenis = String(row[COL_TRX.JENIS]||'').toUpperCase();
      var qty   = parseFloat(row[COL_TRX.QTY])||0;
      // BUG-1b (2026-10-15): WAJIB textMarkerStrip_. Tanpa ini, RAK "-" dan "'-"
      // jadi dua kunci id|rak BERBEDA -> Stok_Per_Rak rebuilt menjadi dua baris
      // untuk satu item+rak yang sama. §19.9 menormalkan postTransaksi,
      // updateRakSaldo, dan situs tampilan, tapi TIDAK fungsi rebuild ini.
      var rak   = textMarkerStrip_(row[COL_TRX.RAK]).trim().toUpperCase();
      if (!id) return;
      if (!totals[id]) totals[id] = { masuk:0, keluar:0 };
      if (jenis==='MASUK') totals[id].masuk += qty; else if (jenis==='KELUAR') totals[id].keluar += qty;
      // v5.31 PINDAH: TIDAK menyentuh totals (Total_Masuk/Keluar tetap).
      // Rak: tujuan (kolom RAK) +qty, asal (parse Keterangan "PINDAH DARI: X") -qty.
      // Baris PINDAH tanpa asal yg bisa di-parse = dilewati (tidak menggelembungkan rak tujuan).
      if (jenis==='PINDAH') {
        var mAsal = String(row[COL_TRX.KETERANGAN]||'').match(/^PINDAH DARI:\s*(.+?)(?:\s*\||$)/i);
        if (!mAsal) { console.warn('recalculateAllSaldoLocked_: baris PINDAH tanpa rak asal, dilewati (item ' + id + ')'); return; }
        var rakAsal = textMarkerStrip_(mAsal[1]).trim().toUpperCase();
        if (!rak || rakAsal===rak) return;
        var keyAsal = id+'|'+rakAsal;
        if (!rakTotals[keyAsal]) rakTotals[keyAsal] = { id:id, rak:rakAsal, masuk:0, keluar:0 };
        rakTotals[keyAsal].keluar += qty;
      }

      if (rak) {
        var key = id+'|'+rak;
        if (!rakTotals[key]) rakTotals[key] = { id:id, rak:rak, masuk:0, keluar:0 };
        if (jenis==='MASUK') rakTotals[key].masuk += qty; else if (jenis==='KELUAR') rakTotals[key].keluar += qty;
        else if (jenis==='PINDAH') rakTotals[key].masuk += qty; // PINDAH: kolom RAK = rak tujuan
      }
    });
  }

  // Rebuild Stok_Saldo (total per item)
  var out = [];
  Object.keys(items).forEach(function(id){
    var it = items[id];
    var t  = totals[id] || { masuk:0, keluar:0 };
    out.push([id, it.nama, it.unit, t.masuk, t.keluar, t.masuk - t.keluar]);
  });
  /* FIX BE-04 (2026-09-27): dulu clearContents() lalu tulis ulang - pembaca konkuren bisa melihat Stok_Saldo KOSONG/PARSIAL di tengah rebuild. Sekarang: tulis nilai baru di ATAS nilai lama (satu setValues), lalu potong baris sisa (truncate) - tidak ada jendela kosong, dan jauh lebih cepat di Sheet. */
  saldo.getRange(1,1,1,6).setValues([[
    'ID_Item','Nama Material','Unit','Total_Masuk','Total_Keluar','Saldo_Akhir'
  ]]).setBackground('#1a7a4a').setFontColor('#ffffff').setFontWeight('bold');
  saldo.setFrozenRows(1);
  if (out.length) saldo.getRange(2,1,out.length,6).setValues(out);
  truncateSheetRows_(saldo, out.length + 1);

  // Rebuild Stok_Per_Rak (per lokasi)
  /* v5.32 FALLBACK LOKASI: entri rak yang HANYA berisi KELUAR (tanpa MASUK/PINDAH-masuk
     sama sekali) dibuang -- itu jejak KELUAR item yg lokasinya belum terekam
     (postTransaksi fallback tidak menulis Stok_Per_Rak). Tanpa ini rebuild melahirkan
     baris rak NEGATIF (produksi 2026-11-16: 124 baris "-" negatif) dan Stok_Per_Rak
     jadi beda dari jalur incremental. Entri dgn masuk>0 tetap ditulis: minus di situ
     berarti korupsi data asli yang harus terlihat. */
  var rakOut = [];
  Object.keys(rakTotals).forEach(function(key){
    var t = rakTotals[key];
    if (t.masuk === 0 && t.keluar > 0) return;
    rakOut.push([t.id, t.rak, t.masuk - t.keluar]);
  });
  rakSld.getRange(1,1,1,3).setValues([['ID_Item','RAK','Qty']])
    .setBackground('#7a5a1a').setFontColor('#ffffff').setFontWeight('bold');
  rakSld.setFrozenRows(1);
  if (rakOut.length) rakSld.getRange(2,1,rakOut.length,3).setValues(rakOut);
  truncateSheetRows_(rakSld, rakOut.length + 1);

  SpreadsheetApp.flush();
  bumpDataRevision_();
  return { ok:true, itemCount: out.length, rakCount: rakOut.length };
}

// Dipakai manual dari editor Apps Script (dropdown fungsi -> Run) -- tampilkan alert di Sheets.
function recalculateAllSaldo() {
  var r = recalculateAllSaldoCore();
  if (!r.ok) { SpreadsheetApp.getUi().alert('❌ '+r.message); return; }
  SpreadsheetApp.getUi().alert('✅ Recalculate selesai!\n• '+r.itemCount+' item (Stok_Saldo)\n• '+r.rakCount+' baris rak (Stok_Per_Rak)');
}

// Dipakai dari APLIKASI (tombol Admin Database) lewat action:'adminTool', fn:'recalculateAllSaldo' -- return JSON, tanpa getUi().
function apiRecalculateAllSaldo() {
  try {
    var r = recalculateAllSaldoCore();
    if (!r.ok) return { status:'error', message: r.message };
    return { status:'ok', message:'Recalculate selesai: '+r.itemCount+' item, '+r.rakCount+' baris rak.', itemCount:r.itemCount, rakCount:r.rakCount };
  } catch(err) {
    console.error('apiRecalculateAllSaldo error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiRecalculateAllSaldo');
  }
}

// ============================================================
//  FIND ORPHAN ITEMS (Audit G-02) - item punya Transaksi_Log/Stok_Saldo
//  tapi TIDAK punya baris di Master_Item -- jadi "hilang" dari UI walau
//  datanya masih ada di sheet lain. Catatan: postTransaksi() sejak lama
//  sudah mewajibkan getItemById() sukses dulu sebelum simpan transaksi
//  baru, jadi jalur normal aplikasi TIDAK BISA membuat item yatim baru --
//  tool ini murni DETEKSI untuk item yatim yang sudah kadung ada dari
//  data lama/migrasi. Perbaikannya (nambah baris Master_Item yang hilang)
//  perlu keputusan manusia (nama/spek/kategori barangnya apa), jadi tetap
//  manual di Sheets -- tool ini cuma menunjukkan ID mana saja yang perlu.
// ============================================================
function findOrphanItemsCore() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var master = ss.getSheetByName(SHEET_MASTER);
  var masterIds = {};
  if (master && master.getLastRow() >= 2) {
    master.getRange(2,COL_MASTER.ID+1,master.getLastRow()-1,1).getValues().forEach(function(r){
      var id = String(r[0]||'').trim().toUpperCase();
      if (id) masterIds[id] = true;
    });
  }
  var orphans = {}; // id -> nama (dari sumber manapun yg nemu duluan)

  var saldo = ss.getSheetByName(SHEET_SALDO);
  if (saldo && saldo.getLastRow() >= 2) {
    saldo.getRange(2,1,saldo.getLastRow()-1,2).getValues().forEach(function(r){
      var id = String(r[COL_SALDO.ID]||'').trim().toUpperCase();
      if (id && !masterIds[id]) orphans[id] = String(r[COL_SALDO.NAMA]||'');
    });
  }
  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  if (trx && trx.getLastRow() >= 2) {
    // Baca full-width dari kolom 1 (bukan cuma kolom 2-3) supaya index array selalu
    // konsisten dgn COL_TRX (0-based dari kolom 1), sama seperti pembacaan Transaksi_Log lain.
    trx.getRange(2,1,trx.getLastRow()-1,COL_TRX.NAMA+1).getValues().forEach(function(r){
      var id = String(r[COL_TRX.ID]||'').trim().toUpperCase();
      if (id && !masterIds[id] && !orphans[id]) orphans[id] = String(r[COL_TRX.NAMA]||'');
    });
  }

  var list = Object.keys(orphans).sort().map(function(id){ return { id:id, nama:orphans[id] }; });
  return { ok:true, count:list.length, items:list };
}
function apiFindOrphanItems() {
  try {
    var r = findOrphanItemsCore();
    if (!r.count) return { status:'ok', message:'Tidak ada item yatim ditemukan. Semua ID di Stok_Saldo/Transaksi_Log punya baris Master_Item.', count:0, items:[] };
    return {
      status:'ok',
      message: r.count+' item yatim ditemukan (punya transaksi/saldo tapi tidak ada di Master_Item). Tambahkan baris Master_Item untuk ID-ID ini secara manual, atau hubungi admin.',
      count:r.count, items:r.items
    };
  } catch(err) {
    console.error('apiFindOrphanItems error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiFindOrphanItems');
  }
}

// ============================================================
//  FIND DUPLICATE ITEMS (Audit G-03) - baris Master_Item dgn Nama Material
//  + Spesifikasi identik (trim+uppercase) tapi ID_Item beda-beda. Hanya
//  DETEKSI, bukan auto-merge -- menggabungkan 2 ID jadi 1 berarti harus
//  mindahin/nyatuin riwayat transaksi & saldo mereka juga, itu keputusan
//  yang berisiko kalau diotomasi tanpa direview manusia dulu.
// ============================================================
function findDuplicateItemsCore() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_MASTER);
  if (!sh || sh.getLastRow() < 2) return { ok:true, count:0, groups:[] };

  var data = sh.getRange(2,1,sh.getLastRow()-1,9).getValues();
  var groups = {};
  data.forEach(function(r){
    var id = String(r[COL_MASTER.ID]||'').trim();
    if (!id) return;
    var nama = String(r[COL_MASTER.NAMA]||'').trim();
    var spec = String(r[COL_MASTER.SPEC]||'').trim();
    var key = (nama+'|'+spec).toUpperCase();
    if (!nama) return; // nama kosong -> bukan duplikat yang berarti, skip
    if (!groups[key]) groups[key] = [];
    groups[key].push({ id:id, nama:nama, spec:spec });
  });

  var dupGroups = Object.keys(groups)
    .filter(function(k){ return groups[k].length > 1; })
    .map(function(k){ return { nama:groups[k][0].nama, spec:groups[k][0].spec, items:groups[k] }; });

  return { ok:true, count:dupGroups.length, groups:dupGroups };
}
function apiFindDuplicateItems() {
  try {
    var r = findDuplicateItemsCore();
    if (!r.count) return { status:'ok', message:'Tidak ada baris Master_Item kembar ditemukan (dicek dari kombinasi Nama Material + Spesifikasi).', count:0, groups:[] };
    return {
      status:'ok',
      message: r.count+' kelompok baris kembar ditemukan. Review manual di Master_Item -- putuskan ID mana yang dipertahankan sebelum menghapus/menggabungkan baris lain, karena riwayat transaksinya perlu disatukan juga.',
      count:r.count, groups:r.groups
    };
  } catch(err) {
    console.error('apiFindDuplicateItems error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiFindDuplicateItems');
  }
}

// ============================================================
//  FIND ID COLLISIONS (Audit G-01, CRITICAL) - >1 baris Master_Item
//  berbagi SATU ID_Item yang sama (2 barang beda ditempel di ID yang
//  sama, biasanya human error input/migrasi). BEDA dari G-03 (baris
//  kembar -- Nama+Spek sama, ID beda): di sini ID-nya yang sama, tapi
//  Nama Material BEDA -- akibatnya saldo 2 barang berbeda tercampur
//  jadi 1 angka, dan getStockLedger (rekonsiliasi per-ID) TIDAK PERNAH
//  bisa mendeteksinya karena membandingkan replay per-ID, bukan per-
//  barang-fisik. Hanya DETEKSI + bantu pisah kalau aman (lihat
//  resolveIdCollision di bawah) -- keputusan akhir tetap admin.
// ============================================================
function findIdCollisionsCore() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var master = ss.getSheetByName(SHEET_MASTER);
  if (!master || master.getLastRow() < 2) return { ok:true, count:0, collisions:[] };

  var mData = master.getRange(2,1,master.getLastRow()-1,9).getValues();
  var byId = {};
  mData.forEach(function(r){
    var id = String(r[COL_MASTER.ID]||'').trim().toUpperCase();
    if (!id) return;
    if (!byId[id]) byId[id] = [];
    byId[id].push({ no:String(r[COL_MASTER.NO]), id:String(r[COL_MASTER.ID]).trim(), nama:String(r[COL_MASTER.NAMA]||'').trim(), spec:String(r[COL_MASTER.SPEC]||'').trim() });
  });

  var collidedIds = Object.keys(byId).filter(function(id){ return byId[id].length > 1; });
  if (!collidedIds.length) return { ok:true, count:0, collisions:[] };

  // Breakdown transaksi per Nama_Item, utk tiap ID yang collide -- dipakai cek
  // apakah aman dipisah otomatis lewat resolveIdCollision (lihat splitSafe di bawah).
  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  var trxByIdNama = {}; // id -> { NAMA_UPPER: count }
  if (trx && trx.getLastRow() >= 2) {
    trx.getRange(2,1,trx.getLastRow()-1,COL_TRX.NAMA+1).getValues().forEach(function(r){ // ID_Item, Nama_Item
      var id = String(r[COL_TRX.ID]||'').trim().toUpperCase();
      if (collidedIds.indexOf(id) === -1) return;
      var nama = String(r[COL_TRX.NAMA]||'').trim().toUpperCase();
      if (!trxByIdNama[id]) trxByIdNama[id] = {};
      trxByIdNama[id][nama] = (trxByIdNama[id][nama]||0) + 1;
    });
  }

  var collisions = collidedIds.sort().map(function(id){
    var rows = byId[id];
    var masterNamaSet = {};
    rows.forEach(function(r){ masterNamaSet[r.nama.toUpperCase()] = true; });

    var trxNamaCounts = trxByIdNama[id] || {};
    var trxBreakdown = Object.keys(trxNamaCounts).map(function(namaUpper){
      return { nama: namaUpper, jumlahTransaksi: trxNamaCounts[namaUpper], cocokMasterItem: !!masterNamaSet[namaUpper] };
    });

    // "splitSafe" HANYA true kalau SETIAP Nama_Item yang pernah tercatat di transaksi utk
    // ID ini cocok PERSIS salah satu Nama Master_Item yang collide -- kalau ada Nama_Item
    // transaksi yang tidak cocok siapa pun (typo lama/nama pernah diganti), splitSafe:false,
    // wajib direview manual di Transaksi_Log dulu sebelum dipisah.
    var splitSafe = trxBreakdown.length > 0 && trxBreakdown.every(function(t){ return t.cocokMasterItem; });

    return { id: id, masterRows: rows, transaksiBreakdown: trxBreakdown, splitSafe: splitSafe };
  });

  return { ok:true, count:collisions.length, collisions:collisions };
}
function apiFindIdCollisions() {
  try {
    var r = findIdCollisionsCore();
    if (!r.count) return { status:'ok', message:'Tidak ada ID collision ditemukan di Master_Item.', count:0, collisions:[] };
    return {
      status:'ok',
      message: r.count+' ID collision ditemukan (1 ID_Item dipakai >1 barang berbeda) - CRITICAL, saldo item-item ini tidak bisa dipercaya sampai dipisah. Cek splitSafe per collision: true = bisa dipisah otomatis via resolveIdCollision berdasarkan Nama_Item; false = ada transaksi yang tidak cocok nama manapun, wajib direview manual dulu.',
      count:r.count, collisions:r.collisions
    };
  } catch(err) {
    console.error('apiFindIdCollisions error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiFindIdCollisions');
  }
}

// ============================================================
//  RESOLVE ID COLLISION (Audit G-01) - pisahkan SATU barang (dikenali
//  dari Nama Material persis) yang nyasar berbagi ID dgn barang lain,
//  ke ID baru. Baris Master_Item-nya dipindah, dan SEMUA baris
//  Transaksi_Log dgn ID_Item lama + Nama_Item yang cocok persis (trim+
//  uppercase) ikut dipindah ke ID baru. Setelah itu Stok_Saldo/
//  Stok_Per_Rak di-RECALCULATE PENUH (recalculateAllSaldoCore, bukan
//  hitung incremental manual di sini) supaya ID lama & baru dijamin
//  sinkron dari nol.
//  Ditolak (fail-safe) kalau bukan persis SATU baris Master_Item yang
//  Nama-nya cocok `namaToMove` di ID lama itu -- 0 (salah ketik nama)
//  atau >1 (ambigu, perlu dibedakan manual dulu via Spesifikasi) sama-
//  sama ditolak.
//  `dryRun:true` -- hitung & tampilkan apa yang AKAN berubah TANPA
//  menulis apa pun -- dipakai frontend utk preview/konfirmasi dulu
//  sebelum admin klik "Ya, pisahkan".
// ============================================================
function resolveIdCollisionCore(oldId, namaToMove, newId, dryRun) {
  oldId = String(oldId||'').trim().toUpperCase();
  var namaKey = String(namaToMove||'').trim().toUpperCase();
  if (!oldId || !namaKey) return { ok:false, message:'oldId dan namaToMove wajib diisi.' };

  // FIX SEDANG: script lock - cegah race collision-resolve dengan addItem/generateID
  var colLock = LockService.getScriptLock();
  var lockOk = false;
  try { colLock.waitLock(30000); lockOk = true; }
  catch(e) { return { ok:false, message:'Server sibuk. Coba lagi.' }; }
  try {
    return resolveIdCollisionLocked_(oldId, namaKey, namaToMove, newId, dryRun);
  } finally {
    if (lockOk) { try { colLock.releaseLock(); } catch(e) {} }
  }
}

function resolveIdCollisionLocked_(oldId, namaKey, namaToMove, newId, dryRun) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var master = ss.getSheetByName(SHEET_MASTER);
  if (!master || master.getLastRow() < 2) return { ok:false, message:'Master_Item kosong.' };

  var mData = master.getRange(2,1,master.getLastRow()-1,9).getValues();
  var matches = [];
  mData.forEach(function(r, idx){
    if (String(r[COL_MASTER.ID]||'').trim().toUpperCase() === oldId && String(r[COL_MASTER.NAMA]||'').trim().toUpperCase() === namaKey) {
      matches.push(idx);
    }
  });
  if (matches.length === 0) return { ok:false, message:'Tidak ada baris Master_Item dgn ID '+oldId+' & Nama persis "'+namaToMove+'".' };
  if (matches.length > 1) return { ok:false, message:'Ambigu: ada '+matches.length+' baris Master_Item dgn ID+Nama yang sama persis. Bedakan dulu manual (mis. via Spesifikasi) sebelum pakai tool ini.' };

  // Pastikan ID ini memang collision (>1 baris) -- tool ini bukan buat ganti ID sembarang.
  var sameIdCount = mData.filter(function(r){ return String(r[COL_MASTER.ID]||'').trim().toUpperCase() === oldId; }).length;
  if (sameIdCount < 2) return { ok:false, message:'ID '+oldId+' tidak collision (cuma 1 baris Master_Item). Tool ini khusus utk memisah ID yang dipakai >1 barang.' };

  newId = String(newId||'').trim().toUpperCase();
  if (!newId) newId = generateID();
  var idAlreadyUsed = mData.some(function(r){ return String(r[COL_MASTER.ID]||'').trim().toUpperCase() === newId; });
  if (idAlreadyUsed) return { ok:false, message:'ID baru "'+newId+'" sudah dipakai barang lain. Pilih ID lain atau kosongkan utk auto-generate.' };

  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  var trxRowsToMove = [];
  if (trx && trx.getLastRow() >= 2) {
    var tData = trx.getRange(2,1,trx.getLastRow()-1,13).getValues();
    tData.forEach(function(r, idx){
      if (String(r[COL_TRX.ID]||'').trim().toUpperCase() === oldId && String(r[COL_TRX.NAMA]||'').trim().toUpperCase() === namaKey) {
        trxRowsToMove.push(idx); // 0-based; offset baris sheet sebenarnya = idx+2
      }
    });
  }

  var preview = {
    oldId: oldId, newId: newId, namaToMove: String(namaToMove).trim(),
    masterRowsMoved: 1, transaksiRowsMoved: trxRowsToMove.length
  };
  if (dryRun) return { ok:true, dryRun:true, preview:preview };

  // --- Eksekusi (bukan dry run) ---
  master.getRange(matches[0]+2, COL_MASTER.ID+1).setValue(newId);

  if (trx && trxRowsToMove.length) {
    trxRowsToMove.forEach(function(idx){
      trx.getRange(idx+2, COL_TRX.ID+1).setValue(newId);
    });
  }

  CacheService.getScriptCache().remove('masterLists_v1');
  var recalc = recalculateAllSaldoCore();

  return { ok:true, dryRun:false, preview:preview, recalc:recalc };
}
function apiResolveIdCollision(body) {
  try {
    var r = resolveIdCollisionCore(body.oldId, body.namaToMove, body.newId, !!body.dryRun);
    if (!r.ok) return { status:'error', message:r.message };
    if (r.dryRun) {
      return {
        status:'ok', dryRun:true,
        message:'Preview: '+r.preview.masterRowsMoved+' baris Master_Item + '+r.preview.transaksiRowsMoved+' baris Transaksi_Log akan dipindah dari '+r.preview.oldId+' ke '+r.preview.newId+' (Nama: '+r.preview.namaToMove+'). Kirim ulang dgn dryRun:false utk eksekusi.',
        preview:r.preview
      };
    }
    return {
      status:'ok',
      message:'ID collision dipisah: "'+r.preview.namaToMove+'" dipindah dari '+r.preview.oldId+' ke '+r.preview.newId+' ('+r.preview.masterRowsMoved+' baris Master_Item, '+r.preview.transaksiRowsMoved+' baris Transaksi_Log). Stok_Saldo/Stok_Per_Rak sudah di-recalculate penuh.',
      preview:r.preview
    };
  } catch(err) {
    console.error('apiResolveIdCollision error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiResolveIdCollision');
  }
}

// Router utk tombol "Admin Database" di frontend. Frontend kirim {action:'adminTool', fn:'...'}
// (lihat runAdminTool() di HTML) -- dulu tombolnya ada di UI tapi backend belum punya route ini
// sama sekali, jadi klik "Jalankan" selalu gagal/unknown action.
function runAdminToolAPI(fn, body) {
  if (fn === 'recalculateAllSaldo') return apiRecalculateAllSaldo();
  if (fn === 'migrateAddID')        return apiMigrateAddID();
  if (fn === 'findOrphanItems')     return apiFindOrphanItems();
  if (fn === 'findDuplicateItems')  return apiFindDuplicateItems();
  if (fn === 'resyncMasterLists')   return apiResyncMasterLists();
  if (fn === 'findIdCollisions')    return apiFindIdCollisions();
  if (fn === 'resolveIdCollision')  return apiResolveIdCollision(body||{});
  return { status:'error', message:'Admin tool tidak dikenal: ' + fn };
}

// ============================================================
//  STOCK LEDGER FORMAL - replay Transaksi_Log vs cache Stok_Saldo
//  Opening balance selalu 0 (semua stok, termasuk yg pertama kali,
//  sekarang tercatat sbg transaksi MASUK -- tidak ada lagi angka
//  statis "qty awal" yg tersembunyi di Master_Item).
// ============================================================
// Expose seluruh Stok_Per_Rak (dipakai tab "Cek Per Rak" utk grouping per lokasi yg BENAR,
// bukan lagi dari 1 kolom RAK di Master_Item yang sudah tidak ada)
function getAllRakBreakdown() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_RAK_SALDO);
    var rows = [];
    if (sh && sh.getLastRow() >= 2) {
      sh.getRange(2,1,sh.getLastRow()-1,3).getValues().forEach(function(r){
        var qty = parseFloat(r[COL_RAK_SALDO.QTY])||0;
        if (qty !== 0) rows.push({ id:String(r[COL_RAK_SALDO.ID]||''), rak:textMarkerStrip_(r[COL_RAK_SALDO.RAK]), qty:qty });
      });
    }
    return { status:'ok', rows:rows };
  } catch(err) {
    console.error('getAllRakBreakdown error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getAllRakBreakdown');
  }
}

function getStockLedger(itemId) {
  try {
    itemId = String(itemId||'').trim().toUpperCase();
    if (!itemId) return { status:'error', message:'itemId wajib diisi' };

    var ss     = SpreadsheetApp.getActiveSpreadsheet();
    var master = ss.getSheetByName(SHEET_MASTER);
    if (!master) return { status:'error', message:'Sheet Master_Item tidak ditemukan' };

    var mLast = master.getLastRow();
    var nama = '';
    if (mLast >= 2) {
      var mData = master.getRange(2,1,mLast-1,9).getValues();
      var idx = findRowIndex(mData, [[COL_MASTER.ID, itemId]]);
      if (idx >= 0) nama = String(mData[idx][COL_MASTER.NAMA]||'');
    }

    var trx = ss.getSheetByName(SHEET_TRANSAKSI);
    var entries = [];
    var tLast = trx ? trx.getLastRow() : 0;
    if (trx && tLast>=2) {
      // FIX v5.17 (F-07): sama seperti getHistory -- scan kolom ID_Item saja dulu,
      // baru ambil baris 13-kolom lengkap untuk yang cocok saja (bukan seluruh log).
      var rowNums = findMatchingRowNumbers_(trx, COL_TRX.ID, tLast, itemId);
      var tData = getRowsByNumbers_(trx, rowNums, 13);
      tData.forEach(function(row){
        entries.push({
          timestamp: fmtDateTime(row[COL_TRX.TIMESTAMP]), jenis: String(row[COL_TRX.JENIS]), qty: parseFloat(row[COL_TRX.QTY])||0,
          rak: textMarkerStrip_(row[COL_TRX.RAK]), vendor: String(row[COL_TRX.VENDOR]), noReferensi: String(row[COL_TRX.NO_REF]),
          saldoSebelum: parseFloat(row[COL_TRX.SALDO_SEBELUM])||0, saldoSesudah: parseFloat(row[COL_TRX.SALDO_SESUDAH])||0,
          keterangan: String(row[COL_TRX.KETERANGAN]), admin: String(row[COL_TRX.ADMIN])
        });
      });
    }

    // v5.32.2 FIX: dulu semua non-MASUK dihitung -qty, jadi baris PINDAH
    // (saldo total tidak berubah) ikut dikurangkan -> rekonsiliasi detail item
    // selalu alarm palsu "diff -qty" setelah PINDAH. PINDAH menyumbang 0.
    var computedClosing = 0;
    entries.forEach(function(e){
      var j = e.jenis.toUpperCase();
      computedClosing += (j==='MASUK' ? e.qty : (j==='KELUAR' ? -e.qty : 0));
    });

    var cachedClosing = 0;
    var saldoMap = getSaldoMap();
    if (saldoMap.hasOwnProperty(itemId)) cachedClosing = saldoMap[itemId];

    var reconciled = Math.abs(computedClosing - cachedClosing) < 0.0001;

    return {
      status: 'ok', itemId: itemId, nama: nama,
      openingBalance: 0, entries: entries,
      computedClosing: computedClosing, cachedClosing: cachedClosing,
      reconciled: reconciled, diff: computedClosing - cachedClosing
    };
  } catch(err) {
    console.error('getStockLedger error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getStockLedger');
  }
}

// ============================================================
//  MASTER LIST (Kategori/UOM/Vendor/Rak) - dropdown terpusat
// ============================================================
function getMasterLists() {
  try {
    // PERF v5.4: dipanggil tiap kali app dibuka tapi isinya jarang berubah (cuma nambah
    // kategori/uom/vendor/rak baru sesekali) -- cache 5 menit, invalidate manual di
    // addMasterValue() tiap kali ada nilai baru ditambahkan.
    var cache = CacheService.getScriptCache();
    var cached = cache.get('masterLists_v1');
    if (cached) return JSON.parse(cached);

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    function readList(name) {
      var sh = ss.getSheetByName(name);
      if (!sh || sh.getLastRow() < 2) return [];
      return sh.getRange(2,1,sh.getLastRow()-1,1).getValues()
        .map(function(r){ return String(r[0]||'').trim(); })
        .filter(function(v){ return v; });
    }
    var result = {
      status: 'ok',
      kategori: readList(SHEET_KATEGORI),
      uom:      readList(SHEET_UOM),
      vendor:   readList(SHEET_VENDOR),
      rak:      readList(SHEET_RAK)
    };
    cache.put('masterLists_v1', JSON.stringify(result), 300); // 5 menit
    return result;
  } catch(err) {
    console.error('getMasterLists error: ' + (err && err.stack ? err.stack : err));
    return genericError_('getMasterLists');
  }
}

function addMasterValue(body) {
  try {
    var type = String(body.type||'').toLowerCase();
    var val  = String(body.value||'').trim();
    if (!val) return { status:'error', message:'Nilai tidak boleh kosong' };
    var sheetName = { kategori:SHEET_KATEGORI, uom:SHEET_UOM, vendor:SHEET_VENDOR, rak:SHEET_RAK }[type];
    if (!sheetName) return { status:'error', message:'Tipe master tidak dikenal: ' + type };

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(sheetName);
    if (!sh) { sh = ss.insertSheet(sheetName); sh.getRange(1,1).setValue('Nilai').setFontWeight('bold'); sh.setFrozenRows(1); }

    var existing = sh.getLastRow() >= 2
      ? sh.getRange(2,1,sh.getLastRow()-1,1).getValues().map(function(r){ return String(r[0]||'').trim().toUpperCase(); })
      : [];
    if (existing.indexOf(val.toUpperCase()) !== -1) return { status:'ok', message:'Sudah ada', value:val };

    sh.appendRow([safeCell_(val)]); /* FIX BE-05 */
    CacheService.getScriptCache().remove('masterLists_v1'); // invalidate cache biar getMasterLists lihat nilai baru
    return { status:'ok', message:'Ditambahkan', value:val };
  } catch(err) {
    console.error('addMasterValue error: ' + (err && err.stack ? err.stack : err));
    return genericError_('addMasterValue');
  }
}

// ============================================================
//  RESYNC MASTER-LIST DARI DATA YANG SUDAH ADA (opsional, manual)
//  Beda dengan setupSheets() (yang cukup dijalankan SEKALI di awal utk
//  MEMBUAT ke-8 sheet): fungsi ini untuk REBUILD isi Master_Vendor &
//  Master_Rak dengan menyisir Vendor/RAK yang pernah dipakai di
//  Transaksi_Log/Stok_Per_Rak -- berguna kalau dropdown vendor/rak di
//  app "kotor" (banyak variasi ejaan) dan mau disamakan ulang.
// ============================================================
function setupMasterListSheetsCore() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var vendorSet={}, kategoriSet={}, uomSet={};

  // FIX v5.13 (Audit G-06): dulu key dictionary di sini pakai nilai APA ADANYA
  // (case-sensitive) -- "Acme" dan "ACME" jadi 2 entri beda di Master_Vendor/UOM
  // walau sebenarnya barang/vendor yang sama. Sekarang key-nya di-uppercase dulu
  // (dedup case-insensitive), tapi bentuk TAMPILAN yang disimpan tetap versi
  // PERTAMA yang ditemukan di data (bukan dipaksa jadi UPPERCASE semua), supaya
  // dropdown tetap enak dibaca.
  function addDedup(set, raw) {
    var v = String(raw||'').trim();
    if (!v) return;
    var key = v.toUpperCase();
    if (!set[key]) set[key] = v; // simpan bentuk pertama yg ditemukan
  }

  // Vendor/Kategori/Unit sekarang datang dari Transaksi_Log (vendor) & Master_Item (kategori/unit)
  var trx = ss.getSheetByName(SHEET_TRANSAKSI);
  if (trx && trx.getLastRow()>=2) {
    trx.getRange(2,1,trx.getLastRow()-1,COL_TRX.VENDOR+1).getValues().forEach(function(r){
      addDedup(vendorSet, r[COL_TRX.VENDOR]);
    });
  }
  var master = ss.getSheetByName(SHEET_MASTER);
  var rakSet = {};
  if (master && master.getLastRow()>=2) {
    master.getRange(2,1,master.getLastRow()-1,9).getValues().forEach(function(r){
      addDedup(uomSet, r[COL_MASTER.UNIT]);
      addDedup(kategoriSet, r[COL_MASTER.KATEGORI]);
    });
  }
  var rakSld = ss.getSheetByName(SHEET_RAK_SALDO);
  if (rakSld && rakSld.getLastRow()>=2) {
    rakSld.getRange(2,1,rakSld.getLastRow()-1,COL_RAK_SALDO.RAK+1).getValues().forEach(function(r){
      addDedup(rakSet, textMarkerStrip_(r[COL_RAK_SALDO.RAK]));
    });
  }

  function writeList(name, values, defaults) {
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    sh.clearContents();
    sh.getRange(1,1).setValue('Nilai').setBackground('#1a3a7a').setFontColor('#ffffff').setFontWeight('bold');
    sh.setFrozenRows(1);
    // `values` sudah dedup case-insensitive (key=UPPERCASE, value=bentuk tampilan);
    // `defaults` di-dedup dgn cara sama supaya default juga tidak dobel dgn data asli.
    var all = {};
    defaults.forEach(function(d){ addDedup(all, d); });
    Object.keys(values).forEach(function(k){ if (!all[k]) all[k] = values[k]; });
    var list = Object.keys(all).map(function(k){ return all[k]; }).sort();
    if (list.length) sh.getRange(2,1,list.length,1).setValues(list.map(function(v){ return [v]; }));
    return list.length;
  }

  var n1 = writeList(SHEET_VENDOR,   vendorSet,   []);
  var n2 = writeList(SHEET_RAK,      rakSet,      []);
  var n3 = writeList(SHEET_UOM,      uomSet,      ['Pcs','Set','Unit','Box','Kg','Liter']);
  var n4 = writeList(SHEET_KATEGORI, kategoriSet, ['Tool','Consumable','Sparepart','Raw Material']);

  CacheService.getScriptCache().remove('masterLists_v1'); // invalidate cache setelah resync

  return { ok:true, vendor:n1, rak:n2, uom:n3, kategori:n4 };
}

// Dipakai manual dari editor Apps Script (dropdown fungsi -> Run) -- tampilkan alert di Sheets.
function setupMasterListSheets() {
  var r = setupMasterListSheetsCore();
  SpreadsheetApp.getUi().alert(
    '✅ Master list siap!\n• Vendor: ' + r.vendor + '\n• Rak: ' + r.rak + '\n• Unit: ' + r.uom + '\n• Kategori: ' + r.kategori
  );
}

// FIX v5.13 (Audit G-04/G-05/G-06): dulu resync Master_Kategori/UOM/Vendor/Rak HANYA
// bisa dijalankan manual dari editor Apps Script (setupMasterListSheets di atas) --
// itu sebabnya Master_Rak sempat "basi" (cuma 1 nilai lama, padahal rak aktual di
// Stok_Per_Rak sudah lebih banyak) dan Master_Kategori/Vendor/UOM tidak overlap dgn
// nilai aktual: tidak ada yang inisiatif buka editor Apps Script buat jalankannya.
// Sekarang ada versi API-nya, dipanggil dari tombol "Admin Database" di aplikasi --
// resync jadi semudah klik tombol, tidak perlu buka Apps Script sama sekali.
function apiResyncMasterLists() {
  try {
    var r = setupMasterListSheetsCore();
    return {
      status:'ok',
      message:'Resync master list selesai - Vendor: '+r.vendor+', Rak: '+r.rak+', Unit: '+r.uom+', Kategori: '+r.kategori+'.',
      vendor:r.vendor, rak:r.rak, uom:r.uom, kategori:r.kategori
    };
  } catch(err) {
    console.error('apiResyncMasterLists error: ' + (err && err.stack ? err.stack : err));
    return genericError_('apiResyncMasterLists');
  }
}

// ============================================================
//  FIND ROW INDEX (helper - PHASE 0 audit P3: konsolidasi duplicate logic)
//  Dulu pola "getValues() lalu loop for cari row yang cocok" ditulis ulang
//  scara terpisah di updateSaldo, updateRakSaldo, dan getStockLedger --
//  masing-masing identik persis kecuali kolom & jumlah kriteria yang
//  dibandingkan. Diekstrak jadi 1 helper di sini; TIDAK mengubah cara/kapan
//  data dibaca dari sheet (caller tetap yang menentukan range getRange/
//  getValues, jadi karakteristik performa tiap fungsi TIDAK berubah) --
//  murni menghilangkan duplikasi logic pencariannya saja.
//  `data`     : hasil getValues() (array 2D) yang SUDAH dibaca oleh caller.
//  `matchers` : array pasangan [kolomIndex, nilaiPembanding], semua harus
//               cocok (AND). Perbandingan selalu trim+uppercase, konsisten
//               dengan kebiasaan existing code (ID_Item, RAK, dst).
//  Return: index baris di `data` (0-based) yang cocok, atau -1 kalau tidak ketemu.
// ============================================================
function findRowIndex(data, matchers) {
  for (var i=0; i<data.length; i++) {
    var row = data[i];
    var isMatch = true;
    for (var j=0; j<matchers.length; j++) {
      var col = matchers[j][0], val = matchers[j][1];
      if (String(row[col]||'').trim().toUpperCase() !== val) { isMatch = false; break; }
    }
    if (isMatch) return i;
  }
  return -1;
}

// BUG-1 (2026-10-15): varian findRowIndex untuk kolom yang nilainya mungkin
// sudah melewati safeCell_() (tanda kutip paksa-teks). Kedua sisi dinormalkan
// lewat textMarkerStrip_ dulu, jadi lookup tetap cocok apa pun yang Sheets
// lakukan terhadap tanda kutip itu. Dipakai untuk kolom KUNCI GABUNG saja,
// bukan untuk pencarian teks bebas yang tidak memerlukannya.
function findRowIndexLoose(data, matchers) {
  for (var i=0; i<data.length; i++) {
    var row = data[i];
    var isMatch = true;
    for (var j=0; j<matchers.length; j++) {
      var col = matchers[j][0], val = matchers[j][1];
      if (textMarkerStrip_(row[col]).trim().toUpperCase() !== textMarkerStrip_(val).trim().toUpperCase()) { isMatch = false; break; }
    }
    if (isMatch) return i;
  }
  return -1;
}

// ============================================================
//  ROW LOOKUP BY COLUMN VALUE (Audit F-07, Low) - getHistory/getStockLedger dulu
//  membaca SELURUH Transaksi_Log (semua 13 kolom, semua baris) ke memory Apps
//  Script lalu filter per-item di JS, padahal biasanya cuma sebagian kecil baris
//  yang cocok untuk 1 itemId. Sekarang: scan HANYA kolom ID_Item (1 kolom, bukan
//  13) untuk cari nomor baris yang cocok, baru getRangeList() untuk ambil data
//  LENGKAP cuma baris-baris yang match itu. Kolom ID tetap harus di-scan penuh
//  (Sheets tidak punya indeks bawaan tanpa struktur data tambahan), tapi volume
//  data yang ditransfer dari Sheets API turun drastis (1 kolom + N baris cocok,
//  bukan 13 kolom x seluruh baris) -- makin besar Transaksi_Log, makin terasa.
// ============================================================
function findMatchingRowNumbers_(sheet, colIndex0, lastRow, matchValueUpper) {
  if (lastRow < 2) return [];
  var colVals = sheet.getRange(2, colIndex0+1, lastRow-1, 1).getValues();
  var rowNums = [];
  for (var i=0; i<colVals.length; i++) {
    if (String(colVals[i][0]||'').trim().toUpperCase() === matchValueUpper) rowNums.push(i+2); // nomor baris sheet asli (1-based, +1 utk header)
  }
  return rowNums;
}

function getRowsByNumbers_(sheet, rowNumbers, numCols) {
  if (!rowNumbers.length) return [];
  var lastCol = columnToLetter_(numCols);

  // FIX RENDAH (N+1): kalau jumlah baris diminta mendekati seluruh sheet,
  // baca sekali rentang penuh alih-alih getRangeList per-baris.
  var totalData = Math.max(0, sheet.getLastRow() - 1);
  if (rowNumbers.length >= Math.max(50, totalData * 0.8)) {
    var all = sheet.getRange(2, 1, totalData, numCols).getValues();
    var byNum = {};
    for (var i=0; i<all.length; i++) byNum[i+2] = all[i];
    return rowNumbers.map(function(r){ return byNum[r] || []; });
  }

  // Sebaliknya: kelompokkan nomor baris berurutan jadi range contiguous
  // (mengurangi jumlah panggilan range dari N menjadi ~#segmen).
  var sorted = rowNumbers.slice().sort(function(a,b){ return a-b; });
  var segments = [];
  var segStart = sorted[0], segEnd = sorted[0];
  for (var s=1; s<sorted.length; s++) {
    if (sorted[s] === segEnd + 1) { segEnd = sorted[s]; }
    else { segments.push([segStart, segEnd]); segStart = segEnd = sorted[s]; }
  }
  segments.push([segStart, segEnd]);

  var byNum2 = {};
  segments.forEach(function(seg){
    var a1 = 'A'+seg[0]+':'+lastCol+seg[1];
    var vals = sheet.getRange(a1).getValues();
    for (var r=0; r<vals.length; r++) byNum2[seg[0]+r] = vals[r];
  });
  return rowNumbers.map(function(r){ return byNum2[r] || []; });
}

function columnToLetter_(colNum) {
  var letter = '';
  while (colNum > 0) {
    var rem = (colNum-1) % 26;
    letter = String.fromCharCode(65+rem) + letter;
    colNum = Math.floor((colNum-1)/26);
  }
  return letter;
}

// ============================================================
//  HELPERS
// ============================================================
function fmtDate(val) {
  if (!val || val==='') return '';
  if (val instanceof Date) {
    try { return Utilities.formatDate(val, Session.getScriptTimeZone(), 'dd/MM/yyyy'); }
    catch(e) { return String(val); }
  }
  return String(val);
}

function fmtDateTime(val) {
  if (!val || val==='') return '';
  if (val instanceof Date) {
    try { return Utilities.formatDate(val, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm'); }
    catch(e) { return String(val); }
  }
  return String(val);
}


// ============================================================
//  v5.27 - IMPOR EXCEL (mode MERGE idempotent). Lihat CHANGELOG v5.27.
// ============================================================
var IMPORT_MAX_ITEMS_        = 3000;
var IMPORT_MAX_ENTRIES_DRY_  = 8000;
var IMPORT_MAX_ENTRIES_COMMIT_ = 800;

function importTz_() {
  try { if (typeof Session !== 'undefined' && Session.getScriptTimeZone) return Session.getScriptTimeZone(); } catch (e) {}
  return 'UTC';
}
function importValidYmd_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));
  if (!m) return null;
  var y = +m[1], mo = +m[2], d = +m[3];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y: y, m: mo, d: d };
}
// HARUS identik dengan entryKey() di js/importexcel.js
function importKey_(id, jenis, dateStr, qty, ref) {
  return id + '|' + jenis + '|' + dateStr + '|' + (Math.round(qty * 1000) / 1000) + '|' + (jenis === 'MASUK' ? String(ref||'').trim().replace(/^'/, '').toUpperCase() : '');   // safeCell_ menambah "'" di depan teks berawalan = + - @
}
// v5.29 IMP-01/IMP-02: normalisasi timestamp & qty dari Transaksi_Log untuk kunci dedup.
// Baris log bisa tersimpan dengan timestamp TEKS "dd/MM/yyyy..." atau qty teks "5,5"
// (edit manual / alat lain). Dulu dedup buta terhadapnya (bukan Date -> dilewati,
// parseFloat("5,5") -> 5) sehingga impor ulang file yang sama MENGGANDAKAN baris.
function importTsYmd_(ts, tz) {
  if (ts instanceof Date) {
    try { return String(Utilities.formatDate(ts, tz, 'yyyy-MM-dd')).substring(0, 10); } catch (e) { return ''; }
  }
  var s = String(ts === null || ts === undefined ? '' : ts).trim();
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T].*)?$/.exec(s);
  if (m) {
    var y = +m[3], mo = +m[2], d = +m[1];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d)
      ? y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d : '';
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { var dp = importValidYmd_(s.substring(0, 10)); return dp ? s.substring(0, 10) : ''; }
  return '';
}
function importQtyNum_(q) {
  if (typeof q === 'number') return isFinite(q) ? q : 0;
  var s = String(q === null || q === undefined ? '' : q).trim();
  if (!s) return 0;
  var c = (s.match(/,/g) || []).length, t = (s.match(/\./g) || []).length;
  if (c > 0 && t > 0) s = s.replace(/\./g, '').replace(/,/g, '.');   // "1.000,5" -> 1000.5
  else if (c === 1) s = s.replace(',', '.');                        // "5,5" -> 5.5
  else if (t > 1) s = s.replace(/\./g, '');                         // "1.000.000" -> 1000000
  var f = parseFloat(s);
  return isFinite(f) ? f : 0;
}
// v5.30 IMP-10: ganti ID_Item di Stok_Saldo & Stok_Per_Rak (dipakai saat import bertahap,
// karena rebuild penuh hanya terjadi pada chunk final).
function renameSaldoIds_(map) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  [SHEET_SALDO, SHEET_RAK_SALDO].forEach(function (nm) {
    var sh = ss.getSheetByName(nm);
    if (!sh) return;
    var last = sh.getLastRow();
    if (last < 2) return;
    var col = sh.getRange(2, 1, last - 1, 1).getValues();
    var edits = [];
    for (var i = 0; i < col.length; i++) {
      var id = String(col[i][0] || '').trim().toUpperCase();
      if (map[id]) edits.push([i + 2, map[id]]);
    }
    edits.forEach(function (e) { sh.getRange(e[0], 1, 1, 1).setValue(e[1]); });
  });
}
function importStr_(v, max) { return String(v === null || v === undefined ? '' : v).trim().substring(0, max); }

function importValidate_(body) {
  var mode = String(body.mode || 'dry');
  if (mode !== 'dry' && mode !== 'commit') return { error: 'mode harus dry atau commit' };
  var items = Array.isArray(body.items) ? body.items : [];
  var entries = Array.isArray(body.entries) ? body.entries : [];
  if (items.length > IMPORT_MAX_ITEMS_) return { error: 'Terlalu banyak item (maks ' + IMPORT_MAX_ITEMS_ + ')' };
  var maxE = mode === 'commit' ? IMPORT_MAX_ENTRIES_COMMIT_ : IMPORT_MAX_ENTRIES_DRY_;
  if (entries.length > maxE) return { error: 'Terlalu banyak transaksi per permintaan (maks ' + maxE + ')' };
  var idRe = /^[A-Z0-9][A-Z0-9\-_.\/ ]{0,39}$/;
  var cleanItems = [], seen = {};
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var rawId = String(it.id == null ? '' : it.id).trim();
    if (rawId.length > 40) return { error: 'ID item terlalu panjang (maks 40 karakter) pada item ke-' + (i + 1) + ': "' + rawId.substring(0, 50) + '"' };
    var id = importStr_(it.id, 40).toUpperCase();
    if (!idRe.test(id)) return { error: 'ID item tidak valid pada item ke-' + (i + 1) + ': "' + id.substring(0, 40) + '"' };
    if (seen[id]) continue;
    seen[id] = true;
    cleanItems.push({ id: id, nama: importStr_(it.nama, 200) || id, spec: importStr_(it.spec, 200), unit: importStr_(it.unit, 20),
      user: importStr_(it.user, 50), bc: importStr_(it.bc, 20), kategori: importStr_(it.kategori, 40) });
  }
  var cleanEntries = [];
  for (var j = 0; j < entries.length; j++) {
    var e = entries[j] || {};
    var rawEid = String(e.id == null ? '' : e.id).trim();
    if (rawEid.length > 40) return { error: 'ID item terlalu panjang (maks 40 karakter) pada transaksi ke-' + (j + 1) + ': "' + rawEid.substring(0, 50) + '"' };
    var eid = importStr_(e.id, 40).toUpperCase();
    if (!idRe.test(eid)) return { error: 'ID item tidak valid pada transaksi ke-' + (j + 1) + ': "' + eid.substring(0, 40) + '"' };
    var jenis = importStr_(e.j, 10).toUpperCase();
    if (jenis !== 'MASUK' && jenis !== 'KELUAR') return { error: 'Jenis tidak valid pada transaksi ke-' + (j + 1) };
    var dp = importValidYmd_(e.d);
    if (!dp) return { error: 'Tanggal tidak valid pada transaksi ke-' + (j + 1) };
    var q = typeof e.q === 'number' ? e.q : parseFloat(e.q);
    if (!isFinite(q) || q <= 0 || q > 1e9) return { error: 'Qty tidak valid pada transaksi ke-' + (j + 1) };
    var n = parseInt(e.n, 10); if (!isFinite(n) || n < 1) n = 1; if (n > 1000) return { error: 'Jumlah kembar tidak wajar pada transaksi ke-' + (j + 1) };
    cleanEntries.push({ id: eid, j: jenis, d: String(e.d), dp: dp, q: Math.round(q * 1000) / 1000, n: n,
      ref: importStr_(e.ref, 60), rak: importStr_(e.rak, 30).toUpperCase() || '-', ven: importStr_(e.ven, 100), ket: importStr_(e.ket, 100) });
  }
  return { mode: mode, items: cleanItems, entries: cleanEntries, backup: body.backup === true, final: body.final === true };
}

function importExcel(body) {
  try {
    /* CHANGELOG v5.29 (perbaikan hasil uji 10 skema 2026-11-11):
       - IMP-01: dedup mengenali timestamp Transaksi_Log berbentuk TEKS "dd/MM/yyyy" (importTsYmd_).
       - IMP-02: dedup mengenali qty tersimpan sebagai teks "5,5" / "1.000,5" (importQtyNum_).
       - IMP-03: hasil dry menambah nameMismatch (nama Excel beda dgn Master_Item utk ID sama).
       - IMP-04: dupNameSpecCount/unknownCount dilaporkan utk pratinjau & konfirmasi UI.
       - IMP-06: ID >40 karakter kini DITOLAK, bukan dipangkas diam-diam. */
    /* CHANGELOG v5.30 (auto-match item sementara, 2026-11-12):
       - IMP-10 (PROMOTE): item baru berkode ASLI yang Nama+Spec-nya cocok dengan item
         master berkode sementara AUTO-* -> ID item lama DIUPDATE ke kode asli
         (Master_Item + Transaksi_Log + Stok_Saldo/Stok_Per_Rak), bukan item baru.
       - IMP-11 (ALIAS): item baru berkode AUTO-* yang Nama+Spec-nya sudah ada di
         master -> transaksi dialihkan ke kode master, item AUTO tidak dibuat.
       - Entry identik dalam batch (hasil alias) digabung dengan menjumlah n.
       - Pratinjau melaporkan autoPromote/autoAlias; commit butuh konfirmasi UI. */
    var v = importValidate_(body || {});
    if (v.error) return { status: 'error', message: v.error };
    var commit = v.mode === 'commit';
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var master = ss.getSheetByName(SHEET_MASTER);
    var trx = ss.getSheetByName(SHEET_TRANSAKSI);
    if (!master || !trx) return { status: 'error', message: 'Sheet Master_Item / Transaksi_Log tidak ditemukan' };

    var lock = null;
    if (commit) {
      lock = LockService.getScriptLock();
      try { lock.waitLock(30000); } catch (e) { return { status: 'error', message: 'Server sibuk. Coba lagi sebentar.' }; }
    }
    try {
      var tz = importTz_();
      // --- 1) Master_Item yang sudah ada ---
      var mLast = master.getLastRow();
      var info = {}, nameSpec = {}, itemsExisting = 0, archived = {}, mrow = {};
      if (mLast >= 2) {
        master.getRange(2, 1, mLast - 1, 10).getValues().forEach(function (r, i) {
          var id = String(r[COL_MASTER.ID] || '').trim().toUpperCase();
          if (!id) return;
          info[id] = { nama: String(r[COL_MASTER.NAMA] || ''), spec: String(r[COL_MASTER.SPEC] || '') };
          nameSpec[(info[id].nama + '|' + info[id].spec).toLowerCase()] = id;
          if (String(r[COL_MASTER.STATUS] || '').trim().toLowerCase() === 'arsip') archived[id] = true;
          mrow[id] = i + 2;
        });
      }
      /* v5.30 IMP-10/IMP-11 AUTO MATCH: pencocokan Nama+Spesifikasi.
         - PROMOTE: item baru berkode ASLI cocok dgn item master berkode sementara
           AUTO-* -> ID item lama DIUPDATE ke kode asli (master + log + saldo ikut),
           BUKAN dibuat item baru. Ini kasus: Excel lama tanpa kode -> AUTO-<hash>;
           Excel berikutnya membawa kode asli -> jangan jadi dobel input.
         - ALIAS: item baru berkode AUTO-* tapi Nama+Spec sudah ada di master ->
           transaksinya dialihkan ke kode master; item AUTO tidak dibuat. */
      var newItems = [], dupNameSpec = [], nameMismatch = [], autoPromote = [], autoAlias = [];
      v.items.forEach(function (it) {
        var k = (it.nama + '|' + it.spec).toLowerCase();
        if (info[it.id]) {
          itemsExisting++;
          // v5.29 IMP-03: item lama tapi nama di Excel beda -> sinyal kuat kolisi repairCode
          // (dua kode berbeda dirapikan ke ID sama) atau drift nama; dilaporkan di pratinjau.
          var nmA = String(info[it.id].nama || '').trim().toLowerCase();
          var nmB = String(it.nama || '').trim().toLowerCase();
          if (nmB && nmA !== nmB) nameMismatch.push({ id: it.id, excel: it.nama, master: info[it.id].nama });
          return;
        }
        if (!/^AUTO-/.test(it.id) && nameSpec[k] && /^AUTO-/.test(nameSpec[k]) && !archived[nameSpec[k]]) {
          autoPromote.push({ autoId: nameSpec[k], newId: it.id, nama: it.nama });
          nameSpec[k] = it.id;   // pasangan lain dgn Nama+Spec sama -> dupNameSpec, bukan promote ganda
          return;
        }
        if (/^AUTO-/.test(it.id) && nameSpec[k]) {
          autoAlias.push({ autoId: it.id, toId: nameSpec[k], nama: it.nama });
          return;
        }
        newItems.push(it);
        if (nameSpec[k]) dupNameSpec.push({ id: it.id, existingId: nameSpec[k], nama: it.nama });
        else nameSpec[k] = it.id;
      });
      var known = {}; Object.keys(info).forEach(function (k) { known[k] = true; });
      newItems.forEach(function (it) { known[it.id] = true; });
      autoPromote.forEach(function (p) { known[p.newId] = true; });
      var idAlias = {};
      autoAlias.forEach(function (a) { idAlias[a.autoId] = a.toId; });
      var unknown = {}, entries = [];
      v.entries.forEach(function (e) {
        var rid = idAlias[e.id] || e.id;
        if (known[rid]) { e.id = rid; entries.push(e); } else unknown[rid] = true;
      });
      // v5.30: entry identik (id|jenis|tgl|qty|ref|rak sama, hasil alias dalam batch yang
      // sama) digabung dgn menjumlah n -- total baris TIDAK berubah, rak berbeda tak tersentuh.
      var seenE = {};
      entries = entries.filter(function (e) {
        var ek = e.id + '|' + e.j + '|' + e.dp.y + '-' + e.dp.m + '-' + e.dp.d + '|' + e.q + '|' + e.ref + '|' + e.rak;
        if (seenE[ek]) { seenE[ek].n += e.n; return false; }
        seenE[ek] = e; return true;
      });

      // --- 2) Transaksi_Log yang sudah ada (hitung multiset kunci + riwayat per item utk saldo berjalan) ---
      var idsNeeded = {}; entries.forEach(function (e) { idsNeeded[e.id] = true; });
      // v5.30: baris log ber-ID sementara yang akan di-promote dihitung atas nama kode barunya
      var promAlias = {}; autoPromote.forEach(function (p) { idsNeeded[p.autoId] = true; promAlias[p.autoId] = p.newId; });
      var have = {}, hist = {}, tLast = trx.getLastRow();
      if (tLast >= 2) {
        trx.getRange(2, 1, tLast - 1, 13).getValues().forEach(function (row) {
          var id = String(row[COL_TRX.ID] || '').trim().toUpperCase();
          if (!id || !idsNeeded[id]) return;
          var rid = promAlias[id] || id;                   // v5.30: AUTO -> kode asli
          var ts = row[COL_TRX.TIMESTAMP];
          var jenis = String(row[COL_TRX.JENIS] || '').toUpperCase();
          var qty = importQtyNum_(row[COL_TRX.QTY]);       // v5.29 IMP-02: qty teks "5,5" tetap dikenali
          var d10 = importTsYmd_(ts, tz);                  // v5.29 IMP-01: timestamp teks tetap dikenali
          if (!d10) return;
          var k = importKey_(rid, jenis, d10, qty, row[COL_TRX.NO_REF]);
          have[k] = (have[k] || 0) + 1;
          if (ts instanceof Date) {                        // saldo berjalan hanya utk ts Date asli
            if (!hist[rid]) hist[rid] = [];
            hist[rid].push({ ts: ts.getTime(), s: jenis === 'MASUK' ? qty : (jenis === 'KELUAR' ? -qty : 0) });
          }
        });
      }

      // --- 3) Tentukan baris yang benar-benar ditambah ---
      var toAdd = [], masukAdd = 0, keluarAdd = 0, alreadyExist = 0;
      entries.forEach(function (e) {
        var k = importKey_(e.id, e.j, e.d, e.q, e.ref);
        var h = have[k] || 0, use = Math.min(h, e.n);
        have[k] = h - use; alreadyExist += use;
        for (var c = 0; c < e.n - use; c++) { toAdd.push(e); if (e.j === 'MASUK') masukAdd++; else keluarAdd++; }
      });
      var result = { status: 'ok', mode: v.mode, itemsNew: newItems.length, itemsExisting: itemsExisting,
        masukAdd: masukAdd, keluarAdd: keluarAdd, alreadyExist: alreadyExist,
        dupNameSpec: dupNameSpec.slice(0, 10), dupNameSpecCount: dupNameSpec.length,
        nameMismatch: nameMismatch.slice(0, 10), nameMismatchCount: nameMismatch.length,
        autoPromote: autoPromote.slice(0, 10), autoPromoteCount: autoPromote.length,
        autoAlias: autoAlias.slice(0, 10), autoAliasCount: autoAlias.length,
        unknownIds: Object.keys(unknown).slice(0, 10), unknownCount: Object.keys(unknown).length };
      if (!commit) return result;

      // --- 4) COMMIT ---
      if (v.backup && (toAdd.length || newItems.length)) {
        // FIX DBG-04 (2026-10-13): nama sebelumnya hanya 'yyyyMMdd_HHmm' (resolusi menit)
        // TANPA cek unik. Sheet.copyTo() sudah menempelkan salinan ke spreadsheet dengan
        // nama "Copy of Transaksi_Log"; setName() ke nama yang sudah dipakai melempar
        // IllegalArgumentException, jadi import yang sah gagal - dan karena catch tidak
        // pernah menghapus salinannya, tiap percobaan meninggalkan satu sheet yatim.
        var bbase = 'Transaksi_Log_backup_' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd_HHmm');
        var bname = bbase, bSuffix = 1;
        while (ss.getSheetByName(bname)) { bname = bbase + '_' + (++bSuffix); }
        var copy = null;
        try {
          copy = trx.copyTo(ss);
          copy.setName(bname);
          result.backupSheet = bname;
        } catch (be) {
          if (copy) { try { ss.deleteSheet(copy); } catch (e3) { /* orphan tertinggal */ } }
          console.error('importExcel backup gagal: ' + (be && be.stack ? be.stack : be));
          // Backup adalah langkah PERTAMA di commit, jadi kalau gagal di sini BELUM ADA
          // data yang ditulis -> penolakan DEFINITIF (bukan uncertain).
          return { status: 'error', message: 'Backup Transaksi_Log gagal - import dibatalkan, tidak ada data yang diubah.' };
        }
      }
      if (newItems.length) {
        var no0 = mLast < 2 ? 1 : mLast;
        var mrows = newItems.map(function (it, i) {
          return [no0 + i, it.id, safeCell_(it.nama), safeCell_(it.spec), safeCell_(it.user), safeCell_(it.bc), safeCell_(it.unit), safeCell_(it.kategori), 0];
        });
        master.getRange(mLast + 1, 1, mrows.length, 9).setValues(mrows);
        newItems.forEach(function (it) { info[it.id] = { nama: it.nama, spec: it.spec }; });
      }
      // --- v5.30 IMP-10: eksekusi PROMOTE (ID item sementara -> kode asli) ---
      // Master_Item kolom ID + Transaksi_Log kolom ID_Item diganti; Stok_Saldo &
      // Stok_Per_Rak: rebuild penuh saat final, atau rename langsung saat import bertahap.
      if (autoPromote.length) {
        var promMap = {}; autoPromote.forEach(function (p) { promMap[p.autoId] = p.newId; });
        autoPromote.forEach(function (p) { info[p.newId] = info[p.autoId] || { nama: p.nama, spec: '' }; });
        autoPromote.forEach(function (p) {
          var mr = mrow[p.autoId];
          if (mr) master.getRange(mr, COL_MASTER.ID + 1, 1, 1).setValue(p.newId);
        });
        if (tLast >= 2) {
          var idColAll = trx.getRange(2, COL_TRX.ID + 1, tLast - 1, 1).getValues();
          var renames = [];
          for (var ir = 0; ir < idColAll.length; ir++) {
            var ridNow = String(idColAll[ir][0] || '').trim().toUpperCase();
            if (promMap[ridNow]) renames.push([ir + 2, promMap[ridNow]]);
          }
          renames.forEach(function (rn) { trx.getRange(rn[0], COL_TRX.ID + 1, 1, 1).setValue(rn[1]); });
        }
        if (!v.final) renameSaldoIds_(promMap);
      }
      if (toAdd.length) {
        var admin = String(body.verifiedAdmin || body.admin || 'Impor Excel');
        var rows = toAdd.map(function (e) {
          var ts = new Date(e.dp.y, e.dp.m - 1, e.dp.d, e.j === 'MASUK' ? 12 : 13, 0, 0);
          return { e: e, ts: ts, s: e.j === 'MASUK' ? e.q : -e.q, before: 0, after: 0 };
        });
        // saldo berjalan per item, urut kronologis (riwayat lama + baris baru)
        var byItem = {};
        rows.forEach(function (r) { (byItem[r.e.id] = byItem[r.e.id] || []).push(r); });
        Object.keys(byItem).forEach(function (id) {
          var list = (hist[id] || []).map(function (h) { return { t: h.ts, s: h.s, row: null, ord: 0 }; });
          byItem[id].forEach(function (r, i) { list.push({ t: r.ts.getTime(), s: r.s, row: r, ord: i + 1 }); });
          list.sort(function (a, b) { return a.t - b.t || b.s - a.s || a.ord - b.ord; });
          var run = 0;
          list.forEach(function (x) { if (x.row) x.row.before = run; run += x.s; if (x.row) x.row.after = run; });
        });
        var out = rows.map(function (r) {
          var e = r.e, nm = info[e.id] || { nama: e.id, spec: '' };
          return [r.ts, e.id, safeCell_(nm.nama), safeCell_(nm.spec), e.j, e.q, safeCell_(e.rak), safeCell_(e.ven), safeCell_(e.ref),
            r.before, r.after, safeCell_(e.ket || 'IMPOR-EXCEL'), safeCell_(admin)];
        });
        trx.getRange(tLast + 1, 1, out.length, 13).setValues(out);
        invalidateTrxLogCache_();
      }
      SpreadsheetApp.flush();
      if (v.final) {
        var rc = recalculateAllSaldoLocked_();
        result.recalc = !!(rc && rc.ok);
        if (!result.recalc) { result.status = 'partial'; result.message = 'Data masuk, tapi kalkulasi ulang saldo gagal. Jalankan "Kalkulasi Ulang Stok" dari Admin Database.'; }
      }
      if (newItems.length || autoPromote.length || toAdd.length || v.final) {
        result.dataRevision = String(bumpDataRevision_());
      }
      return result;
    } finally {
      if (lock) { try { lock.releaseLock(); } catch (e2) {} }
    }
  } catch (err) {
    console.error('importExcel error: ' + (err && err.stack ? err.stack : err));
    // uncertain:true - catch ini berada setelah master.setValues + trx.setValues
    // (dan bisa jadi setelah recalculateAllSaldoLocked_). Sebagian data bisa sudah
    // masuk; client tidak boleh menganggap import gagal total lalu mengulang import
    // yang sama sehingga baris Transaksi_Log jadi ganda.
    return genericError_('importExcel', true);
  }
}

/* =====================================================================
   FASE 1 POC (2026-10-29): baca Surat Jalan via Gemini AI.
   - Key disimpan di Script Properties (GAS), TIDAK di frontend.
   - Fungsi ini hanyalah PROXY AI: baca foto -> kembalikan JSON terstruktur.
   - Tidak menyentuh logika stok/transaksi. Konfirmasi semua oleh operator.
   ===================================================================== */

function simpanKeyAI(body) {
  try {
    var key = body && body.apiKey ? String(body.apiKey).trim() : '';
    if (!key) return { status: 'error', message: 'API key kosong.' };
    PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', key);
    return { status: 'ok', message: 'Gemini API key tersimpan.' };
  } catch (err) {
    console.error('simpanKeyAI error: ' + (err && err.stack ? err.stack : err));
    return genericError_('simpanKeyAI');
  }
}

function aiBacaSJ(body) {
  try {
    var key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '';
    if (!key) {
      return { status: 'error', message: 'AI belum dikonfigurasi. Simpan GEMINI_API_KEY di Project Settings -> Script Properties Apps Script.' };
    }
    var imageBase64 = body && body.imageBase64 ? String(body.imageBase64) : '';
    if (!imageBase64) {
      return { status: 'error', message: 'Foto Surat Jalan kosong.' };
    }
    var prompt = 'Baca dokumen Surat Jalan ini. Ekstrak: no surat jalan, tanggal dokumen, nama vendor/supplier (kosongkan jika tidak tertulis), dan setiap baris item (kode/nomor item, nama material, spesifikasi, jumlah, satuan). Salin persis seperti tertulis. Kembalikan JSON sesuai skema.';
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    var payload = {
      contents: [{
        parts: [
          { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } },
          { text: prompt }
        ]
      }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            no_surat_jalan: { type: 'STRING' },
            tanggal_dokumen: { type: 'STRING' },
            vendor: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  kode: { type: 'STRING' },
                  nama: { type: 'STRING' },
                  spec: { type: 'STRING' },
                  qty: { type: 'STRING' },
                  satuan: { type: 'STRING' }
                },
                required: ['kode', 'nama', 'spec', 'qty', 'satuan']
              }
            }
          },
          required: ['no_surat_jalan', 'tanggal_dokumen', 'items']
        }
      }
    };
    var res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true,
      payload: JSON.stringify(payload)
    });
    var code = res.getResponseCode();
    if (code !== 200) {
      return { status: 'error', message: 'Gemini HTTP ' + code + ': ' + res.getContentText().slice(0, 300) };
    }
    var parsed = JSON.parse(res.getContentText());
    var parts = parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts ? parsed.candidates[0].content.parts : [];
    var text = parts.map(function (p) { return p.text || ''; }).join('');
    var out;
    try { out = JSON.parse(text); } catch (e) {
      return { status: 'error', message: 'AI tidak mengembalikan JSON yang valid: ' + e.message + ' (awal: ' + text.slice(0, 120) + ')' };
    }
    return { status: 'ok', data: out };
  } catch (err) {
    return { status: 'error', message: 'aiBacaSJ: ' + (err && err.message ? err.message : err) };
  }
}
