-- ATS-TSURAYYA: simpan/hapus grup pembayaran atomik.
-- Disetujui Jamalul 22 Des 2026. Jalankan sekali di Supabase SQL Editor.
-- Satu panggilan = satu transaksi Postgres: baris baru + rincian +
-- hapus lunak grup lama semuanya jadi, atau semuanya batal.
-- Hanya admin (email sama dengan src/lib/peran.ts); anon/public ditolak.

create or replace function public.ats_admin_pembayaran()
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'jamalullaily@gmail.com' then
    raise exception 'Hanya admin yang boleh mengubah pembayaran'
      using errcode = '42501';
  end if;
end;
$$;

create or replace function public.ats_hapus_grup_pembayaran(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_bayar integer;
  v_rincian integer;
begin
  perform public.ats_admin_pembayaran();
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_ids, '{}'::uuid[])) as x;
  if v_ids is null or cardinality(v_ids) = 0 then
    raise exception 'Tidak ada pembayaran yang dihapus' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 100 then
    raise exception 'Terlalu banyak baris pembayaran' using errcode = '22023';
  end if;

  update public.pembayaran_rincian
     set dihapus = true
   where pembayaran_id = any (v_ids) and coalesce(dihapus, false) = false;
  get diagnostics v_rincian = row_count;

  update public.pembayaran
     set dihapus = true
   where id = any (v_ids) and coalesce(dihapus, false) = false;
  get diagnostics v_bayar = row_count;

  return jsonb_build_object('ok', true, 'pembayaran', v_bayar, 'rincian', v_rincian);
end;
$$;

create or replace function public.ats_simpan_grup_pembayaran(
  p_baris jsonb,
  p_rincian jsonb default '[]'::jsonb,
  p_hapus_ids uuid[] default '{}'::uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hapus uuid[];
  v_jumlah_baris integer;
  v_jumlah_rincian integer;
  v_sudah_ada integer;
  v_grup_count integer;
begin
  perform public.ats_admin_pembayaran();

  if jsonb_typeof(coalesce(p_baris, 'null'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_rincian, '[]'::jsonb)) <> 'array' then
    raise exception 'Bentuk data pembayaran tidak valid' using errcode = '22023';
  end if;
  v_jumlah_baris := jsonb_array_length(p_baris);
  v_jumlah_rincian := jsonb_array_length(coalesce(p_rincian, '[]'::jsonb));
  if v_jumlah_baris < 1 or v_jumlah_baris > 100 or v_jumlah_rincian > 500 then
    raise exception 'Jumlah baris pembayaran tidak valid' using errcode = '22023';
  end if;

  select array_agg(distinct x) into v_hapus
    from unnest(coalesce(p_hapus_ids, '{}'::uuid[])) as x;
  v_hapus := coalesce(v_hapus, '{}'::uuid[]);
  if cardinality(v_hapus) > 100 then
    raise exception 'Terlalu banyak baris pembayaran lama' using errcode = '22023';
  end if;

  -- Validasi bentuk baris sebelum menulis apa pun.
  if exists (
    select 1
      from jsonb_populate_recordset(null::public.pembayaran, p_baris) b
     where b.id is null
        or b.grup_id is null
        or coalesce(btrim(b.nama), '') = ''
        or b.tgl is null
        or b.jumlah is null
        or b.kind not in ('P', 'D')
        or b.niat not in ('TU', 'Lunas')
        or coalesce(b.dihapus, false)
  ) then
    raise exception 'Baris pembayaran tidak valid' using errcode = '22023';
  end if;

  select count(distinct b.grup_id) into v_grup_count
    from jsonb_populate_recordset(null::public.pembayaran, p_baris) b;
  if v_grup_count <> 1 then
    raise exception 'Satu simpan harus satu grup pembayaran' using errcode = '22023';
  end if;

  if (select count(*) from jsonb_populate_recordset(null::public.pembayaran, p_baris))
     <> (select count(distinct b.id) from jsonb_populate_recordset(null::public.pembayaran, p_baris) b) then
    raise exception 'Id pembayaran dobel' using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_populate_recordset(null::public.pembayaran, p_baris) b
     where b.id = any (v_hapus)
  ) then
    raise exception 'Baris baru tidak boleh ikut dihapus' using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_populate_recordset(null::public.pembayaran_rincian, coalesce(p_rincian, '[]'::jsonb)) r
     where r.pembayaran_id is null
        or r.transaksi_id is null
        or r.jenis_transaksi not in ('P', 'D')
        or coalesce(r.jumlah, 0) <= 0
        or coalesce(r.dihapus, false)
        or r.pembayaran_id not in (
             select b.id from jsonb_populate_recordset(null::public.pembayaran, p_baris) b
           )
  ) then
    raise exception 'Rincian pembayaran tidak valid' using errcode = '22023';
  end if;

  -- Idempoten untuk percobaan ulang sesudah jawaban hilang: id yang
  -- sama persis dan masih hidup dianggap sudah tersimpan, tidak
  -- ditulis dobel. Sebagian ada = keadaan tidak dikenal, batalkan.
  select count(*) into v_sudah_ada
    from public.pembayaran p
   where p.id in (select b.id from jsonb_populate_recordset(null::public.pembayaran, p_baris) b)
     and coalesce(p.dihapus, false) = false;
  if v_sudah_ada > 0 and v_sudah_ada <> v_jumlah_baris then
    raise exception 'Sebagian pembayaran sudah ada' using errcode = '23505';
  end if;

  if v_sudah_ada = 0 then
    insert into public.pembayaran
      (id, id_lama, grup_id, kind, nama, tgl, jumlah, metode, niat, potongan, target_ids, dihapus)
    select b.id, b.id_lama, b.grup_id, b.kind, b.nama, b.tgl, b.jumlah,
           b.metode, b.niat, coalesce(b.potongan, false),
           b.target_ids, false
      from jsonb_populate_recordset(null::public.pembayaran, p_baris) b;

    insert into public.pembayaran_rincian
      (pembayaran_id, transaksi_id, jenis_transaksi, jumlah, dihapus)
    select r.pembayaran_id, r.transaksi_id, r.jenis_transaksi, r.jumlah, false
      from jsonb_populate_recordset(null::public.pembayaran_rincian, coalesce(p_rincian, '[]'::jsonb)) r;
  end if;

  if cardinality(v_hapus) > 0 then
    update public.pembayaran_rincian
       set dihapus = true
     where pembayaran_id = any (v_hapus) and coalesce(dihapus, false) = false;
    update public.pembayaran
       set dihapus = true
     where id = any (v_hapus) and coalesce(dihapus, false) = false;
  end if;

  return jsonb_build_object(
    'ok', true,
    'pembayaran', v_jumlah_baris,
    'rincian', v_jumlah_rincian,
    'sudah_ada', v_sudah_ada > 0
  );
end;
$$;

revoke all on function public.ats_admin_pembayaran() from public, anon, authenticated;
revoke all on function public.ats_hapus_grup_pembayaran(uuid[]) from public, anon;
revoke all on function public.ats_simpan_grup_pembayaran(jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.ats_hapus_grup_pembayaran(uuid[]) to authenticated;
grant execute on function public.ats_simpan_grup_pembayaran(jsonb, jsonb, uuid[]) to authenticated;
