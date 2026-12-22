// Harness keamanan: validasi cadangan ketat, CSV anti-formula,
// checksum kanonis, dan adapter sesi SecureStore terpecah + migrasi.
// Jalankan sesudah compile keamananData.ts ke /tmp/ujibayar (lihat AGENTS.md).
const { periksaStrukturCadangan, selCsv, stringKanonis, pecahNilai, buatPenyimpananSesiAman, TABEL_CADANGAN } = require('./keamananData.js');

let lulus = 0, gagal = 0;
const cek = (nama, fn) => { try { fn(); lulus++; } catch (e) { gagal++; console.log('GAGAL:', nama, '-', e.message); } };
const harus = (kondisi, pesan) => { if (!kondisi) throw new Error(pesan || 'tidak terpenuhi'); };
const harusLempar = (fn, potong) => {
  try { fn(); } catch (e) { harus(String(e.message).includes(potong), `pesan "${e.message}" tidak memuat "${potong}"`); return; }
  throw new Error('tidak melempar');
};

const cadanganSah = () => {
  const tabel = {};
  for (const t of TABEL_CADANGAN) tabel[t] = [];
  tabel.pengirim = [{ id: 'a1', id_lama: '1', hari: '2026-12-22', nama: 'P. Imam Kbm', jenis: 'Pengirim', ongkos: 370000, dihapus: false, dibuat_pada: '2026-12-22T00:00:00Z' }];
  tabel.diluar = [{ id: 'd1', hari: '2026-12-22', nama: 'Mr', mode: 'rincian', nominal: 0, items: [{ nama: 'Ori', berat: 10.5, harga: 70000, total: 735000 }], dihapus: true }];
  tabel.pembayaran = [{ id: 'p1', grup_id: 'g1', kind: 'P', nama: 'H. SK', tgl: '2026-12-22', jumlah: 5600000, metode: 'Cash', niat: 'Lunas', potongan: true, target_ids: ['t1'], dihapus: false }];
  tabel.riwayat = [{ id: 'r1', id_lama: '9', waktu: '2026-12-22T00:00:00Z', nama: 'Admin', teks: 'catatan', dihapus: false }];
  return { app: 'ATS-TSURAYYA', format: 'ats-tsurayya-backup', versi: 1, exportedAt: '2026-12-22T00:00:00.000Z', tabel };
};

cek('cadangan sah lolos', () => periksaStrukturCadangan(cadanganSah(), 'ats-tsurayya-backup'));
cek('kolom asing ditolak', () => { const d = cadanganSah(); d.tabel.pengirim[0].rahasia = 'x'; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'kolom asing'); });
cek('tabel asing ditolak', () => { const d = cadanganSah(); d.tabel.jahat = []; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tabel asing'); });
cek('bagian atas asing ditolak', () => { const d = cadanganSah(); d.extra = 1; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'bagian asing'); });
cek('tabel hilang ditolak', () => { const d = cadanganSah(); delete d.tabel.riwayat; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tidak utuh'); });
cek('id dobel ditolak', () => { const d = cadanganSah(); d.tabel.pengirim.push({ ...d.tabel.pengirim[0] }); harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'id dobel'); });
cek('angka string ditolak', () => { const d = cadanganSah(); d.tabel.pengirim[0].ongkos = '370000'; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tidak valid'); });
cek('tanggal rusak ditolak', () => { const d = cadanganSah(); d.tabel.pengirim[0].hari = '22/12/2026'; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tidak valid'); });
cek('items kolom asing ditolak', () => { const d = cadanganSah(); d.tabel.diluar[0].items[0].jahat = 1; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tidak valid'); });
cek('checksum format rusak ditolak', () => { const d = cadanganSah(); d.checksum = 'xyz'; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'Checksum'); });
cek('tanggal kalender mustahil ditolak', () => { const d = cadanganSah(); d.tabel.pengirim[0].hari = '2026-02-31'; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'tidak valid'); });
cek('cadangan kosong ditolak', () => { const d = cadanganSah(); for (const t of TABEL_CADANGAN) d.tabel[t] = []; harusLempar(() => periksaStrukturCadangan(d, 'ats-tsurayya-backup'), 'kosong'); });

cek('CSV formula dinetralkan', () => {
  harus(selCsv('=cmd') === '"\'=cmd"');
  harus(selCsv('+62') === '"\'+62"');
  harus(selCsv('-5') === '"\'-5"');
  harus(selCsv(-5) === '"-5"');
  harus(selCsv('@nama') === '"\'@nama"');
  harus(selCsv('  =x') === '"\'  =x"');
  harus(selCsv('H. SK') === '"H. SK"');
  harus(selCsv('a"b') === '"a""b"');
  harus(selCsv(123) === '"123"');
});

cek('kanonis urutan kunci tidak berpengaruh, isi berpengaruh', () => {
  harus(stringKanonis({ b: 1, a: [2, { d: 4, c: 3 }] }) === stringKanonis({ a: [2, { c: 3, d: 4 }], b: 1 }));
  harus(stringKanonis({ a: 1 }) !== stringKanonis({ a: 2 }));
});

cek('pecahNilai utuh', () => {
  const s = 'x'.repeat(5000);
  harus(pecahNilai(s).join('') === s);
  harus(pecahNilai('').join('') === '');
});

const buatStore = () => {
  const m = new Map();
  return { m, getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } };
};

(async () => {
  const aman = buatStore(), lama = buatStore();
  const sesi = buatPenyimpananSesiAman(aman, lama);
  const nilai = JSON.stringify({ access_token: 'a'.repeat(4000), refresh_token: 'b'.repeat(2000) });
  await sesi.setItem('sb-x-auth-token', nilai);
  cek('sesi besar terpecah & terbaca utuh', () => {});
  harus((await sesi.getItem('sb-x-auth-token')) === nilai, 'nilai sesi berubah');
  harus(aman.m.size > 2, 'tidak terpecah');
  harus(!lama.m.has('sb-x-auth-token'), 'masih di penyimpanan lama');
  // Nilai lebih pendek menimpa: potongan sisa dibuang.
  await sesi.setItem('sb-x-auth-token', 'pendek');
  harus((await sesi.getItem('sb-x-auth-token')) === 'pendek', 'timpa pendek gagal');
  harus(aman.m.size === 2, `potongan sisa tertinggal: ${aman.m.size}`);
  // Migrasi sesi lama.
  const aman2 = buatStore(), lama2 = buatStore();
  lama2.m.set('sb-y-auth-token', nilai);
  const sesi2 = buatPenyimpananSesiAman(aman2, lama2);
  harus((await sesi2.getItem('sb-y-auth-token')) === nilai, 'migrasi gagal');
  harus(!lama2.m.has('sb-y-auth-token'), 'sesi lama tidak dibuang sesudah migrasi');
  harus(aman2.m.size > 2, 'migrasi tidak masuk SecureStore');
  // Potongan hilang -> null, bukan separuh sesi.
  const kunciPotong = [...aman2.m.keys()].find((k) => k.endsWith('__1'));
  aman2.m.delete(kunciPotong);
  harus((await sesi2.getItem('sb-y-auth-token')) === null, 'sesi separuh dikembalikan');
  // Hapus bersih.
  await sesi.removeItem('sb-x-auth-token');
  harus(aman.m.size === 0 && (await sesi.getItem('sb-x-auth-token')) === null, 'hapus tidak bersih');
  lulus += 5;
  console.log(`uji-keamanan: ${lulus} LULUS, ${gagal} GAGAL`);
  if (gagal) process.exit(1);
})().catch((e) => { console.log('GAGAL async:', e.message); process.exit(1); });
