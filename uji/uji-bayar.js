// Uji mandiri logika popup Bayar/Edit Bayar + kaki bon ATS-TSURAYYA.
// Memakai mesin asli src/lib/hitung.ts dan src/lib/bonKaki.ts (hasil
// compile) + replika rumus popup dari CrudPenjualan.tsx (grup total
// tampil, isian Jumlah masukEdit, daftar centang mode edit, simpan
// pecah, gerbang potongan pas).
// Cara jalan:
//   npx tsc src/lib/hitung.ts src/lib/format.ts src/lib/bonKaki.ts \
//     --outDir /tmp/ujibayar --module commonjs --target es2020 --skipLibCheck
//   cp uji/uji-bayar.js /tmp/ujibayar/uji.js && node /tmp/ujibayar/uji.js
const { barisHidup, buatAlokasi, sisaTrx, sisaDiluar, totalDiluar, kunciNama, namaInduk, kunciGrup, kunciItemGrup, discGrup, pembayaranTanpaGrupEdit, riwayatGrupIds, kunciTerbuka, batasTanggalBayar, idSaldoTuGrup, warnaPengirim, PALET_PENGIRIM } = require('./hitung.js');
const { buatBarisDiluar, cicilanBonDariPembayaran, cicilanDariBarisTampil, idBarisUangPembayaran, kakiBon, hargaBayarPangkat, tandaHargaBayar, jumlahBayarBaris, nilaiTampilBelumBayar, potonganGrupPembayaran, potonganTampilKaki, uangTunaiBarisLunas } = require('./bonKaki.js');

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
  const alokPenuh = buatAlokasi(semua.pembayaran, semua.trx, semua.diluar);
  return buatAlokasi(
    pembayaranTanpaGrupEdit(semua.pembayaran, rows, alokPenuh, kunciGrup(nama ?? rows[0]?.nama)),
    semua.trx, semua.diluar);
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
  const alok = alokasiTanpaGrupEdit(rows, semua, rows[0]?.nama);
  const base = [];
  for (const t of semua.trx) {
    const a = alok.trx.get(t.id);
    if (!a || a.lunas) continue;
    const sisa = sisaTrx(t, alok);
    if (sisa <= 0 && a.status !== 'TU') continue;
    base.push({ key: 'P' + t.id, rid: t.id, side: 'P', sisa, total: Number(t.total) || 0, status: a.status });
  }
  const saldoIds = idSaldoTuGrup(rows);
  const kunciGrup = kunciItemGrup(rows, alokPenuh);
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
function riwayatGrup(semua, nama, fokus) {
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), semua.diluar.slice());
  return [...riwayatGrupIds(semua.pembayaran, semua.trx, semua.diluar, penuh, kunciGrup(nama), fokus)];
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
  cek('Riwayat fokus Asm tidak lagi kehilangan TU2 (cacat lama beres)', rTanpa.includes('tuF2'), true);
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
console.log('=== Skenario S: graf riwayat satu siklus lintas sisi, sesudahnya tidak masuk ===');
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
  cek('S pembayaran sisi Diluar satu siklus ikut tampil (temuan 3)', r.includes('gSD'), true);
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
  cek('T keluar item 4jt: POTONGAN 60rb', tanpa4.find((f) => f.l === 'Disc•')?.v, '- 60.000');
  const tanpa6 = kaki([rows[1]]);
  cek('T keluar item pertama: LUNAS 3,96jt', tanpa6.find((f) => f.l === 'LUNAS')?.v, '3.960.000');
  cek('T keluar item pertama: POTONGAN 40rb', tanpa6.find((f) => f.l === 'Disc•')?.v, '- 40.000');
  const utuh = kaki(rows);
  cek('T utuh: JUMLAH asli 10jt', utuh.find((f) => f.l === 'JUMLAH')?.v, '10.000.000');
  cek('T utuh: LUNAS 9,9jt', utuh.find((f) => f.l === 'LUNAS')?.v, '9.900.000');
  cek('T utuh: satu cicilan disembunyikan', utuh.some((f) => /^\d{2}\//.test(f.l)), false);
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
  cek('U dua TU Cash tanggal sama tampil TU-tanggal', hsk.find((f) => f.l === 'TU-13/12')?.v, '- 16.000.000');
  cek('U Cash lunas tampil tanggal saja', hsk.find((f) => f.l === '16/12/26')?.v, '- 5.616.000');
  cek('U LUNAS hijau dilingkari', hsk.find((f) => f.l === 'LUNAS')?.v + '/' + hsk.find((f) => f.l === 'LUNAS')?.lingkaran, '21.616.000/true');
  cek('U POTONGAN = JUMLAH - LUNAS', hsk.find((f) => f.l === 'Disc•')?.v, '- 20.000');
  // Satu transaksi satu cicilan lunas: tanpa JUMLAH, cicilan sembunyi.
  const satu = kakiBon([baris(10000000, 100000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 9900000, jenis: 'Lunas' }]);
  cek('U satu transaksi tanpa JUMLAH', satu.some((f) => f.l === 'JUMLAH'), false);
  cek('U satu cicilan lunas disembunyikan', satu.some((f) => /^\d{2}\//.test(f.l)), false);
  cek('U satu transaksi LUNAS', satu.find((f) => f.l === 'LUNAS')?.v, '9.900.000');
  // Tukar + satu cicilan: Cash tetap tampil, LUNAS = Cash + tukar.
  const tukar = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 6000000, jenis: 'Lunas' }],
    [{ desk: 'Spa', qty: 100, harga: 40000, hari: '2026-12-16' }]);
  cek('U tukar: Cash tampil tanggal saja', tukar.find((f) => f.l === '16/12/26')?.v, '- 6.000.000');
  cek('U tukar: JUMLAH centengan', tukar.filter((f) => f.l === 'JUMLAH').map((f) => f.v).join(','), '4.000.000');
  cek('U tukar: LUNAS Cash+tukar', tukar.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
  // Sudah lunas Cash 10jt lalu tambah tukar 4jt: SISA minus merah.
  const lebihTukar = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 10000000, jenis: 'Lunas' }],
    [{ desk: 'Spa', qty: 100, harga: 40000, hari: '2026-12-16' }]);
  cek('U lunas+tukar: SISA -4jt', lebihTukar.find((f) => f.l === 'SISA')?.v, '-4.000.000');
  cek('U lunas+tukar: SISA merah', lebihTukar.find((f) => f.l === 'SISA')?.warna, '#be123c');
  cek('U lunas+tukar: Cash tampil tanggal saja sebagai penjelasan', lebihTukar.some((f) => f.l === '16/12/26'), true);
  // Kelebihan bayar: SISA minus + cicilan tampil, bukan LUNAS.
  const lebih = kakiBon([baris(10000000)], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 11000000, jenis: 'Lunas' }]);
  cek('U kelebihan: SISA -1jt', lebih.find((f) => f.l === 'SISA')?.v, '-1.000.000');
  cek('U kelebihan: tanpa LUNAS', lebih.some((f) => f.l === 'LUNAS'), false);
  cek('U kelebihan: Cash tampil tanggal saja', lebih.some((f) => f.l === '16/12/26'), true);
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

