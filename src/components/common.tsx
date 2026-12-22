import React, { useEffect, useState } from 'react';
import { FaIcon, PhIcon } from './icons';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { kacaNav, kacaSticky, theme } from '../theme';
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

/**
 * Lapisan kaca abu gelap transparan untuk menu floating saja, tembus pandang
 * di atas kartu putih (Jamalul 23 Des 2026). Sticky header
 * transparan glass terang memakai kacaSticky, bukan lapisan ini.
 */
export function KacaNavLatar({ radius = 0 }: { radius?: number }) {
  const penuh = [StyleSheet.absoluteFill, { borderRadius: radius }] as const;
  return (
    <View style={[...penuh, { overflow: 'hidden' }]} pointerEvents="none">
      <BlurView
        intensity={kacaNav.blurIntensity}
        tint="dark"
        experimentalBlurMethod="dimezisBlurView"
        style={[...penuh, { backgroundColor: kacaNav.blurLatar, overflow: 'hidden' }]}
      />
      <View style={[...penuh, { backgroundColor: kacaNav.kompensasi }]} pointerEvents="none" />
      <LinearGradient colors={[...kacaNav.tint]} locations={[...kacaNav.tintLocations]} style={penuh} pointerEvents="none" />
      <LinearGradient colors={[...kacaNav.kilau]} locations={[...kacaNav.kilauLocations]} style={s.kacaNavKilau} pointerEvents="none" />
      <LinearGradient colors={[...kacaNav.pantulan]} style={s.kacaNavPantulan} pointerEvents="none" />
      <View style={s.kacaNavCahayaAtas} pointerEvents="none" />
      <View style={s.kacaNavCahayaBawah} pointerEvents="none" />
    </View>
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
 */
export function AppHeader({ sticky, tanggal }: { sticky?: boolean; tanggal?: string }) {
  // Pill tanggal mengikuti tanggal terpilih layar (Penjualan/Nota) bila
  // diberikan — permintaan Jamalul 8 Des 00:49 agar tanggal header selalu
  // sama dengan tanggal penjualan/nota, bukan selalu hari ini.
  const [tanggalBersama, setTanggalBersama] = pakaiTanggalBersama();
  const tanggalAktif = tanggal ?? tanggalBersama;
  const teksTanggal = formatTanggalPill(new Date(tanggalAktif + 'T12:00:00'));
  const [kalBuka, setKalBuka] = useState(false);
  // Pencarian global header berfungsi penuh seperti web (9 Des 20:53):
  // pill pencarian membuka CariGlobal dari menu mana pun.
  const [cariBuka, setCariBuka] = useState(false);
  const isi = (
    <>
      <Image source={LOGO} style={s.headerLogo} resizeMode="contain" />
      <Text style={s.headerBrand} numberOfLines={1}>ATS-TSURAYYA</Text>
      {/* Pill tanggal bisa diketuk: mengubah tanggal Penjualan & Nota
          dari header menu mana pun (Jamalul 12 Des 01:39). */}
      <TouchableOpacity style={s.pill} onPress={() => setKalBuka(true)} activeOpacity={0.7}
        accessibilityRole="button" accessibilityLabel={`Pilih tanggal, sekarang ${teksTanggal}`}>
        <PhIcon name="calendar-blank" size={17} color="#0b2f5b" />
        <Text style={s.pillText}>{teksTanggal}</Text>
      </TouchableOpacity>
      {kalBuka ? <PopupKalender tanggal={tanggalAktif} onPilih={(iso) => { setTanggalBersama(iso); setKalBuka(false); }} onTutup={() => setKalBuka(false)} /> : null}
      <TouchableOpacity style={[s.pill, s.searchPill]} onPress={() => setCariBuka(true)} activeOpacity={0.7}
        accessibilityRole="button" accessibilityLabel="Cari nama pengecer atau pihak diluar">
        <FaIcon name="cari" size={17} color="#0b2f5b" />
      </TouchableOpacity>
      <CariGlobal buka={cariBuka} onTutup={() => setCariBuka(false)} />
    </>
  );
  if (!sticky) return <View style={s.header}>{isi}</View>;
  // Sticky: header tetap terlihat saat halaman di-scroll, bentuk full.
  // Transparan glass terang (Jamalul 23 Des 2026): blur + putih sangat
  // tembus pandang + kilau atas + garis bawah tipis; konten yang lewat
  // di bawahnya samar terlihat. Padding horizontal 16 seperti isi screen.
  return (
    <View style={s.headerSticky}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
        <BlurView
          intensity={kacaSticky.blurIntensity}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, { backgroundColor: kacaSticky.blurLatar }]}
        />
        <LinearGradient colors={[...kacaSticky.kilau]} style={s.headerStickyKilau} />
      </View>
      <View style={[s.header, { marginBottom: 0 }]}>{isi}</View>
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
 * Kartu kaca besar seperti screenshot: putih semi-transparan, radius 32, shadow lembut.
 * Di balik konten ada BlurView (intensity ringan, tint light) meniru backdrop-blur
 * CSS web; backgroundColor semi-transparan pada BlurView sekaligus jadi fallback
 * bila blur native tidak tersedia/bermasalah di perangkat Android tertentu.
 */
export function GlassCard({ children, style, radius = theme.radius.glass }: { children: React.ReactNode; style?: object; radius?: number }) {
  // Padding TIDAK di wadah kartu: lapisan blur/kilau absoluteFill di wadah
  // ber-padding akan masuk sejauh padding-nya, tampil sebagai kotak putih
  // kedua di dalam kartu (keluhan Jamalul 22 Des 2026, kotak-kotak
  // Dashboard). Padding dari style pemanggil dipindah ke pembungkus isi,
  // lapisan kaca penuh sampai tepi kartu dan terpotong radiusnya.
  const flat = (StyleSheet.flatten(style) ?? {}) as ViewStyle;
  const { padding, paddingHorizontal, paddingVertical, paddingTop, paddingBottom, paddingLeft, paddingRight, ...wadah } = flat;
  // Hanya padding yang benar-benar diisi pemanggil yang diteruskan:
  // kunci bernilai undefined di style sesudah glassIsi akan menghapus
  // padding bawaan 20 (isi kartu menempel tepi, Dashboard berantakan
  // 22 Des 2026). Pemanggil yang hanya mengisi paddingVertical tetap
  // dapat paddingHorizontal bawaan seperti sebelum perubahan ini.
  const isi: ViewStyle = {
    ...(padding !== undefined ? { padding } : null),
    ...(paddingHorizontal !== undefined ? { paddingHorizontal } : null),
    ...(paddingVertical !== undefined ? { paddingVertical } : null),
    ...(paddingTop !== undefined ? { paddingTop } : null),
    ...(paddingBottom !== undefined ? { paddingBottom } : null),
    ...(paddingLeft !== undefined ? { paddingLeft } : null),
    ...(paddingRight !== undefined ? { paddingRight } : null),
  };
  return (
    <View style={[s.glass, { borderRadius: radius }, wadah]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        <BlurView
          intensity={88}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, s.glassBlur]}
        />
        {/* Kilau liquid glass: gradien putih tipis memudar dari tepi atas kartu. */}
        <LinearGradient colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} style={s.glassSheen} />
      </View>
      <View style={[s.glassIsi, isi]}>{children}</View>
    </View>
  );
}

