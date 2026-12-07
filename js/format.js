// F4.5 pure format/token/CSV helpers — loaded without defer after js/util.js + js/cetak.js + js/outbox.js.
// Depends on: native atob/Date only (pad2 co-located). Keep free of IIFE/DOM/GAS state.
// Orchestration stays in index.html IIFE. F45-01: _fmtTglSingkat now global (was IIFE-local, called from ASET IIFE).
function pad2(n){return n<10?'0'+n:String(n);}
function b64UrlDecode(str){str=String(str||'').replace(/-/g,'+').replace(/_/g,'/');while(str.length%4)str+='=';return atob(str);}
function parseViewerToken(token){if(typeof token!=='string')return null;var parts=token.split('.');if(parts.length!==2||!parts[0]||!parts[1])return null;try{var payload=b64UrlDecode(parts[0]).split('|');var expiry=parseInt(payload[2],10);return expiry&&Date.now()<expiry?{expiry:expiry}:null;}catch(e){return null;}}
function normalizeNeedLoginMsg(msg){if(/mode lihat-saja/i.test(msg||'')||/Sesi belum login/i.test(msg||''))return'Sesi belum login atau akses ditolak. Silakan login ulang.';return msg||'Sesi belum login. Silakan login ulang.';}
function _toDateInputVal(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function _isArsip(r){return(r&&r.status)==='Arsip';}
function _ddmmyyyy(iso){var p=iso.split('-');return p.length===3?(p[2]+'/'+p[1]+'/'+p[0]):iso;}
function _tglMasukTs(r){var raw=r.tglMasukTerakhir||r.date||r.tglMasuk||r.tanggal||r.tgl||r.tglDatang||r.tanggalMasuk||'';if(!raw)return 0;var m=String(raw).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(m){var d=new Date(+m[3],+m[2]-1,+m[1]);if(!isNaN(d.getTime()))return d.getTime();}
var t=Date.parse(raw);if(!isNaN(t))return t;return 0;}
function batchStatusInfo(status){switch(status){case'processing':return{label:'Diproses',bg:'var(--blue-dim)',text:'var(--blue-text)'};case'retrying':return{label:'Mencoba Lagi',bg:'rgba(139,92,246,.15)',text:'#a78bfa'};case'success':return{label:'Berhasil',bg:'var(--green-dim)',text:'var(--green-text)'};case'failed':return{label:'Gagal',bg:'var(--red-dim)',text:'var(--red-text)'};case'ambiguous':return{label:'Tidak Pasti',bg:'var(--amber-dim)',text:'var(--amber)'};default:return{label:'Menunggu',bg:'var(--surface3)',text:'var(--text3)'};}}
function canRetryBatchItem(item){return!!item&&(item.status==='failed'||item.status==='ambiguous');}
function calcTotalPages(rows,pageSize){return Math.max(1,Math.ceil(rows.length/pageSize));}
function _formatHistoryTime(value){var text=String(value||'').trim();var match=text.match(/^(\d{1,2})\.(\d{2})\.(\d{2})$/);return match?String(match[1]).padStart(2,'0')+':'+match[2]+':'+match[3]:text||'—';}
function _fmtTglSingkat(ts){if(!ts)return'—';var d=new Date(ts);if(isNaN(d.getTime()))return'—';return d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'});}
function rackHeatColor(ratio){if(ratio>0.8)return{bg:'var(--red-dim)',border:'var(--red-border)',text:'var(--red-text)'};if(ratio>0.4)return{bg:'var(--amber-dim)',border:'var(--amber-border)',text:'var(--amber)'};return{bg:'var(--green-dim)',border:'var(--green-border)',text:'var(--green-text)'};}
function formatRakBreakdown(list){if(!list||!list.length)return'Belum ada stok di rak manapun';return list.map(function(r){return r.rak+': '+r.qty;}).join(', ');}
function todayKeyStr(){var d=new Date();return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());}
function csvEscapeField(val){var s=String(val==null?'':val);if(s.indexOf('"')!==-1||s.indexOf(',')!==-1||s.indexOf('\n')!==-1||s.indexOf('\r')!==-1){return'"'+s.replace(/"/g,'""')+'"';}
return s;}
/* parseDateKey: 'ts' -> 'YYYY-MM-DD' (kunci periode) atau '' bila tidak bisa diparse.
 * Sumber timestamp tidak seragam: transaksi & riwayat kirim 'dd/MM/yyyy HH:mm'
 * (Code.gs fmtDateTime), log aset kirim Date mentah -> jadi ISO 8601. Dua-duanya
 * ditangani regex di atas. Sisanya jatuh ke Date native, lalu ke string kosong —
 * string kosong sengaja: filter periode membandingkan string, jadi nilai sampah
 * akan lolos dan merusak hitungan. Fallback Date native dikunci agar tetap
 * menuntut tahun 4 digit: tanpa guard, V8 memakai '0' sebagai tahun 2000 dan
 * '12' sebagai 2001-12-01, sehingga data rusak berakhir ber tanggal yang kelihatan sah.
 * Lihat tests/l1/format_parsedatekey_exec.js. */
function parseDateKey(ts){var m;m=ts.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[1]+'-'+m[2]+'-'+m[3];m=ts.match(/^(\d{2})\/(\d{2})\/(\d{4})/);if(m)return m[3]+'-'+m[2]+'-'+m[1];m=ts.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);if(m)return m[3]+'-'+pad2(parseInt(m[1]))+'-'+pad2(parseInt(m[2]));if(!/[0-9]{4}/.test(ts))return '';var d=new Date(ts);if(!isNaN(d.getTime()))return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());return '';}
function parseTimeOnly(ts){var m=ts.match(/(\d{1,2}:\d{2})/);return m?m[1]:'';}
function formatDayLabel(key){if(!key)return 'Tanpa tanggal';var parts=key.split('-');if(parts.length!==3)return key;var y=parseInt(parts[0]),mo=parseInt(parts[1])-1,d=parseInt(parts[2]);var names=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];var days=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];try{var dt=new Date(y,mo,d);return days[dt.getDay()]+', '+d+' '+names[mo]+' '+y;}catch(e){return key;}}
function dateKeyDaysAgo(n){var d=new Date();d.setDate(d.getDate()-n);return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());}
function fuzzyScore(haystack,needle,cheapOnly){if(!haystack||!needle)return 0;var h=haystack.toLowerCase().replace(/[^a-z0-9\s]/g,'');var n=needle.toLowerCase().replace(/[^a-z0-9\s]/g,'');if(!n)return 0;if(h.includes(n))return 100+(1-n.length/Math.max(h.length,1));var tokens=n.split(/\s+/).filter(Boolean);var words=h.split(/[\s\-_\/,\.]+/).filter(Boolean);var allPrefix=tokens.every(function(t){return words.some(function(w){return w.startsWith(t);});});if(allPrefix)return 80;if(cheapOnly)return 0;function ngrams(s,n){var t={},p='  '+s+'  ';for(var i=0;i<p.length-(n-1);i++)t[p.slice(i,i+n)]=true;return t;}
var hBi=ngrams(h,2),nBi=ngrams(n,2);var nBiKeys=Object.keys(nBi),biInter=0;nBiKeys.forEach(function(k){if(hBi[k])biInter++;});var biSim=nBiKeys.length?biInter/nBiKeys.length:0;if(biSim>=0.35)return Math.round(biSim*75);var hTri=ngrams(h,3),nTri=ngrams(n,3);var nTriKeys=Object.keys(nTri),triInter=0;nTriKeys.forEach(function(k){if(hTri[k])triInter++;});var triSim=nTriKeys.length?triInter/nTriKeys.length:0;if(triSim>=0.3)return Math.round(triSim*60);function lev(a,b){if(a===b)return 0;var m=a.length,nn=b.length;if(m===0)return nn;if(nn===0)return m;var dp=[];for(var i=0;i<=m;i++){dp[i]=[i];}
for(var j=0;j<=nn;j++){dp[0][j]=j;}
for(var i=1;i<=m;i++)for(var j=1;j<=nn;j++){dp[i][j]=a[i-1]===b[j-1]?dp[i-1][j-1]:1+Math.min(dp[i-1][j],dp[i][j-1],dp[i-1][j-1]);}
return dp[m][nn];}
var bestLev=tokens.reduce(function(best,t){var wBest=words.reduce(function(wb,w){if(Math.abs(w.length-t.length)>4)return wb;return Math.min(wb,lev(t,w));},999);return Math.min(best,wBest);},999);var maxLen=Math.max(n.replace(/\s/g,'').length,1);if(bestLev<=Math.max(2,Math.ceil(maxLen*0.45)))return Math.max(10,Math.round((1-bestLev/maxLen)*50));var si=0,qi=0;while(si<h.length&&qi<n.length){if(h[si]===n[qi])qi++;si++;}
if(qi===n.length)return Math.round((n.length/h.length)*30);return 0;}
function fuzzyMatch(r,q,cheapOnly){q=String(q||'').replace(/\s+/g,' ').trim();if(!q)return{match:true,score:0};var fields=[{v:r.id||'',w:4},{v:r.nama||'',w:3},{v:r.spec||'',w:2},{v:r.rak||'',w:2},{v:r.vendor||'',w:1.5},{v:r.po||'',w:1},{v:r.kategori||'',w:1.5},{v:r.user||'',w:1}];var best=0;fields.forEach(function(f){var s=fuzzyScore(f.v,q,cheapOnly)*f.w;if(s>best)best=s;});return{match:best>=18,score:best};}

