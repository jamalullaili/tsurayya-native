import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Modal, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type ScrollViewInstance, type TextInputInstance, type ViewInstance } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { FaIcon, PhIcon, RiIcon } from '../components/icons';
import { ambilTabel, gantiCacheTabel, pakaiVersiData, supabase } from '../lib/supabase';
import { PopupBayarSetoran, type TargetBayarSetoran } from '../components/CrudNota';
import { pakaiTanggalBersama } from '../lib/tanggalBersama';
import { formatKetikDesimal, idBaru, lemparBilaGagalInsert } from '../components/CrudPenjualan';
import { antreSimpan, tungguAntreSimpan, type TugasSimpan } from '../lib/antreSimpan';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, SetoranPengirim, TransaksiPengecer } from '../lib/types';
import { formatAngka, formatModalSingkat, formatRupiah, formatTanggal } from '../lib/format';
import { bayarTrx, buatAlokasi, buatLapakBayar, hitungUnitSetoran, kunciNama, labelSuratMap, sisaTrx, warnaPengirim, type HasilAlokasi } from '../lib/hitung';
import { AppHeader, BannerTanggal, Card, GlassCard, StateView, TabKartuDua, screenStyles } from '../components/common';
import { useAuth } from '../context/AuthContext';
import { theme } from '../theme';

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
  refInput?: React.Ref<TextInputInstance>; onEnter?: () => void; terakhir?: boolean;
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
  id: string; pengirimId: string; urutan: number; label: string; jenis: string;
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
  namaJenis: Map<string, { nama: string; jenis: string; kunci: string }>;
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
 * CrudNota), edit modal per kg inline, pisah nota, dan kirim rekap
 * belum lunas ke WhatsApp dari tab Rekap.
 */
