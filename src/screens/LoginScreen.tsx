import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextInputInstance } from 'react-native';
import { BlurView } from 'expo-blur';
import { useAuth } from '../context/AuthContext';
import { PhIcon } from '../components/icons';
import { adaKredensial, ambilKredensial, emailKredensial, hapusKredensial, kredensialTerikatBiometrik, mintaSidikJari, sidikJariSiap, simpanKredensial } from '../lib/biometrik';
import { theme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo-transparent.png');

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [lihatSandi, setLihatSandi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sandiRef = useRef<TextInputInstance>(null);
  // Sidik jari: siap di perangkat ini? kredensial tersimpan? opt-in aktif?
  const [bioSiap, setBioSiap] = useState(false);
  const [adaKred, setAdaKred] = useState(false);
  const [pakaiBio, setPakaiBio] = useState(true);
  useEffect(() => {
    (async () => {
      const siap = await sidikJariSiap();
      setBioSiap(siap);
      if (siap) setAdaKred(await adaKredensial());
    })();
  }, []);

  const bisaMasuk = email.trim().length > 3 && password.length > 0 && !busy;
  const pesanSalah = (e: any) => {
    const m = String(e?.message ?? '');
    setError(/invalid login credentials/i.test(m)
      ? 'Email atau password salah. Periksa lagi, atau minta akun dibuatkan oleh admin.'
      : (m || 'Login gagal'));
  };
  const submit = async () => {
    if (!bisaMasuk) return;
    setError(null); setBusy(true);
    try {
      await signIn(email, password);
      // Login password berhasil: kredensial sidik jari mengikuti akun
      // yang baru masuk. Bila tersimpan akun LAIN, ganti dengan akun ini
      // (bila opt-in) atau buang — jangan sampai sidik jari memasukkan
      // akun lama. Kredensial hanya di keystore perangkat.
      try {
        const emailLama = await emailKredensial();
        const bedaAkun = !!emailLama && emailLama.trim().toLowerCase() !== email.trim().toLowerCase();
        if (bioSiap && pakaiBio) await simpanKredensial(email.trim(), password);
        else if (bedaAkun) await hapusKredensial();
      } catch { /* abaikan: loginnya sendiri sudah berhasil */ }
    }
    catch (e: any) { pesanSalah(e); }
    finally { setBusy(false); }
  };
  const masukSidikJari = async () => {
    if (busy) return;
    setError(null);
    // Password terikat biometrik: membacanya memicu prompt sendiri.
    // Kredensial lama belum terikat: minta sidik jari manual dulu.
    const terikat = await kredensialTerikatBiometrik();
    if (!terikat) {
      const ok = await mintaSidikJari('Masuk ke ATS-TSURAYYA');
      if (!ok) return;
    }
    const kred = await ambilKredensial();
    if (kred && !terikat) {
      // Naikkan kredensial lama jadi terikat biometrik.
      await simpanKredensial(kred.email, kred.sandi).catch(() => {});
    }
    if (!kred) { setAdaKred(false); return; }
    setBusy(true);
    try { await signIn(kred.email, kred.sandi); }
    catch (e: any) {
      // Hanya kredensial yang benar-benar ditolak server yang dibuang
      // (password diganti di tempat lain). Gagal jaringan/server sesaat
      // tidak boleh menghapus kredensial yang masih sah.
      if (/invalid login credentials/i.test(String(e?.message ?? ''))) {
        await hapusKredensial().catch(() => {}); setAdaKred(false);
      }
      pesanSalah(e);
    }
    finally { setBusy(false); }
  };
  const lupakanSidikJari = async () => { try { await hapusKredensial(); } catch { /* tetap sembunyikan tombolnya */ } setAdaKred(false); };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={s.root} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={s.card}>
        <BlurView intensity={60} tint="light" experimentalBlurMethod="dimezisBlurView" style={[StyleSheet.absoluteFill, s.cardBlur]} />
        <Image source={LOGO} style={s.logoImg} resizeMode="contain" />
        <Text style={s.logo}>ATS-TSURAYYA</Text>
        <Text style={s.sub}>Supplier dan Distributor Hasil Bumi</Text>
        <Text style={s.sub}>Pasar Induk Sayur Mayur Kramat Jati, Jakarta Timur</Text>
        <TextInput style={s.input} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="Email" value={email} onChangeText={setEmail} placeholderTextColor={theme.colors.muted} returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => sandiRef.current?.focus()} />
        <View style={s.sandiWrap}>
          <TextInput ref={sandiRef} style={[s.input, { marginTop: 0, paddingRight: 52 }]} secureTextEntry={!lihatSandi} autoComplete="password" placeholder="Password" value={password} onChangeText={setPassword} placeholderTextColor={theme.colors.muted} returnKeyType="done" onSubmitEditing={submit} />
          <TouchableOpacity style={s.sandiBtn} activeOpacity={0.6} onPress={() => setLihatSandi((v) => !v)} accessibilityLabel={lihatSandi ? 'Sembunyikan password' : 'Lihat password'}>
            <PhIcon name={lihatSandi ? 'eye-slash' : 'eye'} size={21} color={theme.colors.muted} />
          </TouchableOpacity>
        </View>
        {error ? <Text style={s.err}>{error}</Text> : null}
        {bioSiap && !adaKred ? (
          <TouchableOpacity style={s.bioBaris} activeOpacity={0.7} onPress={() => setPakaiBio((v) => !v)}>
            <View style={[s.bioKotak, pakaiBio && s.bioKotakAktif]}>{pakaiBio ? <Text style={s.bioCentang}>✓</Text> : null}</View>
            <Text style={s.bioTxt}>Aktifkan masuk dengan sidik jari di perangkat ini</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={[s.btn, !bisaMasuk && { opacity: 0.55 }]} disabled={!bisaMasuk} onPress={submit} activeOpacity={0.85}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Masuk</Text>}
        </TouchableOpacity>
        {bioSiap && adaKred ? (
          <>
            <TouchableOpacity style={s.btnBio} disabled={busy} onPress={masukSidikJari} activeOpacity={0.85}>
              <Text style={s.btnBioTxt}>Masuk dengan sidik jari</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.lupaBtn} activeOpacity={0.7} onPress={lupakanSidikJari}>
              <Text style={s.lupaTxt}>Lupakan sidik jari di perangkat ini</Text>
            </TouchableOpacity>
          </>
        ) : null}
        <Text style={s.note}>Masuk dengan akun Supabase. Akun admin bisa mengendalikan semuanya; akun lain hanya bisa melihat data.</Text>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  // Kontainer gulir di dalam KeyboardAvoidingView behavior=padding (kedua
  // platform): di Android layar penuh tepi-ke-tepi jendela TIDAK menyusut
  // saat keyboard naik, jadi tanpa padding ini kolom password & tombol
  // Masuk tertutup keyboard (keluhan Jamalul 10 Des 10:53). Kini area
  // tampil menyusut sebesar tinggi keyboard dan kartu tetap terlihat utuh.
  root: { flexGrow: 1, backgroundColor: 'transparent', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: 'rgba(255,255,255,0.5)', borderRadius: theme.radius.glass, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', padding: 24, ...theme.shadow },
  cardBlur: { borderRadius: theme.radius.glass, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.4)' },
  logoImg: { width: 84, height: 84, alignSelf: 'center', marginBottom: 6 },
  // Judul login: Playfair Display Black tertanam, sama seperti kop/header lain.
  logo: { fontFamily: theme.font.displayBlack, fontSize: 24, color: theme.colors.navy, textAlign: 'center', letterSpacing: 0.3 },
  sub: { textAlign: 'center', color: theme.colors.muted, fontSize: 12, marginTop: 3 },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.input, paddingHorizontal: 16, paddingVertical: 12, marginTop: 14, fontSize: 14, color: theme.colors.text, backgroundColor: 'rgba(255,255,255,0.95)' },
  // Kolom password selebar kolom email persis; tombol mata duduk DI DALAM
  // tepi kanan kolom (pola baku aplikasi modern), bukan teks di luar kotak
  // yang membuat lebar kedua kolom timpang (koreksi Jamalul 10 Des 09:22).
  sandiWrap: { marginTop: 14, justifyContent: 'center' },
  sandiBtn: { position: 'absolute', right: 4, width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  bioBaris: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 14 },
  bioKotak: { width: 20, height: 20, borderRadius: theme.radius.micro, borderWidth: 1.5, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.9)' },
  bioKotakAktif: { backgroundColor: theme.colors.navy, borderColor: theme.colors.navy },
  bioCentang: { color: '#fff', fontSize: 12, fontWeight: '800', lineHeight: 14 },
  bioTxt: { flex: 1, fontSize: 12.5, color: theme.colors.text, lineHeight: 17 },
  btnBio: { borderWidth: 1.5, borderColor: theme.colors.navy, borderRadius: theme.radius.button, padding: 13, alignItems: 'center', marginTop: 10, backgroundColor: 'rgba(255,255,255,0.65)' },
  btnBioTxt: { color: theme.colors.navy, fontWeight: '800', fontSize: 14.5 },
  lupaBtn: { padding: 9, alignItems: 'center' },
  lupaTxt: { color: theme.colors.muted, fontSize: 12, fontWeight: '600' },
  err: { color: theme.colors.danger, marginTop: 10, fontSize: 13, lineHeight: 18 },
  btn: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, padding: 14, alignItems: 'center', marginTop: 16 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  note: { textAlign: 'center', color: theme.colors.muted, fontSize: 12, marginTop: 12 },
});
