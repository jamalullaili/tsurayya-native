import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { BlurView } from 'expo-blur';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import PenjualanScreen from './src/screens/PenjualanScreen';
import NotaScreen from './src/screens/NotaScreen';
import LabaScreen from './src/screens/LabaScreen';
import UangMakanScreen from './src/screens/UangMakanScreen';
import BonScreen from './src/screens/BonScreen';
import { GradientBg } from './src/components/common';
import { theme } from './src/theme';

const Tab = createBottomTabNavigator();

// Tab yang tampil di pill bawah — PERSIS screenshot HP web:
// menu web tanpa 'uangmakan' (idxNav di index.html menyaring uangmakan dari navigasi).
const TAB_META: Record<string, { label: string; icon: keyof typeof MaterialIcons.glyphMap }> = {
  Dashboard: { label: 'Dashboard', icon: 'grid-view' },
  Penjualan: { label: 'Penjualan', icon: 'shopping-cart' },
  Nota: { label: 'Nota', icon: 'edit-note' },
  Laba: { label: 'Laba', icon: 'show-chart' },
  Bon: { label: 'Bon', icon: 'receipt' },
  CetakBon: { label: 'Cetak Bon', icon: 'print' },
};
// Route yang ada di navigator tapi TIDAK tampil di tab bar.
const HIDDEN_ROUTES = ['UangMakan'];

/** Tab bar pill kaca melayang seperti screenshot: radius ~30, semi-transparan, shadow.
 *  BlurView di balik item meniru backdrop-blur web; backgroundColor semi-transparan
 *  pada BlurView = fallback bila blur native bermasalah. */
function GlassTabBar({ state, navigation }: any) {
  return (
    <View style={bar.wrap} pointerEvents="box-none">
      <View style={bar.pill}>
        <BlurView
          intensity={55}
          tint="light"
          experimentalBlurMethod="dimezisBlurView"
          style={[StyleSheet.absoluteFill, bar.pillBlur]}
        />
        {state.routes
          .filter((r: any) => !HIDDEN_ROUTES.includes(r.name))
          .map((route: any) => {
            const idx = state.routes.findIndex((x: any) => x.key === route.key);
            const focused = state.index === idx;
            const meta = TAB_META[route.name] ?? { label: route.name, icon: 'circle' as const };
            const onPress = () => {
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
            };
            return (
              <TouchableOpacity key={route.key} onPress={onPress} activeOpacity={0.75}
                style={[bar.item, focused && bar.itemActive]}>
                <MaterialIcons name={meta.icon} size={22} color={focused ? theme.colors.navy : '#7c8aa0'} />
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
  pill: {
    flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.45)',
    borderRadius: 32, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    paddingHorizontal: 6, paddingVertical: 8,
    shadowColor: '#35507a', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.20, shadowRadius: 24, elevation: 10,
  },
  pillBlur: { borderRadius: 32, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.35)' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 6, borderRadius: 24 },
  itemActive: { backgroundColor: '#ffffff', shadowColor: '#35507a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.14, shadowRadius: 10, elevation: 3 },
  label: { fontSize: 9.5, fontWeight: '600', color: '#7c8aa0' },
  labelActive: { color: theme.colors.navy, fontWeight: '800' },
});

function MainTabs() {
  return (
    <Tab.Navigator tabBar={(props) => <GlassTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Penjualan" component={PenjualanScreen} />
      <Tab.Screen name="Nota" component={NotaScreen} />
      <Tab.Screen name="Laba" component={LabaScreen} />
      <Tab.Screen name="Bon" component={BonScreen} />
      {/* Cetak Bon = layar Bon yang sama dalam mode cetak (web: view 'cetak' memakai nota/bon yang sama). */}
      <Tab.Screen name="CetakBon" component={BonScreen} initialParams={{ mode: 'cetak' }} />
      {/* Uang Makan tetap ada, dibuka dari kartu Menu di Dashboard. */}
      <Tab.Screen name="UangMakan" component={UangMakanScreen} />
    </Tab.Navigator>
  );
}

function Root() {
  const { session, loading } = useAuth();
  return (
    <View style={{ flex: 1 }}>
      <GradientBg />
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
};

export default function App() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  // Tahan render di layar loading sederhana sampai font siap, agar judul/kaligrafi
  // tidak sempat tampil dengan font fallback lalu berganti (FOUT).
  // Bila font GAGAL dimuat, aplikasi tetap dibuka dengan font serif bawaan.
  if (!fontsLoaded && !fontError) {
    return (
      <View style={{ flex: 1 }}>
        <GradientBg />
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 }}>
          <ActivityIndicator color={theme.colors.navy} size="large" />
          <Text style={{ color: theme.colors.navy, fontWeight: '700' }}>ATS-TSURAYYA</Text>
        </View>
        <StatusBar style="dark" />
      </View>
    );
  }
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Root />
    </AuthProvider>
  );
}