/* ===== Qty & penjaga stok (audit UX 2026-11) =====
 * Fungsi murni (tanpa DOM) — diuji lewat vm di tests/l1/qty_stock_guard_exec.js,
 * anomaly_stats_exec.js, dan number_format_exec.js.
 *
 * parseQty   : terima desimal ('2.5' / '2,5' / '.5'); tolak kosong/teks/<=0/Infinity.
 *              Dulu submit memakai parseInt sehingga 2.5 tersimpan 2 sementara pratinjau menampilkan 2.5.
 *              Backend (Code.gs) sudah parseFloat.
 * stockGuard : cermin aturan Code.gs v5.32 (KELUAR/PINDAH): per-rak bila rincian rak menutup saldo total;
 *              bila tidak menutup DAN rak itu tidak punya saldo, cek terhadap saldo TOTAL.
 *              Server tetap otoritas akhir. */

/* '2,5' / '2.5' / '.5' -> angka dibulatkan 3 desimal; selain itu NaN. */
function parseQty(raw) {
  var s = String(raw == null ? '' : raw).trim().replace(',', '.');
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(s)) return NaN;
  var n = parseFloat(s);
  return isFinite(n) ? Math.round(n * 1000) / 1000 : NaN;
}

/* Nilai MENTAH untuk <input value> (titik desimal, tanpa pemisah ribuan). Untuk tampilan pakai fmtNum. */
function fmtQty(n) {
  n = Math.round((parseFloat(n) || 0) * 1000) / 1000;
  return String(n);
}

