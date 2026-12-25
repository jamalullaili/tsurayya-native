// Uji mandiri mesin Nota/Setoran ATS-TSURAYYA (hitungUnitSetoran,
// hitungSetoranBelum, laba per bulan, bayar Lapak) memakai mesin asli
// src/lib/hitung.ts hasil compile + replika rumus popup Bayar Setoran.
// Cara jalan (dari folder project):
//   npx tsc src/lib/hitung.ts src/lib/format.ts src/lib/bonKaki.ts \
//     --outDir /tmp/ujibayar --module commonjs --target es2020 --skipLibCheck
//   cp uji/uji-nota.js /tmp/ujibayar/uji-nota.js && node /tmp/ujibayar/uji-nota.js
const { hitungUnitSetoran, kunciNama, labelSuratMap, targetUnitSetoran, buatAlokasi, buatLapakBayar, hitungLabaPerBulan, hitungSetoranBelum } = require('./hitung');
const unitHari = (h, nama, hari, pengirimId) => [...(h.unitByNama.get(kunciNama(nama))?.values() ?? [])].find((u) => u.hari === hari && (!pengirimId || u.pengirimId === pengirimId));
let gagal = 0;
const cek = (label, aktual, harap) => {
  const ok = JSON.stringify(aktual) === JSON.stringify(harap);
  console.log((ok ? 'LULUS  ' : 'GAGAL  ') + label + ': ' + JSON.stringify(aktual));
  if (!ok) { console.log('   harap: ' + JSON.stringify(harap)); gagal++; }
};
const P = (id, nama, jenis = 'Pengirim') => ({ id, nama, jenis, hari: '2026-12-01', ongkos: 0, id_lama: '1' });
const B = (id, pid, hari, qty, modal, nama = 'Ori') => ({ id, pengirim_id: pid, hari, nama, qty, modal, id_lama: '1' });
const S = (id, pid, tanggal, jumlah, niat, extra = {}) => ({ id, pengirim_id: pid, tanggal, jumlah, niat, potongan: false, tanggal_tagihan: [], hari: tanggal, metode: 'Tf', id_lama: '1', ...extra });

