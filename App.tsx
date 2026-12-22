import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { PhIcon, RiIcon, type PhName, type RiName } from './src/components/icons';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import PenjualanScreen from './src/screens/PenjualanScreen';
import NotaScreen from './src/screens/NotaScreen';
import LabaScreen from './src/screens/LabaScreen';
import BonScreen from './src/screens/BonScreen';
import { GradientBg } from './src/components/common';
import { theme } from './src/theme';

const Tab = createBottomTabNavigator();

// Tab yang tampil di pill bawah — PERSIS screenshot HP web:
// menu web tanpa 'uangmakan' (idxNav di index.html menyaring uangmakan dari navigasi).
// Ikon = ikon daftar `menu` web yang sama (remixicon & phosphor fill).
const TAB_META: Record<string, { label: string; set: 'ri' | 'ph'; icon: RiName | PhName }> = {
  Dashboard: { label: 'Dashboard', set: 'ri', icon: 'dashboard-fill' },
  Penjualan: { label: 'Penjualan', set: 'ri', icon: 'shopping-cart-2-fill' },
  Nota: { label: 'Nota', set: 'ri', icon: 'file-edit-fill' },
  Laba: { label: 'Laba', set: 'ph', icon: 'chart-line-up' },
  Bon: { label: 'Bon', set: 'ph', icon: 'receipt' },
  // Cetak Bon tidak lagi di menu floating (perintah Jamalul 22 Des 2026):
  // tombolnya pindah ke menu Bon di samping nominal Total Belum Bayar.
  // Rutenya tetap ada (tersembunyi dari pill) agar tombol Cetak Bon per
  // baris dan Cari Global tetap membuka bon yang sama (ubin Cetak Bon
  // Dashboard dihapus 22 Des 2026).
};
/** Tab bar pill kaca melayang seperti screenshot: radius 21 proporsional, semi-transparan, shadow.
 *  BlurView di balik item meniru backdrop-blur web; backgroundColor semi-transparan
 *  pada BlurView = fallback bila blur native bermasalah. */
function GlassTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const ruteTampil = state.routes.filter((route: any) => route.name !== 'CetakBon');
  const namaAktif = state.routes[state.index]?.name === 'CetakBon' ? 'Bon' : state.routes[state.index]?.name;
  const idxAktif = Math.max(0, ruteTampil.findIndex((route: any) => route.name === namaAktif));
  const [lebarPill, setLebarPill] = useState(0);
  const geser = useRef(new Animated.Value(0)).current;
  const posisiAwalSiap = useRef(false);
  const lebarItem = lebarPill > 0 ? (lebarPill - 12) / ruteTampil.length : 0;
  useEffect(() => {
    if (!lebarItem) return;
    // Sliding pill: kapsul aktif meluncur halus mengikuti menu dipilih.
    // Posisi pertama langsung dipasang tanpa animasi agar tidak melompat
    // dari menu pertama saat aplikasi baru dibuka di menu lain.
    if (!posisiAwalSiap.current) {
      posisiAwalSiap.current = true;
      geser.setValue(idxAktif * lebarItem);
      return;
    }
    Animated.spring(geser, {
      toValue: idxAktif * lebarItem,
      damping: 22, stiffness: 240, mass: 0.8,
      useNativeDriver: true,
    }).start();
  }, [idxAktif, lebarItem, geser]);
  return (
    <View style={[bar.wrap, { paddingBottom: Math.max(12, insets.bottom) }]} pointerEvents="box-none">
      <View style={bar.pill} onLayout={(e) => setLebarPill(e.nativeEvent.layout.width)}>
        <BlurView
          intensity={100}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, bar.pillBlur]}
        />
        {/* Glassmorphism klasik pilihan Jamalul 23 Des 2026: kaca putih
            frosted tembus pandang, blur kuat, tepi putih halus, bayangan
            lembut. Navy gelap dibatalkan karena terlihat jelek. */}
        <LinearGradient colors={['rgba(255,255,255,0.48)', 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0.18)']} locations={[0, 0.5, 1]} style={bar.pillTint} pointerEvents="none" />
        <LinearGradient colors={['rgba(255,255,255,0.65)', 'rgba(255,255,255,0.18)', 'rgba(255,255,255,0)']} locations={[0, 0.4, 1]} style={bar.pillSheen} pointerEvents="none" />
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.30)']} style={bar.pillPantulan} pointerEvents="none" />
        <View style={bar.pillCahayaDalam} pointerEvents="none" />
        <View style={bar.pillCahayaBawah} pointerEvents="none" />
        {/* Sliding pill: kapsul aktif bergeser halus mengikuti menu dipilih. */}
        {lebarItem > 0 && (
          <Animated.View pointerEvents="none" style={[bar.kapsulAktif, { width: lebarItem, transform: [{ translateX: geser }] }]}>
            {/* Pill aktif navy pilihan Jamalul 23 Des 2026, ikon/teks putih. */}
            <LinearGradient colors={['#123f74', '#0b2f5b']} style={StyleSheet.absoluteFill} />
          </Animated.View>
        )}
        {state.routes
          // Cetak Bon tersembunyi dari pill floating; saat layarnya aktif,
          // item Bon yang menyala dan ketukannya kembali ke daftar Bon.
          .filter((route: any) => route.name !== 'CetakBon')
          .map((route: any) => {
            const idx = state.routes.findIndex((x: any) => x.key === route.key);
            const aktif = state.index === idx;
            const focused = aktif || (route.name === 'Bon' && state.routes[state.index]?.name === 'CetakBon');
            const meta = TAB_META[route.name] ?? { label: route.name, set: 'ri' as const, icon: 'dashboard-fill' as const };
            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!aktif && !event.defaultPrevented) {
                // Getar halus pindah menu seperti web (go(): vibrate(8)).
                Vibration.vibrate(8);
                navigation.navigate(route.name);
              }
            };
            return (
              <TouchableOpacity key={route.key} onPress={onPress} activeOpacity={0.75}
                style={bar.item}>
                {meta.set === 'ri'
                  ? <RiIcon name={meta.icon as RiName} size={20} color={focused ? '#ffffff' : 'rgba(11,47,91,0.55)'} />
                  : <PhIcon name={meta.icon as PhName} size={20} color={focused ? '#ffffff' : 'rgba(11,47,91,0.55)'} />}
                <Text style={[bar.label, focused && bar.labelActive]} numberOfLines={1}>{meta.label}</Text>
              </TouchableOpacity>
            );
          })}
      </View>
    </View>
  );
}

const bar = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingBottom: 12 },
  // .navkaca web: radius 32px, bg rgba(255,255,255,.52), border rgba(255,255,255,.62),
  // padding 6px; item nonaktif warna #0b2f5b opacity .6, label 10px;
  // aktif opacity 1 font-weight 600 dengan pill geser terang di belakangnya.
  // Glassmorphism klasik: kaca putih frosted, ikon/teks navy, kapsul
  // aktif lembut bergeser halus. Bentuk kapsul penuh, sempit dari tepi.
  pill: {
    flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.34)',
    borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.78)',
    paddingHorizontal: 6, paddingVertical: 6,
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.18, shadowRadius: 30, elevation: 10,
  },
  pillBlur: { borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.30)' },
  pillTint: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999 },
  pillSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 34, borderTopLeftRadius: 999, borderTopRightRadius: 999 },
  pillPantulan: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 22, borderBottomLeftRadius: 999, borderBottomRightRadius: 999 },
  pillCahayaDalam: { position: 'absolute', top: 1, left: 14, right: 14, height: 1, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.75)' },
  pillCahayaBawah: { position: 'absolute', bottom: 1, left: 18, right: 18, height: 1, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)' },
  kapsulAktif: { position: 'absolute', top: 6, bottom: 6, left: 6, borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.90)', shadowColor: '#35507a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.20, shadowRadius: 10, elevation: 3 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 7, borderRadius: 999 },
  label: { fontSize: 10, fontWeight: '500', color: 'rgba(11,47,91,0.55)', letterSpacing: 0.2 },
  labelActive: { color: '#ffffff', fontWeight: '700' },
});

