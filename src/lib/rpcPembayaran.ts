import { supabase } from './supabase';

/**
 * Simpan/hapus grup pembayaran lewat RPC atomik Supabase
 * (supabase/rpc-pembayaran-atomik.sql, disetujui Jamalul 22 Des 2026):
 * baris baru + rincian + hapus grup lama satu transaksi server.
 *
 * Fallback ke jalur batch lama HANYA bila server menjawab tegas
 * fungsinya belum ada (RPC belum diterapkan). Error lain — termasuk
 * koneksi putus yang hasilnya tidak diketahui — tidak di-fallback,
 * agar simpan tidak dobel.
 */
export function rpcBelumAda(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883') return true;
  return /could not find the function|function .* does not exist/i.test(error.message ?? '');
}

type Hasil = { ok: boolean; belumAda?: boolean };

export async function rpcSimpanGrupPembayaran(
  baris: Array<Record<string, unknown>>,
  rincian: Array<Record<string, unknown>>,
  hapusIds: string[],
): Promise<Hasil> {
  const { error } = await supabase.rpc('ats_simpan_grup_pembayaran', {
    p_baris: baris,
    p_rincian: rincian,
    p_hapus_ids: hapusIds,
  });
  if (!error) return { ok: true };
  if (rpcBelumAda(error)) return { ok: false, belumAda: true };
  throw new Error(error.message);
}

export async function rpcHapusGrupPembayaran(ids: string[]): Promise<Hasil> {
  const { error } = await supabase.rpc('ats_hapus_grup_pembayaran', { p_ids: ids });
  if (!error) return { ok: true };
  if (rpcBelumAda(error)) return { ok: false, belumAda: true };
  throw new Error(error.message);
}
