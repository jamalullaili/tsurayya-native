# ATS-TSURAYYA — Aplikasi Android (Expo / React Native + TypeScript)

Versi native dari web https://jamalullaili.github.io/ATS-TSURAYYA/ — memakai **backend Supabase yang sama persis** (tidak ada backend baru). Login memakai akun Supabase yang sama dengan versi web.

## Menjalankan di HP (Expo Go)

```bash
cd ATS-TSURAYYA-App
npm install
npx expo start
```

Scan QR code dengan aplikasi **Expo Go** di Android. Pastikan HP dan komputer satu jaringan Wi-Fi. Login dengan email + password yang sama seperti di web.

## Build APK (untuk dibagikan / diinstall langsung)

```bash
npm install -g eas-cli   # sekali saja
eas login                # akun Expo kamu
eas build -p android --profile preview
```

Profile `preview` di `eas.json` menghasilkan **APK**. Untuk Play Store gunakan profile `production` (menghasilkan AAB). Package Android: `com.jamalullaili.atstsurayya`.

## Arsitektur

```
App.tsx                     Navigasi: Login -> tab bar pill kaca melayang 6 tab (persis screenshot HP web)
src/lib/supabase.ts         Client Supabase (URL + publishable key sama dengan web, session di AsyncStorage)
src/lib/types.ts            Tipe tabel Supabase (dari supabase-state.js / supabase-write.js web)
src/lib/format.ts           formatRupiah, formatTanggal (id-ID), formatAngka
src/theme.ts                Navy #0b2f5b, gradien kaca web, kartu kaca radius 30, family font tertanam
assets/fonts/               ArefRuqaa-Regular/Bold + PlayfairDisplay-Bold/ExtraBold/Black (Google Fonts resmi)
src/components/common.tsx   GradientBg, AppHeader (logo+tanggal pill+pencarian), GlassCard (BlurView), ScreenHeader
src/context/AuthContext.tsx Session Supabase, signInWithPassword, signOut
src/screens/
  LoginScreen.tsx           Email + password
  DashboardScreen.tsx       Header web, Bismillah, kartu kop logo asli, kalender 'Buka catatan' + titik hijau, kartu Menu, statistik, logout
  PenjualanScreen.tsx       List transaksi_pengecer + diluar, ada pencarian
  NotaScreen.tsx            List pembayaran + setoran_pengirim, badge LUNAS / TU
  LabaScreen.tsx            Ringkasan penjualan, pembayaran, estimasi modal & laba (lihat catatan di layarnya)
  UangMakanScreen.tsx       Anak, pembayaran, dan absen uang makan
  BonScreen.tsx             Form bon -> PDF A6 105x148mm (expo-print) -> share (expo-sharing)
ANALISIS.md                 Ringkasan analisis struktur & skema web
```

## Status Porting

**Sudah jalan (baca data REAL dari Supabase):**
- Login/logout Supabase Auth, session persisten.
- Tab bar pill kaca melayang persis screenshot HP web: Dashboard, Penjualan, Nota, Laba, Bon, Cetak Bon (Cetak Bon = layar Bon mode cetak). Uang Makan jadi screen tersembunyi dari tab bar, dibuka dari kartu Menu di Dashboard — sama seperti web (uangmakan disaring dari navigasi bawah).
- Semua list menampilkan loading / error (dengan tombol coba lagi) / empty state, pull-to-refresh, format Rupiah & tanggal Indonesia.
- Bon: form pembeli + item, total otomatis, preview total, cetak/share PDF ukuran A6 dengan kop & kontak persis dari web.

**Masih TODO (belum diport penuh):**
- **Logika tulis kompleks dari `supabase-write.js`** — web membandingkan seluruh state aplikasi dengan snapshot terakhir, lalu upsert per tabel, soft-delete (`dihapus=true`), dan mengganti seluruh `pembayaran_rincian` & `pecahan_nota` per pembayaran/barang, dengan pemetaan `id_lama` ↔ uuid. Ini belum diport; app saat ini **read-mostly** (satu-satunya “tulis” adalah membuat PDF bon secara lokal, bon memang tidak disimpan ke database di web). Tambah/edit/hapus transaksi, pembayaran, dan setoran dari app harus menunggu port modul ini agar tidak merusak konsistensi data web.
- Perhitungan **laba persis web** (pecahan nota, ongkos pengirim, alokasi pembayaran rincian, Lapak/TU). Layar Laba saat ini menampilkan estimasi modal dari `barang_masuk` dan mencantumkan catatannya secara terbuka.
- Halaman Riwayat, pecahan nota, backup Google Drive, dan fitur Firebase yang ada di web.


## Penyesuaian Tampilan — Mengikuti Screenshot HP Web (referensi utama)

