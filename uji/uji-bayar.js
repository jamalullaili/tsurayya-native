// Uji mandiri logika popup Bayar/Edit Bayar + kaki bon ATS-TSURAYYA.
// Memakai mesin asli src/lib/hitung.ts dan src/lib/bonKaki.ts (hasil
// compile) + replika rumus popup dari CrudPenjualan.tsx (grup total
// tampil, isian Jumlah masukEdit, daftar centang mode edit, simpan
// pecah, gerbang potongan pas).
// Cara jalan:
//   npx tsc src/lib/hitung.ts src/lib/format.ts src/lib/bonKaki.ts \
//     --outDir /tmp/ujibayar --module commonjs --target es2020 --skipLibCheck
//   cp uji/uji-bayar.js /tmp/ujibayar/uji.js && node /tmp/ujibayar/uji.js
const { buatAlokasi, sisaTrx, sisaDiluar, totalDiluar, kunciNama, namaInduk, kunciGrup } = require('./hitung.js');
const { buatBarisDiluar, cicilanDariBarisTampil, kakiBon, hargaBayarPangkat } = require('./bonKaki.js');

let gagal = 0;
const cek = (label, aktual, harap) => {
  const ok = aktual === harap;
  if (!ok) gagal++;
  console.log(`${ok ? 'LULUS' : 'GAGAL'}  ${label}: ${aktual}${ok ? '' : ' (harusnya ' + harap + ')'}`);
};
const rp = (n) => 'Rp ' + n.toLocaleString('id-ID');

const trx = (id, nama, hari, total, idLama, barang = 'Spa') => ({ id, pengecer: nama, barang_masuk_id: 'bm-' + barang, hari, total, id_lama: String(idLama), jenis: 'Lain', qty: 100, harga: total / 100 });
const pay = (id, nama, tgl, jumlah, niat, idLama, ekstra = {}) => ({ id, nama, kind: 'P', tgl, jumlah, niat, metode: 'Cash', potongan: false, target_ids: [], grup_id: null, id_lama: String(idLama), ...ekstra });

// --- Replika: total grup yang ditampilkan di riwayat (grupsTampil) ---
function totalTampil(rows, alokPenuh) {
  let total = rows.reduce((a, r) => a + (Number(r.jumlah) || 0), 0);
  // TU saldo se-grup pelunasan bukan uang tunai grup itu.
  if (rows.some((r) => r.niat === 'Lunas')) {
    for (const r of rows) if (r.niat === 'TU' && (Number(r.jumlah) || 0) > 0) total -= Number(r.jumlah) || 0;
  }
  for (const r of rows) {
    if (r.niat !== 'Lunas' || (r.target_ids ?? []).length !== 1) continue;
    const a = (r.kind === 'D' ? alokPenuh.diluar : alokPenuh.trx).get((r.target_ids ?? [])[0]);
    if (!a || a.lunasPayId !== r.id || !a.rincian.some((x) => x.jenis === 'TU')) continue;
    const teralokasi = a.rincian.filter((x) => x.payId === r.id && x.jenis === 'Lunas').reduce((s, x) => s + x.jumlah, 0);
    const j = Number(r.jumlah) || 0;
    if (teralokasi < j) total -= j - teralokasi;
  }
  return total;
}
// --- Replika: alokasi tanpa grup edit (alokasiTanpaGrupEdit) ---
// Pembayaran sesudah grup edit yang di data penuh tidak menyentuh
// transaksi grup itu untuk siklus berikutnya, jangan mengalir ke
// transaksi yang diedit (kasus P. Eman 21 Des).
function alokasiTanpaGrupEdit(rows, semua, nama) {
  const k = kunciGrup(nama);
  const alokPenuh = buatAlokasi(semua.pembayaran, semua.trx, semua.diluar);
  const idSet = new Set(rows.map((r) => r.id));
  const tglEdit = rows.reduce((a, p) => ((p.tgl ?? '') > a ? (p.tgl ?? '') : a), '');
  const itemGrup = new Set();
  for (const r of rows) {
    for (const id of r.target_ids ?? []) itemGrup.add(id);
    for (const id of alokPenuh.perBayar.get(r.id) ?? []) itemGrup.add(id);
  }
  return buatAlokasi(semua.pembayaran.filter((p) => {
    if (idSet.has(p.id)) return false;
    if (!tglEdit || kunciGrup(p.nama) !== k) return true;
    const sesudah = p.niat === 'TU' ? (p.tgl ?? '') >= tglEdit : (p.tgl ?? '') > tglEdit;
    if (!sesudah) return true;
    const sentuh = [...(alokPenuh.perBayar.get(p.id) ?? []), ...(p.target_ids ?? [])];
    return sentuh.some((id) => itemGrup.has(id));
  }), semua.trx, semua.diluar);
}
// --- Replika: isian Jumlah saat masukEdit (barisKonversi) ---
function jumlahEdit(rows, semua, nama) {
  const alokEdit = alokasiTanpaGrupEdit(rows, semua, nama ?? rows[0]?.nama);
  const adaLunas = rows.some((r) => r.niat === 'Lunas');
  const barisKonversi = (r) => {
    const tIds = r.target_ids ?? [];
    if (r.niat === 'TU') return adaLunas && (Number(r.jumlah) || 0) > 0;
    if (tIds.length !== 1) return false;
    const side = r.kind === 'D' ? 'D' : 'P';
    const a = (side === 'P' ? alokEdit.trx : alokEdit.diluar).get(tIds[0]);
    if (!a || a.status !== 'TU') return false;
    const sisa = side === 'P'
      ? (() => { const t = semua.trx.find((x) => x.id === tIds[0]); return t ? sisaTrx(t, alokEdit) : 1; })()
      : (() => { const x = semua.diluar.find((xx) => xx.id === tIds[0]); return x ? sisaDiluar(x, alokEdit) : 1; })();
    return sisa <= 0;
  };
  return rows.reduce((a, r) => (barisKonversi(r) ? a : a + (Number(r.jumlah) || 0)), 0);
}
// --- Replika: daftar centang mode edit (milik grup + sesiklus) ---
function daftarEdit(rows, semua) {
  const editIds = rows.map((r) => r.id);
  const idSet = new Set(editIds);
  const alokPenuh = buatAlokasi(semua.pembayaran, semua.trx, semua.diluar);
  const alok = buatAlokasi(semua.pembayaran.filter((p) => !idSet.has(p.id)), semua.trx, semua.diluar);
  const base = [];
  for (const t of semua.trx) {
    const a = alok.trx.get(t.id);
    if (!a || a.lunas) continue;
    const sisa = sisaTrx(t, alok);
    if (sisa <= 0 && a.status !== 'TU') continue;
    base.push({ key: 'P' + t.id, rid: t.id, side: 'P', sisa, total: Number(t.total) || 0, status: a.status });
  }
  const saldoIds = new Set(rows.some((r) => r.niat === 'Lunas')
    ? rows.filter((r) => r.niat === 'TU').map((r) => r.id) : []);
  const kunciGrup = new Set();
  for (const r of rows) for (const tId of r.target_ids ?? []) kunciGrup.add((r.kind === 'D' ? 'D' : 'P') + tId);
  const pindai = (peta, side) => peta.forEach((a, id) => {
    if (a.lunasPayId && idSet.has(a.lunasPayId)) kunciGrup.add(side + id);
    if (a.rincian.some((x) => idSet.has(x.payId) && !saldoIds.has(x.payId))) kunciGrup.add(side + id);
  });
  pindai(alokPenuh.trx, 'P'); pindai(alokPenuh.diluar, 'D');
  const adaKunci = new Set(base.map((i) => i.key));
  const milik = [];
  for (const key of kunciGrup) {
    if (adaKunci.has(key)) continue;
    const rid = key.slice(1);
    const t = semua.trx.find((x) => x.id === rid);
    const a = alok.trx.get(rid);
    if (!t || !a) continue;
    milik.push({ key, rid, side: 'P', sisa: sisaTrx(t, alok), total: Number(t.total) || 0, status: a.status });
  }
  const siklusGrup = new Set();
  for (const id of editIds) { if (saldoIds.has(id)) continue; for (const no of alokPenuh.siklusBayar.get(id) ?? []) siklusGrup.add(no); }
  const sesiklus = siklusGrup.size ? base.filter((i) => {
    const a = alokPenuh.trx.get(i.rid);
    return !!a && a.siklusNo != null && siklusGrup.has(a.siklusNo);
  }) : [];
  const gabung = [...milik, ...base.filter((i) => kunciGrup.has(i.key))];
  const tambahan = sesiklus.length ? sesiklus.filter((i) => !kunciGrup.has(i.key)) : (gabung.length ? [] : base);
  return [...gabung, ...tambahan];
}
// --- Replika: simpan pecah per transaksi (jalur split popup) ---
function simpanPecah(nama, tgl, terpilih, discMap, grupId, jumlahTunai) {
  const rows = terpilih.map((it, i) => {
    const d = discMap[it.key] || 0;
    const tuPenuh = it.sisa <= 0 && it.status === 'TU';
    const bayarItem = tuPenuh ? it.total - d : it.sisa - d;
    return pay(grupId + '-' + i, nama, tgl, bayarItem, 'Lunas', 900 + i, { potongan: d > 0, target_ids: [it.rid], grup_id: grupId });
  });
  // Aturan final tanpa saldo (Jamalul 17 Des 20:05): total potongan
  // harus PAS = selisih (gerbang discPas di bawah), jadi saldo
  // berikutnya selalu 0 pada simpanan baru; baris saldo positif
  // hanya warisan data lama. Penyeimbang negatif = potongan TU yang
  // menutup selisih, agar nominal tampil = uang tunai persis.
  const discTu = terpilih.filter((i) => i.sisa <= 0).reduce((a, i) => a + (discMap[i.key] || 0), 0);
  const discSisa = terpilih.filter((i) => i.sisa > 0).reduce((a, i) => a + (discMap[i.key] || 0), 0);
  const target = terpilih.reduce((a, i) => a + i.sisa, 0);
  const tunai = jumlahTunai ?? (target - discSisa);
  const selisih = Math.max(0, target - tunai);
  const penyeimbang = Math.min(discTu, Math.max(0, selisih - discSisa));
  const saldo = Math.max(0, discSisa + discTu - selisih);
  if (penyeimbang > 0) rows.push(pay(grupId + '-penyeimbang', nama, tgl, -penyeimbang, 'TU', 989, { grup_id: grupId }));
  if (saldo > 0) rows.push(pay(grupId + '-saldo', nama, tgl, saldo, 'TU', 990, { grup_id: grupId }));
  return rows;
}
// --- Replika: gerbang Simpan potongan (discPas CrudPenjualan) ---
// Total potongan (termasuk di transaksi tertutup TU) harus pas =
// selisih; kurang maupun lebih sama-sama Simpan mati, tidak ada saldo.
const discPas = (totalDisc, selisih) => totalDisc === selisih;