function MainTabs() {
  return (
    <Tab.Navigator tabBar={(props) => <GlassTabBar {...props} />} screenOptions={{ headerShown: false, freezeOnBlur: true }}>
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Penjualan" component={PenjualanScreen} />
      <Tab.Screen name="Nota" component={NotaScreen} />
      <Tab.Screen name="Laba" component={LabaScreen} />
      <Tab.Screen name="Bon" component={BonScreen} />
      {/* Cetak Bon = layar Bon yang sama dalam mode cetak (web: view 'cetak'
          memakai nota/bon yang sama), tersembunyi dari pill floating:
          dibuka dari tombol di samping nominal Belum Bayar menu Bon,
          tombol per baris dan Cari Global. */}
      <Tab.Screen name="CetakBon" component={BonScreen} initialParams={{ mode: 'cetak' }} />
      {/* Uang Makan adalah tab di dalam Laba, bukan route tersendiri
          (ubin Uang Makan Dashboard dihapus 22 Des 2026). */}
    </Tab.Navigator>
  );
}

function Root() {
  const { session, loading } = useAuth();
  // Login TIDAK mengunci pemakaian harian (keputusan Jamalul 9 Des
  // 22:10): sesi tersimpan dipakai diam-diam agar data bisa dibaca,
  // aplikasi langsung terbuka ke Dashboard. Login hanya tampil bila
  // belum ada sesi sama sekali, dan urusan akun (info + Keluar) hanya
  // ada di kartu Penyimpanan & Cadangan Dashboard. Kunci sidik jari
  // saat buka aplikasi sempat dipasang 21:47 lalu DICABUT di sini
  // atas perintahnya ("ribet").
  // Jarak aman atas: konten (termasuk header ATS-TSURAYYA di semua layar)
  // selalu mulai di bawah bar notifikasi Android. Gradien tetap memenuhi
  // seluruh layar termasuk di balik status bar (StatusBar translucent).
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <GradientBg />
      <View style={{ flex: 1, paddingTop: insets.top }}>
        {loading ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <ActivityIndicator color={theme.colors.navy} size="large" />
          </View>
        ) : session ? (
          <NavigationContainer><MainTabs /></NavigationContainer>
        ) : (
          <LoginScreen />
        )}
      </View>
    </View>
  );
}

// Font tertanam dari assets/fonts/ (sumber: Google Fonts resmi):
// - ArefRuqaa-*  = font kaligrafi Bismillah, SAMA dengan font web.
// - PlayfairDisplay-* = serif bold tegas, pendekatan terdekat Georgia webfont web.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const FONT_FILES = {
  'ArefRuqaa-Regular': require('./assets/fonts/ArefRuqaa-Regular.ttf'),
  'ArefRuqaa-Bold': require('./assets/fonts/ArefRuqaa-Bold.ttf'),
  'PlayfairDisplay-Bold': require('./assets/fonts/PlayfairDisplay-Bold.ttf'),
  'PlayfairDisplay-ExtraBold': require('./assets/fonts/PlayfairDisplay-ExtraBold.ttf'),
  'PlayfairDisplay-Black': require('./assets/fonts/PlayfairDisplay-Black.ttf'),
  'OpenSans-SemiBold': require('./assets/fonts/OpenSans-SemiBold.ttf'),
  'OpenSans-Bold': require('./assets/fonts/OpenSans-Bold.ttf'),
  'OpenSans-ExtraBold': require('./assets/fonts/OpenSans-ExtraBold.ttf'),
  // Font ikon yang sama dengan web (@phosphor-icons/web fill, remixicon,
  // Font Awesome 6 solid) — dipakai komponen di src/components/icons.tsx.
  PhosphorFill: require('./assets/fonts/Phosphor-Fill.ttf'),
  RemixIcon: require('./assets/fonts/RemixIcon.ttf'),
  FontAwesomeSolid: require('./assets/fonts/FaSolid900.ttf'),
};

export default function App() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  // Tahan render di layar loading sederhana sampai font siap, agar judul/kaligrafi
  // tidak sempat tampil dengan font fallback lalu berganti (FOUT).
  // Bila font GAGAL dimuat, aplikasi tetap dibuka dengan font serif bawaan.
  if (!fontsLoaded && !fontError) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1 }}>
          <GradientBg />
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 }}>
            <ActivityIndicator color={theme.colors.navy} size="large" />
            <Text style={{ color: theme.colors.navy, fontWeight: '700' }}>ATS-TSURAYYA</Text>
          </View>
          <StatusBar style="dark" />
        </View>
      </SafeAreaProvider>
    );
  }
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
