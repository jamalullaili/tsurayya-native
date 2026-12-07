import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Sama persis dengan supabase-data.js di web publik ATS-TSURAYYA.
// Ini publishable (anon) key yang memang terekspos di situs publik — bukan service-role secret.
// Akses data tetap diatur oleh Row Level Security + login di Supabase.
const SUPABASE_URL = 'https://whxvywscqqvahiiszbkh.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_HdqAnyzcioy4VzMH8JDZ-A_6xkCpilT';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export const TABEL_ATS = [
  'pengirim', 'barang_masuk', 'transaksi_pengecer', 'diluar',
  'pembayaran', 'pembayaran_rincian', 'setoran_pengirim', 'pecahan_nota',
  'uang_makan_anak', 'uang_makan_bayar', 'uang_makan_absen', 'riwayat',
] as const;

/** Ambil baris aktif (dihapus=false) dari satu tabel, seperti ambilTabel() di web. */
export async function ambilTabel<T>(tabel: string, limit = 200): Promise<T[]> {
  const { data, error } = await supabase
    .from(tabel)
    .select('*')
    .eq('dihapus', false)
    .order('dibuat_pada', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`${tabel}: ${error.message}`);
  return (data ?? []) as T[];
}
