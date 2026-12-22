import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ambilTabel, invalidateCache, supabase, TABEL_ATS } from './supabase';
import { buatAlokasi, statusTrx } from './hitung';
import { peranDariEmail } from './peran';
import { periksaStrukturCadangan, selCsv, stringKanonis } from './keamananData';
import * as Crypto from 'expo-crypto';
import type { BarangMasuk, Diluar, Pembayaran, Pengirim, TransaksiPengecer } from './types';

// ============================================================================
// Cadangan perangkat (Dashboard → Penyimpanan & Cadangan), mengikuti web:
//  - Simpan JSON : unduh/bagikan file JSON berisi SELURUH data (semua tabel
//    Supabase, termasuk baris terhapus lunak, agar pulih utuh).
//  - Muat JSON   : pulihkan HANYA dari file hasil Simpan JSON aplikasi ini
//    (penanda format diperiksa ketat). Pemulihan = upsert per id mengikuti
//    pola tulis web (supabase-write.js), lalu baris aktif yang tidak ada di
//    cadangan ditandai dihapus (soft-delete, tidak dihapus permanen).
//  - Ekspor Excel (CSV): kolom & format persis exportCSV() web (';',
//    BOM UTF-8, CRLF); nama file memakai tanggal + jam agar cadangan
//    beberapa kali sehari tidak saling menimpa/membingungkan.
// ============================================================================

export const FORMAT_CADANGAN = 'ats-tsurayya-backup';
const KUNCI_BACKUP_TERAKHIR = 'ats_meta_last_backup';
const KUNCI_FOLDER_CADANGAN = 'ats_folder_cadangan_uri';

export interface CadanganAts {
  app: 'ATS-TSURAYYA';
  format: typeof FORMAT_CADANGAN;
  versi: 1;
  exportedAt: string;
  checksum?: string;
  tabel: Record<string, Array<Record<string, unknown>>>;
}

