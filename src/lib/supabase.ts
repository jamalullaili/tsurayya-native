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

/**
 * Ambil SEMUA baris aktif (dihapus=false) dari satu tabel, persis ambilTabel()
 * web: terpaginasi 1000 baris, urut dibuat_pada lalu id, kemudian diurutkan
 * id_lama bila semua baris punya id_lama numerik.
 *
 * Dulu fungsi ini memotong data (limit + urutan terbaru) — itu membuat angka
 * yang dihitung dari data lama (terutama Laba per bulan Dashboard) berbeda
 * dari web, yang selalu memuat seluruh data. Parameter `limit` lama diabaikan
 * (dipertahankan hanya agar pemanggil lama tidak berubah).
 */
// Cache per tabel (TTL 90 detik) + pemuatan halaman PARALEL — perbaikan
// kecepatan 8 Des 04:06: Jamalul mengeluh pindah menu (mis. ketuk tanggal
// Dashboard -> Penjualan) terasa lemot karena SETIAP layar memuat ulang
// SELURUH riwayat dari nol, halaman demi halaman secara berurutan.
// Sekarang: halaman-halaman sesudah yang pertama dimuat bersamaan, dan
// tabel yang baru dimuat dipakai bersama oleh semua layar selama 90
// detik (Dashboard memuat -> Penjualan tinggal memakai, dan sebaliknya).
// Setiap penulisan data (CRUD) memanggil invalidateCache() agar layar
// berikutnya selalu membaca data terbaru.
const CACHE_TTL_MS = 90_000;
const cacheTabel = new Map<string, { at: number; janji: Promise<unknown[]> }>();

export function invalidateCache(tabel?: string) {
  if (tabel) cacheTabel.delete(tabel);
  else cacheTabel.clear();
}

async function muatTabel<T>(tabel: string): Promise<T[]> {
  const UKURAN = 1000;
  const ambilHalaman = (dari: number) => supabase
    .from(tabel)
    .select('*', { count: 'exact' })
    .eq('dihapus', false)
    .order('dibuat_pada', { ascending: true })
    .order('id', { ascending: true })
    .range(dari, dari + UKURAN - 1);
  const pertama = await ambilHalaman(0);
  if (pertama.error) throw new Error(`${tabel}: ${pertama.error.message}`);
  const hasil: any[] = [...(pertama.data ?? [])];
  const total = pertama.count ?? hasil.length;
  if (total > UKURAN) {
    const offset: number[] = [];
    for (let dari = UKURAN; dari < total; dari += UKURAN) offset.push(dari);
    const sisa = await Promise.all(offset.map(ambilHalaman));
    for (const r of sisa) {
      if (r.error) throw new Error(`${tabel}: ${r.error.message}`);
      hasil.push(...(r.data ?? []));
    }
  }
  if (hasil.length && hasil.every((r) => r.id_lama !== undefined && r.id_lama !== null && /^\d+$/.test(String(r.id_lama)))) {
    hasil.sort((a, b) => Number(a.id_lama) - Number(b.id_lama));
  }
  return hasil as T[];
}

export async function ambilTabel<T>(tabel: string, _limit?: number): Promise<T[]> {
  const c = cacheTabel.get(tabel);
  if (c && Date.now() - c.at < CACHE_TTL_MS) return c.janji as Promise<T[]>;
  const janji = muatTabel<T>(tabel);
  cacheTabel.set(tabel, { at: Date.now(), janji: janji as Promise<unknown[]> });
  janji.catch(() => { if (cacheTabel.get(tabel)?.janji === (janji as Promise<unknown[]>)) cacheTabel.delete(tabel); });
  return janji;
}