function buatItems(units) {
  if (!units) return [];
  const out = [];
  for (const u of [...units.values()].sort((a, b) => a.hari.localeCompare(b.hari))) {
    if (u.lunas) continue;
    const sisa = Math.max(0, u.total - u.alloc - u.potongan);
    if (sisa <= 0 && u.alloc <= 0 && !u.aktif) continue;
    out.push({ id: u.hari, pengirimId: u.pengirimId, sisa, total: u.total, status: u.aktif || u.alloc > 0 ? 'TU' : 'Belum' });
  }
  return out;
}
function statusSetoran(jenis, j, target, adaPilihan, potonganFlag) {
  if (jenis !== 'Lunas') {
    if (j <= 0) return { teks: '-', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    if (target <= 0) return { teks: 'Tidak ada tagihan', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    return { teks: 'TU', ok: true, bisaPotongan: false, selisih: 0, lunas: false };
  }
  const selisih = target - j;
  if (!adaPilihan) return { teks: 'Pilih transaksi', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (target === 0 && j === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0, lunas: true };
  if (j <= 0) return { teks: '-', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (selisih === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0, lunas: true };
  if (selisih < 50000) return { teks: potonganFlag ? 'Lunas' : 'Kurang', ok: potonganFlag, bisaPotongan: true, selisih, lunas: potonganFlag };
  return { teks: 'Kurang', ok: false, bisaPotongan: false, selisih, lunas: false };
}
function riwayatRelevan(hasil, setoran, pengirim, nama, hariFokus) {
  const k = kunciNama(nama);
  const namaDariId = new Map(pengirim.map((p) => [p.id, kunciNama(p.nama)]));
  const u = [...(hasil.unitByNama.get(k)?.values() ?? [])].find((x) => x.hari === hariFokus);
  if (!u) return [];
  const pays = hasil.paysByNama.get(k) ?? [];
  return setoran.filter((s) => namaDariId.get(s.pengirim_id ?? '') === k).filter((s) => {
    if (s.niat === 'Lunas') return u.lunasPayId === s.id;
    if (u.rincian.some((r) => r.payId === s.id)) return true;
    if (u.lunas && u.siklusNo != null) {
      const info = pays.find((p) => p.id === s.id);
      return !!info?.siklusNos.includes(u.siklusNo);
    }
    return false;
  }).map((s) => s.id);
}

console.log('=== S1: TU setoran sebagian ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000), B('b2', 'p1', '2026-12-02', 50, 20000)];
  const tu = S('s1', 'p1', '2026-12-03', 1500000, 'TU');
  const h = hitungUnitSetoran(pengirim, barang, [tu], []);
  const items = buatItems(h.unitByNama.get(kunciNama('P. Imam Kbm')));
  cek('Unit 01/12 teralokasi TU 1,5jt, sisa 500rb', items[0], { id: '2026-12-01', pengirimId: 'p1', sisa: 500000, total: 2000000, status: 'TU' });
  cek('Unit 02/12 alokasi 0 tapi sesiklus TU: status TU', items[1], { id: '2026-12-02', pengirimId: 'p1', sisa: 1000000, total: 1000000, status: 'TU' });
  cek('Riwayat unit 01/12 memuat TU', riwayatRelevan(h, [tu], pengirim, 'P. Imam Kbm', '2026-12-01'), ['s1']);
}
console.log('=== S2: Lunas dua hari + potongan kecil (aturan web) ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000), B('b2', 'p1', '2026-12-02', 50, 20000)];
  const lun = S('s2', 'p1', '2026-12-03', 2975000, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01', '2026-12-02'] });
  const h = hitungUnitSetoran(pengirim, barang, [lun], []);
  const u1 = unitHari(h, 'P. Imam Kbm', '2026-12-01');
  const u2 = unitHari(h, 'P. Imam Kbm', '2026-12-02');
  cek('Hari 1 lunas', u1.lunas, true);
  cek('Hari 2 lunas', u2.lunas, true);
  cek('Potongan 25rb tercatat', u1.potongan + u2.potongan, 25000);
  cek('Penutup kedua hari pembayaran itu', [u1.lunasPayId, u2.lunasPayId], ['s2', 's2']);
  cek('Daftar centang kosong setelah lunas', buatItems(h.unitByNama.get(kunciNama('P. Imam Kbm'))).length, 0);
}
console.log('=== S3: edit — tanpa pembayaran itu unit terbuka lagi ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000)];
  const lun = S('s3', 'p1', '2026-12-02', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const tanpa = hitungUnitSetoran(pengirim, barang, [], []);
  const items = buatItems(tanpa.unitByNama.get(kunciNama('P. Imam Kbm')));
  cek('Item edit muncul lagi', items, [{ id: '2026-12-01', pengirimId: 'p1', sisa: 2000000, total: 2000000, status: 'Belum' }]);
}
console.log('=== S4: statusSetoran aturan web ===');
{
  cek('Selisih 25rb tanpa centang potongan: mati', statusSetoran('Lunas', 2975000, 3000000, true, false).ok, false);
  cek('Selisih 25rb dengan potongan: hidup', statusSetoran('Lunas', 2975000, 3000000, true, true).ok, true);
  cek('Selisih 60rb: tidak bisa potongan', statusSetoran('Lunas', 2940000, 3000000, true, true).bisaPotongan, false);
  cek('Selisih 60rb: mati', statusSetoran('Lunas', 2940000, 3000000, true, true).ok, false);
  cek('Pas: lunas', statusSetoran('Lunas', 3000000, 3000000, true, false).teks, 'Lunas');
  cek('TU melebihi sisa: mati', statusSetoran('TU', 4000000, 3000000, true, false).ok, false);
  cek('Tanpa centang: Pilih transaksi', statusSetoran('Lunas', 1000, 3000000, false, false).teks, 'Pilih transaksi');
}
console.log('=== S5: pecahan nota menentukan total unit ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000)];
  const pecahan = [
    { id: 'pc1', barang_masuk_id: 'b1', urutan: 1, qty: 60, modal: 19000 },
    { id: 'pc2', barang_masuk_id: 'b1', urutan: 2, qty: 40, modal: 21000 },
  ];
  const h = hitungUnitSetoran(pengirim, barang, [], pecahan);
  cek('Total unit dari pecahan (60x19rb + 40x21rb)', unitHari(h, 'P. Imam Kbm', '2026-12-01').total, 1980000);
}
console.log('=== S6: Centengan per nama ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm'), { id: 'c1', nama: 'H. Rudi', jenis: 'Centengan', hari: '2026-12-01', ongkos: 0, id_lama: '2' }];
  const barang = [B('b1', 'c1', '2026-12-01', 10, 30000)];
  const tu = S('s6', 'c1', '2026-12-02', 300000, 'TU', { metode: 'Cash' });
  const h = hitungUnitSetoran(pengirim, barang, [tu], []);
  const u = unitHari(h, 'H. Rudi', '2026-12-01');
  cek('Unit centengan tertutup TU', [u.alloc, u.lunas], [300000, false]);
  cek('Riwayat centengan memuat TU', riwayatRelevan(h, [tu], pengirim, 'H. Rudi', '2026-12-01'), ['s6']);
}
console.log('=== S7: TU sebelum ada tagihan, tagihan menyusul ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-05', 100, 20000)];
  const tu = S('s7', 'p1', '2026-12-03', 2500000, 'TU');
  const h = hitungUnitSetoran(pengirim, barang, [tu], []);
  const u = unitHari(h, 'P. Imam Kbm', '2026-12-05');
  cek('Tagihan 05/12 tertutup saldo TU', [u.alloc, Math.max(0, u.total - u.alloc - u.potongan)], [2000000, 0]);
  cek('Riwayat unit 05/12 memuat TU 03/12', riwayatRelevan(h, [tu], pengirim, 'P. Imam Kbm', '2026-12-05'), ['s7']);
}


console.log('=== S8: bayar Lapak untuk laba Nota (tampilHari web) ===');
{
  const { buatAlokasi, bayarTrx, buatLapakBayar, sisaTrx } = require('./hitung');
  const lapak = { id: 'tl', pengecer: 'Lapak', jenis: 'Lapak', hari: '2026-12-01', total: 3000000, qty: 100, harga: 30000, barang_masuk_id: 'b1', id_lama: '71' };
  const biasa = { id: 'tb', pengecer: 'Budi', jenis: 'Lain', hari: '2026-12-01', total: 2000000, qty: 100, harga: 20000, barang_masuk_id: 'b1', id_lama: '72' };
  const lun = { id: 'pl', nama: 'Budi', kind: 'P', tgl: '2026-12-01', jumlah: 2000000, niat: 'Lunas', metode: 'Cash', potongan: false, target_ids: ['tb'], grup_id: null, id_lama: '73' };
  const alok = buatAlokasi([lun], [lapak, biasa], []);
  const semuaLunas = [lapak, biasa].every((t) => sisaTrx(t, alok) <= 0);
  cek('Semua lunas (Lapak ikut)', semuaLunas, true);
  const bayar = [lapak, biasa].reduce((a, t) => a + bayarTrx(t, alok, buatLapakBayar([])), 0);
  cek('Bayar hari terhitung penuh (Lapak = totalnya)', bayar, 5000000);
  const rincian = [{ pembayaran_id: 'px', transaksi_id: 'tl', jenis_transaksi: 'L', jumlah: 2500000 }];
  cek('Lapak dengan rincian L memakai rincian', bayarTrx(lapak, alok, buatLapakBayar(rincian)), 2500000);
}
console.log('=== S9: Lunas Rp0 bertarget menutup unit tertutup KU ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000)];
  const ku = S('s9ku', 'p1', '2026-12-02', 2000000, 'TU');
  const konv = S('s9lun', 'p1', '2026-12-03', 0, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const h = hitungUnitSetoran(pengirim, barang, [ku, konv], []);
  const u = unitHari(h, 'P. Imam Kbm', '2026-12-01');
  cek('Unit tertutup KU + Lunas Rp0 bertarget: lunas', u.lunas, true);
  cek('Penutupnya pembayaran Rp0 itu', u.lunasPayId, 's9lun');
  cek('Alokasi tetap uang KU penuh', u.alloc, 2000000);
  cek('Daftar centang kosong', buatItems(h.unitByNama.get(kunciNama('P. Imam Kbm'))).length, 0);
  cek('Riwayat memuat KU + konversi', riwayatRelevan(h, [ku, konv], pengirim, 'P. Imam Kbm', '2026-12-01'), ['s9ku', 's9lun']);
  // Rp0 tanpa target eksplisit bukan konversi.
  const tanpaTarget = S('s9x', 'p1', '2026-12-03', 0, 'Lunas');
  const h2 = hitungUnitSetoran(pengirim, barang, [ku, tanpaTarget], []);
  cek('Lunas Rp0 tanpa target: belum lunas', unitHari(h2, 'P. Imam Kbm', '2026-12-01').lunas, false);
  // Rp0 bertarget unit yang belum tertutup KU dan tanpa potongan:
  // tidak melunasi apa-apa.
  const h3 = hitungUnitSetoran(pengirim, barang, [konv], []);
  const u3 = unitHari(h3, 'P. Imam Kbm', '2026-12-01');
  cek('Lunas Rp0 bertarget tanpa KU: belum lunas', [u3.lunas, u3.alloc], [false, 0]);
}
console.log('=== S10: cap potongan Nota < Rp50.000 di mesin ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 30000)]; // tagihan 3jt
  const unit = (setoran) => unitHari(hitungUnitSetoran(pengirim, barang, setoran, []), 'P. Imam Kbm', '2026-12-01');
  const selisih60 = unit([S('s10a', 'p1', '2026-12-02', 2940000, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01'] })]);
  cek('Selisih 60rb: tidak lunas walau flag potongan', selisih60.lunas, false);
  cek('Selisih 60rb: potongan tidak tercatat', selisih60.potongan, 0);
  cek('Selisih 60rb: sisa tetap 60rb', Math.max(0, selisih60.total - selisih60.alloc - selisih60.potongan), 60000);
  const selisih50 = unit([S('s10b', 'p1', '2026-12-02', 2950000, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01'] })]);
  cek('Selisih tepat 50rb: tidak lunas (cap <50rb)', selisih50.lunas, false);
  const selisih49999 = unit([S('s10c', 'p1', '2026-12-02', 2950001, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01'] })]);
  cek('Selisih 49.999: lunas', selisih49999.lunas, true);
  cek('Selisih 49.999: potongan tercatat', selisih49999.potongan, 49999);
  // Cap menghitung selisih sesudah saldo KU: KU 1jt + bayar 1,94jt
  // selisih 60rb tetap tidak bisa potongan.
  const denganKu = unit([
    S('s10ku', 'p1', '2026-12-02', 1000000, 'TU'),
    S('s10d', 'p1', '2026-12-03', 1940000, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01'] }),
  ]);
  cek('KU + selisih 60rb: tidak lunas', denganKu.lunas, false);
}
console.log('=== S11: Lunas sebelum tagihan, target eksplisit ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const unit = (h, hari) => unitHari(h, 'P. Imam Kbm', hari);
  // a) Bayar penuh sebelum hari tagihan: uang tidak hilang.
  const barangA = [B('b1', 'p1', '2026-12-10', 100, 20000), B('b2', 'p1', '2026-12-11', 50, 20000)];
  const lunAwal = S('s11a', 'p1', '2026-12-05', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-10'] });
  const hA = hitungUnitSetoran(pengirim, barangA, [lunAwal], []);
  cek('Lunas awal bertarget: unit lunas', unit(hA, '2026-12-10').lunas, true);
  cek('Lunas awal bertarget: alokasi penuh', unit(hA, '2026-12-10').alloc, 2000000);
  cek('Unit berikutnya siklus lain, belum tersentuh', [unit(hA, '2026-12-11').alloc, unit(hA, '2026-12-11').aktif], [0, false]);
  cek('Siklus unit berikutnya beda', unit(hA, '2026-12-11').siklusNo !== unit(hA, '2026-12-10').siklusNo, true);
  cek('SiklusNos pelunasan awal mengikuti unitnya',
    hA.paysByNama.get(kunciNama('P. Imam Kbm')).find((p) => p.id === 's11a').siklusNos,
    [unit(hA, '2026-12-10').siklusNo]);
  // b) KU sebelum pelunasan awal Rp0: KU tetap sah, unit lunas.
  const barangB = [B('b1', 'p1', '2026-12-10', 100, 20000)];
  const hB = hitungUnitSetoran(pengirim, barangB, [
    S('s11ku', 'p1', '2026-12-03', 2000000, 'TU'),
    S('s11b', 'p1', '2026-12-05', 0, 'Lunas', { tanggal_tagihan: ['2026-12-10'] }),
  ], []);
  cek('KU + Lunas Rp0 sebelum tagihan: lunas', unit(hB, '2026-12-10').lunas, true);
  cek('KU + Lunas Rp0 sebelum tagihan: alokasi dari KU', unit(hB, '2026-12-10').alloc, 2000000);
  // c) Lunas awal penuh, KU menyusul sebelum unit: KU saldo unit berikutnya.
  const barangC = [B('b1', 'p1', '2026-12-10', 100, 20000), B('b2', 'p1', '2026-12-12', 100, 20000)];
  const hC = hitungUnitSetoran(pengirim, barangC, [
    S('s11c', 'p1', '2026-12-05', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-10'] }),
    S('s11ku2', 'p1', '2026-12-07', 2000000, 'TU'),
  ], []);
  cek('Lunas awal + KU menyusul: unit target lunas', unit(hC, '2026-12-10').lunas, true);
  cek('KU menyusul mengalir ke unit berikutnya', [unit(hC, '2026-12-12').alloc, unit(hC, '2026-12-12').lunas], [2000000, false]);
  // d) Lunas awal sebagian, KU menyusul menutup sisanya (status KU).
  const hD = hitungUnitSetoran(pengirim, barangB, [
    S('s11d', 'p1', '2026-12-05', 1200000, 'Lunas', { tanggal_tagihan: ['2026-12-10'] }),
    S('s11ku3', 'p1', '2026-12-07', 800000, 'TU'),
  ], []);
  cek('Lunas awal sebagian + KU: tertutup penuh belum lunas', [unit(hD, '2026-12-10').alloc, unit(hD, '2026-12-10').lunas], [2000000, false]);
  // e) Tanpa target eksplisit sebelum tagihan: tidak menutup unit masa depan.
  const hE = hitungUnitSetoran(pengirim, barangB, [S('s11e', 'p1', '2026-12-05', 2000000, 'Lunas')], []);
  cek('Lunas awal tanpa target eksplisit: unit tidak tersentuh', [unit(hE, '2026-12-10').lunas, unit(hE, '2026-12-10').alloc], [false, 0]);
  // f) Pelunasan awal tidak memecah siklus yang sedang berjalan.
  const barangF = [B('b1', 'p1', '2026-12-01', 50, 20000), B('b3', 'p1', '2026-12-10', 100, 20000), B('b4', 'p1', '2026-12-11', 25, 20000)];
  const hF = hitungUnitSetoran(pengirim, barangF, [
    S('s11f1', 'p1', '2026-12-02', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-10'] }),
    S('s11f2', 'p1', '2026-12-03', 1000000, 'Lunas', { tanggal_tagihan: ['2026-12-01'] }),
  ], []);
  cek('Siklus berjalan tetap lunas oleh pelunasannya', unit(hF, '2026-12-01').lunas, true);
  cek('Unit masa depan lunas siklus sendiri', [unit(hF, '2026-12-10').lunas, unit(hF, '2026-12-10').siklusNo !== unit(hF, '2026-12-01').siklusNo], [true, true]);
  cek('Unit sesudahnya siklus baru lagi', unit(hF, '2026-12-11').siklusNo !== unit(hF, '2026-12-10').siklusNo, true);
}
console.log('=== S12: buatLapakBayar menjumlahkan rincian L ===');
{
  const rincian = [
    { pembayaran_id: 'x1', transaksi_id: 'tl', jenis_transaksi: 'L', jumlah: 1000000 },
    { pembayaran_id: 'x2', transaksi_id: 'tl', jenis_transaksi: 'L', jumlah: 1500000 },
    { pembayaran_id: 'x3', transaksi_id: 'tl', jenis_transaksi: 'P', jumlah: 999000 },
    { pembayaran_id: 'x4', transaksi_id: 'tl2', jenis_transaksi: 'L', jumlah: 500000 },
  ];
  const map = buatLapakBayar(rincian);
  cek('Dua rincian L satu Lapak dijumlahkan', map.get('tl'), 2500000);
  cek('Lapak lain tetap sendiri', map.get('tl2'), 500000);
}
console.log('=== S13: Laba per bulan, bulan hanya sebaran uang makan ===');
{
  const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  // Bayar makan 31 Okt + 1 Des: sebaran pembayaran kedua mengisi
  // 1 Nov–1 Des. November tidak punya transaksi maupun pembayaran
  // makan, tetapi baris bulannya harus ada agar biayanya tidak hilang.
  const rows = hitungLabaPerBulan({
    trx: [], barang: [], pengirim: [], diluar: [],
    makan: [
      { id: 'm1', anak_id: 'a1', tanggal: '2020-10-31', jumlah: 31000, id_lama: '1' },
      { id: 'm2', anak_id: 'a1', tanggal: '2020-12-01', jumlah: 31000, id_lama: '2' },
    ],
    absen: [], alok: buatAlokasi([], [], []),
  }, namaBulan, '2020-12-31');
  cek('Bulan sebaran makan ikut dibuat', rows.map((r) => r.key), ['2020-12', '2020-11', '2020-10']);
  const nov = rows.find((r) => r.key === '2020-11');
  cek('November: untung = -uang makan sebaran', nov.untung, -30000);
  cek('November: hari catatan 0', nov.hari, 0);
  cek('Desember: sisa sebaran 1 hari', rows.find((r) => r.key === '2020-12').untung, -1000);
  cek('Oktober: pembayaran pertama', rows.find((r) => r.key === '2020-10').untung, -31000);
}
console.log('=== S14: kartu Centengan tampil walau sisa 0 belum lunas ===');
{
  const pengirim = [
    P('p1', 'P. Imam Kbm'),
    { id: 'c1', nama: 'H. Rudi', jenis: 'Centengan', hari: '2026-12-01', ongkos: 0, id_lama: '2' },
  ];
  const barang = [B('b1', 'p1', '2026-12-01', 10, 30000), B('b2', 'c1', '2026-12-01', 10, 30000)];
  const kuP = S('s14kuP', 'p1', '2026-12-02', 300000, 'TU');
  const kuC = S('s14kuC', 'c1', '2026-12-02', 300000, 'TU', { metode: 'Cash' });
  const h = hitungSetoranBelum(pengirim, barang, [kuP, kuC], []);
  cek('Kartu pengirim sisa 0 tertutup KU tetap tampil', h.pengirimCards.length, 1);
  cek('Kartu Centengan sisa 0 tertutup KU tetap tampil', h.centenganCard !== null, true);
  cek('Baris Centengan belum lunas tampil', h.centenganCard.rows.length, 1);
  cek('Sisa Centengan 0, tagihan utuh', [h.centenganCard.sisa, h.centenganCard.totalTagihan], [0, 300000]);
  // Sudah lunas penuh (konversi Rp0): kartu hilang.
  const konvC = S('s14lunC', 'c1', '2026-12-03', 0, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const h2 = hitungSetoranBelum(pengirim, barang, [kuC, konvC], []);
  cek('Centengan lunas penuh: kartu hilang', h2.centenganCard, null);
}
console.log('=== S15: dua surat nama sama satu hari ===');
{
  // Surat I ongkos 300rb barang Ori 2jt; surat II ongkos 500rb Rm 1jt.
  const pengirim = [
    { id: 'p1', nama: 'P. Imam Kbm', jenis: 'Pengirim', hari: '2026-12-01', ongkos: 300000, id_lama: '1' },
    { id: 'p2', nama: 'P. Imam Kbm', jenis: 'Pengirim', hari: '2026-12-01', ongkos: 500000, id_lama: '2' },
  ];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000, 'Ori'), B('b2', 'p2', '2026-12-01', 50, 20000, 'Rm')];
  const label = labelSuratMap(pengirim);
  cek('Label Romawi I dan II, nama tersimpan sama', [label.get('p1'), label.get('p2')], ['P. Imam Kbm (I)', 'P. Imam Kbm (II)']);
  cek('Satu surat tanpa tanda', labelSuratMap([pengirim[0]]).get('p1'), 'P. Imam Kbm');
  cek('Sisa satu sesudah hapus: tanda hilang', labelSuratMap([pengirim[1]]).get('p2'), 'P. Imam Kbm');
  const h0 = hitungUnitSetoran(pengirim, barang, [], []);
  const units0 = [...h0.unitByNama.get(kunciNama('P. Imam Kbm')).values()];
  cek('Dua unit terpisah, total sendiri-sendiri', units0.map((u) => [u.pengirimId, u.total]), [['p1', 2000000], ['p2', 1000000]]);
  cek('Target tanggal dobel = kedua surat',
    targetUnitSetoran(units0, ['2026-12-01', '2026-12-01'], 'p1').sort(),
    units0.map((u) => u.id).sort());
  cek('Target tanggal sekali + pengirim_id = surat II',
    targetUnitSetoran(units0, ['2026-12-01'], 'p2'), [units0[1].id]);
  // Lunas surat II saja (pengirim_id p2, tanggal sekali).
  const lun2 = S('s15a', 'p2', '2026-12-02', 1000000, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const h1 = hitungUnitSetoran(pengirim, barang, [lun2], []);
  cek('Lunas surat II tidak melunasi surat I',
    [unitHari(h1, 'P. Imam Kbm', '2026-12-01', 'p1').lunas, unitHari(h1, 'P. Imam Kbm', '2026-12-01', 'p2').lunas],
    [false, true]);
  cek('Sisa surat I utuh', unitHari(h1, 'P. Imam Kbm', '2026-12-01', 'p1').alloc, 0);
  // KU dari kartu surat II menutup surat II dulu, bukan surat I.
  const ku2 = S('s15ku', 'p2', '2026-12-02', 1000000, 'TU');
  const h2 = hitungUnitSetoran(pengirim, barang, [ku2], []);
  cek('KU surat II mengalir ke surat II',
    [unitHari(h2, 'P. Imam Kbm', '2026-12-01', 'p1').alloc, unitHari(h2, 'P. Imam Kbm', '2026-12-01', 'p2').alloc],
    [0, 1000000]);
  cek('Surat I tidak berstatus KU karena kembarannya',
    [unitHari(h2, 'P. Imam Kbm', '2026-12-01', 'p1').aktif, unitHari(h2, 'P. Imam Kbm', '2026-12-01', 'p2').aktif],
    [false, true]);
  // KU surat II tidak dipakai melunasi surat I.
  const lun1 = S('s15b', 'p1', '2026-12-03', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const h3 = hitungUnitSetoran(pengirim, barang, [ku2, lun1], []);
  cek('Lunas surat I pakai uangnya, KU surat II tetap di surat II',
    [unitHari(h3, 'P. Imam Kbm', '2026-12-01', 'p1').lunas,
     unitHari(h3, 'P. Imam Kbm', '2026-12-01', 'p2').alloc,
     unitHari(h3, 'P. Imam Kbm', '2026-12-01', 'p2').lunas],
    [true, 1000000, false]);
  // Lunas keduanya: tanggal dobel.
  const lunDua = S('s15c', 'p1', '2026-12-02', 3000000, 'Lunas', { tanggal_tagihan: ['2026-12-01', '2026-12-01'] });
  const h4 = hitungUnitSetoran(pengirim, barang, [lunDua], []);
  cek('Tanggal dobel melunasi kedua surat',
    [unitHari(h4, 'P. Imam Kbm', '2026-12-01', 'p1').lunas, unitHari(h4, 'P. Imam Kbm', '2026-12-01', 'p2').lunas],
    [true, true]);
  // Dashboard: nama asli tanpa Romawi, kartu surat tetap terpisah.
  const dash = hitungSetoranBelum(pengirim, barang, [lun2], []);
  cek('Dashboard kartu surat I sendiri, sisa surat I saja',
    [dash.pengirimCards.length, dash.pengirimCards[0].nama, dash.pengirimCards[0].rows.map((r) => [r.nama, r.pId, r.sisa]), dash.pengirimCards[0].sisa],
    [1, 'P. Imam Kbm', [['P. Imam Kbm', 'p1', 2000000]], 2000000]);
  const dash0 = hitungSetoranBelum(pengirim, barang, [], []);
  cek('Dashboard satu kartu nama asli, tanggal sama dua tagihan terpisah',
    [dash0.pengirimCards.length, dash0.pengirimCards[0].nama,
     dash0.pengirimCards[0].rows.map((r) => [r.hari, r.pId, r.tagihan, r.sisa, r.ket.includes('Ori'), r.ket.includes('Rm')]),
     dash0.pengirimCards[0].totalTagihan, dash0.pengirimCards[0].sisa],
    [1, 'P. Imam Kbm',
     [['2026-12-01', 'p1', 2000000, 2000000, true, false], ['2026-12-01', 'p2', 1000000, 1000000, false, true]],
     3000000, 3000000]);
  const dashKu = hitungSetoranBelum(pengirim, barang, [ku2], []);
  cek('Dashboard KU/sisa hanya di tagihan surat II',
    dashKu.pengirimCards[0].rows.map((r) => [r.pId, r.tu.map((t) => t.jumlah), r.sisa]),
    [['p1', [], 2000000], ['p2', [1000000], 0]]);
  cek('Dashboard KU pengirim satu baris kaki, sisa kaki benar',
    [dashKu.pengirimCards[0].payments.map((x) => [x.id, x.tanggal, x.jumlah, x.jenis]), dashKu.pengirimCards[0].sisa],
    [[['s15ku', '2026-12-02', 1000000, 'TU']], 2000000]);
  const ku1 = S('s15ku1', 'p1', '2026-12-02', 500000, 'TU');
  const dashKuDua = hitungSetoranBelum(pengirim, barang, [ku1, ku2], []);
  cek('Dashboard dua KU pengirim dua baris kaki terpisah, sisa per surat utuh',
    [dashKuDua.pengirimCards[0].payments.map((x) => [x.id, x.jumlah]),
     dashKuDua.pengirimCards[0].rows.map((r) => [r.pId, r.sisa]), dashKuDua.pengirimCards[0].sisa],
    [[['s15ku1', 500000], ['s15ku', 1000000]], [['p1', 1500000], ['p2', 0]], 1500000]);
  // Laba: ongkos kedua surat terjumlah.
  const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const laba = hitungLabaPerBulan({
    trx: [], barang, pengirim, diluar: [], makan: [], absen: [], alok: buatAlokasi([], [], []),
  }, namaBulan, '2026-12-31');
  cek('Laba: modal 3jt + ongkos 800rb kedua surat', laba[0].untung, -3800000);
  // Centengan kembar: kartu gabungan dua baris nama asli.
  const cen = [
    { id: 'c1', nama: 'H. Rudi', jenis: 'Centengan', hari: '2026-12-01', ongkos: 0, id_lama: '1' },
    { id: 'c2', nama: 'H. Rudi', jenis: 'Centengan', hari: '2026-12-01', ongkos: 0, id_lama: '2' },
  ];
  const barangCen = [B('bc1', 'c1', '2026-12-01', 10, 30000), B('bc2', 'c2', '2026-12-01', 20, 30000)];
  const dashCen = hitungSetoranBelum(cen, barangCen, [], []);
  cek('Centengan dua surat: tanggal sama dua tagihan nama asli total 900rb',
    [dashCen.centenganCard.rows.map((r) => [r.hari, r.nama, r.pId, r.tagihan]), dashCen.centenganCard.totalTagihan],
    [[['2026-12-01', 'H. Rudi', 'c1', 300000], ['2026-12-01', 'H. Rudi', 'c2', 600000]], 900000]);
  // Centengan banyak barang: daftar per barang per surat, nominal
  // tagihan tetap per surat (tidak dipecah/digabung per barang).
  const barangCenBanyak = [
    B('bc3', 'c1', '2026-12-01', 10, 30000, 'Ori'), B('bc4', 'c1', '2026-12-01', 5, 20000, 'Rm'),
    B('bc5', 'c1', '2026-12-01', 2, 10000, 'Tv'), B('bc6', 'c2', '2026-12-01', 20, 30000, 'Ori'),
    B('bc7', 'c2', '2026-12-01', 4, 25000, 'Asm'),
  ];
  const dashCenBanyak = hitungSetoranBelum(cen, barangCenBanyak, [], []);
  cek('Centengan satu barang satu baris, surat berikutnya di bawahnya',
    dashCenBanyak.centenganCard.rows.map((r) => [r.pId, r.daftarBarang, r.tagihan]),
    [['c1', ['Ori 10kg × Rp 30.000', 'Rm 5kg × Rp 20.000', 'Tv 2kg × Rp 10.000'], 420000],
     ['c2', ['Ori 20kg × Rp 30.000', 'Asm 4kg × Rp 25.000'], 700000]]);
  const kuC1 = S('s15kuC1', 'c1', '2026-12-02', 100000, 'TU', { metode: 'Cash' });
  const kuC2 = S('s15kuC2', 'c2', '2026-12-03', 200000, 'TU', { metode: 'Cash' });
  const dashCenKu = hitungSetoranBelum(cen, barangCen, [kuC1, kuC2], []);
  cek('Dashboard dua KU Centengan dua baris kaki nama asli, sisa per surat utuh',
    [dashCenKu.centenganCard.payments.map((x) => [x.id, x.nama, x.tanggal, x.jumlah]),
     dashCenKu.centenganCard.rows.map((r) => [r.pId, r.sisa]), dashCenKu.centenganCard.sisa],
    [[['s15kuC1', 'H. Rudi', '2026-12-02', 100000], ['s15kuC2', 'H. Rudi', '2026-12-03', 200000]],
     [['c1', 200000], ['c2', 400000]], 600000]);
  const dashCenKuSatu = hitungSetoranBelum([cen[0]], [barangCen[0]], [kuC1], []);
  cek('Dashboard KU Centengan satu surat satu baris kaki',
    [dashCenKuSatu.centenganCard.payments.map((x) => [x.id, x.jumlah]), dashCenKuSatu.centenganCard.sisa],
    [[['s15kuC1', 100000]], 200000]);
}
console.log(gagal ? '\nHASIL: ' + gagal + ' GAGAL' : '\nHASIL: SEMUA LULUS');
process.exit(gagal ? 1 : 0);
