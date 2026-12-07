import React, { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo.png');

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null); setBusy(true);
    try { await signIn(email, password); }
    catch (e: any) { setError(e?.message ?? 'Login gagal'); }
    finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.card}>
        <BlurView intensity={50} tint="light" experimentalBlurMethod="dimezisBlurView" style={[StyleSheet.absoluteFill, s.cardBlur]} />
        <Image source={LOGO} style={s.logoImg} resizeMode="contain" />
        <Text style={s.logo}>ATS-TSURAYYA</Text>
        <Text style={s.sub}>Supplier dan Distributor Hasil Bumi</Text>
        <Text style={s.sub}>Pasar Induk Sayur Mayur Kramat Jati, Jakarta Timur</Text>
        <TextInput style={s.input} autoCapitalize="none" keyboardType="email-address" placeholder="Email" value={email} onChangeText={setEmail} placeholderTextColor={theme.colors.muted} />
        <TextInput style={s.input} secureTextEntry placeholder="Password" value={password} onChangeText={setPassword} placeholderTextColor={theme.colors.muted} />
        {error ? <Text style={s.err}>{error}</Text> : null}
        <TouchableOpacity style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={submit}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>Masuk</Text>}
        </TouchableOpacity>
        <Text style={s.note}>Pakai akun Supabase yang sama dengan versi web.</Text>
      </View>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: 'rgba(255,255,255,0.45)', borderRadius: theme.radius.glass, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', padding: 24, ...theme.shadow },
  cardBlur: { borderRadius: theme.radius.glass, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.35)' },
  logoImg: { width: 84, height: 84, alignSelf: 'center', marginBottom: 6 },
  // Judul login: Playfair Display Black tertanam, sama seperti kop/header lain.
  logo: { fontFamily: theme.font.displayBlack, fontSize: 24, color: theme.colors.navy, textAlign: 'center', letterSpacing: 0.3 },
  sub: { textAlign: 'center', color: theme.colors.muted, fontSize: 12, marginTop: 3 },
  input: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.pill, paddingHorizontal: 16, paddingVertical: 11, marginTop: 14, color: theme.colors.text, backgroundColor: 'rgba(255,255,255,0.95)' },
  err: { color: theme.colors.danger, marginTop: 10, fontSize: 13 },
  btn: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, padding: 13, alignItems: 'center', marginTop: 16 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  note: { textAlign: 'center', color: theme.colors.muted, fontSize: 12, marginTop: 12 },
});
