import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ambilTabel, invalidateCache, supabase, TABEL_ATS } from './supabase';
import { buatAlokasi, statusTrx } from './hitung';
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
//    BOM UTF-8, CRLF, nama file tsurayya-data-DDMMYYYY.csv).
// ============================================================================

export const FORMAT_CADANGAN = 'ats-tsurayya-backup';
const KUNCI_BACKUP_TERAKHIR = 'ats_meta_last_backup';
const KUNCI_FOLDER_CADANGAN = 'ats_folder_cadangan_uri';

export interface CadanganAts {
  app: 'ATS-TSURAYYA';
  format: typeof FORMAT_CADANGAN;
  versi: 1;
  exportedAt: string;
  tabel: Record<string, Array<Record<string, unknown>>>;
}

const p2 = (n: number) => String(n).padStart(2, '0');
export const namaFileJson = (d = new Date()) => `tsurayya-${p2(d.getDate())}${p2(d.getMonth() + 1)}${d.getFullYear()}.json`;
export const namaFileCsv = (d = new Date()) => `tsurayya-data-${p2(d.getDate())}${p2(d.getMonth() + 1)}${d.getFullYear()}.csv`;

/** Ambil SEMUA baris satu tabel (tanpa filter dihapus), per halaman 1000. */
async function ambilSemuaBaris(tabel: string, kolom = '*'): Promise<Array<Record<string, any>>> {
  const hasil: Array<Record<string, any>> = [];
  const per = 1000;
  for (let dari = 0; ; dari += per) {
    const { data, error } = await supabase
      .from(tabel)
      .select(kolom)
      .order('id', { ascending: true })
      .range(dari, dari + per - 1);
    if (error) throw new Error(`${tabel}: ${error.message}`);
    hasil.push(...((data ?? []) as Array<Record<string, any>>));
    if (!data || data.length < per) break;
  }
  return hasil;
}

export async function kumpulkanCadangan(): Promise<CadanganAts> {
  const tabel: CadanganAts['tabel'] = {};
  for (const t of TABEL_ATS) tabel[t] = await ambilSemuaBaris(t);
  return { app: 'ATS-TSURAYYA', format: FORMAT_CADANGAN, versi: 1, exportedAt: new Date().toISOString(), tabel };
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
  if (!(await Sharing.isAvailableAsync())) throw new Error('Berbagi file tidak tersedia di perangkat ini.');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle, UTI: mimeType === 'application/json' ? 'public.json' : 'public.comma-separated-values-text' });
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
    catch { folder = null; await AsyncStorage.removeItem(KUNCI_FOLDER_CADANGAN); }
  }
  const izin = await SAF.requestDirectoryPermissionsAsync();
  if (!izin.granted) return false;
  await AsyncStorage.setItem(KUNCI_FOLDER_CADANGAN, izin.directoryUri);
  await tulis(izin.directoryUri);
  return true;
}

/** Simpan JSON: ke folder sendiri di HP, jatuh ke bagikan bila ditolak. */
export async function simpanJsonCadangan(): Promise<string> {
  const data = await kumpulkanCadangan();
  const nama = namaFileJson();
  const isi = JSON.stringify(data, null, 2);
  const keFolder = await tulisKeFolderSendiri(nama, isi, 'application/json').catch(() => false);
  if (!keFolder) await bagikanFile(nama, isi, 'application/json', 'Simpan cadangan JSON');
  await catatBackupTerakhir();
  return nama;
}

/** Ekspor Excel (CSV): baris transaksi pengecer, kolom persis web. */
export async function eksporCsvCadangan(): Promise<string> {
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
  const esc = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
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

export interface RingkasanCadangan { total: number; perTabel: Array<{ tabel: string; jumlah: number }>; }

/** Periksa ketat format file cadangan aplikasi ini (siapkanCadangan versi aplikasi). */
export function validasiCadangan(teks: string): { data: CadanganAts; ringkasan: RingkasanCadangan } {
  let d: any;
  try { d = JSON.parse(teks); } catch { throw new Error('File bukan JSON yang valid.'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('File bukan objek cadangan yang valid.');
  if (d.format !== FORMAT_CADANGAN || d.versi !== 1 || !d.tabel || typeof d.tabel !== 'object') {
    throw new Error('Format cadangan tidak dikenali. Hanya file hasil "Simpan JSON" aplikasi ini yang bisa dipulihkan.');
  }
  const perTabel: RingkasanCadangan['perTabel'] = [];
  let total = 0;
  for (const t of TABEL_ATS) {
    const rows = d.tabel[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new Error(`Bagian "${t}" pada cadangan tidak valid.`);
    if (rows.length) perTabel.push({ tabel: t, jumlah: rows.length });
    total += rows.length;
  }
  // Sama seperti web: cadangan kosong ditolak untuk melindungi data.
  if (total === 0) throw new Error('Cadangan tampak kosong. Pemulihan dibatalkan untuk melindungi data.');
  for (const rows of Object.values(d.tabel) as Array<Array<Record<string, unknown>>>) {
    if (Array.isArray(rows)) for (const r of rows) {
      if (!r || typeof r !== 'object' || typeof (r as any).id !== 'string') throw new Error('Ada baris cadangan tanpa id yang valid.');
    }
  }
  return { data: d as CadanganAts, ringkasan: { total, perTabel } };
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
export async function pulihkanCadangan(data: CadanganAts): Promise<number> {
  let ditulis = 0;
  for (const t of URUTAN_TULIS) {
    const rows = data.tabel[t];
    if (!rows || !rows.length) continue;
    for (let i = 0; i < rows.length; i += 200) {
      const potong = rows.slice(i, i + 200);
      const { error } = await supabase.from(t).upsert(potong as any, { onConflict: 'id' });
      if (error) throw new Error(`${t}: ${error.message}`);
      ditulis += potong.length;
    }
    // Soft-delete baris yang tidak ada di cadangan agar hasil pulih sama
    // dengan isi cadangan (mengikuti web yang mengganti seluruh data).
    const idCadangan = new Set(rows.map((r) => String((r as any).id)));
    const sekarang = await ambilSemuaBaris(t, 'id,dihapus');
    const ekstra = sekarang.filter((r) => !idCadangan.has(String(r.id)) && r.dihapus !== true).map((r) => String(r.id));
    for (let i = 0; i < ekstra.length; i += 200) {
      const { error } = await supabase.from(t).update({ dihapus: true }).in('id', ekstra.slice(i, i + 200));
      if (error) throw new Error(`${t}: ${error.message}`);
    }
  }
  // Seluruh data baru saja diganti: cache lama tidak boleh tampil lagi.
  invalidateCache();
  return ditulis;
}
