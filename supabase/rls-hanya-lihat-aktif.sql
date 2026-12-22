-- ATS-TSURAYYA — batasi akun hanya-lihat (22 Des 2026)
-- Jalankan SEKALI di Supabase Dashboard → SQL Editor.
--
-- Sebelumnya policy SELECT `using (true)`: akun hanya-lihat bisa
-- mengambil SEMUA baris lewat API langsung, termasuk baris terhapus
-- lunak (dihapus=true) dan riwayat, melewati kunci ekspor aplikasi.
--
-- Sesudah skrip ini:
-- - Admin (jamalullaily@gmail.com) tetap membaca semua baris,
--   termasuk terhapus (backup/restore tidak berubah).
-- - Akun login lain hanya membaca baris aktif (dihapus is false),
--   persis yang diminta aplikasi & web (.eq('dihapus', false)).
--   Baris aktif memang tetap terbaca penuh: aplikasi menghitung
--   Laba/Bon lokal dari seluruh data aktif, jadi itu inheren desain.
-- - Anon tidak punya grant tabel sama sekali.
-- Policy tulis (insert/update/delete khusus admin) tidak disentuh.
-- JANGAN tambah FORCE ROW LEVEL SECURITY: RPC pembayaran
-- security definer akan ikut kena dan simpan pembayaran patah.

begin;
do $$
declare
  t text;
  p record;
  tabel text[] := array[
    'pengirim','barang_masuk','transaksi_pengecer','diluar',
    'pembayaran','pembayaran_rincian','setoran_pengirim',
    'pecahan_nota','uang_makan_anak','uang_makan_bayar',
    'uang_makan_absen','riwayat'
  ];
begin
  foreach t in array tabel loop
    execute format('alter table public.%I enable row level security', t);
    -- Buang semua policy SELECT lama apa pun namanya agar tidak ada
    -- policy permisif sisa yang meng-OR-kan akses.
    for p in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = t and cmd = 'SELECT'
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format(
      'create policy ats_lihat on public.%I for select to authenticated '
      'using (lower(coalesce(auth.jwt() ->> ''email'', '''')) = ''jamalullaily@gmail.com'' '
      'or dihapus is false)', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;
commit;

-- Cek sesudah jalan (read-only):
-- select tablename, policyname, cmd, roles, qual from pg_policies
-- where schemaname='public' order by tablename, cmd;
-- Uji: akun hanya-lihat GET /rest/v1/pembayaran?dihapus=eq.true = [];
-- tanpa login ditolak; admin backup JSON tetap berisi baris terhapus.