/* Buang apostrof di depan (penanda teks Sheets), seperti textMarkerStrip_ di Code.gs. */
function _stripApos(v) {
  var t = (v === null || v === undefined) ? '' : String(v);
  while (t.charAt(0) === "'") t = t.slice(1);
  return t;
}

/* -> { ok: true } atau { ok: false, message }. MASUK tidak pernah diblok. */
function stockGuard(jenis, qty, rak, saldoTotal, breakdown) {
  if (jenis !== 'KELUAR' && jenis !== 'PINDAH') return { ok: true };
  if (!(qty > 0)) return { ok: true };
  var key = _stripApos(String(rak || '').trim().toUpperCase());
  var saldoRak = 0;
  var sum = 0;
  (breakdown || []).forEach(function (rb) {
    var q = parseFloat(rb && rb.qty) || 0;
    sum += q;
    if (_stripApos(rb && rb.rak) === key) saldoRak = q;
  });
  var total = parseFloat(saldoTotal) || 0;
  var lengkap = Math.abs(sum - total) < 0.001; // rincian rak menutup saldo total?
  if (!lengkap && saldoRak <= 0) {
    return qty > total
      ? { ok: false, message: 'Stok tidak cukup. Saldo item: ' + fmtNum(total) + ' (lokasi rak item ini belum terekam)' }
      : { ok: true };
  }
  return qty > saldoRak
    ? { ok: false, message: 'Stok di rak ' + (key || '-') + ' tidak cukup. Saldo rak ini: ' + fmtNum(saldoRak) }
    : { ok: true };
}

/* Anomali qty (audit UX 2026-11 #8): dulu (qty>3*rata-rata)||(qty>maks) dari SEMUA transaksi
 * (masuk+keluar+pindah, bahkan 1 riwayat) sehingga hampir tiap qty yang sedikit lebih besar memicu
 * peringatan -> pengguna belajar mengabaikannya.
 * Sekarang: per jenis (PINDAH tidak dihitung), minimal 5 transaksi, dan anomali bila
 * qty > 3x rata-rata DAN > semua riwayat. */

