// Kolom di bawah ini disimpulkan dari supabase-data.js, supabase-state.js, dan
// supabase-write.js di repo web (baca: bentukState & pemetaanSupabase).
// Semua tabel punya: id (uuid), id_lama (string angka), dihapus (boolean soft-delete),
// dibuat_pada (timestamp, dipakai untuk order di supabase-data.js).

export interface Pengirim {
  id: string; id_lama?: string | null; hari?: string | null;
  nama?: string | null; jenis?: string | null; ongkos?: number | null; dihapus?: boolean | null;
}
export interface BarangMasuk {
  id: string; id_lama?: string | null; pengirim_id?: string | null; hari?: string | null;
  nama?: string | null; dus?: number | null; qty?: number | null; modal?: number | null; modal_awal?: number | null; dihapus?: boolean | null;
}
export interface TransaksiPengecer {
  id: string; id_lama?: string | null; barang_masuk_id?: string | null; hari?: string | null;
  jenis?: string | null; pengecer?: string | null; qty?: number | null;
  harga?: number | null; total?: number | null; dihapus?: boolean | null;
}
export interface Diluar {
  id: string; id_lama?: string | null; hari?: string | null; nama?: string | null;
  mode?: string | null; nominal?: number | null;
  // Item rincian di web memakai kolom `berat` (kg) — lihat rincian()/totalD() di index.html.
  items?: Array<{ nama?: string; berat?: number; qty?: number; harga?: number; total?: number }> | null;
  dihapus?: boolean | null;
}
export interface PembayaranRincian {
  id: string; id_lama?: string | null; pembayaran_id?: string | null;
  transaksi_id?: string | null; jenis_transaksi?: string | null; // 'P' pengecer | 'D' diluar | 'L' lapak
  jumlah?: number | null; dihapus?: boolean | null;
}
export interface Pembayaran {
  id: string; id_lama?: string | null; grup_id?: string | null; kind?: string | null;
  nama?: string | null; tgl?: string | null; jumlah?: number | null; metode?: string | null;
  niat?: string | null; // 'Lunas' | 'TU'
  potongan?: boolean | null; target_ids?: string[] | null; dihapus?: boolean | null;
}
export interface SetoranPengirim {
  id: string; id_lama?: string | null; pengirim_id?: string | null; hari?: string | null;
  tanggal?: string | null; jumlah?: number | null; metode?: string | null;
  niat?: string | null; potongan?: boolean | null; tanggal_tagihan?: string[] | null; dihapus?: boolean | null;
}
export interface PecahanNota {
  id: string; barang_masuk_id?: string | null; urutan?: number | null;
  qty?: number | null; modal?: number | null; dihapus?: boolean | null;
}
export interface UangMakanAnak { id: string; id_lama?: string | null; nama?: string | null; dihapus?: boolean | null; }
export interface UangMakanBayar {
  id: string; id_lama?: string | null; anak_id?: string | null;
  tanggal?: string | null; jumlah?: number | null; dihapus?: boolean | null;
}
export interface UangMakanAbsen {
  id: string; id_lama?: string | null; anak_id?: string | null;
  hari?: string | null; tidak_hadir?: boolean | null; dihapus?: boolean | null;
}
export interface BonItem { deskripsi: string; qty: number; harga: number; }
