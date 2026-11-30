# RDI Indirect Scanner

PWA (Progressive Web App) untuk scan barcode/QR transaksi masuk & keluar item indirect material (spare part, tools, consumable) — **PT Rayard Deli Indonesia**.

Aplikasi berjalan penuh di browser (bisa di-*install* ke HP/desktop seperti app biasa), dengan backend Google Apps Script + Google Sheets sebagai database.

## Fitur

- Scan barcode/QR (kamera HP) untuk transaksi **MASUK** / **KELUAR** stok
- Manajemen stok multi-rak (1 barang bisa tersebar di beberapa lokasi rak)
- Riwayat transaksi & kartu stok per item (rekonsiliasi otomatis)
- Mode **Editor** (bisa input/edit data) dan **Viewer** (lihat & cari saja, login username/password)
- Bekerja offline-first — draft transaksi tersimpan lokal, disinkron saat online kembali
- Dashboard ringkas: total item, total masuk/keluar bulan berjalan, item paling sering ditransaksikan
- Tools admin database: kalkulasi ulang saldo, isi ID kosong, deteksi item yatim/duplikat/ID collision
- Export data ke Excel, impor dari Excel (pratinjau dulu, aman diulang)
- **Pindah Rak** antar lokasi tanpa mengubah saldo total, serta **koreksi** transaksi (ledger append-only)
- **Foto Surat Jalan** dibaca AI (Gemini) lalu dicatat sebagai barang masuk setelah diperiksa operator
- **Cetak** kartu stok, label item, dan label rak berisi QR
- **Aset**: pelacakan tiap unit alat (gudang → mesin → tumpul → diasah vendor), lengkap dengan kontrol asah dan performa vendor
- **Alert stok minimum** dan peringatan jumlah tidak wajar

## Struktur Proyek

```
├── index.html          # Aplikasi utama (UI + logika inline: daftar item, transaksi, riwayat, dashboard, pengaturan)
├── scanner.html        # Scanner fullscreen terpisah (dibuka dari index via tombol; hasil via postMessage)
├── sw.js               # Service worker (offline caching) — nama CACHE wajib naik tiap shell berubah
├── manifest.json       # PWA manifest (nama, ikon, tema)
├── Code.gs             # Backend Google Apps Script (deploy terpisah ke Apps Script)
├── appsscript.json     # Manifest project Apps Script
├── icon-192.png, icon-512.png
├── js/
│   ├── format.js       # Helper murni (tanpa DOM): parseQty, fmtQty, fmtNum, stockGuard, anomalyStats, ...
│   ├── util.js, outbox.js, cetak.js, importexcel.js, exportexcel.js
│   └── *.min.js        # Vendor, self-hosted tanpa CDN: jsQR (decode QR), qrcode (pembuat QR), jspdf, html2pdf, xlsx, exceljs (jangan diedit/format ulang)
├── tests/
│   ├── l1/             # Statis / simulasi (Node, tanpa browser) — dijalankan di CI
│   ├── l2/, e2e/       # Browser runtime (Chrome)
│   ├── tools/          # Pembantu tes
│   └── l1/sw_shell_manifest.json   # Hash shell untuk gate cache service worker
├── .github/workflows/l1.yml        # CI: menjalankan L1 tiap push/PR ke main
├── AGENTS.md, TESTING.md, DESIGN.md, PLAN.md, CHANGELOG.md   # Aturan agen, panduan tes, desain, rencana, riwayat perubahan
├── anti-slop/          # Laporan audit
├── apps-script/        # Berkas tambahan backend (proxy AI, POC) — ditempel manual ke project Apps Script
└── poc/                # Halaman uji terpisah (tidak ikut aplikasi produksi)
```

Backend (`Code.gs`) ada di repo ini sebagai **sumber kode** — tetap harus di-*paste*/push ke project Apps Script dan di-*deploy* sebagai Web App terpisah (lihat Setup).

## Cara Kerja (teknis)

