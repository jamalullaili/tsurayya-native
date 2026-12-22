import 'react-native-url-polyfill/auto';
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { buatPenyimpananSesiAman } from './keamananData';
import { createClient } from '@supabase/supabase-js';

// Sama persis dengan supabase-data.js di web publik ATS-TSURAYYA.
// Ini publishable (anon) key yang memang terekspos di situs publik — bukan service-role secret.
// Akses data tetap diatur oleh Row Level Security + login di Supabase.
const SUPABASE_URL = 'https://whxvywscqqvahiiszbkh.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_HdqAnyzcioy4VzMH8JDZ-A_6xkCpilT';

// Sesi login di SecureStore terenkripsi (dipecah karena besar),
// sesi lama AsyncStorage dimigrasi sekali. Cache data bisnis tetap
// AsyncStorage app-private demi kecepatan; dibuang saat keluar/ganti akun.
const penyimpananSesi = buatPenyimpananSesiAman(
  {
    getItem: (k) => SecureStore.getItemAsync(k),
    setItem: (k, v) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    removeItem: (k) => SecureStore.deleteItemAsync(k),
  },
  AsyncStorage,
);

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: penyimpananSesi,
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
// Cache per tabel + cache lokal persisten (pola web: data terakhir langsung
// tampil, penyegaran Supabase berjalan di latar). Keluhan Jamalul 15 Des:
// buka aplikasi selalu loading dan SETIAP perubahan terasa lemot. Penyebabnya
// bukan satu tulisan Supabase, melainkan sesudah menulis aplikasi membuang
// cache SEMUA tabel lalu memuat ulang seluruh riwayat 6-10 tabel.
// Sekarang:
// - Buka aplikasi: tabel dari AsyncStorage langsung dipakai bila ada, lalu
//   disegarkan di latar dan layar yang sedang tampil dikabari lewat
//   pakaiVersiData() begitu data segar masuk.
// - Pindah menu / cache lewat 90 detik: data lama langsung tampil, segar di
//   latar (stale-while-revalidate), tanpa spinner menghalangi.
// - Sesudah menulis: invalidateCache() hanya membuang tabel yang berubah,
//   jadi layar cukup mengambil 1-2 tabel, bukan seluruh riwayat.
// - Tarik-untuk-menyegarkan dan ekspor memakai { segar: true } agar benar-
//   benar menunggu data terbaru dari Supabase.
const CACHE_TTL_MS = 90_000;
// v2 (22 Des): cache lokal v1 bisa berisi baris yang sesudahnya
// dihapus lunak (pembayaran Sugianto/Bg tampil dobel di bon dari
// cache lama); versi baru membuang cache persisten lama sekali,
// lalu data segar diambil dari Supabase.
const KUNCI_CACHE = 'ats_cache_tabel_v2_';
const KUNCI_PEMILIK_CACHE = 'ats_cache_pemilik';

interface EntriCache {
  at: number;
  data?: unknown[];
  janji?: Promise<unknown[]>;
  // Janji yang sedang membaca cache lokal (bukan jaringan): permintaan
  // { segar: true } tidak boleh ikut janji ini, harus ambil dari jaringan.
  janjiDariLokal?: boolean;
  cobaLagiPada?: number;
}
const cacheTabel = new Map<string, EntriCache>();
const generasiTabel = new Map<string, number>();
// Tabel yang cache lokalnya sedang dibuang (removeItem belum
// selesai): baca cache lokal tidak boleh menghidupkan isinya lagi.
// Tanpa ini, hapus pembayaran di Penjualan lalu pindah ke menu
// Pembayaran bisa membaca salinan lama yang baris terhapusnya
// masih aktif, dan bayar ulang menumpuk jadi dobel (Sugianto/Bg
// 22 Des: hapus, masih muncul tanpa lunas, bayar lagi TF dobel).
const cacheLokalDibuang = new Set<string>();

// Kabar "data segar masuk" untuk layar yang sedang tampil. Digabung
// (debounce) agar 10 tabel Dashboard yang selesai berurutan hanya memicu
// satu muat ulang dari cache, bukan sepuluh kali hitung ulang.
let versiData = 0;
const pendengarData = new Set<() => void>();
let timerKabar: ReturnType<typeof setTimeout> | null = null;
function kabariDataBerubah() {
  if (timerKabar) return;
  timerKabar = setTimeout(() => {
    timerKabar = null;
    versiData += 1;
    for (const fn of [...pendengarData]) fn();
  }, 500);
}
function langgananData(fn: () => void) {
  pendengarData.add(fn);
  return () => { pendengarData.delete(fn); };
}
const ambilVersiData = () => versiData;
/** Berubah tiap ada tabel yang selesai disegarkan di latar. Layar memasukkan
 *  nilai ini ke dependensi load()-nya agar tampilan ikut data segar. */
export function pakaiVersiData(): number {
  return useSyncExternalStore(langgananData, ambilVersiData, ambilVersiData);
}