// --- Replika: nominal grup Pembayaran Bon (muatDataBon) ---
function totalBonGrup(rows, alokPenuh, semuaPembayaran) {
  const grupLunas = new Set(semuaPembayaran.filter((p) => p.niat === 'Lunas' && p.grup_id).map((p) => p.grup_id));
  let total = 0;
  for (const p of rows) {
    const saldoTu = p.niat === 'TU' && (Number(p.jumlah) || 0) > 0 && !!p.grup_id && grupLunas.has(p.grup_id);
    let tampil = saldoTu ? 0 : Number(p.jumlah) || 0;
    if (p.niat === 'Lunas' && (p.target_ids ?? []).length === 1) {
      const a = alokPenuh.trx.get((p.target_ids ?? [])[0]);
      if (a && a.lunasPayId === p.id && a.rincian.some((x) => x.jenis === 'TU')) {
        const teralokasi = a.rincian.filter((x) => x.payId === p.id && x.jenis === 'Lunas').reduce((s2, x) => s2 + x.jumlah, 0);
        if (teralokasi < tampil) tampil = teralokasi;
      }
    }
    total += tampil;
  }
  return total;
}

console.log('=== Skenario A: pola Haryanto (2 TU + pelunasan pecah, ada siklus baru) ===');
{
  const X = trx('x1', 'Haryanto', '2026-12-01', 1648000, 101, 'Rm');
  const Y = trx('y1', 'Haryanto', '2026-12-01', 5948000, 102, 'Spa');
  const W = trx('w1', 'Haryanto', '2026-12-07', 6240000, 103, 'Sp');
  const tu1 = pay('tu1', 'Haryanto', '2026-12-05', 2000000, 'TU', 201, { metode: 'Tf' });
  const tu2 = pay('tu2', 'Haryanto', '2026-12-05', 2000000, 'TU', 202, { metode: 'Tf' });
  const rowY = pay('gA-y', 'Haryanto', '2026-12-06', 3572000, 'Lunas', 301, { target_ids: ['y1'], grup_id: 'gA', potongan: true });
  const rowX = pay('gA-x', 'Haryanto', '2026-12-06', 1648000, 'Lunas', 302, { target_ids: ['x1'], grup_id: 'gA' });
  const semua = { pembayaran: [tu1, tu2, rowY, rowX], trx: [X, Y, W], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('X lunas', penuh.trx.get('x1').lunas, true);
  cek('X potongan', penuh.trx.get('x1').potongan, 0);
  cek('X ditutup grup pelunasan', penuh.trx.get('x1').lunasPayId, 'gA-x');
  cek('Y lunas', penuh.trx.get('y1').lunas, true);
  cek('Y potongan', penuh.trx.get('y1').potongan, 24000);
  cek('W siklus baru belum', penuh.trx.get('w1').status, 'Belum');
  const grup = [rowY, rowX];
  cek('Riwayat tampil = uang sebenarnya', totalTampil(grup, penuh), 3572000);
  cek('Isian Jumlah edit = uang sebenarnya', jumlahEdit(grup, semua), 3572000);
  const daftar = daftarEdit(grup, semua);
  cek('Daftar edit memuat X', daftar.some((i) => i.rid === 'x1'), true);
  cek('Daftar edit memuat Y', daftar.some((i) => i.rid === 'y1'), true);
  cek('Daftar edit TIDAK memuat W (siklus lain)', daftar.some((i) => i.rid === 'w1'), false);
  // Simpan ulang tanpa perubahan -> keadaan mesin harus sama.
  const terpilih = daftar.map((i) => ({ ...i, key: i.key }));
  const discMap = { Px1: 0, Py1: 24000 };
  const grupBaru = simpanPecah('Haryanto', '2026-12-06', terpilih, discMap, 'gA2');
  const penuh2 = buatAlokasi([tu1, tu2, ...grupBaru], [X, Y, W], []);
  cek('Simpan ulang: X tetap lunas', penuh2.trx.get('x1').lunas, true);
  cek('Simpan ulang: X potongan tetap', penuh2.trx.get('x1').potongan, 0);
  cek('Simpan ulang: Y tetap lunas', penuh2.trx.get('y1').lunas, true);
  cek('Simpan ulang: Y potongan tetap', penuh2.trx.get('y1').potongan, 24000);
  cek('Simpan ulang: W tetap belum', penuh2.trx.get('w1').status, 'Belum');
}

console.log('=== Skenario B: pola H. SK (sisa 9.625.000, bayar 9.600.000, disc 25.000) ===');
{
  const P1 = trx('p1', 'H. SK', '2026-12-02', 6000000, 111, 'Sp');
  const P2 = trx('p2', 'H. SK', '2026-12-03', 5625000, 112, 'Ori');
  const tu = pay('tuB', 'H. SK', '2026-12-04', 2000000, 'TU', 211);
  const tanpa = buatAlokasi([tu], [P1, P2], []);
  cek('Sisa sebenarnya total', sisaTrx(P1, tanpa) + sisaTrx(P2, tanpa), 9625000);
  const grup = simpanPecah('H. SK', '2026-12-06', [
    { key: 'Pp1', rid: 'p1', sisa: sisaTrx(P1, tanpa), total: P1.total, status: 'TU' },
    { key: 'Pp2', rid: 'p2', sisa: sisaTrx(P2, tanpa), total: P2.total, status: 'TU' },
  ], { Pp1: 0, Pp2: 25000 }, 'gB');
  const semua = { pembayaran: [tu, ...grup], trx: [P1, P2], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('P1 lunas', penuh.trx.get('p1').lunas, true);
  cek('P2 lunas', penuh.trx.get('p2').lunas, true);
  cek('P2 potongan', penuh.trx.get('p2').potongan, 25000);
  cek('Isian Jumlah edit', jumlahEdit(grup, semua), 9600000);
  cek('Riwayat tampil', totalTampil(grup, penuh), 9600000);
}

console.log('=== Skenario C: Lunas biasa tanpa TU ===');
{
  const T = trx('t1', 'Lipi', '2026-12-01', 3000000, 121, 'Ori');
  const row = pay('gC-0', 'Lipi', '2026-12-02', 3000000, 'Lunas', 311, { target_ids: ['t1'], grup_id: 'gC' });
  const semua = { pembayaran: [row], trx: [T], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('T lunas', penuh.trx.get('t1').lunas, true);
  cek('Isian Jumlah edit', jumlahEdit([row], semua), 3000000);
  cek('Riwayat tampil', totalTampil([row], penuh), 3000000);
  cek('Daftar edit memuat T', daftarEdit([row], semua).some((i) => i.rid === 't1'), true);
}

console.log('=== Skenario D: edit TU ===');
{
  const T = trx('t2', 'Haryanto', '2026-12-05', 10800000, 131, 'Spa');
  const tu = pay('tuD', 'Haryanto', '2026-12-05', 2000000, 'TU', 221, { metode: 'Tf' });
  const semua = { pembayaran: [tu], trx: [T], diluar: [] };
  cek('Isian Jumlah edit TU', jumlahEdit([tu], semua), 2000000);
  cek('Riwayat tampil TU', totalTampil([tu], buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), [])), 2000000);
}

console.log('=== Skenario E: Kontanan berdiri sendiri per transaksi ===');
{
  const K1 = trx('k1', 'Kontanan', '2026-12-05', 500000, 141, 'Ori');
  const K2 = trx('k2', 'Kontanan', '2026-12-05', 700000, 142, 'Rm');
  const tu = pay('tuE', 'Kontanan', '2026-12-05', 500000, 'TU', 231, { target_ids: ['k1'] });
  const penuh = buatAlokasi([tu], [K1, K2], []);
  cek('K1 tertutup TU ikatannya', penuh.trx.get('k1').status, 'TU');
  cek('K2 tidak ikut tertutup', penuh.trx.get('k2').status, 'Belum');
  cek('K2 sisa penuh', sisaTrx(K2, penuh), 700000);
}

// --- Replika: riwayat satu siklus (logika web) + perluasan ---
function riwayatGrup(semua, nama, fokus, perluasan) {
  const k = kunciNama(nama);
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), semua.diluar.slice());
  const entri = [];
  for (const t of semua.trx) {
    const a = penuh.trx.get(t.id);
    if (a) entri.push({ side: 'P', id: t.id, no: a.siklusNo, lunas: a.lunas });
  }
  let side = null, no = null;
  if (fokus) {
    const f = entri.find((e) => e.side === fokus.side && e.id === fokus.id);
    if (f && f.no != null) { side = f.side; no = f.no; }
  }
  if (no == null) {
    const terbuka = entri.find((e) => e.no != null && !e.lunas);
    const plh = terbuka ?? entri.filter((e) => e.no != null).sort((a, b) => (b.no ?? 0) - (a.no ?? 0))[0];
    if (plh) { side = plh.side; no = plh.no; }
  }
  if (side == null || no == null) return [];
  const idSiklus = new Set(entri.filter((e) => e.side === side && e.no === no).map((e) => e.id));
  const inti = new Set();
  for (const p of semua.pembayaran) {
    if (kunciNama(p.nama) !== k || p.kind !== side) continue;
    const nos = penuh.siklusBayar.get(p.id) ?? [];
    const ids = penuh.perBayar.get(p.id) ?? [];
    if (nos.includes(no) || ids.some((id) => idSiklus.has(id))) inti.add(p.grup_id ?? p.id);
  }
  if (perluasan) {
    // Graf riwayat terbaru (audit 21 Des): perluasan hanya pembayaran
    // sisi yang sama dan tidak sesudah tanggal inti terakhir, lewat
    // item yang disentuh pembayaran inti (perBayar + target_ids).
    const intiPays = semua.pembayaran.filter((p) => inti.has(p.grup_id ?? p.id));
    const tglInti = intiPays.reduce((a, p) => ((p.tgl ?? '') > a ? (p.tgl ?? '') : a), '');
    const itemSentuh = new Set();
    for (const p of intiPays) {
      for (const id of penuh.perBayar.get(p.id) ?? []) itemSentuh.add(id);
      for (const id of p.target_ids ?? []) itemSentuh.add(id);
    }
    for (const p of semua.pembayaran) {
      if (kunciNama(p.nama) !== k || p.kind !== side) continue;
      if (tglInti && (p.tgl ?? '') > tglInti) continue;
      const gk = p.grup_id ?? p.id;
      if (inti.has(gk)) continue;
      const ids = [...(penuh.perBayar.get(p.id) ?? []), ...(p.target_ids ?? [])];
      if (ids.some((id) => itemSentuh.has(id))) inti.add(gk);
    }
  }
  return [...inti];
}

