import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

// Masuk dengan sidik jari (permintaan Jamalul 9 Des 21:47):
// - Kredensial disimpan HANYA di SecureStore (keystore terenkripsi
//   perangkat), tidak pernah di berkas/memory aplikasi.
// - Kunci aplikasi ada di App.tsx: setiap aplikasi dibuka lagi
//   setelah keluar/latar belakang, sidik jari diminta dulu.
const K_EMAIL = 'ats_bio_email';
const K_SANDI = 'ats_bio_sandi';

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
  await SecureStore.setItemAsync(K_EMAIL, email);
  await SecureStore.setItemAsync(K_SANDI, sandi);
}

export async function ambilKredensial(): Promise<{ email: string; sandi: string } | null> {
  try {
    const email = await SecureStore.getItemAsync(K_EMAIL);
    const sandi = await SecureStore.getItemAsync(K_SANDI);
    return email && sandi ? { email, sandi } : null;
  } catch { return null; }
}

export async function hapusKredensial(): Promise<void> {
  await SecureStore.deleteItemAsync(K_EMAIL);
  await SecureStore.deleteItemAsync(K_SANDI);
}
