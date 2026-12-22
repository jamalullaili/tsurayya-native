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
  // Skala radius sebanding ukuran elemen (permintaan Jamalul 22 Des 2026):
  // bukan angka yang sama untuk semua kotak, melainkan kelihatan sama
  // membulatnya — kotak/tombol kecil radiusnya kecil, yang besar lebih
  // besar. Patokannya tinggi elemen: lencana/cek ~20px -> micro, tombol
  // mungil ~26-30px -> xs/sm, tombol kecil ~34-38px -> buttonSm/control,
  // input & tombol utama ~44-52px -> md, kotak isi/subkartu -> inner,
  // ubin setengah/sepertiga layar -> tile, kartu selebar layar -> card,
  // panel/popup & kartu kaca besar -> glass. Pil dan lingkaran penuh
  // tetap pill, tidak ikut skala ini.
  radius: {
    micro: 6, xs: 8, sm: 9, buttonSm: 10, control: 12, md: 14,
    input: 14, button: 14, inner: 16, tile: 18, card: 22, glass: 28, pill: 999,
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
    elevation: 5,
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
