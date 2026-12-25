/**
 * Antrean simpan bersama (keluhan Jamalul 25 Des 21:35: input lemot,
 * "Simpan & tambah lagi" tidak langsung bisa isi, harus menunggu).
 *
 * Pola lama: popup menunggu request Supabase selesai baru form
 * dikosongkan/ditutup, lalu layar besar di belakang memuat ulang dan
 * render ulang selagi mau mengetik berikutnya. Pola baru: snapshot
 * isian diambil seketika, form langsung kosong/fokus atau tertutup,
 * dan tulisannya jalan di latar lewat antrean ini.
 *
 * Antrean bersifat GLOBAL dan BERURUTAN: tulisan berikutnya tidak
 * mulai sebelum tulisan sebelumnya selesai, jadi urutan simpan
 * persis urutan ketukan (mis. barang lalu pengecernya, edit lalu
 * hapus) walau jaringan lambat. Satu tulisan gagal tidak menghentikan
 * antrean; pemanggil menerima kabar gagalnya dan boleh mengantrekan
 * ulang tugas yang sama persis (id barisnya sudah tetap dari snapshot,
 * jadi coba lagi tidak melahirkan baris dobel).
 */
export interface TugasSimpan {
  jalan: () => Promise<void>;
  berhasil?: () => void;
  gagal?: (e: unknown) => void;
}

let rantai: Promise<void> = Promise.resolve();
let jumlah = 0;

/** Masukkan satu tulisan ke antrean. Kembali seketika (tidak menunggu
 *  jaringan); janji yang dikembalikan selesai sesudah tugas ini dan
 *  semua tugas sebelumnya beres, dan tidak pernah menolak. */
export function antreSimpan(tugas: TugasSimpan): Promise<void> {
  jumlah += 1;
  const jalan = async () => {
    try {
      await tugas.jalan();
      tugas.berhasil?.();
    } catch (e) {
      tugas.gagal?.(e);
    } finally {
      jumlah -= 1;
    }
  };
  rantai = rantai.then(jalan, jalan);
  return rantai;
}

/** Berapa tulisan yang sedang jalan + menunggu di antrean. */
export function jumlahAntreSimpan(): number {
  return jumlah;
}

/** Selesai bila antrean kosong (untuk uji dan penyegaran tertunda). */
export function tungguAntreSimpan(): Promise<void> {
  return rantai;
}