// Bangun unit setoran + kelompok nama dari data mentah. Dipakai load()
// dan perubahan lokal optimistis (edit modal / pisah / gabung) agar angka
// langsung berubah di layar seperti web, tanpa memuat ulang dari jaringan.
function bangunUnitNota(pengirim: Pengirim[], barang: BarangMasuk[], setoran: SetoranPengirim[], pecahan: PecahanNota[]) {
  // Kelompokkan pengirim per nama (web mengelompokkan per nama, bukan per baris).
  const namaJenis = new Map<string, { nama: string; jenis: string; kunci: string }>();
  for (const p of pengirim) {
    const k = kunciNama(p.nama);
    if (!k) continue;
    const jenis = p.jenis === 'Centengan' ? 'Centengan' : 'Pengirim';
    const kk = `${k}|${jenis}`;
    if (!namaJenis.has(kk)) namaJenis.set(kk, { nama: (p.nama || '').trim(), jenis, kunci: k });
  }
  const jenisDariId = new Map(pengirim.map((p) => [p.id, p.jenis === 'Centengan' ? 'Centengan' : 'Pengirim']));
  const labelSurat = labelSuratMap(pengirim);
  // Unit setoran dari inti bersama (port alokasiInti web): status Lunas
  // hanya dari pembayaran berniat 'Lunas' (+ potongan), pembayaran TU
  // menjadi saldo yang menutup tagihan tetapi statusnya tetap TU.
  const inti = hitungUnitSetoran(pengirim, barang, setoran, pecahan);
  const unitByNama = new Map<string, Map<string, UnitSetoran>>();
  for (const [k, perHari] of inti.unitByNama) {
    const m = new Map<string, UnitSetoran>();
    for (const u of perHari.values()) {
      if (u.total <= 0) continue;
      m.set(u.id, {
        id: u.id, pengirimId: u.pengirimId, urutan: u.urutan,
        label: labelSurat.get(u.pengirimId) ?? '', jenis: jenisDariId.get(u.pengirimId) ?? 'Pengirim',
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
    if (!b.hari || !b.pengirim_id) continue;
    const u = [...unitByNama.values()].flatMap((m) => [...m.values()])
      .find((x) => x.pengirimId === b.pengirim_id && x.hari === b.hari);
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


/** Panel Pisah Nota dengan state lokal sendiri: mengetik qty/modal di
 *  sini tidak me-render ulang seluruh layar Nota tiap huruf (keluhan
 *  lemot input 25 Des). Barisnya baru diserahkan ke induk saat Simpan. */
function PanelPecah({ nama, qtyBarang, rowsAwal, adaPecahan, onSimpan, onGabung, onBatal }: {
  nama: string; qtyBarang: number;
  rowsAwal: Array<{ qty: string; modal: string }>; adaPecahan: boolean;
  onSimpan: (rows: Array<{ qty: string; modal: string }>) => void;
  onGabung: () => void; onBatal: () => void;
}) {
  const [rows, setRows] = useState(rowsAwal);
  const refs = useRef(new Map<string, TextInputInstance | null>());
  const tot = rows.reduce((a, r) => a + (parseFloat(r.qty.replace(',', '.')) || 0), 0);
  const adaModal = rows.some((r) => (Number(r.modal.replace(/[^\d]/g, '')) || 0) > 0);
  const valid = rows.length >= 2 && adaModal
    && rows.every((r) => (parseFloat(r.qty.replace(',', '.')) || 0) > 0)
    && Math.abs(tot - qtyBarang) < 0.001;
  return (
    <View style={s.pecahPanel}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Text style={s.pecahJudul}>Pisah nota · {nama} <Text style={{ color: '#64748b', fontWeight: '400' }}>({formatAngka(qtyBarang)} kg)</Text></Text>
        <TouchableOpacity onPress={onBatal} activeOpacity={0.7}><Text style={{ fontSize: 18, color: '#94a3b8', lineHeight: 20 }}>×</Text></TouchableOpacity>
      </View>
      {rows.map((r, kk) => (
        <View key={kk} style={s.pecahBaris}>
          <Text style={s.pecahLabel}>Nota {kk + 1}</Text>
          <TextInput ref={(el) => { refs.current.set(`qty-${kk}`, el); }}
            style={s.pecahInput} value={r.qty} keyboardType="decimal-pad" placeholder="kg"
            returnKeyType="next" blurOnSubmit={false}
            onSubmitEditing={() => refs.current.get(`modal-${kk}`)?.focus()}
            onChangeText={(v) => setRows((prev) => prev.map((x, i) => (i === kk ? { ...x, qty: formatKetikDesimal(v) } : x)))} />
          <Text style={{ color: '#64748b', fontSize: 13 }}>kg ×</Text>
          <TextInput ref={(el) => { refs.current.set(`modal-${kk}`, el); }}
            style={[s.pecahInput, { flex: 1.4 }]} value={r.modal} keyboardType="number-pad" placeholder="modal/kg"
            returnKeyType={kk === rows.length - 1 ? 'done' : 'next'}
            blurOnSubmit={kk === rows.length - 1}
            onSubmitEditing={() => {
              if (kk < rows.length - 1) refs.current.get(`qty-${kk + 1}`)?.focus();
              else if (valid) onSimpan(rows);
            }}
            onChangeText={(v) => setRows((prev) => prev.map((x, i) => (i === kk ? { ...x, modal: v.replace(/[^\d]/g, '') ? formatAngka(Number(v.replace(/[^\d]/g, ''))) : '' } : x)))} />
          {rows.length > 2 ? (
            <TouchableOpacity onPress={() => setRows((prev) => prev.filter((_, i) => i !== kk))} activeOpacity={0.7}>
              <FaIcon name="trash" size={13} color="#e11d48" />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={() => setRows((prev) => [...prev, { qty: '', modal: '' }])}>
          <Text style={s.pecahBtnTeks}>+ Tambah nota</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[s.pecahBtnNavy, !valid && { opacity: 0.4 }]} activeOpacity={0.8} disabled={!valid} onPress={() => onSimpan(rows)}>
          <Text style={[s.pecahBtnTeks, { color: '#fff' }]}>Simpan pecahan</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={onBatal}>
          <Text style={s.pecahBtnTeks}>Batal</Text>
        </TouchableOpacity>
        {adaPecahan ? (
          <TouchableOpacity style={s.pecahBtn} activeOpacity={0.8} onPress={onGabung}>
            <Text style={[s.pecahBtnTeks, { color: '#e11d48' }]}>Gabung kembali</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {!valid ? <Text style={s.pecahPeringatan}>Total kg harus sama dengan {formatAngka(qtyBarang)} kg, tiap nota minimal 1 kg, dan modal tidak boleh kosong semua.</Text> : null}
    </View>
  );
}

export default function NotaScreen({ route, navigation }: any) {
  // Parameter tanggal dari Dashboard (ketuk tanggal kalender / baris Setoran
  // Belum Lunas) — pola yang sama seperti PenjualanScreen.
  const tanggalParam: string | undefined = route?.params?.tanggal;
  const [tab, setTab] = useState('nota');
  const [tanggal, setTanggal] = pakaiTanggalBersama();
  const nonceParam: number | undefined = route?.params?.nonce;
  const pengirimIdParam: string | undefined = route?.params?.pengirimId;
  useEffect(() => { if (tanggalParam) { setTanggal(tanggalParam); navigation?.setParams?.({ tanggal: undefined, nonce: undefined }); } }, [tanggalParam, nonceParam]);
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
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollYRef = useRef(0);
  const cardRefs = useRef(new Map<string, ViewInstance>());
  // Rantai Enter: kolom modal tabel Nota (per baris) & panel Pisah Nota
  // (qty/modal per nota) — fokus pindah tanpa keyboard tertutup.
  const modalRefs = useRef(new Map<string, TextInputInstance | null>());
  const [sorot, setSorot] = useState<{ kuncis: string[]; id: number } | null>(null);
  const [sorotNyala, setSorotNyala] = useState<string[]>([]);
  // Ketuk tagihan Dashboard membuka Nota surat itu sendiri,
  // bukan surat kembarannya di tanggal yang sama.
  useEffect(() => {
    if (!pengirimIdParam) return;
    setTab('nota');
    setSorot({ kuncis: [pengirimIdParam], id: Date.now() });
    navigation?.setParams?.({ pengirimId: undefined });
  }, [pengirimIdParam, nonceParam]);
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
  // Penyegaran sesudah simpan ditahan selama popup Bayar Setoran
  // terbuka, sama seperti Penjualan: render ulang layar besar di
  // belakang hanya membuat ketikan tersendat.
  const bayarBukaRef = useRef(false);
  bayarBukaRef.current = !!bayarTarget;
  const segarTertundaRef = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const onBerubahSetoran = useCallback(() => {
    if (bayarBukaRef.current) { segarTertundaRef.current = true; return; }
    loadRef.current();
  }, []);
  const tutupSetoran = useCallback(() => {
    setBayarTarget(null);
    setTimeout(() => {
      if (segarTertundaRef.current) { segarTertundaRef.current = false; loadRef.current(); }
    }, 0);
  }, []);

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
    const labelSurat = labelSuratMap(dayPengirim);
    const unitHari = (p: Pengirim) => [...(data.unitByNama.get(kunciNama(p.nama))?.values() ?? [])]
      .find((u) => u.pengirimId === p.id && u.hari === tanggal);
    const modalNolNama = [...new Set(dayPengirim.flatMap((p) => rekapB(p)).filter((r) => r.masuk > 0 && (Number(r.modalKg) || 0) <= 0).map((r) => r.nama))];
    return { dayPengirim, labelSurat, dayBarang, rekapB, modalP, jualP, jual, modal, ongkos, laba, semuaLunas, modalNolNama, unitHari };
  }, [data, tanggal]);

  const rekap = useMemo(() => {
    if (!data) return null;
    const dalamBulan = (u: UnitSetoran) => rekapBulan === '' || u.hari.startsWith(rekapBulan);
    let total = 0; const orang = new Set<string>(); let tglCount = 0;
    for (const [k, perUnit] of data.unitByNama) {
      for (const u of perUnit.values()) {
        // Total mengikuti jenis suratnya, bukan gabungan nama.
        if (u.jenis !== rekapJenis) continue;
        if (!dalamBulan(u) || u.lunas) continue;
        total += Math.max(0, u.total - u.alloc - u.potongan);
        orang.add(k); tglCount++;
      }
    }
    const namaList = [...data.namaJenis.entries()]
      .filter(([, v]) => v.jenis === rekapJenis)
      .map(([, v]) => v.nama)
      .sort((a, b) => a.localeCompare(b));
    const unitsAktif = rekapAktif
      ? [...(data.unitByNama.get(kunciNama(rekapAktif))?.values() ?? [])]
        .filter((u) => u.jenis === rekapJenis && dalamBulan(u) && (rekapLunas || !u.lunas))
        .sort((a, b) => (rekapUrut === 'lama' ? a.hari.localeCompare(b.hari) || a.urutan - b.urutan : b.hari.localeCompare(a.hari) || a.urutan - b.urutan))
      : [];
    // Mode Centengan: kelompokkan unit semua nama centengan per tanggal.
    const perTanggal = new Map<string, Array<{ nama: string; u: UnitSetoran }>>();
    if (rekapJenis === 'Centengan') {
      for (const v of data.namaJenis.values()) {
        if (v.jenis !== 'Centengan') continue;
        for (const u of data.unitByNama.get(v.kunci)?.values() ?? []) {
          if (u.jenis !== 'Centengan' || !dalamBulan(u)) continue;
          if (!rekapLunas && u.lunas) continue;
          if (!perTanggal.has(u.hari)) perTanggal.set(u.hari, []);
          perTanggal.get(u.hari)!.push({ nama: u.label || v.nama, u });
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
    return { total, orang: orang.size, tglCount, namaList, unitsAktif, grupTanggal, grupAktif, grupTanggalBulan };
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

  // Tulisan Nota (modal inline, pisah, gabung) jalan berurutan di
  // antrean bersama: layar sudah berubah optimistis seketika, tulisan
  // berikutnya tidak menyalip tulisan sebelumnya walau jaringan
  // lambat. Gagal = peringatan + Coba lagi snapshot yang sama, lalu
  // layar disegarkan dari server sesudah antrean kosong agar keadaan
  // sebenarnya yang tampil (bukan optimistis yang gagal).
  const antreTulisNota = (tulis: () => Promise<void>) => {
    const tugas: TugasSimpan = {
      jalan: tulis,
      gagal: (e: any) => {
        Alert.alert('Gagal menyimpan',
          `${e?.message ?? 'Terjadi kesalahan'}\n\nIsianmu tidak hilang. Ketuk Coba lagi untuk mengirim ulang yang sama.`,
          [
            { text: 'Tutup', style: 'cancel' },
            { text: 'Coba lagi', onPress: () => antreSimpan(tugas) },
          ]);
        tungguAntreSimpan().then(() => loadRef.current(true));
      },
    };
    antreSimpan(tugas);
  };

  const simpanModalBaris = (r: { barangId: string; pcId: string | null; split: boolean }, v: number) => {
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
    const modalLama = Number(data.barang.find((b) => b.id === r.barangId)?.modal) || 0;
    const modalPcLama = r.pcId ? Number(data.pecahan.find((pc) => pc.id === r.pcId)?.modal) || 0 : 0;
    antreTulisNota(async () => {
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
      // Rollback lunak: satu tulisan bisa berhasil sementara yang
      // lain gagal — kembalikan keduanya ke modal lama.
      try {
        await supabase.from('barang_masuk').update({ modal: modalLama }).eq('id', r.barangId);
        if (r.split && r.pcId) await supabase.from('pecahan_nota').update({ modal: modalPcLama }).eq('id', r.pcId);
      } catch { /* best effort */ }
      throw e;
    }
    });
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
  const simpanPecah = (barangId: string, pecahRows: Array<{ qty: string; modal: string }>) => {
    if (bacaSaja || !data) return;
    const b = data.barang.find((x) => x.id === barangId);
    if (!b) return;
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
    antreTulisNota(async () => {
    try {
      // Coba lagi sesudah rollback lunak: hidupkan lagi pecahan yang
      // sama (id tetap), insert dobelnya diabaikan.
      await supabase.from('pecahan_nota').update({ dihapus: false }).in('id', baru.map((x) => x.id));
      await lemparBilaGagalInsert(supabase.from('pecahan_nota').insert(baru));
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
      // Rollback lunak: bersihkan pecahan baru, hidupkan lagi yang
      // lama, dan kembalikan modal barang — jangan tinggal separuh.
      try {
        await supabase.from('pecahan_nota').update({ dihapus: true }).in('id', baru.map((x) => x.id));
        if (lama.length) await supabase.from('pecahan_nota').update({ dihapus: false }).in('id', lama.map((x) => x.id));
        await supabase.from('barang_masuk').update({ modal: Number(b.modal) || 0 }).eq('id', barangId);
      } catch { /* best effort */ }
      throw e;
    }
    });
  };
  const gabungPecah = (barangId: string) => {
    if (bacaSaja || !data) return;
    const b = data.barang.find((x) => x.id === barangId);
    const lama = data.pecahan.filter((pc) => pc.barang_masuk_id === barangId);
    // Modal sesudah gabung: rata-rata tertimbang pecahannya, tetapi
    // jangan tinggal desimal bila total modal pecahan habis dibagi
    // qty barang (modal bulat, tagihan tetap persis). Desimal hanya
    // bila memang tidak bisa bulat tanpa mengubah total tagihan.
    const qtyB = Number(b?.qty) || 0;
    const totalPc = lama.reduce((t, pc) => t + (Number(pc.qty) || 0) * (Number(pc.modal) || 0), 0);
    const rata = qtyB > 0 && lama.length ? totalPc / qtyB : Number(b?.modal) || 0;
    const modalGabung = Math.abs(rata - Math.round(rata)) < 1e-9 ? Math.round(rata) : rata;
    const barangBaru = data.barang.map((x) => (x.id === barangId ? { ...x, modal: modalGabung } : x));
    terapkanLokal(barangBaru, data.pecahan.filter((pc) => pc.barang_masuk_id !== barangId));
    setPecahUntuk(null);
    antreTulisNota(async () => {
    try {
      if (lama.length) {
        const del = await supabase.from('pecahan_nota').update({ dihapus: true }).in('id', lama.map((x) => x.id));
        if (del.error) throw new Error(del.error.message);
      }
      if (b && modalGabung !== (Number(b.modal) || 0)) {
        const upd = await supabase.from('barang_masuk').update({ modal: modalGabung }).eq('id', barangId);
        if (upd.error) throw new Error(upd.error.message);
      }
    } catch (e: any) {
      // Rollback lunak: hidupkan lagi pecahannya, modal kembali lama.
      try {
        if (lama.length) await supabase.from('pecahan_nota').update({ dihapus: false }).in('id', lama.map((x) => x.id));
        if (b) await supabase.from('barang_masuk').update({ modal: Number(b.modal) || 0 }).eq('id', barangId);
      } catch { /* best effort */ }
      throw e;
    }
    });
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
      if (!u.lunas) s.add(u.hari.slice(0, 7));
    return s;
  }, [data]);
  const bukaPilihBulan = () => {
    setTahunPopup(rekapBulan ? Number(rekapBulan.slice(0, 4)) : (daftarBulan.length ? Number(daftarBulan[daftarBulan.length - 1].slice(0, 4)) : new Date().getFullYear()));
    setBulanPopup(true);
  };
  const lompatKeNota = (hari: string, namas: string[], pengirimId?: string) => {
    setTanggal(hari);
    setSorot({ kuncis: pengirimId ? [pengirimId] : namas.map(kunciNama), id: Date.now() });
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
        .filter((u) => u.jenis === rekapJenis && dalam(u) && !u.lunas)
        .sort((a, b) => a.hari.localeCompare(b.hari) || a.urutan - b.urutan);
      if (!belum.length) continue;
      const baris = [`*${nama}*`, ''];
      for (const u of belum) {
        const romanWA = u.label.match(/\((I|II|III|IV|V)\)$/)?.[1];
        baris.push(ddmmyy(u.hari) + (romanWA ? ` (${romanWA})` : ''));
        for (const b of u.items) baris.push(`${b.nama} ${formatAngka(b.qty)} × ${formatAngka(b.harga)} = ${formatAngka(b.total)}`);
        baris.push(' '.repeat(21) + '= ' + formatAngka(u.total), '');
      }
      const ku: string[] = [];
      for (const u of belum) for (const y of u.bayar) if (y.jenis === 'TU') ku.push(`${ddmmyy(y.tgl)}    KU.    ${formatAngka(y.jumlah)}`);
      if (ku.length) baris.push(...ku, '');
      const sisaNama = belum.reduce((a, u) => a + Math.max(0, u.total - u.alloc - u.potongan), 0);
      baris.push(`Sisa    ${formatAngka(sisaNama)}`);
      while (baris.length && baris[baris.length - 1] === '') baris.pop();
      blok.push(baris.join('\n'));
    }
    const teks = blok.length ? blok.join('\n-----\n') : 'Tidak ada tagihan yang belum lunas.';
    Linking.openURL('https://wa.me/?text=' + encodeURIComponent(teks))
      .catch(() => Alert.alert('Gagal membuka WhatsApp', 'WhatsApp tidak bisa dibuka dari perangkat ini.'));
  };
  const idTerlihat = rekap
    ? (rekapJenis === 'Pengirim' ? rekap.unitsAktif.map((u) => 'u-' + u.id) : rekap.grupTanggal.map((g) => 'ct-' + g.hari))
    : [];
  const semuaTerbuka = idTerlihat.length > 0 && idTerlihat.every((id) => buka[id]);
  const toggleSemua = () => setBuka((b) => {
    const n = { ...b };
    idTerlihat.forEach((id) => { n[id] = !semuaTerbuka; });
    return n;
  });
  const statusUnit = (u: UnitSetoran) => (u.lunas ? 'Lunas' : u.alloc > 0 ? (Math.max(0, u.total - u.alloc - u.potongan) <= 0 ? 'KU' : 'Sebagian') : 'Belum dibayar');
  const statusColor = (u: UnitSetoran) => (u.lunas ? '#047857' : u.alloc > 0 ? '#b45309' : '#be123c');

  const renderUnit = (u: UnitSetoran, keyPrefix: string) => {
    const id = keyPrefix + u.id;
    const open = !!buka[id];
    const sisa = Math.max(0, u.total - u.alloc - u.potongan);
    return (
      <View key={id} style={s.unitCard}>
        <TouchableOpacity style={s.unitHead} activeOpacity={0.75} onPress={() => setBuka((b) => ({ ...b, [id]: !open }))}>
          <Text style={[s.unitPanah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.unitTgl}>{formatTanggal(u.hari)}{u.label.match(/\((I|II|III|IV|V)\)$/) ? ` (${u.label.match(/\((I|II|III|IV|V)\)$/)![1]})` : ''}</Text>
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
                <Text style={[s.unitItemVal, { color: '#047857' }]}>{formatRupiah(y.jumlah)}</Text>
              </View>
            ))}
            {!u.lunas ? (
              <TouchableOpacity style={s.lompatBtn} activeOpacity={0.75} onPress={() => lompatKeNota(u.hari, rekapAktif ? [rekapAktif] : [], u.pengirimId)}>
                <Text style={s.lompatBtnT}>Buka di tab Nota untuk membayar →</Text>
              </TouchableOpacity>
            ) : null}
            {!u.lunas && u.alloc > 0 ? (
              <View style={s.unitSisaBox}>
                <View style={s.unitRow}><Text style={s.unitItem}>Dibayar</Text><Text style={s.unitItemVal}>{formatRupiah(u.alloc)}</Text></View>
                <View style={s.unitRow}><Text style={[s.unitItem, { fontWeight: '700', color: '#be123c' }]}>Sisa</Text><Text style={[s.unitItemVal, { color: '#be123c', fontWeight: '700' }]}>{formatRupiah(sisa)}</Text></View>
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
          { id: 'nota', label: 'Nota', sub: 'Nota per tanggal', icon: <PhIcon name="file-text" size={17} color={tab === 'nota' ? '#fff' : '#475569'} /> },
          { id: 'rekap', label: 'Rekap', sub: 'Rekap bulanan', icon: <PhIcon name="chart-bar" size={17} color={tab === 'rekap' ? '#fff' : '#475569'} /> },
        ]}
      />
      {tab === 'nota' ? (
        <BannerTanggal label="Tanggal Transaksi Nota:" tanggal={tanggal} onUbah={setTanggal} />
      ) : null}
      {tab === 'nota' && vm ? (
        <>
          {/* Ringkasan hari (Opsi D): baris Laba/Omzet berikon di atas,
              lalu strip Penjualan / Modal / Ongkos berikon set floating
              yang sama dengan rincian Laba (Jamalul 22 Des). */}
          <GlassCard radius={theme.radius.card} style={{ paddingTop: 12, paddingBottom: 14, paddingHorizontal: 4, marginBottom: 16 }}>
            <View style={s.labaRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <PhIcon name="chart-line-up" size={19} color={vm.laba < 0 ? '#be123c' : vm.semuaLunas ? '#047857' : '#d97706'} />
                <Text style={s.labaRowLabel}>{vm.semuaLunas ? 'Laba' : 'Omzet'}</Text>
              </View>
              <Text style={[s.labaRowVal, { color: vm.laba < 0 ? '#be123c' : vm.semuaLunas ? '#047857' : '#d97706' }]} numberOfLines={1}>{formatRupiah(vm.laba)}</Text>
            </View>
            <View style={s.stripGarisH} />
            <View style={s.stripRow}>
              <View style={s.stripCell}>
                <RiIcon name="shopping-cart-2-fill" size={19} color="#0f172a" />
                <Text style={s.stripLabel}>Penjualan</Text>
                <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranNilaiStrip(vm.jual) }]} numberOfLines={1}>{formatRupiah(vm.jual)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <RiIcon name="file-edit-fill" size={19} color="#9d174d" />
                <Text style={s.stripLabel}>Modal</Text>
                <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranNilaiStrip(vm.modal) }]} numberOfLines={1}>{formatRupiah(vm.modal)}</Text>
              </View>
              <View style={s.stripDivider} />
              <View style={s.stripCell}>
                <RiIcon name="truck-fill" size={19} color="#0f766e" />
                <Text style={s.stripLabel}>Ongkos</Text>
                <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranNilaiStrip(vm.ongkos) }]} numberOfLines={1}>{formatRupiah(vm.ongkos)}</Text>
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
                // Laba per barang kecil di bawah Hasil (Jamalul 19 Des):
                // tanpa teks label, warna saja — dan warna ikut basis
                // kepala kartu (lunas semua hijau, masih omzet amber,
                // rugi merah), bukan lunas per barang itu sendiri.
                // Ongkos pengirim dibagi per kg (centengan tanpa
                // ongkos), basis hasil mengikuti kepala (lunas = uang
                // bayar sebenarnya sesudah potongan, belum = Hasil).
                // Baris tanpa penjualan/modal kosong disembunyikan
                // agar tidak tampil Rugi/Laba palsu, tetapi labanya
                // tetap diperhitungkan: selisihnya (dan pembulatan)
                // ditampung baris tampil terakhir, jadi jumlah yang
                // tampil pas Laba/Omzet kepala kartu.
                const labaRows = (() => {
                  const totalQty = rows.reduce((a, x) => a + x.masuk, 0);
                  const ongkosTot = p.jenis === 'Centengan' ? 0 : (Number(p.ongkos) || 0);
                  const ongkosPer = rows.map((x) => totalQty > 0 ? Math.round(ongkosTot * x.masuk / totalQty) : 0);
                  if (ongkosPer.length) ongkosPer[ongkosPer.length - 1] += ongkosTot - ongkosPer.reduce((a, x) => a + x, 0);
                  const hasil = rows.map((r) => {
                    if (!lunasP) return r.jual;
                    const trxB = data!.trx.filter((t) => t.barang_masuk_id === r.barangId);
                    const bayarB = trxB.reduce((a, t) => a + bayarTrx(t, data!.alok, data!.lapakBayar), 0);
                    const saudara = rows.filter((x) => x.barangId === r.barangId);
                    const jualB = saudara.reduce((a, x) => a + x.jual, 0);
                    const per = saudara.map((x) => jualB > 0 ? Math.round(bayarB * x.jual / jualB) : 0);
                    if (per.length) per[per.length - 1] += Math.round(bayarB) - per.reduce((a, x) => a + x, 0);
                    return per[saudara.findIndex((x) => x.id === r.id)] || 0;
                  });
                  const out = rows.map((r, ri) => {
                    const adaTrx = data!.trx.some((t) => t.barang_masuk_id === r.barangId);
                    const sembunyi = !adaTrx || (r.masuk > 0 && (Number(r.modalKg) || 0) <= 0);
                    return { nilai: Math.round(hasil[ri] - r.modalTotal - (ongkosPer[ri] || 0)), sembunyi };
                  });
                  const tampil = out.map((x, i) => (x.sembunyi ? -1 : i)).filter((i) => i >= 0);
                  if (tampil.length) {
                    const akhir = tampil[tampil.length - 1];
                    out[akhir].nilai += Math.round(labaP) - tampil.reduce((a, i) => a + out[i].nilai, 0);
                  }
                  return out;
                })();
                const u = vm.unitHari(p);
                const stTagihan = !u || u.total <= 0 ? '-' : u.lunas ? 'Lunas' : (u.aktif || u.alloc > 0) ? 'TU' : 'Belum';
                const boxBg = stTagihan === 'Lunas' ? ['#ecfdf5', '#6ee7b7'] : stTagihan === 'TU' ? ['#fff7ed', '#fdba74'] : stTagihan === 'Belum' ? ['#fff1f2', '#fda4af'] : ['#fafaf9', '#e7e5e4'];
                const badgeBg = stTagihan === 'Lunas' ? ['#d1fae5', '#065f46'] : stTagihan === 'TU' ? ['#ffedd5', '#9a3412'] : stTagihan === 'Belum' ? ['#ffe4e6', '#9f1239'] : ['#f5f5f4', '#78716c'];
                return (
                  <View key={p.id} style={[s.pengirimCard, (sorotNyala.includes(p.id) || sorotNyala.includes(kunciNama(p.nama))) && s.kartuSorot]}
                    ref={(r) => { if (r) { cardRefs.current.set(p.id, r); if (!cardRefs.current.has(kunciNama(p.nama))) cardRefs.current.set(kunciNama(p.nama), r); } }}>
                    <View style={[s.pengirimHead, { backgroundColor: warna }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.pengirimNama} numberOfLines={1}>{vm.labelSurat.get(p.id) ?? p.nama}</Text>
                        {p.jenis === 'Centengan'
                          ? <Text style={s.centenganBadge}>CENTENGAN</Text>
                          : (<>
                            <Text style={s.ongkosLine}>Ongkos : <Text style={s.ongkosVal}>{formatRupiah(p.ongkos)}</Text></Text>
                            <Text style={s.ongkosLine}><Text style={s.ongkosVal}>{formatRupiah(rows.reduce((a, r) => a + r.masuk, 0) > 0 ? Math.round((Number(p.ongkos) || 0) / rows.reduce((a, r) => a + r.masuk, 0)) : 0)}</Text> /kg</Text>
                          </>)}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.headLabaLabel}>{lunasP ? 'Laba' : 'Omzet'}</Text>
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
                            <Text style={[s.td, s.cNo, { color: '#64748b', fontSize: 14.5 }]}>{r.primer ? no : ''}</Text>
                            {r.primer ? (
                              <TouchableOpacity style={[s.cBarang, s.namaPangkat]} activeOpacity={0.7} onPress={() => bukaPecah(r.barangId)}>
                                <Text style={[s.td, { fontWeight: '600', textDecorationLine: 'underline', textDecorationStyle: 'dotted' }]}>{r.nama}</Text>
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
                              <Text style={[s.td, { fontWeight: '600' }]}>{formatRupiah(r.jual)}</Text>
                              {!labaRows[ri].sembunyi ? (
                                <Text style={[s.labaBarang, { color: labaRows[ri].nilai < 0 ? '#dc2626' : lunasP ? '#047857' : '#b45309' }]} numberOfLines={1}>{labaRows[ri].nilai < 0 ? '-' : ''}{formatRupiah(Math.abs(labaRows[ri].nilai))}</Text>
                              ) : null}
                            </View>
                          </View>
                        ); }); })()}
                        {rows.length > 0 ? (
                          <View style={[s.tdRow, s.tfRow]}>
                            <Text style={[s.tfLabel, { width: 28 + 86 }]}>Total</Text>
                            <Text style={[s.td, s.cQty, { fontWeight: '700' }]}>{formatAngka(rows.reduce((a, r) => a + r.masuk, 0))}</Text>
                            <Text style={[s.td, s.cModalKg]}>{''}</Text>
                            <Text style={[s.td, s.cModalTot, { fontWeight: '700' }]}>{formatRupiah(vm.modalP(p))}</Text>
                            <Text style={[s.td, s.cJual, { fontWeight: '700' }]}>{formatRupiah(vm.jualP(p))}</Text>
                          </View>
                        ) : null}
                      </View>
                    </ScrollView>
                    {pecahUntuk && rows.some((r) => r.barangId === pecahUntuk) ? (() => {
                      const bPecah = data!.barang.find((x) => x.id === pecahUntuk)!;
                      const adaPecahan = data!.pecahan.some((pc) => pc.barang_masuk_id === pecahUntuk);
                      return (
                        <PanelPecah key={pecahUntuk}
                          nama={bPecah.nama || '-'} qtyBarang={Number(bPecah.qty) || 0}
                          rowsAwal={pecahRows} adaPecahan={adaPecahan}
                          onSimpan={(rowsPecah) => simpanPecah(pecahUntuk, rowsPecah)}
                          onGabung={() => gabungPecah(pecahUntuk)}
                          onBatal={() => setPecahUntuk(null)} />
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
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                                {[...new Set(data!.setoran
                                  .filter((x) => x.hari === tanggal && x.pengirim_id === p.id)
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
                        {!bacaSaja ? (
                          <TouchableOpacity style={s.btnBayarNota} activeOpacity={0.85}
                            onPress={() => setBayarTarget({ nama: p.nama || '', label: vm.labelSurat.get(p.id), jenis: p.jenis === 'Centengan' ? 'Centengan' : 'Pengirim', pengirimId: p.id, hariFokus: tanggal })}>
                            <Text style={s.btnBayarNotaTeks}>+ Bayar</Text>
                          </TouchableOpacity>
                        ) : null}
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
                <Text style={s.rekapLabel}>{rekapAktif ? `Belum dibayar · ${rekapAktif}` : `Belum dibayar · ${rekapJenis}`}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <Text style={[s.rekapTotal, { flex: 1 }]}>{formatRupiah(rekapAktif ? (data!.unitByNama.get(kunciNama(rekapAktif)) ? [...data!.unitByNama.get(kunciNama(rekapAktif))!.values()].filter((u) => rekapBulan === '' || u.hari.startsWith(rekapBulan)).reduce((a, u) => a + Math.max(0, u.total - u.alloc - u.potongan), 0) : 0) : rekap.total)}</Text>
                  <TouchableOpacity style={s.waBtn} activeOpacity={0.8} onPress={kirimRekapWA} accessibilityLabel="Kirim WhatsApp">
                    <PhIcon name="whatsapp-logo" size={24} color="#ffffff" />
                  </TouchableOpacity>
                </View>
                {rekapAktif ? (() => {
                  const perHari = data!.unitByNama.get(kunciNama(rekapAktif));
                  const belum = perHari ? [...perHari.values()].filter((u) => (rekapBulan === '' || u.hari.startsWith(rekapBulan)) && !u.lunas) : [];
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
                      <Text style={[s.segmentText, rekapJenis === j && { color: '#fff' }]}>{j}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity style={s.toolBtn} activeOpacity={0.75} onPress={() => setRekapUrut((u) => (u === 'lama' ? 'baru' : 'lama'))}>
                  <PhIcon name={rekapUrut === 'lama' ? 'caret-double-down' : 'caret-double-up'} size={17} color="#334155" />
                </TouchableOpacity>
                <TouchableOpacity style={s.toolBtn} activeOpacity={0.75} onPress={toggleSemua}>
                  <PhIcon name={semuaTerbuka ? 'arrows-in-simple' : 'arrows-out-simple'} size={17} color="#334155" />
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
                        const warna = pRow ? warnaPengirim(pRow, data!.pengirim) : '#334155';
                        const on = rekapAktif === n;
                        return (
                          <TouchableOpacity key={n} activeOpacity={0.75} onPress={() => setRekapAktif((a) => (a === n ? '' : n))}
                            style={[s.namaChip, on && { backgroundColor: warna, borderColor: warna }]}>
                            <Text numberOfLines={1} style={[s.namaChipText, on && { color: '#fff' }]}>{n}</Text>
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
                  const adaBelumLunas = g.entries.some((e) => !e.u.lunas);
                  return (
                    <View key={id} style={s.unitCard}>
                      <TouchableOpacity style={s.unitHead} activeOpacity={0.75} onPress={() => setBuka((b) => ({ ...b, [id]: !open }))}>
                        <Text style={[s.unitPanah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={s.unitTgl}>{formatTanggal(g.hari)}</Text>
                          <Text style={s.unitStatus2}>{new Set(g.entries.map((e) => kunciNama(e.nama))).size} nama{allocG > 0 && sisaG > 0 ? ` · sisa ${formatRupiah(sisaG)}` : ''}</Text>
                        </View>
                        <Text style={[s.unitTotal, { color: adaBelumLunas ? '#be123c' : '#047857' }]}>{formatRupiah(g.total)}</Text>
                      </TouchableOpacity>
                      {open ? (
                        <View style={s.unitBody}>
                          {adaBelumLunas ? (
                            <TouchableOpacity style={s.lompatBtn} activeOpacity={0.75} onPress={() => lompatKeNota(g.hari, g.entries.map((e) => e.nama))}>
                              <Text style={s.lompatBtnT}>Buka di tab Nota untuk membayar →</Text>
                            </TouchableOpacity>
                          ) : null}
                          {g.entries.map((e, i) => {
                            const sisa = Math.max(0, e.u.total - e.u.alloc - e.u.potongan);
                            return (
                              <View key={i} style={{ paddingVertical: 5 }}>
                                <View style={s.unitRow}><Text style={[s.unitItem, { fontWeight: '700', color: '#0f172a' }]}>{e.nama}</Text><Text style={s.unitItemVal}>{formatRupiah(e.u.total)}</Text></View>
                                {e.u.items.map((it, j) => (
                                  <View key={j} style={s.unitRow}><Text style={s.unitItem}>{it.nama} ({formatAngka(it.qty)} × {formatRupiah(it.harga)})</Text><Text style={s.unitItemVal}>{formatRupiah(it.total)}</Text></View>
                                ))}
                                {e.u.bayar.map((y, j) => (
                                  <View key={'y' + j} style={s.unitRow}><Text style={s.unitBayar}>Bayar {formatTanggal(y.tgl)}{y.jenis === 'TU' ? ' (KU)' : ''}</Text><Text style={[s.unitItemVal, { color: '#047857' }]}>{formatRupiah(y.jumlah)}</Text></View>
                                ))}
                                {e.u.alloc > 0 ? (
                                  <View style={s.unitRow}>
                                    <Text style={[s.unitItem, { fontWeight: '700', color: sisa > 0 ? '#be123c' : e.u.lunas ? '#047857' : '#b45309' }]}>{sisa > 0 ? 'Sisa' : e.u.lunas ? 'Lunas' : 'KU'}</Text>
                                    {sisa > 0 || !e.u.lunas ? <Text style={[s.unitItemVal, { color: sisa > 0 ? '#be123c' : '#b45309', fontWeight: '700' }]}>{formatRupiah(sisa)}</Text> : null}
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
              <Text style={[s.bulanOpsiT, rekapBulan === '' && { color: '#fff' }]}>Semua bulan</Text>
              {rekapBulan === '' ? <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>✓</Text> : null}
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={0.75} style={[s.bulanOpsi, rekapLunas && s.bulanOpsiOn]}
              onPress={() => setRekapLunas((v) => !v)}>
              <Text style={[s.bulanOpsiT, rekapLunas && { color: '#fff' }]}>Tampilkan yang sudah lunas</Text>
              {rekapLunas ? <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>✓</Text> : null}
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
                    <Text style={[s.blnSelT, !ada && { color: '#c3ccd8' }, on && { color: '#fff' }]}>{lb}</Text>
                    <View style={[s.titik, bulanTunggakan.has(b) ? (on ? { backgroundColor: '#fda4af' } : { backgroundColor: '#e11d48' }) : { backgroundColor: 'transparent' }]} />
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
          onClose={tutupSetoran}
          onSaved={tutupSetoran}
          onBerubah={onBerubahSetoran}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stripRow: { flexDirection: 'row', alignItems: 'stretch' },
  stripCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  stripLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748b', marginTop: 5, textAlign: 'center', lineHeight: 13 },
  stripVal: { fontWeight: '900', marginTop: 3, fontVariant: ['tabular-nums'], textAlign: 'center', letterSpacing: -0.3 },
  stripDivider: { width: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginVertical: 2 },
  stripGarisH: { height: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginHorizontal: 14, marginVertical: 10 },
  labaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  labaRowLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.6 },
  labaRowVal: { fontSize: 19, fontWeight: '900' },
  warnStrip: { marginTop: 10, marginHorizontal: 10, backgroundColor: 'rgba(254,243,199,0.8)', borderRadius: theme.radius.buttonSm, paddingHorizontal: 10, paddingVertical: 7 },
  warnStripText: { fontSize: 12, fontWeight: '700', color: '#92400e', textAlign: 'center' },
  ongkosLine: { color: '#bae6fd', fontSize: 14, marginTop: 2 },
  ongkosVal: { color: '#fff', fontWeight: '600' },
  kosongBesar: { textAlign: 'center', color: '#94a3b8', fontSize: 14.5, lineHeight: 21 },
  kosong: { textAlign: 'center', color: '#94a3b8', fontStyle: 'italic', fontSize: 13 },
  pengirimCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 16, overflow: 'hidden', ...theme.shadowCard, paddingBottom: 14 },
  pengirimHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 15 },
  pengirimNama: { color: '#fff', fontWeight: '800', fontSize: 21 },
  centenganBadge: { alignSelf: 'flex-start', backgroundColor: '#fcd34d', color: '#78350f', fontSize: 9.5, fontWeight: '800', borderRadius: theme.radius.micro, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', marginTop: 3 },
  headLabaLabel: { fontSize: 10.5, fontWeight: '600', color: '#ffffff', textTransform: 'uppercase', letterSpacing: 0.8 },
  headLabaVal: { fontFamily: theme.font.sansBlack, fontSize: 15, color: '#ffffff', fontVariant: ['tabular-nums'], marginTop: 1 },
  thRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9, backgroundColor: 'rgba(255,255,255,0.42)', borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  subHeadRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 12, marginTop: 14, marginBottom: 6 },
  subHeadText: { fontSize: 13, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.6 },
  th: { fontSize: 12.5, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  tdRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.05)' },
  td: { fontSize: 15.5, color: '#1e293b', fontVariant: ['tabular-nums'] },
  tfRow: { backgroundColor: 'rgba(248,250,252,0.85)' },
  tfLabel: { fontSize: 13, fontWeight: '700', color: '#64748b', textTransform: 'uppercase', textAlign: 'right', paddingRight: 10 },
  cNo: { width: 28, textAlign: 'center' },
  cBarang: { width: 86 },
  cQty: { width: 48 },
  cModalKg: { width: 88 },
  cModalTot: { width: 118 },
  labaBarang: { fontSize: 12.5, fontWeight: '800', textAlign: 'left', fontVariant: ['tabular-nums'], marginTop: 2 },
  cJual: { width: 118 },
  emptyCell: { fontSize: 13.5, fontStyle: 'italic', color: '#94a3b8', textAlign: 'center', paddingVertical: 10, paddingHorizontal: 16 },
  tagihanBox: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderRadius: theme.radius.inner, paddingHorizontal: 16, paddingVertical: 13 },
  tagihanHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tagihanLabel: { fontSize: 12.5, fontWeight: '700', color: '#57534e', textTransform: 'uppercase', letterSpacing: 0.7 },
  badge: { fontSize: 10.5, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  tagihanVal: { fontSize: 26, fontWeight: '800', color: '#1c1917', marginTop: 3, fontVariant: ['tabular-nums'] },
  tagihanSisa: { fontSize: 13, fontWeight: '600', color: '#c2410c', marginTop: 2 },
  tagihanDetail: { fontSize: 12.5, color: '#57534e', marginTop: 2 },
  rekapLabel: { fontSize: 11, fontWeight: '600', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.8 },
  rekapTotal: { fontSize: 26, fontWeight: '800', color: '#be123c', marginTop: 4, fontVariant: ['tabular-nums'] },
  rekapSub: { fontSize: 12, color: '#64748b', marginTop: 5 },
  rekapSubB: { fontWeight: '800', color: '#0f172a' },
  waBtn: { width: 44, height: 44, borderRadius: 999, backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  grupHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 8, paddingHorizontal: 2 },
  grupHeadT: { fontSize: 12.5, fontWeight: '800', color: '#0b2f5b', textTransform: 'uppercase', letterSpacing: 0.6 },
  grupHeadGaris: { flex: 1, height: 1, backgroundColor: 'rgba(11,47,91,0.12)' },
  grupHeadSisa: { fontSize: 11.5, fontWeight: '700', color: '#be123c' },
  kartuSorot: { borderColor: '#f59e0b', borderWidth: 2.5, backgroundColor: '#fffbeb' },
  lompatBtn: { alignSelf: 'flex-start', backgroundColor: '#eef4fb', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, marginTop: 8 },
  lompatBtnT: { fontSize: 12.5, fontWeight: '800', color: '#0b2f5b' },
  popupLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  popupPanel: { backgroundColor: '#ffffff', borderRadius: theme.radius.glass, padding: 20, width: '100%', maxWidth: 380 },
  popupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  popupJudul: { fontSize: 19, fontWeight: '800', color: '#0b2f5b' },
  popupX: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  popupXT: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },
  tahunRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 2 },
  tahunBtn: { width: 38, height: 38, borderRadius: theme.radius.control, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  tahunBtnT: { fontSize: 19, color: '#334155', fontWeight: '700' },
  tahunTeks: { fontSize: 17, fontWeight: '800', color: '#0b2f5b' },
  blnGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  blnSel: { width: '31.5%', backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingTop: 11, paddingBottom: 8, alignItems: 'center', marginBottom: 8 },
  blnSelT: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
  titik: { width: 5, height: 5, borderRadius: 99, marginTop: 3 },
  bulanOpsi: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8 },
  bulanOpsiOn: { backgroundColor: '#334155' },
  bulanOpsiT: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6 },
  segment: { flex: 1, flexDirection: 'row', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 999, padding: 3, height: 38, ...theme.shadowCard },
  segmentBtn: { flex: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segmentBtnOn: { backgroundColor: '#334155' },
  segmentText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  toolBtn: { width: 38, height: 38, borderRadius: theme.radius.control, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  bulanBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.control, height: 38, width: 122, paddingHorizontal: 2, ...theme.shadowCard },
  bulanBtn: { width: 30, height: 34, alignItems: 'center', justifyContent: 'center' },
  bulanBtnT: { fontSize: 16, fontWeight: '700', color: '#334155' },
  bulanTeks: { fontSize: 13, fontWeight: '600', color: '#334155' },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  namaChip: { width: '31.5%', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.6)', borderWidth: 1, borderColor: 'rgba(11,47,91,0.08)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 9 },
  namaChipText: { fontSize: 13, fontWeight: '700', color: '#1e293b', textAlign: 'center' },
  petunjuk: { fontSize: 12.5, fontStyle: 'italic', color: '#64748b', textAlign: 'center', paddingVertical: 6 },
  unitCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 10, overflow: 'hidden', ...theme.shadowCard },
  unitHead: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: 'rgba(248,250,252,0.85)', paddingHorizontal: 15, paddingVertical: 11 },
  unitPanah: { fontSize: 10, color: '#64748b' },
  unitTgl: { fontSize: 14, fontWeight: '800', color: '#0b2f5b' },
  unitStatus: { fontSize: 11.5, marginTop: 1 },
  unitStatus2: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  unitTotal: { fontSize: 15, fontWeight: '800', color: '#0f172a', fontVariant: ['tabular-nums'] },
  unitBody: { paddingHorizontal: 15, paddingVertical: 9, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.07)' },
  unitRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 2.5 },
  unitItem: { flex: 1, fontSize: 11.5, color: '#334155' },
  unitItemVal: { fontSize: 11.5, fontWeight: '600', color: '#0f172a', fontVariant: ['tabular-nums'] },
  unitBayar: { flex: 1, fontSize: 11.5, color: '#047857' },
  inputModal: { backgroundColor: '#f1f5f9', borderRadius: theme.radius.xs, paddingHorizontal: 7, paddingVertical: 5, fontSize: 14.5, fontWeight: '600', color: '#1e293b', width: 78 },
  inputModalKunci: { backgroundColor: 'transparent', textAlign: 'left', paddingHorizontal: 0 },
  namaPangkat: { flexDirection: 'row', alignItems: 'flex-start' },
  modalPangkat: { fontSize: 10, fontWeight: '700', color: '#94a3b8', lineHeight: 12, marginLeft: 2, marginTop: 1 },
  btnBayarNota: { backgroundColor: '#0b2f5b', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7, shadowColor: '#0b2f5b', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  btnBayarNotaTeks: { color: '#ffffff', fontSize: 12.5, fontWeight: '800' },
  ketBadge: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#d6d3d1', color: '#292524', fontSize: 11, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radius.micro, overflow: 'hidden' },
  pecahPanel: { marginHorizontal: 16, marginTop: 12, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#f8fafc', borderRadius: theme.radius.inner, padding: 14, gap: 9 },
  pecahJudul: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  pecahBaris: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pecahLabel: { width: 52, fontSize: 13, color: '#475569' },
  pecahInput: { flex: 1, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.buttonSm, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13.5, color: '#0f172a' },
  pecahBtn: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  pecahBtnNavy: { backgroundColor: '#0b2f5b', borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  pecahBtnTeks: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  pecahPeringatan: { fontSize: 12, color: '#b45309' },
  unitSisaBox: { borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.07)', marginTop: 5, paddingTop: 5 },
});