> Penjelasan alur dari sisi pengguna ada di [Cara Kerja End-to-End](#cara-kerja-end-to-end), dan aturan tiap fitur di [Logic Setiap Fitur](#logic-setiap-fitur).

```
Browser (PWA)  <──HTTP GET/POST──>  Google Apps Script (Web App)  <──>  Google Sheets
```

- **GET** — ambil data (daftar item, riwayat, dashboard, dll), bisa diakses Editor maupun Viewer (via header `X-Editor-Key` / `X-Viewer-Token`)
- **POST** — tulis data (transaksi, tambah/edit item, dll), wajib `editorKey` yang valid (body atau header)

### Offline-first

- **Shell aplikasi** (HTML/CSS/JS/ikon) di-cache service worker → buka app tanpa internet tetap bisa (menu, draft, history lokal).
- **Data live** dari Google Sheets selalu network-first — tidak di-cache SW (akurat).
- Draft transaksi & outbox tersimpan di `localStorage`; saat offline, submit ditahan sebagai outbox. Saat koneksi kembali online (atau app dibuka), outbox otomatis dikirim ulang (FIFO, retry 30s).
- Setelah **deploy ubahan app shell**, **bump `CACHE` di `sw.js`** (mis. `rdi-stok-v9` → `rdi-stok-v10`) supaya HP lama tidak terjebak cache versi sebelumnya.

### Skema data (Google Sheets)

| Sheet | Isi |
|---|---|
| `Master_Item` | Identitas barang: ID, nama, spesifikasi, kategori, unit, min stock, status |
| `Transaksi_Log` | Riwayat semua transaksi MASUK/KELUAR (append-only) |
| `Stok_Saldo` | Saldo total per item (di-cache, direkalkulasi dari Transaksi_Log) |
| `Stok_Per_Rak` | Breakdown saldo per lokasi rak |
| `Master_Kategori` / `Master_UOM` / `Master_Vendor` / `Master_Rak` | Master data dropdown |
| `Editor_Accounts` *(legacy, tidak dipakai — kode dihapus 2026-09-28)* | Tab lama. Tidak lagi dibaca kode mana pun; akun editor kini ada di `RDI_Accounts`. Tabnya masih ada di spreadsheet sampai dihapus manual. |
| `Viewer_Accounts` | Akun lihat-saja (username/password) |
| `Sync_Errors` | Log kegagalan sinkronisasi saldo (jika ada) |
| `RDI_Accounts` | Akun login editor & viewer (lihat [Panduan Akun](#panduan-akun)) |
| `Aset_Item` / `Aset_Unit` / `Aset_Movement_Log` | Jenis alat, unit fisik tiap alat, dan catatan pergerakannya (append-only) |
| `Audit_Log` | Catatan login/logout dan aksi tulis |

## Cara Kerja End-to-End

Bagian ini menjelaskan aplikasi dari sudut pandang **orang gudang**: apa yang dilakukan saat barang datang, saat barang diminta, saat rak dirapikan, dan saat ada yang salah catat. Aturan teknis per fitur ada di [Logic Setiap Fitur](#logic-setiap-fitur).

### Intinya dalam satu paragraf

Aplikasi ini adalah **buku mutasi gudang digital**. Setiap barang punya **ID** dan **kode QR** yang ditempel di barang atau raknya. Setiap kali ada barang masuk, keluar, atau pindah rak, operator memindai QR, mengisi jumlah dan rak, lalu menekan **Simpan**. Kejadian itu dicatat sebagai **satu baris baru** di Google Sheets (tidak pernah ditimpa atau dihapus), lalu saldo total dan saldo per rak ikut diperbarui. Semua angka stok, riwayat, dashboard, dan alert bisa dihitung ulang dari catatan tersebut.

### Siapa berbuat apa

| Peran | Siapa (contoh) | Yang bisa dilakukan |
|---|---|---|
| **Editor** | Operator gudang, admin gudang | Scan dan catat Masuk / Keluar / Pindah, tambah dan ubah item, koreksi transaksi, impor Excel, cetak label, tools admin database |
| **Viewer** | Pemakai barang, purchasing, atasan | Hanya melihat dan mencari stok, riwayat, dan dashboard. Tombol tulis ditolak di aplikasi **dan** di server |

Nama di kolom **admin** pada setiap transaksi diambil dari akun yang login, jadi **satu orang = satu akun**. Jangan berbagi akun editor.

### Alur kerja gudang sehari-hari

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16, "nodeSpacing": 40, "rankSpacing": 50}, "themeVariables": {"fontFamily": "Arial, Helvetica, sans-serif", "fontSize": "14px"}}}%%
flowchart TD
    A["Barang datang<br/>dari vendor"] --> B{"Item sudah<br/>terdaftar?"}
    B -->|Belum| C["Tambah item baru,<br/>lalu cetak label QR"]
    B -->|Sudah| D["Scan QR barang<br/>atau Foto Surat Jalan"]
    C --> D
    D --> E["Catat MASUK:<br/>jumlah dan rak tujuan"]
    E --> F["Taruh barang di rak<br/>sesuai yang dicatat"]
    F --> G["Barang diminta<br/>oleh pemakai"]
    G --> H["Scan QR barang,<br/>catat KELUAR dari rak"]
    H --> I{"Saldo di bawah<br/>atau sama dengan<br/>stok minimum?"}
    I -->|Ya| J["Muncul di Alert Stok,<br/>ajukan pembelian"]
    I -->|Tidak| K["Stok aman"]
    J --> A
```

### Situasi di gudang dan tombol yang dipakai

| Situasi di lapangan | Yang dilakukan operator | Efek ke stok |
|---|---|---|
| **Barang datang** dari vendor | Scan QR barang, pilih **Masuk**, isi jumlah dan rak tujuan. Untuk banyak barang sekaligus, pakai **Foto Surat Jalan** lalu periksa hasil bacaan AI | Total + qty, rak tujuan + qty |
| **Barang baru**, belum ada QR | **Tambah item** (ID dibuat otomatis, stok awal menjadi transaksi MASUK pertama), lalu **cetak label** | Stok awal tercatat sebagai MASUK |
| **Barang diminta** pemakai | Scan QR barang, pilih **Keluar**, isi jumlah dan rak asal | Total − qty, rak asal − qty |
| **Rak dirapikan**, barang dipindah | Buka **Pindah Rak**, pilih rak asal, scan atau ketik rak tujuan | Total tetap, rak asal − qty, rak tujuan + qty |
| Hanya ingin **cek stok** | Mode **Cek Stok**: lihat saldo dan sebaran rak, tanpa mengubah apa pun | Tidak ada |
| **Salah input** | Buka riwayat item, buat **Koreksi** (transaksi lawan, alasan wajib) | Dibalik oleh transaksi baru, catatan asli tetap ada |
| **Alat diasah** (pisau, cutter) | Pakai modul **Aset**: pasang ke mesin, kembali tumpul, kirim ke vendor, selesai diasah | Tiap unit fisik dilacak sendiri |
| **Saldo terlihat janggal** | Cek **Rekonsiliasi** di detail item. Bila ada selisih, minta editor menjalankan **Kalkulasi ulang saldo** | Saldo dibangun ulang dari log |

### Dari sudut pandang HP: apa yang terjadi saat menekan Simpan

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16, "nodeSpacing": 40, "rankSpacing": 50}, "themeVariables": {"fontFamily": "Arial, Helvetica, sans-serif", "fontSize": "14px"}}}%%
flowchart TD
    A["Buka aplikasi<br/>di HP atau laptop"] --> B{"Sudah<br/>login?"}
    B -->|Belum| C["Login dengan<br/>username dan password"]
    C --> D["Server beri token sesi,<br/>berlaku 6 jam"]
    B -->|Sudah| E["Muat data stok<br/>dari Google Sheets"]
    D --> E
    E --> F["Scan QR barang<br/>dengan kamera"]
    F --> G["Pilih Masuk, Keluar,<br/>atau Pindah, lalu<br/>isi jumlah dan rak"]
    G --> H{"Cek di HP:<br/>stok cukup?"}
    H -->|Tidak| I["Tombol Simpan nonaktif<br/>disertai alasan jelas"]
    H -->|Ya| J["Kirim ke server<br/>dengan requestId unik"]
    J --> K{"Server<br/>membalas?"}
    K -->|Berhasil| L["Layar hasil:<br/>saldo sebelum dan sesudah"]
    K -->|Ditolak| M["Pesan alasan, misalnya<br/>stok rak kurang"]
    K -->|"Tidak pasti<br/>atau offline"| N["Simpan di antrean<br/>Outbox di HP"]
    N --> O["Kirim ulang otomatis<br/>saat online"]
    O --> L
    L --> P["Dashboard, Riwayat,<br/>dan Alert ikut diperbarui"]
```

### Contoh nyata: "Ambil 3 pcs mata bor dari rak A-02"

| # | Yang dilihat dan dilakukan operator | Yang terjadi di balik layar |
|---|---|---|
| 1 | Buka tab **Transaksi**, scan QR barang. Muncul nama, spesifikasi, saldo total, dan saldo di tiap rak | Aplikasi membaca ID dari QR (bila tidak persis sama, dipilih kandidat terdekat) |
| 2 | Pilih **Keluar**, isi jumlah `3`, pilih rak `A-02` | Isian tersimpan sebagai draft di HP, tidak hilang bila aplikasi tertutup |
| 3 | Bila saldo A-02 kurang dari 3, tombol **Simpan Transaksi** nonaktif dan alasannya tampil. Jumlah yang tidak wajar diberi peringatan | Pemeriksaan awal di HP hanya bantuan. **Server tetap penentu akhir** |
| 4 | Tekan **Simpan Transaksi** | HP mengirim permintaan bersama `requestId` unik, nama operator dari akun, dan token sesi |
| 5 | Menunggu balasan | Server memeriksa ulang: item ada, tidak diarsipkan, jumlah valid, stok rak cukup |
| 6 | | Server menambah satu baris ke `Transaksi_Log` (waktu, ID, jenis, jumlah, rak, saldo sebelum dan sesudah, operator) |
| 7 | | Server memperbarui `Stok_Saldo` dan `Stok_Per_Rak`, dikunci agar dua orang yang menyimpan bersamaan tidak saling menimpa |
| 8 | Layar hasil: saldo sebelum → sesudah. Form kosong, siap scan berikutnya | Dashboard, riwayat, dan alert memakai data terbaru |

### Kalau sinyal gudang jelek atau putus

- Aplikasi tetap terbuka karena tampilannya disimpan di HP (service worker).
- Bila pengiriman gagal atau hasilnya **tidak bisa dipastikan**, transaksi masuk ke **Outbox** (antrean di HP, maksimal 100 entri, mulai diingatkan di 80).
- Saat koneksi kembali atau aplikasi dibuka lagi, Outbox dikirim ulang **berurutan**, dengan percobaan ulang tiap 30 detik. Operator **tidak perlu menekan Simpan lagi**: tiap tekanan Simpan membuat `requestId` baru, jadi menekan ulang bisa mencatat dua kali.
- Kiriman ulang dengan `requestId` yang sama dikenali server dan **tidak dicatat dua kali**.
- Ditolak server dengan alasan jelas (misalnya stok kurang): entri dibuang dari antrean dan operator diberi tahu. Hasil tidak pasti: entri **dipertahankan**, tidak dibuang diam-diam.

### Perjalanan hidup satu barang

```mermaid
%%{init: {"flowchart": {"htmlLabels": false, "padding": 16, "nodeSpacing": 40, "rankSpacing": 50}, "themeVariables": {"fontFamily": "Arial, Helvetica, sans-serif", "fontSize": "14px"}}}%%
flowchart TD
    A["Tambah item baru,<br/>ID dibuat otomatis"] --> B["Stok awal tercatat sebagai<br/>transaksi MASUK pertama"]
    B --> C["Cetak QR, kartu stok,<br/>dan label"]
    C --> D["Pemakaian harian:<br/>MASUK, KELUAR, PINDAH"]
    D --> E["Alert bila saldo<br/>di bawah stok minimum"]
    D --> F["Tidak dipakai lagi:<br/>Arsipkan"]
    F --> G["Tidak bisa ditransaksikan,<br/>bisa diaktifkan kembali"]
```

---

## Logic Setiap Fitur

### A. Prinsip dasar (berlaku di semua fitur)

| Prinsip | Artinya |
|---|---|
| **Log adalah sumber kebenaran** | `Transaksi_Log` hanya ditambah, tidak diedit atau dihapus. Saldo di `Stok_Saldo` dan `Stok_Per_Rak` hanyalah *cache* yang bisa dibangun ulang dari log. |
| **Kesalahan dikoreksi dengan transaksi lawan** | Salah input tidak diedit, melainkan dibalik dengan transaksi koreksi. Jejak audit utuh. |
| **Server yang memutuskan** | Aturan di HP (mis. cek stok) hanya untuk kenyamanan. Server selalu memeriksa ulang. |
| **Satu item, satu antrean** | Transaksi untuk item yang sama diproses bergantian (dikunci per item, tunggu maksimal 15 detik) supaya saldo tidak kacau. |
| **Tidak pernah diam-diam** | Bila catatan log berhasil tetapi saldo gagal diperbarui, status menjadi `partial` dan kegagalan dicatat di `Sync_Errors`, bukan dianggap sukses. |

**Rumus saldo**

| Jenis | Efek ke saldo total | Efek ke saldo rak |
|---|---|---|
| **MASUK** | + qty | rak yang dipilih + qty |
| **KELUAR** | − qty | rak yang dipilih − qty |
| **PINDAH** | tidak berubah | rak asal − qty, rak tujuan + qty |

Saldo total item = jumlah semua MASUK − jumlah semua KELUAR. PINDAH dihitung 0 karena barangnya hanya berpindah tempat.

### B. Login dan hak akses

- Login memakai **username + password** (akun disimpan di sheet `RDI_Accounts`).
- Ada dua peran:
  - **Editor**: boleh melihat dan menulis (transaksi, tambah/ubah item, impor, tools admin).
  - **Viewer**: hanya melihat dan mencari. Tombol tulis ditolak di aplikasi **dan** di server.
- Setelah login, server memberi **token sesi bertanda tangan** yang berlaku **6 jam**. Logout membuat token itu tidak berlaku lagi.
- Ganti password otomatis mematikan semua sesi lama akun itu.
- Percobaan login dibatasi (5 gagal per username dalam 15 menit) untuk mencegah tebak password.
- Nama pada kolom **admin** di setiap transaksi diambil dari **akun yang login** (diverifikasi server), bukan dari ketikan di HP.
- Detail membuat/mengganti akun ada di [Panduan Akun](#panduan-akun).

### C. Stok Item (daftar barang)

- Menampilkan semua item dengan saldo, satuan, kategori, stok minimum, dan rincian saldo per rak.
- **Cari** memakai pencocokan yang toleran salah ketik (fuzzy), dengan saran otomatis saat mengetik.
- **Urutkan** dan **Filter** (kategori, rak, rentang tanggal, tampilkan arsip). Tabel dibagi per halaman.
- **Tambah item**: nama wajib. Kalau diisi stok awal (> 0), rak wajib diisi. ID dibuat otomatis berformat `RDI-<tahun>-<nomor urut>` (nomor tertinggi + 1), dan pembuatannya dikunci agar dua orang tidak mendapat ID kembar. **Stok awal otomatis menjadi transaksi MASUK pertama**, bukan angka tersembunyi.
- **Ubah item**: nama, spesifikasi, user, BC/Non-BC, satuan, kategori, stok minimum.
- **Arsipkan / Aktifkan kembali**: item arsip tidak bisa ditransaksikan dan tidak dihitung di total item dashboard; datanya tetap ada.
- Isian baru untuk rak, vendor, satuan, dan kategori otomatis ikut masuk ke daftar master supaya muncul sebagai saran berikutnya.

### D. Scan QR dan Cek Stok

- Kamera membaca QR dengan **jsQR** (berjalan di HP, tanpa internet). Gambar diperkecil dan pembacaan dibatasi ±6 kali per detik agar HP tidak panas.
- Scanner bisa dibuka **di dalam halaman** atau **layar penuh** (`scanner.html`, lengkap dengan senter). Hasilnya dikirim kembali ke aplikasi utama.
- QR **barang** berisi ID item. QR **rak** berisi nama rak (dipakai untuk mengisi rak tujuan).
- Bila ID yang dibaca/diketik tidak persis sama, aplikasi memilih **kandidat terdekat**.
- Item arsip ditolak untuk transaksi, tetapi masih bisa dilihat lewat mode **Cek Stok**.
- Mode yang tersedia: **Transaksi**, **Cek Stok** (hanya melihat saldo dan sebaran rak, lalu bisa langsung lanjut ke Transaksi atau Pindah Rak), dan **Foto Surat Jalan**.
- Bunyi bip dan getar sebagai tanda berhasil/gagal bisa diatur.

### E. Transaksi Masuk / Keluar

Pemeriksaan di HP lalu di server:

| Pemeriksaan | Aturan |
|---|---|
| Jumlah | Angka lebih dari 0 dan paling banyak 1.000.000.000. Desimal diterima (mis. 0,5 atau 2,5) |
| Rak | Wajib diisi. Dirapikan (spasi dibuang, huruf besar). Tidak dibatasi daftar master rak |
| Item | Harus ada dan **tidak boleh berstatus Arsip** |
| **KELUAR**: stok | Jumlah tidak boleh melebihi saldo **di rak yang dipilih** |
| Kolom opsional | Vendor, No. Referensi (mis. SJ/PO), Keterangan |

**Keluwesan untuk data lama (fallback lokasi):** banyak barang lama tidak punya catatan rak yang lengkap. Bila rincian rak **tidak menutup saldo total** dan rak yang dipilih tidak punya saldo tercatat, KELUAR divalidasi terhadap **saldo total**. Dengan begitu stok yang lokasinya belum terekam tetap bisa diambil, sedangkan item dengan data rak lengkap tetap divalidasi ketat per rak.

**Peringatan anomali:** setelah ada minimal **5 transaksi sejenis** (Masuk saja atau Keluar saja), jumlah yang lebih dari **3× rata-rata dan lebih besar dari semua riwayat** akan diberi peringatan agar operator memeriksa ulang. Ini hanya peringatan, tidak memblokir.

**Draft:** isian yang belum disimpan tersimpan di HP sehingga tidak hilang bila aplikasi tertutup.

**Anti dobel:** satu tekanan Simpan = satu `requestId`. Server menyimpan hasil sukses selama 6 jam, jadi kiriman ulang dengan `requestId` yang sama hanya mengembalikan hasil yang sama, bukan mencatat lagi.

### F. Pindah Rak

- Dipakai saat barang dipindah dari satu rak ke rak lain. **Saldo total tidak berubah.**
- Syarat: rak asal wajib, rak tujuan wajib dan **berbeda** dari rak asal, jumlah tidak melebihi saldo rak asal.
- Rak tujuan bisa diketik atau **dipindai dari QR rak**.
- Dicatat sebagai satu transaksi `PINDAH`; rak asal tersimpan di keterangan (`PINDAH DARI: <rak>`) dan dipakai saat saldo per rak dihitung ulang.
- Bisa dimulai dari Cek Stok atau dari halaman detail item.

### G. Koreksi Transaksi

- Dari detail riwayat, operator bisa membuat **koreksi**: transaksi lawan (Masuk ↔ Keluar) dengan jumlah dan rak yang sama.
- **Alasan koreksi wajib** (minimal 3 huruf) dan tercatat di keterangan.
- Transaksi asli tidak diubah, sehingga riwayat tetap lengkap.

### H. Foto Surat Jalan (AI)

Untuk mencatat banyak barang masuk sekaligus dari foto Surat Jalan.

1. Operator memotret surat jalan. Foto diperkecil (maksimal 1600 px) di HP.
2. Foto dikirim ke server, yang meneruskannya ke **Google Gemini 2.5 Flash**. Kunci API disimpan **di server (Script Properties)**, bukan di HP.
3. AI mengembalikan **No. Surat Jalan, tanggal, dan daftar baris** (kode, nama, spesifikasi, jumlah, satuan).
4. Tiap baris **dicocokkan dengan item di Stok Item** (kemiripan teks, skor 0–100). Operator bisa mengganti pilihan, atau menambahkannya sebagai item baru.
5. Operator mengisi **rak tujuan** lalu menekan **Simpan Semua ke Masuk**.
6. Aplikasi menyimpan tiap baris yang dipilih sebagai transaksi **MASUK** satu per satu. No. SJ menjadi referensi dan keterangan berisi "SJ via AI". Baris yang gagal dilaporkan, yang berhasil tetap tersimpan.

> Hasil AI hanyalah usulan. Operator selalu memeriksa dan memilih sendiri sebelum menyimpan.

### I. Riwayat dan Kartu Stok

- **Riwayat per item**: semua transaksi item itu, bisa dilihat berurutan atau dikelompokkan per hari (dengan total masuk/keluar dan selisih tiap hari). Bisa difilter Masuk / Keluar.
- **Riwayat semua item** (feed): bisa dicari, difilter, dan diekspor ke CSV.
- **Rekonsiliasi otomatis** di detail item: aplikasi menghitung ulang saldo dari seluruh log (Masuk +, Keluar −, Pindah 0) lalu membandingkannya dengan saldo tersimpan. Hasilnya **"Saldo konsisten"** atau muncul selisih sebagai tanda ada yang perlu diperiksa.
- Vendor dan referensi terakhir tiap item ditampilkan di kartu dan ekspor.

### J. Rak

- Daftar rak dibangun dari saldo per rak (rak dengan saldo 0 tidak ditampilkan).
- Kartu rak menunjukkan jumlah item dan berapa yang stoknya rendah. Mengetuk rak membuka isi rak.
- Dari sini bisa **mencetak label rak** (QR rak) untuk ditempel.

### K. Dashboard dan Alert Stok

- **Dashboard**: total item aktif, total masuk dan keluar **bulan berjalan**, item yang paling sering ditransaksikan, aktivitas terbaru, ringkasan per kategori, stok terendah, ikhtisar rak, dan produktivitas operator. Data dashboard disimpan sementara (cache) agar cepat; tombol **Muat Ulang** memaksa data terbaru.
- **Alert Stok**: item **berstok minimum > 0** dan **saldo ≤ stok minimum** masuk daftar alert, dengan tombol cepat **+ Masuk**. Jumlah alert tampil sebagai badge di menu.
- **Stok Minimum** diatur per item (di tabel atau halaman Alert) dan langsung disimpan ke server.

### L. Cetak QR, Kartu Stok, dan Label

- **Kartu Stok**: kartu per item (ukuran A4 atau A5) berisi data barang, QR, dan vendor/referensi terakhir. Bisa dicetak atau diunduh sebagai PDF.
- **Label item**: beberapa ukuran templat; tiap label memuat QR yang berisi ID item.
- **Label rak**: QR berisi nama rak.
- **Ekspor QR massal** untuk banyak item sekaligus.
- Daftar item untuk dicetak bisa dipilih satu per satu atau semua, dengan penghitung jumlah yang terpilih.

### M. Impor dan Ekspor Excel

**Ekspor:** ke Excel **lengkap** (dengan rentang tanggal) atau **semua data**, dan riwayat ke CSV.

**Impor** dari file *"Tools & Spare Part Inventory"* (satu baris = satu batch kedatangan, kolom tanggal = qty keluar):

1. File dibaca di HP, lalu dirapikan otomatis. Semua perbaikan **selalu dilaporkan di pratinjau**, tidak ada yang diam-diam: kode material dirapikan, angka format Indonesia (`1.000,5`) dipahami, tanggal header salah ketik disambung dari kolom tetangga bila tidak ambigu.
2. Baris tanpa kode tapi bernama diberi **kode sementara `AUTO-…`** yang konsisten, sehingga impor ulang file yang sama menghasilkan kode yang sama.
3. **Pratinjau dulu** (mode kering), baru **Commit** setelah operator mengonfirmasi.
4. Impor bersifat **merge idempotent**: bisa diulang tanpa menggandakan data. Item yang sudah ada tidak ditimpa, dan transaksi yang sudah pernah masuk dikenali lalu dilewati.
5. Bila item berkode sementara ternyata cocok (nama + spesifikasi) dengan item berkode asli, aplikasi mengusulkan **promote** (kode sementara diganti kode asli) atau **alias** (dialihkan ke item yang ada), dan perlu konfirmasi.
6. ID yang lebih dari 40 karakter **ditolak**, tidak dipotong diam-diam.

### N. Aset (alat yang bersirkulasi dan diasah)

Dipakai untuk alat seperti pisau/cutter yang dipasang di mesin, tumpul, diasah vendor, lalu kembali. Berbeda dengan stok biasa, **tiap unit fisik dilacak sendiri**.

- **Aset_Item**: jenis alat (kode alat, safety stock).
- **Aset_Unit**: satu baris = satu unit fisik (status, lokasi, kode mesin, jumlah asah, siklus terakhir).
- **Aset_Movement_Log**: catatan setiap pergerakan unit (hanya ditambah).

**Status unit dan aturan perpindahan (state machine):**

| Aksi | Boleh dari status | Menjadi | Lokasi |
|---|---|---|---|
| Dipasang ke mesin | GUDANG | DIPAKAI | MESIN (kode mesin dicatat) |
| Kembali ke gudang, masih tajam | DIPAKAI | GUDANG | GUDANG |
| Kembali ke gudang, tumpul | DIPAKAI | TUMPUL | GUDANG |
| Kirim ke vendor asah | TUMPUL | DIASAH | VENDOR |
| Selesai diasah | DIASAH | GUDANG | GUDANG |
| Scrap / rusak | status apa pun selain SCRAP | SCRAP | lokasi terakhir |
| Karat | selalu boleh | tidak berubah | hanya penanda di log |

Aturan tambahan:
- Aksi yang tidak sah ditolak dengan pesan jelas (mis. unit berstatus GUDANG tidak bisa "kembali ke gudang").
- Tiap kali unit kembali **tumpul**, dimulai **siklus asah baru** (ID siklus `UNIT-01`, `UNIT-02`, ...).
- Tiap kali **selesai diasah**, hitungan asah (*regrind count*) unit bertambah 1.
- Layar aksi hanya menampilkan **unit yang memenuhi syarat** untuk aksi yang dipilih.

**Status kondisi per jenis alat:** dihitung dari jumlah unit **siap pakai (di gudang)**.

| Kondisi | Aturan |
|---|---|
| HABIS | siap pakai ≤ 0 |
| KRITIS | siap pakai < safety stock |
| AMAN | selain itu |

**Kontrol Asah:** untuk tiap siklus, aplikasi menghitung **lead time tunggu** (tumpul → dikirim vendor) dan **lead time asah** (dikirim → diterima), dengan status `MENUNGGU_KIRIM`, `PROSES_ASAH`, atau `SELESAI`.

**Performa Vendor:** dari siklus yang sudah selesai, dihitung rata-rata dan maksimum lead time per vendor serta selisih telatnya, diurutkan dari yang paling lama.

### O. Tools Admin Database (khusus Editor)

Dipakai bila data terlihat janggal.

| Tool | Fungsi |
|---|---|
| Kalkulasi ulang saldo | Membangun ulang `Stok_Saldo` dan `Stok_Per_Rak` dari seluruh `Transaksi_Log` (dikunci selama berjalan) |
| Isi ID kosong | Memberi ID pada item yang belum punya |
| Cari item yatim | Item di log yang tidak ada di master |
| Cari item duplikat | Item dengan nama + spesifikasi sama |
| Cari tabrakan ID | ID yang dipakai lebih dari satu barang berbeda, plus cara **menyelesaikannya** |
| Sinkron master list | Menyegarkan daftar kategori/satuan/vendor/rak dari data |

### P. Master List

`Master_Kategori`, `Master_UOM`, `Master_Vendor`, dan `Master_Rak` menjadi sumber saran isian. Nilai baru yang diketik otomatis ditambahkan. Daftar rak **tidak** dipakai untuk membatasi input (demi kompatibilitas dengan data lama).

### Q. Audit dan Keamanan Singkat

- Login, logout, dan aksi tulis dicatat di sheet **`Audit_Log`**.
- Teks yang diawali karakter rumus (`=`, `+`, `-`, `@`) dinetralkan sebelum masuk Sheets agar tidak dieksekusi sebagai formula.
- Pesan kesalahan ke pengguna dibuat umum; rincian teknis hanya masuk log server.
- Detail lengkap ada di bagian [Keamanan](#keamanan).

---

## Setup

### 1. Backend — Google Apps Script

1. Buat Google Sheets baru, buka **Extensions → Apps Script**
2. Tempel kode backend (`Code.gs`), lalu jalankan fungsi `setupSheets()` sekali dari editor Apps Script untuk membuat semua sheet yang dibutuhkan
3. Buka **Project Settings → Script Properties**, tambahkan:
   - `EDITOR_KEY` = kata sandi bebas (untuk akses tulis)
4. **Deploy → New deployment → Web app**
   - Execute as: *Me*
   - Who has access: *Anyone*
5. Salin URL Web App yang dihasilkan (`.../exec`)

### 2. Frontend — PWA

1. Buka `index.html` di browser, atau host lewat GitHub Pages
2. Buka menu **Lainnya > Pengaturan**, isi **Google Apps Script URL** = URL dari langkah 1.5
3. Tidak ada lagi kolom "Editor Key" di aplikasi. Hak akses sekarang datang dari **login** — lihat [Panduan Akun](#panduan-akun) di bawah untuk membuat atau mengganti password.

### 3. Install sebagai App (opsional)

Buka `index.html` di Chrome/Safari mobile → menu browser → **Add to Home Screen** / **Install App**.

## Panduan Akun

Semua akun — editor maupun lihat-saja — disimpan di **satu sheet: `RDI_Accounts`**.
Semua pembuatan dan penggantian password dilakukan lewat **satu fungsi: `setupAccount()`**.
Tidak perlu mengedit sheet secara manual.

Isi sheet `RDI_Accounts` (7 kolom, baris 1 = header):

| Kolom | Isi | Catatan |
|---|---|---|
| A `Username` | nama untuk login | unik, tidak case-sensitive |
| B `Nama` | nama orang, tampil di topbar | bebas |
| C `PasswordHash` | `salt$5000$hash` | **jangan** diedit manual |
| D `Role` | `editor` atau `viewer` | menentukan boleh tulis atau tidak |
| E `Aktif` | `TRUE` / `FALSE` | `FALSE` = nonaktifkan tanpa menghapus |
| F `PasswordVersion` | diisi otomatis | berubah tiap reset password |
| G `Catatan` | bebas | diisi otomatis oleh `setupAccount()` |

### A. Menambah akun baru

1. Buka **Extensions > Apps Script**, lalu **Project Settings > Script Properties**
2. Tambahkan property berikut (nilai persis, huruf besar):

   | Nama property | Nilai | Wajib |
   |---|---|---|
   | `ACC_USERNAME` | mis. `budi` | ya |
   | `ACC_PASSWORD` | mis. `GudangBudi#2026` | ya |
   | `ACC_ROLE` | `editor` atau `viewer` | ya |
   | `ACC_NAMA` | `Budi Santoso` | tidak (default: nama lama, atau username) |
   | `ACC_NOTE` | mis. `staf gudang baru` | tidak |
   | `ACC_ALLOW_DOWNGRADE` | `TRUE` | hanya bila menurunkan editor jadi viewer |

   Hapus `ACC_NOTE` dan `ACC_ALLOW_DOWNGRADE` kalau tidak dipakai — nilai sisa dari
   proses sebelumnya bisa membuat hasil tidak seperti yang diharapkan.

3. Di editor, pilih fungsi **`setupAccount`** pada dropdown di atas `Code.gs`, tekan **Run**
4. Saat diminta otorisasi, pilih akun Google pemilik spreadsheet, lalu **Allow**
5. Buka tab **Executions** di kiri bawah, klik eksekusi terakhir, dan pastikan baris log:

   ```
   HASIL setupAccount -> username=budi  role=editor  DIBUAT
   ```

   `DIBUAT` = akun baru. `DIPERBARUI` = akun sudah ada dan datanya diperbarui.
   **Selalu periksa nilai `role` di baris itu** — inilah yang sebenarnya tersimpan.

6. Berikan `username` + `password` kepada pemilik akun. Minta ia logout lalu login ulang.

> **Penting:** `setupAccount()` **menghapus semua property di atas sebelum memvalidasi**.
> Tujuannya supaya password tidak tertinggal di Script Properties kalau proses gagal —
> tapi artinya kalau gagal, Anda harus **mengisi ulang semua property dari awal**.

### B. Mengganti / reset password

Langkah sama persis dengan bagian A, hanya ada dua perbedaan:

- `ACC_USERNAME` diisi **username yang sudah ada**
- `ACC_ROLE` **wajib sama** dengan role sekarang (lihat bagian C kalau mau menurunkan role)
- `ACC_NAMA` boleh **dikosongkan** — nama lama otomatis dipertahankan

Baris log akan berbunyi `DIPERBARUI` (bukan `DIBUAT`).

Mengganti password **langsung mematikan semua sesi lama** pemilik akun itu, lewat kolom
`PasswordVersion`. Jadi ia perlu login ulang, dan token yang sempat dicuri ikut tidak berlaku.

### C. Menurunkan editor jadi lihat-saja

Isi `ACC_ALLOW_DOWNGRADE` = `TRUE` (tambahkan sebagai property), lalu jalankan `setupAccount()`
seperti biasa. Tanpa property itu, proses **ditolak** dengan pesan:

```
budi masih editor aktif. Menurunkannya ke viewer butuh Script Property ACC_ALLOW_DOWNGRADE = TRUE.
```

Pengaman ini ada supaya role tidak berubah hanya karena salah isi.

### D. Menonaktifkan akun tanpa menghapus

Buka sheet `RDI_Accounts`, ubah kolom **E (`Aktif`)** jadi `FALSE` untuk baris tersebut.
Riwayatnya tetap ada, dan akun bisa diaktifkan lagi dengan mengesetnya kembali ke `TRUE`.
Menghapus baris langsung tidak disarankan.

### E. Kalau belum ada akun editor sama sekali (bootstrap)

Hanya untuk kondisi awal, sebelum ada editor aktif. Gunakan Script Property
`TEMP_EDITOR_PW`, lalu jalankan fungsi **`setupEditorAccount`**.

Perhatian: fungsi ini **membuat username `wahyu` dengan nama `Wahyu Susanto`** secara hardcode,
dan **menolak jalan** kalau sudah ada editor aktif — kecuali diisi
`TEMP_EDITOR_FORCE` = `TRUE`. Setelah akun pertama ada, pakai `setupAccount()` saja.

### Aturan password

Ditegakkan server, jadi tidak bisa dilewati:

- **Minimal 10 karakter**
- **Minimal 3 dari 4 jenis karakter**: huruf besar, huruf kecil, angka, simbol
- Tidak boleh semua karakter sama (`aaaaaaaaaa`)
- Tidak boleh urutan umum (`123456789`, `qwertyuiop`, `password`, `0123456789`, dll)

Contoh **lolos**: `GudangBudi#2026`, `Rdi-Warehouse-01`
Contoh **gagal**: `budi123` (terlalu pendek), `gudangbudi2026` (hanya 2 jenis),
`aaaaaaaaaa`, `qwertyuiop`

### Kalau ada masalah

| Pesan / gejala | Arti dan cara overcoming |
|---|---|
| `Script Property ACC_USERNAME belum diisi.` | Property tidak tersimpan. Periksa nama property tepat `ACC_USERNAME` (huruf besar). |
| `Script Property ACC_ROLE harus 'editor' atau 'viewer'` | Nilai role salah ketik. Gunakan huruf kecil semua. |
| `Password terlalu lemah: minimal 10 karakter dan 3 jenis karakter` | Password tidak memenuhi aturan di atas. |
| `<username> masih editor aktif. Menurunkannya ke viewer butuh ...` | Tambahkan `ACC_ALLOW_DOWNGRADE` = `TRUE`. |
| Login **lambat sekali** (> 1 menit) | Password lama masih memakai hash 100.000 iterasi. Kode sekarang memakai 5.000. Jalankan ulang `setupAccount()` untuk akun itu agar hash-nya dihitung ulang. |
| `Terlalu banyak percobaan login. Coba lagi dalam 15 menit.` | 5 kali salah berturut. Tunggu 15 menit. Ini pengaman anti brute-force, bukan kerusakan. |
| Akun tidak masuk padahal password benar | Cek baris log `HASIL setupAccount` — bisa jadi `role` tersimpan berbeda dari yang Anda kira. |

### Catatan penting

- **Satu akun per orang.** Kolom `admin` pada setiap transaksi diisi dari identitas yang
  diverifikasi server. Kalau banyak orang berbagi satu akun editor, semua transaksi
  tercatat atas nama yang sama dan akuntabilitasnya hilang.
- **Jangan pernah menulis password plaintext di sheet.** Kolom `PasswordHash` hanya boleh
  berisi `salt$iterasi$hash`.
- **Script Properties hanya bisa dilihat pemilik project.** Tetap begitulah, password
  sebaiknya tidak disimpan lama di sana — dan `setupAccount()` membersihkannya setiap kali jalan.
- **Rotasi `VIEWER_TOKEN_SECRET`** (di Script Properties) membuat **semua** token viewer
  tidak berlaku, sehingga setiap pengguna lihat-saja harus login ulang. Lakukan hanya
  bilakah secret pernah bocor.

## Deploy ke GitHub Pages

1. Settings → Pages → Source: branch `main`, folder `/ (root)`
2. Akses via `https://<username>.github.io/rdi-scanner-pwa/`

## Pengembangan & tes

- Tidak ada build step dan tidak ada dependensi npm. Layani folder secara statis (mis. `python -m http.server`) — service worker butuh `https` atau `localhost`.
- `npm test` menjalankan **L1** (Node ≥ 18, statis/simulasi, tanpa browser). `npm run test:l2` menjalankan **L2** (butuh Chrome). Arti tiap level dan aturan klaimnya ada di [TESTING.md](TESTING.md) dan `AGENTS.md`.
- Logika murni (hitung/format/validasi) ditaruh di `js/format.js` dan diuji dengan tes unit yang **mengeksekusi kode aslinya** (`tests/l1/*_exec.js`, via `vm`), bukan sekadar mencocokkan teks.
- Tes `repo_layout` menjaga tata letak repo (tidak ada berkas nyasar di folder utama, semua `<script src>` dan aset precache ada) serta kesinkronan `APP_VERSION` dengan `package.json`; `version_consistency` menjaga `APP_VERSION` di judul, meta, dan header.

## Rilis (checklist wajib)

1. `npm test` lulus — termasuk `repo_layout` dan `sw_shell_cache_gate`.
2. Mengubah berkas shell (`index.html`, `scanner.html`, `sw.js`, `manifest.json`, `js/*.js`, vendor, ikon)? **Naikkan nama `CACHE` di `sw.js`** (mis. `rdi-stok-v110` → `v111`), lalu jalankan `node tests/l1/sw_shell_cache_gate.js --print` dan ikut-commit `tests/l1/sw_shell_manifest.json`.
   Alasannya: aset disajikan *cache-first*. Tanpa kenaikan nama, HP yang sudah memasang aplikasi tetap memakai berkas lama — dulu ini membuat `js/format.js` lama bertahan dan halaman Stok gagal (27 Nov 2026).
3. Rilis yang bermakna: naikkan `APP_VERSION` di `index.html` dan `version` di `package.json`, lalu catat di [CHANGELOG.md](CHANGELOG.md).
4. Unggah **dengan struktur folder utuh** (git, atau seret *folder* ke GitHub; jangan mengunggah file satu per satu — file bisa jatuh ke folder utama). `repo_layout` akan gagal bila ada berkas yang salah folder.
5. Backend (`Code.gs`) berubah? Deploy ulang project Apps Script sebagai versi baru (URL `/exec` tetap).
6. Setelah deploy: buka aplikasi di HP dan cek versi di menu **Lainnya**. Jika muncul banner merah "js/format.js masih versi lama", ketuk **Perbarui sekarang**.

## Pemecahan masalah umum

| Gejala | Penyebab biasa | Tindakan |
|---|---|---|
| Banner merah "berkas js/format.js masih versi lama" | HP masih memakai cache service worker lama (nama `CACHE` belum dinaikkan saat rilis) | Ketuk **Perbarui sekarang** (tidak menghapus antrean transaksi). Untuk rilis berikutnya, ikuti checklist di atas. |
| Halaman Stok: "Terjadi kesalahan di aplikasi" | Berkas `js/*.js` tidak cocok dengan `index.html` (sebagian terunggah / salah folder) | Pastikan `tests/l1/repo_layout.js` lulus, unggah ulang dengan struktur folder utuh |
| `sw_shell_cache_gate` gagal | Shell berubah tanpa menaikkan `CACHE` / manifest belum diregenerasi | Naikkan `CACHE`, jalankan `--print`, commit manifest |

## Keamanan

- Semua aksi tulis (`postTransaksi`, `addItem`, dll) melewati satu gerbang: `checkEditorSession_()`, yang diperoleh dari **token sesi** hasil login dengan role `editor`
- Ada **break-glass**: Script Property `EDITOR_KEY` tunggal masih diterima, tapi hanya aktif bila `ALLOW_LEGACY_SINGLE_KEY=TRUE` atau belum ada satu pun akun editor aktif. Strings-nya dibandingkan *constant-time*, dengan rate limit 10 gagal per kunci dan 30 gagal global per 10 menit
- Password akun disimpan ter-hash: SHA-256 iteratif dengan salt, **5.000 iterasi**, format `salt$iterasi$hash` — bukan plaintext
- Token sesi ditandatangani (HMAC), berlaku **6 jam**, dengan mekanisme **revocation / denylist jti** dan versi password (reset password atau ganti hash membunuh sesi lama)
- Login punya **rate limit** 5 gagal per username per 15 menit untuk mencegah brute-force
- Error ke user bersifat **umum** — exception runtime tidak ditampilkan ke operator, hanya dicatat di console
- **Kredensial hanya lewat body JSON, bukan header.** `X-Editor-Key` dan `X-Viewer-Token` terbukti **ditolak** di produksi, karena Apps Script web app tidak customized request header ke `e.postData.headers` (bukti L3, catatan di `Code.gs`). Jangan lullai diri dengan asumsi header sudah aman; satu-satunya jalur yang benar adalah body
- Idempotensi: body-hash + `requestId` untuk cegah double-submit; mutex Script Lock pada tulis saldo
- **Editor Key jangan dibagikan ke sembarang orang** — siapa pun yang memilikinya bisa mengubah data; di perangkat, key disimpan di storage lokal (sessionStorage/localStorage) — jangan pakai perangkat bersama tanpa logout

## Kontak / Maintainer

PT Rayard Deli Indonesia — Warehouse/Inventory Management
