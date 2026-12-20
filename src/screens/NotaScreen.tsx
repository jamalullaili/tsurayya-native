import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { FaIcon, PhIcon } from '../components/icons';
import { ambilTabel, gantiCacheTabel, pakaiVersiData, supabase } from '../lib/supabase';
import { PopupBayarSetoran, type TargetBayarSetoran } from '../components/CrudNota';
import { pakaiTanggalBersama } from '../lib/tanggalBersama';
import { formatKetikDesimal, idBaru } from '../components/CrudPenjualan';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, SetoranPengirim, TransaksiPengecer } from '../lib/types';
import { formatAngka, formatModalSingkat, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { bayarTrx, buatAlokasi, buatLapakBayar, hitungUnitSetoran, isLapak, sisaTrx, warnaPengirim, type HasilAlokasi } from '../lib/hitung';
import { AppHeader, BannerTanggal, Card, GlassCard, StateView, TabKartuDua, screenStyles } from '../components/common';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';

const kunciNama = (n: string | null | undefined) => (n || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Ukuran pasti nilai strip dari panjang teks (aturan yang sama dengan
// Dashboard & Penjualan — tanpa adjustsFontSizeToFit).
const ukuranNilaiStrip = (v: number) => {
  const n = formatRupiah(v).length;
  return n <= 10 ? 19 : n <= 12 ? 17.5 : n <= 14 ? 15.5 : 14.5;
};

/** Input modal per kg di tabel Nota (web: input inline setModalNota).
 *  Enter pindah ke baris berikutnya tanpa menutup-buka keyboard
 *  (permintaan Jamalul 11 Des 09:06); baris terakhir Enter = selesai. */
function InputModal({ nilai, onSimpan, kunci, refInput, onEnter, terakhir }: {
  nilai: number; onSimpan: (v: number) => void; kunci?: boolean;
  refInput?: React.Ref<TextInput>; onEnter?: () => void; terakhir?: boolean;
}) {
  const [teks, setTeks] = useState(formatAngka(nilai));
  useEffect(() => { setTeks(formatAngka(nilai)); }, [nilai]);
  const bersih = (v: string) => v.replace(/[^\d]/g, '');
  // Akun hanya-lihat: modal tampil sebagai teks biasa, TIDAK bisa
  // diketuk/diketik sama sekali (perintah Jamalul 9 Des 22:12).
  if (kunci) return <Text style={[s.inputModal, s.inputModalKunci]}>{formatAngka(nilai)}</Text>;
  return (
    <TextInput
      ref={refInput}
      style={s.inputModal} value={teks} keyboardType="number-pad"
      returnKeyType={terakhir ? 'done' : 'next'} blurOnSubmit={!!terakhir}
      onSubmitEditing={onEnter}
      onChangeText={(v) => setTeks(bersih(v) ? formatAngka(Number(bersih(v))) : '')}
      onEndEditing={() => { const v = Number(bersih(teks)) || 0; if (v !== nilai) onSimpan(v); }}
    />
  );
}
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

interface UnitSetoran {
  hari: string; total: number; alloc: number; potongan: number; aktif: boolean;
  bayar: Array<{ tgl: string; jumlah: number; jenis: string }>;
  lunas: boolean; lunasTgl: string | null;
  items: Array<{ nama: string; qty: number; harga: number; total: number }>;
}
interface Data {
  pengirim: Pengirim[]; barang: BarangMasuk[]; trx: TransaksiPengecer[];
  setoran: SetoranPengirim[]; pecahan: PecahanNota[];
  alok: HasilAlokasi; lapakBayar: Map<string, number>;
  // Unit setoran per nama pengirim (kunci nama lowercase), mengikuti hitungPengirim() web:
  // tagihan unit = modalP hari itu; setoran dialokasikan waterfall kronologis.
  unitByNama: Map<string, Map<string, UnitSetoran>>;
  namaJenis: Map<string, { nama: string; jenis: string }>;
}

/**
 * Nota mengikuti struktur web (view 'nota'):
 *  - Dua kartu tab: "Nota / Nota per tanggal" dan "Rekap / Rekap bulanan".
 *  - Tab Nota: banner tanggal amber, kartu ringkasan LABA + PENJUALAN/MODAL/ONGKOS,
 *    lalu kartu per pengirim (tabel barang + kotak Tagihan berwarna status).
 *  - Tab Rekap: kartu total Belum dibayar bulan terpilih, pemilih Pengirim/Centengan,
 *    chip nama, dan kartu unit per tanggal yang bisa dibuka (barang, setoran, sisa).
 * Tombol tulis web aktif sejak 9 Des 01:45 (perintah Jamalul: logika
 * samakan web, tampilan samakan menu lain): + Bayar setoran (popup
 * CrudNota), edit modal per kg inline, dan pisah nota. Kirim WA belum.
 */
// Bangun unit setoran + kelompok nama dari data mentah. Dipakai load()
// dan perubahan lokal optimistis (edit modal / pisah / gabung) agar angka
// langsung berubah di layar seperti web, tanpa memuat ulang dari jaringan.
function bangunUnitNota(pengirim: Pengirim[], barang: BarangMasuk[], setoran: SetoranPengirim[], pecahan: PecahanNota[]) {
  // Kelompokkan pengirim per nama (web mengelompokkan per nama, bukan per baris).
  const namaJenis = new Map<string, { nama: string; jenis: string }>();
  for (const p of pengirim) {
    const k = kunciNama(p.nama);
    if (!k) continue;
    if (!namaJenis.has(k)) namaJenis.set(k, { nama: (p.nama || '').trim(), jenis: 'Pengirim' });
    if (p.jenis === 'Centengan') namaJenis.get(k)!.jenis = 'Centengan';
  }
  const barangNama = (b: BarangMasuk) => {
    const p = pengirim.find((x) => x.id === b.pengirim_id);
    return kunciNama(p?.nama);
  };
  // Unit setoran dari inti bersama (port alokasiInti web): status Lunas
  // hanya dari pembayaran berniat 'Lunas' (+ potongan), pembayaran TU
  // menjadi saldo yang menutup tagihan tetapi statusnya tetap TU.
  const inti = hitungUnitSetoran(pengirim, barang, setoran, pecahan);
  const unitByNama = new Map<string, Map<string, UnitSetoran>>();
  for (const [k, perHari] of inti.unitByNama) {
    const m = new Map<string, UnitSetoran>();
    for (const u of perHari.values()) {
      if (u.total <= 0) continue;
      m.set(u.hari, {
        hari: u.hari, total: u.total, alloc: u.alloc, potongan: u.potongan, aktif: u.aktif,
        bayar: u.rincian.map((r) => ({ tgl: r.tgl, jumlah: r.jumlah, jenis: r.jenis })),
        lunas: u.lunas, lunasTgl: u.lunasTgl, items: [],
      });
    }
    if (m.size) unitByNama.set(k, m);
  }
  // Rincian barang per unit untuk tampilan kartu unit.
  const pecahByBarang = new Map<string, PecahanNota[]>();
  for (const pc of [...pecahan].sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0))) {
    if (!pc.barang_masuk_id) continue;
    if (!pecahByBarang.has(pc.barang_masuk_id)) pecahByBarang.set(pc.barang_masuk_id, []);
    pecahByBarang.get(pc.barang_masuk_id)!.push(pc);
  }
  for (const b of barang) {
    if (!b.hari) continue;
    const u = unitByNama.get(barangNama(b))?.get(b.hari);
    if (!u) continue;
    const pcs = pecahByBarang.get(b.id);
    if (pcs && pcs.length) {
      for (const pc of pcs) {
        const qty = Number(pc.qty) || 0;
        const harga = Number(pc.modal) || 0;
        u.items.push({ nama: b.nama || '-', qty, harga, total: qty * harga });
      }
    } else {
      const qty = Number(b.qty) || 0;
      const harga = Number(b.modal) || 0;
      u.items.push({ nama: b.nama || '-', qty, harga, total: qty * harga });
    }
  }
  return { unitByNama, namaJenis };
}

export default function NotaScreen({ route }: any) {
  // Parameter tanggal dari Dashboard (ketuk tanggal kalender / baris Setoran
  // Belum Lunas) — pola yang sama seperti PenjualanScreen.
  const tanggalParam: string | undefined = route?.params?.tanggal;
  const [tab, setTab] = useState('nota');
  const [tanggal, setTanggal] = pakaiTanggalBersama();
  useEffect(() => { if (tanggalParam) setTanggal(tanggalParam); }, [tanggalParam]);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rekapJenis, setRekapJenis] = useState<'Pengirim' | 'Centengan'>('Pengirim');
  const [rekapBulan, setRekapBulan] = useState('');
  const [rekapAktif, setRekapAktif] = useState('');
  const [rekapUrut, setRekapUrut] = useState<'lama' | 'baru'>('lama');
  // Saklar "Tampilkan yang sudah lunas" di Rekap (permintaan Jamalul
  // 9 Des 11:52) — bawaan mati: Rekap hanya menampilkan yang belum lunas
  // seperti keputusannya 04:24; saklar ini cara melihat yang sudah lunas.
  // Tempatnya di dalam popup Pilih bulan, sebaris opsi "Semua bulan"
  // (dipindah ke sana atas koreksi Jamalul 11:58 agar tampilan utama rapi).
  const [rekapLunas, setRekapLunas] = useState(false);
  const [bulanPopup, setBulanPopup] = useState(false);
  const [tahunPopup, setTahunPopup] = useState(() => new Date().getFullYear());
  const scrollRef = useRef<ScrollView>(null);
  const scrollYRef = useRef(0);
  const cardRefs = useRef(new Map<string, View>());
  // Rantai Enter: kolom modal tabel Nota (per baris) & panel Pisah Nota
  // (qty/modal per nota) — fokus pindah tanpa keyboard tertutup.
  const modalRefs = useRef(new Map<string, TextInput | null>());
  const pecahRefs = useRef(new Map<string, TextInput | null>());
  const [sorot, setSorot] = useState<{ kuncis: string[]; id: number } | null>(null);
  const [sorotNyala, setSorotNyala] = useState<string[]>([]);
  const [buka, setBuka] = useState<Record<string, boolean>>({});
  const [bayarTarget, setBayarTarget] = useState<TargetBayarSetoran | null>(null);
  // Akun hanya-lihat: bayar setoran, edit modal, dan pisah nota dikunci.
  const { bacaSaja } = useAuth();
  const [pecahUntuk, setPecahUntuk] = useState<string | null>(null);
  const [pecahRows, setPecahRows] = useState<Array<{ qty: string; modal: string }>>([]);

  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const refsRef = useRef<unknown[] | null>(null);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const [pengirim, barang, trx, diluar, pembayaran, setoran, pecahan, rincian] = await Promise.all([
        ambilTabel<Pengirim>('pengirim', 300, { segar: paksa }),
        ambilTabel<BarangMasuk>('barang_masuk', 600, { segar: paksa }),
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1200, { segar: paksa }),
        ambilTabel<Diluar>('diluar', 400, { segar: paksa }),
        ambilTabel<Pembayaran>('pembayaran', 1200, { segar: paksa }),
        ambilTabel<SetoranPengirim>('setoran_pengirim', 400, { segar: paksa }),
        ambilTabel<PecahanNota>('pecahan_nota', 200, { segar: paksa }),
        ambilTabel<PembayaranRincian>('pembayaran_rincian', 2000, { segar: paksa }),
      ]);
      const { unitByNama, namaJenis } = bangunUnitNota(pengirim, barang, setoran, pecahan);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      // Tabel cache sama persis = tidak ada yang berubah; lewati
      // setData agar pindah menu tidak render + hitung ulang.
      const refs = [pengirim, barang, trx, diluar, pembayaran, setoran, pecahan, rincian];
      if (!paksa && refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
      refsRef.current = refs;
      setData({ pengirim, barang, trx, setoran, pecahan, alok: buatAlokasi(pembayaran, trx, diluar), lapakBayar: buatLapakBayar(rincian), unitByNama, namaJenis });
    } catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const vm = useMemo(() => {
    if (!data) return null;
    const dayPengirim = data.pengirim
      .filter((p) => p.hari === tanggal)
      .sort((a, b) => Number(a.jenis === 'Centengan') - Number(b.jenis === 'Centengan'));
    const dayBarang = (p: Pengirim) => data.barang.filter((b) => b.hari === tanggal && b.pengirim_id === p.id);
    const dayTrxB = (b: BarangMasuk) => data.trx.filter((t) => t.barang_masuk_id === b.id);
    const pecahByBarang = new Map<string, PecahanNota[]>();
    for (const pc of [...data.pecahan].sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0))) {
      if (!pc.barang_masuk_id) continue;
      if (!pecahByBarang.has(pc.barang_masuk_id)) pecahByBarang.set(pc.barang_masuk_id, []);
      pecahByBarang.get(pc.barang_masuk_id)!.push(pc);
    }
    const rekapB = (p: Pengirim) => dayBarang(p).flatMap((b) => {
      const trxs = dayTrxB(b);
      const terjualTot = trxs.reduce((a, t) => a + (Number(t.qty) || 0), 0);
      const jualTot = trxs.reduce((a, t) => a + (Number(t.total) || 0), 0);
      const pcs = pecahByBarang.get(b.id);
      const split = !!(pcs && pcs.length);
      const daftar = split
        ? pcs!.map((pc) => ({ pcId: pc.id as string | null, qty: Number(pc.qty) || 0, modal: Number(pc.modal) || 0 }))
        : [{ pcId: null, qty: Number(b.qty) || 0, modal: Number(b.modal) || 0 }];
      const masukTot = daftar.reduce((a, pc) => a + pc.qty, 0);
      const mt = daftar.map((pc) => pc.qty * pc.modal);
      const sumMt = mt.reduce((a, x) => a + x, 0);
      const bagian = daftar.map((pc, kk) => (sumMt > 0 ? (jualTot * mt[kk]) / sumMt : masukTot > 0 ? (jualTot * pc.qty) / masukTot : 0));
      const bulat = bagian.map((x) => Math.round(x));
      if (bulat.length) bulat[bulat.length - 1] += Math.round(jualTot) - bulat.reduce((a, x) => a + x, 0);
      void terjualTot;
      return daftar.map((pc, kk) => ({
        id: b.id + '|' + kk, barangId: b.id, pcId: pc.pcId, split, primer: kk === 0,
        nama: b.nama || '-', masuk: pc.qty, modalKg: pc.modal, modalAwal: Number(b.modal_awal) || 0, modalTotal: mt[kk], jual: bulat[kk],
      }));
    });
    const modalP = (p: Pengirim) => rekapB(p).reduce((a, r) => a + r.modalTotal, 0);
    const jualP = (p: Pengirim) => rekapB(p).reduce((a, r) => a + r.jual, 0);
    // Ringkasan hari persis web: tampilHari() + dayAll().
    const barangHariIni = new Set(data.barang.filter((b) => b.hari === tanggal).map((b) => b.id));
    const trxHari = data.trx.filter((t) => barangHariIni.has(t.barang_masuk_id ?? ''));
    const jual = trxHari.reduce((a, t) => a + (Number(t.total) || 0), 0);
    const bayar = trxHari.reduce((a, t) => a + bayarTrx(t, data.alok, data.lapakBayar), 0);
    const modal = dayPengirim.reduce((a, p) => a + modalP(p), 0);
    const ongkos = data.pengirim.filter((p) => p.hari === tanggal && p.jenis !== 'Centengan').reduce((a, p) => a + (Number(p.ongkos) || 0), 0);
    const semuaLunas = trxHari.length > 0 && trxHari.every((t) => sisaTrx(t, data.alok) <= 0);
    const laba = (semuaLunas ? bayar : jual) - modal - ongkos;
    const unitHari = (p: Pengirim) => data.unitByNama.get(kunciNama(p.nama))?.get(tanggal);
    const modalNolNama = [...new Set(dayPengirim.flatMap((p) => rekapB(p)).filter((r) => r.masuk > 0 && (Number(r.modalKg) || 0) <= 0).map((r) => r.nama))];
    return { dayPengirim, dayBarang, rekapB, modalP, jualP, jual, modal, ongkos, laba, semuaLunas, modalNolNama, unitHari };
  }, [data, tanggal]);

  const rekap = useMemo(() => {
    if (!data) return null;
    const dalamBulan = (u: UnitSetoran) => rekapBulan === '' || u.hari.startsWith(rekapBulan);
    let total = 0; const orang = new Set<string>(); let tglCount = 0; const bulanSet = new Set<string>();
    for (const [k, perHari] of data.unitByNama) {
      for (const u of perHari.values()) {
        if (!dalamBulan(u)) continue;
        const sisa = Math.max(0, u.total - u.alloc - u.potongan);
        if (sisa > 0) { total += sisa; orang.add(k); tglCount++; bulanSet.add(u.hari.slice(0, 7)); }
      }
    }
    const bulanCount = bulanSet.size;
    const namaList = [...data.namaJenis.entries()]
      .filter(([, v]) => v.jenis === rekapJenis)
      .map(([, v]) => v.nama)
      .sort((a, b) => a.localeCompare(b));
    const unitsAktif = rekapAktif
      ? [...(data.unitByNama.get(kunciNama(rekapAktif))?.values() ?? [])]
        .filter((u) => dalamBulan(u) && (rekapLunas || Math.max(0, u.total - u.alloc - u.potongan) > 0))
        .sort((a, b) => (rekapUrut === 'lama' ? a.hari.localeCompare(b.hari) : b.hari.localeCompare(a.hari)))
      : [];
    // Mode Centengan: kelompokkan unit semua nama centengan per tanggal.
    const perTanggal = new Map<string, Array<{ nama: string; u: UnitSetoran }>>();
    if (rekapJenis === 'Centengan') {
      for (const [k, v] of data.namaJenis) {
        if (v.jenis !== 'Centengan') continue;
        for (const u of data.unitByNama.get(k)?.values() ?? []) {
          if (!dalamBulan(u)) continue;
          if (!rekapLunas && Math.max(0, u.total - u.alloc - u.potongan) <= 0) continue;
          if (!perTanggal.has(u.hari)) perTanggal.set(u.hari, []);
          perTanggal.get(u.hari)!.push({ nama: v.nama, u });
        }
      }
    }
    const grupTanggal = [...perTanggal.entries()]
      .map(([hari, entries]) => ({ hari, entries, total: entries.reduce((a, e) => a + e.u.total, 0) }))
      .sort((a, b) => (rekapUrut === 'lama' ? a.hari.localeCompare(b.hari) : b.hari.localeCompare(a.hari)));
    // Kelompok per bulan (tampilan "Semua"): bulan terlama dulu bila urut
    // lama — tunggakan tertua tidak tertutup bulan baru.
    const urutBulan = (a: string, b: string) => (rekapUrut === 'lama' ? a.localeCompare(b) : b.localeCompare(a));
    const grupAktifMap = new Map<string, UnitSetoran[]>();
    for (const u of unitsAktif) {
      const b = u.hari.slice(0, 7);
      if (!grupAktifMap.has(b)) grupAktifMap.set(b, []);
      grupAktifMap.get(b)!.push(u);
    }
    const grupAktif = [...grupAktifMap.entries()].sort((a, b) => urutBulan(a[0], b[0]))
      .map(([bulan, units]) => ({ bulan, units, sisa: units.reduce((a, u) => a + Math.max(0, u.total - u.alloc - u.potongan), 0) }));
    const grupTanggalMap = new Map<string, typeof grupTanggal>();
    for (const g of grupTanggal) {
      const b = g.hari.slice(0, 7);
      if (!grupTanggalMap.has(b)) grupTanggalMap.set(b, []);
      grupTanggalMap.get(b)!.push(g);
    }
    const grupTanggalBulan = [...grupTanggalMap.entries()].sort((a, b) => urutBulan(a[0], b[0]))
      .map(([bulan, grup]) => ({ bulan, grup, sisa: grup.reduce((a, g) => a + g.entries.reduce((x, e) => x + Math.max(0, e.u.total - e.u.alloc - e.u.potongan), 0), 0) }));
    return { total, orang: orang.size, tglCount, bulanCount, namaList, unitsAktif, grupTanggal, grupAktif, grupTanggalBulan };
  }, [data, rekapBulan, rekapJenis, rekapAktif, rekapUrut, rekapLunas]);

  // Terapkan perubahan barang/pecahan ke layar + cache seketika (pola web:
  // state lokal berubah dulu, tulisan Supabase menyusul di latar). Bila
  // tulisan gagal, load(true) menarik keadaan sebenarnya dari server.
  const terapkanLokal = (barangBaru: BarangMasuk[], pecahanBaru: PecahanNota[]) => {
    if (!data) return;
    const { unitByNama, namaJenis } = bangunUnitNota(data.pengirim, barangBaru, data.setoran, pecahanBaru);
    setData({ ...data, barang: barangBaru, pecahan: pecahanBaru, unitByNama, namaJenis });
    gantiCacheTabel('barang_masuk', barangBaru);
    gantiCacheTabel('pecahan_nota', pecahanBaru);
  };

  const simpanModalBaris = async (r: { barangId: string; pcId: string | null; split: boolean }, v: number) => {
    if (bacaSaja || !data) return;
    // setModalNota() web ikut syncModal: modal barang = rata-rata
    // tertimbang pecahan sesudah edit ini.
    const pecahanBaru = r.split && r.pcId
      ? data.pecahan.map((pc) => (pc.id === r.pcId ? { ...pc, modal: v } : pc))
      : data.pecahan;
    let modalBarang = v;
    if (r.split && r.pcId) {
      const pcs = pecahanBaru.filter((pc) => pc.barang_masuk_id === r.barangId);
      const tq = pcs.reduce((t, x) => t + (Number(x.qty) || 0), 0);
      if (tq > 0) modalBarang = pcs.reduce((t, x) => t + (Number(x.qty) || 0) * (Number(x.modal) || 0), 0) / tq;
    }
    const barangBaru = data.barang.map((b) => (b.id === r.barangId
      ? { ...b, modal: modalBarang } : b));
    terapkanLokal(barangBaru, pecahanBaru);
    try {
      const tulisan: Array<PromiseLike<{ error: { message: string } | null }>> = [
        supabase.from('barang_masuk')
          .update({ modal: modalBarang })
          .eq('id', r.barangId),
      ];
      if (r.split && r.pcId) {
        tulisan.push(supabase.from('pecahan_nota').update({ modal: v }).eq('id', r.pcId));
      }
      for (const hasil of await Promise.all(tulisan)) {
        if (hasil.error) throw new Error(hasil.error.message);
      }
    } catch (e: any) {
      Alert.alert('Gagal menyimpan', e?.message ?? 'Terjadi kesalahan');
      load(true);
    }
  };
  const bukaPecah = (barangId: string) => {
    if (bacaSaja) return;
    if (pecahUntuk === barangId) { setPecahUntuk(null); return; }
    const b = data?.barang.find((x) => x.id === barangId);
    if (!b || !data) return;
    const rows = data.pecahan.filter((pc) => pc.barang_masuk_id === barangId)
      .sort((a, bb) => (Number(a.urutan) || 0) - (Number(bb.urutan) || 0))
      .map((pc) => ({ qty: String(Number(pc.qty) || ''), modal: formatAngka(Number(pc.modal) || 0) }));
    while (rows.length < 2) rows.push({ qty: '', modal: formatAngka(Number(b.modal) || 0) });
    setPecahRows(rows);
    setPecahUntuk(barangId);
  };
  const pecahValid = (barangQty: number) => {
    const tot = pecahRows.reduce((a, r) => a + (parseFloat(r.qty.replace(',', '.')) || 0), 0);
    return pecahRows.length >= 2 && pecahRows.every((r) => (parseFloat(r.qty.replace(',', '.')) || 0) > 0)
      && Math.abs(tot - barangQty) < 0.001;
  };
  const simpanPecah = async (barangId: string) => {
    if (!data) return;
    const b = data.barang.find((x) => x.id === barangId);
    if (!b || !pecahValid(Number(b.qty) || 0)) return;
    const lama = data.pecahan.filter((pc) => pc.barang_masuk_id === barangId);
    // Tanpa id_lama: tabel pecahan_nota tidak punya kolom itu (web
    // hanya menulis barang_masuk_id/urutan/qty/modal) — insert
    // ber-id_lama ditolak server, laporan Jamalul 10 Des 23:39.
    const baru = pecahRows.map((r, i) => ({
      id: idBaru(),
      barang_masuk_id: barangId, urutan: i + 1,
      qty: parseFloat(r.qty.replace(',', '.')) || 0,
      modal: Number(r.modal.replace(/[^\d]/g, '')) || 0, dihapus: false,
    }));
    // syncModal() web: modal barang menjadi rata-rata tertimbang
    // pecahannya, agar menu Laba & tabel Barang Masuk Penjualan
    // (yang membaca barang.modal) sama dengan web sesudah pisah nota.
    // Tanpa ini Laba per tanggal memakai modal lama (laporan
    // Jamalul 11 Des 08:44, contoh 30/11).
    const tq = baru.reduce((t, x) => t + x.qty, 0);
    const rata = tq > 0 ? baru.reduce((t, x) => t + x.qty * x.modal, 0) / tq : Number(b.modal) || 0;
    const pecahanBaru = [...data.pecahan.filter((pc) => pc.barang_masuk_id !== barangId), ...baru];
    const barangBaru = data.barang.map((x) => (x.id === barangId
      ? { ...x, modal: rata } : x));
    terapkanLokal(barangBaru, pecahanBaru);
    setPecahUntuk(null);
    try {
      const ins = await supabase.from('pecahan_nota').insert(baru);
      if (ins.error) throw new Error(ins.error.message);
      if (lama.length) {
        const del = await supabase.from('pecahan_nota').update({ dihapus: true }).in('id', lama.map((x) => x.id));
        if (del.error) throw new Error(del.error.message);
      }
      if (tq > 0) {
        const upd = await supabase.from('barang_masuk')
          .update({ modal: rata })
          .eq('id', barangId);
        if (upd.error) throw new Error(upd.error.message);
      }
    } catch (e: any) {
      Alert.alert('Gagal menyimpan', e?.message ?? 'Terjadi kesalahan');
      load(true);
    }
  };
  const gabungPecah = async (barangId: string) => {
    if (!data) return;
    const lama = data.pecahan.filter((pc) => pc.barang_masuk_id === barangId);
    terapkanLokal(data.barang, data.pecahan.filter((pc) => pc.barang_masuk_id !== barangId));
    setPecahUntuk(null);
    try {
      if (lama.length) {
        const del = await supabase.from('pecahan_nota').update({ dihapus: true }).in('id', lama.map((x) => x.id));
        if (del.error) throw new Error(del.error.message);
      }
    } catch (e: any) {
      Alert.alert('Gagal menyimpan', e?.message ?? 'Terjadi kesalahan');
      load(true);
    }
  };

  const daftarBulan = useMemo(() => {
    if (!data) return [] as string[];
    const s = new Set<string>();
    for (const perHari of data.unitByNama.values()) for (const u of perHari.values()) s.add(u.hari.slice(0, 7));
    return [...s].sort();
  }, [data]);
  const bulanTunggakan = useMemo(() => {
    const s = new Set<string>();
    if (data) for (const perHari of data.unitByNama.values()) for (const u of perHari.values())
      if (Math.max(0, u.total - u.alloc - u.potongan) > 0) s.add(u.hari.slice(0, 7));
    return s;
  }, [data]);
  const bukaPilihBulan = () => {
    setTahunPopup(rekapBulan ? Number(rekapBulan.slice(0, 4)) : (daftarBulan.length ? Number(daftarBulan[daftarBulan.length - 1].slice(0, 4)) : new Date().getFullYear()));
    setBulanPopup(true);
  };
  const lompatKeNota = (hari: string, namas: string[]) => {
    setTanggal(hari);
    setSorot({ kuncis: namas.map(kunciNama), id: Date.now() });
    setTab('nota');
  };
  useEffect(() => {
    if (!sorot || tab !== 'nota' || !data) return;
    const t = setTimeout(() => {
      const target = sorot.kuncis.map((k) => cardRefs.current.get(k)).find(Boolean);
      if (!target) { setSorot(null); return; }
      target.measure((_x: number, _y: number, _w: number, _h: number, _px: number, py: number) => {
        scrollRef.current?.scrollTo({ y: Math.max(0, scrollYRef.current + py - 150), animated: true });
      });
      setSorotNyala(sorot.kuncis);
      setTimeout(() => { setSorotNyala([]); setSorot(null); }, 2800);
    }, 400);
    return () => clearTimeout(t);
  }, [sorot, tab, data, tanggal]);
  const geserBulan = (n: number) => {
    const pilihan = ['', ...daftarBulan];
    const i = Math.max(0, pilihan.indexOf(rekapBulan));
    const j = Math.min(pilihan.length - 1, Math.max(0, i + n));
    setRekapBulan(pilihan[j]);
    setRekapAktif('');
  };
  // Kirim rekap belum lunas ke WhatsApp — port kirimRekapWA() web:
  // per nama (yang dipilih, atau semua nama jenis ini), unit belum lunas
  // urut tanggal, rincian barang, lalu baris KU. dari pembayaran TU.
  // Saringannya mengikuti tampilan: bulan terpilih, atau semua bulan.
  const kirimRekapWA = () => {
    if (!data || !rekap) return;
    const ddmmyy = (t: string) => (t && t.length >= 10 ? `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(2, 4)}` : t);
    const dalam = (u: UnitSetoran) => rekapBulan === '' || u.hari.startsWith(rekapBulan);
    const names = rekapAktif ? [rekapAktif] : rekap.namaList;
    const blok: string[] = [];
    for (const nama of names) {
      const perHari = data.unitByNama.get(kunciNama(nama));
      if (!perHari) continue;
      const belum = [...perHari.values()]
        .filter((u) => dalam(u) && !u.lunas && Math.max(0, u.total - u.alloc - u.potongan) > 0)
        .sort((a, b) => a.hari.localeCompare(b.hari));
      if (!belum.length) continue;
      const baris = [`*${nama}*`, ''];
      for (const u of belum) {
        baris.push(ddmmyy(u.hari));
        for (const b of u.items) baris.push(`${b.nama} ${formatAngka(b.qty)} × ${formatAngka(b.harga)} = ${formatAngka(b.total)}`);
        baris.push(' '.repeat(21) + '= ' + formatAngka(u.total), '');
      }
      const ku: string[] = [];
      for (const u of belum) for (const y of u.bayar) if (y.jenis === 'TU') ku.push(`${ddmmyy(y.tgl)}    KU.    ${formatAngka(y.jumlah)}`);
      if (ku.length) baris.push(...ku, '');
      while (baris.length && baris[baris.length - 1] === '') baris.pop();
      blok.push(baris.join('\n'));
    }
    const teks = blok.length ? blok.join('\n-----\n') : 'Tidak ada tagihan yang belum lunas.';
    Linking.openURL('https://wa.me/?text=' + encodeURIComponent(teks));
  };
  const idTerlihat = rekap
    ? (rekapJenis === 'Pengirim' ? rekap.unitsAktif.map((u) => 'u-' + u.hari) : rekap.grupTanggal.map((g) => 'ct-' + g.hari))
    : [];
  const semuaTerbuka = idTerlihat.length > 0 && idTerlihat.every((id) => buka[id]);
  const toggleSemua = () => setBuka((b) => {
    const n = { ...b };
    idTerlihat.forEach((id) => { n[id] = !semuaTerbuka; });
    return n;
  });
  const statusUnit = (u: UnitSetoran) => (u.lunas ? 'Lunas' : u.alloc > 0 ? 'Sebagian' : 'Belum dibayar');
  const statusColor = (u: UnitSetoran) => (u.lunas ? theme.colors.emerald700 : u.alloc > 0 ? theme.colors.amber700 : theme.colors.rose700);

  const renderUnit = (u: UnitSetoran, keyPrefix: string) => {
    const id = keyPrefix + u.hari;
    const open = !!buka[id];
    const sisa = Math.max(0, u.total - u.alloc - u.potongan);
    return (
      <View key={id} style={s.unitCard}>
        <TouchableOpacity style={s.unitHead} activeOpacity={0.75} onPress={() => setBuka((b) => ({ ...b, [id]: !open }))}>
          <Text style={[s.unitPanah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.unitTgl}>{formatTanggal(u.hari)}</Text>
            <Text style={[s.unitStatus, { color: statusColor(u) }]}>{statusUnit(u)}{u.alloc > 0 && sisa > 0 ? ` · sisa ${formatRupiah(sisa)}` : ''}</Text>
          </View>
          <Text style={s.unitTotal}>{formatRupiah(u.total)}</Text>
        </TouchableOpacity>
        {open ? (
          <View style={s.unitBody}>
            {u.items.map((it, i) => (
              <View key={i} style={s.unitRow}>
                <Text style={s.unitItem}>{it.nama} ({formatAngka(it.qty)} × {formatRupiah(it.harga)})</Text>
                <Text style={s.unitItemVal}>{formatRupiah(it.total)}</Text>
              </View>
            ))}
            {u.bayar.map((y, i) => (
              <View key={'y' + i} style={s.unitRow}>
                <Text style={s.unitBayar}>Bayar {formatTanggal(y.tgl)}{y.jenis === 'TU' ? ' (KU)' : ''}</Text>
                <Text style={[s.unitItemVal, { color: theme.colors.emerald700 }]}>{formatRupiah(y.jumlah)}</Text>
              </View>
            ))}
            {!u.lunas ? (
              <TouchableOpacity style={s.lompatBtn} activeOpacity={0.75} onPress={() => lompatKeNota(u.hari, rekapAktif ? [rekapAktif] : [])}>
                <Text style={s.lompatBtnT}>Buka di tab Nota untuk membayar →</Text>
              </TouchableOpacity>
            ) : null}
            {!u.lunas && u.alloc > 0 ? (
              <View style={s.unitSisaBox}>
                <View style={s.unitRow}><Text style={s.unitItem}>Dibayar</Text><Text style={s.unitItemVal}>{formatRupiah(u.alloc)}</Text></View>
                <View style={s.unitRow}><Text style={[s.unitItem, { fontFamily: theme.font.sansBold, color: theme.colors.rose700 }]}>Sisa</Text><Text style={[s.unitItemVal, { color: theme.colors.rose700, fontFamily: theme.font.sansBold }]}>{formatRupiah(sisa)}</Text></View>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={screenStyles.root}>
      <AppHeader sticky tanggal={tanggal} />
      <ScrollView ref={scrollRef} style={screenStyles.root} contentContainerStyle={screenStyles.list}
        onScroll={(e) => { scrollYRef.current = e.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
      <TabKartuDua
        aktif={tab}
        onPilih={(id) => setTab(id)}
        opsi={[
          { id: 'nota', label: 'Nota', sub: 'Nota per tanggal', icon: <PhIcon name="file-text" size={17} color={tab === 'nota' ? theme.colors.white : theme.colors.slate600} /> },
          { id: 'rekap', label: 'Rekap', sub: 'Rekap bulanan', icon: <PhIcon name="chart-bar" size={17} color={tab === 'rekap' ? theme.colors.white : theme.colors.slate600} /> },
        ]}
      />
      {tab === 'nota' ? (
        <BannerTanggal label="Tanggal Transaksi Nota:" tanggal={tanggal} onUbah={setTanggal} />
      ) : null}
      {tab === 'nota' && vm ? (
        <>
          {/* Ringkasan hari (Opsi D): baris Laba/Omset berikon di atas,
              lalu strip Penjualan / Modal / Ongkos tanpa ikon. */}
          <GlassCard style={{ paddingTop: 12, paddingBottom: 14, paddingHorizontal: 4, marginBottom: 16 }}>
            <View style={s.labaRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <PhIcon name="chart-line-up" size={19} color={vm.laba >= 0 ? theme.colors.emerald700 : theme.colors.rose700} />
                <Text style={s.labaRowLabel}>{vm.semuaLunas ? 'Laba' : 'Omset'}</Text>
              </View>
              <Text style={[s.labaRowVal, { color: vm.laba >= 0 ? theme.colors.emerald700 : theme.colors.rose700 }]} numberOfLines={1}>{formatRupiah(vm.laba)}</Text>
            </View>
            <View style={s.stripGarisH} />
            <View style={s.stripRow}>
              <View style={s.stripCell}>
                <Text style={s.stripLabel}>Penjualan</Text>
                <Text style={[s.stripVal, { color: theme.colors.slate900, fontSize: ukuranNilaiStrip(vm.jual) }]} numberOfLines={1}>{formatRupiah(vm.jual)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <Text style={s.stripLabel}>Modal</Text>
                <Text style={[s.stripVal, { color: theme.colors.slate900, fontSize: ukuranNilaiStrip(vm.modal) }]} numberOfLines={1}>{formatRupiah(vm.modal)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <Text style={s.stripLabel}>Ongkos</Text>
                <Text style={[s.stripVal, { color: theme.colors.slate900, fontSize: ukuranNilaiStrip(vm.ongkos) }]} numberOfLines={1}>{formatRupiah(vm.ongkos)}</Text>
              </View>
            </View>
            {vm.modalNolNama.length > 0 ? (
              <View style={s.warnStrip}>
                <Text style={s.warnStripText}>⚠ Modal belum diisi: {vm.modalNolNama.slice(0, 3).join(', ')}{vm.modalNolNama.length > 3 ? `, +${vm.modalNolNama.length - 3} lagi` : ''}</Text>
              </View>
            ) : null}
          </GlassCard>
        </>
      ) : null}
      <StateView loading={loading && !data} error={error} onRetry={() => load(true)} />

      {tab === 'nota' ? (
        <>
          {vm ? (
            <>


              {vm.dayPengirim.length === 0 ? (
                <Card style={{ paddingVertical: 34 }}><Text style={s.kosongBesar}>Belum ada pengirim di tanggal ini. Tambahkan dari halaman Penjualan.</Text></Card>
              ) : vm.dayPengirim.map((p) => {
                const rows = vm.rekapB(p);
                const warna = warnaPengirim(p, data!.pengirim);
                const trxP = data!.trx.filter((t) => rows.some((r) => r.barangId === t.barang_masuk_id));
                const bayarP = trxP.reduce((a, t) => a + bayarTrx(t, data!.alok, data!.lapakBayar), 0);
                const lunasP = trxP.length > 0 && trxP.every((t) => sisaTrx(t, data!.alok) <= 0);
                const labaP = (lunasP ? bayarP : vm.jualP(p)) - vm.modalP(p) - (p.jenis === 'Centengan' ? 0 : (Number(p.ongkos) || 0));
                const u = vm.unitHari(p);
                const stTagihan = !u || u.total <= 0 ? '-' : u.lunas ? 'Lunas' : (u.aktif || u.alloc > 0) ? 'TU' : 'Belum';
                const boxBg = stTagihan === 'Lunas' ? [theme.colors.emerald50, theme.colors.emerald300] : stTagihan === 'TU' ? [theme.colors.orange50, theme.colors.orange300] : stTagihan === 'Belum' ? [theme.colors.rose50, theme.colors.rose300] : [theme.colors.stone50, theme.colors.slate200];
                const badgeBg = stTagihan === 'Lunas' ? [theme.colors.emerald100, theme.colors.emerald800] : stTagihan === 'TU' ? [theme.colors.orange100, theme.colors.orange800] : stTagihan === 'Belum' ? [theme.colors.rose100, theme.colors.rose800] : [theme.colors.slate100, theme.colors.slate500];
                return (
                  <View key={p.id} style={[s.pengirimCard, sorotNyala.includes(kunciNama(p.nama)) && s.kartuSorot]}
                    ref={(r) => { if (r) cardRefs.current.set(kunciNama(p.nama), r); }}>
                    <View style={[s.pengirimHead, { backgroundColor: warna }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.pengirimNama} numberOfLines={1}>{p.nama}</Text>
                        {p.jenis === 'Centengan'
                          ? <Text style={s.centenganBadge}>CENTENGAN</Text>
                          : (<>
                            <Text style={s.ongkosLine}>Ongkos : <Text style={s.ongkosVal}>{formatRupiah(p.ongkos)}</Text></Text>
                            <Text style={s.ongkosLine}><Text style={s.ongkosVal}>{formatRupiah(rows.reduce((a, r) => a + r.masuk, 0) > 0 ? Math.round((Number(p.ongkos) || 0) / rows.reduce((a, r) => a + r.masuk, 0)) : 0)}</Text> /kg</Text>
                          </>)}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.headLabaLabel}>{lunasP ? 'Laba' : 'Omset'}</Text>
                        <Text style={s.headLabaVal}>{formatRupiah(labaP)}</Text>
                      </View>
                    </View>
                    {rows.filter((r) => r.masuk > 0 && (Number(r.modalKg) || 0) <= 0).length > 0 ? (
                      <View style={s.warnStrip}>
                        <Text style={s.warnStripText}>⚠ Modal belum diisi: {[...new Set(rows.filter((r) => r.masuk > 0 && (Number(r.modalKg) || 0) <= 0).map((r) => r.nama))].slice(0, 3).join(', ')}</Text>
                      </View>
                    ) : null}
                    <View style={s.subHeadRow}>
                      <Text style={s.subHeadText}>Barang masuk</Text>
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View>
                        <View style={s.thRow}>
                          <Text style={[s.th, s.cNo]}>No</Text><Text style={[s.th, s.cBarang]}>Barang</Text>
                          <Text style={[s.th, s.cQty]}>Qty</Text><Text style={[s.th, s.cModalKg]}>Modal / kg</Text>
                          <Text style={[s.th, s.cModalTot]}>Modal total</Text><Text style={[s.th, s.cJual]}>Hasil penjualan</Text>
                        </View>
                        {rows.length === 0 ? <Text style={s.emptyCell}>Belum ada barang masuk.</Text> : (() => { let no = 0; return rows.map((r, ri) => { if (r.primer) no += 1; return (
                          <View key={r.id} style={s.tdRow}>
                            {/* Baris pecahan nota: No & nama tidak ditulis ulang
                                (perintah Jamalul 11 Des 09:00; web hanya
                                mengosongkan namanya, nomornya tetap jalan). */}
                            <Text style={[s.td, s.cNo, { color: theme.colors.slate500, fontSize: 15 }]}>{r.primer ? no : ''}</Text>
                            {r.primer ? (
                              <TouchableOpacity style={[s.cBarang, s.namaPangkat]} activeOpacity={0.7} onPress={() => bukaPecah(r.barangId)}>
                                <Text style={[s.td, { fontFamily: theme.font.sansSemi, textDecorationLine: 'underline', textDecorationStyle: 'dotted' }]}>{r.nama}</Text>
                                {tanggal >= '2026-12-15' && r.modalAwal > 0 ? <Text style={s.modalPangkat}>{formatModalSingkat(r.modalAwal)}</Text> : null}
                              </TouchableOpacity>
                            ) : (
                              <Text style={[s.td, s.cBarang]}>{''}</Text>
                            )}
                            <Text style={[s.td, s.cQty]}>{formatAngka(r.masuk)}</Text>
                            <View style={s.cModalKg}><InputModal nilai={r.modalKg} kunci={bacaSaja} onSimpan={(v) => simpanModalBaris(r, v)}
                              refInput={(el) => { modalRefs.current.set(r.id, el); }}
                              terakhir={ri === rows.length - 1}
                              onEnter={() => { const nx = rows[ri + 1]; if (nx) modalRefs.current.get(nx.id)?.focus(); }} />
                            </View>
                            <Text style={[s.td, s.cModalTot]}>{formatRupiah(r.modalTotal)}</Text>
                            <View style={s.cJual}>
                              <Text style={[s.td, { fontFamily: theme.font.sansSemi }]}>{formatRupiah(r.jual)}</Text>
                              {(() => {
                                // Laba per barang kecil di bawah Hasil (Jamalul
                                // 19 Des): hijau lunas, kuning omset, merah rugi.
                                // Ongkos pengirim dibagi per kg ke tiap barang
                                // (Jamalul 19 Des), centengan tanpa ongkos.
                                // Jumlah laba semua barang harus sama persis
                                // Laba/Omset kepala kartu: basis mengikuti
                                // kepala (lunas semua = uang bayar sebenarnya
                                // sesudah potongan, belum = Hasil), ongkos
                                // dibulatkan per barang, selisih pembulatan
                                // di barang terakhir.
                                const trxB = data!.trx.filter((t) => t.barang_masuk_id === r.barangId);
                                // Belum ada penjualan / modal belum diisi:
                                // jangan tampil Rugi/Laba palsu.
                                if (trxB.length === 0 || (r.masuk > 0 && (Number(r.modalKg) || 0) <= 0)) return null;
                                const totalQty = rows.reduce((a, x) => a + x.masuk, 0);
                                const ongkosTot = p.jenis === 'Centengan' ? 0 : (Number(p.ongkos) || 0);
                                const ongkosPer = rows.map((x) => totalQty > 0 ? Math.round(ongkosTot * x.masuk / totalQty) : 0);
                                if (ongkosPer.length) ongkosPer[ongkosPer.length - 1] += ongkosTot - ongkosPer.reduce((a, x) => a + x, 0);
                                const ongkosBarang = ongkosPer[ri] || 0;
                                const bayarB = trxB.reduce((a, t) => a + bayarTrx(t, data!.alok, data!.lapakBayar), 0);
                                const jualB = rows.filter((x) => x.barangId === r.barangId).reduce((a, x) => a + x.jual, 0);
                                const saudara = rows.filter((x) => x.barangId === r.barangId);
                                const hasilPer = saudara.map((x) => lunasP ? (jualB > 0 ? Math.round(bayarB * x.jual / jualB) : 0) : x.jual);
                                if (lunasP && hasilPer.length) hasilPer[hasilPer.length - 1] += Math.round(bayarB) - hasilPer.reduce((a, x) => a + x, 0);
                                const hasil = hasilPer[saudara.findIndex((x) => x.id === r.id)] || 0;
                                const laba = Math.round(hasil - r.modalTotal - ongkosBarang);
                                const lunas = trxB.every((t) => sisaTrx(t, data!.alok) <= 0);
                                const warna = laba < 0 ? theme.colors.red600 : lunas ? theme.colors.emerald700 : theme.colors.amber700;
                                // Tanpa teks label (Jamalul 19 Des): warna saja
                                // yang membedakan, nominal rata kanan lurus
                                // dengan header Hasil Penjualan.
                                return <Text style={[s.labaBarang, { color: warna }]} numberOfLines={1}>{laba < 0 ? '-' : ''}{formatRupiah(Math.abs(laba))}</Text>;
                              })()}
                            </View>
                          </View>
                        ); }); })()}
                        {rows.length > 0 ? (
                          <View style={[s.tdRow, s.tfRow]}>
                            <Text style={[s.tfLabel, { width: 28 + 86 }]}>Total</Text>
                            <Text style={[s.td, s.cQty, { fontFamily: theme.font.sansBold }]}>{formatAngka(rows.reduce((a, r) => a + r.masuk, 0))}</Text>
                            <Text style={[s.td, s.cModalKg]}>{''}</Text>
                            <Text style={[s.td, s.cModalTot, { fontFamily: theme.font.sansBold }]}>{formatRupiah(vm.modalP(p))}</Text>
                            <Text style={[s.td, s.cJual, { fontFamily: theme.font.sansBold }]}>{formatRupiah(vm.jualP(p))}</Text>
                          </View>
                        ) : null}
                      </View>
                    </ScrollView>
                    {pecahUntuk && rows.some((r) => r.barangId === pecahUntuk) ? (() => {
                      const bPecah = data!.barang.find((x) => x.id === pecahUntuk)!;
                      const valid = pecahValid(Number(bPecah.qty) || 0);
                      const adaPecahan = data!.pecahan.some((pc) => pc.barang_masuk_id === pecahUntuk);
                      return (
                        <View style={s.pecahPanel}>
                          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                            <Text style={s.pecahJudul}>Pisah nota · {bPecah.nama} <Text style={{ color: theme.colors.slate500, }}>({formatAngka(Number(bPecah.qty) || 0)} kg)</Text></Text>
                            <TouchableOpacity onPress={() => setPecahUntuk(null)} activeOpacity={0.7}><Text style={{ fontSize: 18, color: theme.colors.slate400, lineHeight: 20 }}>×</Text></TouchableOpacity>
                          </View>
                          {pecahRows.map((r, kk) => (
                            <View key={kk} style={s.pecahBaris}>
                              <Text style={s.pecahLabel}>Nota {kk + 1}</Text>
                              <TextInput ref={(el) => { pecahRefs.current.set(`qty-${kk}`, el); }}
                                style={s.pecahInput} value={r.qty} keyboardType="decimal-pad" placeholder="kg"
                                returnKeyType="next" blurOnSubmit={false}
                                onSubmitEditing={() => pecahRefs.current.get(`modal-${kk}`)?.focus()}
                                onChangeText={(v) => setPecahRows((prev) => prev.map((x, i) => (i === kk ? { ...x, qty: formatKetikDesimal(v) } : x)))} />
                              <Text style={{ color: theme.colors.slate500, fontSize: 13 }}>kg ×</Text>
                              <TextInput ref={(el) => { pecahRefs.current.set(`modal-${kk}`, el); }}
                                style={[s.pecahInput, { flex: 1.4 }]} value={r.modal} keyboardType="number-pad" placeholder="modal/kg"
                                returnKeyType={kk === pecahRows.length - 1 ? 'done' : 'next'}
                                blurOnSubmit={kk === pecahRows.length - 1}
                                onSubmitEditing={() => {
                                  if (kk < pecahRows.length - 1) pecahRefs.current.get(`qty-${kk + 1}`)?.focus();
                                  else if (valid) simpanPecah(pecahUntuk);
                                }}
                                onChangeText={(v) => setPecahRows((prev) => prev.map((x, i) => (i === kk ? { ...x, modal: v.replace(/[^\d]/g, '') ? formatAngka(Number(v.replace(/[^\d]/g, ''))) : '' } : x)))} />
                              {pecahRows.length > 2 ? (
                                <TouchableOpacity onPress={() => setPecahRows((prev) => prev.filter((_, i) => i !== kk))} activeOpacity={0.7}>
                                  <FaIcon name="trash" size={13} color={theme.colors.rose600} />
                                </TouchableOpacity>
                              ) : null}
                            </View>
                          ))}
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                            <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={() => setPecahRows((prev) => [...prev, { qty: '', modal: '' }])}>
                              <Text style={s.pecahBtnTeks}>+ Tambah nota</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[s.pecahBtnNavy, !valid && { opacity: 0.4 }]} activeOpacity={0.8} disabled={!valid} onPress={() => simpanPecah(pecahUntuk)}>
                              <Text style={[s.pecahBtnTeks, { color: theme.colors.white }]}>Simpan pecahan</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={() => setPecahUntuk(null)}>
                              <Text style={s.pecahBtnTeks}>Batal</Text>
                            </TouchableOpacity>
                            {adaPecahan ? (
                              <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={() => gabungPecah(pecahUntuk)}>
                                <Text style={[s.pecahBtnTeks, { color: theme.colors.rose600 }]}>Gabung kembali</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                          {!valid ? <Text style={s.pecahPeringatan}>Total kg harus sama dengan {formatAngka(Number(bPecah.qty) || 0)} kg, dan tiap nota minimal 1 kg.</Text> : null}
                        </View>
                      );
                    })() : null}
                    {/* Kotak Tagihan: warna mengikuti status setoran hari itu */}
                    <View style={[s.tagihanBox, { backgroundColor: boxBg[0], borderColor: boxBg[1] }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={s.tagihanHead}>
                            <Text style={s.tagihanLabel}>Tagihan</Text>
                            <Text style={[s.badge, { backgroundColor: badgeBg[0], color: badgeBg[1] }]}>{stTagihan === 'TU' ? 'KU' : stTagihan}</Text>
                            {p.jenis === 'Centengan' ? (
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {[...new Set(data!.setoran
                                  .filter((x) => x.hari === tanggal && kunciNama(data!.pengirim.find((pp) => pp.id === x.pengirim_id)?.nama) === kunciNama(p.nama))
                                  .map((x) => (x.metode === 'Cash' ? 'Cash' : 'Tf')))].map((ket) => (
                                  <Text key={ket} style={s.ketBadge}>{ket}</Text>
                                ))}
                              </View>
                            ) : null}
                          </View>
                          <Text style={s.tagihanVal}>{formatRupiah(vm.modalP(p))}</Text>
                          {stTagihan === 'TU' && u ? <Text style={s.tagihanSisa}>Sisa {formatRupiah(Math.max(0, u.total - u.alloc - u.potongan))}</Text> : null}
                          {stTagihan === 'Lunas' && u?.lunasTgl ? <Text style={s.tagihanDetail}>Lunas · {formatTanggal(u.lunasTgl)}</Text> : null}
                          {stTagihan === 'TU' && u && u.bayar.length ? <Text style={s.tagihanDetail}>KU · sisa {formatRupiah(Math.max(0, u.total - u.alloc - u.potongan))} · {formatTanggal(u.bayar[u.bayar.length - 1].tgl)}</Text> : null}
                        </View>
                        <TouchableOpacity style={s.btnBayarNota} activeOpacity={0.85}
                          onPress={() => { if (!bacaSaja) setBayarTarget({ nama: p.nama || '', jenis: p.jenis === 'Centengan' ? 'Centengan' : 'Pengirim', pengirimId: p.id, hariFokus: tanggal }); }}>
                          <Text style={s.btnBayarNotaTeks}>+ Bayar</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </>
          ) : null}
        </>
      ) : (
        /* ================= TAB REKAP ================= */
        <>
          {rekap ? (
            <>
              <GlassCard style={{ padding: 20, marginBottom: 16 }}>
                <Text style={s.rekapLabel}>{rekapAktif ? `Belum dibayar · ${rekapAktif}` : 'Belum dibayar · Pengirim & Centengan'}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <Text style={[s.rekapTotal, { flex: 1 }]}>{formatRupiah(rekapAktif ? (data!.unitByNama.get(kunciNama(rekapAktif)) ? [...data!.unitByNama.get(kunciNama(rekapAktif))!.values()].filter((u) => rekapBulan === '' || u.hari.startsWith(rekapBulan)).reduce((a, u) => a + Math.max(0, u.total - u.alloc - u.potongan), 0) : 0) : rekap.total)}</Text>
                  <TouchableOpacity style={s.waBtn} activeOpacity={0.8} onPress={kirimRekapWA} accessibilityLabel="Kirim WhatsApp">
                    <PhIcon name="whatsapp-logo" size={24} color={theme.colors.white} />
                  </TouchableOpacity>
                </View>
                {rekapAktif ? (() => {
                  const perHari = data!.unitByNama.get(kunciNama(rekapAktif));
                  const belum = perHari ? [...perHari.values()].filter((u) => (rekapBulan === '' || u.hari.startsWith(rekapBulan)) && Math.max(0, u.total - u.alloc - u.potongan) > 0) : [];
                  const bln = new Set(belum.map((u) => u.hari.slice(0, 7))).size;
                  return (
                    <Text style={s.rekapSub}>
                      <Text style={s.rekapSubB}>{belum.length}</Text> tanggal belum lunas
                    </Text>
                  );
                })() : (
                  <Text style={s.rekapSub}>
                    <Text style={s.rekapSubB}>{rekap.orang}</Text> nama · <Text style={s.rekapSubB}>{rekap.tglCount}</Text> tanggal belum lunas
                  </Text>
                )}
              </GlassCard>

              <View style={s.toolbar}>
                <View style={s.segment}>
                  {(['Pengirim', 'Centengan'] as const).map((j) => (
                    <TouchableOpacity key={j} style={[s.segmentBtn, rekapJenis === j && s.segmentBtnOn]} activeOpacity={0.75}
                      onPress={() => { setRekapJenis(j); setRekapAktif(''); }}>
                      <Text style={[s.segmentText, rekapJenis === j && { color: theme.colors.white }]}>{j}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity style={s.toolBtn} activeOpacity={0.75} onPress={() => setRekapUrut((u) => (u === 'lama' ? 'baru' : 'lama'))}>
                  <PhIcon name={rekapUrut === 'lama' ? 'caret-double-down' : 'caret-double-up'} size={17} color={theme.colors.slate700} />
                </TouchableOpacity>
                <TouchableOpacity style={s.toolBtn} activeOpacity={0.75} onPress={toggleSemua}>
                  <PhIcon name={semuaTerbuka ? 'arrows-in-simple' : 'arrows-out-simple'} size={17} color={theme.colors.slate700} />
                </TouchableOpacity>
                <View style={s.bulanBox}>
                  <TouchableOpacity onPress={() => geserBulan(-1)} style={s.bulanBtn} activeOpacity={0.7}><Text style={s.bulanBtnT}>‹</Text></TouchableOpacity>
                  <TouchableOpacity onPress={bukaPilihBulan} activeOpacity={0.7} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}>
                    <Text style={s.bulanTeks}>{rekapBulan === '' ? 'Semua' : `${rekapBulan.slice(5, 7)}/${rekapBulan.slice(2, 4)}`}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => geserBulan(1)} style={s.bulanBtn} activeOpacity={0.7}><Text style={s.bulanBtnT}>›</Text></TouchableOpacity>
                </View>
              </View>

              {rekapJenis === 'Pengirim' ? (
                <>
                  {rekap.namaList.length === 0 ? (
                    <Card><Text style={s.kosong}>Belum ada nama pengirim.</Text></Card>
                  ) : (
                    <View style={s.chipGrid}>
                      {rekap.namaList.map((n) => {
                        const pRow = data!.pengirim.find((x) => kunciNama(x.nama) === kunciNama(n));
                        const warna = pRow ? warnaPengirim(pRow, data!.pengirim) : theme.colors.slate700;
                        const on = rekapAktif === n;
                        return (
                          <TouchableOpacity key={n} activeOpacity={0.75} onPress={() => setRekapAktif((a) => (a === n ? '' : n))}
                            style={[s.namaChip, on && { backgroundColor: warna, borderColor: warna }]}>
                            <Text numberOfLines={1} style={[s.namaChipText, on && { color: theme.colors.white }]}>{n}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                  {rekapAktif ? (
                    rekap.unitsAktif.length === 0
                      ? <Card><Text style={s.kosong}>{rekapLunas ? 'Belum ada data untuk nama ini.' : 'Semua sudah lunas untuk nama ini.'}</Text></Card>
                      : rekap.grupAktif.map((g) => (
                        <React.Fragment key={'gb-' + g.bulan}>
                          {rekapBulan === '' ? (
                            <View style={s.grupHead}>
                              <Text style={s.grupHeadT}>{NAMA_BULAN[Number(g.bulan.slice(5, 7)) - 1]} {g.bulan.slice(0, 4)}</Text>
                              <View style={s.grupHeadGaris} />
                              {g.sisa > 0 ? <Text style={s.grupHeadSisa}>Sisa {formatRupiah(g.sisa)}</Text> : null}
                            </View>
                          ) : null}
                          {g.units.map((u) => renderUnit(u, 'u-'))}
                        </React.Fragment>
                      ))
                  ) : rekap.namaList.length > 0 ? (
                    <Text style={s.petunjuk}>Ketuk nama untuk melihat tanggal dan barangnya.</Text>
                  ) : null}
                </>
              ) : (
                rekap.grupTanggal.length === 0 ? (
                  <Card><Text style={s.kosong}>{rekapLunas ? 'Belum ada data centengan.' : 'Tidak ada centengan yang belum lunas.'}</Text></Card>
                ) : rekap.grupTanggalBulan.map((gb) => (<React.Fragment key={'cb-' + gb.bulan}>{rekapBulan === '' ? (<View style={s.grupHead}><Text style={s.grupHeadT}>{NAMA_BULAN[Number(gb.bulan.slice(5, 7)) - 1]} {gb.bulan.slice(0, 4)}</Text><View style={s.grupHeadGaris} />{gb.sisa > 0 ? <Text style={s.grupHeadSisa}>Sisa {formatRupiah(gb.sisa)}</Text> : null}</View>) : null}{gb.grup.map((g) => {
                  const id = 'ct-' + g.hari;
                  const open = !!buka[id];
                  const sisaG = g.entries.reduce((a, e) => a + Math.max(0, e.u.total - e.u.alloc - e.u.potongan), 0);
                    const allocG = g.entries.reduce((a, e) => a + e.u.alloc, 0);
                  return (
                    <View key={id} style={s.unitCard}>
                      <TouchableOpacity style={s.unitHead} activeOpacity={0.75} onPress={() => setBuka((b) => ({ ...b, [id]: !open }))}>
                        <Text style={[s.unitPanah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={s.unitTgl}>{formatTanggal(g.hari)}</Text>
                          <Text style={s.unitStatus2}>{g.entries.length} nama{allocG > 0 && sisaG > 0 ? ` · sisa ${formatRupiah(sisaG)}` : ''}</Text>
                        </View>
                        <Text style={[s.unitTotal, { color: sisaG > 0 ? theme.colors.rose700 : theme.colors.emerald700 }]}>{formatRupiah(g.total)}</Text>
                      </TouchableOpacity>
                      {open ? (
                        <View style={s.unitBody}>
                          {sisaG > 0 ? (
                            <TouchableOpacity style={s.lompatBtn} activeOpacity={0.75} onPress={() => lompatKeNota(g.hari, g.entries.map((e) => e.nama))}>
                              <Text style={s.lompatBtnT}>Buka di tab Nota untuk membayar →</Text>
                            </TouchableOpacity>
                          ) : null}
                          {g.entries.map((e, i) => {
                            const sisa = Math.max(0, e.u.total - e.u.alloc - e.u.potongan);
                            return (
                              <View key={i} style={{ paddingVertical: 5 }}>
                                <View style={s.unitRow}><Text style={[s.unitItem, { fontFamily: theme.font.sansBold, color: theme.colors.slate900 }]}>{e.nama}</Text><Text style={s.unitItemVal}>{formatRupiah(e.u.total)}</Text></View>
                                {e.u.items.map((it, j) => (
                                  <View key={j} style={s.unitRow}><Text style={s.unitItem}>{it.nama} ({formatAngka(it.qty)} × {formatRupiah(it.harga)})</Text><Text style={s.unitItemVal}>{formatRupiah(it.total)}</Text></View>
                                ))}
                                {e.u.bayar.map((y, j) => (
                                  <View key={'y' + j} style={s.unitRow}><Text style={s.unitBayar}>Bayar {formatTanggal(y.tgl)}{y.jenis === 'TU' ? ' (KU)' : ''}</Text><Text style={[s.unitItemVal, { color: theme.colors.emerald700 }]}>{formatRupiah(y.jumlah)}</Text></View>
                                ))}
                                {e.u.alloc > 0 ? (
                                  <View style={s.unitRow}>
                                    <Text style={[s.unitItem, { fontFamily: theme.font.sansBold, color: sisa > 0 ? theme.colors.rose700 : theme.colors.emerald700 }]}>{sisa > 0 ? 'Sisa' : 'Lunas'}</Text>
                                    {sisa > 0 ? <Text style={[s.unitItemVal, { color: theme.colors.rose700, fontFamily: theme.font.sansBold }]}>{formatRupiah(sisa)}</Text> : null}
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  );
                })}</React.Fragment>))
              )}
            </>
          ) : null}
        </>
      )}
      </ScrollView>
      <Modal visible={bulanPopup} transparent animationType="fade" onRequestClose={() => setBulanPopup(false)}>
        <View style={s.popupLatar}>
          <View style={s.popupPanel}>
            <View style={s.popupHead}>
              <Text style={s.popupJudul}>Pilih bulan</Text>
              <TouchableOpacity onPress={() => setBulanPopup(false)} activeOpacity={0.7} style={s.popupX}><Text style={s.popupXT}>✕</Text></TouchableOpacity>
            </View>
            <TouchableOpacity activeOpacity={0.75} style={[s.bulanOpsi, rekapBulan === '' && s.bulanOpsiOn]}
              onPress={() => { setRekapBulan(''); setRekapAktif(''); setBulanPopup(false); }}>
              <Text style={[s.bulanOpsiT, rekapBulan === '' && { color: theme.colors.white }]}>Semua bulan</Text>
              {rekapBulan === '' ? <Text style={{ color: theme.colors.white, fontFamily: theme.font.sansBlack, fontSize: 14 }}>✓</Text> : null}
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.75} style={[s.bulanOpsi, rekapLunas && s.bulanOpsiOn]}
              onPress={() => setRekapLunas((v) => !v)}>
              <Text style={[s.bulanOpsiT, rekapLunas && { color: theme.colors.white }]}>Tampilkan yang sudah lunas</Text>
              {rekapLunas ? <Text style={{ color: theme.colors.white, fontFamily: theme.font.sansBlack, fontSize: 14 }}>✓</Text> : null}
            </TouchableOpacity>
            <View style={s.tahunRow}>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t - 1)}><Text style={s.tahunBtnT}>‹</Text></TouchableOpacity>
              <Text style={s.tahunTeks}>{tahunPopup}</Text>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t + 1)}><Text style={s.tahunBtnT}>›</Text></TouchableOpacity>
            </View>
            <View style={s.blnGrid}>
              {['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'].map((lb, i) => {
                const b = `${tahunPopup}-${String(i + 1).padStart(2, '0')}`;
                const ada = daftarBulan.includes(b);
                const on = rekapBulan === b;
                return (
                  <TouchableOpacity key={lb} activeOpacity={0.75} disabled={!ada}
                    style={[s.blnSel, on && s.bulanOpsiOn]}
                    onPress={() => { setRekapBulan(b); setRekapAktif(''); setBulanPopup(false); }}>
                    <Text style={[s.blnSelT, !ada && { color: theme.colors.cc3ccd8 }, on && { color: theme.colors.white }]}>{lb}</Text>
                    <View style={[s.titik, bulanTunggakan.has(b) ? (on ? { backgroundColor: theme.colors.rose300 } : { backgroundColor: theme.colors.rose600 }) : { backgroundColor: 'transparent' }]} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
      {bayarTarget && data ? (
      <PopupBayarSetoran
          target={bayarTarget}
          data={{ pengirim: data.pengirim, barang: data.barang, setoran: data.setoran, pecahan: data.pecahan }}
          onClose={() => setBayarTarget(null)}
          onSaved={() => { setBayarTarget(null); load(); }}
          onBerubah={load}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stripRow: { flexDirection: 'row', alignItems: 'stretch' },
  stripCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  stripLabel: { fontSize: 11, fontFamily: theme.font.sansSemi, color: theme.colors.slate500, marginTop: 5, textAlign: 'center', lineHeight: 13 },
  stripVal: { fontFamily: theme.font.sansBlack, marginTop: 3, fontVariant: ['tabular-nums'], textAlign: 'center', letterSpacing: -0.3 },
  stripDivider: { width: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginVertical: 2 },
  stripGarisH: { height: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginHorizontal: 14, marginVertical: 10 },
  labaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  labaRowLabel: { fontSize: 11, fontFamily: theme.font.sansBold, color: theme.colors.slate500, textTransform: 'uppercase', letterSpacing: 0.6 },
  labaRowVal: { fontSize: 19, fontFamily: theme.font.sansBlack },
  warnStrip: { marginTop: 10, marginHorizontal: 10, backgroundColor: 'rgba(254,243,199,0.8)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  warnStripText: { fontSize: 12, fontFamily: theme.font.sansBold, color: theme.colors.amber800, textAlign: 'center' },
  avatar: { width: 46, height: 46, borderRadius: theme.radius.input, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: theme.colors.white, fontFamily: theme.font.sansBlack, fontSize: 19 },
  ongkosLine: { color: theme.colors.sky200, fontSize: 14, marginTop: 2 },
  ongkosVal: { color: theme.colors.white, fontFamily: theme.font.sansSemi },
  kosongBesar: { textAlign: 'center', color: theme.colors.slate400, fontSize: 15, lineHeight: 21 },
  kosong: { textAlign: 'center', color: theme.colors.slate400, fontStyle: 'italic', fontSize: 13 },
  pengirimCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 16, overflow: 'hidden', ...theme.shadowCard, paddingBottom: 14 },
  pengirimHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 15 },
  pengirimNama: { color: theme.colors.white, fontFamily: theme.font.sansBlack, fontSize: 21 },
  centenganBadge: { alignSelf: 'flex-start', backgroundColor: theme.colors.amber300, color: theme.colors.c78350f, fontSize: 10, fontFamily: theme.font.sansBlack, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', marginTop: 3 },
  headLabaLabel: { fontSize: 11, fontFamily: theme.font.sansSemi, color: theme.colors.white, textTransform: 'uppercase', letterSpacing: 0.8 },
  headLabaVal: { fontFamily: theme.font.sansBlack, fontSize: 15, color: theme.colors.white, fontVariant: ['tabular-nums'], marginTop: 1 },
  thRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.42)', borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  subHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 12, marginTop: 14, marginBottom: 6 },
  subHeadText: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate500, textTransform: 'uppercase', letterSpacing: 0.6 },
  th: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate600, textTransform: 'uppercase', letterSpacing: 0.5 },
  tdRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  td: { fontSize: 16, color: theme.colors.slate800, fontVariant: ['tabular-nums'] },
  tfRow: { backgroundColor: 'rgba(248,250,252,0.85)' },
  tfLabel: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate500, textTransform: 'uppercase', textAlign: 'right', paddingRight: 10 },
  cNo: { width: 28, textAlign: 'center' },
  cBarang: { width: 86 },
  cQty: { width: 48 },
  cModalKg: { width: 88 },
  cModalTot: { width: 118 },
  labaBarang: { fontSize: 13, fontFamily: theme.font.sansBlack, textAlign: 'left', fontVariant: ['tabular-nums'], marginTop: 2 },
  cJual: { width: 118 },
  emptyCell: { fontSize: 14, fontStyle: 'italic', color: theme.colors.slate400, textAlign: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  tagihanBox: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: theme.radius.input, paddingHorizontal: 16, paddingVertical: 13 },
  tagihanHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tagihanLabel: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.c57534e, textTransform: 'uppercase', letterSpacing: 0.7 },
  badge: { fontSize: 11, fontFamily: theme.font.sansBold, paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill, overflow: 'hidden' },
  tagihanVal: { fontSize: 26, fontFamily: theme.font.sansBlack, color: theme.colors.slate900, marginTop: 3, fontVariant: ['tabular-nums'] },
  tagihanSisa: { fontSize: 13, fontFamily: theme.font.sansSemi, color: theme.colors.orange700, marginTop: 2 },
  tagihanDetail: { fontSize: 13, color: theme.colors.c57534e, marginTop: 2 },
  rekapLabel: { fontSize: 11, fontFamily: theme.font.sansSemi, color: theme.colors.slate500, textTransform: 'uppercase', letterSpacing: 0.8 },
  rekapTotal: { fontSize: 26, fontFamily: theme.font.sansBlack, color: theme.colors.rose700, marginTop: 4, fontVariant: ['tabular-nums'] },
  rekapSub: { fontSize: 12, color: theme.colors.slate500, marginTop: 5 },
  rekapSubB: { fontFamily: theme.font.sansBlack, color: theme.colors.slate900 },
  waBtn: { width: 44, height: 44, borderRadius: theme.radius.pill, backgroundColor: theme.colors.emerald600, alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  grupHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 8, paddingHorizontal: 2 },
  grupHeadT: { fontSize: 13, fontFamily: theme.font.sansBlack, color: theme.colors.navy, textTransform: 'uppercase', letterSpacing: 0.6 },
  grupHeadGaris: { flex: 1, height: 1, backgroundColor: 'rgba(11,47,91,0.12)' },
  grupHeadSisa: { fontSize: 12, fontFamily: theme.font.sansBold, color: theme.colors.rose700 },
  kartuSorot: { borderColor: theme.colors.amber500, borderWidth: 2.5, backgroundColor: theme.colors.amber50 },
  lompatBtn: { alignSelf: 'flex-start', backgroundColor: theme.colors.biruLembut, borderRadius: theme.radius.pill, paddingHorizontal: 12, paddingVertical: 7, marginTop: 8 },
  lompatBtnT: { fontSize: 13, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  popupLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  popupPanel: { backgroundColor: theme.colors.white, borderRadius: theme.radius.glass, padding: 20, width: '100%', maxWidth: 380 },
  popupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  popupJudul: { fontSize: 19, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  popupX: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  popupXT: { fontSize: 16, color: theme.colors.slate400, fontFamily: theme.font.sansBold },
  tahunRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 2 },
  tahunBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: theme.colors.slate100, alignItems: 'center', justifyContent: 'center' },
  tahunBtnT: { fontSize: 19, color: theme.colors.slate700, fontFamily: theme.font.sansBold },
  tahunTeks: { fontSize: 17, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  blnGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  blnSel: { width: '31.5%', backgroundColor: theme.colors.slate100, borderRadius: theme.radius.input, paddingTop: 11, paddingBottom: 8, alignItems: 'center', marginBottom: 8 },
  blnSelT: { fontSize: 15, fontFamily: theme.font.sansBold, color: theme.colors.slate800 },
  titik: { width: 5, height: 5, borderRadius: theme.radius.pill, marginTop: 3 },
  bulanOpsi: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.slate100, borderRadius: theme.radius.input, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
  bulanOpsiOn: { backgroundColor: theme.colors.slate700 },
  bulanOpsiT: { fontSize: 15, fontFamily: theme.font.sansBold, color: theme.colors.slate800 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  segment: { flex: 1, flexDirection: 'row', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.pill, padding: 3, height: 38, ...theme.shadowCard },
  segmentBtn: { flex: 1, borderRadius: theme.radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentBtnOn: { backgroundColor: theme.colors.slate700 },
  segmentText: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate600 },
  toolBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  bulanBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, height: 38, width: 122, paddingHorizontal: 2, ...theme.shadowCard },
  bulanBtn: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
  bulanBtnT: { fontSize: 16, fontFamily: theme.font.sansBold, color: theme.colors.slate700 },
  bulanTeks: { fontSize: 13, fontFamily: theme.font.sansSemi, color: theme.colors.slate700 },
  bulanNama: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate500, textAlign: 'center', marginTop: 2, marginBottom: 12 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  namaChip: { width: '31.5%', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.6)', borderWidth: 1, borderColor: 'rgba(11,47,91,0.08)', borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 9 },
  chipAvatar: { width: 26, height: 26, borderRadius: theme.radius.input, alignItems: 'center', justifyContent: 'center' },
  chipAvatarText: { color: theme.colors.white, fontSize: 13, fontFamily: theme.font.sansBlack },
  namaChipOn: { backgroundColor: theme.colors.slate700, borderColor: theme.colors.slate700 },
  namaChipText: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate800, textAlign: 'center' },
  petunjuk: { fontSize: 13, fontStyle: 'italic', color: theme.colors.slate500, textAlign: 'center', paddingVertical: 6 },
  unitCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 10, overflow: 'hidden', ...theme.shadowCard },
  unitHead: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(248,250,252,0.85)', paddingHorizontal: 15, paddingVertical: 11 },
  unitPanah: { fontSize: 10, color: theme.colors.slate500 },
  unitTgl: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  unitStatus: { fontSize: 12, marginTop: 1 },
  unitStatus2: { fontSize: 12, color: theme.colors.slate500, marginTop: 1 },
  unitTotal: { fontSize: 15, fontFamily: theme.font.sansBlack, color: theme.colors.slate900, fontVariant: ['tabular-nums'] },
  unitBody: { paddingHorizontal: 15, paddingVertical: 9, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.07)' },
  unitRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 2.5 },
  unitItem: { flex: 1, fontSize: 12, color: theme.colors.slate700 },
  unitItemVal: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate900, fontVariant: ['tabular-nums'] },
  unitBayar: { flex: 1, fontSize: 12, color: theme.colors.emerald700 },
  inputModal: { backgroundColor: theme.colors.slate100, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5, fontSize: 15, fontFamily: theme.font.sansSemi, color: theme.colors.slate800, width: 78 },
  inputModalKunci: { backgroundColor: 'transparent', textAlign: 'left', paddingHorizontal: 0 },
  namaPangkat: { flexDirection: 'row', alignItems: 'flex-start' },
  modalPangkat: { fontSize: 10, fontFamily: theme.font.sansBold, color: theme.colors.slate400, lineHeight: 12, marginLeft: 2, marginTop: 1 },
  btnBayarNota: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.pill, paddingHorizontal: 13, paddingVertical: 7, shadowColor: theme.colors.navy, shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  btnBayarNotaTeks: { color: theme.colors.white, fontSize: 13, fontFamily: theme.font.sansBlack },
  ketBadge: { backgroundColor: theme.colors.white, borderWidth: 1, borderColor: theme.colors.stone300, color: theme.colors.stone800, fontSize: 11, fontFamily: theme.font.sansBold, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden' },
  pecahPanel: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderColor: theme.colors.slate200, backgroundColor: theme.colors.slate50, borderRadius: theme.radius.input, padding: 14, gap: 8 },
  pecahJudul: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.slate900 },
  pecahBaris: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pecahLabel: { width: 52, fontSize: 13, color: theme.colors.slate600 },
  pecahInput: { flex: 1, backgroundColor: theme.colors.white, borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, fontSize: 14, color: theme.colors.slate900 },
  pecahBtn: { backgroundColor: theme.colors.white, borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: theme.radius.pill, paddingHorizontal: 13, paddingVertical: 8 },
  pecahBtnNavy: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.pill, paddingHorizontal: 13, paddingVertical: 8 },
  pecahBtnTeks: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate700 },
  pecahPeringatan: { fontSize: 12, color: theme.colors.amber700 },
  unitSisaBox: { borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.07)', marginTop: 5, paddingTop: 5 },
});
