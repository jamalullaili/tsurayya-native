import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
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
  CetakBon: { label: 'Cetak Bon', set: 'ri', icon: 'printer-fill' },
};
/** Tab bar pill kaca melayang seperti screenshot: radius 32, semi-transparan, shadow.
 *  BlurView di balik item meniru backdrop-blur web; backgroundColor semi-transparan
 *  pada BlurView = fallback bila blur native bermasalah. */
function GlassTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[bar.wrap, { paddingBottom: Math.max(12, insets.bottom) }]} pointerEvents="box-none">
      <View style={bar.pill}>
        <BlurView
          intensity={100}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, bar.pillBlur]}
        />
        {/* Kilau liquid glass di tepi atas pill tab bar. */}
        <LinearGradient colors={['rgba(255,255,255,0.8)', 'rgba(255,255,255,0.15)', 'rgba(255,255,255,0)']} locations={[0, 0.45, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={bar.pillSheen} pointerEvents="none" />
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(53,80,122,0.10)']} style={bar.pillShade} pointerEvents="none" />
        <View style={bar.pillEdge} pointerEvents="none" />
        {state.routes
          .map((route: any) => {
            const idx = state.routes.findIndex((x: any) => x.key === route.key);
            const focused = state.index === idx;
            const meta = TAB_META[route.name] ?? { label: route.name, set: 'ri' as const, icon: 'dashboard-fill' as const };
            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                // Getar halus pindah menu seperti web (go(): vibrate(8)).
                Vibration.vibrate(8);
                navigation.navigate(route.name);
              }
            };
            return (
              <TouchableOpacity key={route.key} onPress={onPress} activeOpacity={0.75}
                style={[bar.item, focused && bar.itemActive]}>
                {meta.set === 'ri'
                  ? <RiIcon name={meta.icon as RiName} size={20} color={focused ? '#ffffff' : 'rgba(11,47,91,0.62)'} />
                  : <PhIcon name={meta.icon as PhName} size={20} color={focused ? '#ffffff' : 'rgba(11,47,91,0.62)'} />}
                <Text style={[bar.label, focused && bar.labelActive]} numberOfLines={1}>{meta.label}</Text>
              </TouchableOpacity>
            );
          })}
      </View>
    </View>
  );
}

const bar = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingBottom: 12 },
  // .navkaca web: radius 32px, bg rgba(255,255,255,.52), border rgba(255,255,255,.62),
  // padding 6px; item nonaktif warna #0b2f5b opacity .6, label 10px;
  // aktif opacity 1 font-weight 600 dengan pill geser terang di belakangnya.
  // Liquid glass seperti iPhone (Jamalul 22 Des: kurang transparan,
  // lalu kurang terasa): lapisan putih tipis pill 10% + blur 5% dengan
  // intensitas blur 100, konten di baliknya tembus kuat ter-blur;
  // kilau diagonal, bayangan dalam bawah, tepi luar putih penuh +
  // tepi dalam terang yang menandai kacanya.
  pill: {
    flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.10)',
    // Radius dikurangi (Jamalul 22 Des: kotak floating terlalu rounded):
    // glass 32 pada pill setinggi ~53 jadi pil penuh; kini 21 =
    // radius item md 15 + padding 6, konsentris sebanding ukurannya.
    borderRadius: 21, borderWidth: 1, borderColor: 'rgba(255,255,255,1)',
    paddingHorizontal: 6, paddingVertical: 6,
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.16, shadowRadius: 28, elevation: 10,
  },
  pillBlur: { borderRadius: 21, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
  pillSheen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 21 },
  // Tepi dalam terang liquid glass: garis cahaya mengikuti bentuk pill.
  pillEdge: { position: 'absolute', top: 1, left: 1, right: 1, bottom: 1, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)' },
  // Bayangan dalam bawah liquid glass: kedalaman kaca di tepi bawah pill.
  pillShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 18, borderBottomLeftRadius: 21, borderBottomRightRadius: 21 },
  // Radius item terpilih dikurangi (Jamalul 22 Des: terlalu rounded):
  // glass-6 = 26 pada item setinggi ~50 jadi pil penuh; kini md 15,
  // sebanding ukuran itemnya.
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 6, borderRadius: theme.radius.md },
  // Tab aktif kini pill NAVY PENUH dengan ikon/teks putih: bedanya tegas
  // dari jauh. Cara lama (pill putih 92% di atas kaca 55%) terlalu samar —
  // menu yang sedang tampil tidak kelihatan (keluhan Jamalul 10 Des 10:53).
  itemActive: { backgroundColor: theme.colors.navy, shadowColor: '#35507a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.22, shadowRadius: 10, elevation: 3 },
  label: { fontSize: 10, fontWeight: '500', color: 'rgba(11,47,91,0.62)', letterSpacing: 0.2 },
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
      {/* Cetak Bon = layar Bon yang sama dalam mode cetak (web: view 'cetak' memakai nota/bon yang sama). */}
      <Tab.Screen name="CetakBon" component={BonScreen} initialParams={{ mode: 'cetak' }} />
      {/* Uang Makan adalah tab di dalam Laba (kartu Menu Dashboard
          membuka Laba dengan tab 'um'), bukan route tersendiri. */}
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
