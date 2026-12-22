import { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, TransaksiPengecer, UangMakanAbsen, UangMakanBayar } from '../lib/types';
import { formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { bayarTrx, buatAlokasi, buatLapakBayar, hitungLabaPerBulan, sisaTrx, type HasilAlokasi, type LabaBulanRow, makanHarianMap } from '../lib/hitung';
import { AppHeader, GlassCard, StateView, TabKartuDua, screenStyles } from '../components/common';
import { FaIcon, PhIcon, RiIcon } from '../components/icons';
import { UangMakanIsi } from './UangMakanScreen';
import { theme } from '../theme';

// Ukuran pasti nilai strip dari panjang teks (pola Dashboard & Penjualan).
const ukuranStrip = (n: number) => {
  const t = formatRupiah(n).length;
  return t <= 10 ? 19 : t <= 12 ? 17.5 : t <= 14 ? 15.5 : 14.5;
};
// Warna laba final (Jamalul 18 Des): laba lunas hijau, masih omzet
// amber, rugi merah — rugi tetap merah walau belum lunas.
const warnaLaba = (untung: number, semuaLunas: boolean) =>
  untung < 0 ? '#dc2626' : semuaLunas ? '#047857' : '#d97706';

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const bulanLabel = (key: string) => `${NAMA_BULAN[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

interface HariRow { key: string; jual: number; modal: number; ongkos: number; makan: number; bayar: number; kurang: number; untung: number; semuaLunas: boolean; adaJual: boolean; }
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
 * lalu disederhanakan atas koreksinya 11:31–11:37; kolom angka tabel
 * Rincian rata kanan, header rata tengah (rapihan manual Jamalul
 * 20 Des).
 * Perintah Jamalul 9 Des 19:58 mengubah dua hal: (1) layar ini kini punya
 * DUA TAB seragam Nota/Bon (TabKartuDua) — "Laba" dan "Uang Makan" (menu
 * Uang Makan pindah ke sini; ubin Uang Makan Dashboard dihapus 22 Des 2026);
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
      navigation.setParams({ tab: undefined, nonce: undefined });
    }
  }, [route.params?.tab, route.params?.nonce, navigation]));
  const [data, setData] = useState<Data | null>(null);
  const [bulanPilih, setBulanPilih] = useState('');
  const [bulanPopup, setBulanPopup] = useState(false);
  const [tahunPopup, setTahunPopup] = useState(() => new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  // Kartu tanggal yang rinciannya terbuka (ketuk kartu untuk buka/tutup).
  const [kartuBuka, setKartuBuka] = useState<Set<string>>(new Set());
  // Urutan kartu tanggal (tombol di atas, pola Nota/Bon): lama = tanggal
  // terlama dulu (bawaan), baru = terbaru dulu.
  const [urutKartu, setUrutKartu] = useState<'lama' | 'baru'>('lama');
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
    const kosong = { bulanRows: [] as LabaBulanRow[], hariRows: [] as HariRow[], bulanAktif: '', modeRange: 0, ringkas: null as null | { label: string; hari: number; untung: number } };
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
      return { key: d, jual, modal, ongkos, makan, bayar, kurang, semuaLunas, adaJual: t.length > 0, untung: (semuaLunas ? bayar : jual) - modal - ongkos - makan };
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
    // Laba per bulan dari fungsi bersama di hitung.ts — rumus yang
    // sama persis dengan rincian harian di bawah dan Dashboard,
    // tidak dihitung ulang terpisah di layar ini. Hasilnya bulan
    // terbaru dulu.
    const rows = hitungLabaPerBulan(data, NAMA_BULAN, today);
    const keys = rows.map((r) => r.key).sort();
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
    return { bulanRows: rows, hariRows: rincian, bulanAktif: aktif, modeRange: range, ringkas: ring };
  }, [data, bulanPilih]);

  const tot = hariRows.reduce((a, h) => ({
    jual: a.jual + h.jual, modal: a.modal + h.modal, ongkos: a.ongkos + h.ongkos, makan: a.makan + h.makan,
    bayar: a.bayar + h.bayar, kurang: a.kurang + h.kurang, untung: a.untung + h.untung,
  }), { jual: 0, modal: 0, ongkos: 0, makan: 0, bayar: 0, kurang: 0, untung: 0 });
  const periodeLunas = hariRows.some((h) => h.adaJual)
    && hariRows.every((h) => !h.adaJual || h.semuaLunas);
  const labaColor = warnaLaba(tot.untung, periodeLunas);
  // Kartu atas hanya menampilkan periode terpilih saja (perintah Jamalul
  // 9 Des 11:37) — satu baris, tidak memanjang seiring bulan bertambah.
  const bulanIni = ringkas;
  const daftarBulan = useMemo(() => bulanRows.map((b) => b.key), [bulanRows]);
  // Tampilan kartu mengikuti urutan terpilih; angka & total tidak berubah.
  const hariTampil = urutKartu === 'lama' ? hariRows : [...hariRows].reverse();
  const semuaKartuTerbuka = hariRows.length > 0 && hariRows.every((h) => kartuBuka.has(h.key));
  const toggleSemuaKartu = () => setKartuBuka(semuaKartuTerbuka ? new Set() : new Set(hariRows.map((h) => h.key)));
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
      <GlassCard radius={theme.radius.card} style={{ paddingVertical: 14, paddingHorizontal: 4, marginBottom: 16 }}>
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

      {/* Rincian per hari — kartu per tanggal bisa diklik (Jamalul
          22 Des): ringkas tanggal + laba warna status, ketuk rincian
          Jual/Modal/Ongkos/UM terbuka. Tanpa geser menyamping. */}
      <View style={s.rinciHead}>
        <Text style={s.cardTitle2}>Rincian per hari</Text>
        {/* Tombol urutan + buka/tutup semua di atas kartu (Jamalul
            22 Des), pola & ikon yang sama dengan Nota/Bon. */}
        <TouchableOpacity style={s.toolBtn} activeOpacity={0.75}
          accessibilityRole="button" accessibilityLabel={urutKartu === 'lama' ? 'Urutkan terbaru dulu' : 'Urutkan terlama dulu'}
          onPress={() => setUrutKartu((u) => (u === 'lama' ? 'baru' : 'lama'))}>
          <PhIcon name={urutKartu === 'lama' ? 'caret-double-down' : 'caret-double-up'} size={17} color="#334155" />
        </TouchableOpacity>
        <TouchableOpacity style={s.toolBtn} activeOpacity={0.75}
          accessibilityRole="button" accessibilityLabel={semuaKartuTerbuka ? 'Tutup semua kartu' : 'Buka semua kartu'}
          onPress={toggleSemuaKartu}>
          <PhIcon name={semuaKartuTerbuka ? 'arrows-in-simple' : 'arrows-out-simple'} size={17} color="#334155" />
        </TouchableOpacity>
        {bulanAktif ? (
          <TouchableOpacity style={s.bulanBox} activeOpacity={0.7} onPress={bukaPilihBulan}>
            <Text style={s.bulanTeks}>{modeRange && ringkas ? ringkas.label : bulanLabel(bulanAktif)}</Text>
            <Text style={s.bulanCaret}>▾</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {hariRows.length === 0 ? (
        <GlassCard radius={theme.radius.card}><Text style={s.emptyData}>Belum ada data di periode ini.</Text></GlassCard>
      ) : hariTampil.map((h) => {
        const buka = kartuBuka.has(h.key);
        return (
          // Kartu sebelum dibuka lebih tinggi (Jamalul 22 Des).
          <GlassCard key={h.key} radius={theme.radius.card} style={{ paddingVertical: buka ? 14 : 21, paddingHorizontal: 18, marginBottom: 10 }}>
            <TouchableOpacity activeOpacity={0.7}
              accessibilityRole="button" accessibilityState={{ expanded: buka }}
              accessibilityLabel={`${formatTanggal(h.key)}, laba ${formatAngka(h.untung)}`}
              onPress={() => setKartuBuka((prev) => { const n = new Set(prev); if (n.has(h.key)) n.delete(h.key); else n.add(h.key); return n; })}>
              <View style={s.kartuHead}>
                <Text style={s.kartuTgl}>{formatTanggal(h.key)}</Text>
                <FaIcon name="chevron-down" size={13} color="#64748b" style={{ transform: [{ rotate: buka ? '180deg' : '0deg' }] }} />
                {/* Ikon laba yang sama dengan strip/tab (Jamalul 22 Des),
                    warnanya mengikuti status: hijau laba lunas, oranye
                    omzet, merah rugi — sama persis dengan nominalnya. */}
                <View style={s.kartuLabaWrap}>
                  <PhIcon name="chart-line-up" size={17} color={warnaLaba(h.untung, h.semuaLunas)} />
                  <Text numberOfLines={1} style={[s.kartuLaba, { color: warnaLaba(h.untung, h.semuaLunas) }]}>{formatAngka(h.untung)}</Text>
                </View>
              </View>
              {buka ? (
                <View style={s.kartuRinci}>
                  {/* 1 baris 2 nominal seperti Penjualan (Jamalul 22 Des):
                      Penjualan|Modal, Ongkos|Uang Makan, Sudah Bayar|
                      Belum Bayar. Keterangan teks + ikon yang sama dengan
                      ikon floating tab bawah, satu set Remix fill
                      (Penjualan shopping-cart, Modal file-edit seperti
                      ikon Nota, Ongkos truck, Uang Makan hand-coin),
                      kecuali Sudah Bayar wallet dan Belum Bayar
                      clock-countdown Phosphor persis strip Penjualan
                      (Jamalul 22 Des), warnanya tetap per keterangan.
                      Ikon+teks dan nominalnya satu baris di tiap sel
                      (Jamalul 22 Des): keterangan di kiri, nominal full
                      rata kanan tidak menyusut dan tidak patah. */}
                  {([
                    [[<RiIcon name="shopping-cart-2-fill" size={16} color="#0f172a" />, 'Penjualan', h.jual], [<RiIcon name="file-edit-fill" size={16} color="#9d174d" />, 'Modal', h.modal]],
                    [[<RiIcon name="truck-fill" size={16} color="#0f766e" />, 'Ongkos', h.ongkos], [<RiIcon name="hand-coin-fill" size={16} color="#b45309" />, 'Uang Makan', h.makan]],
                    [[<PhIcon name="wallet" size={16} color="#047857" />, 'Sudah Bayar', h.bayar], [<PhIcon name="clock-countdown" size={16} color="#be123c" />, 'Belum Bayar', h.kurang]],
                  ] as const).map((pasangan) => (
                    <View key={pasangan[0][1]} style={s.kartuRow}>
                      {pasangan.map(([ikon, lb, v]) => (
                        <View key={lb} style={s.kartuSel} accessibilityLabel={`${lb} ${formatAngka(v)}`}>
                          <View style={s.kartuLabelRow}>
                            {ikon}
                            <Text numberOfLines={1} style={s.kartuLabel}>{lb}</Text>
                          </View>
                          <Text numberOfLines={1} style={s.kartuVal}>{formatAngka(v)}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              ) : null}
            </TouchableOpacity>
          </GlassCard>
        );
      })}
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
  cardTitle2: { flex: 1, fontSize: 15.5, fontWeight: '800', color: '#0f172a' },
  rinciHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingBottom: 12 },
  toolBtn: { width: 38, height: 38, borderRadius: theme.radius.control, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  bulanBox: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.control, height: 38, paddingHorizontal: 12, ...theme.shadowCard },
  bulanTeks: { fontSize: 13, fontWeight: '700', color: '#1e293b' },
  bulanCaret: { fontSize: 12, fontWeight: '700', color: '#64748b' },
  kartuHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kartuTgl: { fontSize: 15.5, fontWeight: '800', color: theme.colors.navy, fontVariant: ['tabular-nums'] },
  kartuLabaWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  kartuLaba: { textAlign: 'right', fontSize: 17, fontFamily: theme.font.sansBlack, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  kartuRinci: { borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.08)', marginTop: 10, paddingTop: 10, gap: 10 },
  kartuRow: { flexDirection: 'row', gap: 12 },
  // Teks + nominal satu baris per sel: keterangan menyusut duluan,
  // nominal tidak menyusut agar tampil full dan tidak patah.
  kartuSel: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  kartuLabelRow: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  kartuLabel: { flexShrink: 1, fontSize: 11.5, fontWeight: '600', color: '#64748b', lineHeight: 14 },
  kartuVal: { flexShrink: 0, textAlign: 'right', fontSize: 14.5, fontFamily: theme.font.sansBlack, color: '#1e293b', fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  emptyData: { textAlign: 'center', fontStyle: 'italic', color: '#94a3b8', fontSize: 13, paddingVertical: 14 },
  // Popup pemilih bulan-tahun — sama dengan popup Rekap Nota.
  popupLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  popupPanel: { backgroundColor: '#ffffff', borderRadius: theme.radius.glass, padding: 20, width: '100%', maxWidth: 380 },
  popupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  popupJudul: { fontSize: 19, fontWeight: '800', color: '#0b2f5b' },
  popupX: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  popupXT: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },
  bulanOpsi: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
  bulanOpsiOn: { backgroundColor: '#334155' },
  bulanOpsiT: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  tahunRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 2 },
  tahunBtn: { width: 38, height: 38, borderRadius: theme.radius.control, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  tahunBtnT: { fontSize: 19, color: '#334155', fontWeight: '700' },
  tahunTeks: { fontSize: 17, fontWeight: '800', color: '#0b2f5b' },
  blnGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  blnSel: { width: '31.5%', backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingVertical: 12, alignItems: 'center', marginBottom: 8 },
  blnSelOn: { backgroundColor: '#334155' },
  blnSelT: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
});
