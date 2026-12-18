// Uji mandiri logika popup Bayar/Edit Bayar ATS-TSURAYYA.
// Memakai mesin asli src/lib/hitung.ts (hasil compile) + replika
// rumus popup dari CrudPenjualan.tsx (grup total tampil, isian
// Jumlah masukEdit, daftar centang mode edit, simpan pecah).
const { buatAlokasi, sisaTrx, sisaDiluar, totalDiluar, kunciNama } = require('./hitung.js');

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
// --- Replika: isian Jumlah saat masukEdit (barisKonversi) ---
function jumlahEdit(rows, semua) {
  const idsRows = new Set(rows.map((r) => r.id));
  const alokEdit = buatAlokasi(semua.pembayaran.filter((p) => !idsRows.has(p.id)), semua.trx, semua.diluar);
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
  // Potongan TU pertama menutup selisih (sisa - Jumlah), kelebihan
  // di atas selisih jadi saldo berikutnya (17 Des 07:03 + 12:42).
  // Dua baris TU terpisah se-grup: penyeimbang negatif + saldo
  // positif; digabung bersih membuat kelebihan hilang.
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
    const intiPays = semua.pembayaran.filter((p) => kunciNama(p.nama) === k && p.kind === side && inti.has(p.grup_id ?? p.id));
    if (intiPays.length) {
      const tglMax = intiPays.reduce((a, p) => ((p.tgl ?? '') > a ? (p.tgl ?? '') : a), '');
      const itemSentuh = new Set();
      for (const p of intiPays) for (const id of penuh.perBayar.get(p.id) ?? []) itemSentuh.add(id);
      const hariItem = (id) => semua.trx.find((t) => t.id === id)?.hari ?? '';
      for (const p of semua.pembayaran) {
        if (kunciNama(p.nama) !== k || p.kind !== side) continue;
        const gk = p.grup_id ?? p.id;
        if (inti.has(gk)) continue;
        if (tglMax && (p.tgl ?? '') > tglMax) continue;
        const ids = penuh.perBayar.get(p.id) ?? [];
        if (ids.some((id) => itemSentuh.has(id) && (!tglMax || hariItem(id) <= tglMax))) inti.add(gk);
      }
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
console.log('=== Skenario P: potongan TU jadi saldo transaksi berikutnya (17 Des 07:03) ===');
{
  // A 1.000.000 tertutup TU penuh, B 500.000 bersisa, C 300.000
  // transaksi berikutnya. Jamalul mengisi Jumlah = sisa penuh B
  // (500.000) dan memasang potongan 20.000 di A: potongan menempel
  // di A (tidak pindah ke B), uang tunai tersimpan persis 500.000,
  // kelebihan TU 20.000 jadi saldo menutup C sebagian.
  const A = trx('pa', 'H. SK', '2026-12-10', 1000000, 801, 'Ori');
  const B = trx('pb', 'H. SK', '2026-12-11', 500000, 802, 'Spa');
  const C = trx('pc', 'H. SK', '2026-12-15', 300000, 803, 'Sp');
  const tu = pay('tuP', 'H. SK', '2026-12-12', 1000000, 'TU', 811);
  const terpilih = [
    { key: 'Ppa', rid: 'pa', side: 'P', sisa: 0, total: 1000000, status: 'TU' },
    { key: 'Ppb', rid: 'pb', side: 'P', sisa: 500000, total: 500000, status: 'Belum' },
  ];
  const grup = simpanPecah('H. SK', '2026-12-16', terpilih, { Ppa: 20000, Ppb: 0 }, 'gP');
  const semua = { pembayaran: [tu, ...grup], trx: [A, B, C], diluar: [] };
  const penuh = buatAlokasi(semua.pembayaran.slice(), semua.trx.slice(), []);
  cek('P A lunas', penuh.trx.get('pa').lunas, true);
  cek('P potongan menempel di A', penuh.trx.get('pa').potongan, 20000);
  cek('P B lunas', penuh.trx.get('pb').lunas, true);
  cek('P potongan TIDAK pindah ke B', penuh.trx.get('pb').potongan, 0);
  cek('P C sisa setelah saldo TU', sisaTrx(C, penuh), 280000);
  cek('P C status TU', penuh.trx.get('pc').status, 'TU');
  cek('P riwayat tampil = uang tunai persis', totalTampil(grup, penuh), 500000);
  cek('P isian Jumlah edit = uang tunai persis', jumlahEdit(grup, semua), 500000);
  const daftar = daftarEdit(grup, semua);
  cek('P daftar edit memuat A', daftar.some((i) => i.rid === 'pa'), true);
  cek('P daftar edit memuat B', daftar.some((i) => i.rid === 'pb'), true);
  cek('P daftar edit TIDAK menyeret C', daftar.some((i) => i.rid === 'pc'), false);
  // Hapus grup pelunasan: saldo ikut hilang, C utuh lagi.
  const sesudahHapus = buatAlokasi([tu], [A, B, C], []);
  cek('P hapus grup: C sisa utuh lagi', sisaTrx(C, sesudahHapus), 300000);
  cek('P hapus grup: B sisa kembali', sisaTrx(B, sesudahHapus), 500000);
  // Campuran: potongan B 10.000 mengurangi tunai (Jumlah 490.000),
  // potongan A 20.000 tetap jadi saldo C.
  const grup2 = simpanPecah('H. SK', '2026-12-16', terpilih, { Ppa: 20000, Ppb: 10000 }, 'gP2');
  const semua2 = { pembayaran: [tu, ...grup2], trx: [A, B, C], diluar: [] };
  const penuh2 = buatAlokasi(semua2.pembayaran.slice(), semua2.trx.slice(), []);
  cek('P2 potongan B tetap di B', penuh2.trx.get('pb').potongan, 10000);
  cek('P2 riwayat tampil = 490.000', totalTampil(grup2, penuh2), 490000);
  cek('P2 isian Jumlah edit = 490.000', jumlahEdit(grup2, semua2), 490000);
  cek('P2 C sisa setelah saldo TU', sisaTrx(C, penuh2), 280000);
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
  // Kelebihan: potongan TU 50.000, selisih 36.000 -> saldo 14.000 ke C.
  const grup2 = simpanPecah('H. SK', '2026-12-16', terpilih, { Pqa: 50000, Pqb: 0 }, 'gQ2', 5600000);
  const semua2 = { pembayaran: [tu, ...grup2], trx: [A, B, C], diluar: [] };
  const penuh2 = buatAlokasi(semua2.pembayaran.slice(), semua2.trx.slice(), []);
  cek('Q2 potongan A 50.000', penuh2.trx.get('qa').potongan, 50000);
  cek('Q2 C sisa setelah saldo 14.000', sisaTrx(C, penuh2), 286000);
  cek('Q2 riwayat tampil = 5.600.000', totalTampil(grup2, penuh2), 5600000);
  cek('Q2 Pembayaran Bon = 5.600.000', totalBonGrup(grup2, penuh2, semua2.pembayaran), 5600000);
  cek('Q2 isian Jumlah edit = 5.600.000', jumlahEdit(grup2, semua2), 5600000);
  // Campuran: potongan TU 50.000 + potongan bersisa 10.000,
  // selisih 36.000 -> kelebihan 24.000 jadi saldo C.
  const grup3 = simpanPecah('H. SK', '2026-12-16', terpilih, { Pqa: 50000, Pqb: 10000 }, 'gQ3', 5600000);
  const semua3 = { pembayaran: [tu, ...grup3], trx: [A, B, C], diluar: [] };
  const penuh3 = buatAlokasi(semua3.pembayaran.slice(), semua3.trx.slice(), []);
  cek('Q3 potongan B tetap 10.000', penuh3.trx.get('qb').potongan, 10000);
  cek('Q3 C sisa setelah saldo 24.000', sisaTrx(C, penuh3), 276000);
  cek('Q3 riwayat tampil = 5.600.000', totalTampil(grup3, penuh3), 5600000);
  cek('Q3 isian Jumlah edit = 5.600.000', jumlahEdit(grup3, semua3), 5600000);
  // Hapus grup: semua kembali seperti sebelum pelunasan.
  const sesudahHapus = buatAlokasi([tu], [A, B, C], []);
  cek('Q hapus grup: B sisa kembali', sisaTrx(B, sesudahHapus), 5636000);
  cek('Q hapus grup: C utuh', sisaTrx(C, sesudahHapus), 300000);
}
console.log(gagal ? `\nHASIL: ${gagal} GAGAL` : '\nHASIL: SEMUA LULUS');
process.exit(gagal ? 1 : 0);

// Skenario R: satu bon format kurung (Jamalul 18 Des sore) — nama asli
// bergaris miring tidak ikut menyatu.
{
  const { namaInduk, kunciGrup } = require('./hitung');
  cek('R1 Klowor (Hj. Nani) induk Hj. Nani', namaInduk('Klowor (Hj. Nani)') === 'Hj. Nani');
  cek('R2 Tibi (hj.nani) satu bon', kunciGrup('Tibi (hj.nani)') === kunciGrup('HJ NANI'));
  cek('R3 B. Mar / P. De nama sendiri', namaInduk('B. Mar / P. De') === 'B. Mar / P. De');
  cek('R4 tanpa kurung nama sendiri', namaInduk('Hj. Nani') === 'Hj. Nani');
}
