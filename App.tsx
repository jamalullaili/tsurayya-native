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
  // Cetak Bon tidak lagi di menu floating (perintah Jamalul 22 Des 2026):
  // tombolnya pindah ke menu Bon di samping nominal Total Belum Bayar.
  // Rutenya tetap ada (tersembunyi dari pill) agar tombol Cetak Bon per
  // baris dan Cari Global tetap membuka bon yang sama (ubin Cetak Bon
  // Dashboard dihapus 22 Des 2026).
};
/** Menu floating varian 2 konsep liquid glass (pilihan Jamalul 23 Des 2026,
 *  ingin lihat langsung di Expo): kaca terang tembus pandang tanpa tepian
 *  navy (“Ga usah kasi tepian navy”), bayangan kuat, ikon+label navy,
 *  menu aktif kapsul navy ikon/label putih. Bukan gaya Instagram.
 *  Ikon/urutan/logika tidak berubah. Titik kembali: tag
 *  titik-kembali-floating-sebelum-ig. */
function GlassTabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[bar.wrap, { paddingBottom: Math.max(12, insets.bottom) }]} pointerEvents="box-none">
      <View style={bar.pill}>
        <BlurView
          intensity={92}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, bar.pillBlur]}
        />
        {/* Kilau kaca di tepi atas kapsul. */}
        <LinearGradient colors={['rgba(255,255,255,0.65)', 'rgba(255,255,255,0)']} style={bar.pillSheen} pointerEvents="none" />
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
                accessibilityLabel={meta.label} accessibilityState={{ selected: focused }}
                style={[bar.item, focused && bar.itemActive]}>
                {meta.set === 'ri'
                  ? <RiIcon name={meta.icon as RiName} size={21} color={focused ? '#ffffff' : theme.colors.navy} />
                  : <PhIcon name={meta.icon as PhName} size={21} color={focused ? '#ffffff' : theme.colors.navy} />}
                <Text style={[bar.label, focused && bar.labelActive]} numberOfLines={1}>{meta.label}</Text>
              </TouchableOpacity>
            );
          })}
      </View>
    </View>
  );
}

const bar = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingBottom: 12 },
  // Varian 2: kaca terang tembus pandang, tepi putih halus (bukan navy),
  // bayangan kuat yang memisahkan kapsul dari kartu putih.
  pill: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.55)',
    borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 6, paddingVertical: 6,
    shadowColor: '#0b2f5b', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.38, shadowRadius: 24, elevation: 16,
  },
  pillBlur: { borderRadius: 28, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.42)' },
  pillSheen: { position: 'absolute', top: 0, left: 0, right: 0, height: 30, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 7, borderRadius: 22 },
  // Menu aktif kapsul navy penuh, ikon+label putih.
  itemActive: { backgroundColor: theme.colors.navy, shadowColor: '#0b2f5b', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 5 },
  label: { fontSize: 10, fontWeight: '600', color: theme.colors.navy, letterSpacing: 0.2 },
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
