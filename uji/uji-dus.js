// Harness Dus/coli desimal: 2,5 harus tampil berkoma, tersimpan 2.5,
// dan tidak terbaca 25 di popup barang, Foto Catatan, total, backup.
// Compile dulu dari folder project:
//   npx tsc src/lib/format.ts src/lib/keamananData.ts src/lib/bacaFoto.ts
//     --outDir /tmp/ujidus --module commonjs --target es2020
//     --skipLibCheck --ignoreConfig
// lalu salin berkas ini ke /tmp/ujidus/uji-dus.js dan jalankan:
//   node /tmp/ujidus/uji-dus.js /home/hatch/workspace/ATS-TSURAYYA-App
const fs = require('fs');
const path = require('path');
const Module = require('module');
const muatAsli = Module._load;
Module._load = function (req, ...sisa) {
  if (req === 'expo-secure-store') return { getItemAsync: async () => '', setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 };
  if (req === './supabase') return { supabase: { auth: { getSession: async () => ({ data: { session: { user: { email: 'admin@uji' } } } }) } } };
  if (req === './peran') return { peranDariEmail: () => 'admin' };
  return muatAsli.call(this, req, ...sisa);
};
const { formatAngka } = require('./format');
const { periksaStrukturCadangan, buatPayloadPulihkan, TABEL_CADANGAN } = require('./keamananData');
const { bacaFotoCatatan } = require('./bacaFoto');

let lulus = 0, gagal = 0;
const cek = (nama, ok, info = '') => {
  if (ok) { lulus++; console.log('LULUS', nama); }
  else { gagal++; console.log('GAGAL', nama, info); }
};
const repo = process.argv[2] || path.join(__dirname, '..');
const baca = (rel) => fs.readFileSync(path.join(repo, rel), 'utf8');

(async () => {
  // Tampil/edit/total Penjualan memakai formatAngka yang sama.
  cek('tampil 2.5 sebagai 2,5', formatAngka(2.5) === '2,5', formatAngka(2.5));
  cek('total dus 2,5 + 1,25 = 3,75', formatAngka(2.5 + 1.25) === '3,75', formatAngka(2.5 + 1.25));
  cek('dus bulat lama tetap tanpa koma', formatAngka(8) === '8', formatAngka(8));

  // Wiring popup barang: komponen desimal qty, simpan keDesimal,
  // nilai edit lama diformat berkoma (bukan String(2.5) = "2.5").
  const crud = baca('src/components/CrudPenjualan.tsx');
  cek('popup Dus/Coli memakai InputDesimal', /<InputDesimal value=\{dus\}/.test(crud));
  cek('popup simpan dus keDesimal', /dus: keDesimal\(dus\)/.test(crud));
  cek('popup edit dus tampil berkoma', /useState\(d \? formatAngka\(Number\(d\.dus\)/.test(crud));
  cek('InputDesimal keyboard decimal-pad + formatKetikDesimal',
    /keyboardType="decimal-pad" onChangeText=\{\(v\) => onChangeText\(formatKetikDesimal\(v\)\)\}/.test(crud));

  // Wiring Periksa Foto: dus barang bisa diedit berkoma dan disimpan
  // keDesimal; dus pembeli hasil AI ditampilkan berkoma.
  const foto = baca('src/components/FotoCatatan.tsx');
  cek('Periksa Foto dus formatKetikDesimal + decimal-pad',
    /nilai=\{b\.dus\}[\s\S]{0,200}?format=\{formatKetikDesimal\}/.test(foto) && /placeholder="Dus"[^>]*keyboardType="decimal-pad"/.test(foto));
  cek('Periksa Foto simpan dus keDesimal', /dus: keDesimal\(b\.dus\)/.test(foto));
  cek('Periksa Foto dus barang/pembeli tampil berkoma',
    /dus: b\.dus \? formatAngka\(b\.dus\)/.test(foto) && /dus: x\.dus \? formatAngka\(x\.dus\)/.test(foto));

  // Bacaan AI: dus barang 2.5 dan dus pembeli "1,5" tidak dibulatkan.
  global.fetch = async () => ({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      tanggal: '2026-12-25',
      pengirim: [{ nama: 'P. Imam Kbm', ongkos: 1000, barang: [{
        nama: 'Ori', dus: 2.5, qtyTotal: 80,
        pembeli: [{ nama: 'H. SK', lapak: false, lapakJenis: 'Lapak', dus: '1,5', qty: 80, harga: 70000, totalTertulis: null, tanggalLain: null }],
      }] }],
      diluar: [], dilewati: [],
    }) }] } }] }),
  });
  const h = await bacaFotoCatatan('kunci-uji', [{ base64: 'AAAA', mimeType: 'image/jpeg' }]);
  cek('AI dus barang 2,5 tidak dibulatkan', h.pengirim[0].barang[0].dus === 2.5, String(h.pengirim[0].barang[0].dus));
  cek('AI dus pembeli 1,5 tidak dibulatkan', h.pengirim[0].barang[0].pembeli[0].dus === 1.5,
    String(h.pengirim[0].barang[0].pembeli[0].dus));

  // Backup/restore: dus 2.5 lolos validasi dan payload apa adanya.
  const tabel = {};
  for (const t of TABEL_CADANGAN) tabel[t] = [];
  tabel.barang_masuk = [{ id: 'b1', pengirim_id: 'p1', hari: '2026-12-25', nama: 'Ori', dus: 2.5, qty: 80, modal: 60000, dihapus: false }];
  let sah = true;
  try {
    periksaStrukturCadangan(
      { app: 'ATS-TSURAYYA', format: 'ats-tsurayya-backup', versi: 1, tabel },
      'ats-tsurayya-backup');
  } catch { sah = false; }
  cek('backup dus 2.5 lolos validasi', sah);
  cek('payload restore dus tetap 2.5', buatPayloadPulihkan(tabel).barang_masuk[0].dus === 2.5);

  console.log(`\nuji-dus: ${lulus} LULUS, ${gagal} GAGAL`);
  process.exit(gagal ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
