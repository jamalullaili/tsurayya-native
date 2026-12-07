import { Platform } from 'react-native';

export const theme = {
  colors: {
    navy: '#0b2f5b',
    navyDark: '#123a68',
    // Latar halaman mengikuti tema kaca web (gradien di App.tsx); ini hanya fallback.
    background: '#e8eef8',
    card: 'rgba(255,255,255,0.72)',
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
  // Gradien latar screenshot HP web: biru muda kiri-atas -> lavender ->
  // pink lembut kanan -> kehijauan lembut di bawah.
  gradient: ['#a9c8f5', '#ccd8f6', '#ecd8ef', '#f8daea', '#dcf0e3'] as const,
  radius: { card: 24, glass: 30, input: 14, button: 14, pill: 999 },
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
    // Kaligrafi Bismillah: font yang SAMA dengan web (Aref Ruqaa, Google Fonts).
    arabic: 'ArefRuqaa-Regular',
    arabicBold: 'ArefRuqaa-Bold',
  },
  shadow: {
    shadowColor: '#35507a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 22,
    elevation: 5,
  },
} as const;