function simpanCacheLokal(tabel: string, at: number, data: unknown[]) {
  const generasi = generasiTabel.get(tabel) ?? 0;
  AsyncStorage.setItem(KUNCI_CACHE + tabel, JSON.stringify({ at, data }))
    .then(() => {
      // Cache sempat dibuang selagi menulis: jangan sampai tulisan lama
      // ini menghidupkan lagi cache yang sudah di-invalidate.
      if ((generasiTabel.get(tabel) ?? 0) !== generasi) {
        cacheLokalDibuang.add(tabel);
        AsyncStorage.removeItem(KUNCI_CACHE + tabel)
          .catch(() => {})
          .finally(() => { cacheLokalDibuang.delete(tabel); });
      }
    })
    .catch(() => {});
}

async function bacaCacheLokal(tabel: string): Promise<{ at: number; data: unknown[] } | null> {
  if (cacheLokalDibuang.has(tabel)) return null;
  try {
    const teks = await AsyncStorage.getItem(KUNCI_CACHE + tabel);
    if (!teks) return null;
    const isi = JSON.parse(teks);
    if (!isi || !Array.isArray(isi.data)) return null;
    // Cache lama tidak boleh menghidupkan baris terhapus lunak.
    const data = isi.data.filter((r: any) => !r || r.dihapus !== true);
    return { at: Number(isi.at) || 0, data };
  } catch { return null; }
}

/** Buang cache tabel tertentu saja (atau semua bila tanpa argumen).
 *  Dipanggil sesudah menulis: sebutkan tabel yang berubah agar tabel lain
 *  tetap memakai cache dan tidak ikut dimuat ulang dari jaringan. */
export function invalidateCache(tabel?: string | string[]) {
  const daftar = tabel === undefined ? [...TABEL_ATS] : (Array.isArray(tabel) ? tabel : [tabel]);
  for (const t of daftar) {
    generasiTabel.set(t, (generasiTabel.get(t) ?? 0) + 1);
    cacheTabel.delete(t);
    cacheLokalDibuang.add(t);
    AsyncStorage.removeItem(KUNCI_CACHE + t)
      .catch(() => {})
      .finally(() => { cacheLokalDibuang.delete(t); });
  }
}

/** Ganti isi cache satu tabel dari perubahan lokal yang sudah tersimpan ke
 *  Supabase (mis. edit modal Nota): layar lain langsung membaca nilai baru
 *  tanpa mengambil ulang tabelnya. Umur cache tidak diperbarui, jadi
 *  penyegaran latar berikutnya tetap berjalan seperti biasa. */
export function gantiCacheTabel(tabel: string, dataMentah: unknown[]) {
  const data = dataMentah.filter((r: any) => !r || r.dihapus !== true);
  const lama = cacheTabel.get(tabel);
  const at = lama?.at ?? 0;
  // Naikkan generasi: pengambilan jaringan/baca lokal yang sedang berjalan
  // dari keadaan sebelum perubahan ini tidak boleh menimpa nilai baru.
  generasiTabel.set(tabel, (generasiTabel.get(tabel) ?? 0) + 1);
  cacheTabel.set(tabel, { at, data });
  simpanCacheLokal(tabel, at, data);
  kabariDataBerubah();
}

/** Buang seluruh cache data (keluar akun / ganti akun). */
export function hapusSemuaCacheData() {
  invalidateCache();
  kabariDataBerubah();
}

// Pemilik cache lokal: cache data bisnis hanya boleh dipakai akun yang
// sama. Bila sesi berganti akun (atau cache lama tidak diketahui
// pemiliknya), seluruh cache dibuang sebelum layar mana pun membacanya.
let pemilikCache: string | null | undefined;
export async function tetapkanPemilikCache(userId: string | null): Promise<void> {
  if (pemilikCache === userId) return;
  let tersimpan: string | null = null;
  try { tersimpan = await AsyncStorage.getItem(KUNCI_PEMILIK_CACHE); } catch { /* anggap tidak diketahui */ }
  if (tersimpan !== userId) invalidateCache();
  // Sapu cache plaintext versi lama yang tidak lagi dipakai.
  for (const t of TABEL_ATS) AsyncStorage.removeItem('ats_cache_tabel_v1_' + t).catch(() => {});
  pemilikCache = userId;
  try {
    if (userId) await AsyncStorage.setItem(KUNCI_PEMILIK_CACHE, userId);
    else await AsyncStorage.removeItem(KUNCI_PEMILIK_CACHE);
  } catch { /* penanda gagal disimpan: cache tetap sudah dibuang di atas */ }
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
  const hidup = hasil.filter((r) => r.dihapus !== true);
  if (hidup.length && hidup.every((r) => r.id_lama !== undefined && r.id_lama !== null && /^\d+$/.test(String(r.id_lama)))) {
    hidup.sort((a, b) => Number(a.id_lama) - Number(b.id_lama));
  }
  return hidup as T[];
}

