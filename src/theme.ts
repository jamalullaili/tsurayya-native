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
    amber200: '#fde68a',
    amber300: '#fcd34d',
    amber50: '#fffbeb',
    amber500: '#f59e0b',
    amber600: '#d97706',
    amber700: '#b45309',
    amber800: '#92400e',
    biruLembut: '#eef4fb',
    biruMuda: '#c7dbf5',
    c0369a1: '#0369a1',
    c101623: '#101623',
    c333333: '#333333',
    c35507a: '#35507a',
    c57534e: '#57534e',
    c78350f: '#78350f',
    ca7f3d0: '#a7f3d0',
    ca7f3d7: '#a7f3d7',
    ca8a29e: '#a8a29e',
    cc3ccd8: '#c3ccd8',
    cfdf2f8: '#fdf2f8',
    cfecdd3: '#fecdd3',
    cfef9c3: '#fef9c3',
    emerald100: '#d1fae5',
    emerald50: '#ecfdf5',
    emerald600: '#059669',
    emerald700: '#047857',
    emerald800: '#065f46',
    green50: '#f0fdf4',
    indigo700: '#4338ca',
    orange100: '#ffedd5',
    orange50: '#fff7ed',
    orange800: '#9a3412',
    red600: '#dc2626',
    rose100: '#ffe4e6',
    rose300: '#fda4af',
    rose50: '#fff1f2',
    rose600: '#e11d48',
    rose700: '#be123c',
    rose800: '#9f1239',
    sky200: '#bae6fd',
    slate100: '#f1f5f9',
    slate200: '#e2e8f0',
    slate300: '#cbd5e1',
    slate400: '#94a3b8',
    slate50: '#f8fafc',
    slate500: '#64748b',
    slate600: '#475569',
    slate700: '#334155',
    slate800: '#1e293b',
    slate900: '#0f172a',
    stone700: '#44403c',
    red100: '#fee2e2',
    orange300: '#fdba74',
    stone50: '#fafaf9',
    indigo50: '#eef2ff',
    sky100: '#e0f2fe',
    stone300: '#d6d3d1',
    orange700: '#c2410c',
    blue200: '#bfdbfe',
    pink700: '#be185d',
    green200: '#bbf7d0',
    emerald300: '#6ee7b7',
    violet700: '#6d28d9',
    lime700: '#4d7c0f',
    stone800: '#292524',
    emerald900: '#064e3b',
    pink800: '#9d174d',
    teal700: '#0f766e',
    bismillah: '#111111',
    kopAlamat: '#4b4237',
    calDow: '#a39e93',
    bonHead: '#4a6a92',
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
  // Radius efektif web: .card = 22px; kartu kaca besar 28px mengikuti
  // referensi "Kaca Modern" (sudut lebih membulat dan lembut).
  radius: { card: 22, glass: 28, input: 14, button: 14, pill: 999 },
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