console.log('=== Skenario F: data asli Haryanto (Asm+Spa, 2 TU, pelunasan pecah) ===');
{
  const Asm = trx('a1', 'Haryanto', '2026-12-01', 1624000, 101, 'Asm');
  const Spa = trx('s1', 'Haryanto', '2026-12-01', 4350000, 102, 'Spa');
  const tu1 = pay('tuF1', 'Haryanto', '2026-12-05', 2000000, 'TU', 201, { metode: 'Tf' });
  const tu2 = pay('tuF2', 'Haryanto', '2026-12-05', 2000000, 'TU', 202, { metode: 'Tf' });
  const rowSpa = pay('gF-s', 'Haryanto', '2026-12-06', 1974000, 'Lunas', 301, { target_ids: ['s1'], grup_id: 'gF' });
  const rowAsm = pay('gF-a', 'Haryanto', '2026-12-06', 1600000, 'Lunas', 302, { target_ids: ['a1'], grup_id: 'gF', potongan: true });
  const semua = { pembayaran: [tu1, tu2, rowAsm, rowSpa], trx: [Asm, Spa], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('Asm lunas', penuh.trx.get('a1').lunas, true);
  cek('Asm potongan (reklasifikasi TU)', penuh.trx.get('a1').potongan, 24000);
  cek('Spa lunas', penuh.trx.get('s1').lunas, true);
  const grup = [rowAsm, rowSpa];
  cek('Riwayat tampil grup', totalTampil(grup, penuh), 1974000);
  cek('Isian Jumlah edit grup', jumlahEdit(grup, semua), 1974000);
  const daftar = daftarEdit(grup, semua);
  cek('Daftar edit memuat Asm & Spa', daftar.some((i) => i.rid === 'a1') && daftar.some((i) => i.rid === 's1'), true);
  const rTanpa = riwayatGrup(semua, 'Haryanto', { side: 'P', id: 'a1' }, false);
  cek('Riwayat fokus Asm TANPA perluasan kehilangan TU2 (cacat lama)', rTanpa.includes('tuF2'), false);
  const rDengan = riwayatGrup(semua, 'Haryanto', { side: 'P', id: 'a1' }, true);
  cek('Riwayat fokus Asm memuat TU1', rDengan.includes('tuF1'), true);
  cek('Riwayat fokus Asm memuat TU2', rDengan.includes('tuF2'), true);
  cek('Riwayat fokus Asm memuat grup pelunasan', rDengan.includes('gF'), true);
  const rSpa = riwayatGrup(semua, 'Haryanto', { side: 'P', id: 's1' }, true);
  cek('Riwayat fokus Spa memuat kedua TU', rSpa.includes('tuF1') && rSpa.includes('tuF2'), true);
}


console.log('=== Skenario G: TU dibayar SEBELUM ada transaksi ===');
{
  const tu = pay('tuG', 'Budi', '2026-12-03', 3000000, 'TU', 401);
  const B1 = trx('b1', 'Budi', '2026-12-05', 2000000, 401, 'Ori');
  const semua = { pembayaran: [tu], trx: [B1], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('Transaksi tertutup saldo TU', penuh.trx.get('b1').status, 'TU');
  cek('Sisa transaksi', sisaTrx(B1, penuh), 0);
  const r = riwayatGrup(semua, 'Budi', { side: 'P', id: 'b1' }, true);
  cek('TU tampil di riwayat siklus itu', r.includes('tuG'), true);
}
console.log('=== Skenario H: TU setelah siklus lama lunas, sebelum transaksi baru ===');
{
  const C1 = trx('c1', 'Budi', '2026-12-01', 1000000, 411, 'Ori');
  const lun = pay('lunH', 'Budi', '2026-12-02', 1000000, 'Lunas', 411, { target_ids: ['c1'], grup_id: 'gH' });
  const tu = pay('tuH', 'Budi', '2026-12-10', 5000000, 'TU', 421);
  const C2 = trx('c2', 'Budi', '2026-12-12', 4000000, 412, 'Rm');
  const semua = { pembayaran: [lun, tu], trx: [C1, C2], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('Transaksi baru tertutup TU', penuh.trx.get('c2').status, 'TU');
  const rBaru = riwayatGrup(semua, 'Budi', { side: 'P', id: 'c2' }, true);
  cek('TU tampil di riwayat transaksi baru', rBaru.includes('tuH'), true);
  const rLama = riwayatGrup(semua, 'Budi', { side: 'P', id: 'c1' }, true);
  cek('TU tidak nyasar ke riwayat siklus lama', rLama.includes('tuH'), false);
}

console.log('=== Skenario I: Diluar (edit bayar sisi D) ===');
{
  const D1 = { id: 'd1', nama: 'Sari', hari: '2026-12-02', mode: 'rincian', nominal: 0, items: [{ nama: 'Ori', berat: 100, harga: 20000 }], id_lama: '501' };
  const tuD = { id: 'tuI', nama: 'Sari', kind: 'D', tgl: '2026-12-03', jumlah: 500000, niat: 'TU', metode: 'Cash', potongan: false, target_ids: [], grup_id: null, id_lama: '511' };
  const rowD = { id: 'gI-0', nama: 'Sari', kind: 'D', tgl: '2026-12-04', jumlah: 1500000, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: ['d1'], grup_id: 'gI', id_lama: '521' };
  const semua = { pembayaran: [tuD, rowD], trx: [], diluar: [D1] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), [], semua.diluar.slice());
  cek('Diluar lunas', penuh.diluar.get('d1').lunas, true);
  cek('Diluar penutupnya grup itu', penuh.diluar.get('d1').lunasPayId, 'gI-0');
  cek('Isian Jumlah edit Diluar', jumlahEdit([rowD], semua), 1500000);
  cek('Riwayat tampil Diluar', totalTampil([rowD], penuh), 1500000);
  cek('Sisa Diluar setelah TU saja', sisaDiluar(D1, buatAlokasi([tuD], [], [D1])), 1500000);
}
console.log('=== Skenario J: satu grup lintas sisi P + D ===');
{
  const T = trx('tj', 'Rudi', '2026-12-02', 2000000, 601, 'Ori');
  const D2 = { id: 'd2', nama: 'Rudi', hari: '2026-12-02', mode: 'rincian', nominal: 0, items: [{ nama: 'Rm', berat: 50, harga: 20000 }], id_lama: '602' };
  const rowP = pay('gJ-p', 'Rudi', '2026-12-03', 2000000, 'Lunas', 611, { target_ids: ['tj'], grup_id: 'gJ' });
  const rowDl = { id: 'gJ-d', nama: 'Rudi', kind: 'D', tgl: '2026-12-03', jumlah: 1000000, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: ['d2'], grup_id: 'gJ', id_lama: '612' };
  const semua = { pembayaran: [rowP, rowDl], trx: [T], diluar: [D2] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), semua.diluar.slice());
  cek('Trx lunas', penuh.trx.get('tj').lunas, true);
  cek('Diluar lunas', penuh.diluar.get('d2').lunas, true);
  cek('Riwayat tampil grup gabungan', totalTampil([rowP, rowDl], penuh), 3000000);
  cek('Isian Jumlah edit grup gabungan', jumlahEdit([rowP, rowDl], semua), 3000000);
}
console.log('=== Skenario K: hapus grup pelunasan -> tagihan terbuka lagi ===');
{
  const T = trx('tk', 'Rudi', '2026-12-02', 2000000, 621, 'Ori');
  const tu = pay('tuK', 'Rudi', '2026-12-03', 500000, 'TU', 631);
  const row = pay('gK-0', 'Rudi', '2026-12-04', 1500000, 'Lunas', 641, { target_ids: ['tk'], grup_id: 'gK' });
  const sebelum = buatAlokasi([tu, row], [T], []);
  cek('Sebelum hapus: lunas', sebelum.trx.get('tk').lunas, true);
  const sesudah = buatAlokasi([tu], [T], []);
  cek('Sesudah hapus: belum lunas', sesudah.trx.get('tk').lunas, false);
  cek('Sesudah hapus: status TU lagi', sesudah.trx.get('tk').status, 'TU');
  cek('Sesudah hapus: sisa kembali', sisaTrx(T, sesudah), 1500000);
}
console.log('=== Skenario L: sisa saldo TU mengalir ke transaksi berikutnya ===');
{
  const A = trx('la', 'Budi', '2026-12-01', 3000000, 651, 'Ori');
  const B = trx('lb', 'Budi', '2026-12-03', 4000000, 652, 'Rm');
  const tu = pay('tuL', 'Budi', '2026-12-01', 5000000, 'TU', 661);
  const semua = { pembayaran: [tu], trx: [A, B], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('A tertutup TU penuh', sisaTrx(A, penuh), 0);
  cek('B sisa setelah saldo TU', sisaTrx(B, penuh), 2000000);
  const r = riwayatGrup(semua, 'Budi', { side: 'P', id: 'lb' }, true);
  cek('TU tampil di riwayat B', r.includes('tuL'), true);
}
console.log('=== Skenario M: statusBayar (aturan tombol Simpan) ===');
{
  const sb = (jenis, j, target, ada, pot) => {
    if (jenis !== 'Lunas') {
      if (j <= 0) return { teks: '-', ok: false };
      if (target <= 0) return { teks: 'Tidak ada tagihan', ok: false };
      if (j > target) return { teks: 'Melebihi sisa', ok: false };
      return { teks: 'TU', ok: true };
    }
    const selisih = target - j;
    if (!ada) return { teks: 'Pilih transaksi', ok: false };
    if (target === 0 && j === 0) return { teks: 'Lunas', ok: true };
    if (j <= 0) return { teks: 'Kurang', ok: false };
    if (j > target) return { teks: 'Melebihi sisa', ok: false };
    if (selisih === 0) return { teks: 'Lunas', ok: true };
    return { teks: 'Kurang', ok: false, selisih };
  };
  cek('TU jumlah 0 mati', sb('TU', 0, 100000, true, false).ok, false);
  cek('TU melebihi sisa mati', sb('TU', 200000, 100000, true, false).ok, false);
  cek('TU pas hidup', sb('TU', 100000, 100000, true, false).ok, true);
  cek('Lunas tanpa centang mati', sb('Lunas', 100000, 100000, false, false).teks, 'Pilih transaksi');
  cek('Lunas target 0 jumlah 0 hidup', sb('Lunas', 0, 0, true, false).ok, true);
  cek('Lunas melebihi mati', sb('Lunas', 200000, 100000, true, false).ok, false);
  cek('Lunas pas hidup', sb('Lunas', 100000, 100000, true, false).ok, true);
  cek('Lunas kurang membawa selisih', sb('Lunas', 75000, 100000, true, false).selisih, 25000);
}
console.log('=== Skenario N: edit TU -> transaksinya muncul untuk diganti Lunas ===');
{
  const T = trx('tn', 'Budi', '2026-12-02', 3000000, 671, 'Ori');
  const tu = pay('tuN', 'Budi', '2026-12-03', 3000000, 'TU', 681);
  const semua = { pembayaran: [tu], trx: [T], diluar: [] };
  const daftar = daftarEdit([tu], semua);
  cek('Daftar edit TU memuat transaksinya', daftar.some((i) => i.rid === 'tn'), true);
  cek('Isian Jumlah edit TU', jumlahEdit([tu], semua), 3000000);
}
console.log('=== Skenario O: potongan dipasang di transaksi tertutup TU (H. SK 16 Des) ===');
{
  // Ori 5.520.000 tertutup TU penuh, lalu pelunasan memasang potongan
  // 20.000 di transaksi itu: baris pelunasan menyimpan 5.500.000
  // (total - potongan), tetapi uang tunai hari pelunasan = 0 untuk
  // baris ini. Tampilan Pembayaran Bon & riwayat harus memakai uang
  // sebenarnya (porsi teralokasi), bukan jumlah mentah barisnya.
  const T = trx('to', 'H. SK', '2026-12-09', 5520000, 691, 'Ori');
  const tu = pay('tuO', 'H. SK', '2026-12-13', 5520000, 'TU', 701);
  const row = pay('gO-0', 'H. SK', '2026-12-16', 5500000, 'Lunas', 711, { target_ids: ['to'], grup_id: 'gO', potongan: true });
  const alok = buatAlokasi([tu, row], [T], []);
  const a = alok.trx.get('to');
  cek('O lunas', a.lunas, true);
  cek('O jumlah bayar tampil', a.jumlah, 5500000);
  cek('O potongan', a.potongan, 20000);
  const teralokasi = a.rincian.filter((x) => x.payId === 'gO-0' && x.jenis === 'Lunas')
    .reduce((s2, x) => s2 + x.jumlah, 0);
  cek('O uang sebenarnya baris pelunasan', teralokasi, 0);
}
console.log('=== Skenario P: potongan di transaksi tertutup TU, tanpa saldo (final 17 Des 20:05) ===');
{
  // A 1.000.000 tertutup TU penuh, B 500.000 bersisa, C 300.000
  // transaksi berikutnya. Potongan 20.000 di A: Isi sisa menghitung
  // potongan TU itu, jadi Jumlah pas = 480.000, potongan menempel
  // di A, uang tunai tersimpan persis, C TIDAK dapat saldo apa pun.
  const A = trx('pa', 'H. SK', '2026-12-10', 1000000, 801, 'Ori');
  const B = trx('pb', 'H. SK', '2026-12-11', 500000, 802, 'Spa');
  const C = trx('pc', 'H. SK', '2026-12-15', 300000, 803, 'Sp');
  const tu = pay('tuP', 'H. SK', '2026-12-12', 1000000, 'TU', 811);
  const terpilih = [
    { key: 'Ppa', rid: 'pa', side: 'P', sisa: 0, total: 1000000, status: 'TU' },
    { key: 'Ppb', rid: 'pb', side: 'P', sisa: 500000, total: 500000, status: 'Belum' },
  ];
  cek('P potongan 20rb selisih 0: Simpan mati', discPas(20000, 0), false);
  cek('P potongan 20rb selisih 20rb: pas', discPas(20000, 20000), true);
  const grup = simpanPecah('H. SK', '2026-12-16', terpilih, { Ppa: 20000, Ppb: 0 }, 'gP', 480000);
  cek('P tidak ada baris saldo positif', grup.some((r) => r.niat === 'TU' && r.jumlah > 0), false);
  const semua = { pembayaran: [tu, ...grup], trx: [A, B, C], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('P A lunas', penuh.trx.get('pa').lunas, true);
  cek('P potongan menempel di A', penuh.trx.get('pa').potongan, 20000);
  cek('P B lunas', penuh.trx.get('pb').lunas, true);
  cek('P potongan TIDAK pindah ke B', penuh.trx.get('pb').potongan, 0);
  cek('P C utuh tanpa saldo', sisaTrx(C, penuh), 300000);
  cek('P C status Belum (bukan TU)', penuh.trx.get('pc').status, 'Belum');
  cek('P riwayat tampil = uang tunai persis', totalTampil(grup, penuh), 480000);
  cek('P isian Jumlah edit = uang tunai persis', jumlahEdit(grup, semua), 480000);
  const daftar = daftarEdit(grup, semua);
  cek('P daftar edit memuat A', daftar.some((i) => i.rid === 'pa'), true);
  cek('P daftar edit memuat B', daftar.some((i) => i.rid === 'pb'), true);
  cek('P daftar edit TIDAK menyeret C', daftar.some((i) => i.rid === 'pc'), false);
  const sesudahHapus = buatAlokasi([tu], [A, B, C], []);
  cek('P hapus grup: C sisa utuh lagi', sisaTrx(C, sesudahHapus), 300000);
  cek('P hapus grup: B sisa kembali', sisaTrx(B, sesudahHapus), 500000);
  // Campuran: potongan A 20.000 + potongan B 10.000, Jumlah 470.000.
  const grup2 = simpanPecah('H. SK', '2026-12-16', terpilih, { Ppa: 20000, Ppb: 10000 }, 'gP2', 470000);
  const semua2 = { pembayaran: [tu, ...grup2], trx: [A, B, C], diluar: [] };
  const penuh2 = buatAlokasi(semua2.pembayaran.slice(), semua2.trx.slice(), []);
  cek('P2 potongan B tetap di B', penuh2.trx.get('pb').potongan, 10000);
  cek('P2 riwayat tampil = 470.000', totalTampil(grup2, penuh2), 470000);
  cek('P2 isian Jumlah edit = 470.000', jumlahEdit(grup2, semua2), 470000);
  cek('P2 C utuh tanpa saldo', sisaTrx(C, penuh2), 300000);
}
console.log('=== Skenario Q: potongan TU pas selisih, tidak dobel (H. SK 17 Des 12:42) ===');
{
  // Contoh persis Jamalul: sisa lunas 5.636.000, bayar 5.600.000,
  // potongan 36.000 ditaruh di transaksi tertutup TU. Harus langsung
  // pas, tidak minta potongan lagi, nominal tampil 5.600.000.
  const A = trx('qa', 'H. SK', '2026-12-09', 10000000, 1001, 'Ori');
  const B = trx('qb', 'H. SK', '2026-12-11', 5636000, 1002, 'Spa');
  const C = trx('qc', 'H. SK', '2026-12-15', 300000, 1003, 'Sp');
  const tu = pay('tuQ', 'H. SK', '2026-12-13', 10000000, 'TU', 1011);
  const terpilih = [
    { key: 'Pqa', rid: 'qa', sisa: 0, total: 10000000, status: 'TU' },
    { key: 'Pqb', rid: 'qb', sisa: 5636000, total: 5636000, status: 'Belum' },
  ];
  const grup = simpanPecah('H. SK', '2026-12-16', terpilih, { Pqa: 36000, Pqb: 0 }, 'gQ', 5600000);
  const semua = { pembayaran: [tu, ...grup], trx: [A, B, C], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('Q A lunas', penuh.trx.get('qa').lunas, true);
  cek('Q potongan menempel di A', penuh.trx.get('qa').potongan, 36000);
  cek('Q B lunas tanpa potongan', penuh.trx.get('qb').potongan, 0);
  cek('Q C tidak dapat saldo (pas)', sisaTrx(C, penuh), 300000);
  cek('Q riwayat tampil = 5.600.000', totalTampil(grup, penuh), 5600000);
  cek('Q Pembayaran Bon = 5.600.000', totalBonGrup(grup, penuh, semua.pembayaran), 5600000);
  cek('Q isian Jumlah edit = 5.600.000', jumlahEdit(grup, semua), 5600000);
  const daftar = daftarEdit(grup, semua);
  cek('Q daftar edit tidak menyeret C', daftar.some((i) => i.rid === 'qc'), false);
  // Kelebihan/kekurangan potongan: Simpan mati, tidak ada saldo
  // (aturan final Jamalul 17 Des 20:05, menggantikan Q2/Q3 lama).
  cek('Q2 potongan 50rb > selisih 36rb: Simpan mati', discPas(50000, 36000), false);
  cek('Q3 potongan 60rb > selisih 36rb: Simpan mati', discPas(60000, 36000), false);
  cek('Q4 potongan 20rb < selisih 36rb: Simpan mati', discPas(20000, 36000), false);
  cek('Q5 potongan pas selisih: hidup', discPas(36000, 36000), true);
  // Hapus grup: semua kembali seperti sebelum pelunasan.
  const sesudahHapus = buatAlokasi([tu], [A, B, C], []);
  cek('Q hapus grup: B sisa kembali', sisaTrx(B, sesudahHapus), 5636000);
  cek('Q hapus grup: C utuh', sisaTrx(C, sesudahHapus), 300000);
}
console.log('=== Skenario R: satu bon format kurung (Jamalul 18 Des sore) ===');
{
  cek('R1 Klowor (Hj. Nani) induk Hj. Nani', namaInduk('Klowor (Hj. Nani)'), 'Hj. Nani');
  cek('R2 Tibi (hj.nani) satu bon', kunciGrup('Tibi (hj.nani)') === kunciGrup('HJ NANI'), true);
  cek('R3 B. Mar / P. De nama sendiri', namaInduk('B. Mar / P. De'), 'B. Mar / P. De');
  cek('R4 tanpa kurung nama sendiri', namaInduk('Hj. Nani'), 'Hj. Nani');
  const K1 = trx('rk1', 'Klowor (Hj. Nani)', '2026-12-10', 1000000, 1101, 'Ori');
  const K2 = trx('rk2', 'Tibi (Hj. Nani)', '2026-12-10', 2000000, 1102, 'Rm');
  const tuR = pay('tuR', 'Hj. Nani', '2026-12-11', 3000000, 'TU', 1111);
  const penuhR = buatAlokasi([tuR], [K1, K2], []);
  cek('R5 TU bos menutup anak buah Klowor', sisaTrx(K1, penuhR), 0);
  cek('R6 TU bos menutup anak buah Tibi', sisaTrx(K2, penuhR), 0);
}
console.log('=== Skenario S: graf riwayat tidak menyeret sisi lain / pembayaran sesudahnya ===');
{
  const A = trx('sa', 'Haryanto', '2026-12-01', 1624000, 1201, 'Asm');
  const tu1 = pay('tuS1', 'Haryanto', '2026-12-05', 1000000, 'TU', 1211, { metode: 'Tf' });
  const rowA = pay('gS-a', 'Haryanto', '2026-12-06', 624000, 'Lunas', 1221, { target_ids: ['sa'], grup_id: 'gS' });
  const sesudah = pay('tuS2', 'Haryanto', '2026-12-20', 500000, 'TU', 1231, { target_ids: ['sa'] });
  const sisiD = { id: 'gS-d', nama: 'Haryanto', kind: 'D', tgl: '2026-12-05', jumlah: 700000, niat: 'TU', metode: 'Cash', potongan: false, target_ids: ['sa'], grup_id: 'gSD', id_lama: '1241' };
  const semua = { pembayaran: [tu1, rowA, sesudah, sisiD], trx: [A], diluar: [] };
  const r = riwayatGrup(semua, 'Haryanto', { side: 'P', id: 'sa' }, true);
  cek('S riwayat memuat TU siklus', r.includes('tuS1'), true);
  cek('S riwayat memuat pelunasan', r.includes('gS'), true);
  cek('S pembayaran sesudah pelunasan tidak masuk', r.includes('tuS2'), false);
  cek('S pembayaran sisi Diluar tidak masuk', r.includes('gS-d') || r.includes('gSD'), false);
}
console.log('=== Skenario T: editor Diluar banyak item (audit 21 Des temuan 6) ===');
{
  // Diluar 6jt + 4jt, lunas bayar 9,9jt potongan 100rb. Mengeluarkan
  // satu sub-baris: cicilan + potongan ikut sebanding bagian tampil.
  const D = { id: 'td1', nama: 'Sari', hari: '2026-12-02', mode: 'rincian', nominal: 0,
    items: [{ nama: 'Ori', berat: 100, harga: 60000 }, { nama: 'Rm', berat: 100, harga: 40000 }], id_lama: '1301' };
  const rowD = { id: 'gT-0', nama: 'Sari', kind: 'D', tgl: '2026-12-04', jumlah: 9900000, niat: 'Lunas', metode: 'Cash', potongan: true, target_ids: ['td1'], grup_id: 'gT', id_lama: '1311' };
  const alok = buatAlokasi([rowD], [], [D]);
  cek('T Diluar lunas', alok.diluar.get('td1').lunas, true);
  cek('T potongan item', alok.diluar.get('td1').potongan, 100000);
  const rows = buatBarisDiluar(D, alok.diluar.get('td1').potongan, '');
  cek('T dua sub-baris berkunci item sama', rows.every((r) => r.kunciItem === 'D:td1'), true);
  cek('T potongan terbagi 60/40', rows[0].potongan + '/' + rows[1].potongan, '60000/40000');
  const kaki = (tampil) => kakiBon(tampil, cicilanDariBarisTampil(rows, tampil, alok, [rowD]));
  const tanpa4 = kaki([rows[0]]);
  cek('T keluar item 4jt: LUNAS 5,94jt', tanpa4.find((f) => f.l === 'LUNAS')?.v, '5.940.000');
  cek('T keluar item 4jt: POTONGAN 60rb', tanpa4.find((f) => f.l === 'POTONGAN')?.v, '- 60.000');
  const tanpa6 = kaki([rows[1]]);
  cek('T keluar item pertama: LUNAS 3,96jt', tanpa6.find((f) => f.l === 'LUNAS')?.v, '3.960.000');
  cek('T keluar item pertama: POTONGAN 40rb', tanpa6.find((f) => f.l === 'POTONGAN')?.v, '- 40.000');
  const utuh = kaki(rows);
  cek('T utuh: JUMLAH asli 10jt', utuh.find((f) => f.l === 'JUMLAH')?.v, '10.000.000');
  cek('T utuh: LUNAS 9,9jt', utuh.find((f) => f.l === 'LUNAS')?.v, '9.900.000');
  cek('T utuh: satu cicilan disembunyikan', utuh.some((f) => f.l.startsWith('CASH')), false);
}
console.log('=== Skenario U: kaki bon aturan final ===');
{
  const baris = (total, potongan = 0) => ({ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: total / 100, potongan, kunciItem: 'P:x' + total });
  // H. SK: JUMLAH 21.636.000, TU 10jt + TU 6jt tanggal sama, Cash
  // 5.616.000, potongan 20.000 -> baris TU tampil walau satu grup.
  const hsk = kakiBon([baris(10000000), baris(11636000, 20000)], [
    { tgl: '2026-12-13', metode: 'Cash', jumlah: 10000000, jenis: 'TU' },
    { tgl: '2026-12-13', metode: 'Cash', jumlah: 6000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 5616000, jenis: 'Lunas' },
  ]);
  cek('U JUMLAH asli', hsk.find((f) => f.l === 'JUMLAH')?.v, '21.636.000');
  cek('U dua TU tanggal sama tetap tampil', hsk.find((f) => f.l.startsWith('TU-'))?.v, '- 16.000.000');
  cek('U CASH tampil', hsk.find((f) => f.l.startsWith('CASH-'))?.v, '- 5.616.000');
  cek('U LUNAS hijau dilingkari', hsk.find((f) => f.l === 'LUNAS')?.v + '/' + hsk.find((f) => f.l === 'LUNAS')?.lingkaran, '21.616.000/true');
  cek('U POTONGAN = JUMLAH - LUNAS', hsk.find((f) => f.l === 'POTONGAN')?.v, '- 20.000');
  // Satu transaksi satu cicilan lunas: tanpa JUMLAH, cicilan sembunyi.
  const satu = kakiBon([baris(10000000, 100000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 9900000, jenis: 'Lunas' }]);
  cek('U satu transaksi tanpa JUMLAH', satu.some((f) => f.l === 'JUMLAH'), false);
  cek('U satu cicilan lunas disembunyikan', satu.some((f) => f.l.startsWith('CASH')), false);
  cek('U satu transaksi LUNAS', satu.find((f) => f.l === 'LUNAS')?.v, '9.900.000');
  // Tukar + satu cicilan: Cash tetap tampil, LUNAS = Cash + tukar.
  const tukar = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 6000000, jenis: 'Lunas' }],
    [{ desk: 'Spa', qty: 100, harga: 40000, hari: '2026-12-16' }]);
  cek('U tukar: CASH tampil', tukar.find((f) => f.l.startsWith('CASH-'))?.v, '- 6.000.000');
  cek('U tukar: JUMLAH centengan', tukar.filter((f) => f.l === 'JUMLAH').map((f) => f.v).join(','), '4.000.000');
  cek('U tukar: LUNAS Cash+tukar', tukar.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
  // Sudah lunas Cash 10jt lalu tambah tukar 4jt: SISA minus merah.
  const lebihTukar = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 10000000, jenis: 'Lunas' }],
    [{ desk: 'Spa', qty: 100, harga: 40000, hari: '2026-12-16' }]);
  cek('U lunas+tukar: SISA -4jt', lebihTukar.find((f) => f.l === 'SISA')?.v, '-4.000.000');
  cek('U lunas+tukar: SISA merah', lebihTukar.find((f) => f.l === 'SISA')?.warna, '#be123c');
  cek('U lunas+tukar: CASH tampil sebagai penjelasan', lebihTukar.some((f) => f.l.startsWith('CASH-')), true);
  // Kelebihan bayar: SISA minus + cicilan tampil, bukan LUNAS.
  const lebih = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 11000000, jenis: 'Lunas' }]);
  cek('U kelebihan: SISA -1jt', lebih.find((f) => f.l === 'SISA')?.v, '-1.000.000');
  cek('U kelebihan: tanpa LUNAS', lebih.some((f) => f.l === 'LUNAS'), false);
  cek('U kelebihan: CASH tampil', lebih.some((f) => f.l.startsWith('CASH-')), true);
  // Tertutup TU penuh bukan lunas.
  const tuPenuh = kakiBon([baris(10000000)], [{ tgl: '2026-12-13', metode: 'Cash', jumlah: 10000000, jenis: 'TU' }]);
  cek('U TU penuh: SISA 0', tuPenuh.find((f) => f.l === 'SISA')?.v, '0');
  cek('U TU penuh: tanpa LUNAS', tuPenuh.some((f) => f.l === 'LUNAS'), false);
  // Harga bayar pangkat campuran (Nasikin 80 x 69.000 potongan 90.000).
  cek('U pangkat Nasikin 68', hargaBayarPangkat({ tgl: '', desk: '', qty: 80, harga: 69000, potongan: 90000, potonganPerBaris: true }), '68');
  cek('U pangkat potongan kecil tidak ditandai', hargaBayarPangkat({ tgl: '', desk: '', qty: 80, harga: 69000, potongan: 10000, potonganPerBaris: true }), undefined);
}
console.log('=== Skenario V: Edit Bayar, TU siklus berikutnya tidak mengalir (P. Eman 21 Des) ===');
{
  // 5-6 Des dilunasi 9 Des 29.740.000 (potongan 26.000); TU 14 Des
  // 10.000.000 untuk transaksi 7 Des. Edit pelunasan 9 Des: daftar
  // centang tidak boleh "tertutup TU" dan Jumlah tetap 29.740.000.
  const A = trx('va', 'P. Eman Impres', '2026-12-05', 5840000, 1401);
  const B = trx('vb', 'P. Eman Impres', '2026-12-06', 21760000, 1402);
  const C = trx('vc', 'P. Eman Impres', '2026-12-06', 2166000, 1403);
  const D = trx('vd', 'P. Eman Impres', '2026-12-07', 10880000, 1404);
  const E = trx('ve', 'P. Eman Impres', '2026-12-07', 7800000, 1405);
  const grup = [
    pay('vp1', 'P. Eman Impres', '2026-12-09', 5840000, 'Lunas', 1411, { target_ids: ['va'], grup_id: 'vg1' }),
    pay('vp2', 'P. Eman Impres', '2026-12-09', 21750000, 'Lunas', 1412, { potongan: true, target_ids: ['vb'], grup_id: 'vg1' }),
    pay('vp3', 'P. Eman Impres', '2026-12-09', 2150000, 'Lunas', 1413, { potongan: true, target_ids: ['vc'], grup_id: 'vg1' }),
  ];
  const tu = pay('vtu', 'P. Eman Impres', '2026-12-14', 10000000, 'TU', 1414, { grup_id: 'vg2' });
  const lunas16 = pay('vp4', 'P. Eman Impres', '2026-12-16', 8650000, 'Lunas', 1415, { potongan: true, target_ids: ['vd'], grup_id: 'vg3' });
  const semua = { pembayaran: [...grup, tu, lunas16], trx: [A, B, C, D, E], diluar: [] };
  const alokEdit = alokasiTanpaGrupEdit(grup, semua, 'P. Eman Impres');
  cek('V transaksi 5 Des tidak tertutup TU', alokEdit.trx.get('va').status, 'Belum');
  cek('V sisa 5 Des utuh', sisaTrx(A, alokEdit), 5840000);
  cek('V sisa 6 Des utuh', sisaTrx(B, alokEdit) + sisaTrx(C, alokEdit), 23926000);
  cek('V Jumlah isian Edit Bayar', jumlahEdit(grup, semua), 29740000);
  // TU tanggal sama sesudah pelunasan, untuk siklus berikutnya.
  const tuSama = pay('vtu2', 'P. Eman Impres', '2026-12-09', 10000000, 'TU', 1416, { grup_id: 'vg4' });
  const semuaSama = { pembayaran: [...grup, tuSama], trx: [A, B, C, D, E], diluar: [] };
  cek('V TU tanggal sama tidak mengalir', sisaTrx(A, alokasiTanpaGrupEdit(grup, semuaSama, 'P. Eman Impres')), 5840000);
  cek('V Jumlah TU tanggal sama', jumlahEdit(grup, semuaSama), 29740000);
  // TU sah sebelum pelunasan yang menutup transaksi itu tetap dihitung:
  // A tertutup TU penuh, pelunasannya baris konversi, Jumlah uang saja.
  const tuSah = pay('vtu3', 'P. Eman Impres', '2026-12-08', 5840000, 'TU', 1417, { grup_id: 'vg5' });
  const semuaSah = { pembayaran: [tuSah, ...grup], trx: [A, B, C], diluar: [] };
  cek('V TU sah tetap tertutup TU', alokasiTanpaGrupEdit(grup, semuaSah, 'P. Eman Impres').trx.get('va').status, 'TU');
  cek('V Jumlah dengan TU sah = uang tunai', jumlahEdit(grup, semuaSah), 23900000);
}
console.log(gagal ? `\nHASIL: ${gagal} GAGAL` : '\nHASIL: SEMUA LULUS');
process.exit(gagal ? 1 : 0);

