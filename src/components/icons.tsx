import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

// ============================================================================
// Ikon yang SAMA dengan web: web memakai tiga set font ikon —
//   @phosphor-icons/web gaya fill, remixicon, dan Font Awesome 6 solid.
// Berkas TTF ketiga set itu dibundel di assets/fonts/ (dari sumber yang sama
// dengan <link> ikon web) dan dimuat via expo-font di App.tsx. Codepoint di
// bawah diambil dari CSS resmi ketiga set tersebut.
// ============================================================================

const PH = { 'chart-line-up': '\ue156', 'receipt': '\ue3ec', 'file-text': '\ue23a', 'chart-bar': '\ue150', 'clock-countdown': '\ued2c', 'wallet': '\ue68a', 'user': '\ue4c2', 'calendar-blank': '\ue10a', 'caret-double-down': '\ue126', 'caret-double-up': '\ue12c', 'arrows-in-simple': '\ue09e', 'arrows-out-simple': '\ue0a6', 'file-plus': '\ue236', 'phone': '\ue3b8', 'whatsapp-logo': '\ue5d0', 'eye': '\ue220', 'eye-slash': '\ue224' } as const;
const RI = { 'dashboard-fill': '\uec13', 'shopping-cart-2-fill': '\uf11d', 'file-edit-fill': '\uecda', 'hand-coin-fill': '\uedf0', 'printer-fill': '\uf028', 'truck-fill': '\uf230', 'wallet-fill': '\uf2ad', 'time-fill': '\uf20e', 'bill-fill': '\ueac1', 'bar-chart-fill': '\uea99' } as const;
const FA = { 'database': '\uf1c0', 'chevron-down': '\uf078', 'user-clock': '\uf4fd', 'pen': '\uf044', 'trash': '\uf2ed', 'cari': '\uf002' } as const;

export type PhName = keyof typeof PH;
export type RiName = keyof typeof RI;
export type FaName = keyof typeof FA;

interface IconProps { size?: number; color?: string; style?: StyleProp<TextStyle>; }

function Glyph({ font, ch, size = 20, color, style }: IconProps & { font: string; ch: string }) {
  return (
    <Text style={[{ fontFamily: font, fontSize: size, color, lineHeight: size + 2, textAlign: 'center', includeFontPadding: false }, style]}>
      {ch}
    </Text>
  );
}

/** Ikon Phosphor gaya fill (kelas ph-fill ph-* di web). */
export function PhIcon({ name, ...p }: IconProps & { name: PhName }) {
  return <Glyph font="PhosphorFill" ch={PH[name]} {...p} />;
}
/** Ikon Remix (kelas ri-* di web). */
export function RiIcon({ name, ...p }: IconProps & { name: RiName }) {
  return <Glyph font="RemixIcon" ch={RI[name]} {...p} />;
}
/** Ikon Font Awesome 6 solid (kelas fa-solid fa-* di web). */
export function FaIcon({ name, ...p }: IconProps & { name: FaName }) {
  return <Glyph font="FontAwesomeSolid" ch={FA[name]} {...p} />;
}