Tampilan disesuaikan PERSIS mengikuti screenshot HP (Chrome Android) web asli:
- **Latar gradien kaca** (`expo-linear-gradient`): biru muda kiri-atas -> lavender -> pink lembut kanan -> kehijauan lembut bawah; semua screen transparan di atas gradien ini.
- **Header Dashboard**: logo kecil + 'ATS-TSURAYYA' serif navy, pill tanggal hari ini (dd/mm/yy), pill pencarian 'Cari pengecer…' (menuju Penjualan). Screen lain memakai `ScreenHeader` bergaya sama.
- **Bismillah** Arab besar di tengah, lalu **kartu kop kaca**: logo asli user (`assets/logo.png`, disalin dari `icon-512.png` repo web; juga jadi `assets/icon.png`), 'ATS-TSURAYYA' serif sangat besar, tagline, 'BLOK H NO. 54', alamat Pasar Induk Kramat Jati.
- **Kalender 'Buka catatan'**: tombol bulan < > bulat putih, hari Sen–Min, tanggal terpilih lingkaran navy gelap + shadow. **Titik hijau** = ada transaksi, diimplementasikan sama seperti `calHari()` web: query kolom `hari` pada `transaksi_pengecer` + `pengirim` untuk bulan yang tampil (ditambah `diluar` yang juga berkolom `hari`). Memilih tanggal menampilkan ringkasan + daftar catatan tanggal itu di bawah kalender, dan tombol 'Buka di Penjualan' membuka Penjualan terfilter tanggal tersebut.
- **Kartu Menu** di bawah kalender dengan label & deskripsi persis web (Penjualan, Nota, Laba, Bon, Uang Makan, Cetak Bon), lalu statistik ringkasan yang sudah ada.
- **Navigasi bawah**: pill kaca melayang (floating, radius 32, putih semi-transparan, shadow), tab aktif = pill putih + teks navy bold. Ikon: grid (Dashboard), keranjang (Penjualan), catatan (Nota), grafik naik (Laba), receipt (Bon), printer (Cetak Bon).

## Penyesuaian Semua Menu — Font Tertanam & Efek Kaca (lanjutan)

Perbaikan kesamaan tampilan diterapkan ke **semua layar**, bukan hanya Dashboard:

- **Font tertanam** (`expo-font`, file di `assets/fonts/`, juga didaftarkan di plugin expo-font `app.json` agar tertanam di build native; dimuat di `App.tsx` dengan layar loading sederhana — bila gagal, app tetap dibuka dengan serif bawaan):
  - **Aref Ruqaa Regular + Bold** — font yang SAMA dengan web untuk kaligrafi **Bismillah** di Dashboard.
  - **Playfair Display Bold / ExtraBold / Black** (static, bukan variable) — serif bold tegas pengganti Georgia webfont, dipakai untuk kop & header 'ATS-TSURAYYA' di semua screen, judul Login, dan judul bon (di PDF: `font-family 'Playfair Display', Georgia, serif`).
  - Sumber: Google Fonts resmi (keluarga `Aref Ruqaa` & `Playfair Display` dari repo google/fonts, file static diunduh via fonts.gstatic.com: Aref Ruqaa v26, Playfair Display v40). Terbukti terbawa bundler: kelima file muncul di output `npx expo export --platform android`.
- **Efek kaca / blur** (`expo-blur`): `BlurView` intensity ringan tint light (Android: `experimentalBlurMethod="dimezisBlurView"`) di balik **GlassCard Dashboard (kop + kalender + menu)**, **tab bar pill melayang**, dan **kartu Login**. Fallback: background putih semi-transparan yang sudah ada, jadi tetap terbaca bila blur native bermasalah.
- **Per menu:**
  - *Dashboard*: Bismillah kini Aref Ruqaa tertanam; kop 'ATS-TSURAYYA' Playfair Black 28px, tagline letter-spacing 0.8 + spasi ganda (pendekatan justify antar-kata web), 'BLOK H NO. 54' 24px; GlassCard kop/kalender/menu memakai BlurView.
  - *Penjualan*: header Playfair; pencarian pill membulat; kartu baris putih semi-transparan (0.72) radius 24 di atas gradien; banner tanggal navy (tetap).
  - *Nota*: header Playfair; kartu semi-transparan radius 24; badge **LUNAS** hijau / **TU / BELUM** oranye (tetap seperti sebelumnya).
  - *Laba*: header Playfair; kartu ringkasan semi-transparan radius 24, judul & angka navy (tetap).
  - *Bon & Cetak Bon*: header Playfair; input kini membulat (pill, putih 92%); kotak item semi-transparan radius 24; tombol navy; judul pada PDF bon memakai Playfair Display/Georgia.
  - *Uang Makan*: header Playfair; kartu semi-transparan radius 24 konsisten menu lain.
  - *Login*: judul Playfair Black; kartu kaca radius 30 + BlurView; input pill putih; tombol 'Masuk' navy.

### Sisa perbedaan dari screenshot HP web (jujur)
- **Judul serif**: web memakai Georgia asli; app memakai **Playfair Display tertanam** — sama-sama serif bold tegas dan tampilannya sangat dekat, tapi bentuk hurufnya tidak identik 100% dengan Georgia.
- **Efek kaca**: web memakai backdrop-blur CSS di browser; app memakai BlurView native di komponen kaca utama (Dashboard, tab bar, Login). Layar list (Penjualan/Nota/Laba/Uang Makan/Bon) memakai putih semi-transparan di atas gradien yang sama **tanpa blur per kartu** (demi performa scroll Android) — nuansanya sama, blur-nya lebih ringan.
- **Tagline kop**: web meratakan kata dengan `text-align: justify`; RN tidak punya justify antar-kata, didekati dengan spasi ganda + letter-spacing.
- **PDF bon**: font judul di dalam PDF bergantung font WebView/print Android (`'Playfair Display', Georgia, serif` — umumnya jatuh ke serif bawaan perangkat), tidak memakai font tertanam app.

## Catatan Keamanan
- Yang dipakai di app hanya **publishable (anon) key** Supabase yang memang sudah terekspos di situs web publik. Jangan pernah memasukkan service-role key ke app.
