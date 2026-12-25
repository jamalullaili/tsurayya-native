// Penjaga dua surat nama sama satu hari (Jamalul 24 Des 2026):
// tambah baru selalu surat baru, edit ongkos baris sendiri tidak
// ditolak dobel, Foto Catatan grup kedua tidak menempel ke surat
// pertama, label Romawi hanya tampilan di header terkait.
// Logika angka/setoran diuji di uji-nota.js S15.
const fs = require('fs');
const baca = (f) => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const crud = baca('src/components/CrudPenjualan.tsx');
const foto = baca('src/components/FotoCatatan.tsx');
const bacaFoto = baca('src/lib/bacaFoto.ts');
const penjualan = baca('src/screens/PenjualanScreen.tsx');
const nota = baca('src/screens/NotaScreen.tsx');
const crudNota = baca('src/components/CrudNota.tsx');
const dashboard = baca('src/screens/DashboardScreen.tsx');
const hitung = baca('src/lib/hitung.ts');
const notaScreen = nota;
let gagal = 0;
const cek = (nama, ok) => { console.log((ok ? 'LULUS ' : 'GAGAL ') + nama); if (!ok) gagal++; };

// CrudPenjualan FormPengirim
cek('tidak ada penolakan dobel nama+tanggal', !crud.includes('sudah ada di tanggal ini'));
cek('tambah pengirim selalu insert baris baru',
  /else await lemparBilaGagalInsert\(supabase\.from\('pengirim'\)\.insert/.test(crud));
cek('edit pengirim update per id sendiri',
  crud.includes("supabase.from('pengirim').update(nilai).eq('id', d.id)"));
cek('hapus pengirim per id + barang pengirim_id sendiri',
  crud.includes(".eq('pengirim_id', d.id)") && crud.includes("supabase.from('pengirim').update({ dihapus: true }).eq('id', d.id)"));
cek('konteks barang/hapus memakai label surat',
  crud.includes('target.label ?? target.pengirim.nama') && crud.includes('target.label ?? d.nama'));

// Foto Catatan
cek('grup Foto mengklaim satu baris pengirim saja',
  foto.includes('const diklaim = new Set<string>()') && foto.includes('!diklaim.has(x.id)'));
cek('prompt: kepala nama sama dua kali = dua surat',
  bacaFoto.includes('DUA surat terpisah') && bacaFoto.includes('JANGAN digabung'));

// Label Romawi tampilan
cek('Penjualan header+chip label Romawi', (penjualan.match(/labelSurat\.get\(p\.id\)/g) || []).length >= 4);
cek('Nota header label Romawi', nota.includes('vm.labelSurat.get(p.id)'));
cek('popup Bayar Setoran judul label Romawi', crudNota.includes('target.label ?? target.nama'));
cek('item centang setoran label tanggal+Romawi', crudNota.includes('label: formatTanggal(u.hari)'));
cek('Dashboard nama asli tanpa label Romawi',
  !dashboard.includes('labelSurat') && dashboard.includes("nama: pg.nama ?? '-'"));
cek('hitungSetoranBelum Dashboard satu kartu nama asli, dua tagihan terpisah',
  hitung.includes('hari: u.hari, nama: info.nama') && hitung.includes('pengirimCards.push({ nama: info.nama, warna, rows, payments, totalTagihan, sisa })'));
cek('Dashboard tanggal sekali, nominal per surat, ketuk surat benar',
  dashboard.includes('grupTanggal(card.rows)') && dashboard.includes('grupTanggal(setorBelum.centenganCard.rows, true)')
  && dashboard.includes('grupTanggal(centenganKosong, true)')
  && dashboard.includes("pengirimId: r.pId"));
cek('Dashboard Centengan satu barang satu baris per surat',
  (dashboard.match(/r\.daftarBarang\?\.length/g) || []).length >= 2
  && dashboard.includes('setorSuratCentengan') && !dashboard.includes('{r.ket}{modalKosongSet'));
cek('Nota menyorot surat dari Dashboard per pengirimId',
  notaScreen.includes('pengirimIdParam') && notaScreen.includes('setSorot({ kuncis: [pengirimIdParam]'));
cek('Dashboard KU tidak menempel di bawah tanggal/tagihan',
  !dashboard.includes('r.tu.map') && !dashboard.includes('setorTuTxt'));
cek('Dashboard sisa kecil per tagihan Pengirim+Centengan tetap ada seperti asal',
  dashboard.includes("style={s.setorSisaTxt}>Sisa {formatRupiah(r.sisa)}")
  && dashboard.includes("style={s.setorSisaAbu}>sisa {formatRupiah(r.sisa)}")
  && (dashboard.match(/r\.alloc > 0 \|\| r\.tu\.length > 0/g) || []).length >= 4);
const idxSemua = (teks) => [...dashboard.matchAll(new RegExp(teks, 'g'))].map((m) => m.index);
const idxJumlah = idxSemua('Jumlah Tagihan'), idxSisa = idxSemua('Sisa Tagihan');
cek('Dashboard KU pengirim+Centengan di kaki sesudah Jumlah, sebelum Sisa',
  dashboard.indexOf('card.payments.map') > idxJumlah[0]
  && dashboard.indexOf('card.payments.map') < idxSisa[0]
  && dashboard.indexOf('centenganCard.payments.map') > idxJumlah[1]
  && dashboard.indexOf('centenganCard.payments.map') < idxSisa[1]);
cek('nama tersimpan tidak diberi Romawi di Crud/Foto',
  !/nama:.*\(I\)|nama:.*labelSurat/.test(crud + foto));

console.log(gagal ? `${gagal} GAGAL` : 'SEMUA LULUS');
process.exit(gagal ? 1 : 0);