console.log('=== Skenario W: grup warisan tanpa target_ids (audit 21 Des temuan 2) ===');
{
  // Pelunasan warisan web: satu baris Lunas tanpa target_ids menutup
  // A (tertutup TU) + B dengan potongan. Masuk Edit harus mencentang
  // A dan B dari alokasi, disc hanya untuk item tercentang.
  const A = trx('wa', 'Warisan', '2026-12-01', 1000000, 1501, 'Ori');
  const B = trx('wb', 'Warisan', '2026-12-02', 2000000, 1502, 'Rm');
  const tu = pay('wtu', 'Warisan', '2026-12-03', 1000000, 'TU', 1511);
  const lun = pay('wlun', 'Warisan', '2026-12-04', 1950000, 'Lunas', 1512, { potongan: true, grup_id: 'wg' });
  const semua = { pembayaran: [tu, lun], trx: [A, B], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('W A lunas oleh pelunasan warisan', penuh.trx.get('wa').lunas, true);
  cek('W B lunas potongan 50rb', penuh.trx.get('wb').potongan, 50000);
  const kunci = kunciItemGrup([lun], penuh);
  cek('W masukEdit mencentang A', kunci.has('Pwa'), true);
  cek('W masukEdit mencentang B', kunci.has('Pwb'), true);
  cek('W disc B terisi saat tercentang', discGrup([lun], penuh, kunci).get('Pwb'), 50000);
  cek('W disc B TIDAK terisi bila tidak tercentang', discGrup([lun], penuh, new Set(['Pwa'])).has('Pwb'), false);
  cek('W daftar edit memuat A & B', daftarEdit([lun], semua).filter((i) => ['wa', 'wb'].includes(i.rid)).length, 2);
  cek('W isian Jumlah edit = uang tunai', jumlahEdit([lun], semua), 1950000);
  // TU warisan tanpa target: item yang ditutupnya tercentang.
  const kunciTu = kunciItemGrup([tu], penuh);
  cek('W TU warisan menyentuh A', kunciTu.has('Pwa'), true);
  // Kontanan warisan TU tanpa ikatan menyebar di mesin, tetapi form
  // membatasinya ke transaksi fokus (kunciTerbuka + cap masukEdit).
  const K1 = trx('wk1', 'Kontanan', '2026-12-05', 500000, 1521, 'Ori');
  const K2 = trx('wk2', 'Kontanan', '2026-12-05', 700000, 1522, 'Rm');
  const tuK = pay('wtuK', 'Kontanan', '2026-12-05', 600000, 'TU', 1531);
  const penuhK = buatAlokasi([tuK], [K1, K2], []);
  cek('W Kontanan warisan TU menyentuh dua item di mesin', kunciItemGrup([tuK], penuhK).size, 2);
  cek('W Kontanan terbuka hanya fokus K2', [...kunciTerbuka([K1, K2], [], penuhK, 'kontanan', { side: 'P', id: 'wk2' })].join(','), 'Pwk2');
  const lunK = pay('wlunK', 'Kontanan', '2026-12-06', 500000, 'Lunas', 1532, { grup_id: 'wgK' });
  const penuhK2 = buatAlokasi([lunK], [K1, K2], []);
  cek('W Kontanan pelunasan warisan menutup item tertua', penuhK2.trx.get('wk1').lunas, true);
  cek('W Kontanan pelunasan warisan tidak menyeret item berikutnya', penuhK2.trx.get('wk2').status, 'Belum');
  cek('W Kontanan warisan tercentang item tertua', kunciItemGrup([lunK], penuhK2).has('Pwk1'), true);
  // Diluar warisan tanpa target.
  const D = { id: 'wd1', nama: 'Warisan', hari: '2026-12-02', mode: 'nominal', nominal: 800000, items: [], id_lama: '1541' };
  const lunD = { id: 'wlunD', nama: 'Warisan', kind: 'D', tgl: '2026-12-04', jumlah: 800000, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: [], grup_id: 'wgD', id_lama: '1542' };
  const penuhD = buatAlokasi([lunD], [], [D]);
  cek('W Diluar warisan tercentang D', kunciItemGrup([lunD], penuhD).has('Dwd1'), true);
}
console.log('=== Skenario X: riwayat satu siklus lintas sisi P/D (temuan 3) ===');
{
  const P = trx('xp', 'Rudi', '2026-12-01', 2000000, 1601, 'Ori');
  const D = { id: 'xd', nama: 'Rudi', hari: '2026-12-01', mode: 'nominal', nominal: 1000000, items: [], id_lama: '1602' };
  const tuP = pay('xtuP', 'Rudi', '2026-12-02', 1000000, 'TU', 1611, { grup_id: 'xgTu' });
  const lunD = { id: 'xlunD', nama: 'Rudi', kind: 'D', tgl: '2026-12-03', jumlah: 1000000, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: ['xd'], grup_id: 'xgD', id_lama: '1612' };
  const lunP0 = pay('xlunP0', 'Rudi', '2026-12-03', 1000000, 'Lunas', 1614, { target_ids: ['xp'], grup_id: 'xgP0' });
  const P2 = trx('xp2', 'Rudi', '2026-12-10', 3000000, 1603, 'Rm');
  const tu2 = pay('xtu2', 'Rudi', '2026-12-11', 1000000, 'TU', 1613, { grup_id: 'xgTu2' });
  const semua = { pembayaran: [tuP, lunD, lunP0, tu2], trx: [P, P2], diluar: [D] };
  const rD = riwayatGrup(semua, 'Rudi', { side: 'D', id: 'xd' });
  cek('X fokus Diluar: TU Pengecer siklus sama tampil', rD.includes('xgTu'), true);
  cek('X fokus Diluar: pelunasan Diluar tampil', rD.includes('xgD'), true);
  cek('X fokus Diluar: pelunasan Pengecer tampil', rD.includes('xgP0'), true);
  cek('X fokus Diluar: TU siklus berikutnya tidak masuk', rD.includes('xgTu2'), false);
  const rP = riwayatGrup(semua, 'Rudi', { side: 'P', id: 'xp' });
  cek('X fokus Pengecer: pelunasan Diluar tampil', rP.includes('xgD'), true);
  cek('X fokus Pengecer: TU siklus berikutnya tidak masuk', rP.includes('xgTu2'), false);
  // Sebaliknya: TU sisi Diluar, pelunasan sisi Pengecer.
  const P3 = trx('xp3', 'Sari', '2026-12-01', 1000000, 1621, 'Ori');
  const D3 = { id: 'xd3', nama: 'Sari', hari: '2026-12-01', mode: 'nominal', nominal: 2000000, items: [], id_lama: '1622' };
  const tuD = { id: 'xtuD', nama: 'Sari', kind: 'D', tgl: '2026-12-02', jumlah: 1000000, niat: 'TU', metode: 'Cash', potongan: false, target_ids: [], grup_id: 'xgTuD', id_lama: '1631' };
  const lunP = pay('xlunP', 'Sari', '2026-12-03', 1000000, 'Lunas', 1632, { target_ids: ['xp3'], grup_id: 'xgP' });
  const semua3 = { pembayaran: [tuD, lunP], trx: [P3], diluar: [D3] };
  const rP3 = riwayatGrup(semua3, 'Sari', { side: 'P', id: 'xp3' });
  cek('X fokus Pengecer: TU Diluar siklus sama tampil', rP3.includes('xgTuD'), true);
  cek('X fokus Pengecer: pelunasan Pengecer tampil', rP3.includes('xgP'), true);
}
console.log('=== Skenario Y: pelunasan tanggal sama sesudahnya (temuan 4) ===');
{
  const A = trx('ya', 'Eman', '2026-12-05', 1000000, 1701, 'Ori');
  const B = trx('yb', 'Eman', '2026-12-06', 2000000, 1702, 'Rm');
  const grup = [pay('ylun1', 'Eman', '2026-12-09', 1000000, 'Lunas', 1711, { target_ids: ['ya'], grup_id: 'yg1' })];
  // Pelunasan lain tanggal SAMA tanpa target menutup B di data penuh;
  // saat grup pertama diedit ia tidak boleh mengalir ke A.
  const lain = pay('ylun2', 'Eman', '2026-12-09', 2000000, 'Lunas', 1712, { grup_id: 'yg2' });
  const semua = { pembayaran: [...grup, lain], trx: [A, B], diluar: [] };
  const alokEdit = alokasiTanpaGrupEdit(grup, semua);
  cek('Y A sisa utuh saat edit (tidak dialiri pelunasan tanggal sama)', sisaTrx(A, alokEdit), 1000000);
  cek('Y A status Belum saat edit', alokEdit.trx.get('ya').status, 'Belum');
  cek('Y isian Jumlah edit tetap uang grup', jumlahEdit(grup, semua), 1000000);
  // Pelunasan tanggal sama yang MEMANG menyentuh A tetap dihitung.
  const sentuh = pay('ylun3', 'Eman', '2026-12-09', 400000, 'Lunas', 1713, { target_ids: ['ya'], grup_id: 'yg3' });
  const grupSebagian = [pay('ylun4', 'Eman', '2026-12-09', 600000, 'Lunas', 1710, { target_ids: ['ya'], grup_id: 'yg4' })];
  const semua2 = { pembayaran: [...grupSebagian, sentuh], trx: [A], diluar: [] };
  cek('Y pelunasan menyentuh A tetap terhitung', sisaTrx(A, alokasiTanpaGrupEdit(grupSebagian, semua2)), 600000);
}
console.log('=== Skenario Z: reset sesudah Batal/Hapus + penjaga tanggal (temuan 5 & 7) ===');
{
  const A = trx('za', 'Budi', '2026-12-01', 1000000, 1801, 'Ori');
  const B = trx('zb', 'Budi', '2026-12-02', 2000000, 1802, 'Rm');
  const C = trx('zc', 'Budi', '2026-12-03', 500000, 1803, 'Sp');
  const tu = pay('ztu', 'Budi', '2026-12-04', 500000, 'TU', 1811);
  const lun = pay('zlun', 'Budi', '2026-12-05', 1000000, 'Lunas', 1812, { target_ids: ['za'], grup_id: 'zg' });
  const penuh = buatAlokasi([tu, lun], [A, B, C], []);
  cek('Z sesudah Batal edit: terbuka B + C tertutup TU', [...kunciTerbuka([A, B, C], [], penuh, 'budi')].sort().join(','), 'Pzb,Pzc');
  const tanpaGrup = buatAlokasi([tu], [A, B, C], []);
  cek('Z sesudah Hapus grup: A terbuka lagi ikut tercentang', [...kunciTerbuka([A, B, C], [], tanpaGrup, 'budi')].sort().join(','), 'Pza,Pzb,Pzc');
  // Penjaga tanggal bayar.
  const batasLunas = batasTanggalBayar({ jenis: 'Lunas', kunci: 'budi', hariItemTerpilih: ['2026-12-10'], tglTuPenutup: ['2026-12-13'], tglPelunasanLainTerakhir: '' });
  cek('Z Lunas minimal tanggal TU penutup', batasLunas, '2026-12-13');
  cek('Z Lunas sebelum TU diblokir', '2026-12-12' < batasLunas, true);
  cek('Z Lunas tanggal sama TU boleh', '2026-12-13' < batasLunas, false);
  cek('Z Lunas sebelum barang diblokir', batasTanggalBayar({ jenis: 'Lunas', kunci: 'budi', hariItemTerpilih: ['2026-12-10'], tglTuPenutup: [], tglPelunasanLainTerakhir: '' }), '2026-12-10');
  cek('Z TU minimal pelunasan siklus sebelumnya', batasTanggalBayar({ jenis: 'TU', kunci: 'budi', hariItemTerpilih: ['2026-12-15'], tglTuPenutup: [], tglPelunasanLainTerakhir: '2026-12-09' }), '2026-12-09');
  cek('Z TU sebelum barang tanpa pelunasan lain boleh (saldo)', batasTanggalBayar({ jenis: 'TU', kunci: 'budi', hariItemTerpilih: ['2026-12-15'], tglTuPenutup: [], tglPelunasanLainTerakhir: '' }), '');
  cek('Z TU Kontanan tidak dibatasi pelunasan Kontanan lain', batasTanggalBayar({ jenis: 'TU', kunci: 'kontanan', hariItemTerpilih: [], tglTuPenutup: [], tglPelunasanLainTerakhir: '2026-12-09' }), '');
}


console.log('=== Skenario AA: kaki bon konversi TU Rp0, float, TF TU/Lunas, editor Rp1 ===');
{
  const baris = (total, potongan = 0, lunas = true) => ({ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: total / 100, potongan, kunciItem: 'P:x' + total, lunas });
  // TU penuh + konversi Lunas Rp0: LUNAS tampil, bukan SISA 0.
  const konv = kakiBon([baris(10000000)], [
    { tgl: '2026-12-13', metode: 'Cash', jumlah: 10000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 0, jenis: 'Lunas' },
  ]);
  cek('AA konversi TU Cash: TU-tanggal tampil', konv.find((f) => f.l === 'TU-13/12')?.v, '- 10.000.000');
  cek('AA konversi TU: LUNAS tampil', konv.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
  cek('AA konversi TU: tanpa SISA', konv.some((f) => f.l === 'SISA'), false);
  // Potongan TU tanpa cash.
  const konvPot = kakiBon([baris(10000000, 1000000)], [
    { tgl: '2026-12-13', metode: 'Cash', jumlah: 9000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 0, jenis: 'Lunas' },
  ]);
  cek('AA potongan TU: LUNAS 9jt', konvPot.find((f) => f.l === 'LUNAS')?.v, '9.000.000');
  cek('AA potongan TU: POTONGAN tampil', konvPot.find((f) => f.l === 'Disc•')?.v, '- 1.000.000');
  // Potongan penuh bayar Rp0.
  const potPenuh = kakiBon([baris(10000000, 10000000)], [
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 0, jenis: 'Lunas' },
  ]);
  cek('AA potongan penuh: LUNAS 0 tampil', potPenuh.find((f) => f.l === 'LUNAS')?.v, '0');
  cek('AA potongan penuh: POTONGAN tampil', potPenuh.find((f) => f.l === 'Disc•')?.v, '- 10.000.000');
  // Qty berkoma float.
  const koma = kakiBon([{ tgl: '2026-12-16', desk: 'Ori', qty: 10.7, harga: 85000, potongan: 0, lunas: true }],
    [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 909500, jenis: 'Lunas' }]);
  cek('AA qty berkoma: LUNAS', koma.find((f) => f.l === 'LUNAS')?.v, '909.500');
  cek('AA qty berkoma: Cash disembunyikan', koma.some((f) => /^\d{2}\//.test(f.l)), false);
  cek('AA qty berkoma: tanpa SISA -0', koma.some((f) => f.l === 'SISA'), false);
  // TU TF tidak menyatu dengan pelunasan TF tanggal sama.
  const tuTf = kakiBon([baris(10000000)], [
    { tgl: '2026-12-16', metode: 'Tf', jumlah: 6000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Tf', jumlah: 4000000, jenis: 'Lunas' },
  ]);
  cek('AA TF TU dan TF Lunas sama-sama TF-tanggal, nominal tidak menyatu',
    tuTf.filter((f) => f.l === 'TF-16/12').map((f) => f.v).join('|'), '- 6.000.000|- 4.000.000');
  cek('AA TU-TF: LUNAS', tuTf.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
  // Pelunasan pecah P+D Cash satu tanggal: CASH tidak dobel LUNAS.
  const pecah = kakiBon([baris(4000000), baris(6000000)], [
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 4000000, jenis: 'Lunas' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 6000000, jenis: 'Lunas' },
  ]);
  cek('AA pecah Cash: tanpa baris tanggal dobel', pecah.some((f) => /^\d{2}\//.test(f.l)), false);
  cek('AA pecah Cash: LUNAS sekali', pecah.filter((f) => f.l === 'LUNAS').length, 1);
  // Editor Diluar potongan Rp1: sub-baris tampil tetap LUNAS.
  const D = { id: 'aad1', nama: 'Sari', hari: '2026-12-02', mode: 'rincian', nominal: 0,
    items: [{ nama: 'Ori', berat: 10, harga: 100000 }, { nama: 'Rm', berat: 10, harga: 100000 }], id_lama: '1901' };
  const rowD = { id: 'aaD-0', nama: 'Sari', kind: 'D', tgl: '2026-12-04', jumlah: 1999999, niat: 'Lunas', metode: 'Cash', potongan: true, target_ids: ['aad1'], grup_id: 'aaG', id_lama: '1911' };
  const alokD = buatAlokasi([rowD], [], [D]);
  const rowsD = buatBarisDiluar(D, alokD.diluar.get('aad1').potongan, '', alokD.diluar.get('aad1').lunas);
  const kakiD = kakiBon([rowsD[0]], cicilanDariBarisTampil(rowsD, [rowsD[0]], alokD, [rowD]));
  cek('AA editor Diluar Rp1: LUNAS tampil', kakiD.some((f) => f.l === 'LUNAS'), true);
  cek('AA editor Diluar Rp1: tanpa SISA', kakiD.some((f) => f.l === 'SISA'), false);
  // Editor siklus TU-konversi: cicilanDariBarisTampil membawa penanda.
  const A = trx('aaa', 'Budi', '2026-12-01', 10000000, 1921, 'Ori');
  const tuA = pay('aatu', 'Budi', '2026-12-13', 10000000, 'TU', 1931);
  const konvA = pay('aakonv', 'Budi', '2026-12-16', 0, 'Lunas', 1932, { target_ids: ['aaa'], grup_id: 'aaG2' });
  const alokA = buatAlokasi([tuA, konvA], [A], []);
  const rowsA = [{ tgl: A.hari, desk: 'Ori', qty: 100, harga: 100000, potongan: 0, kunciItem: 'P:aaa', lunas: alokA.trx.get('aaa').lunas }];
  const kakiA = kakiBon(rowsA, cicilanDariBarisTampil(rowsA, rowsA, alokA, [tuA, konvA]));
  cek('AA editor konversi TU: LUNAS tampil', kakiA.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
}

console.log('=== Skenario AB: Kontanan target terhapus tidak mengalir ke Kontanan lain ===');
{
  const K1 = trx('abk1', 'Kontanan', '2026-12-05', 500000, 2001, 'Ori');
  const K2 = trx('abk2', 'Kontanan', '2026-12-05', 700000, 2002, 'Rm');
  // TU terikat transaksi yang sudah terhapus: target mentah terisi,
  // jadi bukan warisan tanpa ikatan — K1/K2 orang lain, tidak disentuh.
  const tuHilang = pay('abtu', 'Kontanan', '2026-12-05', 500000, 'TU', 2011, { target_ids: ['abk-terhapus'] });
  const a1 = buatAlokasi([tuHilang], [K1, K2], []);
  cek('AB TU target terhapus: K1 tetap Belum', a1.trx.get('abk1').status, 'Belum');
  cek('AB TU target terhapus: K1 sisa penuh', sisaTrx(K1, a1), 500000);
  cek('AB TU target terhapus: K2 tetap Belum', a1.trx.get('abk2').status, 'Belum');
  // Pelunasan target terhapus juga tidak menutup Kontanan lain.
  const lunHilang = pay('ablun', 'Kontanan', '2026-12-06', 500000, 'Lunas', 2012, { target_ids: ['abk-terhapus'], grup_id: 'abG' });
  const a2 = buatAlokasi([lunHilang], [K1, K2], []);
  cek('AB Lunas target terhapus: K1 tidak lunas', a2.trx.get('abk1').lunas, false);
  cek('AB Lunas target terhapus: K2 tidak lunas', a2.trx.get('abk2').lunas, false);
  // Sisi Diluar sama: TU Kontanan target terhapus tidak mengalir.
  const D1 = { id: 'abd1', nama: 'Kontanan', hari: '2026-12-05', mode: 'nominal', nominal: 400000, items: [], id_lama: '2003' };
  const tuD = { id: 'abtuD', nama: 'Kontanan', kind: 'D', tgl: '2026-12-05', jumlah: 400000, niat: 'TU', metode: 'Cash', potongan: false, target_ids: ['abd-terhapus'], grup_id: null, id_lama: '2013' };
  const a3 = buatAlokasi([tuD], [K1], [D1]);
  cek('AB TU Diluar target terhapus: Diluar tetap Belum', a3.diluar.get('abd1').status, 'Belum');
  cek('AB TU Diluar target terhapus: sisa penuh', sisaDiluar(D1, a3), 400000);
  // Target campuran (satu terhapus, satu ada): yang ada tetap terikat.
  const tuCampur = pay('abtu2', 'Kontanan', '2026-12-05', 700000, 'TU', 2014, { target_ids: ['abk-terhapus', 'abk2'] });
  const a4 = buatAlokasi([tuCampur], [K1, K2], []);
  cek('AB target campuran: K2 tertutup TU ikatannya', a4.trx.get('abk2').status, 'TU');
  cek('AB target campuran: K1 tidak ikut', a4.trx.get('abk1').status, 'Belum');
}
console.log('=== Skenario AC: totalDiluar rupiah bulat per entri ===');
{
  cek('AC qty berkoma float dibulatkan', totalDiluar({ mode: 'rincian', nominal: 0, items: [{ nama: 'Ori', berat: 10.7, harga: 85000 }] }), 909500);
  // Per entri, bukan per item: 500,5 + 500,5 = 1.001 (per item jadi 1.002).
  cek('AC pembulatan per entri bukan per item', totalDiluar({ mode: 'rincian', nominal: 0, items: [{ berat: 0.5, harga: 1001 }, { berat: 0.5, harga: 1001 }] }), 1001);
  cek('AC nominal dibulatkan', totalDiluar({ mode: 'nominal', nominal: 1000.5, items: [] }), 1001);
  cek('AC tanpa item memakai nominal bulat', totalDiluar({ mode: 'rincian', nominal: 999.4, items: [] }), 999);
  const D = { id: 'acd1', nama: 'Sari', hari: '2026-12-02', mode: 'rincian', nominal: 0, items: [{ nama: 'Ori', berat: 10.7, harga: 85000 }], id_lama: '2101' };
  const lunD = { id: 'aclunD', nama: 'Sari', kind: 'D', tgl: '2026-12-03', jumlah: 909500, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: ['acd1'], grup_id: 'acG', id_lama: '2111' };
  const aD = buatAlokasi([lunD], [], [D]);
  cek('AC Diluar qty berkoma lunas pas', aD.diluar.get('acd1').lunas, true);
  cek('AC sisa Diluar 0 persis', sisaDiluar(D, aD), 0);
  // Cap potongan <50rb hanya mesin Nota: Penjualan tetap tanpa cap.
  const T = trx('act1', 'Budi', '2026-12-02', 3000000, 2102, 'Ori');
  const lun = pay('aclun', 'Budi', '2026-12-03', 2900000, 'Lunas', 2112, { potongan: true, target_ids: ['act1'], grup_id: 'acG2' });
  const aT = buatAlokasi([lun], [T], []);
  cek('AC Penjualan potongan 100rb tetap lunas (tanpa cap)', aT.trx.get('act1').lunas, true);
  cek('AC Penjualan potongan tercatat 100rb', aT.trx.get('act1').potongan, 100000);
}
console.log('=== Skenario AD: pembulatan cicilan sisa-terbesar, jumlah porsi pas ===');
{
  const alokPalsu = (rincian) => ({
    trx: new Map([['x', { jumlah: rincian.reduce((s, r) => s + r.jumlah, 0), potongan: 0, lunas: false, status: 'TU', tgl: null, metode: 'Cash', rincian, siklusNo: 1, lunasPayId: null }]]),
    diluar: new Map(), perBayar: new Map(), siklusBayar: new Map(),
  });
  const barisNom = (nominal) => ({ tgl: '2026-12-16', desk: 'Ori', qty: null, harga: null, nominal, potongan: 0, kunciItem: 'P:x' });
  const pays = [
    { id: 'pa', tgl: '2026-12-13', metode: 'Cash' },
    { id: 'pb', tgl: '2026-12-14', metode: 'Cash' },
    { id: 'pc', tgl: '2026-12-15', metode: 'Cash' },
  ];
  // Dua porsi eksak 1,5 + 1,5: total pas 3, bukan 2 + 2.
  const c1 = cicilanDariBarisTampil([barisNom(4)], [barisNom(3)],
    alokPalsu([{ payId: 'pa', tgl: '', jumlah: 2, jenis: 'TU' }, { payId: 'pb', tgl: '', jumlah: 2, jenis: 'Lunas' }]), pays);
  cek('AD porsi 1,5+1,5 jadi 2+1', c1.map((c) => c.jumlah).join(','), '2,1');
  cek('AD jumlah porsi pas total tampil', c1.reduce((s, c) => s + c.jumlah, 0), 3);
  // Tiga porsi 0,5: total pas 2 (dibulatkan), bukan 1+1+1.
  const c2 = cicilanDariBarisTampil([barisNom(2)], [barisNom(1)],
    alokPalsu([{ payId: 'pa', tgl: '', jumlah: 1, jenis: 'TU' }, { payId: 'pb', tgl: '', jumlah: 1, jenis: 'TU' }, { payId: 'pc', tgl: '', jumlah: 1, jenis: 'Lunas' }]), pays);
  cek('AD tiga porsi 0,5 jumlahnya 2', c2.reduce((s, c) => s + c.jumlah, 0), 2);
  cek('AD porsi nol tidak tampil', c2.length, 2);
  // Tiga porsi 1/3: satu rupiah tampil, tidak hilang semua.
  const c3 = cicilanDariBarisTampil([barisNom(3)], [barisNom(1)],
    alokPalsu([{ payId: 'pa', tgl: '', jumlah: 1, jenis: 'TU' }, { payId: 'pb', tgl: '', jumlah: 1, jenis: 'TU' }, { payId: 'pc', tgl: '', jumlah: 1, jenis: 'Lunas' }]), pays);
  cek('AD tiga porsi sepertiga jumlahnya 1', c3.reduce((s, c) => s + c.jumlah, 0), 1);
  // Tampil utuh: porsi tidak berubah.
  const c4 = cicilanDariBarisTampil([barisNom(100000)], [barisNom(100000)],
    alokPalsu([{ payId: 'pa', tgl: '', jumlah: 60000, jenis: 'TU' }, { payId: 'pb', tgl: '', jumlah: 40000, jenis: 'Lunas' }]), pays);
  cek('AD tampil utuh porsi tetap', c4.map((c) => c.jumlah).join(','), '60000,40000');
  // Kaki bon dari porsi sisa-terbesar: LUNAS pas total tampil.
  const kaki = kakiBon([{ ...barisNom(3), lunas: true }], c1);
  cek('AD kaki bon LUNAS pas 3', kaki.find((f) => f.l === 'LUNAS')?.v, '3');
}
console.log('=== Skenario AE: warna pengirim hash kunci nama, tetap persis kunci ===');
{
  const pg = (nama, jenis = 'Pengirim') => ({ id: 'p-' + nama, nama, jenis, hari: '2026-12-01', ongkos: 0 });
  cek('AE P. Imam Kbm biru terkunci', warnaPengirim(pg('P. Imam Kbm'), []), PALET_PENGIRIM[0]);
  cek('AE ejaan beda spasi/titik kunci sama tetap biru', warnaPengirim(pg('p imam kbm'), []), PALET_PENGIRIM[0]);
  cek('AE P. Karmidi Blt hijau terkunci', warnaPengirim(pg('P. Karmidi Blt'), []), PALET_PENGIRIM[1]);
  cek('AE P. Kayun Tmgg indigo terkunci', warnaPengirim(pg('P. Kayun Tmgg'), []), PALET_PENGIRIM[2]);
  // Mengandung kata imam saja bukan pengirim tetap: ikut hash.
  cek('AE Imamudin bukan biru terkunci', warnaPengirim(pg('Imamudin'), []), PALET_PENGIRIM[4]);
  cek('AE P. Kayun tanpa Tmgg bukan indigo terkunci', warnaPengirim(pg('P. Kayun'), []), PALET_PENGIRIM[4]);
  // Hash: warna sama walau urutan/isi daftar pengirim berubah.
  const salaman = pg('Salaman');
  const daftar1 = [pg('Budi'), salaman, pg('H. Rudi')];
  const daftar2 = [pg('H. Rudi'), pg('Ani'), salaman];
  cek('AE warna hash tetap antar daftar', warnaPengirim(salaman, daftar1), warnaPengirim(salaman, daftar2));
  cek('AE warna hash Salaman', warnaPengirim(salaman, []), PALET_PENGIRIM[7]);
  cek('AE kunci nama sama ejaan beda warna sama', warnaPengirim(pg('H. Rudi'), []), warnaPengirim(pg('h rudi'), []));
  cek('AE Centengan tetap cokelat', warnaPengirim(pg('P. Imam Kbm', 'Centengan'), []), '#b45309');
}

console.log('=== Skenario AF: Belum Bayar tertutup TU tampil total, bukan nol (Jamalul 22 Des) ===');
{
  // Tertutup TU penuh: sisa 0, angka utama total + keterangan tertutup TU.
  const penuh = nilaiTampilBelumBayar(5520000, 0, true);
  cek('AF tertutup TU penuh angka utama total', penuh.utama, 5520000);
  cek('AF tertutup TU penuh keterangan', penuh.tertutupTu, true);
  cek('AF tertutup TU penuh tanpa sisa tampil', penuh.sisaTampil, null);
  // Tertutup sebagian (gabungan per tanggal/per orang nama bos sama):
  // total 8jt, sisa 3jt -> utama 8jt, keterangan sisa 3jt.
  const sebagian = nilaiTampilBelumBayar(8000000, 3000000, true);
  cek('AF tertutup sebagian angka utama total', sebagian.utama, 8000000);
  cek('AF tertutup sebagian sisa tampil', sebagian.sisaTampil, 3000000);
  cek('AF tertutup sebagian bukan tertutup penuh', sebagian.tertutupTu, false);
  // Belum bayar biasa: total = sisa, tanpa keterangan.
  const biasa = nilaiTampilBelumBayar(3000000, 3000000, false);
  cek('AF belum bayar biasa angka utama', biasa.utama, 3000000);
  cek('AF belum bayar biasa tanpa keterangan', biasa.sisaTampil, null);
  // Kontanan tertutup TU per transaksi: sama, tidak nol.
  cek('AF Kontanan tertutup TU tidak nol', nilaiTampilBelumBayar(1000000, 0, true).utama, 1000000);
}

console.log('=== Skenario AG: kaki bon Bandi, TU/CASH uang asli (Jamalul 22 Des) ===');
{
  // Screenshot 22 Des 04:43: JUMLAH 15.920.000, TU-11/12 tampil
  // -9.980.000, CASH-13/12 -5.900.000, SISA 20.000, POTONGAN
  // -20.000. Jamalul: "TU nya jadi kepotong dong, padahal TU nya
  // 10jt". Uang aslinya TU 10.000.000 + CASH 5.920.000 = JUMLAH
  // penuh; potongan 10rb x2 di baris tertutup TU tersimpan dobel.
  // Cicilan kaki bon harus uang pembayaran asli grupnya, bukan
  // rincian alokasi yang sudah dikurangi potongan (TU rincian
  // 9.980.000), dan POTONGAN dobel tidak tampil.
  const itemBandi = [
    trx('bandi-a', 'Bandi', '2026-12-08', 2720000, 3001, 'Tv'),
    trx('bandi-b', 'Bandi', '2026-12-08', 3000000, 3002, 'Spa'),
    trx('bandi-c', 'Bandi', '2026-12-09', 3120000, 3003, 'Tm'),
    trx('bandi-d', 'Bandi', '2026-12-10', 3300000, 3004, 'SPA'),
    trx('bandi-e', 'Bandi', '2026-12-11', 3780000, 3005, 'Spa'),
  ];
  itemBandi[0].qty = 40; itemBandi[0].harga = 68000;
  itemBandi[1].qty = 60; itemBandi[1].harga = 50000;
  itemBandi[2].qty = 60; itemBandi[2].harga = 52000;
  itemBandi[3].qty = 60; itemBandi[3].harga = 55000;
  itemBandi[4].qty = 60; itemBandi[4].harga = 63000;
  const tuBandi = pay('tuBandi', 'Bandi', '2026-12-11', 10000000, 'TU', 3011);
  const grupBandi = [
    pay('gBandi-a', 'Bandi', '2026-12-13', 2710000, 'Lunas', 3021, { potongan: true, target_ids: ['bandi-a'], grup_id: 'gBandi' }),
    pay('gBandi-b', 'Bandi', '2026-12-13', 3000000, 'Lunas', 3022, { target_ids: ['bandi-b'], grup_id: 'gBandi' }),
    pay('gBandi-c', 'Bandi', '2026-12-13', 3110000, 'Lunas', 3023, { potongan: true, target_ids: ['bandi-c'], grup_id: 'gBandi' }),
    pay('gBandi-d', 'Bandi', '2026-12-13', 2140000, 'Lunas', 3024, { target_ids: ['bandi-d'], grup_id: 'gBandi' }),
    pay('gBandi-e', 'Bandi', '2026-12-13', 3780000, 'Lunas', 3025, { target_ids: ['bandi-e'], grup_id: 'gBandi' }),
  ];
  const bayarBandi = [tuBandi, ...grupBandi];
  const alokBandi = buatAlokasi(bayarBandi.slice(), itemBandi.slice(), []);
  const rowsBandi = itemBandi.map((t) => ({
    tgl: t.hari, desk: 'Spa', qty: t.qty, harga: t.harga,
    potongan: alokBandi.trx.get(t.id).potongan, kunciItem: 'P:' + t.id,
    lunas: alokBandi.trx.get(t.id).lunas,
  }));
  cek('AG rincian TU memang terpotong potongan (sumber salah tampil)',
    itemBandi.reduce((sum, t) => sum + alokBandi.trx.get(t.id).rincian.filter((x) => x.jenis === 'TU').reduce((a, x) => a + x.jumlah, 0), 0), 9980000);
  const cicilanBandi = cicilanBonDariPembayaran(rowsBandi, bayarBandi, alokBandi, bayarBandi.map((x) => x.id));
  cek('AG cicilan TU uang asli 10jt', cicilanBandi.find((c) => c.jenis === 'TU')?.jumlah, 10000000);
  cek('AG cicilan CASH uang asli 5.920.000', cicilanBandi.find((c) => c.jenis === 'Lunas')?.jumlah, 5920000);
  const bandi = kakiBon(rowsBandi, cicilanBandi);
  cek('AG urutan kaki JUMLAH TU-tanggal Cash LUNAS', bandi.filter((f) => f.l).map((f) => f.l).join('|'), 'JUMLAH|TU-11/12|13/12/26|LUNAS');
  cek('AG JUMLAH asli', bandi.find((f) => f.l === 'JUMLAH')?.v, '15.920.000');
  cek('AG TU Cash tampil TU-tanggal 10jt bukan 9.980.000', bandi.find((f) => f.l === 'TU-11/12')?.v, '- 10.000.000');
  cek('AG Cash tampil 5.920.000 tanggal saja', bandi.find((f) => f.l === '13/12/26')?.v, '- 5.920.000');
  cek('AG LUNAS uang penuh dilingkari', bandi.find((f) => f.l === 'LUNAS')?.v + '/' + bandi.find((f) => f.l === 'LUNAS')?.lingkaran, '15.920.000/true');
  cek('AG tanpa POTONGAN dobel', bandi.some((f) => f.l === 'Disc•'), false);
  cek('AG tanpa SISA', bandi.some((f) => f.l === 'SISA'), false);
  // Jalur editor (baris utuh) derivasi yang sama.
  const bandiEditor = kakiBon(rowsBandi, cicilanDariBarisTampil(rowsBandi, rowsBandi, alokBandi, bayarBandi));
  cek('AG editor: TU Cash tetap TU-tanggal 10jt', bandiEditor.find((f) => f.l === 'TU-11/12')?.v, '- 10.000.000');
  cek('AG editor: LUNAS tetap penuh', bandiEditor.find((f) => f.l === 'LUNAS')?.v, '15.920.000');

  // Kasus NORMAL berpotongan di transaksi tertutup TU (pola Q):
  // TU asli + CASH asli + POTONGAN = JUMLAH, TU tidak kepotong.
  const A = trx('agqa', 'H. SK', '2026-12-09', 10000000, 3101, 'Ori');
  const B = trx('agqb', 'H. SK', '2026-12-11', 5636000, 3102, 'Spa');
  const tuQ = pay('tuAgQ', 'H. SK', '2026-12-13', 10000000, 'TU', 3111);
  const grupQ = simpanPecah('H. SK', '2026-12-16', [
    { key: 'Pagqa', rid: 'agqa', side: 'P', sisa: 0, total: 10000000, status: 'TU' },
    { key: 'Pagqb', rid: 'agqb', side: 'P', sisa: 5636000, total: 5636000, status: 'Belum' },
  ], { Pagqa: 36000, Pagqb: 0 }, 'gAgQ', 5600000);
  const bayarQ = [tuQ, ...grupQ];
  const alokQ = buatAlokasi(bayarQ.slice(), [A, B], []);
  const rowsQ = [A, B].map((t) => ({
    tgl: t.hari, desk: 'Ori', qty: 100, harga: t.total / 100,
    potongan: alokQ.trx.get(t.id).potongan, kunciItem: 'P:' + t.id, lunas: alokQ.trx.get(t.id).lunas,
  }));
  const cicilanQ = cicilanBonDariPembayaran(rowsQ, bayarQ, alokQ, bayarQ.map((x) => x.id));
  cek('AG normal: cicilan TU asli 10jt', cicilanQ.find((c) => c.jenis === 'TU')?.jumlah, 10000000);
  cek('AG normal: cicilan CASH asli 5,6jt', cicilanQ.find((c) => c.jenis === 'Lunas')?.jumlah, 5600000);
  const kakiQ = kakiBon(rowsQ, cicilanQ);
  cek('AG normal: urutan JUMLAH TU-tanggal Cash POTONGAN LUNAS',
    kakiQ.filter((f) => f.l).map((f) => f.l).join('|'), 'JUMLAH|TU-13/12|16/12/26|Disc•|LUNAS');
  cek('AG normal: TU + CASH + POTONGAN = JUMLAH',
    10000000 + 5600000 + 36000, 15636000);
  cek('AG normal: POTONGAN 36rb', kakiQ.find((f) => f.l === 'Disc•')?.v, '- 36.000');
  cek('AG normal: LUNAS TU+CASH', kakiQ.find((f) => f.l === 'LUNAS')?.v, '15.600.000');
  // Editor mengeluarkan baris cash: TU asli tetap, tanpa POTONGAN dobel.
  const kakiQEditor = kakiBon([rowsQ[0]], cicilanDariBarisTampil(rowsQ, [rowsQ[0]], alokQ, bayarQ));
  cek('AG editor keluar B: TU Cash asli TU-tanggal 10jt', kakiQEditor.find((f) => f.l === 'TU-13/12')?.v, '- 10.000.000');
  cek('AG editor keluar B: LUNAS 10jt', kakiQEditor.find((f) => f.l === 'LUNAS')?.v, '10.000.000');
  cek('AG editor keluar B: tanpa POTONGAN dobel', kakiQEditor.some((f) => f.l === 'Disc•'), false);

  // TU lintas siklus: porsi siklus ini saja, tetap uang asli porsinya.
  const X = trx('agx', 'Budi', '2026-12-01', 8000000, 3201, 'Ori');
  const Y = trx('agy', 'Budi', '2026-12-05', 5000000, 3202, 'Spa');
  const tuLintas = pay('tuAgLintas', 'Budi', '2026-12-03', 10000000, 'TU', 3211);
  const konvX = pay('gAgX', 'Budi', '2026-12-04', 0, 'Lunas', 3212, { target_ids: ['agx'], grup_id: 'gAgX' });
  const cashY = pay('gAgY', 'Budi', '2026-12-06', 3000000, 'Lunas', 3213, { target_ids: ['agy'], grup_id: 'gAgY' });
  const bayarLintas = [tuLintas, konvX, cashY];
  const alokLintas = buatAlokasi(bayarLintas.slice(), [X, Y], []);
  const rowX = { tgl: X.hari, desk: 'Ori', qty: 100, harga: 80000, potongan: 0, kunciItem: 'P:agx', lunas: alokLintas.trx.get('agx').lunas };
  const rowY = { tgl: Y.hari, desk: 'Spa', qty: 100, harga: 50000, potongan: 0, kunciItem: 'P:agy', lunas: alokLintas.trx.get('agy').lunas };
  const cicilanX = cicilanBonDariPembayaran([rowX], bayarLintas, alokLintas, ['tuAgLintas', 'gAgX']);
  cek('AG TU lintas: siklus A porsi 8jt', cicilanX.find((c) => c.jenis === 'TU')?.jumlah, 8000000);
  const cicilanY = cicilanBonDariPembayaran([rowY], bayarLintas, alokLintas, ['tuAgLintas', 'gAgY']);
  cek('AG TU lintas: siklus B porsi 2jt', cicilanY.find((c) => c.jenis === 'TU')?.jumlah, 2000000);
  cek('AG TU lintas: CASH B 3jt', cicilanY.find((c) => c.jenis === 'Lunas')?.jumlah, 3000000);
  // Pelunasan sebagian sungguhan: sisa lebih besar dari potongan,
  // baris belum semua lunas -> tetap SISA, POTONGAN sebelumnya.
  const sebagian = kakiBon([
    { tgl: '2026-12-08', desk: 'Tv', qty: 100, harga: 100000, potongan: 100000, kunciItem: 'P:ag1', lunas: true },
    { tgl: '2026-12-09', desk: 'Spa', qty: 100, harga: 100000, potongan: 0, kunciItem: 'P:ag2', lunas: false },
  ], [{ tgl: '2026-12-13', metode: 'Cash', jumlah: 9000000, jenis: 'Lunas' }]);
  cek('AG sebagian: urutan POTONGAN sebelum SISA',
    sebagian.filter((f) => f.l).map((f) => f.l).join('|'), 'JUMLAH|13/12/26|Disc•|SISA');
  cek('AG sebagian: SISA sebenarnya', sebagian.find((f) => f.l === 'SISA')?.v, '10.900.000');
  cek('AG sebagian: tanpa LUNAS', sebagian.some((f) => f.l === 'LUNAS'), false);
  // Sisa kebetulan <= potongan tetapi ada baris belum lunas: bukan
  // data dobel, tetap SISA (tidak dilabeli LUNAS).
  const kecil = kakiBon([
    { tgl: '2026-12-08', desk: 'Tv', qty: 100, harga: 100000, potongan: 100000, kunciItem: 'P:ag3', lunas: true },
    { tgl: '2026-12-09', desk: 'Spa', qty: 1, harga: 50000, potongan: 0, kunciItem: 'P:ag4', lunas: false },
  ], [{ tgl: '2026-12-13', metode: 'Cash', jumlah: 9900000, jenis: 'Lunas' }]);
  cek('AG sisa kecil baris belum lunas: SISA 50rb', kecil.find((f) => f.l === 'SISA')?.v, '50.000');
  cek('AG sisa kecil baris belum lunas: tanpa LUNAS', kecil.some((f) => f.l === 'LUNAS'), false);
  // Lunas normal berpotongan: POTONGAN sebelum LUNAS juga.
  const normal = kakiBon([
    { tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: 100000, potongan: 20000, kunciItem: 'P:ag5', lunas: true },
    { tgl: '2026-12-16', desk: 'Rm', qty: 100, harga: 100000, potongan: 0, kunciItem: 'P:ag6', lunas: true },
  ], [{ tgl: '2026-12-16', metode: 'Cash', jumlah: 19980000, jenis: 'Lunas' }]);
  cek('AG lunas normal: POTONGAN sebelum LUNAS',
    normal.filter((f) => f.l).map((f) => f.l).join('|'), 'JUMLAH|Disc•|LUNAS');
}

console.log('=== Skenario AH: potongan grup tab Pembayaran Bon (Jamalul 22 Des) ===');
{
  // Pelunasan berpotongan: nominal grup uang tunai asli, potongan
  // keterangan di bawahnya. Dulu grup hanya membawa nominal, jadi
  // potongan tidak muncul sama sekali di Bon pelunasan.
  const item = [trx('ah1', 'Budi', '2026-12-08', 10000000, 3301), trx('ah2', 'Budi', '2026-12-09', 5636000, 3302)];
  const tu = pay('tuAh', 'Budi', '2026-12-11', 10000000, 'TU', 3311);
  const grup = [
    pay('gAh-a', 'Budi', '2026-12-13', 9964000, 'Lunas', 3321, { potongan: true, target_ids: ['ah1'], grup_id: 'gAh' }),
    pay('gAh-b', 'Budi', '2026-12-13', 5600000, 'Lunas', 3322, { potongan: true, target_ids: ['ah2'], grup_id: 'gAh' }),
  ];
  const alok = buatAlokasi([tu, ...grup], item.slice(), []);
  cek('AH potongan grup pelunasan tampil 72rb', potonganGrupPembayaran(grup.map((x) => x.id), alok), 72000);
  cek('AH grup TU potongan nol', potonganGrupPembayaran([tu.id], alok), 0);
  // Data lama Bandi (potongan dobel belum diperbaiki): potongan
  // tersimpan tetap terbaca di grup pelunasannya, nominal grup
  // tetap uang asli 5.920.000 (kaki bon tetap tanpa POTONGAN dobel).
  const itemB = [trx('ahb1', 'Bandi', '2026-12-08', 2720000, 3331), trx('ahb2', 'Bandi', '2026-12-09', 3120000, 3332), trx('ahb3', 'Bandi', '2026-12-10', 10080000, 3333)];
  const tuB = pay('tuAhB', 'Bandi', '2026-12-11', 10000000, 'TU', 3341);
  const grupB = [
    pay('gAhB-a', 'Bandi', '2026-12-13', 2710000, 'Lunas', 3351, { potongan: true, target_ids: ['ahb1'], grup_id: 'gAhB' }),
    pay('gAhB-b', 'Bandi', '2026-12-13', 3110000, 'Lunas', 3352, { potongan: true, target_ids: ['ahb2'], grup_id: 'gAhB' }),
    pay('gAhB-c', 'Bandi', '2026-12-13', 10080000, 'Lunas', 3353, { target_ids: ['ahb3'], grup_id: 'gAhB' }),
  ];
  const alokB = buatAlokasi([tuB, ...grupB], itemB.slice(), []);
  cek('AH Bandi potongan lama terbaca 20rb', potonganGrupPembayaran(grupB.map((x) => x.id), alokB), 20000);
  // Kontanan dipecah per transaksi: potongan hanya milik itemnya.
  const itemK = [trx('ahk1', 'Kontanan', '2026-12-08', 1000000, 3361), trx('ahk2', 'Kontanan', '2026-12-08', 2000000, 3362)];
  const grupK = [
    pay('gAhK-a', 'Kontanan', '2026-12-13', 990000, 'Lunas', 3371, { potongan: true, target_ids: ['ahk1'], grup_id: 'gAhK' }),
    pay('gAhK-b', 'Kontanan', '2026-12-13', 1970000, 'Lunas', 3372, { potongan: true, target_ids: ['ahk2'], grup_id: 'gAhK' }),
  ];
  const alokK = buatAlokasi(grupK.slice(), itemK.slice(), []);
  cek('AH Kontanan potongan item pertama saja', potonganGrupPembayaran(grupK.map((x) => x.id), alokK, 'ahk1'), 10000);
  cek('AH Kontanan potongan item kedua saja', potonganGrupPembayaran(grupK.map((x) => x.id), alokK, 'ahk2'), 30000);
}

console.log('=== Skenario AI: jumlah bayar baris bon tampil (Jamalul 22 Des) ===');
{
  // Total asli beda dari jumlah bayar karena potongan: keduanya
  // tampil di baris itu, bukan hanya total asli berubah merah.
  cek('AI baris berpotongan jumlah bayarnya', jumlahBayarBaris({ tgl: '', desk: 'Tv', qty: 40, harga: 68000, potongan: 10000 }, 2), 2710000);
  cek('AI bon satu transaksi jumlah bayar baris tidak tampil', jumlahBayarBaris({ tgl: '', desk: 'Tv', qty: 40, harga: 68000, potongan: 10000 }, 1), undefined);
  cek('AI baris tanpa potongan tanpa baris kedua', jumlahBayarBaris({ tgl: '', desk: 'Spa', qty: 60, harga: 50000, potongan: 0 }, 2), undefined);
  cek('AI Diluar nominal berpotongan', jumlahBayarBaris({ tgl: '', desk: '', qty: null, harga: null, nominal: 1000000, potongan: 25000 }, 2), 975000);
  cek('AI potongan penuh bayar nol tetap tampil', jumlahBayarBaris({ tgl: '', desk: 'Tv', qty: 10, harga: 50000, potongan: 500000 }, 2), 0);
  // Nasikin: pangkat harga per kilo dan jumlah bayar total baris
  // dua keterangan berbeda, keduanya tampil tidak dobel.
  const nasikin = { tgl: '', desk: 'Ori', qty: 80, harga: 69000, potongan: 90000, potonganPerBaris: true };
  cek('AI Nasikin pangkat tetap 68', hargaBayarPangkat(nasikin), '68');
  cek('AI Nasikin jumlah bayar total baris', jumlahBayarBaris(nasikin, 2), 5430000);
  // Penjualan memakai derivasi yang sama persis (Jamalul 25 Des):
  // angka pangkat Penjualan = angka pangkat bon untuk baris sama.
  const kasusPangkat = [
    ['pas 1rb/kg', 60, 85000, 60000, true, '84'],
    ['campuran Nasikin', 80, 69000, 90000, true, '68'],
    ['di bawah 1rb/kg', 80, 69000, 10000, true, undefined],
    ['kurang Rp1 dari 1rb/kg', 60, 85000, 59999, true, undefined],
    ['harga bayar desimal', 60, 85500, 60000, true, undefined],
    ['qty berkoma pas', 12.3, 70000, 12300, true, '69'],
    ['Diluar banyak item', 80, 69000, 90000, false, undefined],
    ['tanpa potongan', 60, 85000, 0, true, undefined],
  ];
  for (const [nama, qty, harga, potongan, perBaris, harap] of kasusPangkat) {
    cek('AI Penjualan pangkat ' + nama, tandaHargaBayar(qty, harga, potongan, perBaris), harap);
    cek('AI bon=Penjualan pangkat ' + nama,
      hargaBayarPangkat({ tgl: '', desk: '', qty, harga, potongan, potonganPerBaris: perBaris }),
      tandaHargaBayar(qty, harga, potongan, perBaris));
  }
}

console.log('=== Skenario AJ: lunas langsung tanpa TU ada tanggalnya (Jamalul 22 Des) ===');
{
  const barisAj = (total, potongan = 0) => ({ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: total / 100, potongan, kunciItem: 'P:aj' + total, lunas: true });
  // Langsung lunas Cash satu pembayaran: baris CASH disembunyikan
  // agar nominal tidak dobel, tanggalnya di bawah kata LUNAS.
  const langsung = kakiBon([barisAj(10000000), barisAj(5000000)],
    [{ tgl: '2026-12-22', metode: 'Cash', jumlah: 15000000, jenis: 'Lunas' }]);
  cek('AJ langsung Cash: tanpa baris tanggal dobel', langsung.some((f) => /^\d{2}\//.test(f.l)), false);
  cek('AJ langsung: tanggal di bawah kata LUNAS', langsung.find((f) => f.l === 'LUNAS')?.tglDiBawahLabel, '22/12/26');
  cek('AJ langsung: LUNAS sekali nominal penuh', langsung.filter((f) => f.l === 'LUNAS').map((f) => f.v).join(','), '15.000.000');
  // Langsung lunas TF berpotongan: POTONGAN sebelum LUNAS bertanggal.
  const tfPot = kakiBon([barisAj(10000000, 20000)],
    [{ tgl: '2026-12-21', metode: 'TF', jumlah: 9980000, jenis: 'Lunas' }]);
  cek('AJ TF potongan: urutan POTONGAN lalu LUNAS, tanggal di bawahnya',
    tfPot.filter((f) => f.l).map((f) => f.l + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'), 'Disc•|LUNAS/TF-21/12');
  // Potongan penuh (penanda Lunas Rp0): tanggal pelunasan tetap ada.
  const potPenuh = kakiBon([barisAj(10000000, 10000000)],
    [{ tgl: '2026-12-20', metode: 'Cash', jumlah: 0, jenis: 'Lunas' }]);
  cek('AJ potongan penuh: LUNAS 0 tanggal di bawahnya', potPenuh.find((f) => f.l === 'LUNAS')?.tglDiBawahLabel + '/' + potPenuh.find((f) => f.l === 'LUNAS')?.v, '20/12/26/0');
  // TU + konversi Rp0: TU tampil bertanggal, tanggal pelunasan di label.
  const konv = kakiBon([barisAj(10000000)], [
    { tgl: '2026-12-18', metode: 'Cash', jumlah: 10000000, jenis: 'TU' },
    { tgl: '2026-12-22', metode: 'Cash', jumlah: 0, jenis: 'Lunas' },
  ]);
  cek('AJ konversi TU Cash: TU-tanggal tampil, tanggal pelunasan di bawah LUNAS',
    konv.filter((f) => f.l).map((f) => f.l + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'), 'TU-18/12|LUNAS/22/12/26');
  // TU + CASH: tanggal pelunasan sudah di baris CASH, label polos.
  const tuCash = kakiBon([barisAj(10000000), barisAj(5000000)], [
    { tgl: '2026-12-18', metode: 'Cash', jumlah: 10000000, jenis: 'TU' },
    { tgl: '2026-12-22', metode: 'Cash', jumlah: 5000000, jenis: 'Lunas' },
  ]);
  cek('AJ TU+CASH: LUNAS tanpa tanggal di bawah tidak dobel', tuCash.find((f) => f.l === 'LUNAS')?.tglDiBawahLabel, undefined);
  cek('AJ TU+Cash: Cash tanggal saja tampil', tuCash.some((f) => f.l === '22/12/26'), true);
}

console.log('=== Skenario AK: TF dobel grup P+D yatim, nama slash (Sugianto/Bg 22 Des) ===');
{
  // Screenshot Jamalul: 1 transaksi Ori 8.280.000, TF-17/12 tampil
  // -16.560.000, SISA -8.280.000, tanpa LUNAS. Grupnya 2 baris
  // P+D masing-masing 8.280.000, baris D target Diluar-nya sudah
  // tidak ada. Nama slash nama asli satu orang, tidak dipecah.
  cek('AK Sugianto/Bg nama sendiri', namaInduk('Sugianto/Bg'), 'Sugianto/Bg');
  const item = [trx('ak1', 'Sugianto/Bg', '2026-12-16', 8280000, 3401)];
  const barisAk = [{ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: 82800, potongan: 0, kunciItem: 'P:ak1', potonganPerBaris: true, lunas: true }];
  const kakiAk = (pays, diluar = []) => {
    const alok = buatAlokasi(pays, item.slice(), diluar);
    const cic = cicilanBonDariPembayaran(barisAk, pays, alok, pays.map((p) => p.id));
    return { cic, kaki: kakiBon(barisAk, cic).filter((f) => f.l) };
  };
  const grupPd = [
    pay('akP', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3411, { metode: 'TF', target_ids: ['ak1'], grup_id: 'gAk' }),
    pay('akD', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3412, { metode: 'TF', kind: 'D', target_ids: ['diluar-hilang'], grup_id: 'gAk' }),
  ];
  const pd = kakiAk(grupPd);
  cek('AK grup P+D yatim: cicilan TF asli sekali', pd.cic.map((c) => c.jumlah).join(','), '8280000');
  cek('AK grup P+D yatim: LUNAS tanggal di bawahnya, tanpa TF/SISA dobel',
    pd.kaki.map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'),
    'LUNAS=8.280.000/TF-17/12');
  // Varian baris D targetnya id transaksi Pengecer (sisi salah).
  const grupPdSalahSisi = [grupPd[0],
    pay('akD2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3413, { metode: 'TF', kind: 'D', target_ids: ['ak1'], grup_id: 'gAk' })];
  cek('AK baris D target sisi salah: cicilan sekali',
    kakiAk(grupPdSalahSisi).cic.map((c) => c.jumlah).join(','), '8280000');
  // Representasi dobel dua baris P target sama satu grup.
  const grupDob = [grupPd[0],
    pay('akP2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3414, { metode: 'TF', target_ids: ['ak1'], grup_id: 'gAk' })];
  cek('AK dua baris P target sama: cicilan sekali',
    kakiAk(grupDob).cic.map((c) => c.jumlah).join(','), '8280000');
  // Id pembayaran yang sama muncul dua kali di array.
  cek('AK id pembayaran dobel di array: cicilan sekali',
    kakiAk([grupPd[0], grupPd[0]]).cic.map((c) => c.jumlah).join(','), '8280000');
  // Grup P+D sah, Diluar cermin masih ada, editor mengeluarkan
  // baris Diluar: cicilan porsi tampil saja, LUNAS benar.
  const diluarAk = [{ id: 'akd1', nama: 'Sugianto/Bg', hari: '2026-12-16', mode: 'nominal', nominal: 8280000, items: [], id_lama: '3402' }];
  const grupSah = [grupPd[0],
    pay('akD3', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3415, { metode: 'TF', kind: 'D', target_ids: ['akd1'], grup_id: 'gAk' })];
  const alokSah = buatAlokasi(grupSah, item.slice(), diluarAk.slice());
  const rowsMentahAk = [...barisAk,
    { tgl: '2026-12-16', desk: 'Ori', qty: null, harga: null, nominal: 8280000, potongan: 0, kunciItem: 'D:akd1', lunas: true }];
  const cicEditor = cicilanDariBarisTampil(rowsMentahAk, barisAk, alokSah, grupSah);
  cek('AK editor 1 dari 2 baris P+D sah: cicilan porsi tampil',
    cicEditor.map((c) => c.jumlah).join(','), '8280000');
  cek('AK editor: LUNAS tanggal di bawahnya',
    kakiBon(barisAk, cicEditor).filter((f) => f.l).map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'),
    'LUNAS=8.280.000/TF-17/12');
  // Penjaga: kelebihan bayar sungguhan satu baris tetap tampil
  // penuh sebagai SISA minus, tidak dipangkas penjaga dobel.
  const lebih = kakiAk([
    pay('akLebih', 'Sugianto/Bg', '2026-12-17', 10000000, 'Lunas', 3416, { metode: 'TF', target_ids: ['ak1'], grup_id: 'gAkLebih' }),
  ]);
  cek('AK kelebihan bayar sungguhan: cicilan penuh', lebih.cic.map((c) => c.jumlah).join(','), '10000000');
  cek('AK kelebihan bayar sungguhan: SISA minus tetap',
    lebih.kaki.map((f) => f.l + '=' + f.v).join('|'), 'TF-17/12=- 10.000.000|SISA=-1.720.000');
}

console.log('=== Skenario AL: audit ulang dobel/yatim/tukar (22 Des) ===');
{
  const barisAl = (id, total, pot = 0, lunas = true) => ({ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: total / 100, potongan: pot, kunciItem: 'P:' + id, potonganPerBaris: true, lunas });
  const kakiAl = (items, diluar, pays, rows, payIds) => {
    const alok = buatAlokasi(pays.slice(), items.slice(), diluar.slice());
    const cic = cicilanBonDariPembayaran(rows, pays, alok, payIds ?? pays.map((x) => x.id));
    return { alok, cic, kaki: kakiBon(rows, cic).filter((f) => f.l) };
  };
  // Yatim D target Diluar orang lain yang ADA: bukan uang bon ini.
  const yatimOrang = kakiAl([trx('al1', 'Sugianto/Bg', '2026-12-16', 8280000, 3501)],
    [{ id: 'ald1', nama: 'OrangLain', hari: '2026-12-16', mode: 'nominal', nominal: 8280000, items: [], id_lama: '3502' }],
    [pay('alp1', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3511, { metode: 'TF', target_ids: ['al1'], grup_id: 'gAl' }),
     pay('alp2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3512, { metode: 'TF', kind: 'D', target_ids: ['ald1'], grup_id: 'gAl' })],
    [barisAl('al1', 8280000)]);
  cek('AL yatim target orang lain: LUNAS sekali', yatimOrang.kaki.map((f) => f.l + '=' + f.v).join('|'), 'LUNAS=8.280.000');
  cek('AL penjaga sah: yatim tidak sah, baris asli sah',
    [...idBarisUangPembayaran([pay('alp1', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3511, { metode: 'TF', target_ids: ['al1'], grup_id: 'gAl' }),
      pay('alp2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3512, { metode: 'TF', kind: 'D', target_ids: ['ald1'], grup_id: 'gAl' })], yatimOrang.alok)].join(','), 'alp1');
  // Representasi dobel beda metode/tanggal satu grup.
  for (const [label, ekstra] of [['beda metode', { metode: 'TF' }], ['beda tanggal', { tgl: '2026-12-18' }]]) {
    const dob = kakiAl([trx('al2', 'Budi', '2026-12-16', 5000000, 3521)], [],
      [pay('aldob1', 'Budi', '2026-12-17', 5000000, 'Lunas', 3522, { target_ids: ['al2'], grup_id: 'gAlDob' }),
       pay('aldob2', 'Budi', ekstra.tgl || '2026-12-17', 5000000, 'Lunas', 3523, { metode: ekstra.metode || 'Cash', target_ids: ['al2'], grup_id: 'gAlDob' })],
      [barisAl('al2', 5000000)]);
    cek('AL dobel ' + label + ': cicilan sekali', dob.cic.map((c) => c.jumlah).join(','), '5000000');
  }
  // Dua baris sah beda metode menutup item 10jt: keduanya uang asli.
  const duaMetode = kakiAl([trx('al3', 'Budi', '2026-12-16', 10000000, 3531)], [],
    [pay('al3a', 'Budi', '2026-12-17', 5000000, 'Lunas', 3532, { metode: 'TF', target_ids: ['al3'], grup_id: 'gAl3' }),
     pay('al3b', 'Budi', '2026-12-17', 5000000, 'Lunas', 3533, { metode: 'Cash', target_ids: ['al3'], grup_id: 'gAl3' })],
    [barisAl('al3', 10000000)]);
  cek('AL TF+Cash sah: LUNAS 10jt', duaMetode.kaki.map((f) => f.l + '=' + f.v).join('|'), 'TF-17/12=- 5.000.000|17/12/26=- 5.000.000|LUNAS=10.000.000');
  // P+D tanpa target masing-masing penuh: sekali.
  const pdKosong = kakiAl([trx('al4', 'Budi', '2026-12-16', 5000000, 3541)], [],
    [pay('al4a', 'Budi', '2026-12-17', 5000000, 'TU', 3542, { grup_id: 'gAl4' }),
     pay('al4b', 'Budi', '2026-12-17', 5000000, 'TU', 3543, { kind: 'D', grup_id: 'gAl4' })],
    [barisAl('al4', 5000000, 0, false)]);
  cek('AL TU Cash P+D tanpa target: TU-tanggal sekali SISA 0', pdKosong.kaki.map((f) => f.l + '=' + f.v).join('|'), 'TU-17/12=- 5.000.000|SISA=0');
  // Penyeimbang salinan sisi D tidak mengurangi dua kali.
  const penyeimbang = kakiAl(
    [trx('al5a', 'Budi', '2026-12-16', 10000000, 3551), trx('al5b', 'Budi', '2026-12-16', 5636000, 3552)], [],
    [pay('altu5', 'Budi', '2026-12-13', 10000000, 'TU', 3553),
     pay('al5p1', 'Budi', '2026-12-16', 9964000, 'Lunas', 3554, { potongan: true, target_ids: ['al5a'], grup_id: 'gAl5' }),
     pay('al5p2', 'Budi', '2026-12-16', 5636000, 'Lunas', 3555, { target_ids: ['al5b'], grup_id: 'gAl5' }),
     pay('al5n1', 'Budi', '2026-12-16', -36000, 'TU', 3556, { grup_id: 'gAl5' }),
     pay('al5n2', 'Budi', '2026-12-16', -36000, 'TU', 3557, { kind: 'D', metode: 'TF', tgl: '2026-12-17', grup_id: 'gAl5' })],
    [barisAl('al5a', 10000000, 36000), barisAl('al5b', 5636000)]);
  cek('AL penyeimbang salinan: CASH asli 5,6jt LUNAS pas',
    penyeimbang.kaki.map((f) => f.l + '=' + f.v).join('|'),
    'JUMLAH=15.636.000|TU-13/12=- 10.000.000|16/12/26=- 5.600.000|Disc•=- 36.000|LUNAS=15.600.000');
  // Kelebihan grup tidak bocor ke editor subset.
  const itemLebih = [trx('al6a', 'Budi', '2026-12-16', 6000000, 3561), trx('al6b', 'Budi', '2026-12-16', 4000000, 3562)];
  const payLebih = [pay('al6p', 'Budi', '2026-12-17', 12000000, 'Lunas', 3563, { target_ids: ['al6a', 'al6b'], grup_id: 'gAl6' })];
  const alokLebih = buatAlokasi(payLebih.slice(), itemLebih.slice(), []);
  const rowsLebih = [barisAl('al6a', 6000000), barisAl('al6b', 4000000)];
  cek('AL kelebihan editor keluar B: cicilan A rincian saja',
    cicilanDariBarisTampil(rowsLebih, [rowsLebih[0]], alokLebih, payLebih).map((c) => c.jumlah).join(','), '6000000');
  // Baris orang lain menyentuh target tidak melahirkan LUNAS palsu.
  const orangLain = kakiAl([trx('al7', 'Budi', '2026-12-16', 5000000, 3571)], [],
    [pay('al7p', 'Citra', '2026-12-17', 5000000, 'Lunas', 3572, { target_ids: ['al7'], grup_id: 'gAl7' })],
    [barisAl('al7', 5000000, 0, false)]);
  cek('AL baris orang lain: tanpa cicilan/LUNAS palsu', orangLain.cic.length + '/' + orangLain.kaki.length, '0/0');
  // TU sebagian + cash kelebihan: kelebihan tidak ditelan deteksi konversi.
  const tuCashLebih = kakiAl([trx('al8', 'Budi', '2026-12-16', 10000000, 3581)], [],
    [pay('altu8', 'Budi', '2026-12-13', 6000000, 'TU', 3582),
     pay('al8p', 'Budi', '2026-12-16', 5000000, 'Lunas', 3583, { target_ids: ['al8'], grup_id: 'gAl8' })],
    [barisAl('al8', 10000000)]);
  cek('AL TU+cash lebih: SISA minus kelebihan tampil',
    tuCashLebih.kaki.map((f) => f.l + '=' + f.v).join('|'),
    'TU-13/12=- 6.000.000|16/12/26=- 5.000.000|SISA=-1.000.000');
  cek('AL uang tunai baris cash biasa utuh', uangTunaiBarisLunas(pay('al8p', 'Budi', '2026-12-16', 5000000, 'Lunas', 3583, { target_ids: ['al8'] }), tuCashLebih.alok), 5000000);
  // Saldo TU warisan menutup transaksi berikut: TU tampil di bonnya.
  const itemSaldo = [trx('al9a', 'Budi', '2026-12-10', 8000000, 3591), trx('al9b', 'Budi', '2026-12-20', 2000000, 3592)];
  const paySaldo = [
    pay('al9p', 'Budi', '2026-12-17', 10000000, 'Lunas', 3593, { target_ids: ['al9a'], grup_id: 'gAl9' }),
    pay('al9s', 'Budi', '2026-12-17', 2000000, 'TU', 3594, { grup_id: 'gAl9' }),
  ];
  const bonSaldo = kakiAl(itemSaldo, [], paySaldo, [barisAl('al9b', 2000000, 0, false)], paySaldo.map((x) => x.id));
  cek('AL saldo TU Cash bon berikut: TU-tanggal tampil SISA 0',
    bonSaldo.kaki.map((f) => f.l + '=' + f.v).join('|'), 'TU-17/12=- 2.000.000|SISA=0');
  // Tukar sesudah lunas berpotongan tidak menyerap POTONGAN.
  const tukarSesudah = kakiBon([barisAl('al10', 10000000, 1000000)],
    [{ tgl: '2026-12-17', metode: 'Cash', jumlah: 9000000, jenis: 'Lunas' }],
    [{ desk: 'Spa', qty: 10, harga: 50000 }]).filter((f) => f.l);
  cek('AL tukar sesudah lunas potongan: SISA minus, bukan LUNAS naik',
    tukarSesudah.map((f) => f.l + '=' + f.v).join('|'),
    '17/12/26=- 9.000.000|JUMLAH=500.000|Disc•=- 1.000.000|SISA=-500.000');
  // POTONGAN kaki data dobel Bandi = 0 untuk skala jumlah bayar baris.
  cek('AL potongan kaki dobel Bandi nol',
    potonganTampilKaki([barisAl('al11a', 10000000, 10000), barisAl('al11b', 5920000, 10000)],
      [{ tgl: '2026-12-11', metode: 'Cash', jumlah: 10000000, jenis: 'TU' },
       { tgl: '2026-12-13', metode: 'Cash', jumlah: 5920000, jenis: 'Lunas' }]), 0);
  // Diluar banyak item: jumlah bayar sub-baris hasil bagi tidak tampil.
  const diluarMulti = buatBarisDiluar(
    { id: 'aldm', nama: 'Budi', hari: '2026-12-16', mode: 'item', nominal: 0,
      items: [{ nama: 'Spa', berat: 10, harga: 100000 }, { nama: 'Ori', berat: 10, harga: 100000 }] },
    100000, '', true);
  cek('AL Diluar multi jumlah bayar sub-baris sembunyi',
    diluarMulti.map((r) => String(jumlahBayarBaris(r, diluarMulti.length))).join(','), 'undefined,undefined');
  // Tanggal penanda Rp0 beda tanggal cash tetap tampil di bawah LUNAS.
  const tglPenanda = kakiBon([barisAl('al12', 10000000)],
    [{ tgl: '2026-12-12', metode: 'Cash', jumlah: 10000000, jenis: 'Lunas' },
     { tgl: '2026-12-15', metode: 'Cash', jumlah: 0, jenis: 'Lunas' }]).find((f) => f.l === 'LUNAS');
  cek('AL tanggal cash+penanda di bawah LUNAS', tglPenanda?.tglDiBawahLabel, '12/12/26 · 15/12/26');
}


console.log('=== Skenario AM: baris se-grup target item luar bon (Sugianto/Bg 22 Des 06:21) ===');
{
  // Sesudah Reload masih TF -16.560.000/SISA -8.280.000 padahal
  // grup Pembayaran per orang benar 8.280.000: baris kedua se-grup
  // nama lain, target Diluar total 0 yang ditutupnya (penutup sah,
  // tanpa rincian Lunas). Perluasan grup bonSiklus menyeretnya,
  // penyebut rincian hanya item tampil, kelebihannya terbaca milik
  // bon ini. Seed payIds hanya baris grup yang diketuk (p1).
  const itemAm = [trx('am1', 'Sugianto/Bg', '2026-12-09', 8280000, 3601)];
  const barisAm = [{ tgl: '2026-12-09', desk: 'Ori', qty: 120, harga: 69000, potongan: 0, kunciItem: 'P:am1', potonganPerBaris: true, lunas: true }];
  const diluarAm = [{ id: 'amd1', nama: 'Lain', hari: '2026-12-09', mode: 'nominal', nominal: 0, items: [], id_lama: '3602' }];
  const paysAm = [
    pay('amp1', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3611, { metode: 'TF', target_ids: ['am1'], grup_id: 'gAm' }),
    pay('amp2', 'Lain', '2026-12-17', 8280000, 'Lunas', 3612, { metode: 'TF', kind: 'D', target_ids: ['amd1'], grup_id: 'gAm' }),
  ];
  const alokAm = buatAlokasi(paysAm.slice(), itemAm.slice(), diluarAm.slice());
  const cicAm = cicilanBonDariPembayaran(barisAm, paysAm, alokAm, ['amp1']);
  cek('AM baris luar bon se-grup: cicilan TF sekali', cicAm.map((c) => c.jumlah).join(','), '8280000');
  cek('AM baris luar bon se-grup: LUNAS tanggal di bawahnya, tanpa TF/SISA dobel',
    kakiBon(barisAm, cicAm).filter((f) => f.l)
      .map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'),
    'LUNAS=8.280.000/TF-17/12');
  // Varian konversi: item luar tertutup TU, baris Lunas se-grup
  // sebesar totalnya tanpa rincian Lunas — uangnya bukan bon ini.
  const diluarKonv = [{ id: 'amd2', nama: 'Lain', hari: '2026-12-09', mode: 'nominal', nominal: 8280000, items: [], id_lama: '3603' }];
  const paysKonv = [
    pay('amtu', 'Lain', '2026-12-10', 8280000, 'TU', 3613, { kind: 'D' }),
    ...paysAm.slice(0, 1),
    pay('amp3', 'Lain', '2026-12-17', 8280000, 'Lunas', 3614, { metode: 'TF', kind: 'D', target_ids: ['amd2'], grup_id: 'gAm' }),
  ];
  const alokKonv = buatAlokasi(paysKonv.slice(), itemAm.slice(), diluarKonv.slice());
  cek('AM konversi item luar se-grup: cicilan TF sekali',
    cicilanBonDariPembayaran(barisAm, paysKonv, alokKonv, ['amp1']).map((c) => c.jumlah).join(','), '8280000');
  // Varian TU: TU se-grup target item luar total 0 tidak menggandakan TU bon ini.
  const paysTu = [
    pay('amtu1', 'Sugianto/Bg', '2026-12-17', 8280000, 'TU', 3615, { metode: 'TF', target_ids: ['am1'], grup_id: 'gAmTu' }),
    pay('amtu2', 'Lain', '2026-12-17', 8280000, 'TU', 3616, { metode: 'TF', kind: 'D', target_ids: ['amd1'], grup_id: 'gAmTu' }),
  ];
  const alokTu = buatAlokasi(paysTu.slice(), itemAm.slice(), diluarAm.slice());
  const barisTu = [{ ...barisAm[0], lunas: false }];
  cek('AM TU item luar se-grup: TU sekali',
    cicilanBonDariPembayaran(barisTu, paysTu, alokTu, ['amtu1']).map((c) => c.jumlah).join(','), '8280000');
}

console.log('=== Skenario AN: pembayaran terhapus tidak dihitung (Sugianto/Bg 22 Des) ===');
{
  // Data mentah: TF Lunas 17/12 8.280.000 hanya SATU aktif, dua
  // lain dihapus=true (se-grup dan beda grup, target sama). Bon di
  // HP tampil TF -16.560.000: baris terhapus dari cache lama ikut
  // terhitung. Semua derivasi harus menyaringnya sendiri.
  const itemAn = [trx('an1', 'Sugianto/Bg', '2026-12-09', 8280000, 3701)];
  const barisAn = [{ tgl: '2026-12-09', desk: 'Ori', qty: 120, harga: 69000, potongan: 0, kunciItem: 'P:an1', potonganPerBaris: true, lunas: true }];
  const paysAn = [
    pay('anp1', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3711, { metode: 'TF', target_ids: ['an1'], grup_id: 'gAn' }),
    pay('anp2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3712, { metode: 'TF', target_ids: ['an1'], grup_id: 'gAn', dihapus: true }),
    pay('anp3', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3713, { metode: 'TF', target_ids: ['an1'], grup_id: 'gAnLain', dihapus: true }),
  ];
  const alokAn = buatAlokasi(paysAn.slice(), itemAn.slice(), []);
  cek('AN alokasi: item lunas oleh pembayaran aktif saja', alokAn.trx.get('an1')?.lunasPayId, 'anp1');
  cek('AN uang sah: hanya pembayaran aktif', [...idBarisUangPembayaran(paysAn, alokAn)].join(','), 'anp1');
  const cicAn = cicilanBonDariPembayaran(barisAn, paysAn, alokAn, ['anp1', 'anp2', 'anp3']);
  cek('AN cicilan TF sekali, bukan dobel terhapus', cicAn.map((c) => c.jumlah).join(','), '8280000');
  cek('AN kaki LUNAS tanggal di bawahnya, tanpa TF/SISA dobel',
    kakiBon(barisAn, cicAn).filter((f) => f.l)
      .map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'),
    'LUNAS=8.280.000/TF-17/12');
  cek('AN uang tunai baris terhapus nol', uangTunaiBarisLunas(paysAn[1], alokAn), 0);
  // TU terhapus tidak menutup tagihan; transaksi terhapus tidak
  // ikut alokasi; barisHidup mempertahankan referensi array bersih.
  const paysTuHapus = [pay('antu', 'Budi', '2026-12-10', 5000000, 'TU', 3721, { dihapus: true })];
  const alokTuHapus = buatAlokasi(paysTuHapus.slice(), [trx('an2', 'Budi', '2026-12-09', 5000000, 3702)], []);
  cek('AN TU terhapus: tagihan tetap terbuka', sisaTrx(trx('an2', 'Budi', '2026-12-09', 5000000, 3702), alokTuHapus), 5000000);
  const bersih = [paysAn[0]];
  cek('AN barisHidup array bersih referensi sama', barisHidup(bersih) === bersih, true);
}


console.log('=== Skenario AO: hapus pembayaran lalu bayar lagi tidak dobel (Sugianto/Bg 22 Des) ===');
{
  // Jamalul hapus pembayaran di Penjualan, di menu Pembayaran masih
  // muncul tanpa kata lunas, lalu bayar lagi: TF jadi dobel
  // 16.560.000. Salinan lama (sudah dihapus di server) masih hidup
  // di cache HP sebagai aktif berdampingan bayar ulangnya, beda
  // grup, persis sama jumlah/target. Uang sah hanya satu.
  const itemAo = [trx('ao1', 'Sugianto/Bg', '2026-12-09', 8280000, 3801)];
  const barisAo = [{ tgl: '2026-12-09', desk: 'Ori', qty: 120, harga: 69000, potongan: 0, kunciItem: 'P:ao1', potonganPerBaris: true, lunas: true }];
  const paysAo = [
    pay('aop1', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3811, { metode: 'TF', target_ids: ['ao1'], grup_id: 'gAoLama' }),
    pay('aop2', 'Sugianto/Bg', '2026-12-17', 8280000, 'Lunas', 3812, { metode: 'TF', target_ids: ['ao1'], grup_id: 'gAoBaru' }),
  ];
  const alokAo = buatAlokasi(paysAo.slice(), itemAo.slice(), []);
  cek('AO uang sah: salinan persis beda grup hanya satu', [...idBarisUangPembayaran(paysAo, alokAo)].length, 1);
  const cicAo = cicilanBonDariPembayaran(barisAo, paysAo, alokAo, ['aop1', 'aop2']);
  cek('AO cicilan TF sekali sesudah hapus+balayar lagi', cicAo.map((c) => c.jumlah).join(','), '8280000');
  cek('AO kaki LUNAS tanggal di bawahnya, tanpa TF/SISA dobel',
    kakiBon(barisAo, cicAo).filter((f) => f.l)
      .map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|'),
    'LUNAS=8.280.000/TF-17/12');
  // Varian TU+cash: salinan cash pelunasan beda grup persis sama
  // tidak menggandakan cash (TU 5jt + cash 3.280.000 menutup 8.280.000).
  const paysAoTu = [
    pay('aotu', 'Sugianto/Bg', '2026-12-10', 5000000, 'TU', 3821, { metode: 'TF' }),
    pay('aoc1', 'Sugianto/Bg', '2026-12-17', 3280000, 'Lunas', 3822, { metode: 'TF', target_ids: ['ao1'], grup_id: 'gAoTuLama' }),
    pay('aoc2', 'Sugianto/Bg', '2026-12-17', 3280000, 'Lunas', 3823, { metode: 'TF', target_ids: ['ao1'], grup_id: 'gAoTuBaru' }),
  ];
  const alokAoTu = buatAlokasi(paysAoTu.slice(), itemAo.slice(), []);
  const cicAoTu = cicilanBonDariPembayaran(barisAo, paysAoTu, alokAoTu, ['aotu', 'aoc1', 'aoc2']);
  cek('AO TU+cash salinan cash beda grup: TU + cash sekali',
    cicAoTu.map((c) => c.jumlah).sort((a, b) => a - b).join(','), '3280000,5000000');
  // Kelebihan bayar SATU baris tetap tampil penuh SISA minus.
  const paysAoLebih = [
    pay('aol1', 'Sugianto/Bg', '2026-12-17', 9000000, 'Lunas', 3831, { metode: 'TF', target_ids: ['ao1'], grup_id: 'gAoLebih' }),
  ];
  const alokAoLebih = buatAlokasi(paysAoLebih.slice(), itemAo.slice(), []);
  const cicAoLebih = cicilanBonDariPembayaran(barisAo, paysAoLebih, alokAoLebih, ['aol1']);
  cek('AO kelebihan satu baris tetap penuh', cicAoLebih.map((c) => c.jumlah).join(','), '9000000');
}


console.log('=== Skenario AP: TF-tanggal, TU Cash TU-tanggal, Lunas Cash tanggal saja (Jamalul 22 Des) ===');
{
  const barisAp = (total) => ({ tgl: '2026-12-16', desk: 'Ori', qty: 100, harga: total / 100, potongan: 0, kunciItem: 'P:ap' + total, lunas: true });
  const labelAp = (kaki) => kaki.filter((f) => f.l)
    .map((f) => f.l + '=' + f.v + (f.tglDiBawahLabel ? '/' + f.tglDiBawahLabel : '')).join('|');
  // Empat kombinasi: TF TU, TF Lunas, Cash TU, Cash Lunas.
  const empat = kakiBon([barisAp(10000000)], [
    { tgl: '2026-12-10', metode: 'TF', jumlah: 3000000, jenis: 'TU' },
    { tgl: '2026-12-12', metode: 'TF', jumlah: 2000000, jenis: 'Lunas' },
    { tgl: '2026-12-14', metode: 'Cash', jumlah: 3000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 2000000, jenis: 'Lunas' },
  ]);
  cek('AP TF TU/Lunas TF-tanggal, TU Cash TU-tanggal, Lunas Cash tanggal saja', labelAp(empat),
    'TF-10/12=- 3.000.000|TF-12/12=- 2.000.000|TU-14/12=- 3.000.000|16/12/26=- 2.000.000|LUNAS=10.000.000');
  // Metode+ tanggal sama TU vs Lunas: keterangan sama, nominal tetap
  // dua baris tidak menyatu (Cash maupun TF).
  const samaCash = kakiBon([barisAp(10000000)], [
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 6000000, jenis: 'TU' },
    { tgl: '2026-12-16', metode: 'Cash', jumlah: 4000000, jenis: 'Lunas' },
  ]);
  cek('AP Cash TU+Lunas tanggal sama TU-tanggal dan tanggal saja', labelAp(samaCash),
    'TU-16/12=- 6.000.000|16/12/26=- 4.000.000|LUNAS=10.000.000');
  // Langsung lunas satu pembayaran: baris disembunyikan, keterangan
  // di bawah LUNAS tetap TF-tanggal untuk TF, tanggal saja Cash.
  const langsungTf = kakiBon([barisAp(10000000)],
    [{ tgl: '2026-12-17', metode: 'Tf', jumlah: 10000000, jenis: 'Lunas' }]);
  cek('AP langsung TF: TF-tanggal di bawah LUNAS', labelAp(langsungTf), 'LUNAS=10.000.000/TF-17/12');
  const langsungCash = kakiBon([barisAp(10000000)],
    [{ tgl: '2026-12-17', metode: 'Cash', jumlah: 10000000, jenis: 'Lunas' }]);
  cek('AP langsung Cash: tanggal saja di bawah LUNAS', labelAp(langsungCash), 'LUNAS=10.000.000/17/12/26');
  // TU belum lunas: TF tetap TF-tanggal, Cash TU-tanggal, SISA.
  const tuTfSisa = kakiBon([{ ...barisAp(10000000), lunas: false }],
    [{ tgl: '2026-12-10', metode: 'TF', jumlah: 4000000, jenis: 'TU' }]);
  cek('AP TU TF belum lunas TF-tanggal + SISA', labelAp(tuTfSisa), 'TF-10/12=- 4.000.000|SISA=6.000.000');
  const tuCashSisa = kakiBon([{ ...barisAp(10000000), lunas: false }],
    [{ tgl: '2026-12-10', metode: 'Cash', jumlah: 4000000, jenis: 'TU' }]);
  cek('AP TU Cash belum lunas TU-tanggal + SISA', labelAp(tuCashSisa), 'TU-10/12=- 4.000.000|SISA=6.000.000');
}

console.log(gagal ? `\nHASIL: ${gagal} GAGAL` : '\nHASIL: SEMUA LULUS');
process.exit(gagal ? 1 : 0);

