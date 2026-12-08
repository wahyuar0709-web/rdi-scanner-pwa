/* exportexcel.js - v5.31 EXPORT EXCEL KARTU STOK & MASTER CODE (format 13 kolom)
 * Menulis workbook berisi:
 *   1) sheet "Master Code" (13 kolom: MASTER_SEQUENCE, LEVEL, CODE, CATEGORY_DESCRIPTION,
 *      SPECIFICATION, KATEGORI KODE, KATEGORI, UNIT, CHECK_KEY, COMBINED_ITEM,
 *      DUPLICATE_FLAG, NORMALIZED_KEY, SIMILAR_ITEM_FLAG)
 *   2) satu sheet per kategori pada mode Export Excel Lengkap (kartu stok per-batch FIFO)
 *   3) mode ekspor mandiri Master Code (.xlsx / .csv) langsung dari data aplikasi (offline & online)
 *  Look & feel mengikuti file acuan: Calibri, header bold putih di biru gelap #44546A, border tipis,
 *  baris belang (banding) abu muda, freeze baris header, autoFilter, lebar kolom serupa. */
(function (root) {
  'use strict';

  var EPOCH = Date.UTC(1899, 11, 30);
  function txt(v) { return v === null || v === undefined ? '' : String(v); }
  function trimTxt(v) { return txt(v).trim(); }
  function escHtml(s) {
    return txt(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function setSbar(sbar, cls, html, isErr) {
    if (!sbar) return;
    sbar.className = 'sbar ' + cls + ' show';
    sbar.setAttribute('role', isErr ? 'alert' : 'status');
    sbar.innerHTML = html;
  }
  /* indeks kolom 1-based -> hurufExcel (A..Z, AA..); SUM range bisa >Z utk sheet dgn banyak kolom tanggal */
  function colLetter(n) { var s = ''; while (n > 0) { var rem = (n - 1) % 26; s = String.fromCharCode(65 + rem) + s; n = Math.floor((n - 1) / 26); } return s; }
  /* 'dd/MM/yyyy' -> serial Excel; bukan tanggal -> null */
  function toSerial(dmy) {
    var p = txt(dmy).split('/');
    var d = +p[0], m = +p[1], y = +p[2];
    if (!(y > 2000 && y < 2100 && m > 0 && m < 13 && d > 0 && d < 32)) return null;
    return (Date.UTC(y, m - 1, d) - EPOCH) / 86400000;
  }

  var BASE_HEADERS = ['No.', 'Material code', 'Material name', 'Material Specification', 'User', 'BC/Non BC', 'Vendor', 'Nomor PO / packing List', 'Received Date', 'Rak', 'Qty In', 'Unit'];
  var FILL_HDR = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF44546A' } };
  var FILL_BAND = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0F6' } };
  var FILL_DUP = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
  var FILL_SIM = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  var BORDER_THIN = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

  function styleHeader(cell) {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = FILL_HDR;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = BORDER_THIN;
  }
  function styleData(cell, banded, bold) {
    cell.font = { name: 'Calibri', size: bold ? 12 : 11, bold: !!bold, color: { argb: 'FF1F2937' } };
    if (banded) cell.fill = FILL_BAND;
    cell.border = BORDER_THIN;
  }
  /* lebar kolom mengikuti file acuan (kategori 'Indirect'/'Spare Part') */
  function colWidth(i, n) {
    if (i < 12) return [6.5, 15.64, 47, 33, 14.07, 10.36, 31.21, 19.36, 13, 8.07, 8.07, 10][i];
    if (i === n - 1) return 12; /* Stok Akhir */
    return 10; /* kolom tanggal */
  }

  /* ================= Master Code (13 kolom) ================= */
  var MC_HEADERS = [
    'MASTER_SEQUENCE', 'LEVEL', 'CODE', 'CATEGORY_DESCRIPTION', 'SPECIFICATION',
    'KATEGORI KODE', 'KATEGORI', 'UNIT', 'CHECK_KEY', 'COMBINED_ITEM',
    'DUPLICATE_FLAG', 'NORMALIZED_KEY', 'SIMILAR_ITEM_FLAG'
  ];
  var MC_W = [16, 10, 18, 48, 38, 16, 30, 10, 62, 54, 18, 42, 30];
  var MC_STORE = 'rdi-mastercode-v1';

  var KAT_MAP = {
    'CAPEX': 'Fixed Asset & Machinery',
    'HSE': 'Health & Safety (PPE)',
    'MRO': 'Maintenance, Repair & Operation',
    'MRO-01': 'Mechanical Spare Parts',
    'MRO-02': 'Electrical & Automation',
    'MRO-03': 'Pneumatic & Hydraulic',
    'MRO-04': 'Tools & Workshop Equipment',
    'MRO-05': 'Facility & Utility',
    'MRO-06': 'Warehouse & Packaging',
    'MRO-07': 'Office & Stationary',
    'MRO-08': 'IT Supplies',
    'PK': 'Packaging Material',
    'RM': 'Raw Material',
    'SERV': 'Maintenance & Services'
  };

  var KAT_REVERSE = {
    'fixed asset & machinery': 'CAPEX',
    'health & safety (ppe)': 'HSE',
    'maintenance, repair & operation': 'MRO',
    'mechanical spare parts': 'MRO-01',
    'electrical & automation': 'MRO-02',
    'pneumatic & hydraulic': 'MRO-03',
    'tools & workshop equipment': 'MRO-04',
    'tools': 'MRO-04',
    'spare part': 'MRO-01',
    'sparepart': 'MRO-01',
    'facility & utility': 'MRO-05',
    'warehouse & packaging': 'MRO-06',
    'office & stationary': 'MRO-07',
    'it supplies': 'MRO-08',
    'packaging material': 'PK',
    'raw material': 'RM',
    'maintenance & services': 'SERV'
  };

  /* Hierarki kategori standar Lv-1 s/d Lv-3 sesuai format Tools & Spare Part Inventory */
  var MC_TREE = [["Lv - 1","CAPEX","FIXED ASSET / \u56fa\u5b9a\u8d44\u4ea7","","CAPEX","Fixed Asset & Machinery"],["Lv - 2","CAPEX-01","Production Machine / \u751f\u4ea7\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-01","Main Production Machine / \u4e3b\u751f\u4ea7\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-02","Automation System / \u81ea\u52a8\u5316\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-03","Conveyor System / \u8f93\u9001\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-04","Packing Machine / \u5305\u88c5\u673a","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-05","Labeling Machine / \u8d34\u6807\u673a","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-06","Cutting Machine / \u5207\u5272\u673a","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-01-07","Painting Machine / \u55b7\u6d82\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 2","CAPEX-02","Material Handling / \u7269\u6599\u642c\u8fd0\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-01","Forklift / \u53c9\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-02","Reach Truck / \u524d\u79fb\u5f0f\u53c9\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-03","Hand Pallet Truck / \u624b\u52a8\u6258\u76d8\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-04","Electric Pallet Truck / \u7535\u52a8\u6258\u76d8\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-05","Stacker / \u5806\u9ad8\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-06","Tow Tractor / \u7275\u5f15\u8f66","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-07","AGV / AMR / \u81ea\u52a8\u5bfc\u5f15\u8f66 / \u81ea\u4e3b\u79fb\u52a8\u673a\u5668\u4eba","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-08","Hoist & Crane / \u540a\u673a\u4e0e\u8d77\u91cd\u673a","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-09","Lift Table / \u5347\u964d\u5e73\u53f0","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-02-10","Dock Equipment / \u88c5\u5378\u5e73\u53f0\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 2","CAPEX-03","IT & Office Equipment / \u4fe1\u606f\u6280\u672f\u53ca\u529e\u516c\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-01","Laptop / \u7b14\u8bb0\u672c\u7535\u8111","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-02","Desktop PC / \u53f0\u5f0f\u7535\u8111","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-03","Monitor / \u663e\u793a\u5668","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-04","Printer & Copier / \u6253\u5370\u673a\u4e0e\u590d\u5370\u673a","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-05","Server & Storage / \u670d\u52a1\u5668\u4e0e\u5b58\u50a8\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-06","Network Equipment / \u7f51\u7edc\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-07","CCTV System / \u76d1\u63a7\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-08","Communication Device / \u901a\u8baf\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-09","Multimedia Equipment / \u591a\u5a92\u4f53\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-03-10","Office Furniture / \u529e\u516c\u5bb6\u5177","","CAPEX","Fixed Asset & Machinery"],["Lv - 2","CAPEX-04","QC & Measuring / \u8d28\u91cf\u68c0\u6d4b\u4e0e\u6d4b\u91cf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-01","Dimensional Tools / \u5c3a\u5bf8\u6d4b\u91cf\u5de5\u5177","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-02","Electrical Measuring / \u7535\u6c14\u6d4b\u91cf\u4eea\u5668","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-03","Environmental Meter / \u73af\u5883\u68c0\u6d4b\u4eea","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-04","Material Testing / \u6750\u6599\u6d4b\u8bd5\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-05","Moisture Meter / \u6c34\u5206\u6d4b\u91cf\u4eea","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-06","Weighing Equipment / \u79f0\u91cd\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-07","Vision & Inspection / \u89c6\u89c9\u68c0\u6d4b\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-08","Calibration Equipment / \u6821\u51c6\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-09","Data Logger / \u6570\u636e\u8bb0\u5f55\u4eea","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-04-10","Laboratory Equipment / \u5b9e\u9a8c\u5ba4\u8bbe\u5907","","CAPEX","Fixed Asset & Machinery"],["Lv - 2","CAPEX-05","Building & Facility / \u5efa\u7b51\u4e0e\u8bbe\u65bd","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-01","HVAC System / \u6696\u901a\u7a7a\u8c03\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-02","Ventilation System / \u901a\u98ce\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-03","Electrical System / \u7535\u529b\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-04","Water System / \u7ed9\u6c34\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-05","Fire Protection System / \u6d88\u9632\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-06","Building Automation / \u697c\u5b87\u81ea\u52a8\u5316\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-07","Lighting System / \u7167\u660e\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-08","Lift & Elevator / \u7535\u68af\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-09","Security System / \u5b89\u9632\u7cfb\u7edf","","CAPEX","Fixed Asset & Machinery"],["Lv - 3","CAPEX-05-10","Infrastructure / \u57fa\u7840\u8bbe\u65bd","","CAPEX","Fixed Asset & Machinery"],["Lv - 1","HSE","SAFETY & APD / \u5b89\u5168\u53ca\u4e2a\u4eba\u9632\u62a4\u88c5\u5907","","HSE","Health & Safety (PPE)"],["Lv - 2","HSE-01","APD / \u4e2a\u4eba\u9632\u62a4\u88c5\u5907","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-01","Safety Shoes / \u5b89\u5168\u978b","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-02","Helmet / \u5b89\u5168\u5e3d","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-03","Gloves / \u9632\u62a4\u624b\u5957","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-04","Vest / \u5b89\u5168\u80cc\u5fc3","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-05","Mask / \u9632\u62a4\u53e3\u7f69","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-06","Hearing Protection / \u542c\u529b\u4fdd\u62a4","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-01-07","Fall Protection / Perlindungan Jatuh","","HSE","Health & Safety (PPE)"],["Lv - 2","HSE-02","Fire Safety","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-01","Fire Safety","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-02","Fire Extinguisher Parts / \u706d\u706b\u5668\u914d\u4ef6","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-03","Fire Hydrant System / \u6d88\u9632\u6813\u7cfb\u7edf","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-04","Fire Alarm System / \u706b\u707e\u62a5\u8b66\u7cfb\u7edf","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-05","Sprinkler System / \u81ea\u52a8\u55b7\u6dcb\u7cfb\u7edf","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-06","Fire Blanket / \u9632\u706b\u6bef","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-07","Emergency Signage / \u5e94\u6025\u6807\u8bc6","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-08","Fire Fighting Tools / \u6d88\u9632\u5de5\u5177","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-09","Emergency Lighting / \u5e94\u6025\u7167\u660e","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-02-10","Fire Safety Cabinet / \u6d88\u9632\u67dc","","HSE","Health & Safety (PPE)"],["Lv - 2","HSE-03","Area Safety","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-01","Traffic Cone / \u8def\u9525","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-02","Safety Barrier / \u5b89\u5168\u62a4\u680f","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-03","Warning Tape / \u8b66\u793a\u80f6\u5e26","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-04","Safety Chain / \u5b89\u5168\u94fe","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-05","Safety Post & Pole / \u5b89\u5168\u7acb\u67f1\u4e0e\u7acb\u6746","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-06","Safety Sign Board / \u5b89\u5168\u6807\u5fd7\u724c","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-07","Floor Marking / \u5730\u9762\u6807\u7ebf","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-09","Speed Control / \u51cf\u901f\u88c5\u7f6e","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-03-10","Area Lighting / \u533a\u57df\u7167\u660e","","HSE","Health & Safety (PPE)"],["Lv - 2","HSE-04","First Aid / \u6025\u6551","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-01","First Aid Kit / \u6025\u6551\u7bb1","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-02","Bandage & Plaster / \u7ef7\u5e26\u4e0e\u521b\u53ef\u8d34","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-03","Antiseptic & Medicine / \u6d88\u6bd2\u5242\u4e0e\u836f\u54c1","-","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-05","Eye Wash / \u6d17\u773c\u6db2","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-06","Emergency Blanket / \u6025\u6551\u4fdd\u6e29\u6bef","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-07","Medical Tools / \u533b\u7597\u5de5\u5177","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-08","PPE Medical / \u533b\u7528\u9632\u62a4\u7528\u54c1","","HSE","Health & Safety (PPE)"],["Lv - 3","HSE-04-09","AED & Resuscitation / AED \u4e0e\u5fc3\u80ba\u590d\u82cf\u8bbe\u5907","","HSE","Health & Safety (PPE)"],["Lv - 1","MRO","MAINTENANCE, REPAIR & OPERATION / \u7ef4\u62a4\u3001\u4fee\u7406\u548c\u64cd\u4f5c","","MRO","Maintenance, Repair & Operation"],["Lv - 2","MRO-01","Mechanical Sparepart / \u673a\u68b0\u5907\u4ef6","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-01","Bearing / \u8f74\u627f","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-02","Belt & Pulley / \u76ae\u5e26\u548c\u76ae\u5e26\u8f6e","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-03","Chain & Sprocket / \u94fe\u6761\u548c\u94fe\u8f6e","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-04","Gear & Gearbox / \u9f7f\u8f6e\u548c\u9f7f\u8f6e\u7bb1","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-05","Shaft & Coupling / \u8f74\u548c\u8054\u8f74\u5668","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-06","Seal & O-Ring / \u5bc6\u5c01\u4ef6\u548cO\u578b\u5708","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-07","Spring / \u5f39\u7c27","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-08","Fastener / \u7d27\u56fa\u4ef6","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-09","Linear Motion / \u76f4\u7ebf\u8fd0\u52a8","","MRO-01","Mechanical Spare Parts"],["Lv - 3","MRO-01-10","Mechanical Structure / \u673a\u68b0\u7ed3\u6784","","MRO-01","Mechanical Spare Parts"],["Lv - 2","MRO-02","Electrical & Automation / \u7535\u6c14\u4e0e\u81ea\u52a8\u5316","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-01","Power Supply & UPS / \u7535\u6e90\u53ca\u4e0d\u95f4\u65ad\u7535\u6e90 (UPS)","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-02","Switch & Push Button / \u5f00\u5173\u4e0e\u6309\u94ae","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-03","Relay & Contactor / \u7ee7\u7535\u5668\u4e0e\u63a5\u89e6\u5668","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-04","PLC & Controller / \u53ef\u7f16\u7a0b\u63a7\u5236\u5668\uff08PLC\uff09\u53ca\u63a7\u5236\u5668","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-05","Sensor / \u4f20\u611f\u5668","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-07","Wiring Accessories / \u63a5\u7ebf\u9644\u4ef6","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-08","Cable & Conduit / \u7535\u7f06\u4e0e\u7ebf\u7ba1","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-09","Panel Components / \u63a7\u5236\u67dc\u7ec4\u4ef6","","MRO-02","Electrical & Automation"],["Lv - 3","MRO-02-10","Motor & Drive / \u7535\u673a\u4e0e\u9a71\u52a8\u5668","","MRO-02","Electrical & Automation"],["Lv - 2","MRO-03","Pneumatic & Hydraulic / \u6c14\u52a8\u548c\u6db2\u538b","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-01","Pneumatic Cylinder / \u6c14\u7f38","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-02","Valve & Solenoid / \u9600\u95e8\u4e0e\u7535\u78c1\u9600","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-03","Hose & Tube / \u8f6f\u7ba1\u4e0e\u7ba1\u9053","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-04","Fitting & Connector / \u63a5\u5934\u4e0e\u8fde\u63a5\u5668","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-05","FRL Unit / \u8fc7\u6ee4\u8c03\u538b\u6da6\u6ed1\u5668\uff08FRL\uff09","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-06","Air Preparation / \u7a7a\u6c14\u5904\u7406\u88c5\u7f6e","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-07","Hydraulic Pump / \u6db2\u538b\u6cf5","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-08","Hydraulic Valve / \u6db2\u538b\u9600","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-09","Hydraulic Hose / \u6db2\u538b\u8f6f\u7ba1","","MRO-03","Pneumatic & Hydraulic"],["Lv - 3","MRO-03-10","Seal & Repair Kit / \u5bc6\u5c01\u4ef6\u53ca\u7ef4\u4fee\u5957\u4ef6","","MRO-03","Pneumatic & Hydraulic"],["Lv - 2","MRO-04","Tools & Workshop / \u5de5\u5177\u548c\u5de5\u4f5c\u574a","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-01","Hand Tools / \u624b\u52a8\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-02","Cutting Tools / \u5207\u524a\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-03","Measuring Tools / \u6d4b\u91cf\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-04","Power Tools / \u7535\u52a8\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-05","Welding Tools / \u710a\u63a5\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-06","Workshop Equipment / \u8f66\u95f4\u8bbe\u5907","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-07","Lubrication Tools / \u6da6\u6ed1\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-08","Cleaning Tools / \u6e05\u6d01\u5de5\u5177","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-09","Tool Accessories / \u5de5\u5177\u914d\u4ef6","","MRO-04","Tools & Workshop Equipment"],["Lv - 3","MRO-04-10","Tool Storage / \u5de5\u5177\u5b58\u50a8\u67dc","","MRO-04","Tools & Workshop Equipment"],["Lv - 2","MRO-05","Facility & Utility / \u8bbe\u65bd\u548c\u516c\u7528\u8bbe\u65bd","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-01","Sparepart HVAC Spareparts / HVAC \u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-02","Sparepart Ducting & Ventilation / \u98ce\u7ba1\u4e0e\u901a\u98ce\u7cfb\u7edf\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-03","Sparepart Plumbing / \u7ed9\u6392\u6c34\u914d\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-04","Sparepart Water System / \u4f9b\u6c34\u7cfb\u7edf\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-05","Sparepart Drainage & Sanitary / \u6392\u6c34\u4e0e\u536b\u751f\u7cfb\u7edf\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-06","Sparepart Building Material / \u5efa\u7b51\u6750\u6599\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-07","Sparepart Lighting System / \u7167\u660e\u7cfb\u7edf\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-08","Sparepart Fire Protection / \u6d88\u9632\u7cfb\u7edf\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 3","MRO-05-09","Sparepart Utility Tools / \u516c\u7528\u8bbe\u65bd\u5de5\u5177\u5907\u4ef6","","MRO-05","Facility & Utility"],["Lv - 2","MRO-06","Warehouse Equipment / \u4ed3\u5e93\u8bbe\u5907","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-01","Storage Bin & Box / \u50a8\u7269\u7bb1\u4e0e\u5468\u8f6c\u7bb1","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-02","Pallet & Container / \u6258\u76d8\u4e0e\u96c6\u88c5\u7bb1","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-03","Hand Truck & Trolley / \u624b\u63a8\u8f66\u4e0e\u642c\u8fd0\u8f66","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-04","Racking Accessories / \u8d27\u67b6\u914d\u4ef6","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-05","Packing Tools / \u5305\u88c5\u5de5\u5177","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-06","Material Protection / \u7269\u6599\u9632\u62a4\u7528\u54c1","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-07","Label & Tag / \u6807\u7b7e\u4e0e\u6807\u8bc6\u724c","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-08","Dock Accessories / \u88c5\u5378\u6708\u53f0\u914d\u4ef6","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-09","Picking Tools / \u62e3\u8d27\u5de5\u5177","","MRO-06","Warehouse & Packaging"],["Lv - 3","MRO-06-10","Safety Warehouse / \u4ed3\u5e93\u5b89\u5168\u7528\u54c1","","MRO-06","Warehouse & Packaging"],["Lv - 2","MRO-07","Office & Stationary / \u529e\u516c\u7528\u54c1\u53ca\u6587\u5177","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-01","Stationery / \u6587\u5177","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-02","Forms & Printing / \u8868\u683c\u4e0e\u5370\u5237\u54c1","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-03","Office Equipment (Small) / \u5c0f\u578b\u529e\u516c\u8bbe\u5907","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-04","Desk Accessories / \u684c\u9762\u7528\u54c1","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-05","Filing & Storage / \u6587\u4ef6\u6574\u7406\u4e0e\u5b58\u50a8","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-06","Meeting Supplies / \u4f1a\u8bae\u7528\u54c1","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-07","Pantry Supplies / \u8336\u6c34\u95f4\u7528\u54c1","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-08","Cleaning Supplies / \u6e05\u6d01\u7528\u54c1","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-09","Decoration & Signage / \u88c5\u9970\u4e0e\u6807\u8bc6\u724c","","MRO-07","Office & Stationary"],["Lv - 3","MRO-07-10","Mail & Courier Supplies / \u90ae\u5bc4\u4e0e\u5feb\u9012\u7528\u54c1","","MRO-07","Office & Stationary"],["Lv - 2","MRO-08","IT Supplies / IT\u7528\u54c1","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-01","Printer Consumables / \u6253\u5370\u673a\u8017\u6750","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-02","Label & Media / \u6807\u7b7e\u4e0e\u4ecb\u8d28","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-03","Data Storage Media / \u6570\u636e\u5b58\u50a8\u4ecb\u8d28","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-04","IT Accessories / \u7535\u8111\u914d\u4ef6","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-05","Network Consumables / \u7f51\u7edc\u8017\u6750","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-06","Power Accessories / \u7535\u6e90\u914d\u4ef6","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-07","Cleaning Kit IT / IT \u6e05\u6d01\u5957\u4ef6","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-08","Backup Media / \u5907\u4efd\u5b58\u50a8\u4ecb\u8d28","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-09","Printer Spareparts / \u6253\u5370\u673a\u5907\u4ef6","","MRO-08","IT Supplies"],["Lv - 3","MRO-08-10","Software Media / \u8f6f\u4ef6\u4ecb\u8d28","","MRO-08","IT Supplies"],["Lv - 1","PK","Packaging Material","","PK","Packaging Material"],["Lv - 1","RM","Raw Material (Bahan Produksi)","","RM","Raw Material"],["Lv - 1","SERV","SERVICE (Jasa) / \u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 2","SERV-01","Sharpen / \u9510\u5316","","SERV","Maintenance & Services"],["Lv - 3","SERV-01-01","Sharpen Saw Blade TCT / TCT \u952f\u7247\u78e8\u524a\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-01-02","Sharpen Saw Blade Diamond / \u91d1\u521a\u77f3\u952f\u7247\u78e8\u524a\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-01-03","Sharpen Cutter TCT / TCT \u5200\u5177\u78e8\u524a\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 2","SERV-02","Machine Service / \u8bbe\u5907\u7ef4\u4fee\u670d\u52a1","-","SERV","Maintenance & Services"],["Lv - 3","SERV-02-01","Preventive Maintenance / \u9884\u9632\u6027\u7ef4\u62a4","-","SERV","Maintenance & Services"],["Lv - 3","SERV-02-03","Overhaul Service / \u5927\u4fee\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-04","Installation & Commissioning / \u5b89\u88c5\u4e0e\u8c03\u8bd5","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-05","Alignment & Balancing / \u5bf9\u4e2d\u4e0e\u52a8\u5e73\u8861","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-06","Lubrication Service / \u6da6\u6ed1\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-07","Electrical Service / \u7535\u6c14\u7ef4\u4fee\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-08","Automation Service / \u81ea\u52a8\u5316\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-09","Machine Relocation / \u8bbe\u5907\u642c\u8fc1","","SERV","Maintenance & Services"],["Lv - 3","SERV-02-10","Emergency Repair / \u7d27\u6025\u7ef4\u4fee","","SERV","Maintenance & Services"],["Lv - 2","SERV-03","Forklift Service / \u53c9\u8f66\u7ef4\u4fee\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-02","Corrective Repair / \u6545\u969c\u7ef4\u4fee","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-03","Tire Service / \u8f6e\u80ce\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-04","Battery Service / \u7535\u6c60\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-05","Hydraulic Service / \u6db2\u538b\u7cfb\u7edf\u7ef4\u4fee","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-08","Inspection & Certification / \u68c0\u9a8c\u4e0e\u8ba4\u8bc1","","SERV","Maintenance & Services"],["Lv - 3","SERV-03-09","Rental Forklift / \u53c9\u8f66\u79df\u8d41","","SERV","Maintenance & Services"],["Lv - 2","SERV-04","Facility Service / \u8bbe\u65bd\u7ef4\u62a4\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-01","AC Service / \u7a7a\u8c03\u7ef4\u4fee\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-03","Plumbing Service / \u7ed9\u6392\u6c34\u7ef4\u4fee\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-04","Cleaning Service / \u6e05\u6d01\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-05","Pest Control / \u5bb3\u866b\u9632\u6cbb","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-06","Fire System Service / \u6d88\u9632\u7cfb\u7edf\u7ef4\u62a4","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-07","Building Repair / \u5efa\u7b51\u7ef4\u4fee","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-08","Lift & Elevator Service / \u7535\u68af\u7ef4\u62a4","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-09","Security System Service / \u5b89\u9632\u7cfb\u7edf\u7ef4\u62a4","","SERV","Maintenance & Services"],["Lv - 3","SERV-04-10","Waste Management / \u5e9f\u5f03\u7269\u7ba1\u7406","","SERV","Maintenance & Services"],["Lv - 2","SERV-05","IT Service / IT \u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-01","Hardware Repair / \u786c\u4ef6\u7ef4\u4fee","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-02","Software Support / \u8f6f\u4ef6\u652f\u6301","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-03","Network Service / \u7f51\u7edc\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-04","Server Maintenance / \u670d\u52a1\u5668\u7ef4\u62a4","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-05","Data Backup & Recovery / \u6570\u636e\u5907\u4efd\u4e0e\u6062\u590d","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-06","CCTV & Security System / \u76d1\u63a7\u4e0e\u5b89\u9632\u7cfb\u7edf","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-07","IT Outsourcing / IT \u5916\u5305\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-08","Cloud & Hosting / \u4e91\u670d\u52a1\u4e0e\u4e3b\u673a\u6258\u7ba1","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-09","License & Subscription / \u8f6f\u4ef6\u8bb8\u53ef\u4e0e\u8ba2\u9605","","SERV","Maintenance & Services"],["Lv - 3","SERV-05-10","Helpdesk Support / \u6280\u672f\u652f\u6301\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 2","SERV-06","Calibration / \u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-01","Dimensional Calibration / \u5c3a\u5bf8\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-02","Electrical Calibration / \u7535\u6c14\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-03","Temperature Calibration / \u6e29\u5ea6\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-04","Pressure Calibration / \u538b\u529b\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-05","Weight Calibration / \u91cd\u91cf\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-06","Humidity Calibration / \u6e7f\u5ea6\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-07","Flow Calibration / \u6d41\u91cf\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-08","Laboratory Equipment Calibration / \u5b9e\u9a8c\u5ba4\u8bbe\u5907\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-09","Laboratory Test / \u5b9e\u9a8c\u5ba4\u6d4b\u8bd5","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-10","On-site Calibration / \u73b0\u573a\u6821\u51c6","","SERV","Maintenance & Services"],["Lv - 3","SERV-06-11","Certificate & Audit / \u8bc1\u4e66\u4e0e\u5ba1\u6838","","SERV","Maintenance & Services"],["Lv - 2","SERV-07","Outsourcing / \u5916\u5305","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-01","Security Service / \u4fdd\u5b89\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-03","Driver & Transport / \u53f8\u673a\u4e0e\u8fd0\u8f93\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-04","Warehouse Labor / \u4ed3\u5e93\u52b3\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-05","Production Labor / \u751f\u4ea7\u52b3\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-07","Maintenance Labor / \u7ef4\u4fee\u52b3\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-08","Office Staff / \u529e\u516c\u4eba\u5458","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-09","Catering Service / \u9910\u996e\u670d\u52a1","","SERV","Maintenance & Services"],["Lv - 3","SERV-07-10","Manpower Supply / \u4eba\u529b\u8d44\u6e90\u5916\u5305","","SERV","Maintenance & Services"]];
  var MC_TREE_MAP = {};
  MC_TREE.forEach(function (n) { MC_TREE_MAP[n[1].toUpperCase()] = n; });

  function inferLevel(code) {
    var c = trimTxt(code).toUpperCase();
    if (!c) return 'Lv - 4';
    if (MC_TREE_MAP[c]) return MC_TREE_MAP[c][0];
    var parts = c.split('-');
    if (parts.length === 1 && KAT_MAP[parts[0]]) return 'Lv - 1';
    if (parts.length === 2 && /^\d{2}$/.test(parts[1]) && KAT_MAP[parts[0]]) return 'Lv - 2';
    if (parts.length === 3 && /^\d{2}$/.test(parts[1]) && /^\d{2}$/.test(parts[2]) && KAT_MAP[parts[0]]) return 'Lv - 3';
    return 'Lv - 4';
  }

  function inferKatKode(code, kategori) {
    var c = trimTxt(code).toUpperCase();
    var mMro = /^(MRO-0[1-8])(?:-|$)/.exec(c);
    if (mMro) return mMro[1];
    var mTop = /^(CAPEX|HSE|MRO|PK|RM|SERV)(?:-|$)/.exec(c);
    if (mTop) return mTop[1];
    var kLow = trimTxt(kategori).toLowerCase();
    if (kLow && KAT_REVERSE[kLow]) return KAT_REVERSE[kLow];
    return trimTxt(kategori).toUpperCase();
  }

  function inferKatNama(katKode, fallbackKategori) {
    var kk = trimTxt(katKode).toUpperCase();
    if (KAT_MAP[kk]) return KAT_MAP[kk];
    return trimTxt(fallbackKategori) || kk || 'Lainnya';
  }

  function normalizeSpecKey(desc, spec, level) {
    if (level !== 'Lv - 4') return '';
    var s = trimTxt(spec);
    if (!s || s === '-' || s === '\u2014' || s === '\u2013') {
      return 'DESC:' + trimTxt(desc).toUpperCase().replace(/[\s\-_\r\n]/g, '');
    }
    return s.toUpperCase().replace(/,/g, '.').replace(/[*\u00D7]/g, 'X').replace(/[\s\-_\r\n]/g, '');
  }

  function compareMasterCode(a, b) {
    var sa = trimTxt(a).toUpperCase().split('-');
    var sb = trimTxt(b).toUpperCase().split('-');
    var len = Math.min(sa.length, sb.length);
    for (var i = 0; i < len; i++) {
      if (sa[i] === sb[i]) continue;
      var na = /^\d+$/.test(sa[i]), nb = /^\d+$/.test(sb[i]);
      if (na && nb) return parseInt(sa[i], 10) - parseInt(sb[i], 10);
      return sa[i] < sb[i] ? -1 : 1;
    }
    return sa.length - sb.length;
  }

  function mcLoad() {
    try {
      var o = JSON.parse(root.localStorage.getItem(MC_STORE) || 'null');
      if (o && Array.isArray(o.rows) && o.rows.length) return o;
    } catch (e) { /* cache rusak -> abaikan */ }
    return null;
  }
  function mcSaveFromSheetRows(rows, savedLabel) {
    /* pangkalkan baris sheet Master Code (dari file impor) ke localStorage; gagal kuota -> dilewati */
    try {
      var max = 20000;
      var boxed = rows.slice(0, max);
      var j = JSON.stringify({ from: txt(savedLabel), saved: txt(savedLabel), rows: boxed });
      if (j.length > 4800000) return 'MASTER_CODE terlalu besar utk cache lokal (dilewati)';
      root.localStorage.setItem(MC_STORE, j);
      return null;
    } catch (e) { return 'cache Master Code gagal disimpan: ' + (e && e.message ? e.message : 'quota'); }
  }

  function finalizeMasterCodeRows(entries) {
    entries.sort(function (a, b) { return compareMasterCode(a.code, b.code); });
    var ciCounts = {};
    var nkCounts = {};
    var computed = entries.map(function (e) {
      var checkKey = e.code + ' | ' + e.desc + ' | ' + e.spec;
      var combined = e.desc + ' | ' + e.spec;
      var nk = normalizeSpecKey(e.desc, e.spec, e.level);
      if (e.level === 'Lv - 4') {
        var ciKey = combined.trim().toUpperCase();
        ciCounts[ciKey] = (ciCounts[ciKey] || 0) + 1;
        if (nk) nkCounts[nk] = (nkCounts[nk] || 0) + 1;
      }
      return {
        level: e.level,
        code: e.code,
        desc: e.desc,
        spec: e.spec,
        katKode: e.katKode,
        katNama: e.katNama,
        unit: e.unit,
        checkKey: checkKey,
        combined: combined,
        nk: nk
      };
    });

    return computed.map(function (r, idx) {
      var dupFlag = 'OK';
      var simFlag = '';
      if (r.level === 'Lv - 4') {
        var isDup = (ciCounts[r.combined.trim().toUpperCase()] || 0) > 1;
        var isSim = !!(r.nk && (nkCounts[r.nk] || 0) > 1);
        dupFlag = isDup ? 'DUPLICATE ITEM' : 'OK';
        if (isDup && isSim) simFlag = 'DUPLICATE & SIMILAR';
        else if (isSim) simFlag = 'POTENTIAL SIMILAR (NORMALIZED)';
        else simFlag = 'OK';
      }
      return [
        idx + 1, r.level, r.code, r.desc, r.spec, r.katKode, r.katNama,
        r.unit, r.checkKey, r.combined, dupFlag, r.nk, simFlag
      ];
    });
  }

  function buildMasterCodeRows(allRows, opts) {
    opts = opts || {};
    var scope = opts.scope || 'all';
    var items = (scope === 'filtered' && Array.isArray(opts.filteredRows)) ? opts.filteredRows : (allRows || []);
    var includeCache = opts.includeCache !== false && scope === 'all';
    var rowMap = {};

    function putEntry(level, code, desc, spec, katKode, katNama, unit) {
      var c = trimTxt(code);
      if (!c) return;
      var lvl = trimTxt(level) || inferLevel(c);
      var kk = trimTxt(katKode) || inferKatKode(c, katNama);
      var kn = trimTxt(katNama) || inferKatNama(kk, '');
      var u = trimTxt(unit) || '-';
      rowMap[c.toUpperCase()] = {
        level: lvl,
        code: c,
        desc: trimTxt(desc),
        spec: txt(spec).trim(),
        katKode: kk,
        katNama: kn,
        unit: u
      };
    }

    if (scope === 'all') {
      MC_TREE.forEach(function (n) { putEntry(n[0], n[1], n[2], n[3], n[4], n[5], '-'); });
      if (includeCache) {
        var cached = mcLoad();
        if (cached && Array.isArray(cached.rows)) {
          cached.rows.forEach(function (r) {
            if (!Array.isArray(r) || !r[2]) return;
            if (trimTxt(r[2]).toUpperCase() === 'CODE') return;
            putEntry(r[1], r[2], r[3], r[4], r[5], r[6], r[7]);
          });
        }
      }
    }

    items.forEach(function (it) {
      if (!it) return;
      var code = trimTxt(it.id || it.idItem);
      if (!code) return;
      if (!opts.includeArsip && String(it.status || '').trim().toLowerCase() === 'arsip') {
        delete rowMap[code.toUpperCase()];
        return;
      }
      var level = inferLevel(code);
      var katKode = inferKatKode(code, it.kategori);
      var katNama = inferKatNama(katKode, it.kategori);
      var specVal = trimTxt(it.spec);
      if (!specVal && level === 'Lv - 4') specVal = '-';
      var unitVal = level === 'Lv - 4' ? (trimTxt(it.unit) || '-') : '-';

      if (scope === 'filtered') {
        var segs = code.toUpperCase().split('-');
        for (var pLen = 1; pLen <= Math.min(3, segs.length - 1); pLen++) {
          var pCode = segs.slice(0, pLen).join('-');
          var pNode = MC_TREE_MAP[pCode];
          if (pNode) putEntry(pNode[0], pNode[1], pNode[2], pNode[3], pNode[4], pNode[5], '-');
        }
      }
      putEntry(level, code, it.nama, specVal, katKode, katNama, unitVal);
    });

    var entries = Object.keys(rowMap).map(function (k) { return rowMap[k]; });
    return finalizeMasterCodeRows(entries);
  }

  function mcBuildFromItems(allRows) {
    return buildMasterCodeRows(allRows, { scope: 'all', includeCache: false });
  }

  function writeMasterCode(wb, allRows, opts) {
    opts = opts || {};
    var rows, asal;
    if (Array.isArray(opts.prebuiltRows)) {
      rows = opts.prebuiltRows;
      asal = opts.asal || 'data aplikasi';
    } else {
      var cached = opts.scope && opts.scope !== 'all' ? null : mcLoad();
      rows = buildMasterCodeRows(allRows, opts);
      asal = cached ? ('cache impor ' + txt(cached.saved) + ' + data aplikasi') : 'format 13 kolom';
    }
    var ncol = MC_HEADERS.length;
    var lastRow = Math.max(rows.length + 1, 2);
    var ws = wb.addWorksheet('Master Code', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = MC_HEADERS.map(function (h, i) { return { header: h, width: MC_W[i] }; });
    MC_HEADERS.forEach(function (h, i) { styleHeader(ws.getRow(1).getCell(i + 1)); });
    ws.getRow(1).height = 28;

    var stats = { total: rows.length, lv4: 0, dup: 0, sim: 0 };
    rows.forEach(function (r, i) {
      var rr = i + 2;
      var banded = i % 2 === 1;
      var level = txt(r[1]);
      var isParent = level === 'Lv - 1' || level === 'Lv - 2';
      if (level === 'Lv - 4') stats.lv4++;
      if (r[10] === 'DUPLICATE ITEM') stats.dup++;
      if (r[12] === 'POTENTIAL SIMILAR (NORMALIZED)' || r[12] === 'DUPLICATE & SIMILAR') stats.sim++;

      var row = ws.getRow(rr);
      row.getCell(1).value = +r[0] || (i + 1);
      row.getCell(2).value = level;
      row.getCell(3).value = txt(r[2]);
      row.getCell(4).value = txt(r[3]);
      row.getCell(5).value = txt(r[4]);
      row.getCell(6).value = txt(r[5]);
      row.getCell(7).value = txt(r[6]);
      row.getCell(8).value = txt(r[7]);
      row.getCell(9).value = { formula: 'C' + rr + '&" | "&D' + rr + '&" | "&E' + rr, result: txt(r[8]) };
      row.getCell(10).value = { formula: 'D' + rr + '&" | "&E' + rr, result: txt(r[9]) };
      row.getCell(11).value = {
        formula: 'IF(B' + rr + '<>"Lv - 4","OK",IF(COUNTIF($J$2:$J$' + lastRow + ',J' + rr + ')>1,"DUPLICATE ITEM","OK"))',
        result: txt(r[10]) || 'OK'
      };
      row.getCell(12).value = txt(r[11]);
      row.getCell(13).value = {
        formula: 'IF(B' + rr + '<>"Lv - 4","",IF(AND(K' + rr + '="DUPLICATE ITEM",COUNTIF($L$2:$L$' + lastRow + ',L' + rr + ')>1),"DUPLICATE & SIMILAR",IF(COUNTIF($L$2:$L$' + lastRow + ',L' + rr + ')>1,"POTENTIAL SIMILAR (NORMALIZED)","OK")))',
        result: txt(r[12])
      };

      for (var cc = 1; cc <= ncol; cc++) {
        var cell = row.getCell(cc);
        styleData(cell, banded, isParent);
        if (isParent) cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
        cell.alignment = {
          horizontal: (cc === 1 || cc === 2 || cc === 8) ? 'center' : 'left',
          vertical: 'middle',
          wrapText: cc === 4 || cc === 5
        };
        if (cc === 1) cell.numFmt = '#,##0';
        if (cc === 11 && r[10] === 'DUPLICATE ITEM') {
          cell.fill = FILL_DUP;
          cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF991B1B' } };
        }
        if (cc === 13) {
          if (r[12] === 'DUPLICATE & SIMILAR') {
            cell.fill = FILL_DUP;
            cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF991B1B' } };
          } else if (r[12] === 'POTENTIAL SIMILAR (NORMALIZED)') {
            cell.fill = FILL_SIM;
            cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF92400E' } };
          }
        }
      }
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rows.length + 1, 1), column: ncol } };
    return { asal: asal, count: rows.length, stats: stats };
  }

  /* ================= Kartu stok per kategori ================= */
  function writeKartuStok(wb, sheetData, res) {
    var headers = BASE_HEADERS.concat(sheetData.dateColumns).concat(['Stok Akhir']);
    var ncol = headers.length;
    var penCol = ncol - 1; /* indeks 1-based kolom sebelum Stok Akhir */
    var dateCount = sheetData.dateColumns.length;
    var ws = wb.addWorksheet(String(sheetData.kategori || 'Lainnya').replace(/[:\\\/\?\*\[\]]/g, '').substring(0, 28) || 'Lainnya', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = headers.map(function (h, i) { return { header: h, width: colWidth(i, ncol) }; });
    headers.forEach(function (h, i) { styleHeader(ws.getRow(1).getCell(i + 1)); });

    var mismatchRws = 0;
    sheetData.rows.forEach(function (r, i) {
      var rr = i + 2, banded = i % 2 === 1;
      var row = ws.getRow(rr);
      var sumOut = 0;
      /* kolom fixed: 1..12 */
      row.getCell(1).value = { formula: 'IF(B' + rr + '<>"", ROW()-1, "")', result: String(i + 1) };
      row.getCell(2).value = txt(r.idItem);
      row.getCell(3).value = txt(r.nama);
      row.getCell(4).value = txt(r.spec);
      row.getCell(5).value = txt(r.user);
      row.getCell(6).value = txt(r.bc);
      row.getCell(7).value = txt(r.vendor);
      row.getCell(8).value = txt(r.noReferensi);
      var sv = toSerial(r.receivedDate);
      if (sv !== null) { row.getCell(9).value = sv; row.getCell(9).numFmt = 'm/d/yy'; }
      else row.getCell(9).value = txt(r.receivedDate);
      row.getCell(10).value = txt(r.rak);
      row.getCell(11).value = +r.qtyIn || 0;
      row.getCell(12).value = txt(r.unit);
      sheetData.dateColumns.forEach(function (d, k) {
        var q = r.keluarPerTanggal[d];
        if (q !== undefined && q > 0) { row.getCell(13 + k).value = q; sumOut += q; }
      });
      var kIn = 'K' + rr;
      var fAkhir = dateCount > 0
        ? 'IF(ISNUMBER(' + kIn + '), ' + kIn + ', 0) - SUM(M' + rr + ':' + colLetter(penCol) + rr + ')'
        : 'IF(ISNUMBER(' + kIn + '), ' + kIn + ', 0)';
      row.getCell(ncol).value = { formula: fAkhir, result: (+r.qtyIn || 0) - sumOut };

      for (var cc = 1; cc <= ncol; cc++) {
        var cell = row.getCell(cc);
        var isAkhir = cc === ncol;
        styleData(cell, banded, isAkhir);
        if (isAkhir) cell.alignment = { horizontal: 'center', vertical: 'middle' };
        else if (cc >= 2) cell.alignment = cell.alignment || {};
      }
      if (Math.abs((+r.qtyIn || 0) - sumOut - (+r.stokAkhir || 0)) > 1e-9) mismatchRws++;
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(sheetData.rows.length + 1, 1), column: ncol } };
    res.mismatchRows += mismatchRws;
  }

  function unduh(buf, fname, mime) {
    var blob = new Blob([buf], { type: mime || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = fname;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  function csvCell(v) {
    var s = txt(v);
    if (/^[=@\t\r]|^[+-](?:[A-Za-z=(@]|\d+[+\-*/=])/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function formatMasterCodeCsv(rows) {
    var lines = [MC_HEADERS.map(csvCell).join(',')];
    rows.forEach(function (r) {
      var seq = typeof r[0] === 'number' ? r[0].toLocaleString('en-US') : txt(r[0]);
      var line = [seq].concat(r.slice(1, MC_HEADERS.length)).map(csvCell).join(',');
      lines.push(line);
    });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  /* ================= Jalur Mandiri Master Code (13 kolom, offline-capable) ================= */
  function masterCodeExcel(opts) {
    opts = opts || {};
    var sbar = document.getElementById('sbar-export'), btn = document.getElementById('btn-do-export');
    var modal = document.getElementById('modal-export-excel');
    function setBusy(on) { if (modal) { if (on) modal.setAttribute('aria-busy', 'true'); else modal.removeAttribute('aria-busy'); } }
    if (!root.ExcelJS) {
      if (typeof root.loadExcelLib === 'function') {
        setSbar(sbar, 's-info', 'Menyiapkan library Excel...', false);
        return root.loadExcelLib('exceljs').then(function () { return masterCodeExcel(opts); }, function () {
          setSbar(sbar, 's-err', 'Library ExcelJS gagal dimuat. Periksa koneksi lalu coba lagi.', true);
          return Promise.resolve();
        });
      }
      setSbar(sbar, 's-err', 'Library ExcelJS belum termuat.', true);
      return Promise.resolve();
    }
    var allRows = Array.isArray(opts.allRows) ? opts.allRows : (root.allRows || []);
    var filteredRows = Array.isArray(opts.filteredRows) ? opts.filteredRows : (root.filteredRows || []);
    var scope = opts.scope || 'all';
    if (scope === 'filtered' && !filteredRows.length) {
      setSbar(sbar, 's-err', 'Tidak ada item hasil filter untuk diexport.', true);
      return Promise.resolve();
    }
    if (scope === 'items_only' && !allRows.length) {
      setSbar(sbar, 's-err', 'Belum ada data item di aplikasi. Muat data terlebih dahulu.', true);
      return Promise.resolve();
    }

    if (btn) btn.disabled = true;
    setBusy(true);
    setSbar(sbar, 's-info', 'Menyusun Master Code 13 kolom...', false);
    try {
      var mcRows = buildMasterCodeRows(allRows, { scope: scope, filteredRows: filteredRows, includeArsip: !!opts.includeArsip });
      if (!mcRows.length) throw new Error('Tidak ada baris Master Code untuk diexport.');
      var wb = new root.ExcelJS.Workbook();
      wb.creator = 'RDI Indirect Scanner';
      var info = writeMasterCode(wb, allRows, { prebuiltRows: mcRows, asal: 'format 13 kolom' });
      var dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
      var fname = 'Tools & Spare Part Inventory ' + dateTag + ' (Master Code).xlsx';
      return wb.xlsx.writeBuffer().then(function (buf) {
        unduh(buf, fname);
        var st = info.stats || {};
        setSbar(sbar, 's-ok',
          'Export berhasil: ' + escHtml(fname) +
          ' (' + info.count + ' baris: ' + (st.lv4 || 0) + ' item Lv-4, ' +
          (st.dup || 0) + ' duplikat, ' + (st.sim || 0) + ' mirip)',
          false);
        if (btn) btn.disabled = false;
        setBusy(false);
      }).catch(function (e) {
        setSbar(sbar, 's-err', 'Gagal: ' + escHtml((e && e.message) || e), true);
        if (btn) btn.disabled = false;
        setBusy(false);
      });
    } catch (e) {
      setSbar(sbar, 's-err', 'Gagal: ' + escHtml((e && e.message) || e), true);
      if (btn) btn.disabled = false;
      setBusy(false);
      return Promise.resolve();
    }
  }

  function masterCodeCsv(opts) {
    opts = opts || {};
    var sbar = document.getElementById('sbar-export');
    var allRows = Array.isArray(opts.allRows) ? opts.allRows : (root.allRows || []);
    var filteredRows = Array.isArray(opts.filteredRows) ? opts.filteredRows : (root.filteredRows || []);
    var scope = opts.scope || 'all';
    if (scope === 'filtered' && !filteredRows.length) {
      setSbar(sbar, 's-err', 'Tidak ada item hasil filter untuk diexport.', true);
      return;
    }
    if (scope === 'items_only' && !allRows.length) {
      setSbar(sbar, 's-err', 'Belum ada data item di aplikasi. Muat data terlebih dahulu.', true);
      return;
    }
    var mcRows = buildMasterCodeRows(allRows, { scope: scope, filteredRows: filteredRows, includeArsip: !!opts.includeArsip });
    if (!mcRows.length) {
      setSbar(sbar, 's-err', 'Tidak ada baris Master Code untuk diexport.', true);
      return;
    }
    var csvText = formatMasterCodeCsv(mcRows);
    var dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    var fname = 'Tools & Spare Part Inventory ' + dateTag + ' (Master Code).csv';
    unduh(csvText, fname, 'text/csv;charset=utf-8;');
    setSbar(sbar, 's-ok', 'Export CSV berhasil: ' + escHtml(fname) + ' (' + mcRows.length + ' baris, 13 kolom)', false);
  }

  /* ================= Jalur Workbook Lengkap (Master Code 13 kolom + Kartu Stok FIFO) ================= */
  function lengkap(from, to) {
    var sbar = document.getElementById('sbar-export'), btn = document.getElementById('btn-do-export'), btnSemua = document.getElementById('btn-export-semua');
    var modal = document.getElementById('modal-export-excel');
    function setBusy(on) { if (modal) { if (on) modal.setAttribute('aria-busy', 'true'); else modal.removeAttribute('aria-busy'); } }
    function setDisabled(dis) { if (btn) btn.disabled = dis; if (btnSemua) btnSemua.disabled = dis; }
    if (!root.ExcelJS) {
      if (typeof root.loadExcelLib === 'function') {
        setSbar(sbar, 's-info', 'Menyiapkan library Excel...', false);
        return root.loadExcelLib('exceljs').then(function () { return lengkap(from, to); }, function () {
          setSbar(sbar, 's-err', 'Library ExcelJS gagal dimuat. Periksa koneksi lalu coba lagi.', true);
          return Promise.resolve();
        });
      }
      setSbar(sbar, 's-err', 'Library ExcelJS belum termuat.', true);
      return Promise.resolve();
    }
    if (typeof root.gasGet !== 'function') { setSbar(sbar, 's-err', 'Aplikasi belum siap. Muat ulang halaman.', true); return Promise.resolve(); }
    setDisabled(true);
    setBusy(true);
    setSbar(sbar, 's-info', 'Mengambil & menyimulasikan data (FIFO)...', false);
    var params = { action: 'getExportData' };
    if (from) params.dateFrom = from;
    if (to) params.dateTo = to;
    return root.gasGet(params).then(function (res) {
      if (!res || res.status !== 'ok') { throw new Error((res && res.message) || 'Export gagal.'); }
      if (!res.sheets || !res.sheets.length) { throw new Error('Tidak ada data untuk diexport.'); }
      var wb = new root.ExcelJS.Workbook();
      wb.creator = 'RDI Indirect Scanner';
      var info = {};
      try { info = writeMasterCode(wb, root.allRows || []); } catch (e) { info = { asal: 'gagal: ' + (e && e.message), count: 0 }; }
      var total = { mismatchRows: 0, baris: 0 };
      res.sheets.forEach(function (sheetData) { writeKartuStok(wb, sheetData, total); total.baris += sheetData.rows.length; });
      var dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
      var fname = 'Tools & Spare Part Inventory ' + dateTag + '.xlsx';
      return wb.xlsx.writeBuffer().then(function (buf) {
        unduh(buf, fname);
        var warn = 'Sheet Master Code (' + info.count + ' baris ' + escHtml(info.asal) + ')';
        if (total.mismatchRows) warn += ' &middot; &#9888; ' + total.mismatchRows + ' baris Qty In-&Sigma;keluar &ne; saldo FIFO';
        setSbar(sbar, 's-ok', 'Export berhasil: ' + escHtml(fname) + ' (' + res.sheets.length + ' sheet kategori &middot; ' + total.baris + ' baris, kolom No. &amp; Stok Akhir pakai rumus) &middot; ' + warn, false);
        setDisabled(false);
        setBusy(false);
      });
    }).catch(function (e) {
      setSbar(sbar, 's-err', 'Gagal: ' + escHtml((e && e.message) || e), true);
      setDisabled(false);
      setBusy(false);
    });
  }

  root.RdiExport = {
    lengkap: lengkap,
    masterCodeExcel: masterCodeExcel,
    masterCodeCsv: masterCodeCsv,
    buildMasterCodeRows: buildMasterCodeRows,
    mcSaveFromSheetRows: mcSaveFromSheetRows,
    mcLoad: mcLoad,
    MC_HEADERS: MC_HEADERS
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      lengkap: lengkap,
      masterCodeExcel: masterCodeExcel,
      masterCodeCsv: masterCodeCsv,
      buildMasterCodeRows: buildMasterCodeRows,
      mcBuildFromItems: mcBuildFromItems,
      mcSaveFromSheetRows: mcSaveFromSheetRows,
      mcLoad: mcLoad,
      toSerial: toSerial,
      writeMasterCode: writeMasterCode,
      writeKartuStok: writeKartuStok,
      formatMasterCodeCsv: formatMasterCodeCsv,
      MC_HEADERS: MC_HEADERS,
      normalizeSpecKey: normalizeSpecKey,
      inferLevel: inferLevel,
      inferKatKode: inferKatKode,
      inferKatNama: inferKatNama
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
