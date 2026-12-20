import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, TransaksiPengecer, UangMakanAbsen, UangMakanBayar } from '../lib/types';
import { formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { bayarTrx, buatAlokasi, buatLapakBayar, sisaTrx, type HasilAlokasi, makanHarianMap } from '../lib/hitung';
import { AppHeader, GlassCard, StateView, TabKartuDua, screenStyles } from '../components/common';
import { PhIcon, RiIcon } from '../components/icons';
import { UangMakanIsi } from './UangMakanScreen';
import { theme } from '../theme';

// Ukuran pasti nilai strip dari panjang teks (pola Dashboard & Penjualan).
const ukuranStrip = (n: number) => {
  const t = formatRupiah(n).length;
  return t <= 10 ? 19 : t <= 12 ? 17.5 : t <= 14 ? 15.5 : 14.5;
};
// Ukuran pasti angka tabel rincian dari panjang teks: total sebulan
// bisa >= Rp100jt (11+ huruf) dan dulu terpotong digitnya di kolom
// ~90px huruf 15 (audit 21 Des temuan 13).
const ukuranAngka = (n: number, dasar: number) => {
  const t = formatAngka(n).length;
  return t <= 10 ? dasar : t <= 12 ? dasar - 1.5 : t <= 14 ? dasar - 3 : dasar - 4;
};
// Warna laba final (Jamalul 18 Des): laba lunas hijau, masih omset
// amber, rugi merah — rugi tetap merah walau belum lunas.
const warnaLaba = (untung: number, semuaLunas: boolean) =>
  untung < 0 ? '#dc2626' : semuaLunas ? '#047857' : '#d97706';

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const bulanLabel = (key: string) => `${NAMA_BULAN[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

interface HariRow { key: string; jual: number; modal: number; ongkos: number; makan: number; bayar: number; kurang: number; untung: number; semuaLunas: boolean; }
interface BulanRow { key: string; label: string; hari: number; untung: number; }
interface Data {
  trx: TransaksiPengecer[]; barang: BarangMasuk[]; pengirim: Pengirim[]; diluar: Diluar[];
  makan: UangMakanBayar[]; absen: UangMakanAbsen[]; alok: HasilAlokasi;
  lapakBayar: Map<string, number>; pecahan: PecahanNota[];
}

/**
 * Laba mengikuti web persis (view 'laba'):
 *  - "Laba per bulan": Bulan | Hari | Laba; baris bulan bisa diketuk untuk memilih bulan.
 *  - "Rincian per hari": Tanggal | Hasil penjualan | Modal | Ongkos | Sudah dibayar |
 *    Belum Dibayar | Laba + footer Total, dengan pemilih bulan di kepala kartu.
 * Rumus hariDetail() web: modal = Σ barang.modal × qty hari itu; ongkos = Σ ongkos
 * pengirim non-Centengan; untung = (semua lunas ? bayar : jual) − modal − ongkos − makan.
 * Uang makan per hari disebar dari periode pemberian persis web
 * (makanHarianMap di hitung.ts).
 *
 * Tampilan diseragamkan dengan Penjualan & Nota (perintah Jamalul 9 Des 11:26),
 * lalu disederhanakan atas koreksinya 11:31–11:37; seluruh kolom tabel
 * Rincian RATA KIRI persis web (sebelumnya rata kanan).
 * Perintah Jamalul 9 Des 19:58 mengubah dua hal: (1) layar ini kini punya
 * DUA TAB seragam Nota/Bon (TabKartuDua) — "Laba" dan "Uang Makan" (menu
 * Uang Makan pindah ke sini; ubin Dashboard membuka tab itu langsung);
 * (2) kotak atas "Laba per bulan" menjadi STRIP 3 KOTAK seperti Penjualan
 * (Penjualan | Modal + Ongkos | Laba periode terpilih) dengan baris
 * periode yang membuka pemilih bulan-tahun yang sama.
 * Pemilih yang sama juga memuat pilihan cepat "Seminggu terakhir" dan
 * "2 minggu terakhir" (perintah Jamalul 9 Des 11:38): rincian & kartu
 * atas menampilkan rentang hari itu dengan rumus per hari yang sama.
 * Logika & angka tidak berubah.
 */
export default function LabaScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  // Dua tab seragam Nota & Bon (perintah Jamalul 9 Des 19:58): Laba dan
  // Uang Makan — menu Uang Makan kini tinggal di sini.
  const [tab, setTab] = useState<'laba' | 'um'>('laba');
  useFocusEffect(useCallback(() => {
    if (route.params?.tab === 'um') {
      setTab('um');
      navigation.setParams({ tab: undefined });
    }
  }, [route.params?.tab, navigation]));
  const [data, setData] = useState<Data | null>(null);
  const [bulanPilih, setBulanPilih] = useState('');
  const [bulanPopup, setBulanPopup] = useState(false);
  const [tahunPopup, setTahunPopup] = useState(() => new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const refsRef = useRef<unknown[] | null>(null);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const [trx, barang, pengirim, diluar, pembayaran, makan, absen, rincian, pecahan] = await Promise.all([
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1500, { segar: paksa }),
        ambilTabel<BarangMasuk>('barang_masuk', 800, { segar: paksa }),
        ambilTabel<Pengirim>('pengirim', 400, { segar: paksa }),
        ambilTabel<Diluar>('diluar', 400, { segar: paksa }),
        ambilTabel<Pembayaran>('pembayaran', 1500, { segar: paksa }),
        ambilTabel<UangMakanBayar>('uang_makan_bayar', 300, { segar: paksa }),
        ambilTabel<UangMakanAbsen>('uang_makan_absen', 600, { segar: paksa }),
        ambilTabel<PembayaranRincian>('pembayaran_rincian', 2000, { segar: paksa }),
        ambilTabel<PecahanNota>('pecahan_nota', 400, { segar: paksa }),
      ]);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      // Tabel cache sama persis = tidak ada yang berubah; lewati
      // setData agar pindah menu tidak render + hitung ulang.
      const refs = [trx, barang, pengirim, diluar, pembayaran, makan, absen, rincian, pecahan];
      if (!paksa && refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
      refsRef.current = refs;
      setData({ trx, barang, pengirim, diluar, makan, absen, pecahan, alok: buatAlokasi(pembayaran, trx, diluar), lapakBayar: buatLapakBayar(rincian) });
    } catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const { bulanRows, hariRows, bulanAktif, modeRange, ringkas } = useMemo(() => {
    const kosong = { bulanRows: [] as BulanRow[], hariRows: [] as HariRow[], bulanAktif: '', modeRange: 0, ringkas: null as null | { label: string; hari: number; untung: number } };
    if (!data) return kosong;
    const today = hariIniISO();
    const makanMap = makanHarianMap(data.makan, data.absen, today);
    // Satu baris rincian per tanggal — rumus hariDetail() web, dipakai untuk
    // mode bulan maupun mode rentang (seminggu / 2 minggu terakhir).
    const hariBarang = new Map(data.barang.map((b) => [b.id, b.hari]));
    // Hari transaksi mengikuti tanggal barang, bukan tanggal ambil
    // (kolom hari transaksi) — sama seperti barisHari di bawah.
    const hariTrx = (t: (typeof data.trx)[number]) => hariBarang.get(t.barang_masuk_id ?? '') || t.hari || '';
    const barisHari = (d: string): HariRow => {
      const t = data.trx.filter((x) => (hariBarang.get(x.barang_masuk_id ?? '') || x.hari) === d);
      const jual = t.reduce((a, x) => a + (Number(x.total) || 0), 0);
      const bayar = t.reduce((a, x) => a + bayarTrx(x, data.alok, data.lapakBayar), 0);
      // Barang terpecah nota: modal = Σ modal pecahan × qty pecahan.
      // Web mencapai angka sama lewat syncModal (barang.modal menjadi
      // rata-rata tertimbang); membaca pecahannya langsung membuat
      // pecahan lama yang belum tersinkron ikut benar (30/11).
      const modal = data.barang.filter((b) => b.hari === d).reduce((a, b) => {
        const pcs = data.pecahan.filter((pc) => pc.barang_masuk_id === b.id);
        return a + (pcs.length
          ? pcs.reduce((t, pc) => t + (Number(pc.modal) || 0) * (Number(pc.qty) || 0), 0)
          : (Number(b.modal) || 0) * (Number(b.qty) || 0));
      }, 0);
      const ongkos = data.pengirim.filter((p) => p.hari === d && p.jenis !== 'Centengan').reduce((a, p) => a + (Number(p.ongkos) || 0), 0);
      const kurang = t.reduce((a, x) => a + sisaTrx(x, data.alok), 0);
      const makan = makanMap.get(d) ?? 0;
      const semuaLunas = t.length > 0 && t.every((x) => sisaTrx(x, data.alok) <= 0);
      return { key: d, jual, modal, ongkos, makan, bayar, kurang, semuaLunas, untung: (semuaLunas ? bayar : jual) - modal - ongkos - makan };
    };
    const hariDetail = (m: string): HariRow[] => {
      const days = new Set<string>();
      for (const t of data.trx) { const h = hariTrx(t); if (h && h <= today && h.startsWith(m)) days.add(h); }
      for (const b of data.barang) if (b.hari && b.hari <= today && b.hari.startsWith(m)) days.add(b.hari);
      for (const p of data.pengirim) if (p.hari && p.hari <= today && p.hari.startsWith(m)) days.add(p.hari);
      for (const x of data.diluar) if (x.hari && x.hari <= today && x.hari.startsWith(m)) days.add(x.hari);
      for (const d of makanMap.keys()) if (d.startsWith(m)) days.add(d);
      return [...days].sort().map(barisHari);
    };
    const bulanSet = new Set<string>();
    for (const t of data.trx) { const h = hariTrx(t); if (h && h <= today) bulanSet.add(h.slice(0, 7)); }
    for (const b of data.barang) if (b.hari && b.hari <= today) bulanSet.add(b.hari.slice(0, 7));
    for (const p of data.pengirim) if (p.hari && p.hari <= today) bulanSet.add(p.hari.slice(0, 7));
    for (const x of data.diluar) if (x.hari && x.hari <= today) bulanSet.add(x.hari.slice(0, 7));
    for (const u of data.makan) if (u.tanggal && u.tanggal <= today) bulanSet.add(u.tanggal.slice(0, 7));
    const keys = [...bulanSet].sort();
    const rows: BulanRow[] = keys.map((m) => {
      const hd = hariDetail(m);
      const hariCatatan = new Set<string>();
      for (const t of data.trx) { const h = hariTrx(t); if (h && h <= today && h.startsWith(m)) hariCatatan.add(h); }
      for (const b of data.barang) if (b.hari && b.hari <= today && b.hari.startsWith(m)) hariCatatan.add(b.hari);
      for (const pp of data.pengirim) if (pp.hari && pp.hari <= today && pp.hari.startsWith(m)) hariCatatan.add(pp.hari);
      for (const x of data.diluar) if (x.hari && x.hari <= today && x.hari.startsWith(m)) hariCatatan.add(x.hari);
      return { key: m, label: bulanLabel(m), hari: hariCatatan.size, untung: hd.reduce((a, h) => a + h.untung, 0) };
    });
    const aktif = bulanPilih && keys.includes(bulanPilih) ? bulanPilih : (keys.length ? keys[keys.length - 1] : '');
    // Mode rentang (perintah Jamalul 9 Des 11:38): pilihan "Seminggu
    // terakhir" ('7H') / "2 minggu terakhir" ('14H') di pemilih — rincian
    // menampilkan hari-hari rentang itu (bisa lintas bulan), rumusnya sama.
    const range = bulanPilih === '7H' ? 7 : bulanPilih === '14H' ? 14 : 0;
    let rincian: HariRow[];
    let ring: { label: string; hari: number; untung: number } | null;
    if (range) {
      const dt = new Date(today + 'T12:00:00');
      dt.setDate(dt.getDate() - (range - 1));
      const dari = dt.toLocaleDateString('sv-SE');
      const days = new Set<string>();
      for (const t of data.trx) { const h = hariTrx(t); if (h && h >= dari && h <= today) days.add(h); }
      for (const b of data.barang) if (b.hari && b.hari >= dari && b.hari <= today) days.add(b.hari);
      for (const p of data.pengirim) if (p.hari && p.hari >= dari && p.hari <= today) days.add(p.hari);
      for (const x of data.diluar) if (x.hari && x.hari >= dari && x.hari <= today) days.add(x.hari);
      for (const d of makanMap.keys()) if (d >= dari && d <= today) days.add(d);
      rincian = [...days].sort().map(barisHari);
      ring = { label: range === 7 ? 'Seminggu terakhir' : '2 minggu terakhir', hari: rincian.length, untung: rincian.reduce((a, h) => a + h.untung, 0) };
    } else {
      rincian = aktif ? hariDetail(aktif) : [];
      const br = rows.find((r) => r.key === aktif);
      ring = br ? { label: br.label, hari: br.hari, untung: br.untung } : null;
    }
    return { bulanRows: [...rows].reverse(), hariRows: rincian, bulanAktif: aktif, modeRange: range, ringkas: ring };
  }, [data, bulanPilih]);

  const tot = hariRows.reduce((a, h) => ({
    jual: a.jual + h.jual, modal: a.modal + h.modal, ongkos: a.ongkos + h.ongkos, makan: a.makan + h.makan,
    bayar: a.bayar + h.bayar, kurang: a.kurang + h.kurang, untung: a.untung + h.untung,
  }), { jual: 0, modal: 0, ongkos: 0, makan: 0, bayar: 0, kurang: 0, untung: 0 });
  const periodeLunas = hariRows.length > 0 && hariRows.every((h) => h.semuaLunas);
  const labaColor = warnaLaba(tot.untung, periodeLunas);
  // Kartu atas hanya menampilkan periode terpilih saja (perintah Jamalul
  // 9 Des 11:37) — satu baris, tidak memanjang seiring bulan bertambah.
  const bulanIni = ringkas;
  const daftarBulan = useMemo(() => bulanRows.map((b) => b.key), [bulanRows]);
  const bukaPilihBulan = () => {
    if (bulanAktif) setTahunPopup(Number(bulanAktif.slice(0, 4)));
    setBulanPopup(true);
  };

  const tabKartu = (
      <View style={s.tabWrap}>
        <TabKartuDua
          aktif={tab}
          onPilih={(id) => setTab(id as 'laba' | 'um')}
          opsi={[
            { id: 'laba', label: 'Laba', sub: 'Per bulan & rincian harian', icon: <PhIcon name="chart-line-up" size={17} color={tab === 'laba' ? '#fff' : '#475569'} /> },
            { id: 'um', label: 'Uang Makan', sub: 'Anak buah & rekap kehadiran', icon: <RiIcon name="hand-coin-fill" size={17} color={tab === 'um' ? '#fff' : '#475569'} /> },
          ]}
        />
      </View>
  );
  return (
    <View style={screenStyles.root}>
      <AppHeader sticky />
      {tab === 'um' ? <UangMakanIsi header={tabKartu} /> : (
      <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
      {tabKartu}
      <StateView loading={loading && !data} error={error} onRetry={() => load(true)} />

      {/* Laba per bulan — strip 3 kotak seperti Penjualan (perintah
          Jamalul 9 Des 19:58): Penjualan | Modal + Ongkos | Laba untuk
          periode terpilih; baris periode di atasnya membuka pemilih. */}
      <GlassCard style={{ paddingVertical: 14, paddingHorizontal: 4, marginBottom: 16 }}>
        <TouchableOpacity activeOpacity={0.7} onPress={bukaPilihBulan} style={s.periodeRow}>
          <Text style={s.periodeLabel}>{bulanIni ? bulanIni.label : 'Pilih periode'}</Text>
          {bulanIni ? <Text style={s.periodeHari}>{bulanIni.hari} hari</Text> : null}
          <Text style={s.bulanCaret}>▾</Text>
        </TouchableOpacity>
        <View style={s.labaRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <PhIcon name="chart-line-up" size={19} color={labaColor} />
            <Text style={s.labaRowLabel}>Laba</Text>
          </View>
          <Text style={[s.labaRowVal, { color: labaColor, fontSize: formatRupiah(tot.untung).length > 15 ? 20 : 24 }]} numberOfLines={1}>{formatRupiah(tot.untung)}</Text>
        </View>
        <View style={s.stripGarisH} />
        <View style={s.stripRow}>
          <View style={s.stripCell}>
            <Text style={s.stripLabel}>Penjualan</Text>
            <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranStrip(tot.jual) }]} numberOfLines={1}>{formatRupiah(tot.jual)}</Text>
          </View>
          <View style={s.stripDivider} />
          <View style={s.stripCell}>
            <Text style={s.stripLabel}>Modal/Ongkos/UM</Text>
            <Text style={[s.stripVal, { color: '#b45309', fontSize: ukuranStrip(tot.modal + tot.ongkos + tot.makan) }]} numberOfLines={1}>{formatRupiah(tot.modal + tot.ongkos + tot.makan)}</Text>
          </View>
        </View>
      </GlassCard>

      {/* Rincian per hari — persis tabel web, termasuk kolom Ongkos */}
      <GlassCard style={{ padding: 0, overflow: 'hidden' }}>
        <View style={s.rinciHead}>
          <Text style={s.cardTitle2}>Rincian per hari</Text>
          {bulanAktif ? (
            <TouchableOpacity style={s.bulanBox} activeOpacity={0.7} onPress={bukaPilihBulan}>
              <Text style={s.bulanTeks}>{modeRange && ringkas ? ringkas.label : bulanLabel(bulanAktif)}</Text>
              <Text style={s.bulanCaret}>▾</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View>
            <View style={[s.thRow, { paddingHorizontal: 20 }]}>
              <Text style={[s.th, s.cTgl, s.thTengah]}>Tanggal</Text>
              <Text style={[s.th, s.cNum, s.thTengah]}>Hasil penjualan</Text>
              <Text style={[s.th, s.cNum, s.thTengah]}>Modal</Text>
              <Text style={[s.th, s.cOngkos, s.thTengah]}>Ongkos</Text>
              <Text style={[s.th, s.cOngkos, s.thTengah]}>Uang makan</Text>
              <Text style={[s.th, s.cNum, s.thTengah]}>Sudah dibayar</Text>
              <Text style={[s.th, s.cNum, s.thTengah]}>Belum Dibayar</Text>
              <Text style={[s.th, s.cNum, s.thTengah]}>Laba</Text>
            </View>
            {hariRows.length === 0 ? <Text style={[s.emptyData, { paddingHorizontal: 20, textAlign: 'left' }]}>Belum ada data di periode ini.</Text> : hariRows.map((h) => (
              <View key={h.key} style={[s.tdRow, { paddingHorizontal: 20 }]}>
                <Text style={[s.td, s.cTgl, { fontWeight: '600' }]}>{formatTanggal(h.key)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cNum, { fontSize: ukuranAngka(h.jual, 14.5) }]}>{formatAngka(h.jual)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cNum, { fontSize: ukuranAngka(h.modal, 14.5) }]}>{formatAngka(h.modal)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cOngkos, { fontSize: ukuranAngka(h.ongkos, 14.5) }]}>{formatAngka(h.ongkos)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cOngkos, { fontSize: ukuranAngka(h.makan, 14.5) }]}>{formatAngka(h.makan)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cNum, { color: '#047857', fontSize: ukuranAngka(h.bayar, 14.5) }]}>{formatAngka(h.bayar)}</Text>
                <Text numberOfLines={1} style={[s.td, s.cNum, { color: '#be123c', fontSize: ukuranAngka(h.kurang, 14.5) }]}>{formatAngka(h.kurang)}</Text>
                <Text numberOfLines={1} style={[s.tdLaba, s.cNum, { color: warnaLaba(h.untung, h.semuaLunas), fontSize: ukuranAngka(h.untung, 15.5) }]}>{formatAngka(h.untung)}</Text>
              </View>
            ))}
            {bulanAktif ? (
              <View style={[s.tdRow, s.totalRow, { paddingHorizontal: 20 }]}>
                <Text style={[s.tfLabel, s.cTgl]}>Total</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cNum, { fontSize: ukuranAngka(tot.jual, 15) }]}>{formatAngka(tot.jual)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cNum, { fontSize: ukuranAngka(tot.modal, 15) }]}>{formatAngka(tot.modal)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cOngkos, { fontSize: ukuranAngka(tot.ongkos, 15) }]}>{formatAngka(tot.ongkos)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cOngkos, { fontSize: ukuranAngka(tot.makan, 15) }]}>{formatAngka(tot.makan)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cNum, { fontSize: ukuranAngka(tot.bayar, 15) }]}>{formatAngka(tot.bayar)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cNum, { fontSize: ukuranAngka(tot.kurang, 15) }]}>{formatAngka(tot.kurang)}</Text>
                <Text numberOfLines={1} style={[s.tdBulan, s.cNum, { color: labaColor, fontSize: ukuranAngka(tot.untung, 15) }]}>{formatAngka(tot.untung)}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </GlassCard>
      </ScrollView>
      )}

      {/* Pemilih bulan-tahun ringkas — sama dengan Rekap Nota: panah tahun +
          kisi 12 bulan; bulan tanpa data pudar & tidak bisa diketuk. */}
      <Modal visible={bulanPopup} transparent animationType="fade" onRequestClose={() => setBulanPopup(false)}>
        <View style={s.popupLatar}>
          <View style={s.popupPanel}>
            <View style={s.popupHead}>
              <Text style={s.popupJudul}>Pilih bulan</Text>
              <TouchableOpacity onPress={() => setBulanPopup(false)} activeOpacity={0.7} style={s.popupX}><Text style={s.popupXT}>✕</Text></TouchableOpacity>
            </View>
            {([['7H', 'Seminggu terakhir'], ['14H', '2 minggu terakhir']] as const).map(([k, lb]) => {
              const on = bulanPilih === k;
              return (
                <TouchableOpacity key={k} activeOpacity={0.75} style={[s.bulanOpsi, on && s.bulanOpsiOn]}
                  onPress={() => { setBulanPilih(k); setBulanPopup(false); }}>
                  <Text style={[s.bulanOpsiT, on && { color: '#fff' }]}>{lb}</Text>
                  {on ? <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>✓</Text> : null}
                </TouchableOpacity>
              );
            })}
            <View style={s.tahunRow}>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t - 1)}><Text style={s.tahunBtnT}>‹</Text></TouchableOpacity>
              <Text style={s.tahunTeks}>{tahunPopup}</Text>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t + 1)}><Text style={s.tahunBtnT}>›</Text></TouchableOpacity>
            </View>
            <View style={s.blnGrid}>
              {['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'].map((lb, i) => {
                const b = `${tahunPopup}-${String(i + 1).padStart(2, '0')}`;
                const ada = daftarBulan.includes(b);
                const on = !modeRange && bulanAktif === b;
                return (
                  <TouchableOpacity key={lb} activeOpacity={0.75} disabled={!ada}
                    style={[s.blnSel, on && s.blnSelOn]}
                    onPress={() => { setBulanPilih(b); setBulanPopup(false); }}>
                    <Text style={[s.blnSelT, !ada && { color: '#c3ccd8' }, on && { color: '#fff' }]}>{lb}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  tabWrap: { marginBottom: 16 },
  periodeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingBottom: 10 },
  periodeLabel: { fontSize: 15, fontWeight: '800', color: theme.colors.navy },
  periodeHari: { fontSize: 12.5, color: '#64748b', fontWeight: '600' },
  labaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  labaRowLabel: { fontSize: 15, fontFamily: theme.font.sansBlack, color: '#0f172a' },
  labaRowVal: { fontSize: 24, fontFamily: theme.font.sansBlack, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  stripGarisH: { height: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginHorizontal: 14, marginVertical: 10 },
  stripRow: { flexDirection: 'row', alignItems: 'stretch' },
  stripCell: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  stripDivider: { width: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginVertical: 2 },
  stripLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748b', marginTop: 5, textAlign: 'center', lineHeight: 13 },
  stripVal: { fontFamily: theme.font.sansBlack, marginTop: 3, fontVariant: ['tabular-nums'], textAlign: 'center', letterSpacing: -0.3 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: '#0f172a', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  cardTitle2: { fontSize: 15.5, fontWeight: '800', color: '#0f172a' },
  rinciHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  bulanBox: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, height: 38, paddingHorizontal: 12, ...theme.shadowCard },
  bulanTeks: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  bulanCaret: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  thRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10, backgroundColor: 'rgba(255,255,255,0.42)' },
  thTengah: { textAlign: 'center', paddingRight: 12 },
  th: { fontSize: 12, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  tdRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 9, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  tdRowAktif: { backgroundColor: 'rgba(51,65,85,0.08)' },
  totalRow: { borderTopWidth: 2, borderTopColor: 'rgba(11,47,91,0.15)', backgroundColor: 'rgba(255,255,255,0.5)' },
  td: { fontSize: 14.5, color: '#334155', fontVariant: ['tabular-nums'] },
  tdBulan: { fontSize: 15, fontWeight: '600', color: theme.colors.ink, fontVariant: ['tabular-nums'] },
  tdLaba: { fontFamily: theme.font.sansBlack, fontSize: 15.5, fontVariant: ['tabular-nums'] },
  tfLabel: { fontSize: 11, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  cTgl: { width: 64 },
  // Semua kolom rincian RATA KIRI persis web (perintah Jamalul 9 Des 11:33).
  cNum: { width: 110, textAlign: 'right', paddingRight: 12 },
  cOngkos: { width: 92, textAlign: 'right', paddingRight: 12 },
  emptyData: { textAlign: 'center', fontStyle: 'italic', color: '#94a3b8', fontSize: 13, paddingVertical: 14 },
  // Popup pemilih bulan-tahun — sama dengan popup Rekap Nota.
  popupLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  popupPanel: { backgroundColor: '#ffffff', borderRadius: 28, padding: 20, width: '100%', maxWidth: 380 },
  popupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  popupJudul: { fontSize: 19, fontWeight: '800', color: '#0b2f5b' },
  popupX: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  popupXT: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },
  bulanOpsi: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
  bulanOpsiOn: { backgroundColor: '#334155' },
  bulanOpsiT: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  tahunRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 2 },
  tahunBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  tahunBtnT: { fontSize: 19, color: '#334155', fontWeight: '700' },
  tahunTeks: { fontSize: 17, fontWeight: '800', color: '#0b2f5b' },
  blnGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  blnSel: { width: '31.5%', backgroundColor: '#f1f5f9', borderRadius: 14, paddingVertical: 12, alignItems: 'center', marginBottom: 8 },
  blnSelOn: { backgroundColor: '#334155' },
  blnSelT: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
});
