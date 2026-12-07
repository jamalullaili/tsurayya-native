# Analisis Web ATS-TSURAYYA (ringkas)

Sumber yang dibaca (plain read, tidak dijalankan): repo `jamalullaili/ATS-TSURAYYA` —
`index.html` (~413 KB, 6104 baris), `supabase-data.js`, `supabase-state.js`, `supabase-write.js`, `manifest.json`.

## Struktur web
- Satu halaman besar: Tailwind CDN + Alpine.js, tema terakhir navy `#0b2f5b` / background `#eef3fa`, kartu putih radius 18px.
- Views (`x-show="view === …"`): `dashboard`, `penjualan`, `nota` (gabung `setoran`), `laba`, `uangmakan`, `bon`, `cetak`.
- Navigasi bawah mobile: 6 item — Dashboard, Penjualan, Nota, Laba, Bon, Cetak Bon (fungsi `idxNav()` web menyaring `uangmakan` dari navigasi; Uang Makan dibuka dari kartu Menu). Di app: tab bar pill kaca melayang meniru persis ini, Uang Makan = route tersembunyi.
- Kalender Dashboard web (`calHari()`): tanggal ditandai `ada` bila `trx.some(t => t.hari === iso) || pengirim.some(p => p.hari === iso)` — kolom tanggalnya adalah `hari` (bukan `tgl`; `tgl` hanya dipakai `pembayaran`). Klik tanggal: `setDay(iso)` lalu `go('penjualan')`.
- PWA: `manifest.json` (nama ATS-TSURAYYA, portrait, theme `#0b2f5b`), service worker, ikon 192/512.

## Backend — Supabase (dipakai ulang, bukan dibuat baru)
- URL: `https://whxvywscqqvahiiszbkh.supabase.co`, publishable key di `supabase-data.js` (publik).
- Login: email + password (`signInWithPassword`), session dicek dengan `getSession()`.
- Baca: semua tabel difilter `dihapus = false` (soft delete), order `dibuat_pada`, `id`.
- Tabel (12): pengirim, barang_masuk, transaksi_pengecer, diluar, pembayaran, pembayaran_rincian, setoran_pengirim, pecahan_nota, uang_makan_anak, uang_makan_bayar, uang_makan_absen, riwayat.
- Perkiraan jumlah baris (dari `JUMLAH_SEHARUSNYA`): pengirim 79, barang_masuk 240, transaksi_pengecer 620, diluar 101, pembayaran 590, pembayaran_rincian 680, setoran_pengirim 73, pecahan_nota 2, uang_makan_anak 3, uang_makan_bayar 3, uang_makan_absen 9, riwayat 300.

## Skema yang ditemukan (dari bentukState / pemetaanSupabase)
- `pengirim`: hari, nama, jenis (Pengirim/Centengan), ongkos
- `barang_masuk`: pengirim_id → pengirim, hari, nama, dus, qty, modal
- `transaksi_pengecer`: barang_masuk_id → barang_masuk, hari, jenis, pengecer, qty, harga, total. Jenis diawali `Lapak` = penjualan lapak.
- `diluar`: hari, nama, mode (nominal/rincian), nominal, items (json)
- `pembayaran`: grup_id, kind (P/D/L), nama, tgl, jumlah, metode (Tf/Cash), niat (Lunas/TU), potongan, target_ids (uuid[])
- `pembayaran_rincian`: pembayaran_id, transaksi_id, jenis_transaksi (P/D/L), jumlah
- `setoran_pengirim`: pengirim_id, hari, tanggal, jumlah, metode, niat, potongan, tanggal_tagihan (array tanggal)
- `pecahan_nota`: barang_masuk_id, urutan, qty, modal
- `uang_makan_anak`: nama • `uang_makan_bayar`: anak_id, tanggal, jumlah • `uang_makan_absen`: anak_id, hari, tidak_hadir
- `riwayat`: waktu, nama, teks

## Bon / cetak
- Ukuran A6: `@page { size: 105mm 148mm }`, kop dari konstanta `USAHA` di index.html:
  ATS-TSURAYYA — Supplier dan Distributor Hasil Bumi — BLOK H NO.54 — Pasar Induk Sayur Mayur Kramat Jati — Jakarta Timur — Tlp. 081285633799 — (BCA) 6825012501 • Rud Bati Kamaruddin.
- Tabel: TGL / DESKRIPSI / QTY / HARGA / TOTAL HARGA. Footer: kontak 081217931081, 089525786091, 087810254999 dan “Hormat Kami — Rudi”.
- Di app: direplikasi di `src/screens/BonScreen.tsx` (`bonHtml()`) via expo-print → PDF → expo-sharing.

## Yang belum diport penuh
Logika tulis web (`supabase-write.js`: diff state → upsert per tabel, soft-delete, ganti-seluruh rincian pembayaran & pecahan nota, pemetaan id_lama ↔ uuid) dan perhitungan laba persis web, riwayat, backup Google Drive, dan Firebase di web — lihat README bagian “Status Porting”. (Kalender dashboard sudah diport mengikuti screenshot HP.)
