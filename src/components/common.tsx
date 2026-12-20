import React, { useState } from 'react';
import { FaIcon, PhIcon } from './icons';
import { ActivityIndicator, Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { theme } from '../theme';
import CariGlobal from './CariGlobal';
import { pakaiTanggalBersama } from '../lib/tanggalBersama';

// Logo versi transparan (latar putih logo.png dibuat alpha) agar menyatu
// dengan kartu kaca/latar, tidak tampil sebagai kotak putih.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo-transparent.png');

/** Latar gradien kaca persis nuansa screenshot HP web (absolut, di belakang konten). */
export function GradientBg() {
  return (
    <LinearGradient
      colors={theme.gradient as unknown as [string, string, ...string[]]}
      locations={theme.gradientLocations as unknown as [number, number, ...number[]]}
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
export function AppHeader({ onSearchPress, sticky, tanggal }: { onSearchPress?: () => void; sticky?: boolean; tanggal?: string }) {
  // Pill tanggal mengikuti tanggal terpilih layar (Penjualan/Nota) bila
  // diberikan — permintaan Jamalul 8 Des 00:49 agar tanggal header selalu
  // sama dengan tanggal penjualan/nota, bukan selalu hari ini.
  const [tanggalBersama, setTanggalBersama] = pakaiTanggalBersama();
  const tanggalAktif = tanggal ?? tanggalBersama;
  const teksTanggal = formatTanggalPill(new Date(tanggalAktif + 'T12:00:00'));
  const [kalBuka, setKalBuka] = useState(false);
  // Pencarian global header berfungsi penuh seperti web (9 Des 20:53):
  // pill pencarian membuka CariGlobal dari menu mana pun. onSearchPress
  // lama (Dashboard -> lompat ke Penjualan) tidak dipakai lagi.
  const [cariBuka, setCariBuka] = useState(false);
  void onSearchPress;
  const isi = (
    <>
      <Image source={LOGO} style={s.headerLogo} resizeMode="contain" />
      <Text style={s.headerBrand} numberOfLines={1}>ATS-TSURAYYA</Text>
      {/* Pill tanggal bisa diketuk: mengubah tanggal Penjualan & Nota
          dari header menu mana pun (Jamalul 12 Des 01:39). */}
      <TouchableOpacity style={s.pill} onPress={() => setKalBuka(true)} activeOpacity={0.7}>
        <PhIcon name="calendar-blank" size={15} color={theme.colors.navy} />
        <Text style={s.pillText}>{teksTanggal}</Text>
      </TouchableOpacity>
      {kalBuka ? <PopupKalender tanggal={tanggalAktif} onPilih={(iso) => { setTanggalBersama(iso); setKalBuka(false); }} onTutup={() => setKalBuka(false)} /> : null}
      <TouchableOpacity style={[s.pill, s.searchPill]} onPress={() => setCariBuka(true)} activeOpacity={0.7}>
        <FaIcon name="cari" size={13} color={theme.colors.navy} />
        <Text style={s.searchText} numberOfLines={1}>Cari pengecer, centengan...</Text>
      </TouchableOpacity>
      <CariGlobal buka={cariBuka} onTutup={() => setCariBuka(false)} />
    </>
  );
  if (!sticky) return <View style={s.header}>{isi}</View>;
  // Sticky: header tetap terlihat saat halaman di-scroll (seperti web).
  // Latar kaca kuat: BlurView intensitas tinggi + putih tembus pandang +
  // kilau gradien di atas + garis bawah tipis; konten yang lewat di bawahnya
  // ter-blur. Padding horizontal 16 konsisten dengan isi screen.
  return (
    <View style={s.headerSticky}>
      {/* BlurView dikembalikan untuk semua platform 8 Des 12:47 atas
          permintaan Jamalul ("balikin lagi effect kacanya") — efek kaca
          lebih penting baginya daripada penghematan performa 04:19. */}
      <BlurView
        intensity={95}
        tint="light"
        experimentalBlurMethod="dimezisBlurView"
        style={[StyleSheet.absoluteFill, s.headerStickyBlur]}
      />
      <LinearGradient colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} style={s.headerSheen} pointerEvents="none" />
      <View style={[s.header, { marginBottom: 0 }]}>{isi}</View>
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
        <PhIcon name="calendar-blank" size={15} color={theme.colors.navy} />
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
      {onRetry ? <TouchableOpacity style={s.b} onPress={onRetry} activeOpacity={0.8}><Text style={s.bt}>Coba lagi</Text></TouchableOpacity> : null}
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
        intensity={88}
        tint="light"
        experimentalBlurMethod="dimezisBlurView"
        style={[StyleSheet.absoluteFill, s.glassBlur]}
      />
      {/* Kilau liquid glass: gradien putih tipis memudar dari tepi atas kartu. */}
      <LinearGradient colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} style={s.glassSheen} pointerEvents="none" />
      {children}
    </View>
  );
}

/**
 * Dua kartu tab besar berdampingan persis web (menu Nota & Bon):
 * aktif bg-stone-900 (#0f172a) teks putih + shadow, nonaktif putih/75 teks slate-600.
 * Tiap kartu: ikon + judul, di bawahnya subjudul kecil opacity .75.
 */
export function TabKartuDua({ opsi, aktif, onPilih }: {
  opsi: Array<{ id: string; label: string; sub: string; icon: React.ReactNode }>;
  aktif: string;
  onPilih: (id: string) => void;
}) {
  return (
    <View style={s.tabRow}>
      {opsi.map((o) => {
        const on = o.id === aktif;
        return (
          <TouchableOpacity key={o.id} activeOpacity={0.8} onPress={() => onPilih(o.id)}
            style={[s.tabKartu, on ? s.tabKartuAktif : s.tabKartuMati]}>
            <View style={s.tabJudulRow}>
              {o.icon}
              <Text style={[s.tabJudul, { color: on ? theme.colors.white : theme.colors.slate600 }]}>{o.label}</Text>
            </View>
            <Text style={[s.tabSub, { color: on ? 'rgba(255,255,255,0.75)' : 'rgba(71,85,105,0.75)' }]}>{o.sub}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * Banner pemilih tanggal amber persis web (Penjualan & Nota):
 * label uppercase amber-900, lalu "Ubah Tanggal:" dengan tombol geser hari
 * ‹ › dan pill tanggal DD/MM/YYYY di tengahnya. Tanggal hanya tampil SATU
 * kali — yang di tengah panah; tanggal besar di kanan label DIHAPUS karena
 * tampil dobel (koreksi Jamalul 8 Des 00:55: yang dibuang harusnya yang
 * atas, bukan yang di tengah panah).
 */
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const NAMA_HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
// Pill tanggal TANPA nama hari (koreksi Jamalul 8 Des 16:26: nama hari
// yang panjang membuat pill melebar dan tombol panah terdorong turun;
// pill cukup DD/MM/YYYY agar barisnya tetap diam di tempat).

/**
 * Popup kalender bulanan pemilih tanggal — dipakai BannerTanggal dan
 * pemilih tanggal di popup CRUD (permintaan Jamalul 8 Des 18:06: tanggal
 * di popup Bayar bisa diklik & dipilih seperti tanggal Penjualan).
 * Ubin rounded 14, hari ini ring navy, terpilih slate, tombol
 * Hari Ini/Tutup.
 */
export function PopupKalender({ tanggal, onPilih, onTutup }: {
  tanggal: string; onPilih: (iso: string) => void; onTutup: () => void;
}) {
  const awal0 = new Date(tanggal + 'T12:00:00');
  const [viewY, setViewY] = useState(awal0.getFullYear());
  const [viewM, setViewM] = useState(awal0.getMonth());
  const geserBulan = (n: number) => {
    let mm = viewM + n; let yy = viewY;
    if (mm < 0) { mm = 11; yy -= 1; }
    if (mm > 11) { mm = 0; yy += 1; }
    setViewM(mm); setViewY(yy);
  };
  const awal = (new Date(viewY, viewM, 1).getDay() + 6) % 7; // Senin kolom pertama
  const jmlHari = new Date(viewY, viewM + 1, 0).getDate();
  const sel: Array<number | null> = [...Array(awal).fill(null), ...Array.from({ length: jmlHari }, (_, i) => i + 1)];
  const hariIniIso = new Date().toLocaleDateString('sv-SE');
  const isoSel = (d: number) => `${viewY}-${String(viewM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onTutup}>
      <View style={s.kalLatar}>
        <View style={s.kalKartu}>
          <View style={s.kalHead}>
            <Text style={s.kalJudul}>{NAMA_BULAN[viewM]} {viewY}</Text>
            <View style={s.kalNav}>
              <TouchableOpacity style={s.bannerBtn} onPress={() => geserBulan(-1)} activeOpacity={0.7}><Text style={s.bannerBtnTeks}>‹</Text></TouchableOpacity>
              <TouchableOpacity style={s.bannerBtn} onPress={() => geserBulan(1)} activeOpacity={0.7}><Text style={s.bannerBtnTeks}>›</Text></TouchableOpacity>
            </View>
          </View>
          <View style={s.kalGrid}>
            {NAMA_HARI.map((h) => (
              <View key={h} style={s.kalSel}><Text style={s.kalDow}>{h}</Text></View>
            ))}
            {sel.map((d, i) => {
              const terpilih = d !== null && isoSel(d) === tanggal;
              const hariIni = d !== null && isoSel(d) === hariIniIso;
              return (
                <View key={i} style={s.kalSel}>
                  {d !== null ? (
                    <TouchableOpacity
                      style={[s.kalUbin, terpilih ? s.kalUbinPilih : null, hariIni && !terpilih ? s.kalUbinHariIni : null]}
                      onPress={() => onPilih(isoSel(d))} activeOpacity={0.7}
                    >
                      <Text style={[s.kalTgl, terpilih ? s.kalTglPilih : null]}>{d}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
          <View style={s.kalKaki}>
            <TouchableOpacity onPress={() => onPilih(hariIniIso)} activeOpacity={0.7}><Text style={s.kalKakiBtn}>Hari Ini</Text></TouchableOpacity>
            <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.kalKakiBtn}>Tutup</Text></TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function BannerTanggal({ label, tanggal, onUbah }: {
  label: string; tanggal: string; onUbah: (iso: string) => void;
}) {
  const geser = (n: number) => {
    const d = new Date(tanggal + 'T12:00:00');
    d.setDate(d.getDate() + n);
    onUbah(d.toLocaleDateString('sv-SE'));
  };
  const [y, m, dd] = tanggal.split('-');
  // Pill tanggal BISA DIKETUK untuk memilih tanggal dari kalender popup,
  // seperti pemilih tanggal di web — permintaan Jamalul 8 Des 03:28.
  const [buka, setBuka] = useState(false);
  return (
    <View style={s.banner}>
      <View style={s.bannerBaris}>
        <Text style={s.bannerLabel}>{label}</Text>
      </View>
      <View style={s.bannerBaris}>
        <Text style={s.bannerUbah}>Ubah Tanggal:</Text>
        <View style={s.bannerKontrol}>
          <TouchableOpacity style={s.bannerBtn} onPress={() => geser(-1)} activeOpacity={0.7}><Text style={s.bannerBtnTeks}>‹</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => setBuka(true)} activeOpacity={0.7}><Text style={s.bannerPill}>{`${dd}/${m}/${y}`}</Text></TouchableOpacity>
          <TouchableOpacity style={s.bannerBtn} onPress={() => geser(1)} activeOpacity={0.7}><Text style={s.bannerBtnTeks}>›</Text></TouchableOpacity>
        </View>
      </View>
      {buka ? <PopupKalender tanggal={tanggal} onPilih={(iso) => { onUbah(iso); setBuka(false); }} onTutup={() => setBuka(false)} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  tabRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  tabKartu: {
    flex: 1, borderRadius: theme.radius.card, borderWidth: 1, paddingVertical: 14, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  tabKartuAktif: { backgroundColor: theme.colors.slate700, borderColor: theme.colors.slate700, ...theme.shadowCard },
  tabKartuMati: { backgroundColor: theme.colors.card, borderColor: 'rgba(255,255,255,0.95)', ...theme.shadowCard },
  tabJudulRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tabJudul: { fontSize: 16, fontFamily: theme.font.sansBlack },
  tabSub: { fontSize: 12, fontFamily: theme.font.sansSemi },
  // Banner tanggal dirapikan minimalis-modern tetap senada (permintaan
  // Jamalul 8 Des 15:46): padding lebih lega, tombol panah & pill
  // tanggal jadi bulat penuh. Berlaku di Penjualan & Nota sekaligus.
  // Kotak tanggal DIPERBESAR (permintaan Jamalul 8 Des 16:17: "kurang
  // besar"): padding, label, pill, dan tombol panah semuanya naik.
  banner: {
    backgroundColor: 'rgba(255,251,235,0.45)', borderWidth: 1, borderColor: 'rgba(253,230,138,0.65)',
    borderRadius: theme.radius.card, padding: 20, marginBottom: 16, gap: 14, ...theme.shadowCard,
  },
  bannerBaris: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  bannerLabel: { fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.c78350f, textTransform: 'uppercase', letterSpacing: 0.6, flexShrink: 1 },
  bannerTgl: { fontSize: 16, fontFamily: theme.font.sansBlack, color: theme.colors.slate900 },
  bannerUbah: { fontSize: 15, fontFamily: theme.font.sansSemi, color: theme.colors.stone700 },
  bannerKontrol: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bannerBtn: { width: 38, height: 38, borderRadius: theme.radius.pill, backgroundColor: theme.colors.white, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.slate200 },
  bannerBtnTeks: { fontSize: 19, fontFamily: theme.font.sansBold, color: theme.colors.slate900, lineHeight: 21 },
  bannerPill: { fontSize: 16, fontFamily: theme.font.sansBold, color: theme.colors.slate900, backgroundColor: theme.colors.white, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.colors.slate200, paddingHorizontal: 16, paddingVertical: 8, overflow: 'hidden' },
  kalLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  kalKartu: { backgroundColor: theme.colors.white, borderRadius: 20, padding: 16, width: '100%', maxWidth: 360 },
  kalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  kalJudul: { fontSize: 17, fontFamily: theme.font.sansBlack, color: theme.colors.slate900 },
  kalNav: { flexDirection: 'row', gap: 6 },
  kalGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  kalSel: { width: '14.28%', padding: 1, alignItems: 'center' },
  kalDow: { fontSize: 11, fontFamily: theme.font.sansBold, color: theme.colors.slate400, paddingVertical: 4 },
  kalUbin: { width: '100%', aspectRatio: 1, borderRadius: theme.radius.input, alignItems: 'center', justifyContent: 'center' },
  kalUbinPilih: { backgroundColor: theme.colors.slate700 },
  kalUbinHariIni: { borderWidth: 2.5, borderColor: theme.colors.navy },
  kalTgl: { fontSize: 14, fontFamily: theme.font.sansSemi, color: theme.colors.slate900 },
  kalTglPilih: { color: theme.colors.white, fontFamily: theme.font.sansBlack },
  kalKaki: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  kalKakiBtn: { fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.navy, paddingVertical: 6, paddingHorizontal: 8 },
  c: { padding: 24, alignItems: 'center', gap: 10 },
  t: { color: theme.colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  b: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, paddingHorizontal: 16, paddingVertical: 10 },
  bt: { color: theme.colors.white, fontFamily: theme.font.sansBold },
  card: {
    backgroundColor: theme.colors.card, borderRadius: theme.radius.card,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    padding: 14, marginBottom: 16, ...theme.shadowCard,
  },
  glass: {
    backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: theme.radius.glass,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    padding: 20, marginBottom: 16, ...theme.shadow,
  },
  glassBlur: { borderRadius: theme.radius.glass, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.4)' },
  glassSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 88, borderTopLeftRadius: theme.radius.glass, borderTopRightRadius: theme.radius.glass },
  headerSticky: {
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.38)',
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.75)', zIndex: 10,
  },
  headerStickyBlur: { backgroundColor: 'rgba(255,255,255,0.32)' },
  headerSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 30 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  headerLogo: { width: 36, height: 36 },
  // Judul header memakai Playfair Display Black tertanam (pendekatan Georgia webfont);
  // fontWeight normal karena bobot sudah dari file font static-nya.
  headerBrand: { fontFamily: theme.font.displayBlack, fontSize: 16, color: theme.colors.navy, flexShrink: 1, minWidth: 0, letterSpacing: 0.3 },
  // Kedua pill (tanggal & pencarian) memakai TINGGI TETAP yang sama (34) dan
  // konten terpusat vertikal, jadi garis dasarnya sejajar. Ikon emoji & teks
  // memakai lineHeight rapat + includeFontPadding:false agar di Android
  // emoji tidak tampak naik/turun terhadap teks di sebelahnya.
  pill: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 34,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: theme.radius.pill, paddingHorizontal: 11,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    shadowColor: theme.colors.c35507a, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.10, shadowRadius: 8, elevation: 2,
  },
  pillIcon: { fontSize: 12, lineHeight: 15, includeFontPadding: false },
  pillText: { fontSize: 12, fontFamily: theme.font.sansBold, color: theme.colors.ink, lineHeight: 15, includeFontPadding: false },
  searchPill: { flex: 1, minWidth: 0, justifyContent: 'flex-start' },
  // Placeholder pencarian sedikit lebih kecil (11.5) + flexShrink agar tampil
  // maksimal di ruang fleksibelnya dan terpotong rapi (ellipsis) bila sempit,
  // segaris tengah dengan ikon 🔍.
  searchText: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.muted, lineHeight: 15, includeFontPadding: false, flexShrink: 1 },
});

export const screenStyles = StyleSheet.create({
  // Transparan: gradien dari App.tsx yang menjadi latar semua screen.
  root: { flex: 1, backgroundColor: 'transparent' },
  // Padding bawah besar agar konten tidak tertutup tab bar melayang.
  list: { padding: 16, paddingBottom: 118 },
  title: { fontSize: 20, fontFamily: theme.font.sansBlack, color: theme.colors.text, marginBottom: 4 },
  subtitle: { fontSize: 13, color: theme.colors.muted, marginBottom: 14 },
  rowTitle: { fontSize: 15, fontFamily: theme.font.sansBold, color: theme.colors.text },
  rowSub: { fontSize: 12, color: theme.colors.muted, marginTop: 2, lineHeight: 16 },
  rowAmount: { fontSize: 15, fontFamily: theme.font.sansBlack, color: theme.colors.text, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
});
