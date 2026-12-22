import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

// Masuk dengan sidik jari (permintaan Jamalul 9 Des 21:47):
// - Kredensial disimpan HANYA di SecureStore (keystore terenkripsi
//   perangkat), tidak pernah di berkas/memory aplikasi.
// - Kunci aplikasi ada di App.tsx: setiap aplikasi dibuka lagi
//   setelah keluar/latar belakang, sidik jari diminta dulu.
const K_EMAIL = 'ats_bio_email';
const K_SANDI = 'ats_bio_sandi';
// Penanda keberadaan terpisah: layar login cukup membaca penanda ini
// untuk menampilkan tombol sidik jari, tanpa membaca password tersimpan.
const K_ADA = 'ats_bio_ada';

/** True bila perangkat punya sensor sidik jari & sudah ada sidik jari terdaftar. */
export async function sidikJariSiap(): Promise<boolean> {
  try {
    const hw = await LocalAuthentication.hasHardwareAsync();
    const terdaftar = await LocalAuthentication.isEnrolledAsync();
    return hw && terdaftar;
  } catch { return false; }
}

/** Tampilkan prompt sidik jari/PIN perangkat; true bila lolos. */
export async function mintaSidikJari(pesan: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: pesan,
      cancelLabel: 'Batal',
      fallbackLabel: 'Pakai PIN/password perangkat',
      disableDeviceFallback: false,
    });
    return r.success;
  } catch { return false; }
}

export async function simpanKredensial(email: string, sandi: string): Promise<void> {
  await SecureStore.setItemAsync(K_EMAIL, email, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  // Password diikat biometrik di keystore: membacanya sendiri memicu
  // prompt sidik jari/PIN perangkat, bukan sekadar gerbang tampilan.
  await SecureStore.setItemAsync(K_SANDI, sandi, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: true,
    authenticationPrompt: 'Masuk ke ATS-TSURAYYA',
  });
  await SecureStore.setItemAsync(K_ADA, '2');
}

/** True bila password tersimpan sudah terikat biometrik (penanda '2').
 *  Kredensial lama ('1') belum terikat: layar login meminta sidik
 *  jari manual dulu, lalu menyimpannya ulang terikat. */
export async function kredensialTerikatBiometrik(): Promise<boolean> {
  try { return (await SecureStore.getItemAsync(K_ADA)) === '2'; } catch { return false; }
}

/** Ada kredensial sidik jari tersimpan? Hanya membaca penanda (dan, untuk
 *  kredensial lama sebelum penanda ada, keberadaan emailnya saja). */
export async function adaKredensial(): Promise<boolean> {
  try {
    if (await SecureStore.getItemAsync(K_ADA)) return true;
    const email = await SecureStore.getItemAsync(K_EMAIL);
    if (!email) return false;
    await SecureStore.setItemAsync(K_ADA, '1').catch(() => {}); // lama, belum terikat
    return true;
  } catch { return false; }
}

/** Email kredensial tersimpan saja (tanpa membaca passwordnya). */
export async function emailKredensial(): Promise<string | null> {
  try { return await SecureStore.getItemAsync(K_EMAIL); } catch { return null; }
}

export async function ambilKredensial(): Promise<{ email: string; sandi: string } | null> {
  try {
    const email = await SecureStore.getItemAsync(K_EMAIL);
    const sandi = await SecureStore.getItemAsync(K_SANDI);
    return email && sandi ? { email, sandi } : null;
  } catch { return null; }
}

export async function hapusKredensial(): Promise<void> {
  // Penanda dibuang dulu: bila proses berhenti di tengah, tombol sidik
  // jari tidak tampil untuk kredensial yang setengah terhapus.
  await SecureStore.deleteItemAsync(K_ADA);
  await SecureStore.deleteItemAsync(K_SANDI);
  await SecureStore.deleteItemAsync(K_EMAIL);
}