/**
 * Dua kartu tab besar berdampingan persis web (menu Nota & Bon):
 * aktif bg-stone-900 (#1c1917) teks putih + shadow, nonaktif putih/75 teks slate-600.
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
              <Text style={[s.tabJudul, { color: on ? '#ffffff' : '#475569' }]}>{o.label}</Text>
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
  // Penanda "hari ini" ikut berganti tepat tengah malam bila popup
  // kebetulan terbuka melewatinya.
  const [hariIniIso, setHariIniIso] = useState(() => new Date().toLocaleDateString('sv-SE'));
  useEffect(() => {
    const kini = new Date();
    const tengahMalam = new Date(kini.getFullYear(), kini.getMonth(), kini.getDate() + 1, 0, 0, 1);
    const timer = setTimeout(() => setHariIniIso(new Date().toLocaleDateString('sv-SE')), tengahMalam.getTime() - kini.getTime());
    return () => clearTimeout(timer);
  }, [hariIniIso]);
  const isoSel = (d: number) => `${viewY}-${String(viewM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onTutup}>
      <View style={s.kalLatar}>
        {/* Ketuk di luar kartu kalender = tutup. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onTutup} accessibilityLabel="Tutup kalender" />
        <View style={s.kalKartu} onStartShouldSetResponder={() => true}>
          <View style={s.kalHead}>
            <Text style={s.kalJudul}>{NAMA_BULAN[viewM]} {viewY}</Text>
            <View style={s.kalNav}>
              <TouchableOpacity style={s.bannerBtn} onPress={() => geserBulan(-1)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Bulan sebelumnya"><Text style={s.bannerBtnTeks}>‹</Text></TouchableOpacity>
              <TouchableOpacity style={s.bannerBtn} onPress={() => geserBulan(1)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Bulan berikutnya"><Text style={s.bannerBtnTeks}>›</Text></TouchableOpacity>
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
                      accessibilityRole="button"
                      accessibilityLabel={`Tanggal ${d} ${NAMA_BULAN[viewM]} ${viewY}${hariIni ? ', hari ini' : ''}${terpilih ? ', terpilih' : ''}`}
                      accessibilityState={{ selected: terpilih }}
                    >
                      <Text style={[s.kalTgl, terpilih ? s.kalTglPilih : null]}>{d}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
          <View style={s.kalKaki}>
            <TouchableOpacity onPress={() => onPilih(hariIniIso)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Pilih hari ini"><Text style={s.kalKakiBtn}>Hari Ini</Text></TouchableOpacity>
            <TouchableOpacity onPress={onTutup} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Tutup kalender"><Text style={s.kalKakiBtn}>Tutup</Text></TouchableOpacity>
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
          <TouchableOpacity style={s.bannerBtn} onPress={() => geser(-1)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Hari sebelumnya"><Text style={s.bannerBtnTeks}>‹</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => setBuka(true)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Pilih tanggal, sekarang ${dd}/${m}/${y}`}><Text style={s.bannerPill}>{`${dd}/${m}/${y}`}</Text></TouchableOpacity>
          <TouchableOpacity style={s.bannerBtn} onPress={() => geser(1)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Hari berikutnya"><Text style={s.bannerBtnTeks}>›</Text></TouchableOpacity>
        </View>
      </View>
      {buka ? <PopupKalender tanggal={tanggal} onPilih={(iso) => { onUbah(iso); setBuka(false); }} onTutup={() => setBuka(false)} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  tabRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  tabKartu: {
    flex: 1, borderRadius: theme.radius.tile, borderWidth: 1, paddingVertical: 14, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center', gap: 5,
  },
  tabKartuAktif: { backgroundColor: '#334155', borderColor: '#334155', ...theme.shadowCard },
  tabKartuMati: { backgroundColor: theme.colors.card, borderColor: 'rgba(255,255,255,0.95)', ...theme.shadowCard },
  tabJudulRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  tabJudul: { fontSize: 15.5, fontWeight: '800' },
  tabSub: { fontSize: 11.5, fontWeight: '500' },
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
  bannerLabel: { fontSize: 14, fontWeight: '700', color: '#78350f', textTransform: 'uppercase', letterSpacing: 0.6, flexShrink: 1 },
  bannerUbah: { fontSize: 14.5, fontWeight: '600', color: '#44403c' },
  bannerKontrol: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bannerBtn: { width: 38, height: 38, borderRadius: 999, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e7e5e4' },
  bannerBtnTeks: { fontSize: 19, fontWeight: '700', color: '#1c1917', lineHeight: 21 },
  bannerPill: { fontSize: 15.5, fontWeight: '700', color: '#1c1917', backgroundColor: '#ffffff', borderRadius: 999, borderWidth: 1, borderColor: '#e7e5e4', paddingHorizontal: 16, paddingVertical: 8, overflow: 'hidden' },
  kalLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  kalKartu: { backgroundColor: '#ffffff', borderRadius: theme.radius.glass, padding: 16, width: '100%', maxWidth: 360 },
  kalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  kalJudul: { fontSize: 16.5, fontWeight: '800', color: '#0f172a' },
  kalNav: { flexDirection: 'row', gap: 6 },
  kalGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  kalSel: { width: '14.28%', padding: 1, alignItems: 'center' },
  kalDow: { fontSize: 11, fontWeight: '700', color: '#94a3b8', paddingVertical: 4 },
  kalUbin: { width: '100%', aspectRatio: 1, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center' },
  kalUbinPilih: { backgroundColor: '#334155' },
  kalUbinHariIni: { borderWidth: 2.5, borderColor: '#0b2f5b' },
  kalTgl: { fontSize: 14, fontWeight: '600', color: '#1c1917' },
  kalTglPilih: { color: '#ffffff', fontWeight: '800' },
  kalKaki: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  kalKakiBtn: { fontSize: 13.5, fontWeight: '700', color: '#0b2f5b', paddingVertical: 6, paddingHorizontal: 8 },
  c: { padding: 24, alignItems: 'center', gap: 10 },
  t: { color: theme.colors.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  b: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.control, paddingHorizontal: 16, paddingVertical: 10 },
  bt: { color: '#fff', fontWeight: '700' },
  card: {
    backgroundColor: theme.colors.card, borderRadius: theme.radius.card,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    padding: 14, marginBottom: 16, ...theme.shadowCard,
  },
  glass: {
    backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: theme.radius.glass,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    marginBottom: 16, ...theme.shadow,
  },
  glassIsi: { padding: 20 },
  glassBlur: { backgroundColor: 'rgba(255,255,255,0.4)' },
  glassSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 88 },
  // Sticky full transparan glass terang (Jamalul 23 Des 2026).
  headerSticky: {
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10,
    backgroundColor: kacaSticky.latar,
    borderBottomWidth: 1, borderBottomColor: kacaSticky.tepiBawah, zIndex: 10,
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08, shadowRadius: 12, elevation: 4,
  },
  headerStickyKilau: { position: 'absolute', top: 0, left: 0, right: 0, height: 34 },
  kacaNavKilau: { position: 'absolute', top: 0, left: 0, right: 0, height: 34 },
  kacaNavPantulan: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 22 },
  kacaNavCahayaAtas: { position: 'absolute', top: 1, left: 14, right: 14, height: 1, borderRadius: 999, backgroundColor: kacaNav.cahayaAtas },
  kacaNavCahayaBawah: { position: 'absolute', bottom: 1, left: 18, right: 18, height: 1, borderRadius: 999, backgroundColor: kacaNav.cahayaBawah },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  headerLogo: { width: 44, height: 44 },
  // Judul header memakai Playfair Display Black tertanam (pendekatan Georgia webfont);
  // fontWeight normal karena bobot sudah dari file font static-nya.
  headerBrand: { fontFamily: theme.font.displayBlack, fontSize: 19, flex: 1, color: theme.colors.navy, flexShrink: 1, minWidth: 0, letterSpacing: 0.3 },
  // Kedua pill (tanggal & pencarian) memakai TINGGI TETAP yang sama (34) dan
  // konten terpusat vertikal, jadi garis dasarnya sejajar. Ikon emoji & teks
  // memakai lineHeight rapat + includeFontPadding:false agar di Android
  // emoji tidak tampak naik/turun terhadap teks di sebelahnya.
  pill: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 36,
    // Pill tanggal/pencarian kembali bentuk awal: putih nyaris padat
    // terbaca, yang glass latar header full-nya (Jamalul 23 Des 01:53).
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: theme.radius.pill, paddingHorizontal: 11,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.10, shadowRadius: 8, elevation: 2,
  },
  pillText: { fontSize: 12, fontWeight: '700', color: theme.colors.ink, lineHeight: 15, includeFontPadding: false },
  searchPill: { width: 40, paddingHorizontal: 0 },
});

export const screenStyles = StyleSheet.create({
  // Transparan: gradien dari App.tsx yang menjadi latar semua screen.
  root: { flex: 1, backgroundColor: 'transparent' },
  // Padding bawah besar agar konten tidak tertutup tab bar melayang.
  list: { padding: 16, paddingBottom: 118 },
});
