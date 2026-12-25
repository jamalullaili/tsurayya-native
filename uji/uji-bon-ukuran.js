// Penjaga ukuran per kolom Cetak Bon (Jamalul 24 Des 2026):
// DESK panjang ('Ori (petik)') hanya mengecilkan kolom DESK,
// QTY/HARGA/TOTAL tetap ukuran normal di layar (= gambar WA)
// dan PDF (= WA jatuh PDF).
const fs = require('fs');
const s = fs.readFileSync(__dirname + '/../src/screens/BonScreen.tsx', 'utf8');
let gagal = 0;
const cek = (nama, ok) => { console.log((ok ? 'LULUS ' : 'GAGAL ') + nama); if (!ok) gagal++; };
// Layar baris utama
cek('layar DESK pakai fsDesk', /fontSize: fsDesk \}\]\}[^>]*>\{r\.desk\}/.test(s));
cek('layar QTY tetap fsIsi=13.5', s.includes('const fsIsi = 13.5;') && /\{r\.qty\}/.test(s));
cek('layar tidak ada fsIsi dari ukuranDeskripsi', !/const fsIsi = ukuranDeskripsi/.test(s));
// Layar baris tukar
cek('tukar DESK pakai fsDeskTukar', /fontSize: fsDeskTukar \}\]\}[^>]*>\{f\.baris\.desk\}/.test(s));
cek('tukar angka tetap 13.5', s.includes('const fsIsiTukar = 13.5;'));
// PDF baris utama + tukar
cek('PDF angka tetap 9px', s.includes("const gayaAngkaPdf = 'font-size:9px"));
cek('PDF QTY/HARGA/TOTAL gayaAngkaPdf', (s.match(/gayaAngkaPdf/g) || []).length >= 7);
cek('PDF tidak ada gayaIsiPdf lama', !s.includes('gayaIsiPdf'));
// Pilihan C Jamalul 25 Des: nama anak buah kecil abu di ATAS barang.
const kaki = fs.readFileSync(__dirname + '/../src/lib/bonKaki.ts', 'utf8');
cek('pengambil data terpisah BarisNota+PDF', kaki.includes('desk: string; pengambil?: string; qty') && kaki.includes('desk: string; pengambil?: string; qty: string'));
cek('Diluar pengambil tidak ditempel DESK', kaki.includes("desk: sub.nama || '', pengambil: ambil") && !kaki.includes('awalanDesk'));
cek('baris P desk barang saja + pengambil terpisah', (s.match(/pengambil: namaPengambil\(t\.pengecer\)/g) || []).length === 2 && !s.includes('desk: tandaPengambil(t.pengecer'));
cek('layar nama kecil abu di atas barang', s.includes("color: '#64748b'") && s.indexOf('{r.pengambil}</Text>') < s.indexOf('{r.desk}</Text>', s.indexOf('{r.pengambil}</Text>')));
cek('layar nama anak panjang hanya fsAmbil mengecil', s.includes('const fsAmbil = r.pengambil ? ukuranDeskripsi(r.pengambil, lebarKolomDesk, 10.5, 8)'));
cek('layar angka geser sejajar barang, fsIsi tetap', s.includes('const geserIsi = r.pengambil ? 12 : 0;') && s.includes('paddingTop: 5 + geserIsi'));
cek('layar tanpa anak baris DESK semula', s.includes(') : (') && /fontSize: fsDesk \}\]\}[^>]*>\{r\.desk\}/.test(s));
cek('PDF nama kecil abu di atas barang', s.includes('color:#64748b') && s.includes('${escapeHtml(r.pengambil)}</div><div>${escapeHtml(r.desk)}</div>'));
cek('PDF nama anak panjang hanya fsAmbilPdf mengecil', s.includes('ukuranDeskripsi(r.pengambil, lebarKolomDeskPdf, 7.5, 7.6)'));
cek('PDF angka geser sejajar barang', s.includes("padding-top:calc(1mm + 9px)") && s.includes('r.totalBayar !== undefined ? 15 : 9'));
cek('editor chip tetap menyebut pengambil', s.includes("r.pengambil ? r.pengambil + ' · ' : ''"));
cek('tukar tidak ber-pengambil', !/f\.baris\.pengambil/.test(s));
console.log(gagal ? `${gagal} GAGAL` : 'SEMUA LULUS');
process.exit(gagal ? 1 : 0);