const p2 = (n: number) => String(n).padStart(2, '0');
const capWaktu = (d: Date) => `${p2(d.getDate())}${p2(d.getMonth() + 1)}${d.getFullYear()}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
export const namaFileJson = (d = new Date()) => `tsurayya-${capWaktu(d)}.json`;
export const namaFileCsv = (d = new Date()) => `tsurayya-data-${capWaktu(d)}.csv`;

/** Ambil SEMUA baris satu tabel (tanpa filter dihapus), keyset per
 *  halaman 1000 (id > id terakhir): baris yang masuk/keluar selagi
 *  mengambil tidak menggeser halaman seperti offset, dan id yang
 *  terulang antar halaman dibuang (dedupe). */
async function ambilSemuaBaris(tabel: string, kolom = '*'): Promise<Array<Record<string, any>>> {
  const hasil: Array<Record<string, any>> = [];
  const terlihat = new Set<string>();
  const per = 1000;
  let terakhir: string | null = null;
  for (;;) {
    let q = supabase.from(tabel).select(kolom).order('id', { ascending: true }).limit(per);
    if (terakhir !== null) q = q.gt('id', terakhir);
    const { data, error } = await q;
    if (error) throw new Error(`${tabel}: ${error.message}`);
    const rows = (data ?? []) as Array<Record<string, any>>;
    if (!rows.length) break;
    for (const r of rows) {
      const id = String(r.id);
      if (!terlihat.has(id)) { terlihat.add(id); hasil.push(r); }
    }
    const idAkhir = String(rows[rows.length - 1].id);
    if (rows.length < per || idAkhir === terakhir) break;
    terakhir = idAkhir;
  }
  return hasil;
}

/** Ekspor/cadangan/pemulihan hanya admin (keputusan Jamalul 22 Des
 *  2026). Dicek di fungsi ini sendiri, bukan hanya tombolnya
 *  disembunyikan: akun hanya-lihat tidak bisa menjalankannya lewat
 *  jalur mana pun, termasuk handler lama yang masih terpasang. */
async function pastikanAdminCadangan(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (peranDariEmail(data.session?.user?.email) !== 'admin') {
    throw new Error('Hanya admin yang bisa mengekspor, mencadangkan, atau memulihkan data.');
  }
}

async function hitungChecksumCadangan(data: CadanganAts): Promise<string> {
  const isi = stringKanonis({ app: data.app, format: data.format, versi: data.versi, exportedAt: data.exportedAt, tabel: data.tabel });
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, isi);
}

/** Cadangan baru wajib checksum cocok; cadangan lama tanpa checksum
 *  tetap boleh dipulihkan tetapi dilaporkan apa adanya ke pemanggil. */
export async function verifikasiChecksumCadangan(data: CadanganAts): Promise<boolean> {
  if (!data.checksum) return false;
  const hitung = await hitungChecksumCadangan(data);
  if (hitung.toLowerCase() !== data.checksum.toLowerCase()) {
    throw new Error('Checksum cadangan tidak cocok: file berubah atau rusak. Pemulihan dibatalkan, data aplikasi tidak diubah.');
  }
  return true;
}

export async function kumpulkanCadangan(): Promise<CadanganAts> {
  await pastikanAdminCadangan();
  const tabel: CadanganAts['tabel'] = {};
  for (const t of TABEL_ATS) tabel[t] = await ambilSemuaBaris(t);
  const data: CadanganAts = { app: 'ATS-TSURAYYA', format: FORMAT_CADANGAN, versi: 1, exportedAt: new Date().toISOString(), tabel };
  data.checksum = await hitungChecksumCadangan(data);
  return data;
}

export async function catatBackupTerakhir() {
  await AsyncStorage.setItem(KUNCI_BACKUP_TERAKHIR, String(Date.now()));
}
export async function bacaBackupTerakhir(): Promise<number> {
  return Number(await AsyncStorage.getItem(KUNCI_BACKUP_TERAKHIR)) || 0;
}

/** backupMsg() web. */
export function pesanBackup(terakhir: number): string {
  if (!terakhir) return 'Belum pernah dicadangkan. Simpan cadangan sekarang.';
  if (Date.now() - terakhir >= 3 * 24 * 60 * 60 * 1000) return 'Sudah 3 hari sejak cadangan terakhir. Simpan cadangan sekarang.';
  const tgl = new Date(terakhir).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  return `Cadangan terakhir: ${tgl}. Berikutnya dalam 3 hari.`;
}

async function bagikanFile(nama: string, isi: string, mimeType: string, dialogTitle: string) {
  const uri = `${FileSystem.cacheDirectory}${nama}`;
  await FileSystem.writeAsStringAsync(uri, isi, { encoding: FileSystem.EncodingType.UTF8 });
  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Berbagi file tidak tersedia di perangkat ini.');
    await Sharing.shareAsync(uri, { mimeType, dialogTitle, UTI: mimeType === 'application/json' ? 'public.json' : 'public.comma-separated-values-text' });
  } finally {
    // Salinan plaintext di cache tidak ditinggalkan sesudah dibagikan.
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  }
}

/**
 * Tulis file ke folder pilihan pengguna di penyimpanan internal HP
 * (Jamalul 12 Des 01:41: buat folder sendiri biar enak memantaunya,
 * bukan masuk Download). Pertama kali Android meminta memilih/
 * membuat folder; izin folder itu disimpan dan dipakai seterusnya.
 * Mengembalikan true bila berhasil ditulis ke folder itu.
 */
async function tulisKeFolderSendiri(nama: string, isi: string, mimeType: string): Promise<boolean> {
  const SAF = FileSystem.StorageAccessFramework;
  if (!SAF) return false;
  let folder = await AsyncStorage.getItem(KUNCI_FOLDER_CADANGAN);
  const tulis = async (dir: string) => {
    const uri = await SAF.createFileAsync(dir, nama, mimeType);
    await FileSystem.writeAsStringAsync(uri, isi, { encoding: FileSystem.EncodingType.UTF8 });
  };
  if (folder) {
    try { await tulis(folder); return true; }
    catch (e: any) {
      // Folder tersimpan hanya dibuang bila izinnya yang ditolak.
      // Kegagalan lain (penyimpanan penuh, berkas terkunci, dsb.)
      // dilempar agar pemanggil jatuh ke bagikan, dan folder pilihan
      // pengguna tetap dipakai lagi pada percobaan berikutnya.
      const pesan = String(e?.message ?? e ?? '');
      if (!/permission|denied|not allowed|security|unauthorized|izin|akses ditolak/i.test(pesan)) throw e;
      folder = null; await AsyncStorage.removeItem(KUNCI_FOLDER_CADANGAN);
    }
  }
  const izin = await SAF.requestDirectoryPermissionsAsync();
  if (!izin.granted) return false;
  await AsyncStorage.setItem(KUNCI_FOLDER_CADANGAN, izin.directoryUri);
  await tulis(izin.directoryUri);
  return true;
}

/** Simpan JSON: ke folder sendiri di HP, jatuh ke bagikan bila ditolak.
 *  `tersimpan` true hanya bila berkas benar-benar tertulis ke folder.
 *  Jalur bagikan tidak bisa memastikan pengguna menyelesaikan atau
 *  membatalkan lembar bagikan, jadi cadangan terakhir TIDAK dicatat
 *  dari jalur itu. */
export async function simpanJsonCadangan(): Promise<{ nama: string; tersimpan: boolean }> {
  const data = await kumpulkanCadangan();
  const nama = namaFileJson();
  const isi = JSON.stringify(data, null, 2);
  const keFolder = await tulisKeFolderSendiri(nama, isi, 'application/json').catch(() => false);
  if (!keFolder) {
    await bagikanFile(nama, isi, 'application/json', 'Simpan cadangan JSON');
    return { nama, tersimpan: false };
  }
  await catatBackupTerakhir();
  return { nama, tersimpan: true };
}

/** Ekspor Excel (CSV): baris transaksi pengecer, kolom persis web. */
export async function eksporCsvCadangan(): Promise<string> {
  await pastikanAdminCadangan();
  const [trx, barang, pengirim, diluar, pembayaran] = await Promise.all([
    ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1500, { segar: true }),
    ambilTabel<BarangMasuk>('barang_masuk', 800, { segar: true }),
    ambilTabel<Pengirim>('pengirim', 400, { segar: true }),
    ambilTabel<Diluar>('diluar', 500, { segar: true }),
    ambilTabel<Pembayaran>('pembayaran', 1500, { segar: true }),
  ]);
  const alok = buatAlokasi(pembayaran, trx, diluar);
  const barangById = new Map(barang.map((b) => [b.id, b]));
  const pengirimById = new Map(pengirim.map((p) => [p.id, p]));
  const esc = selCsv;
  const head = ['Tanggal', 'Pengirim', 'Barang', 'Jenis', 'Pengecer', 'Qty', 'Harga', 'Total', 'Jumlah Bayar', 'Status', 'Tanggal Bayar'];
  // Kolom Tanggal = tanggal barang seperti ekspor web; `hari` transaksi
  // di aplikasi adalah tanggal ambil (hanya untuk Bon/Cetak Bon).
  const hariTrx = (t: TransaksiPengecer) => (t.barang_masuk_id ? barangById.get(t.barang_masuk_id)?.hari : undefined) || t.hari || '';
  const urut = [...trx].sort((a, b) => hariTrx(a).localeCompare(hariTrx(b)));
  const rows = urut.map((t) => {
    const b = t.barang_masuk_id ? barangById.get(t.barang_masuk_id) : undefined;
    const a = alok.trx.get(t.id);
    return [
      hariTrx(t), b?.pengirim_id ? (pengirimById.get(b.pengirim_id)?.nama || '') : '', b?.nama || '',
      String(t.jenis || '').startsWith('Lapak') ? 'Lapak' : 'Pengecer', t.pengecer || '',
      t.qty ?? '', t.harga ?? '', t.total ?? '',
      a && a.jumlah > 0 ? a.jumlah : '', statusTrx(t, alok), a?.tgl || '',
    ];
  });
  const csv = '\uFEFF' + [head, ...rows].map((r) => r.map(esc).join(';')).join('\r\n');
  const nama = namaFileCsv();
  await bagikanFile(nama, csv, 'text/csv', 'Ekspor Excel (CSV)');
  return nama;
}

export async function bacaTeksFile(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 });
}

export interface RingkasanCadangan { total: number; perTabel: Array<{ tabel: string; jumlah: number }>; exportedAt: string | null; }

/** Periksa ketat format file cadangan aplikasi ini (siapkanCadangan versi aplikasi). */
export function validasiCadangan(teks: string): { data: CadanganAts; ringkasan: RingkasanCadangan } {
  if (teks.length > 50_000_000) throw new Error('File cadangan terlalu besar. Pemulihan dibatalkan untuk melindungi data.');
  let d: any;
  try { d = JSON.parse(teks); } catch { throw new Error('File bukan JSON yang valid.'); }
  // Struktur ketat: tabel/kolom asing, tipe nilai salah, id dobel,
  // dan tabel hilang semuanya ditolak sebelum restore menulis apa pun.
  periksaStrukturCadangan(d, FORMAT_CADANGAN);
  const perTabel = TABEL_ATS.map((t) => ({ tabel: t, jumlah: (d.tabel[t] as unknown[]).length }));
  const total = perTabel.reduce((a, x) => a + x.jumlah, 0);
  const exportedAt = typeof d.exportedAt === 'string' && d.exportedAt ? d.exportedAt : null;
  return { data: d as CadanganAts, ringkasan: { total, perTabel, exportedAt } };
}

export function teksRingkasan(r: RingkasanCadangan): string {
  return r.perTabel.map((x) => `${x.tabel}: ${x.jumlah}`).join('\n');
}

// Urutan tulis aman terhadap relasi antar tabel (induk sebelum anak).
const URUTAN_TULIS = [
  'pengirim', 'uang_makan_anak', 'barang_masuk', 'transaksi_pengecer', 'diluar',
  'pembayaran', 'setoran_pengirim', 'pecahan_nota', 'uang_makan_bayar',
  'uang_makan_absen', 'pembayaran_rincian', 'riwayat',
] as const;

/**
 * Terapkan cadangan ke Supabase: upsert semua baris per id (pola tulis web),
 * lalu baris aktif yang tidak ada di cadangan ditandai dihapus (soft-delete).
 * Mengembalikan jumlah baris yang ditulis.
 */
async function terapkanCadangan(data: CadanganAts): Promise<number> {
  await pastikanAdminCadangan();
  // Periksa kelengkapan SEBELUM menulis apa pun (validasiCadangan sudah
  // melakukannya; penjaga ini untuk pemanggil langsung).
  for (const t of URUTAN_TULIS) {
    if (!Array.isArray(data.tabel[t])) throw new Error(`Cadangan tidak utuh: bagian "${t}" tidak ada. Pemulihan dibatalkan untuk melindungi data.`);
  }
  let ditulis = 0;
  let tahap = '';
  try {
    // Upsert SEMUA tabel dulu, baru soft-delete baris ekstra: gagal di
    // tengah tidak mengosongkan tabel yang belum sempat ditulis.
    for (const t of URUTAN_TULIS) {
      const rows = data.tabel[t];
      tahap = `menulis tabel "${t}"`;
      for (let i = 0; i < rows.length; i += 200) {
        const potong = rows.slice(i, i + 200);
        const { error } = await supabase.from(t).upsert(potong as any, { onConflict: 'id' });
        if (error) throw new Error(`${t}: ${error.message}`);
        ditulis += potong.length;
      }
    }
    for (const t of URUTAN_TULIS) {
      const rows = data.tabel[t];
      tahap = `mengosongkan baris ekstra tabel "${t}"`;
      const idCadangan = new Set(rows.map((r) => String((r as any).id)));
      const sekarang = await ambilSemuaBaris(t, 'id,dihapus');
      const ekstra = sekarang.filter((r) => !idCadangan.has(String(r.id)) && r.dihapus !== true).map((r) => String(r.id));
      for (let i = 0; i < ekstra.length; i += 200) {
        const { error } = await supabase.from(t).update({ dihapus: true }).in('id', ekstra.slice(i, i + 200));
        if (error) throw new Error(`${t}: ${error.message}`);
      }
    }
    return ditulis;
  } catch (e: any) {
    // Pemulihan tidak atomik: sebagian tabel mungkin sudah tertimpa.
    // Katakan apa adanya agar tidak dikira data masih utuh seperti semula.
    throw new Error(
      `Pemulihan berhenti SEBAGIAN saat ${tahap}: ${e?.message ?? 'Terjadi kesalahan.'} `
      + `${ditulis} baris sudah ditulis sebelum gagal, jadi data sekarang campuran lama dan cadangan. `
      + 'Periksa koneksi lalu ulangi pemulihan dari cadangan yang sama sampai selesai.',
    );
  } finally {
    // Berhasil maupun gagal sebagian, data sudah berubah: cache lama
    // tidak boleh tampil lagi.
    invalidateCache();
  }
}

/**
 * Pulihkan dengan jaring pengaman: keadaan sekarang dicadangkan dulu
 * di memori; bila penerapan gagal sebagian, keadaan semula diterapkan
 * lagi (rollback) agar data tidak tertinggal campuran lama/cadangan.
 * Checksum cadangan baru diverifikasi sebelum satu baris pun ditulis.
 */
let pemulihanBerjalan = false;
export async function pulihkanCadangan(data: CadanganAts): Promise<number> {
  if (pemulihanBerjalan) throw new Error('Pemulihan lain sedang berjalan. Tunggu sampai selesai.');
  pemulihanBerjalan = true;
  try {
    return await pulihkanCadanganDalam(data);
  } finally {
    pemulihanBerjalan = false;
  }
}

async function pulihkanCadanganDalam(data: CadanganAts): Promise<number> {
  await pastikanAdminCadangan();
  periksaStrukturCadangan(data, FORMAT_CADANGAN);
  await verifikasiChecksumCadangan(data);
  const semula = await kumpulkanCadangan();
  try {
    return await terapkanCadangan(data);
  } catch (e: any) {
    try {
      await terapkanCadangan(semula);
    } catch (e2: any) {
      throw new Error(
        `${e?.message ?? 'Pemulihan gagal.'} Pengembalian ke keadaan semula JUGA gagal: ${e2?.message ?? 'kesalahan tidak dikenal'} `
        + 'Data bisa campuran; jangan pakai aplikasi dulu, periksa koneksi lalu ulangi pemulihan dari cadangan yang sama.',
      );
    }
    throw new Error(`${e?.message ?? 'Pemulihan gagal.'} Data sudah dikembalikan ke keadaan sebelum pemulihan.`);
  }
}
