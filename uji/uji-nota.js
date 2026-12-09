const { hitungUnitSetoran, kunciNama } = require('./hitung');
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
    out.push({ id: u.hari, sisa, total: u.total, status: u.aktif || u.alloc > 0 ? 'TU' : 'Belum' });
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
  const u = hasil.unitByNama.get(k)?.get(hariFokus);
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
  const items = buatItems(h.unitByNama.get('p. imam kbm'));
  cek('Unit 01/12 teralokasi TU 1,5jt, sisa 500rb', items[0], { id: '2026-12-01', sisa: 500000, total: 2000000, status: 'TU' });
  cek('Unit 02/12 alokasi 0 tapi sesiklus TU: status TU', items[1], { id: '2026-12-02', sisa: 1000000, total: 1000000, status: 'TU' });
  cek('Riwayat unit 01/12 memuat TU', riwayatRelevan(h, [tu], pengirim, 'P. Imam Kbm', '2026-12-01'), ['s1']);
}
console.log('=== S2: Lunas dua hari + potongan kecil (aturan web) ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000), B('b2', 'p1', '2026-12-02', 50, 20000)];
  const lun = S('s2', 'p1', '2026-12-03', 2975000, 'Lunas', { potongan: true, tanggal_tagihan: ['2026-12-01', '2026-12-02'] });
  const h = hitungUnitSetoran(pengirim, barang, [lun], []);
  const u1 = h.unitByNama.get('p. imam kbm').get('2026-12-01');
  const u2 = h.unitByNama.get('p. imam kbm').get('2026-12-02');
  cek('Hari 1 lunas', u1.lunas, true);
  cek('Hari 2 lunas', u2.lunas, true);
  cek('Potongan 25rb tercatat', u1.potongan + u2.potongan, 25000);
  cek('Penutup kedua hari pembayaran itu', [u1.lunasPayId, u2.lunasPayId], ['s2', 's2']);
  cek('Daftar centang kosong setelah lunas', buatItems(h.unitByNama.get('p. imam kbm')).length, 0);
}
console.log('=== S3: edit — tanpa pembayaran itu unit terbuka lagi ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-01', 100, 20000)];
  const lun = S('s3', 'p1', '2026-12-02', 2000000, 'Lunas', { tanggal_tagihan: ['2026-12-01'] });
  const tanpa = hitungUnitSetoran(pengirim, barang, [], []);
  const items = buatItems(tanpa.unitByNama.get('p. imam kbm'));
  cek('Item edit muncul lagi', items, [{ id: '2026-12-01', sisa: 2000000, total: 2000000, status: 'Belum' }]);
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
  cek('Total unit dari pecahan (60x19rb + 40x21rb)', h.unitByNama.get('p. imam kbm').get('2026-12-01').total, 1980000);
}
console.log('=== S6: Centengan per nama ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm'), { id: 'c1', nama: 'H. Rudi', jenis: 'Centengan', hari: '2026-12-01', ongkos: 0, id_lama: '2' }];
  const barang = [B('b1', 'c1', '2026-12-01', 10, 30000)];
  const tu = S('s6', 'c1', '2026-12-02', 300000, 'TU', { metode: 'Cash' });
  const h = hitungUnitSetoran(pengirim, barang, [tu], []);
  const u = h.unitByNama.get('h. rudi').get('2026-12-01');
  cek('Unit centengan tertutup TU', [u.alloc, u.lunas], [300000, false]);
  cek('Riwayat centengan memuat TU', riwayatRelevan(h, [tu], pengirim, 'H. Rudi', '2026-12-01'), ['s6']);
}
console.log('=== S7: TU sebelum ada tagihan, tagihan menyusul ===');
{
  const pengirim = [P('p1', 'P. Imam Kbm')];
  const barang = [B('b1', 'p1', '2026-12-05', 100, 20000)];
  const tu = S('s7', 'p1', '2026-12-03', 2500000, 'TU');
  const h = hitungUnitSetoran(pengirim, barang, [tu], []);
  const u = h.unitByNama.get('p. imam kbm').get('2026-12-05');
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
console.log(gagal ? '\nHASIL: ' + gagal + ' GAGAL' : '\nHASIL: SEMUA LULUS');
process.exit(gagal ? 1 : 0);