/** Ambil tabel dari jaringan dan simpan ke cache. Bila cache sempat
 *  dibuang (ada tulisan) selagi pengambilan berjalan, hasil lama ini tidak
 *  disimpan agar tidak menimpa keadaan sesudah tulisan. */
async function muatDanSimpan(tabel: string): Promise<unknown[]> {
  const generasi = generasiTabel.get(tabel) ?? 0;
  const dataLama = cacheTabel.get(tabel)?.data;
  const data = await muatTabel(tabel);
  if ((generasiTabel.get(tabel) ?? 0) === generasi) {
    const at = Date.now();
    // Isi sama persis dengan yang sudah tampil: pertahankan referensi
    // lama dan jangan kabari layar. Dulu tiap penyegaran latar (tiap
    // 90 detik) mengganti array dengan salinan baru walau tidak ada
    // yang berubah, sehingga semua menu menghitung alokasi + menggambar
    // ulang berulang-ulang — itu rasa lemot pindah menu/tab/tombol
    // yang dilaporkan Jamalul 18 Des, bukan efek kaca. Web memuat
    // sekali dan tidak mengganti data yang sama.
    if (dataLama && dataLama.length === data.length
      && JSON.stringify(dataLama) === JSON.stringify(data)) {
      cacheTabel.set(tabel, { at, data: dataLama });
      return dataLama;
    }
    cacheTabel.set(tabel, { at, data });
    simpanCacheLokal(tabel, at, data);
    if (dataLama) kabariDataBerubah();
  }
  return data;
}

function mulaiSegarkan(tabel: string): Promise<unknown[]> {
  const c = cacheTabel.get(tabel);
  // Hanya janji jaringan yang boleh dipakai bersama; janji baca cache
  // lokal diganti pengambilan jaringan sungguhan.
  if (c?.janji && !c.janjiDariLokal) return c.janji;
  const janji = muatDanSimpan(tabel);
  cacheTabel.set(tabel, { at: c?.at ?? 0, data: c?.data, janji });
  janji.catch(() => {
    const kini = cacheTabel.get(tabel);
    if (kini?.janji === janji) {
      // Gagal segar di latar: data lama tetap tampil, coba lagi nanti
      // (jangan menghajar jaringan tiap pindah menu saat sinyal buruk).
      if (kini.data) cacheTabel.set(tabel, { at: kini.at, data: kini.data, cobaLagiPada: Date.now() + 15_000 });
      else cacheTabel.delete(tabel);
    }
  });
  return janji;
}

export async function ambilTabel<T>(
  tabel: string,
  _limit?: number,
  opsi?: { segar?: boolean },
): Promise<T[]> {
  const c = cacheTabel.get(tabel);
  if (opsi?.segar) return mulaiSegarkan(tabel) as Promise<T[]>;
  if (c?.data) {
    const basi = Date.now() - c.at >= CACHE_TTL_MS;
    if (basi && !c.janji && Date.now() >= (c.cobaLagiPada ?? 0)) {
      mulaiSegarkan(tabel).catch(() => {});
    }
    return c.data as T[];
  }
  if (c?.janji) return c.janji as Promise<T[]>;
  // Buka pertama sesudah aplikasi ditutup: pakai cache lokal dulu bila ada
  // agar layar langsung terisi, penyegaran berjalan di latar.
  const generasi = generasiTabel.get(tabel) ?? 0;
  let janji!: Promise<unknown[]>;
  janji = (async (): Promise<unknown[]> => {
    const lokal = await bacaCacheLokal(tabel);
    if (lokal) {
      // Tulisan/invalidate yang terjadi selagi membaca cache lokal
      // membatalkan pemakaian cache ini: hasil baca lama tidak dipasang
      // lagi (termasuk bila entrinya sudah dibuang sama sekali).
      const kini = cacheTabel.get(tabel);
      if ((generasiTabel.get(tabel) ?? 0) !== generasi || (kini && kini.janji !== janji)) {
        return kini?.data ?? mulaiSegarkan(tabel);
      }
      cacheTabel.set(tabel, { at: lokal.at, data: lokal.data });
      if (Date.now() - lokal.at >= CACHE_TTL_MS) mulaiSegarkan(tabel).catch(() => {});
      return lokal.data;
    }
    // Cache lokal kosong: lanjut jaringan, tapi janji ini sejak awal
    // ditandai dari lokal agar { segar: true } tidak ikut menunggunya.
    if ((generasiTabel.get(tabel) ?? 0) !== generasi) return mulaiSegarkan(tabel);
    return muatDanSimpan(tabel);
  })();
  cacheTabel.set(tabel, { at: 0, janji, janjiDariLokal: true });
  janji.catch(() => {
    if (cacheTabel.get(tabel)?.janji === janji) cacheTabel.delete(tabel);
  });
  return janji as Promise<T[]>;
}
