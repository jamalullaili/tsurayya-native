import React from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { MaterialIcons } from '@expo/vector-icons';
import { theme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo.png');

/** Latar gradien kaca persis nuansa screenshot HP web (absolut, di belakang konten). */
export function GradientBg() {
  return (
    <LinearGradient
      colors={theme.gradient as unknown as [string, string, ...string[]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

export function formatTanggalPill(d = new Date()): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}/${mm}/${yy}`;
}

/**
 * Header bergaya screenshot HP web: logo kecil + ATS-TSURAYYA serif navy,
 * pill tanggal hari ini, dan pill pencarian di kanan.
 * onSearchPress opsional (di Dashboard -> membuka Penjualan).
 */
export function AppHeader({ onSearchPress }: { onSearchPress?: () => void }) {
  return (
    <View style={s.header}>
      <Image source={LOGO} style={s.headerLogo} resizeMode="contain" />
      <Text style={s.headerBrand} numberOfLines={1}>ATS-TSURAYYA</Text>
      <View style={s.pill}>
        <MaterialIcons name="calendar-month" size={15} color="#e05252" />
        <Text style={s.pillText}>{formatTanggalPill()}</Text>
      </View>
      <TouchableOpacity style={[s.pill, s.searchPill]} onPress={onSearchPress} activeOpacity={0.7}>
        <MaterialIcons name="search" size={15} color={theme.colors.muted} />
        <Text style={[s.pillText, { color: theme.colors.muted, fontWeight: '500' }]} numberOfLines={1}>Cari pengecer…</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Header ringkas untuk screen selain Dashboard, gaya konsisten dengan AppHeader. */
export function ScreenHeader({ title }: { title: string }) {
  return (
    <View style={[s.header, { marginBottom: 12 }]}>
      <Image source={LOGO} style={s.headerLogo} resizeMode="contain" />
      <Text style={[s.headerBrand, { fontSize: 17 }]} numberOfLines={1}>{title}</Text>
      <View style={s.pill}>
        <MaterialIcons name="calendar-month" size={15} color="#e05252" />
        <Text style={s.pillText}>{formatTanggalPill()}</Text>
      </View>
    </View>
  );
}

export function StateView({ loading, error, empty, onRetry }: {
  loading?: boolean; error?: string | null; empty?: string | null; onRetry?: () => void;
}) {
  if (loading) return <View style={s.c}><ActivityIndicator color={theme.colors.navy} /><Text style={s.t}>Memuat data…</Text></View>;
  if (error) return (
    <View style={s.c}><Text style={[s.t, { color: theme.colors.danger }]}>{error}</Text>
      {onRetry ? <TouchableOpacity style={s.b} onPress={onRetry}><Text style={s.bt}>Coba lagi</Text></TouchableOpacity> : null}
    </View>
  );
  if (empty) return <View style={s.c}><Text style={s.t}>{empty}</Text></View>;
  return null;
}

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/**
 * Kartu kaca besar seperti screenshot: putih semi-transparan, radius ~30, shadow lembut.
 * Di balik konten ada BlurView (intensity ringan, tint light) meniru backdrop-blur
 * CSS web; backgroundColor semi-transparan pada BlurView sekaligus jadi fallback
 * bila blur native tidak tersedia/bermasalah di perangkat Android tertentu.
 */
export function GlassCard({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <View style={[s.glass, style]}>
      <BlurView
        intensity={45}
        tint="light"
        experimentalBlurMethod="dimezisBlurView"
        style={[StyleSheet.absoluteFill, s.glassBlur]}
      />
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  c: { padding: 24, alignItems: 'center', gap: 10 },
  t: { color: theme.colors.muted, fontSize: 14, textAlign: 'center' },
  b: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, paddingHorizontal: 16, paddingVertical: 9 },
  bt: { color: '#fff', fontWeight: '700' },
  card: {
    backgroundColor: theme.colors.card, borderRadius: theme.radius.card,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
    padding: 14, marginBottom: 10, ...theme.shadow, shadowOpacity: 0.08,
  },
  glass: {
    backgroundColor: 'rgba(255,255,255,0.45)', borderRadius: theme.radius.glass,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    padding: 20, marginBottom: 16, ...theme.shadow,
  },
  glassBlur: { borderRadius: theme.radius.glass, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.35)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6 },
  headerLogo: { width: 36, height: 36 },
  // Judul header memakai Playfair Display Black tertanam (pendekatan Georgia webfont);
  // fontWeight normal karena bobot sudah dari file font static-nya.
  headerBrand: { fontFamily: theme.font.displayBlack, fontSize: 16, color: theme.colors.navy, flexShrink: 1, letterSpacing: 0.3 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 7,
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.10, shadowRadius: 8, elevation: 2,
  },
  pillText: { fontSize: 12, fontWeight: '700', color: theme.colors.ink },
  searchPill: { flex: 1, minWidth: 0 },
});

export const screenStyles = StyleSheet.create({
  // Transparan: gradien dari App.tsx yang menjadi latar semua screen.
  root: { flex: 1, backgroundColor: 'transparent' },
  // Padding bawah besar agar konten tidak tertutup tab bar melayang.
  list: { padding: 16, paddingBottom: 118 },
  title: { fontSize: 20, fontWeight: '800', color: theme.colors.text, marginBottom: 4 },
  subtitle: { fontSize: 13, color: theme.colors.muted, marginBottom: 14 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.text },
  rowSub: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '800', color: theme.colors.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
});
