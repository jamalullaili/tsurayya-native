// Harness antrean simpan satset (keluhan Jamalul 25 Des 21:35:
// input lemot, Simpan & tambah lagi tidak langsung bisa isi).
// Compile dulu dari folder project:
//   npx tsc src/lib/antreSimpan.ts --outDir /tmp/ujiantre
//     --module commonjs --target es2020 --skipLibCheck --ignoreConfig
// lalu salin berkas ini ke /tmp/ujiantre/uji-antre.js dan jalankan:
//   node /tmp/ujiantre/uji-antre.js /home/hatch/workspace/ATS-TSURAYYA-App
const fs = require('fs');
const path = require('path');
const { antreSimpan, jumlahAntreSimpan, tungguAntreSimpan } = require('./antreSimpan');

let lulus = 0, gagal = 0;
const cek = (nama, ok, info = '') => {
  if (ok) { lulus++; console.log('LULUS', nama); }
  else { gagal++; console.log('GAGAL', nama, info); }
};
const repo = process.argv[2] || path.join(__dirname, '..');
const baca = (rel) => fs.readFileSync(path.join(repo, rel), 'utf8');
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // Server palsu lambat: insert ber-id tetap, dobel id ditolak
  // duplicate key (semantik lemparBilaGagalInsert di aplikasi:
  // penolakan dobel itu dianggap sudah tersimpan).
  const server = new Map();
  const urutanTulis = [];
  let jaringanMs = 60;
  const insertServer = async (id, isi) => {
    await tidur(jaringanMs);
    if (server.has(id)) throw new Error('duplicate key value violates unique constraint');
    server.set(id, isi);
    urutanTulis.push(id);
  };
  const insertAman = async (id, isi) => {
    try { await insertServer(id, isi); }
    catch (e) { if (!/duplicate key|already exists|unique constraint/i.test(e.message)) throw e; }
  };

  // 1) Form siap sebelum request selesai: antreSimpan kembali
  //    seketika walau jaringan 60ms, form berikutnya langsung kosong.
  let formSiap = false;
  const t0 = Date.now();
  antreSimpan({ jalan: () => insertAman('barang-1', { nama: 'Ori' }) });
  formSiap = true; // reset+fokus form berikutnya jalan di sini
  cek('form berikutnya siap seketika, tidak menunggu jaringan',
    formSiap && Date.now() - t0 < 30 && jumlahAntreSimpan() === 1,
    `siap=${formSiap} antre=${jumlahAntreSimpan()}`);
  await tungguAntreSimpan();
  cek('tulisan pertama sampai ke server', server.get('barang-1')?.nama === 'Ori');

  // 2) Berurutan persis urutan ketukan walau tugas pertama lambat.
  urutanTulis.length = 0;
  jaringanMs = 50;
  antreSimpan({ jalan: async () => { await tidur(80); await insertAman('a', 1); } });
  antreSimpan({ jalan: () => insertAman('b', 2) });
  antreSimpan({ jalan: () => insertAman('c', 3) });
  await tungguAntreSimpan();
  cek('antrean berurutan a,b,c', urutanTulis.join(',') === 'a,b,c', urutanTulis.join(','));

  // 3) Satu gagal tidak menghentikan antrean; kabar gagal sampai.
  let kabarGagal = '';
  antreSimpan({ jalan: async () => { throw new Error('jaringan putus'); }, gagal: (e) => { kabarGagal = e.message; } });
  antreSimpan({ jalan: () => insertAman('sesudah-gagal', 4) });
  await tungguAntreSimpan();
  cek('gagal berkabar dan antrean lanjut',
    kabarGagal === 'jaringan putus' && server.has('sesudah-gagal'));

  // 4) Coba lagi tugas sama tidak dobel: jawaban server hilang
  //    padahal baris sudah masuk, retry id tetap diabaikan dobelnya.
  let percobaan = 0;
  const tugasRetry = {
    jalan: async () => {
      percobaan++;
      await insertAman('retry-1', { nama: 'Pengecer' });
      if (percobaan === 1) throw new Error('jawaban server hilang');
    },
    gagal: () => antreSimpan(tugasRetry),
  };
  antreSimpan(tugasRetry);
  await tungguAntreSimpan();
  await tidur(10);
  await tungguAntreSimpan();
  cek('coba lagi tidak melahirkan baris dobel',
    percobaan === 2 && [...server.keys()].filter((k) => k === 'retry-1').length === 1,
    `percobaan=${percobaan}`);

  // 5) Snapshot tidak berubah walau form diisi lagi sesudahnya.
  const form = { nama: 'Lama', qty: '10' };
  const snapshot = { ...form };
  antreSimpan({ jalan: () => insertAman('snapshot-1', { ...snapshot }) });
  form.nama = 'Baru'; form.qty = '99';
  await tungguAntreSimpan();
  cek('snapshot utuh walau form diisi lagi',
    server.get('snapshot-1')?.nama === 'Lama' && server.get('snapshot-1')?.qty === '10');

  // 6) Antrean kosong di akhir, tidak ada tulisan yatim.
  cek('antrean kosong di akhir', jumlahAntreSimpan() === 0);

  // Pemeriksaan sumber: pola satset benar-benar terpasang di semua
  // permukaan isian, bukan hanya di mesin antreannya.
  const crud = baca('src/components/CrudPenjualan.tsx');
  cek('popup CRUD tidak ditahan jaringan (sibuk selalu false)',
    /const sibuk = false/.test(crud) && /antreSimpan\(tugas\)/.test(crud));
  cek('ketikan angka tertunda di-flush sebelum snapshot',
    /daftarFlushInput/.test(crud) && /flushSemuaInput\(\)/.test(crud));
  cek('insert dobel id tetap dianggap sudah tersimpan',
    /lemparBilaGagalInsert/.test(crud) && /duplicate key\|already exists\|unique constraint/.test(crud));
  const penjualan = baca('src/screens/PenjualanScreen.tsx');
  cek('penyegaran Penjualan ditahan selama popup terbuka',
    /segarTertunda/.test(penjualan));
  const nota = baca('src/screens/NotaScreen.tsx');
  cek('Nota pisah/gabung/modal lewat antrean, panel pisah lokal',
    /antreTulisNota/.test(nota) && /function PanelPecah/.test(nota));
  const setoran = baca('src/components/CrudNota.tsx');
  cek('Bayar Setoran snapshot + antrean', /pakaiSimpan/.test(setoran) && /tutup\(onClose\)/.test(setoran) && /InputJumlahSetoran/.test(setoran));
  const um = baca('src/screens/UangMakanScreen.tsx');
  cek('Uang Makan antrean + chip absen optimistis + jumlah lokal',
    /antreSimpan\(tugas\)/.test(um) && /InputJumlahMakan/.test(um) && /setAbsen\(\(lama\)/.test(um));
  const foto = baca('src/components/FotoCatatan.tsx');
  cek('Foto Periksa kolom lokal + simpan antrean + bersih rencana lama',
    /InputFotoLokal/.test(foto) && /rencanaSebelumnya/.test(foto) && /antreSimpan\(tugas\)/.test(foto));
  const bon = baca('src/screens/BonScreen.tsx');
  cek('Cetak Bon ketik tertunda + panel manual lokal',
    /InputTundaBon/.test(bon) && /function PanelBuatBon/.test(bon));
  const cari = baca('src/components/CariGlobal.tsx');
  cek('Pencarian alokasi malas saat nama dipilih',
    /pilih \? buatAlokasi/.test(cari));
  const login = baca('src/screens/LoginScreen.tsx');
  cek('Login Enter email fokus password tanpa tutup keyboard',
    /sandiRef\.current\?\.focus\(\)/.test(login) && /blurOnSubmit=\{false\}/.test(login));

  console.log(`\n${lulus} lulus, ${gagal} gagal`);
  process.exit(gagal ? 1 : 0);
})();
