import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { FaIcon, PhIcon, RiIcon } from '../components/icons';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, TransaksiPengecer } from '../lib/types';
import { hitungBelumLengkap } from '../lib/belumLengkap';
import { tandaHargaBayar } from '../lib/bonKaki';
import { formatAngka, formatModalSingkat, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import {
  bayarTrx, buatAlokasi, buatLapakBayar, isLapak, rincianDiluar, sisaDiluar, sisaTrx, statusDiluar, statusTrx,
  kunciGrup, labelSuratMap, totalDiluar, warnaPengirim, type Alokasi, type HasilAlokasi,
} from '../lib/hitung';
import { AppHeader, BannerTanggal, Card, GlassCard, StateView, TabKartuDua, screenStyles } from '../components/common';
import { PenjualanCrudModal, type CrudTarget } from '../components/CrudPenjualan';
import { FotoCatatanModal } from '../components/FotoCatatan';
import { useAuth } from '../context/AuthContext';
import { pakaiTanggalBersama } from '../lib/tanggalBersama';
import { theme } from '../theme';

interface Data {
  pengirim: Pengirim[]; barang: BarangMasuk[]; trx: TransaksiPengecer[];
  diluar: Diluar[]; pecahan: PecahanNota[]; alok: HasilAlokasi;
  // id pembayaran -> metode ternormalisasi ('TF' | 'Cash'), untuk label
  // metode di kolom Jumlah Bayar (bisa campuran TF + Cash).
  metodeByPay: Map<string, string>;
  // Nilai bayar transaksi Lapak dari pembayaran_rincian jenis 'L'
  // (buatLapakBayar web): Jumlah Bayar Lapak = totalnya, supaya bisa
  // dipakai menghitung laba — permintaan Jamalul 8 Des 03:35.
  lapakBayar: Map<string, number>;
  // Baris pembayaran mentah — untuk mencari pembayaran yang diedit
  // tombol Edit Bayar (popup CRUD).
  pembayaran: Pembayaran[];
}

/** Normalisasi metode pembayaran web: 'Tf'/'TF' -> 'TF', selain itu 'Cash'. */
const normMetode = (m?: string | null) => (/^tf$/i.test(String(m || '').trim()) ? 'TF' : 'Cash');

/**
 * Label metode untuk satu baris dari rincian pembayaran yang benar-benar
 * mengalokasinya: satu metode -> 'TF' / 'Cash'; campuran -> 'TF + Cash'
 * (saran untuk Jamalul 8 Des 03:15 — dua-duanya ditampilkan, TF dulu).
 */
function labelMetode(a: Alokasi | undefined, byPay: Map<string, string>): string | null {
  if (!a || a.jumlah <= 0) return null;
  const set = new Set<string>();
  for (const r of a.rincian) { const m = byPay.get(r.payId); if (m) set.add(m); }
  if (!set.size && a.metode) set.add(normMetode(a.metode));
  if (!set.size) return null;
  return [...set].sort((x, y) => (x === 'TF' ? 0 : 1) - (y === 'TF' ? 0 : 1)).join('+');
}

/**
 * Penjualan mengikuti struktur web (view 'penjualan'):
 *  1. Kartu "Belum Bayar & TU" (bisa dibuka -> chip nama yang masih punya sisa hari itu)
 *  2. Banner amber "TANGGAL TRANSAKSI PENJUALAN:" + "Ubah Tanggal:"
 *  3. Kartu "NAVIGASI CEPAT" (chip pengirim hari itu + chip Diluar, ketuk = gulir ke kartu)
 *  4. Kartu per pengirim: header berwarna, tabel Barang Masuk, tabel Pengecer per barang
 *  5. Kartu Diluar (header amber-800) dengan tabelnya
 * Tombol tulis web tampil semua; sejak 8 Des 04:04 semuanya AKTIF
 * membuka popup CRUD (lihat CrudPenjualan.tsx).
 *
 * CAMPURAN OPSI (pilihan Jamalul 8 Des 00:42): struktur tetap setia web di
 * atas, DITAMBAH unsur Opsi 2 (saran modern): strip ringkasan 3 angka hari
 * terpilih di bawah banner tanggal. Kotak/banner tanggal TIDAK diubah
 * bentuknya — Jamalul menyukai versi aplikasi sekarang (8 Des 00:32).
 * KOREKSI 8 Des 00:49: kotak pengirim dikembalikan persis web (total besar
 * di header dan kartu mini pengecer DICABUT — tabel web dinilai lebih
 * rapi); Navigasi Cepat diperbagus (chip pil + inisial berwarna); tanggal
 * di banner tidak lagi dobel dan tanggal header mengikuti tanggal layar.
 * KOREKSI 8 Des 00:51: strip 3 angka dipindah ke PALING ATAS layar dan
 * kartu "Belum Bayar & TU" terpisah dihapus — daftar nama belum bayar
 * kini dibuka dengan mengetuk kotak "Belum Bayar" pada strip.
 * 8 Des 01:21: tombol CRUD (+ Pengirim, + Tambah barang, + Pengecer,
 * + Tambah Diluar, Edit per baris) DITAMPILKAN seperti web atas
 * permintaan Jamalul — saat itu baru tampilan (alert penjelasan).
 * 8 Des 04:04: tombol CRUD DIAKTIFKAN — membuka popup form
 * (CrudPenjualan.tsx) dan menyimpan ke Supabase; Hapus ada di dalam
 * popup edit persis web.
 * Koreksi 8 Des 01:58: tambah tombol + Bayar di kolom Jumlah Bayar
 * (Pengecer & Diluar), tombol Edit di header kartu pengirim, dan baris
 * Diluar TANPA tombol Hapus (sesuai web menurut Jamalul).
 * Koreksi 8 Des 02:01: tombol Hapus juga TIDAK ada di baris Barang
 * Masuk & Pengecer — di web tombol Hapus ada DI DALAM popup Edit.
 * Jadi semua baris tabel hanya punya tombol Edit; Hapus akan dibuat di
 * dalam popup edit saat CRUD diaktifkan nanti.
 * Koreksi 8 Des 02:41 (saran Jamalul): tombol + Bayar PINDAH ke kolom
 * terakhir pembayaran — kolom "Status" diganti nama jadi kolom "Bayar":
 * isinya lencana status + tombol "+ Bayar"; bila sudah Lunas tombolnya
 * berubah jadi "Edit Bayar"; baris Lapak hanya menampilkan lencana
 * "Lunas" TANPA tombol. Berlaku juga di Diluar. Font isi tabel
 * diperbesar (td 15.5) tanpa patah (numberOfLines di sel uang), dan
 * lebar kolom diatur ulang (No 26, Nama 90, Qty 46, Harga 84, Total
 * 104) supaya No+Nama+Qty+Harga+Total muat satu layar sebelum geser.
 * Koreksi 8 Des 03:15: lencana "Lunas" DIHAPUS (status lunas sudah
 * terwakili warna baris hijau; lencana TU dipertahankan) — baris Lunas
 * tinggal tombol Edit Bayar, baris Lapak kolom Bayar kosong. Kolom
 * Jumlah Bayar: setelah tanggal tampil metode pembayaran dari rincian
 * pembayaran asli (labelMetode): 'TF' / 'Cash' / campuran 'TF + Cash'.
 * Baris tabel kini alignItems flex-start supaya nominal Jumlah Bayar
 * sejajar satu garis dengan nominal Total, dan kolom Modal Barang
 * Masuk rata kiri (permintaan 03:15, menggantikan rata tengah 02:27).
 * Koreksi 8 Des 04:00: baris tabel kembali alignItems 'center' seperti
 * awal (teks rata tengah vertikal walau baris tinggi — permintaan
 * Jamalul, menggantikan flex-start 03:15), dan keterangan potongan
 * PINDAH dari kolom Jumlah Bayar ke kolom Bayar, tepat di bawah tombol
 * Edit Bayar, agar kolom Jumlah Bayar cukup dua baris dan baris tidak
 * tinggi (sesuai gambar konsep yang disetujui Jamalul).
 * Koreksi 8 Des 03:25: lencana "TU" juga dihapus (cukup warna baris),
 * teks "sisa" di bawah Jumlah Bayar untuk baris TU dihilangkan (garis
 * bawah nominal kini hanya tanggal + metode), keterangan "Potongan
 * Rp X" hijau ditampilkan di kolom Jumlah Bayar bila ada potongan
 * (persis web), tombol Edit baris dibuat rata tengah vertikal
 * (cAksi alignSelf center), dan kolom Modal diberi padding kiri agar
 * tidak mepet kolom Qty.
 */
export default function PenjualanScreen({ route, navigation }: any) {
  const tanggalParam: string | undefined = route?.params?.tanggal;
  const [tanggal, setTanggal] = pakaiTanggalBersama();
  const nonceParam: number | undefined = route?.params?.nonce;
  useEffect(() => { if (tanggalParam) { setTanggal(tanggalParam); navigation?.setParams?.({ tanggal: undefined, nonce: undefined }); } }, [tanggalParam, nonceParam]);

  // Lompat dari tombol Bayar di menu Bon (permintaan Jamalul 9 Des 13:24):
  // gulir otomatis ke baris transaksi tujuan dan sorot ±2,8 detik, pola
  // yang sama seperti lompat Rekap Nota. Param dibersihkan setelah
  // diterima agar tidak terpicu ulang saat layar difokuskan lagi.
  const lompatParam = route?.params?.lompat as { kat: 'Pengecer' | 'Diluar'; id: string; nonce?: number } | undefined;
  const [sorot, setSorot] = useState<string | null>(null);
  // Penjaga rantai lompat: kunci param yang sedang/sudah ditangani, dan
  // peta baris → kartu induknya untuk cadangan gulir bila ukur baris gagal.
  const lompatAktif = useRef('');
  const lompatFallback = useRef<Record<string, string>>({});

  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [belumOpen, setBelumOpen] = useState(false);
  const [navAktif, setNavAktif] = useState<string>('');

  const scrollRef = useRef<ScrollViewInstance>(null);
  const posisi = useRef<Record<string, number>>({});
  const catatPosisi = (id: string) => (e: any) => { posisi.current[id] = e.nativeEvent.layout.y; };
  // Navigasi cepat diperhalus (keluhan Jamalul 8 Des 00:55: klik chip
  // terasa kurang mulus): posisi kartu DIUKUR ULANG tepat saat chip diketuk
  // (measureLayout terhadap wadah isi), bukan mengandalkan catatan onLayout
  // lama yang bisa bergeser setelah strip/panel berubah. Panel Belum Bayar
  // ditutup dulu agar layout final sebelum mengukur.
  const cardRefs = useRef<Record<string, ViewInstance | null>>({});
  const isiRef = useRef<ViewInstance>(null);
  const isiY = useRef(0);
  const pilihNavigasi = (id: string) => {
    setNavAktif(id);
    const loncat = () => {
      const node = cardRefs.current[id];
      if (node && isiRef.current) {
        node.measureLayout(isiRef.current as any, (_x: number, y: number) => {
          scrollRef.current?.scrollTo({ y: Math.max(0, isiY.current + y - 10), animated: true });
        }, () => {
          const y = posisi.current[id];
          if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 10), animated: true });
        });
      } else {
        const y = posisi.current[id];
        if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 10), animated: true });
      }
    };
    if (belumOpen) { setBelumOpen(false); setTimeout(loncat, 80); } else loncat();
  };

  useEffect(() => {
    if (!lompatParam || !data) return;
    const key = (lompatParam.kat === 'Diluar' ? 'diluar-' : 'trx-') + lompatParam.id;
    const kunci = key + '|' + (lompatParam.nonce ?? '');
    if (lompatAktif.current === kunci) return;
    lompatAktif.current = kunci;
    let batal = false;
    let sukses = false;
    let tries = 0;
    const berhasil = (y: number) => {
      sukses = true;
      scrollRef.current?.scrollTo({ y: Math.max(0, isiY.current + y - 10), animated: true });
      setSorot(key);
      setTimeout(() => setSorot((cur) => (cur === key ? null : cur)), 2800);
      // Param dibersihkan SETELAH gulir jalan — membersihkannya di awal
      // effect membatalkan rantai ini lewat cleanup (bug 9 Des 13:36:
      // auto-scroll dari Bon tidak pernah menyala).
      navigation.setParams({ lompat: undefined });
    };
    const coba = () => {
      if (batal || sukses) return;
      const node = cardRefs.current[key];
      if (node && isiRef.current) {
        node.measureLayout(isiRef.current as any, (_x: number, y: number) => { if (!batal) berhasil(y); },
          () => { if (!batal && tries++ < 10) setTimeout(coba, 250); });
      } else if (tries++ < 10) {
        setTimeout(coba, 250);
      } else {
        // Cadangan: gulir ke kartu induk baris itu (pola pilihNavigasi).
        const induk = lompatFallback.current[key];
        const nodeInduk = induk ? cardRefs.current[induk] : null;
        if (nodeInduk && isiRef.current) {
          nodeInduk.measureLayout(isiRef.current as any, (_x: number, y: number) => { if (!batal) berhasil(y); }, () => undefined);
        }
      }
    };
    const t0 = setTimeout(coba, 350);
    return () => {
      batal = true;
      clearTimeout(t0);
      // Bila rantai mati sebelum berhasil (mis. data dimuat ulang saat
      // layar difokuskan), buka kuncinya agar run effect berikutnya
      // mengulang dari awal.
      if (!sukses) lompatAktif.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lompatParam, data]);

  // Tombol CRUD AKTIF sejak 8 Des 04:04 (permintaan Jamalul): diketuk
  // membuka popup form di CrudPenjualan.tsx dan menyimpan ke Supabase.
  // (Sebelumnya, 8 Des 01:21, tombol-tombol ini baru tampilan saja.)
  const [crud, setCrud] = useState<CrudTarget | null>(null);
  // Identitas objek `semua` untuk popup harus stabil selama data sama:
  // objek baru tiap render membuat memo popup Bayar (alokasi penuh,
  // riwayat, daftar centang) menghitung ulang seluruh riwayat tiap
  // layar ini render — terasa lemot saat klik +Bayar/Edit Bayar.
  const semuaCrud = useMemo(
    () => (data ? { trx: data.trx, diluar: data.diluar, pembayaran: data.pembayaran, barang: data.barang } : null),
    [data],
  );
  // Tab Lapak (permintaan Jamalul 12 Des 01:10): semua transaksi
  // pengecer atas nama Lapak terkumpul di tab ini, per tanggal.
  const [tabP, setTabP] = useState<'penjualan' | 'lapak'>('penjualan');
  const [fotoBuka, setFotoBuka] = useState(false);
  // Akun hanya-lihat: semua pintu tulis (tambah/edit/bayar) dikunci.
  const { bacaSaja } = useAuth();
  const bukaCrud = (t: CrudTarget) => { if (!bacaSaja) setCrud(t); };
  // Pembayaran terakhir yang menyentuh satu item — yang diedit tombol
  // Edit Bayar (rincian alokasi menyimpan urutan pembayaran per item).
  const bayarTerakhir = (rincian: Array<{ payId: string }> | undefined): Pembayaran | undefined => {
    if (!data || !rincian) return undefined;
    for (let i = rincian.length - 1; i >= 0; i--) {
      const p = data.pembayaran.find((pp) => pp.id === rincian[i].payId);
      if (p) return p;
    }
    return undefined;
  };

  // Pembayaran yang MENUTUP (melunasi) item — untuk tombol Edit Bayar.
  // Memakai lunasPayId dari mesin: pencarian dari rincian saja salah
  // untuk item tertutup TU di dalam pool pelunasan, karena rincian
  // item seperti itu hanya berisi pembayaran TU (kasus Haryanto).
  const bayarPenutup = (a: Alokasi | undefined): Pembayaran | undefined => {
    if (!data || !a) return undefined;
    if (a.lunasPayId) return data.pembayaran.find((pp) => pp.id === a.lunasPayId);
    return bayarTerakhir(a.rincian);
  };

  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const refsRef = useRef<unknown[] | null>(null);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const [pengirim, barang, trx, diluar, pembayaran, rincian, pecahan] = await Promise.all([
        ambilTabel<Pengirim>('pengirim', 300, { segar: paksa }),
        ambilTabel<BarangMasuk>('barang_masuk', 600, { segar: paksa }),
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1200, { segar: paksa }),
        ambilTabel<Diluar>('diluar', 400, { segar: paksa }),
        ambilTabel<Pembayaran>('pembayaran', 1200, { segar: paksa }),
        ambilTabel<PembayaranRincian>('pembayaran_rincian', 2000, { segar: paksa }),
        ambilTabel<PecahanNota>('pecahan_nota', 200, { segar: paksa }),
      ]);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      // Tabel cache sama persis = tidak ada yang berubah; lewati
      // setData agar pindah menu tidak render + hitung ulang.
      const refs = [pengirim, barang, trx, diluar, pembayaran, rincian, pecahan];
      if (!paksa && refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
      refsRef.current = refs;
      setData({
        pengirim, barang, trx, diluar, pecahan, alok: buatAlokasi(pembayaran, trx, diluar),
        metodeByPay: new Map(pembayaran.map((p) => [p.id, normMetode(p.metode)])),
        lapakBayar: buatLapakBayar(rincian),
        pembayaran,
      });
    } catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // Penyegaran sesudah simpan ditahan selama popup isian terbuka:
  // layar besar di belakang tidak kelihatan, render ulangnya hanya
  // membuat ketikan berikutnya tersendat (keluhan Jamalul 25 Des
  // 21:35). Begitu popup ditutup, penyegaran yang tertunda jalan.
  const popupBukaRef = useRef(false);
  popupBukaRef.current = !!crud || fotoBuka;
  const segarTertundaRef = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const onBerubahCrud = useCallback(() => {
    if (popupBukaRef.current) { segarTertundaRef.current = true; return; }
    loadRef.current();
  }, []);
  const segarkanBilaTertunda = useCallback(() => {
    if (segarTertundaRef.current) { segarTertundaRef.current = false; loadRef.current(); }
  }, []);
  // Callback popup stabil agar React.memo PenjualanCrudModal bekerja.
  // Simpan menutup popup seketika; layar disegarkan begitu tulisan di
  // antrean berhasil (onBerubahCrud), bukan menunggu jaringan di sini.
  const tutupCrud = useCallback(() => { setCrud(null); setTimeout(segarkanBilaTertunda, 0); }, [segarkanBilaTertunda]);
  const simpanCrud = useCallback(() => { setCrud(null); setTimeout(segarkanBilaTertunda, 0); }, [segarkanBilaTertunda]);

  const vm = useMemo(() => {
    if (!data) return null;
    const dayPengirim = data.pengirim
      .filter((p) => p.hari === tanggal)
      .sort((a, b) => Number(a.jenis === 'Centengan') - Number(b.jenis === 'Centengan'));
    // Label tampil surat: nama sama dua surat hari ini -> (I)/(II).
    const labelSurat = labelSuratMap(dayPengirim);
    const dayBarang = (p: Pengirim) => data.barang.filter((b) => b.hari === tanggal && b.pengirim_id === p.id);
    // Transaksi mengikuti tanggal BARANG-nya, bukan tanggal transaksinya
    // sendiri: baris "Ss" hasil Foto Catatan bertanggal jual lain (sisa
    // terjual belakangan) menempel ke barang tanggal masuknya. Dengan
    // saringan hari lama baris Ss tidak kelihatan di Penjualan tanggal
    // mana pun tapi muncul di Bon sebagai tagihan hantu yang tak bisa
    // dihapus (laporan Jamalul 10 Des 20:32). Untuk data biasa (tanggal
    // transaksi = tanggal barang) hasilnya persis sama seperti web.
    const barangHariIni = new Set(data.barang.filter((b) => b.hari === tanggal).map((b) => b.id));
    const trxHariIni = (t: TransaksiPengecer) => barangHariIni.has(t.barang_masuk_id ?? '');
    const dayTrx = (b: BarangMasuk) => data.trx.filter((t) => t.barang_masuk_id === b.id);
    const dayDiluar = data.diluar.filter((x) => x.hari === tanggal);
    // tagihanListHari() web: nama dengan sisa > 0 pada tanggal terpilih.
    // Tiap nama membawa target loncat (kartu pengirim pemiliknya, atau
    // Diluar) karena chip nama Belum Bayar bisa diketuk untuk loncat ke
    // kartunya — permintaan Jamalul 8 Des 01:06.
    const chipMap = new Map<string, { id: string; nama: string; namaSet: Set<string>; target: string }>();
    for (const t of data.trx) {
      if (!trxHariIni(t) || isLapak(t)) continue;
      if (sisaTrx(t, data.alok) > 0 && t.pengecer) {
        const b = data.barang.find((bb) => bb.id === t.barang_masuk_id);
        // Kontanan bukan satu orang: chip-nya per transaksi, tidak
        // digabung jadi satu chip untuk semua pembeli kontan hari itu.
        const kontanan = kunciGrup(t.pengecer) === 'kontanan';
        const key = kontanan ? 'kontanan-P-' + t.id : kunciGrup(t.pengecer);
        if (!chipMap.has(key)) {
          chipMap.set(key, {
            id: key,
            nama: kontanan ? `${t.pengecer.trim()}${b?.nama ? ' · ' + b.nama : ''} · ${formatRupiah(Math.round(sisaTrx(t, data.alok)))}` : t.pengecer.trim(),
            namaSet: new Set(), target: b ? 'pengirim-' + b.pengirim_id : 'section-diluar',
          });
        }
        if (!kontanan) {
          chipMap.get(key)!.namaSet.add(t.pengecer.trim());
          chipMap.get(key)!.nama = [...chipMap.get(key)!.namaSet].join(' · ');
        }
      }
    }
    for (const x of dayDiluar) {
      if (sisaDiluar(x, data.alok) > 0 && x.nama) {
        const kontanan = kunciGrup(x.nama) === 'kontanan';
        const key = kontanan ? 'kontanan-D-' + x.id : kunciGrup(x.nama);
        if (!chipMap.has(key)) {
          chipMap.set(key, {
            id: key,
            nama: kontanan ? `${x.nama.trim()} · Diluar · ${formatRupiah(Math.round(sisaDiluar(x, data.alok)))}` : x.nama.trim(),
            namaSet: new Set(), target: 'section-diluar',
          });
        }
        if (!kontanan) {
          chipMap.get(key)!.namaSet.add(x.nama.trim());
          chipMap.get(key)!.nama = [...chipMap.get(key)!.namaSet].join(' · ');
        }
      }
    }
    // Ringkasan hari terpilih untuk strip 3 angka (unsur Opsi 2).
    let jual = 0, bayar = 0, sisa = 0;
    for (const t of data.trx) {
      if (!trxHariIni(t)) continue;
      jual += Number(t.total) || 0;
      bayar += bayarTrx(t, data.alok, data.lapakBayar);
      sisa += Math.max(0, sisaTrx(t, data.alok));
    }
    for (const x of dayDiluar) {
      jual += totalDiluar(x);
      bayar += data.alok.diluar.get(x.id)?.jumlah ?? 0;
      sisa += Math.max(0, sisaDiluar(x, data.alok));
    }
    // Rincian data belum lengkap tanggal terpilih (Jamalul 15 Des
    // 23:47): qty tak klop, harga/Lapak kosong, modal kosong — sama
    // persis dengan tanda ⚠ kalender Dashboard.
    const belumLengkap = hitungBelumLengkap(
      data.pengirim, data.barang, data.trx, data.diluar, data.pecahan, hariIniISO(),
    ).get(tanggal) ?? [];
    // Dua keterangan terpisah (Jamalul 18 Des): modal vs penjualan.
    const belumModal = belumLengkap.filter((t) => t.endsWith('modal kosong'))
      .map((t) => t.replace(/ modal kosong$/, ''));
    const belumJual = belumLengkap.filter((t) => !t.endsWith('modal kosong'));
    // Tanda ⚠ di header pengirim/centengan yang datanya belum lengkap.
    const pengirimWarn = new Set<string>();
    for (const p of dayPengirim) {
      const bs = dayBarang(p);
      const ada = bs.some((b) => {
        const pcs = data.pecahan.filter((pc) => pc.barang_masuk_id === b.id);
        const qtyPecahan = pcs.reduce((a, pc) => a + Math.max(0, Number(pc.qty) || 0), 0);
        const modalKosong = pcs.length
          ? pcs.some((pc) => (Number(pc.qty) || 0) > 0 && (Number(pc.modal) || 0) <= 0)
            || (qtyPecahan < (Number(b.qty) || 0) - 0.001 && (Number(b.modal) || 0) <= 0)
          : (Number(b.modal) || 0) <= 0;
        const terjual = dayTrx(b).reduce((a, t) => a + (Number(t.qty) || 0), 0);
        const qtyTakKlop = terjual - (Number(b.qty) || 0) > 0.001
          || ((Number(b.qty) || 0) - terjual > 0.001 && tanggal < hariIniISO());
        const hargaNol = dayTrx(b).some((t) => (Number(t.qty) || 0) > 0 && ((Number(t.harga) || 0) <= 0 || (Number(t.total) || 0) <= 0));
        const adaQty = (Number(b.qty) || 0) > 0 || terjual > 0.001;
        return (adaQty && modalKosong) || qtyTakKlop || hargaNol;
      });
      if (ada) pengirimWarn.add(p.id);
    }
    // Tab Lapak: transaksi Lapak tanggal terpilih saja (koreksi Jamalul
    // 12 Des 01:14 — awalnya semua tanggal, ternyata enakan hari itu).
    const barangById = new Map(data.barang.map((b) => [b.id, b]));
    const pengirimById = new Map(data.pengirim.map((pp) => [pp.id, pp]));
    const lapakMap = new Map<string, { nama: string; centengan: boolean; peng?: Pengirim; rows: Array<{ t: TransaksiPengecer; b?: BarangMasuk }> }>();
    for (const t of data.trx) {
      if (!isLapak(t)) continue;
      const b = barangById.get(t.barang_masuk_id ?? '');
      const hari = b?.hari || t.hari || '';
      if (hari !== tanggal) continue;
      const peng = pengirimById.get(b?.pengirim_id ?? '');
      const kunci = peng?.id ?? 'tanpa';
      if (!lapakMap.has(kunci)) lapakMap.set(kunci, { nama: (peng && labelSurat.get(peng.id)) ?? peng?.nama ?? 'Pengirim', centengan: peng?.jenis === 'Centengan', peng, rows: [] });
      lapakMap.get(kunci)!.rows.push({ t, b });
    }
    const lapakGrup = [...lapakMap.values()]
      .map((g) => ({ ...g, ongkos: g.centengan ? 0 : (Number(g.peng?.ongkos) || 0), total: g.rows.reduce((a, r) => a + (Number(r.t.total) || 0), 0) }))
      .sort((a, b) => Number(a.centengan) - Number(b.centengan) || a.nama.localeCompare(b.nama));
    const lapakOngkos = lapakGrup.reduce((a, g) => a + g.ongkos, 0);
    // Total Lapak TIDAK ditambah ongkos (Jamalul 17 Des 02:52); ongkos
    // tetap tampil sendiri di kotak tengah strip.
    const lapakTotal = lapakGrup.reduce((a, g) => a + g.total, 0);
    const diluarTotalHari = dayDiluar.reduce((a, x) => a + totalDiluar(x), 0);
    return { dayPengirim, labelSurat, dayBarang, dayTrx, dayDiluar, chips: [...chipMap.values()], ringkasan: { jual, bayar, sisa }, belumLengkap, belumModal, belumJual, pengirimWarn, lapakGrup, lapakTotal, lapakOngkos, diluarTotalHari };
  }, [data, tanggal]);

  return (
    <View style={screenStyles.root}>
      <AppHeader sticky tanggal={tanggal} />
      <ScrollView ref={scrollRef} style={screenStyles.root} contentContainerStyle={screenStyles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
      <View ref={isiRef} onLayout={(e) => { isiY.current = e.nativeEvent.layout.y; }}>
      <StateView loading={loading && !data} error={error} onRetry={() => load(true)} />

      <TabKartuDua
        aktif={tabP}
        onPilih={(id) => setTabP(id as 'penjualan' | 'lapak')}
        opsi={[
          { id: 'penjualan', label: 'Penjualan', sub: 'Per pengirim & Diluar', icon: <RiIcon name="shopping-cart-2-fill" size={17} color={tabP === 'penjualan' ? '#fff' : '#475569'} /> },
          { id: 'lapak', label: 'Lapak', sub: 'Transaksi Lapak hari ini', icon: <PhIcon name="receipt" size={17} color={tabP === 'lapak' ? '#fff' : '#475569'} /> },
        ]}
      />
      <BannerTanggal label="Tanggal Transaksi Penjualan:" tanggal={tanggal} onUbah={setTanggal} />

      {/* Strip ringkasan 3 angka — PALING ATAS (permintaan Jamalul 8 Des
          00:51). Kotak "Belum Bayar" di strip bisa diketuk untuk membuka
          daftar nama Belum Bayar & TU di tanggal ini, menggantikan kartu
          "Belum Bayar & TU" terpisah yang sebelumnya ada di atas. */}
      {tabP === 'penjualan' && vm && vm.belumLengkap.length > 0 ? (
        <View style={s.warnStrip}>
          {vm.belumModal.length ? <Text style={s.warnStripText}>⚠ Modal belum lengkap: {vm.belumModal.slice(0, 3).join(' · ')}{vm.belumModal.length > 3 ? ` · +${vm.belumModal.length - 3} lagi` : ''}</Text> : null}
          {vm.belumJual.length ? <Text style={s.warnStripText}>⚠ Penjualan belum lengkap: {vm.belumJual.slice(0, 3).join(' · ')}{vm.belumJual.length > 3 ? ` · +${vm.belumJual.length - 3} lagi` : ''}</Text> : null}
        </View>
      ) : null}
      {tabP === 'penjualan' && vm ? (
        <GlassCard radius={theme.radius.card} style={{ paddingVertical: 14, paddingHorizontal: 4, marginBottom: 16 }}>
          <View style={s.stripRow}>
            <View style={s.stripCell}>
              <RiIcon name="shopping-cart-2-fill" size={19} color="#0f172a" />
              <Text style={s.stripLabel}>Penjualan</Text>
              <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranNilaiStrip(vm.ringkasan.jual) }]} numberOfLines={1}>{formatRupiah(vm.ringkasan.jual)}</Text>
            </View>
            <View style={s.stripDivider} />
            <View style={s.stripCell}>
              <PhIcon name="wallet" size={19} color="#047857" />
              <Text style={s.stripLabel}>Sudah Bayar</Text>
              <Text style={[s.stripVal, { color: '#047857', fontSize: ukuranNilaiStrip(vm.ringkasan.bayar) }]} numberOfLines={1}>{formatRupiah(vm.ringkasan.bayar)}</Text>
            </View>
            <View style={s.stripDivider} />
            <TouchableOpacity style={s.stripCell} activeOpacity={0.7} onPress={() => setBelumOpen((o) => !o)}>
              <PhIcon name="clock-countdown" size={19} color="#be123c" />
              <Text style={s.stripLabel}>Belum Bayar</Text>
              <Text style={[s.stripVal, { color: '#be123c', fontSize: ukuranNilaiStrip(vm.ringkasan.sisa) }]} numberOfLines={1}>{formatRupiah(vm.ringkasan.sisa)}</Text>
              <FaIcon name="chevron-down" size={11} color="#be123c" style={{ marginTop: 3, transform: [{ rotate: belumOpen ? '180deg' : '0deg' }] }} />
            </TouchableOpacity>
          </View>
          {belumOpen ? (
            <View style={s.stripPanel}>
              <Text style={s.stripPanelTitle}>Belum Bayar &amp; TU — {formatTanggal(tanggal)}</Text>
              <View style={s.chipWrap}>
                {vm.chips.length ? vm.chips.map((c) => (
                  <TouchableOpacity key={c.id} style={s.chipNama} activeOpacity={0.7} onPress={() => pilihNavigasi(c.target)}>
                    <Text style={s.chipNamaText}>{c.nama}</Text>
                  </TouchableOpacity>
                )) : <Text style={s.kosong}>Tidak ada yang belum bayar di tanggal ini.</Text>}
              </View>
            </View>
          ) : null}
        </GlassCard>
      ) : null}

      {tabP === 'lapak' && vm ? (
        <>
          <GlassCard radius={theme.radius.card} style={{ paddingVertical: 14, paddingHorizontal: 8, marginBottom: 16 }}>
            <View style={s.stripRow}>
              <View style={s.stripCell}>
                <RiIcon name="bill-fill" size={19} color="#9d174d" />
                <Text style={s.stripLabel}>Total Lapak</Text>
                <Text style={[s.stripVal, { color: '#9d174d', fontSize: ukuranNilaiStrip(vm.lapakTotal) }]} numberOfLines={1}>{formatRupiah(vm.lapakTotal)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <RiIcon name="truck-fill" size={19} color="#0f766e" />
                <Text style={s.stripLabel}>Ongkos</Text>
                <Text style={[s.stripVal, { color: '#0f766e', fontSize: ukuranNilaiStrip(vm.lapakOngkos) }]} numberOfLines={1}>{formatRupiah(vm.lapakOngkos)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <RiIcon name="bar-chart-fill" size={19} color="#b45309" />
                <Text style={s.stripLabel}>Total Diluar</Text>
                <Text style={[s.stripVal, { color: '#b45309', fontSize: ukuranNilaiStrip(vm.diluarTotalHari) }]} numberOfLines={1}>{formatRupiah(vm.diluarTotalHari)}</Text>
              </View>
            </View>
          </GlassCard>
          {vm.lapakGrup.length === 0 ? (
            <Card><Text style={s.kosong}>Tidak ada transaksi Lapak di tanggal ini.</Text></Card>
          ) : vm.lapakGrup.map((g) => (
            <Card key={g.peng?.id ?? g.nama} style={{ marginBottom: 12 }}>
              <View style={[s.lapakHead, { backgroundColor: g.peng ? warnaPengirim(g.peng, data!.pengirim) : '#475569' }]}>
                <Text style={s.lapakNama} numberOfLines={1}>{g.nama}</Text>
                <Text style={[s.lapakNilai, { color: '#ffffff' }]}>{formatRupiah(g.total)}</Text>
              </View>
              {g.rows.map(({ t, b }) => (
                <View key={t.id} style={s.lapakRow}>
                  <Text style={[s.lapakKet, { flex: 1, minWidth: 0 }]} numberOfLines={1}>{b?.nama || 'Barang'}{String(t.jenis || '').startsWith('Lapak II') ? ' (Lapak II)' : ''} · {formatAngka(t.qty)} × {formatRupiah(t.harga)} =</Text>
                  <Text style={s.lapakNilai}>{formatRupiah(t.total)}</Text>
                  {b && !bacaSaja ? (
                    <TouchableOpacity style={s.aksiEdit} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'pengecer', barang: b, data: t })}>
                      <FaIcon name="pen" size={12} color="#0b2f5b" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </Card>
          ))}
          {vm.dayDiluar.length > 0 ? (
            <Card style={{ marginBottom: 12 }}>
              <View style={[s.lapakHead, { backgroundColor: '#b45309' }]}>
                <Text style={s.lapakNama}>Diluar</Text>
                <Text style={[s.lapakNilai, { color: '#ffffff' }]}>{formatRupiah(vm.diluarTotalHari)}</Text>
              </View>
              {vm.dayDiluar.map((x) => (
                <View key={x.id} style={s.lapakRow}>
                  <Text style={[s.lapakKet, { flex: 1, minWidth: 0 }]} numberOfLines={1}>{x.nama || 'Diluar'}</Text>
                  <Text style={[s.lapakNilai, ]}>{formatRupiah(totalDiluar(x))}</Text>
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : null}
      {tabP === 'penjualan' ? (<>

      {/* Foto Catatan: isi penjualan hari ini dari foto buku catatan
          (permintaan Jamalul 9 Des 23:30 WIB). Hanya akun admin. */}
      {!bacaSaja ? (
        <TouchableOpacity style={s.btnFoto} activeOpacity={0.85} onPress={() => setFotoBuka(true)}>
          <Text style={s.btnFotoTeks}>Foto Catatan — Isi dari Foto Buku</Text>
          <Text style={s.btnFotoSub}>Foto halaman buku, periksa hasilnya, langsung masuk semua</Text>
        </TouchableOpacity>
      ) : null}

      {vm ? (
        <>
          {/* 3) Navigasi cepat — diperbagus atas permintaan Jamalul 8 Des
              00:49: chip pil dengan lingkaran inisial berwarna sesuai warna
              pengirimnya; chip aktif terisi penuh warna pengirim. */}
          <Card style={s.navCard}>
            <View style={s.navHeadRow}>
              {/* Teks keterangan "Ketuk untuk loncat ke kartu" DIHAPUS
                  atas permintaan Jamalul 8 Des 16:04 — judul saja,
                  tampilan chip tetap seperti yang ada. */}
              <Text style={s.navTitle}>Navigasi cepat</Text>
              <TouchableOpacity style={s.btnTambah} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'pengirim' })}>
                <Text style={s.btnTambahText}>+ Pengirim</Text>
              </TouchableOpacity>
            </View>
            <View style={s.chipWrap2}>
              {vm.dayPengirim.map((p) => {
                const id = 'pengirim-' + p.id;
                const on = navAktif === id;
                const warna = warnaPengirim(p, data!.pengirim);
                return (
                  <TouchableOpacity key={p.id} onPress={() => pilihNavigasi(id)} activeOpacity={0.75}
                    style={[s.navChip, on ? { backgroundColor: warna, borderColor: warna } : null]}>
                    <Text style={[s.navChipText, { color: on ? '#fff' : '#1e293b' }]} numberOfLines={1}>{vm.labelSurat.get(p.id) ?? p.nama}</Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity onPress={() => pilihNavigasi('section-diluar')} activeOpacity={0.75}
                style={[s.navChip, navAktif === 'section-diluar' ? { backgroundColor: '#b45309', borderColor: '#b45309' } : null]}>
                <Text style={[s.navChipText, { color: navAktif === 'section-diluar' ? '#fff' : '#1e293b' }]} numberOfLines={1}>Diluar</Text>
              </TouchableOpacity>
            </View>
          </Card>

          {/* 4) Kartu per pengirim */}
          {vm.dayPengirim.map((p) => {
            const barang = vm.dayBarang(p);
            const warna = warnaPengirim(p, data!.pengirim);
            const totalQty = barang.reduce((a, b) => a + (Number(b.qty) || 0), 0);
            const ongkosKg = totalQty > 0 ? (Number(p.ongkos) || 0) / totalQty : 0;
            return (
              <View key={p.id} ref={(r) => { cardRefs.current['pengirim-' + p.id] = r; }} onLayout={catatPosisi('pengirim-' + p.id)} style={s.pengirimCard}>
                <View style={[s.pengirimHead, { backgroundColor: warna }]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.pengirimNama} numberOfLines={1}>{vm.labelSurat.get(p.id) ?? p.nama}{vm.pengirimWarn.has(p.id) ? ' ⚠' : ''}</Text>
                    {p.jenis === 'Centengan'
                      ? <Text style={s.centenganBadge}>CENTENGAN</Text>
                      : (<>
                        <Text style={s.ongkosLine}>Ongkos : <Text style={s.ongkosVal}>{formatRupiah(p.ongkos)}</Text></Text>
                        <Text style={s.ongkosLine}><Text style={s.ongkosVal}>{formatRupiah(Math.round(ongkosKg))}</Text> /kg</Text>
                      </>)}
                  </View>
                  <TouchableOpacity style={s.btnHeader} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'pengirim', data: p, label: vm.labelSurat.get(p.id) })}>
                    <FaIcon name="pen" size={13} color="#ffffff" />
                  </TouchableOpacity>
                </View>

                <View style={s.subHeadRow}>
                  <Text style={s.subHeadText}>Barang masuk</Text>
                  <TouchableOpacity style={s.btnTambahKecil} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'barang', pengirim: p, label: vm.labelSurat.get(p.id) })}>
                    <Text style={s.btnTambahKecilText}>+ Tambah barang</Text>
                  </TouchableOpacity>
                </View>
                {/* Tabel Barang Masuk full satu baris TANPA geser (permintaan
                    Jamalul 8 Des 01:10): kolom lentur bNo/bNama/bDus/bQty/
                    bModal. Tabel Pengecer & Diluar tetap boleh digeser. */}
                <View>
                  <View style={s.thRow}>
                    <Text numberOfLines={1} style={[s.th, s.bNo]}>No</Text><Text numberOfLines={1} style={[s.th, s.bNama]}>Barang</Text>
                    <Text numberOfLines={1} style={[s.th, s.bDus]}>d/c</Text><Text numberOfLines={1} style={[s.th, s.bQty]}>Qty</Text>
                    <Text numberOfLines={1} style={[s.th, s.bModal]}>Modal / kg</Text><Text numberOfLines={1} style={[s.th, s.bAksi]}>Aksi</Text>
                  </View>
                  {barang.length === 0 ? <Text style={s.emptyCell}>Belum ada barang masuk.</Text> : barang.map((b, i) => (
                    <View key={b.id} style={s.tdRow}>
                      <Text style={[s.td, s.bNo, s.tdNo]}>{i + 1}</Text>
                      {/* Nama barang BISA DIKETUK: loncat ke bagian pengecer
                          barang itu di bawah (permintaan Jamalul 8 Des
                          16:07 — sebelumnya belum berjalan). */}
                      <TouchableOpacity style={[s.bNama, s.namaPangkat]} activeOpacity={0.6} onPress={() => pilihNavigasi('barang-' + b.id)}>
                        <Text style={[s.td, { fontWeight: '700', color: '#0b2f5b' }]} numberOfLines={1}>{b.nama}</Text>
                        {(b.hari || '') >= '2026-12-15' && (Number(b.modal_awal) || 0) > 0
                          ? <Text style={s.modalPangkat}>{formatModalSingkat(b.modal_awal)}</Text> : null}
                      </TouchableOpacity>
                      <Text style={[s.td, s.bDus]}>{formatAngka(b.dus)}</Text>
                      <Text style={[s.td, s.bQty]}>{formatAngka(b.qty)}</Text>
                      <Text style={[s.td, s.bModal]}>{formatRupiah(b.modal)}</Text>
                      <View style={[s.bAksi, s.aksiRow]}>
                        <TouchableOpacity style={s.aksiEdit} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'barang', pengirim: p, data: b, label: vm.labelSurat.get(p.id) })}><FaIcon name="pen" size={12} color="#0b2f5b" /></TouchableOpacity>
                      </View>
                    </View>
                  ))}
                  {barang.length > 0 ? (
                    <View style={[s.tdRow, s.tfRow]}>
                      <Text style={[s.tfLabel, { flex: 1 }]}>Total</Text>
                      <Text style={[s.td, s.bDus, s.tfVal]}>{formatAngka(barang.reduce((a, b) => a + (Number(b.dus) || 0), 0))}</Text>
                      <Text style={[s.td, s.bQty, s.tfVal]}>{formatAngka(totalQty)}</Text>
                      <Text style={[s.td, s.bModal]}>{''}</Text>
                      <Text style={[s.td, s.bAksi]}>{''}</Text>
                    </View>
                  ) : null}
                </View>

                {barang.map((b) => {
                  const trxs = vm.dayTrx(b);
                  const qtyAmbil = trxs.reduce((a, t) => a + (Number(t.qty) || 0), 0);
                  return (
                    <View key={b.id} ref={(r) => { cardRefs.current['barang-' + b.id] = r; }} onLayout={catatPosisi('barang-' + b.id)} style={{ marginTop: 10 }}>
                      <View style={s.barangHead}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.barangNama}>{b.nama}</Text>
                          <Text style={s.barangSub}>{[b.dus ? `${formatAngka(b.dus)} dus` : '', b.qty ? `${formatAngka(b.qty)}kg` : ''].filter(Boolean).join(' • ')}</Text>
                          {(() => {
                            const selisih = qtyAmbil - (Number(b.qty) || 0);
                            if (Math.abs(selisih) <= 0.001 || (selisih < 0 && tanggal >= hariIniISO())) return null;
                            return <Text style={s.barangWarn}>⚠ terjual {formatAngka(qtyAmbil)} dari {formatAngka(b.qty)} · {selisih > 0 ? `lebih ${formatAngka(Math.round(selisih * 100) / 100)}` : `kurang ${formatAngka(Math.round(-selisih * 100) / 100)}`}</Text>;
                          })()}
                        </View>
                        <TouchableOpacity style={s.btnTambahKecil} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'pengecer', barang: b })}>
                          <Text style={s.btnTambahKecilText}>+ Pengecer</Text>
                        </TouchableOpacity>
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View>
                          <View style={s.thRow}>
                            <Text numberOfLines={1} style={[s.th, s.cNo]}>No</Text><Text numberOfLines={1} style={[s.th, s.cNama]}>Nama</Text>
                            <Text numberOfLines={1} style={[s.th, s.cQty]}>Qty</Text><Text numberOfLines={1} style={[s.th, s.cHarga]}>Harga</Text>
                            <Text numberOfLines={1} style={[s.th, s.cTotal]}>Total</Text><Text numberOfLines={1} style={[s.th, s.cBayar]}>Jumlah bayar</Text>
                            <Text numberOfLines={1} style={[s.th, s.cStatus]}>Bayar</Text><Text numberOfLines={1} style={[s.th, s.cAksi]}>Aksi</Text>
                          </View>
                          {trxs.length === 0 ? <Text style={s.emptyCell}>Belum diambil siapa-siapa.</Text> : trxs.map((t, i) => {
                            const a = data!.alok.trx.get(t.id);
                            // Lapak & Lapak II: Jumlah Bayar = totalnya
                            // (bayarTrx web) agar terhitung di laba.
                            const bayar = bayarTrx(t, data!.alok, data!.lapakBayar);
                            const st = statusTrx(t, data!.alok);
                            const met = labelMetode(a, data!.metodeByPay);
                            // Tanda harga bayar pangkat sama seperti bon
                            // (Jamalul 25 Des: munculkan juga di
                            // Penjualan) — derivasi bersama bonKaki,
                            // potongan alokasi baris ini. Lapak tidak
                            // punya potongan alokasi, jadi tidak bertanda.
                            const tandaBayar = tandaHargaBayar(Number(t.qty) || 0, Number(t.harga) || 0, a?.potongan ?? 0);
                            // Warna baris persis web (rowClass): Lunas hijau
                            // muda #f0fdf4, TU oranye muda #fff7ed, Lapak
                            // pink muda #fdf2f8 — permintaan Jamalul 8 Des 02:27.
                            const warnaBaris = isLapak(t) ? '#fdf2f8' : st === 'Lunas' ? '#f0fdf4' : st === 'TU' ? '#fff7ed' : undefined;
                            const disorot = sorot === 'trx-' + t.id;
                            return (
                              <View key={t.id} ref={(r) => { cardRefs.current['trx-' + t.id] = r; lompatFallback.current['trx-' + t.id] = 'barang-' + b.id; }} style={[s.tdRow, warnaBaris ? { backgroundColor: warnaBaris } : null, disorot ? { backgroundColor: '#fef9c3', borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: '#f59e0b' } : null]}>
                                <Text style={[s.td, s.cNo, s.tdNo]}>{i + 1}</Text>
                                <Text style={[s.td, s.cNama, { fontWeight: '600' }]}>{isLapak(t) ? t.jenis : (t.pengecer || '-')}</Text>
                                <Text style={[s.td, s.cQty]}>{formatAngka(t.qty)}</Text>
                                <View style={[s.cHarga, s.hargaPangkatRow]}>
                                  <Text style={s.td} numberOfLines={1}>{formatRupiah(t.harga)}</Text>
                                  {tandaBayar ? <Text style={s.hargaBayarPangkat} numberOfLines={1}>{tandaBayar}</Text> : null}
                                </View>
                                <Text style={[s.td, s.cTotal, { fontWeight: '600' }]} numberOfLines={1}>{formatRupiah(t.total)}</Text>
                                <View style={s.cBayar}>
                                  {bayar > 0 ? (<>
                                    <Text style={s.bayarVal} numberOfLines={1}>{formatRupiah(bayar)}</Text>
                                    {a && a.potongan > 0 ? <Text style={s.potonganText} numberOfLines={1}>Disc• {formatRingkas(a.potongan)}</Text> : null}
                                  </>) : null}
                                </View>
                                <View style={s.cStatus}>
                                  {isLapak(t) ? null : (<>
                                    <TouchableOpacity style={st === 'Lunas' ? s.btnEditBayar : s.btnBayar} activeOpacity={0.8} onPress={() => { const pb = st === 'Lunas' ? bayarPenutup(a) : undefined; bukaCrud({ jenis: 'bayar', nama: t.pengecer || '', editGrup: pb ? (pb.grup_id ?? pb.id) : undefined, fokus: { side: 'P', id: t.id } }); }}>
                                      <Text style={st === 'Lunas' ? s.btnEditBayarText : s.btnBayarText}>{st === 'Lunas' ? 'Edit Bayar' : '+ Bayar'}</Text>
                                    </TouchableOpacity>
                                    {a?.tgl ? <Text style={s.bayarSubBawah} numberOfLines={1}>{formatTanggal(a.tgl)}{met ? ` · ${met}` : ''}</Text> : null}
                                  </>)}
                                </View>
                                <View style={[s.cAksi, s.aksiRow]}>
                                  <TouchableOpacity style={s.aksiEdit} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'pengecer', barang: b, data: t })}><FaIcon name="pen" size={12} color="#0b2f5b" /></TouchableOpacity>
                                </View>
                              </View>
                            );
                          })}
                          {trxs.length > 0 ? (
                            <View style={[s.tdRow, s.tfRow]}>
                              <Text style={[s.tfLabel, { width: 26 + 110 }]}>Total</Text>
                              <Text style={[s.td, s.cQty, s.tfVal, qtyAmbil !== (Number(b.qty) || 0) && qtyAmbil > 0 ? { color: '#dc2626' } : null]}>{formatAngka(qtyAmbil)}</Text>
                              <Text style={[s.td, s.cHarga]}>{''}</Text>
                              <Text style={[s.td, s.cTotal, s.tfVal]}>{formatRupiah(trxs.reduce((a, t) => a + (Number(t.total) || 0), 0))}</Text>
                              <Text style={[s.td, s.cBayar, s.tfVal]}>{formatRupiah(trxs.reduce((a, t) => a + bayarTrx(t, data!.alok, data!.lapakBayar), 0))}</Text>
                              <Text style={[s.td, s.cStatus]}>{''}</Text>
                              <Text style={[s.td, s.cAksi]}>{''}</Text>
                            </View>
                          ) : null}
                        </View>
                      </ScrollView>
                    </View>
                  );
                })}
                {barang.length === 0 ? <Text style={s.emptyNote}>Tambahkan barang masuk dulu untuk mencatat pengecer.</Text> : null}
              </View>
            );
          })}

          {/* 5) Diluar */}
          <View ref={(r) => { cardRefs.current['section-diluar'] = r; }} onLayout={catatPosisi('section-diluar')} style={s.pengirimCard}>
            <View style={[s.pengirimHead, { backgroundColor: '#92400e' }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.pengirimNama}>Diluar</Text>
                <Text style={s.diluarSub}>Hutang di luar pengirim dan pengecer harian</Text>
              </View>
              <TouchableOpacity style={s.btnHeader} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'diluar' })}>
                <Text style={s.btnHeaderText}>+ Tambah</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View>
                <View style={s.thRow}>
                  <Text numberOfLines={1} style={[s.th, s.cNo]}>No</Text><Text numberOfLines={1} style={[s.th, s.cNama]}>Nama</Text>
                  <Text numberOfLines={1} style={[s.th, s.cRinci]}>Rincian</Text><Text numberOfLines={1} style={[s.th, s.cTotal]}>Total</Text>
                  <Text numberOfLines={1} style={[s.th, s.cBayar]}>Jumlah bayar</Text><Text numberOfLines={1} style={[s.th, s.cStatus]}>Bayar</Text>
                  <Text numberOfLines={1} style={[s.th, s.cAksi]}>Aksi</Text>
                </View>
                {vm.dayDiluar.length === 0 ? <Text style={s.emptyCell}>Belum ada data Diluar di hari ini.</Text> : vm.dayDiluar.map((x, i) => {
                  const a = data!.alok.diluar.get(x.id);
                  const bayar = a?.jumlah ?? 0;
                  const st = statusDiluar(x, data!.alok);
                  const met = labelMetode(a, data!.metodeByPay);
                  // Warna baris Diluar sama seperti Pengecer & web
                  // (rowClassD): Lunas #f0fdf4, TU #fff7ed.
                  const warnaBarisD = st === 'Lunas' ? '#f0fdf4' : st === 'TU' ? '#fff7ed' : undefined;
                  // Persis web (permintaan Jamalul 8 Des 03:49): SATU
                  // baris per entri; di dalam sel Rincian tiap barang
                  // tampil satu baris sendiri-sendiri (bertumpuk), dan
                  // kolom Total adalah total KESELURUHAN entri itu.
                  const punyaItem = x.mode !== 'nominal' && x.items && x.items.length > 0;
                  const disorotD = sorot === 'diluar-' + x.id;
                  return (
                    <View key={x.id} ref={(r) => { cardRefs.current['diluar-' + x.id] = r; lompatFallback.current['diluar-' + x.id] = 'section-diluar'; }} style={[s.tdRow, warnaBarisD ? { backgroundColor: warnaBarisD } : null, disorotD ? { backgroundColor: '#fef9c3', borderTopWidth: 1.5, borderBottomWidth: 1.5, borderColor: '#f59e0b' } : null]}>
                      <Text style={[s.td, s.cNo, s.tdNo]}>{i + 1}</Text>
                      <Text style={[s.td, s.cNama, { fontWeight: '600' }]}>{x.nama}</Text>
                      {punyaItem ? (
                        <View style={s.cRinci}>
                          {x.items!.map((it, k) => {
                            // Diluar satu item: tanda harga bayar sama
                            // seperti bon. Banyak item potongannya
                            // milik entri, tidak melahirkan tanda.
                            const tandaBayar = tandaHargaBayar(
                              Number(it.berat ?? it.qty) || 0, Number(it.harga) || 0,
                              a?.potongan ?? 0, x.items!.length === 1,
                            );
                            return (
                              <View key={k} style={s.rinciPangkatRow}>
                                <Text style={[s.rinciBaris, { flexShrink: 1 }]} numberOfLines={1}>{`${it.nama ? it.nama + ' ' : ''}${(Number(it.berat ?? it.qty) || 0).toLocaleString('id-ID')} kg × Rp ${(Number(it.harga) || 0).toLocaleString('id-ID')}`}</Text>
                                {tandaBayar ? <Text style={s.hargaBayarPangkat} numberOfLines={1}>{tandaBayar}</Text> : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : (
                        <Text style={[s.td, s.cRinci, { color: '#475569' }]}>{rincianDiluar(x)}</Text>
                      )}
                      <Text style={[s.td, s.cTotal, { fontWeight: '600' }]} numberOfLines={1}>{formatRupiah(totalDiluar(x))}</Text>
                      <View style={s.cBayar}>
                        {bayar > 0 ? (<>
                          <Text style={s.bayarVal} numberOfLines={1}>{formatRupiah(bayar)}</Text>
                          {a && a.potongan > 0 ? <Text style={s.potonganText} numberOfLines={1}>Disc• {formatRingkas(a.potongan)}</Text> : null}
                        </>) : null}
                      </View>
                      <View style={s.cStatus}>
                        <TouchableOpacity style={st === 'Lunas' ? s.btnEditBayar : s.btnBayar} activeOpacity={0.8} onPress={() => { const pb = st === 'Lunas' ? bayarPenutup(a) : undefined; bukaCrud({ jenis: 'bayar', nama: x.nama || '', editGrup: pb ? (pb.grup_id ?? pb.id) : undefined, fokus: { side: 'D', id: x.id } }); }}>
                          <Text style={st === 'Lunas' ? s.btnEditBayarText : s.btnBayarText}>{st === 'Lunas' ? 'Edit Bayar' : '+ Bayar'}</Text>
                        </TouchableOpacity>
                        {a?.tgl ? <Text style={s.bayarSubBawah} numberOfLines={1}>{formatTanggal(a.tgl)}{met ? ` · ${met}` : ''}</Text> : null}
                      </View>
                      <View style={[s.cAksi, s.aksiRow]}>
                        <TouchableOpacity style={s.aksiEdit} activeOpacity={0.8} onPress={() => bukaCrud({ jenis: 'diluar', data: x })}><FaIcon name="pen" size={12} color="#0b2f5b" /></TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
                {vm.dayDiluar.length > 0 ? (
                  <View style={[s.tdRow, s.tfRow]}>
                    <Text style={[s.tfLabel, { width: 26 + 110 + 184 }]}>Total</Text>
                    <Text style={[s.td, s.cTotal, s.tfVal]}>{formatRupiah(vm.dayDiluar.reduce((a, x) => a + totalDiluar(x), 0))}</Text>
                    <Text style={[s.td, s.cBayar, s.tfVal]}>{formatRupiah(vm.dayDiluar.reduce((a, x) => a + (data!.alok.diluar.get(x.id)?.jumlah ?? 0), 0))}</Text>
                    <Text style={[s.td, s.cStatus]}>{''}</Text>
                    <Text style={[s.td, s.cAksi]}>{''}</Text>
                  </View>
                ) : null}
              </View>
            </ScrollView>
          </View>
        </>
      ) : null}
      </>) : null}
      </View>
      </ScrollView>
      {crud && semuaCrud ? (
        <PenjualanCrudModal
          target={crud} tanggal={tanggal}
          semua={semuaCrud}
          onClose={tutupCrud}
          onSaved={simpanCrud}
          onBerubah={onBerubahCrud}
        />
      ) : null}
      {fotoBuka && !bacaSaja ? (
        <FotoCatatanModal
          tanggalAwal={tanggal}
          onClose={() => { setFotoBuka(false); setTimeout(segarkanBilaTertunda, 0); }}
          onSaved={() => { setFotoBuka(false); setTimeout(segarkanBilaTertunda, 0); }}
          onBerubah={onBerubahCrud}
        />
      ) : null}
    </View>
  );
}

// Ukuran font nilai strip dihitung pasti dari panjang teksnya (sama seperti
// strip Dashboard) — tanpa adjustsFontSizeToFit yang menyusutkan teks secara
// berlebihan di Android.
// Nominal ringkas untuk keterangan Disc (permintaan Jamalul 8 Des
// 16:18): 25000 → "Rp 25rb", 1500000 → "Rp 1,5jt", di bawah 1000 utuh.
const formatRingkas = (n: number) => {
  const fmt = (x: number) => { const r = Math.round(x * 10) / 10; return Number.isInteger(r) ? String(r) : String(r).replace('.', ','); };
  if (n >= 1000000) return `Rp ${fmt(n / 1000000)}jt`;
  if (n >= 1000) return `Rp ${fmt(n / 1000)}rb`;
  return `Rp ${formatAngka(n)}`;
};

const ukuranNilaiStrip = (n: number) => {
  const len = formatRupiah(n).length;
  if (len <= 10) return 19;
  if (len <= 12) return 17.5;
  if (len <= 14) return 15.5;
  return 14.5;
};

const s = StyleSheet.create({
  lapakHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginHorizontal: -14, marginTop: -14, marginBottom: 6, paddingHorizontal: 14, paddingVertical: 10, borderTopLeftRadius: theme.radius.card, borderTopRightRadius: theme.radius.card },
  lapakNama: { fontFamily: theme.font.sansBlack, fontSize: 16, flex: 1, minWidth: 0, color: '#ffffff' },
  lapakRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  lapakKet: { fontSize: 12.5, color: '#64748b', marginTop: 1 },
  lapakNilai: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
  warnStrip: { marginBottom: 12, backgroundColor: 'rgba(254,243,199,0.85)', borderRadius: theme.radius.buttonSm, paddingHorizontal: 10, paddingVertical: 7 },
  warnStripText: { fontSize: 12, fontWeight: '700', color: '#92400e', textAlign: 'center' },
  // Strip Penjualan disamakan PERSIS dengan strip Dashboard (permintaan
  // Jamalul 8 Des 15:54, biar seragam): GlassCard + ikon Ph di atas
  // label, gaya label/nilai/pemisah mengikuti DashboardScreen.
  stripPanel: { borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.08)', marginTop: 12, paddingTop: 10, paddingHorizontal: 10 },
  stripPanelTitle: { fontSize: 11.5, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  stripRow: { flexDirection: 'row', alignItems: 'stretch' },
  btnFoto: { backgroundColor: '#0b2f5b', borderRadius: theme.radius.md, paddingVertical: 13, paddingHorizontal: 16, marginBottom: 14, alignItems: 'center' },
  btnFotoTeks: { color: '#ffffff', fontSize: 15.5, fontWeight: '800' },
  btnFotoSub: { color: '#bfdbfe', fontSize: 12, marginTop: 3 },
  stripCell: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  stripDivider: { width: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginVertical: 2 },
  stripLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748b', marginTop: 5, textAlign: 'center', lineHeight: 13 },
  stripVal: { fontWeight: '900', marginTop: 3, fontVariant: ['tabular-nums'], textAlign: 'center', letterSpacing: -0.3 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  chipNama: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipNamaText: { fontSize: 13, fontWeight: '600', color: '#1e293b' },
  kosong: { fontSize: 12.5, color: '#94a3b8', fontStyle: 'italic' },
  navCard: { padding: 16, marginBottom: 16 },
  navHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  btnTambah: { backgroundColor: '#334155', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  btnTambahText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  btnTambahKecil: { backgroundColor: '#334155', borderRadius: theme.radius.xs, paddingHorizontal: 10, paddingVertical: 6 },
  btnTambahKecilText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  btnHeader: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 },
  btnHeaderText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  subHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 12, marginTop: 14, marginBottom: 6 },
  subHeadText: { fontSize: 13, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.6 },
  aksiRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  aksiEdit: { backgroundColor: '#eef4fb', borderWidth: 1, borderColor: '#c7dbf5', borderRadius: theme.radius.sm, width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  btnBayar: { alignSelf: 'flex-start', backgroundColor: '#047857', borderRadius: theme.radius.xs, paddingHorizontal: 9, paddingVertical: 4 },
  btnBayarText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  btnEditBayar: { alignSelf: 'flex-start', backgroundColor: '#e2e8f0', borderRadius: theme.radius.xs, paddingHorizontal: 9, paddingVertical: 4 },
  btnEditBayarText: { color: '#334155', fontSize: 11.5, fontWeight: '700' },
  bAksi: { width: 60, paddingLeft: 14 },
  cAksi: { width: 48, alignSelf: 'center' },
  navTitle: { fontSize: 12.5, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.6 },
  chipWrap2: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  // Chip Navigasi Cepat: TIGA nama per baris (permintaan Jamalul
  // 8 Des 16:06) — lebar tetap 31.5% per chip, nama panjang dipotong
  // satu baris, bukan mendorong chip lain.
  navChip: { flexBasis: '31.5%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(11,47,91,0.08)', backgroundColor: 'rgba(255,255,255,0.6)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 9 },
  navChipText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  pengirimCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 16, overflow: 'hidden', ...theme.shadowCard, paddingBottom: 14 },
  pengirimHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 15 },
  pengirimNama: { color: '#fff', fontWeight: '800', fontSize: 21 },
  centenganBadge: { alignSelf: 'flex-start', backgroundColor: '#fcd34d', color: '#78350f', fontSize: 10.5, fontWeight: '800', borderRadius: theme.radius.micro, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', marginTop: 4 },
  ongkosLine: { color: '#bae6fd', fontSize: 14, marginTop: 2 },
  ongkosVal: { color: '#fff', fontWeight: '600' },
  diluarSub: { color: '#fde68a', fontSize: 13.5, marginTop: 2 },
  barangHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 12, marginBottom: 4 },
  barangNama: { fontSize: 15.5, fontWeight: '700', color: '#0f172a' },
  barangSub: { fontSize: 13, color: '#64748b' },
  barangWarn: { fontSize: 11.5, fontWeight: '700', color: '#d97706', marginTop: 1 },
  thRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.42)', borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  th: { fontSize: 12.5, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  tdRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  td: { fontSize: 15.5, color: '#1e293b', fontVariant: ['tabular-nums'] },
  tdNo: { color: '#64748b', fontSize: 14.5 },
  tfRow: { backgroundColor: 'rgba(248,250,252,0.85)' },
  tfLabel: { fontSize: 13, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', textAlign: 'right', paddingRight: 10 },
  tfVal: { fontWeight: '700' },
  cNo: { width: 26, textAlign: 'left' },
  bNo: { width: 30 },
  bNama: { flex: 1, paddingRight: 8 },
  bDus: { width: 40, textAlign: 'left' },
  bQty: { width: 38, textAlign: 'left' },
  bModal: { width: 108, textAlign: 'left', paddingLeft: 12 },
  namaPangkat: { flexDirection: 'row', alignItems: 'flex-start' },
  modalPangkat: { fontSize: 10, fontWeight: '700', color: '#94a3b8', lineHeight: 12, marginLeft: 2, marginTop: 1 },
  // Nama diperlebar sedikit (90→110, permintaan Jamalul 8 Des 16:15).
  // Urutan kolom tetap persis web: No, Nama, Qty, Harga, Total —
  // percobaan menukar Harga/Total pada 16:15 dikoreksi Jamalul 16:23
  // ("Kebalik") dan dikembalikan.
  cNama: { width: 110 },
  cQty: { width: 46 },
  // Dilebarkan 84→100 agar pangkat harga bayar hijau kecil di samping
  // harga muat tanpa mengecilkan nominal harga itu sendiri.
  cHarga: { width: 100 },
  hargaPangkatRow: { flexDirection: 'row', alignItems: 'flex-start' },
  hargaBayarPangkat: { fontSize: 10, fontWeight: '700', color: '#047857', lineHeight: 12, marginLeft: 2, marginTop: 1 },
  rinciPangkatRow: { flexDirection: 'row', alignItems: 'flex-start' },
  cTotal: { width: 104 },
  cBayar: { width: 118 },
  // Kolom Bayar: tombol dan teks tanggal+metode di bawahnya sama-sama
  // RATA KIRI mengikuti kolom (keputusan akhir Jamalul 8 Des 18:03;
  // percobaan rata tengah 17:57 dibatalkan).
  cStatus: { width: 122, alignSelf: 'center' },
  cRinci: { width: 184 },
  bayarVal: { fontSize: 16, fontWeight: '600', color: '#1e293b', fontVariant: ['tabular-nums'] },
  // Tanggal+metode kini di bawah tombol Bayar (8 Des 12:47): potongan
  // bertukar tempat ke bawah Jumlah Bayar.
  // Satu baris selalu (16:31) dan tetap besar: font 13 pasti TANPA
  // adjustsFontSizeToFit — fitur itu di Android mengecilkan teks
  // berlebihan (keluhan Jamalul 8 Des 18:03 "kecil lagi", akar masalah
  // yang sama seperti strip dulu). Campuran metode rapat "TF+Cash".
  bayarSubBawah: { fontSize: 13, color: '#64748b', marginTop: 3 },
  potonganText: { fontSize: 12, fontWeight: '600', color: '#047857', marginTop: 1 },
  rinciBaris: { fontSize: 14.5, color: '#475569', fontVariant: ['tabular-nums'], marginBottom: 2 },
  emptyCell: { fontSize: 13.5, fontStyle: 'italic', color: '#94a3b8', textAlign: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  emptyNote: { fontSize: 14, fontStyle: 'italic', color: '#94a3b8', textAlign: 'center', paddingHorizontal: 16, paddingTop: 10 },
});
