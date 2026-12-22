import { Platform } from 'react-native';

export const theme = {
  colors: {
    navy: '#0b2f5b',
    navyDark: '#123a68',
    // Latar halaman mengikuti tema kaca web (gradien di App.tsx); ini hanya fallback.
    background: '#e8eef8',
    card: 'rgba(255,255,255,0.75)',
    cardSolid: '#ffffff',
    text: '#0b2f5b',
    ink: '#1c2430',
    muted: '#5a6b85',
    border: 'rgba(11,47,91,0.10)',
    danger: '#b91c1c',
    success: '#166534',
    greenDot: '#10b981',
    soft: '#e6eef9',
    white: '#ffffff',
  },
  // Latar body web efektif (#tema-liquid-glass-iphone): dasar #e8edf7 +
  // linear 145deg #edf3fc -> #e7edf7 -> #f2edf8, ditambah radial biru
  // rgba(125,180,255,.48) kiri-atas, pink rgba(236,174,218,.38) kanan-atas,
  // hijau rgba(135,220,196,.34) bawah. RN hanya punya linear gradient, jadi
  // kelima stop ini pendekatan diagonalnya. Stop dibuat cukup pekat agar
  // kehadiran biru -> lavender/pink terasa jelas di layar HP (versi terlalu
  // pucat sebelumnya tampak abu-abu datar), tapi tetap lembut/elegan.
  gradient: ['#a5c6f5', '#c2d8f8', '#dde3f9', '#f2d8ef', '#cfecdf'] as const,
  // Sebaran stop gradien: biru cepat melunak dari kiri-atas, lavender/pink
  // lembut mendominasi tengah-kanan, mint hanya aksen tipis di ujung bawah.
  gradientLocations: [0, 0.3, 0.55, 0.8, 1] as const,
  // Radius proporsional ukuran elemen (permintaan Jamalul 22 Des 2026):
  // bukan angka sama untuk semua kotak, dan beda antar tingkat terasa
  // jelas (naik 3-5px per tingkat, bukan tangga halus 1-2px). Makin
  // besar elemennya makin besar radiusnya, jadi kelihatan sama
  // membulatnya: lencana/cek ~20px -> micro 6; tombol mungil ~24-32px
  // -> xs/sm 9; tombol kecil & kontrol ~34-42px -> buttonSm/control 12;
  // input, tombol utama, ubin kalender ~44-52px -> md/input/button 15;
  // kotak isi/subkartu -> inner 19; ubin setengah/sepertiga layar ->
  // tile 23; kartu selebar layar -> card 27; panel/popup & kartu kaca
  // besar -> glass 32. Pil dan lingkaran penuh tetap pill, tidak ikut
  // skala ini.
  radius: {
    micro: 6, xs: 9, sm: 9, buttonSm: 12, control: 12, md: 15,
    input: 15, button: 15, inner: 19, tile: 23, card: 27, glass: 32, pill: 999,
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  font: {
    // Fallback serif bawaan (dipakai bila font tertanam gagal dimuat).
    serif: Platform.OS === 'ios' ? 'Georgia' : 'serif',
    // Font tertanam (assets/fonts/, dimuat via expo-font di App.tsx).
    // Playfair Display = pendekatan terdekat Georgia webfont di screenshot
    // (serif bold tegas). Masing-masing bobot adalah file static terpisah,
    // jadi di RN dipakai sebagai family sendiri TANPA fontWeight sintetis.
    display: 'PlayfairDisplay-Bold',
    displayExtra: 'PlayfairDisplay-ExtraBold',
    displayBlack: 'PlayfairDisplay-Black',
    // Open Sans = font isi bon web (canvas kirimBonGambar). File static
    // per bobot seperti Playfair: dipakai sebagai family sendiri tanpa
    // fontWeight sintetis — fontWeight angka di beberapa HP (Samsung)
    // tidak menebal nyata, keluhan Jamalul 9 Des 18:42.
    sansSemi: 'OpenSans-SemiBold',
    sansBold: 'OpenSans-Bold',
    sansBlack: 'OpenSans-ExtraBold',
    // Kaligrafi Bismillah: font yang SAMA dengan web (Aref Ruqaa, Google Fonts).
    arabic: 'ArefRuqaa-Regular',
    arabicBold: 'ArefRuqaa-Bold',
  },
  // Tiga tingkat kedalaman agar semua kartu terasa satu keluarga:
  // - shadow     : kartu kaca besar (GlassCard, kop, login) — paling terasa.
  // - shadowCard : kartu isi/daftar biasa (putih & semi-transparan).
  // - shadowSoft : elemen kecil di dalam kartu (ubin menu, chip, lingkaran).
  shadow: {
    shadowColor: '#35507a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 24,
    // elevation 0, sama shadowCard: elevation Android pada kartu tembus
    // pandang menggambar persegi putih di dalam kartu (keluhan Jamalul
    // 22 Des 2026 di kotak-kotak Dashboard). Bayangan iOS tetap jalan.
    elevation: 0,
  },
  shadowCard: {
    shadowColor: '#35507a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    // elevation 0: di Android, elevation pada kartu tembus pandang menggambar
    // persegi putih di dalam kartu (artefak yang dikeluhkan user). Kedalaman
    // di Android cukup dari border putih + latar; bayangan iOS tetap jalan.
    elevation: 0,
  },
  shadowSoft: {
    shadowColor: '#35507a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 6,
    elevation: 1,
  },
} as const;

// Floating biru muda/lembut GLASS senada gradien latar aplikasi
// (Jamalul 23 Des 2026: navy glass warnanya jelek). Ikon/teks navy,
// pill aktif transparan putih tipis, menu terpilih lebih putih.
// Sticky header transparan glass terang
// memakai kacaSticky di bawah, bentuknya tetap full.
export const kacaNav = {
  blurIntensity: 82,
  latar: 'rgba(165,198,245,0.36)',
  blurLatar: 'rgba(194,216,248,0.28)',
  kompensasi: 'rgba(194,216,248,0.26)',
  bayangan: {
    shadowColor: '#35507a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 26,
    elevation: 8,
  },
  tint: ['rgba(165,198,245,0.34)', 'rgba(194,216,248,0.26)', 'rgba(221,227,249,0.32)'] as const,
  tintLocations: [0, 0.55, 1] as const,
  kilau: ['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0)'] as const,
  kilauLocations: [0, 0.4, 1] as const,
  pantulan: ['rgba(255,255,255,0)', 'rgba(255,255,255,0.28)'] as const,
  tepi: 'rgba(255,255,255,0.72)',
  cahayaAtas: 'rgba(255,255,255,0.85)',
  cahayaBawah: 'rgba(165,198,245,0.45)',
} as const;

// Sticky header full transparan glass terang: isi yang lewat di
// bawahnya samar terlihat ter-blur, bukan putih padat.
export const kacaSticky = {
  blurIntensity: 72,
  latar: 'rgba(255,255,255,0.26)',
  blurLatar: 'rgba(255,255,255,0.20)',
  kilau: ['rgba(255,255,255,0.42)', 'rgba(255,255,255,0)'] as const,
  tepiBawah: 'rgba(255,255,255,0.55)',
} as const;