/* rows: [{ q: qty, j: jenis }] -> { n, avg, median, max } atau null bila < 5 data yang relevan. */
function anomalyStats(rows, jenis) {
  var q = [];
  (rows || []).forEach(function (r) {
    var j = String((r && r.j) || '').toUpperCase();
    if (j === 'PINDAH') return;
    if (jenis && j && j !== jenis) return;
    var n = parseFloat(r && r.q);
    if (n > 0) q.push(n);
  });
  if (q.length < 5) return null;
  var sum = 0;
  q.forEach(function (x) { sum += x; });
  var s = q.slice().sort(function (a, b) { return a - b; });
  var mid = Math.floor(s.length / 2);
  return {
    n: q.length,
    avg: sum / q.length,
    median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2,
    max: s[s.length - 1]
  };
}

function isQtyAnomaly(qty, st) {
  return !!st && qty > 3 * st.avg && qty > st.max;
}

/* fmtNum (audit UX 2026-11 #12): format Indonesia untuk TAMPILAN saja (CLDR/ICU id-ID:
 * ribuan = titik, desimal = koma), mis. 12500 -> "12.500", 2.5 -> "2,5".
 * Nilai non-angka (teks, '-', '') dikembalikan apa adanya sehingga aman dibungkus di mana saja.
 * JANGAN dipakai untuk nilai yang dibaca ulang (input value, atribut data, payload):
 * "1.500" akan terbaca 1,5 oleh parseFloat. */
function fmtNum(v) {
  if (v === null || v === undefined) return '';
  var s = String(v).trim();
  if (!/^-?(\d+(\.\d+)?|\.\d+)$/.test(s)) return String(v);
  var x = Math.round(parseFloat(s) * 1000) / 1000;
  if (!isFinite(x)) return String(v);
  var neg = x < 0;
  x = Math.abs(x);
  var p = String(x).split('.');
  var ribuan = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + (p[1] ? ribuan + ',' + p[1] : ribuan);
}

/* ===== Surat Jalan AI: fuzzy matching kandidat master & konversi satuan ===== */
function sjStrSim(a, b) {
  a = String(a || '');
  b = String(b || '');
  if (!a || !b) return 0;
  if (a === b) return 100;
  var m = a.length, n = b.length, prev = new Array(n + 1), cur, i, j;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur = [i];
    for (j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return Math.round(100 * (1 - (prev[n] / Math.max(m, n))));
}

function sjMatchCandidates(it, rows, maxCount) {
  if (!it || !Array.isArray(rows) || !rows.length) return [];
  var limit = maxCount || 3;
  var qKode = String(it.kode || '').trim().toUpperCase();
  var qNama = String(it.nama || '').trim();
  var qSpec = String(it.spec || '').trim();
  var scored = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r || !r.id || _isArsip(r)) continue;
    var rId = String(r.id || '').trim().toUpperCase();
    var rNama = String(r.nama || '').trim();
    var rSpec = String(r.spec || '').trim();
    var idScore = qKode.length >= 3 ? sjStrSim(qKode, rId) : 0;
    var nameScore = 0;
    if (qNama && rNama) {
      var fwd = fuzzyScore(rNama, qNama, false);
      var rev = fuzzyScore(qNama, rNama, false);
      if (fwd >= 100 || rev >= 100) {
        var minL = Math.min(rNama.length, qNama.length);
        var maxL = Math.max(rNama.length, qNama.length, 1);
        nameScore = 90 + Math.round(10 * (minL / maxL));
      } else {
        nameScore = Math.max(fwd, rev * 0.9, sjStrSim(qNama.toLowerCase(), rNama.toLowerCase()) * 0.9);
      }
      if (qSpec && rSpec) {
        var sp = Math.max(fuzzyScore(rSpec, qSpec, false), sjStrSim(qSpec.toLowerCase(), rSpec.toLowerCase()));
        if (sp >= 75) nameScore = Math.min(100, nameScore + 6);
        else if (sp < 25) nameScore = Math.max(0, nameScore - 6);
      }
    }
    var pct = Math.min(100, Math.max(0, Math.round(Math.max(idScore, nameScore))));
    if (pct >= 45) {
      scored.push({ item: r, pct: pct, viaId: idScore >= nameScore && idScore >= 75 });
    }
  }
  scored.sort(function (a, b) {
    if (b.pct !== a.pct) return b.pct - a.pct;
    if (a.viaId !== b.viaId) return a.viaId ? -1 : 1;
    return String(a.item.id || '').localeCompare(String(b.item.id || ''));
  });
  return scored.slice(0, limit);
}

function sjCalcEffectiveQty(qtyRaw, factorRaw) {
  var q = parseQty(qtyRaw);
  if (!isFinite(q) || q <= 0) q = 1;
  var f = parseQty(factorRaw);
  if (!isFinite(f) || f <= 0) f = 1;
  return Math.round(q * f * 1000) / 1000;
}

