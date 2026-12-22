-- ATS-TSURAYYA: pulihkan cadangan atomik (restore satu transaksi).
-- Jalankan sekali di Supabase SQL Editor (parent/browser, bukan dari
-- aplikasi). Satu panggilan RPC = satu transaksi Postgres: upsert
-- 12 tabel + soft-delete baris ekstra semuanya jadi, atau semuanya
-- batal dan data lama utuh. Tidak ada restore sebagian lagi.
-- Hanya admin (email sama dengan src/lib/peran.ts); anon/public
-- ditolak. Klien (src/lib/cadangan.ts) TIDAK jatuh diam-diam ke
-- restore lama bila fungsi ini belum terpasang: pemulihan ditolak
-- dengan pesan jelas dan data tidak diubah.
--
-- Catatan kolom: pembayaran_rincian dan pecahan_nota tidak punya
-- id_lama, jadi kolom itu tidak ditulis untuk dua tabel tersebut
-- (kunci id_lama di cadangan lama untuk keduanya ditolak di sini;
-- klien membuangnya dari payload sebelum mengirim).
-- Kolom di luar allowlist per tabel ditolak, bukan diabaikan.

create or replace function public.ats_pulihkan_cadangan(p_tabel jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
set statement_timeout = '180s'
set lock_timeout = '30s'
as $$
declare
  -- Allowlist kolom per tabel, sama dengan KOLOM di
  -- src/lib/keamananData.ts (minus id_lama dua tabel di atas).
  v_izin constant jsonb := '    {
      "pengirim": [
        "id",
        "id_lama",
        "hari",
        "nama",
        "jenis",
        "ongkos",
        "dihapus",
        "dibuat_pada"
      ],
      "uang_makan_anak": [
        "id",
        "id_lama",
        "nama",
        "dihapus",
        "dibuat_pada"
      ],
      "barang_masuk": [
        "id",
        "id_lama",
        "pengirim_id",
        "hari",
        "nama",
        "dus",
        "qty",
        "modal",
        "modal_awal",
        "dihapus",
        "dibuat_pada"
      ],
      "transaksi_pengecer": [
        "id",
        "id_lama",
        "barang_masuk_id",
        "hari",
        "jenis",
        "pengecer",
        "qty",
        "harga",
        "total",
        "dihapus",
        "dibuat_pada"
      ],
      "diluar": [
        "id",
        "id_lama",
        "hari",
        "nama",
        "mode",
        "nominal",
        "items",
        "dihapus",
        "dibuat_pada"
      ],
      "pembayaran": [
        "id",
        "id_lama",
        "grup_id",
        "kind",
        "nama",
        "tgl",
        "jumlah",
        "metode",
        "niat",
        "potongan",
        "target_ids",
        "dihapus",
        "dibuat_pada"
      ],
      "setoran_pengirim": [
        "id",
        "id_lama",
        "pengirim_id",
        "hari",
        "tanggal",
        "jumlah",
        "metode",
        "niat",
        "potongan",
        "tanggal_tagihan",
        "dihapus",
        "dibuat_pada"
      ],
      "pecahan_nota": [
        "id",
        "barang_masuk_id",
        "urutan",
        "qty",
        "modal",
        "dihapus",
        "dibuat_pada"
      ],
      "uang_makan_bayar": [
        "id",
        "id_lama",
        "anak_id",
        "tanggal",
        "jumlah",
        "dihapus",
        "dibuat_pada"
      ],
      "uang_makan_absen": [
        "id",
        "id_lama",
        "anak_id",
        "hari",
        "tidak_hadir",
        "dihapus",
        "dibuat_pada"
      ],
      "pembayaran_rincian": [
        "id",
        "pembayaran_id",
        "transaksi_id",
        "jenis_transaksi",
        "jumlah",
        "dihapus",
        "dibuat_pada"
      ],
      "riwayat": [
        "id",
        "id_lama",
        "waktu",
        "nama",
        "teks",
        "dihapus",
        "dibuat_pada"
      ]
    }'::jsonb;
  v_tabel text;
  v_rows jsonb;
  v_total integer := 0;
  v_ekstra integer := 0;
  v_n integer;
  v_asing text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'jamalullaily@gmail.com' then
    raise exception 'Hanya admin yang boleh memulihkan cadangan'
      using errcode = '42501';
  end if;

  -- Satu restore pada satu waktu, juga terhadap restore dari
  -- perangkat/sesi admin lain. Kunci lepas sendiri di akhir
  -- transaksi (commit maupun rollback).
  perform pg_advisory_xact_lock(hashtext('ats_pulihkan_cadangan'));

  -- ---- Validasi bentuk sebelum menulis satu baris pun ----
  if p_tabel is null or jsonb_typeof(p_tabel) <> 'object' then
    raise exception 'Bentuk cadangan tidak valid' using errcode = '22023';
  end if;

  select string_agg(k, ', ') into v_asing
    from jsonb_object_keys(p_tabel) k
   where not (v_izin ? k);
  if v_asing is not null then
    raise exception 'Cadangan berisi tabel asing: %', v_asing
      using errcode = '22023';
  end if;

  select string_agg(k, ', ') into v_asing
    from jsonb_object_keys(v_izin) k
   where not (p_tabel ? k);
  if v_asing is not null then
    raise exception 'Cadangan tidak utuh, bagian hilang: %', v_asing
      using errcode = '22023';
  end if;

  for v_tabel in select jsonb_object_keys(v_izin) loop
    v_rows := p_tabel -> v_tabel;
    if jsonb_typeof(v_rows) <> 'array' then
      raise exception 'Bagian "%" pada cadangan tidak valid', v_tabel
        using errcode = '22023';
    end if;
    v_total := v_total + jsonb_array_length(v_rows);
    if v_total > 200000 then
      raise exception 'Cadangan terlalu besar' using errcode = '22023';
    end if;

    if exists (
      select 1 from jsonb_array_elements(v_rows) r
       where jsonb_typeof(r) <> 'object'
    ) then
      raise exception 'Ada baris "%" pada cadangan yang tidak valid', v_tabel
        using errcode = '22023';
    end if;

    select string_agg(distinct k, ', ') into v_asing
      from jsonb_array_elements(v_rows) r,
           jsonb_object_keys(r) k
     where not ((v_izin -> v_tabel) ? k);
    if v_asing is not null then
      raise exception 'Cadangan berisi kolom asing pada "%": %', v_tabel, v_asing
        using errcode = '22023';
    end if;

    -- id wajib uuid sah dan unik per tabel (huruf besar/kecil
    -- dianggap sama, sama seperti uuid-nya).
    if exists (
      select 1 from jsonb_array_elements(v_rows) r
       where coalesce(r ->> 'id', '') !~
         '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    ) then
      raise exception 'Ada baris "%" pada cadangan tanpa id yang valid', v_tabel
        using errcode = '22023';
    end if;
    if (select count(*) from jsonb_array_elements(v_rows) r)
       <> (select count(distinct lower(r ->> 'id'))
             from jsonb_array_elements(v_rows) r) then
      raise exception 'Ada id dobel pada bagian "%" cadangan', v_tabel
        using errcode = '22023';
    end if;
  end loop;

  if v_total = 0 then
    raise exception 'Cadangan tampak kosong' using errcode = '22023';
  end if;

  -- ---- Upsert semua tabel (induk sebelum anak), kolom eksplisit ----
  -- Tipe nilai dipaksa kolom tabelnya lewat jsonb_populate_recordset:
  -- nilai bertipe salah menggagalkan seluruh transaksi, bukan
  -- menulis sebagian. dibuat_pada kosong tidak menimpa yang lama.
  insert into public.pengirim
    (id, id_lama, hari, nama, jenis, ongkos, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.hari, b.nama, b.jenis, b.ongkos, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.pengirim, p_tabel -> 'pengirim') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    hari = excluded.hari,
    nama = excluded.nama,
    jenis = excluded.jenis,
    ongkos = excluded.ongkos,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, pengirim.dibuat_pada);
  insert into public.uang_makan_anak
    (id, id_lama, nama, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.nama, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.uang_makan_anak, p_tabel -> 'uang_makan_anak') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    nama = excluded.nama,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, uang_makan_anak.dibuat_pada);
  insert into public.barang_masuk
    (id, id_lama, pengirim_id, hari, nama, dus, qty, modal, modal_awal, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.pengirim_id, b.hari, b.nama, b.dus, b.qty, b.modal, b.modal_awal, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.barang_masuk, p_tabel -> 'barang_masuk') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    pengirim_id = excluded.pengirim_id,
    hari = excluded.hari,
    nama = excluded.nama,
    dus = excluded.dus,
    qty = excluded.qty,
    modal = excluded.modal,
    modal_awal = excluded.modal_awal,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, barang_masuk.dibuat_pada);
  insert into public.transaksi_pengecer
    (id, id_lama, barang_masuk_id, hari, jenis, pengecer, qty, harga, total, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.barang_masuk_id, b.hari, b.jenis, b.pengecer, b.qty, b.harga, b.total, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.transaksi_pengecer, p_tabel -> 'transaksi_pengecer') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    barang_masuk_id = excluded.barang_masuk_id,
    hari = excluded.hari,
    jenis = excluded.jenis,
    pengecer = excluded.pengecer,
    qty = excluded.qty,
    harga = excluded.harga,
    total = excluded.total,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, transaksi_pengecer.dibuat_pada);
  insert into public.diluar
    (id, id_lama, hari, nama, mode, nominal, items, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.hari, b.nama, b.mode, b.nominal, b.items, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.diluar, p_tabel -> 'diluar') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    hari = excluded.hari,
    nama = excluded.nama,
    mode = excluded.mode,
    nominal = excluded.nominal,
    items = excluded.items,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, diluar.dibuat_pada);
  insert into public.pembayaran
    (id, id_lama, grup_id, kind, nama, tgl, jumlah, metode, niat, potongan, target_ids, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.grup_id, b.kind, b.nama, b.tgl, b.jumlah, b.metode, b.niat, coalesce(b.potongan, false), b.target_ids, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.pembayaran, p_tabel -> 'pembayaran') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    grup_id = excluded.grup_id,
    kind = excluded.kind,
    nama = excluded.nama,
    tgl = excluded.tgl,
    jumlah = excluded.jumlah,
    metode = excluded.metode,
    niat = excluded.niat,
    potongan = excluded.potongan,
    target_ids = excluded.target_ids,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, pembayaran.dibuat_pada);
  insert into public.setoran_pengirim
    (id, id_lama, pengirim_id, hari, tanggal, jumlah, metode, niat, potongan, tanggal_tagihan, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.pengirim_id, b.hari, b.tanggal, b.jumlah, b.metode, b.niat, coalesce(b.potongan, false), b.tanggal_tagihan, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.setoran_pengirim, p_tabel -> 'setoran_pengirim') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    pengirim_id = excluded.pengirim_id,
    hari = excluded.hari,
    tanggal = excluded.tanggal,
    jumlah = excluded.jumlah,
    metode = excluded.metode,
    niat = excluded.niat,
    potongan = excluded.potongan,
    tanggal_tagihan = excluded.tanggal_tagihan,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, setoran_pengirim.dibuat_pada);
  insert into public.pecahan_nota
    (id, barang_masuk_id, urutan, qty, modal, dihapus, dibuat_pada)
  select b.id, b.barang_masuk_id, b.urutan, b.qty, b.modal, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.pecahan_nota, p_tabel -> 'pecahan_nota') b
  on conflict (id) do update set
    barang_masuk_id = excluded.barang_masuk_id,
    urutan = excluded.urutan,
    qty = excluded.qty,
    modal = excluded.modal,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, pecahan_nota.dibuat_pada);
  insert into public.uang_makan_bayar
    (id, id_lama, anak_id, tanggal, jumlah, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.anak_id, b.tanggal, b.jumlah, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.uang_makan_bayar, p_tabel -> 'uang_makan_bayar') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    anak_id = excluded.anak_id,
    tanggal = excluded.tanggal,
    jumlah = excluded.jumlah,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, uang_makan_bayar.dibuat_pada);
  insert into public.uang_makan_absen
    (id, id_lama, anak_id, hari, tidak_hadir, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.anak_id, b.hari, coalesce(b.tidak_hadir, false), coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.uang_makan_absen, p_tabel -> 'uang_makan_absen') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    anak_id = excluded.anak_id,
    hari = excluded.hari,
    tidak_hadir = excluded.tidak_hadir,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, uang_makan_absen.dibuat_pada);
  insert into public.pembayaran_rincian
    (id, pembayaran_id, transaksi_id, jenis_transaksi, jumlah, dihapus, dibuat_pada)
  select b.id, b.pembayaran_id, b.transaksi_id, b.jenis_transaksi, b.jumlah, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.pembayaran_rincian, p_tabel -> 'pembayaran_rincian') b
  on conflict (id) do update set
    pembayaran_id = excluded.pembayaran_id,
    transaksi_id = excluded.transaksi_id,
    jenis_transaksi = excluded.jenis_transaksi,
    jumlah = excluded.jumlah,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, pembayaran_rincian.dibuat_pada);
  insert into public.riwayat
    (id, id_lama, waktu, nama, teks, dihapus, dibuat_pada)
  select b.id, b.id_lama, b.waktu, b.nama, b.teks, coalesce(b.dihapus, false), coalesce(b.dibuat_pada, now())
    from jsonb_populate_recordset(null::public.riwayat, p_tabel -> 'riwayat') b
  on conflict (id) do update set
    id_lama = excluded.id_lama,
    waktu = excluded.waktu,
    nama = excluded.nama,
    teks = excluded.teks,
    dihapus = excluded.dihapus,
    dibuat_pada = coalesce(excluded.dibuat_pada, riwayat.dibuat_pada);

  -- ---- Soft-delete baris aktif yang tidak ada di cadangan ----
  -- (anak sebelum induk; baris yang sudah terhapus tidak disentuh)
  update public.riwayat
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'riwayat') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.pembayaran_rincian
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'pembayaran_rincian') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.uang_makan_absen
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'uang_makan_absen') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.uang_makan_bayar
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'uang_makan_bayar') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.pecahan_nota
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'pecahan_nota') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.setoran_pengirim
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'setoran_pengirim') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.pembayaran
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'pembayaran') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.diluar
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'diluar') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.transaksi_pengecer
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'transaksi_pengecer') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.barang_masuk
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'barang_masuk') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.uang_makan_anak
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'uang_makan_anak') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;
  update public.pengirim
     set dihapus = true
   where coalesce(dihapus, false) = false
     and lower(id::text) not in (
           select lower(r ->> 'id')
             from jsonb_array_elements(p_tabel -> 'pengirim') r
         );
  get diagnostics v_n = row_count;
  v_ekstra := v_ekstra + v_n;

  return jsonb_build_object(
    'ok', true,
    'ditulis', v_total,
    'dihapus_ekstra', v_ekstra
  );
end;
$$;

revoke all on function public.ats_pulihkan_cadangan(jsonb) from public, anon;
grant execute on function public.ats_pulihkan_cadangan(jsonb) to authenticated;

-- Cek sesudah jalan (read-only):
-- select proname, prosecdef from pg_proc
--  where proname = 'ats_pulihkan_cadangan';
-- Uji tolak: tanpa login / akun hanya-lihat memanggil RPC ini harus
-- gagal (42501 / tidak ada grant), dan data tidak berubah.
