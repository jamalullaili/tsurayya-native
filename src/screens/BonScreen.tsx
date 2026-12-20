import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, NativeModules, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useFocusEffect } from '@react-navigation/native';
import { FaIcon, PhIcon, RiIcon } from '../components/icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import type { BarangMasuk, BonItem, Diluar, Pembayaran, Pengirim, TransaksiPengecer } from '../lib/types';
import { escapeHtml, formatAngka, formatModalSingkat, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { buatAlokasi, isLapak, kunciGrup, kunciNama, namaInduk, rincianDiluar, sisaDiluar, sisaTrx, totalDiluar, type HasilAlokasi } from '../lib/hitung';
import { AppHeader, Card, StateView, TabKartuDua, screenStyles } from '../components/common';
import { theme } from '../theme';
import { setTanggalBersama } from '../lib/tanggalBersama';
import { PemilihTanggal, formatKetik, keDesimal, formatKetikDesimal } from '../components/CrudPenjualan';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo-trim.png');

// Nama pengambil tetap tampil di baris tagihan bon (Jamalul 18 Des):
// "Klowor (Hj. Nani)" bonnya atas Hj. Nani, barisnya bertanda Klowor.
// Menu Bon menampilkan nama sesuai aslinya, bukan hanya bosnya
// (Jamalul 18 Des): grup satu bon berisi Klowor (Hj. Nani) dan
// Tibi (Hj. Nani) tampil kedua nama lengkapnya.
const gabungNama = (daftar: Iterable<string>) => {
  const terlihat = new Set<string>(); const hasil: string[] = [];
  for (const n of daftar) {
    const k = kunciNama(n);
    if (!k || terlihat.has(k)) continue;
    terlihat.add(k); hasil.push(n);
  }
  return hasil.join(' · ');
};
// Nama tampil grup bisa gabungan anak buah satu bos
// ("Klowor (Hj. Nani) · Tibi (Hj. Nani)"): nama bonnya nama bosnya.
// Tanpa ini kunciGrup nama gabungan tidak cocok dengan transaksi
// mana pun, jadi Cetak Bon kosong dan tombol Bayar tidak menemukan
// transaksinya (audit jalur sama, 20 Des sesudah kasus TU H. SK).
const namaBonDariTampil = (nama: string) => namaInduk((nama || '').split(' · ')[0]);
const tandaPengambil = (nama: string | null | undefined, desk: string) => {
  const t = (nama || '').trim();
  const m = t.match(/\(([^()]+)\)\s*$/);
  const pengambil = m ? t.slice(0, m.index).trim() : '';
  return pengambil ? (desk ? `${pengambil} · ${desk}` : pengambil) : desk;
};

// Kop & kontak diambil persis dari konstanta USAHA + template #bon-cetak di index.html web.
export const USAHA = {
  nama: 'ATS-TSURAYYA',
  tagline: 'Supplier dan Distributor Hasil Bumi',
  blok: 'BLOK H NO.54',
  alamat1: 'Pasar Induk Sayur Mayur Kramat Jati',
  alamat2: 'Jakarta Timur',
  telp: '081285633799',
  rekening: '(BCA) 6825012501 • Rud Bati Kamaruddin',
  kontak: ['081217931081', '089525786091', '087810254999'],
};

export interface BarisBonPdf { tgl: string; desk: string; qty: string; harga: string; total: string; pot?: number; bayar?: string; lingkaran?: boolean; }
export interface EntriKaki { l: string; v: string; red?: boolean; kecil?: boolean; tebal?: boolean; baris?: BarisBonPdf; warna?: string; lingkaran?: boolean; }

export function bonHtml(kepada: string, rows: BarisBonPdf[], footer: EntriKaki[]): string {
  // Warna kertas cetak sama dengan layar: total baris kena potongan
  // merah tebal, LUNAS hijau, SISA minus merah (audit 20 Des malam —
  // sebelumnya warna kaki selain merah hilang di PDF/cetak).
  const body = rows.map((r) => `<tr><td>${escapeHtml(r.tgl)}</td><td class="kiri">${escapeHtml(r.desk)}</td><td>${escapeHtml(r.qty)}</td><td class="kanan">${escapeHtml(r.harga)}${r.bayar ? `<sup style="font-size:7pt;color:#047857;font-weight:800"> ${escapeHtml(r.bayar)}</sup>` : ''}</td><td class="kanan"${r.pot ? ' style="color:#be123c;font-weight:800"' : ''}>${r.lingkaran ? `<span style="border:1.5pt solid #047857;border-radius:50%;padding:1pt 6pt;color:#047857;font-weight:800">${escapeHtml(r.total)}</span>` : escapeHtml(r.total)}</td></tr>`).join('');
  const foot = footer.filter((f) => f.l !== 'LINGKARI_BARIS').map((f) => {
    if (f.baris) return `<tr style="color:${f.warna || '#b45309'}"><td>${escapeHtml(f.baris.tgl)}</td><td class="kiri">${escapeHtml(f.baris.desk)}</td><td>${escapeHtml(f.baris.qty)}</td><td class="kanan">${escapeHtml(f.baris.harga)}</td><td class="kanan">${escapeHtml(f.baris.total)}</td></tr>`;
    const warnaKaki = f.warna || (f.red ? '#b91c1c' : '');
    const gayaL = `text-align:right${warnaKaki ? `;color:${warnaKaki}` : ''}${f.kecil ? ';font-size:7pt;font-weight:400' : ''}`;
    const gayaV = `text-align:right${warnaKaki ? `;color:${warnaKaki}` : ''}`;
    return `<tr><td></td><td></td><td></td><td style="${gayaL}">${escapeHtml(f.l)}</td><td style="${gayaV}">${f.lingkaran ? `<span style="border:1.5pt solid #047857;border-radius:50%;padding:1pt 6pt">${escapeHtml(f.v)}</span>` : escapeHtml(f.v)}</td></tr>`;
  }).join('');
  // Ukuran A6 105x148mm seperti @page di bon-cetak-css web.
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 105mm 148mm; margin: 0; }
    body { margin:0; font-family: Arial, sans-serif; color:#0b2f5b; }
    .bp { width:105mm; height:148mm; padding:6mm; box-sizing:border-box; display:flex; flex-direction:column; }
    .judul { font-family: 'Playfair Display', Georgia, serif; font-weight:900; font-size:19pt; text-align:center; margin:0; }
    .c { text-align:center; margin:0; font-size:9pt; font-weight:700; } .c2 { text-align:center; margin:0; font-size:8pt; font-weight:700; }
    .garis { height:1.1mm; background:#0b2f5b; margin:2mm 0; }
    .yth { font-size:9pt; font-weight:700; margin-bottom:1.5mm; }
    table { width:100%; border-collapse:collapse; font-size:9px; }
    th,td { border:0.25mm solid #555; padding:1mm; text-align:center; } th { background:#4a6a92; color:#fff; }
    td.kiri{text-align:left} td.kanan{text-align:right} tfoot td{font-weight:700}
    .foot { margin-top:auto; display:flex; justify-content:space-between; align-items:center; font-size:8pt; font-weight:700; }
  </style></head><body><div class="bp">
    <p class="judul">${USAHA.nama}</p>
    <p class="c">${USAHA.tagline}</p><p class="c">${USAHA.blok}</p>
    <p class="c2">${USAHA.alamat1}</p>
    <p class="c2">${USAHA.alamat2} | Tlp. ${USAHA.telp}</p>
    <p class="c2">${USAHA.rekening}</p>
    <div class="garis"></div>
    <div class="yth">Kepada Yth : ${escapeHtml(kepada || '-')}</div>
    <table><thead><tr><th>TGL</th><th>Barang</th><th>QTY</th><th>HARGA</th><th>TOTAL HARGA</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot>${foot}</tfoot></table>
    <div class="foot"><div>☎ ${USAHA.kontak.join('<br>&nbsp;&nbsp; ')}</div><div style="text-align:center">Hormat Kami<br><br>Rudi</div></div>
  </div></body></html>`;
}

// ============================================================================
// Data bersama layar Bon & Cetak Bon
// ============================================================================
interface EntriTagihan { lunas?: boolean;
  id: string; // id transaksi/diluar — untuk memisahkan Kontanan per transaksi
  nama: string; kat: 'Pengecer' | 'Diluar'; hari: string; sisa: number; tu: boolean;
  // Tanggal barang masuk: tujuan lompat ke Penjualan (tampilan Penjualan
  // mengikuti tanggal barang; hari di atas = tanggal ambil untuk Bon).
  hariBarang?: string;
  rinci: string[];
  // Untuk pratinjau bon cetak:
  desk: string; qty: number | null; harga: number | null; total: number; bayar: number;
}
interface DataBon {
  alok: HasilAlokasi;
  entri: EntriTagihan[]; // hanya yang sisa > 0
  pembayaranGrup: Array<{ key: string; nama: string; tgl: string; jumlah: number; metode: string; jenis: string; payIds: string[]; rinci: Array<{ tanggal: string; kat: string; detail: string[] }> }>;
  namaDikenal: Set<string>;
  // Bahan mentah untuk logika Cetak Bon (notaAktifData web):
  trx: TransaksiPengecer[];
  diluar: Diluar[];
  pembayaran: Pembayaran[];
  namaBarang: Map<string, string>; // id transaksi → nama barang
  // Barang masuk per pengirim/centengan untuk pilihan Tukar Barang.
  barangPengirim: Array<{ id: string; pengirimId: string; pengirim: string; hari: string; nama: string; qty: number; modal: number }>;
}

let bonCache: { refs: unknown[]; hasil: DataBon } | null = null;

async function muatDataBon(paksa = false): Promise<DataBon> {
  const [trx, diluar, pembayaran, barang, pengirim] = await Promise.all([
    ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1500, { segar: paksa }),
    ambilTabel<Diluar>('diluar', 500, { segar: paksa }),
    ambilTabel<Pembayaran>('pembayaran', 1500, { segar: paksa }),
    ambilTabel<BarangMasuk>('barang_masuk', 800, { segar: paksa }),
    ambilTabel<Pengirim>('pengirim', 400, { segar: paksa }),
  ]);
  // Tabel yang sama persis (dari cache) = hasil turunan yang sama.
  // Tanpa ini, tiap pindah menu Bon menghitung ulang alokasi +
  // pengelompokan seluruh riwayat dan terasa berat (17 Des 02:52).
  if (!paksa && bonCache && bonCache.refs[0] === trx && bonCache.refs[1] === diluar
    && bonCache.refs[2] === pembayaran && bonCache.refs[3] === barang && bonCache.refs[4] === pengirim) {
    return bonCache.hasil;
  }
  const alok = buatAlokasi(pembayaran, trx, diluar);
  const barangById = new Map(barang.map((b) => [b.id, b]));
  const namaBarang = (t: TransaksiPengecer) => barangById.get(t.barang_masuk_id ?? '')?.nama || t.jenis || 'Barang';
  // Format rincian PERSIS web (_tagihanPerTanggalRaw & pembayaranBonList):
  // Pengecer "Barang qty × Rp harga"; Diluar per item "Nama berat kg × Rp
  // harga" — untuk tagihan digabung ", ", untuk rincian pembayaran per item.
  const rinciTrxWeb = (t: TransaksiPengecer) => `${namaBarang(t)} ${formatAngka(t.qty)} × ${formatRupiah(t.harga)}`;
  const detailDiluarWeb = (x: Diluar): string[] => {
    if (x.mode === 'nominal' || !(x.items && x.items.length)) return ['Nominal langsung'];
    return x.items.map((i) => `${i.nama ? i.nama + ' ' : ''}${formatAngka(Number(i.berat ?? i.qty) || 0)} kg × ${formatRupiah(i.harga)}`);
  };
  const entri: EntriTagihan[] = [];
  const namaDikenal = new Set<string>();
  for (const t of trx) {
    if (t.pengecer) namaDikenal.add(kunciGrup(t.pengecer));
    if (isLapak(t)) continue;
    const sisa = sisaTrx(t, alok);
    if (!t.pengecer) continue;
    const a = alok.trx.get(t.id);
    if (sisa > 0) entri.push({
      id: t.id,
      nama: t.pengecer.trim(), kat: 'Pengecer', hari: t.hari || '', sisa, tu: a?.status === 'TU',
      hariBarang: barangById.get(t.barang_masuk_id ?? '')?.hari || t.hari || '',
      rinci: [tandaPengambil(t.pengecer, rinciTrxWeb(t))],
      desk: namaBarang(t), qty: Number(t.qty) || 0, harga: Number(t.harga) || 0,
      total: Number(t.total) || 0, bayar: a?.jumlah ?? 0,
    });
  }
  for (const x of diluar) {
    if (x.nama) namaDikenal.add(kunciGrup(x.nama));
    const sisa = sisaDiluar(x, alok);
    if (!x.nama) continue;
    const a = alok.diluar.get(x.id);
    if (sisa > 0) entri.push({
      id: x.id,
      nama: x.nama.trim(), kat: 'Diluar', hari: x.hari || '', sisa, tu: a?.status === 'TU',
      rinci: [tandaPengambil(x.nama, detailDiluarWeb(x).join(', '))],
      desk: rincianDiluar(x), qty: null, harga: null, total: totalDiluar(x), bayar: a?.jumlah ?? 0,
    });
  }
  // pembayaranBonList() web: pembayaran kind P/D digabung per nama + tanggal
  // bayar; metode & jenis digabung " & " dari semua baris sumber; rincian
  // dari target_ids pembayaran sumber, dikelompokkan per tanggal transaksi.
  interface GrupMentah {
    key: string; nama: string; tgl: string; jumlah: number;
    metodeSet: Set<string>; jenisSet: Set<string>;
    rinciMap: Map<string, { hari: string; kat: string; detail: string[] }>; payIds: string[]; namaLengkap: Set<string>; namaTarget: Set<string>;
  }
  const grupMap = new Map<string, GrupMentah>();
  // Grup pelunasan yang membawa baris TU saldo (kelebihan potongan
  // transaksi tertutup TU): baris TU itu bukan uang tunai hari
  // pelunasan, uangnya sudah masuk sebagai TU sebelumnya.
  const grupLunas = new Set(pembayaran.filter((p) => p.niat === 'Lunas' && p.grup_id).map((p) => p.grup_id));
  const trxById = new Map(trx.map((t) => [t.id, t]));
  const diluarById = new Map(diluar.map((x) => [x.id, x]));
  for (const p of pembayaran) {
    if (!p.tgl) continue; // baris Rp0 penanda konversi TU tetap masuk payIds siklus
    if (!((p.kind || 'P') === 'P' || p.kind === 'D')) continue;
    const nama = (p.nama || '-').trim();
    const key = kunciGrup(nama) + '|' + p.tgl + '|' + (p.metode || 'Cash');
    let g = grupMap.get(key);
    if (!g) {
      g = { key, nama: namaInduk(nama), tgl: p.tgl, jumlah: 0, metodeSet: new Set(), jenisSet: new Set(), rinciMap: new Map(), payIds: [], namaLengkap: new Set(), namaTarget: new Set() };
      grupMap.set(key, g);
    }
    g.namaLengkap.add(nama);
    for (const id of p.target_ids ?? []) {
      const tn = trxById.get(id)?.pengecer || diluarById.get(id)?.nama;
      if (tn) { g.namaLengkap.add(tn.trim()); g.namaTarget.add(tn.trim()); }
    }
    // Nominal yang tampil = uang SEBENARNYA, sama seperti riwayat
    // Edit Bayar (Jamalul 17 Des 03:06: nominal di Pembayaran Bon
    // berubah dari riwayatnya). Baris pelunasan transaksi tertutup TU
    // yang dipasangi potongan menyimpan jumlah = total - potongan
    // (pembukuan konversi TU), bukan uang tunai hari itu; yang
    // terhitung hanya porsi yang benar-benar teralokasi darinya.
    const saldoTu = p.niat === 'TU' && (Number(p.jumlah) || 0) > 0 && !!p.grup_id && grupLunas.has(p.grup_id);
    let jumlahTampil = saldoTu ? 0 : Number(p.jumlah) || 0;
    if (p.niat === 'Lunas' && (p.target_ids ?? []).length === 1) {
      const a = ((p.kind || 'P') === 'D' ? alok.diluar : alok.trx).get((p.target_ids ?? [])[0]);
      if (a && a.lunasPayId === p.id && a.rincian.some((x) => x.jenis === 'TU')) {
        const teralokasi = a.rincian
          .filter((x) => x.payId === p.id && x.jenis === 'Lunas')
          .reduce((s2, x) => s2 + x.jumlah, 0);
        if (teralokasi < jumlahTampil) jumlahTampil = teralokasi;
      }
    }
    g.jumlah += jumlahTampil;
    g.payIds.push(p.id);
    g.metodeSet.add(p.metode || 'Cash');
    if (!saldoTu) g.jenisSet.add(p.niat || 'TU');
    const sisiDiluar = (p.kind || 'P') === 'D';
    for (const idItem of p.target_ids ?? []) {
      const hari = sisiDiluar ? diluarById.get(idItem)?.hari : trxById.get(idItem)?.hari;
      if (!hari) continue;
      let r = g.rinciMap.get(hari);
      if (!r) { r = { hari, kat: sisiDiluar ? 'Diluar' : 'Pengecer', detail: [] }; g.rinciMap.set(hari, r); }
      if (sisiDiluar) {
        r.kat = 'Diluar';
        r.detail.push(...detailDiluarWeb(diluarById.get(idItem)!));
      } else {
        r.detail.push(rinciTrxWeb(trxById.get(idItem)!));
      }
    }
  }
  const pembayaranGrup: DataBon['pembayaranGrup'] = [...grupMap.values()].filter((g) => g.jumlah > 0).map((g) => ({
    // Nama tampil sesuai transaksi yang dibayar: bos yang ikut ambil
    // sendiri tetap tampil namanya, bukan hilang tertelan nama anak
    // buahnya. Tanpa target (data lama), pakai nama pembayaran.
    key: g.key, nama: gabungNama(g.namaTarget.size ? g.namaTarget : ([...g.namaLengkap].filter((n) => n !== g.nama).length ? [...g.namaLengkap].filter((n) => n !== g.nama) : [g.nama])), tgl: g.tgl, jumlah: g.jumlah, payIds: g.payIds,
    metode: [...g.metodeSet].join(' & '), jenis: [...g.jenisSet].join(' & '),
    rinci: [...g.rinciMap.values()].sort((a, b) => a.hari.localeCompare(b.hari))
      .map((r) => ({ tanggal: formatTanggal(r.hari), kat: r.kat, detail: r.detail })),
  }));
  const namaBarangByTrx = new Map(trx.map((t) => [t.id, namaBarang(t)]));
  const namaPengirimById = new Map(pengirim.map((x) => [x.id, x.nama || '']));
  const barangPengirim = barang
    .map((b) => ({
      id: b.id, pengirimId: b.pengirim_id ?? '', pengirim: namaPengirimById.get(b.pengirim_id ?? '') || '',
      hari: b.hari || '', nama: b.nama || 'Barang',
      qty: Number(b.qty) || 0, modal: Number(b.modal) || 0,
    }))
    .filter((b) => b.pengirim)
    .sort((a, b) => b.hari.localeCompare(a.hari));
  const hasil: DataBon = { alok, entri, pembayaranGrup, namaDikenal, trx, diluar, pembayaran, namaBarang: namaBarangByTrx, barangPengirim };
  bonCache = { refs: [trx, diluar, pembayaran, barang, pengirim], hasil };
  return hasil;
}

// ============================================================================
// Layar BON (tagihan) — struktur web view 'bon'
// ============================================================================
function BonTagihan({ navigation }: any) {
  const [tab, setTab] = useState('belum');
  const [data, setData] = useState<DataBon | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'orang' | 'tanggal'>('tanggal');
  const [urut, setUrut] = useState<'lama' | 'baru'>('lama');
  const [cari, setCari] = useState('');
  const [buka, setBuka] = useState<Record<string, boolean>>({});
  const [semuaBuka, setSemuaBuka] = useState(false);
  const [modeB, setModeB] = useState<'orang' | 'tanggal'>('orang');
  // Urutan bawaan pembayaran di web 'baru' (bonBayarUrut), tagihan 'lama'.
  const [urutB, setUrutB] = useState<'lama' | 'baru'>('baru');
  const [cariB, setCariB] = useState('');
  const [bukaB, setBukaB] = useState<Record<string, boolean>>({});
  const [semuaBukaB, setSemuaBukaB] = useState(false);
  const [bulanBayar, setBulanBayar] = useState('');
  // Pilihan cepat rentang pembayaran (permintaan Jamalul 9 Des 13:58,
  // dipindah KE DALAM popup pilihan bulan atas perintahnya 20:24):
  // seminggu / 2 minggu terakhir, menggantikan saringan bulan selama aktif.
  const [rentangB, setRentangB] = useState<null | '7H' | '14H'>(null);
  const [bulanPopup, setBulanPopup] = useState(false);
  // Saringan metode pembayaran bon: semua / TF / Cash (11 Des 09:15).
  const [metodeB, setMetodeB] = useState<'semua' | 'Tf' | 'Cash'>('semua');
  const [tahunPopup, setTahunPopup] = useState(() => Number(hariIniISO().slice(0, 4)));
  const [cariTunda, setCariTunda] = useState('');
  const [cariBTunda, setCariBTunda] = useState('');
  const [batasGrup, setBatasGrup] = useState(30);
  useEffect(() => { const t = setTimeout(() => { setCariTunda(cari); setBatasGrup(30); }, 250); return () => clearTimeout(t); }, [cari]);
  useEffect(() => { const t = setTimeout(() => { setCariBTunda(cariB); setBatasGrup(30); }, 250); return () => clearTimeout(t); }, [cariB]);

  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const hasil = await muatDataBon(paksa);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      setData((lama) => (lama === hasil ? lama : hasil));
    }
    catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const vm = useMemo(() => {
    if (!data) return null;
    // Total & pihak dari SEMUA tagihan (tagihanTotal/tagihanList web tidak
    // tersaring pencarian; pencarian hanya menyaring tampilan per grup).
    const total = data.entri.reduce((a, e) => a + e.sisa, 0);
    const kunciPihak = (e: EntriTagihan) => kunciNama(e.nama) === 'kontanan' ? 'kontanan::' + e.id : kunciGrup(e.nama);
    const pihak = new Set(data.entri.map(kunciPihak)).size;
    const q = kunciNama(cariTunda);
    const sumber = data.entri;
    // Nama persis yang dipilih dari saran tidak boleh menyeret nama
    // mirip/identik lain (Jamalul 20 Des 17:15).
    const adaPersis = !!q && sumber.some((e) => kunciNama(e.nama) === q || kunciGrup(e.nama) === q);
    const entri = sumber.filter((e) => !q || (adaPersis ? (kunciNama(e.nama) === q || kunciGrup(e.nama) === q) : kunciNama(e.nama).includes(q)));
    const arah = urut === 'lama' ? 1 : -1;
    // Per tanggal — _tagihanPerTanggalRaw web: per tanggal dikelompokkan
    // PER NAMA (Pengecer & Diluar nama sama jadi satu baris, kat digabung
    // " & "), rincian dideduplikasi, baris diurutkan sisa terbesar dulu.
    // Kontanan tetap per transaksi (keputusan Jamalul 8 Des 16:19).
    interface ItemTgl { k: string; nama: string; kat: string; sisa: number; total: number; lunas: boolean; tu: boolean; rinci: string[]; entriId?: string }
    const perTglMap = new Map<string, Map<string, ItemTgl & { kats: Set<string>; namaSet: Set<string> }>>();
    for (const e of entri) {
      if (!perTglMap.has(e.hari)) perTglMap.set(e.hari, new Map());
      const m = perTglMap.get(e.hari)!;
      const k = kunciPihak(e);
      const g = m.get(k) ?? { k, nama: e.nama, namaSet: new Set<string>(), kat: '', kats: new Set<string>(), sisa: 0, total: 0, lunas: true, tu: false, rinci: [], entriId: kunciNama(e.nama) === 'kontanan' ? e.id : undefined };
      g.namaSet.add(e.nama); g.nama = gabungNama(g.namaSet);
      g.sisa += e.sisa; g.total += e.total; g.lunas = g.lunas && !!e.lunas; g.tu = g.tu || e.tu; g.kats.add(e.kat);
      for (const r of e.rinci) if (!g.rinci.includes(r)) g.rinci.push(r);
      m.set(k, g);
    }
    const perTanggal = [...perTglMap.entries()]
      .map(([hari, m]) => {
        const items: ItemTgl[] = [...m.values()].map(({ kats, namaSet, ...g }) => ({ ...g, kat: [...kats].join(' & ') }))
          .sort((a, b) => b.sisa - a.sisa);
        return { hari, items, total: items.reduce((a, x) => a + x.sisa, 0) };
      })
      .sort((a, b) => arah * a.hari.localeCompare(b.hari));
    // Per orang — _tagihanPerOrangRaw web dibangun DARI daftar per tanggal;
    // urutan orang mengikuti tanggal tagihan pertamanya (lama) / terakhirnya
    // (baru), seri diurutkan nama.
    const perOrangMap = new Map<string, { nama: string; namaSet: Set<string>; perHari: Map<string, { sisa: number; total: number; lunas: boolean; rinci: string[]; entriId?: string }> }>();
    for (const g of perTanggal) {
      for (const it of g.items) {
        if (!perOrangMap.has(it.k)) perOrangMap.set(it.k, { nama: it.nama, namaSet: new Set(), perHari: new Map() });
        for (const n of it.nama.split(' · ')) perOrangMap.get(it.k)!.namaSet.add(n);
        perOrangMap.get(it.k)!.nama = gabungNama(perOrangMap.get(it.k)!.namaSet);
        const o = perOrangMap.get(it.k)!;
        const h = o.perHari.get(g.hari) ?? { sisa: 0, total: 0, lunas: true, rinci: [], entriId: it.entriId };
        h.sisa += it.sisa; h.total += it.total; h.lunas = h.lunas && it.lunas;
        for (const r of it.rinci) if (!h.rinci.includes(r)) h.rinci.push(r);
        o.perHari.set(g.hari, h);
      }
    }
    const perOrang = [...perOrangMap.entries()].map(([key, o]) => {
      const items = [...o.perHari.entries()].map(([hari, v]) => ({ hari, ...v })).sort((a, b) => arah * a.hari.localeCompare(b.hari));
      return { key, nama: o.nama, items, total: items.reduce((a, v) => a + v.sisa, 0), kunci: (arah === 1 ? items[0]?.hari : items[items.length - 1]?.hari) || '' };
    }).sort((a, b) => arah * a.kunci.localeCompare(b.kunci) || a.nama.localeCompare(b.nama));
    // Pembayaran — total bulan TIDAK tersaring pencarian (web
    // pembayaranBonTotalBulan); urutan grup mengikuti web: orang diurutkan
    // dari tanggal bayar pertama/terakhirnya, seri nama.
    const bulanList = [...new Set(data.pembayaranGrup.map((g) => g.tgl.slice(0, 7)))].sort();
    const bulanAktif = bulanBayar && bulanList.includes(bulanBayar) ? bulanBayar : (bulanList[bulanList.length - 1] || '');
    // Rentang cepat: 7H = hari ini + 6 hari ke belakang, 14H = +13 hari
    // (pola mode rentang menu Laba). Selama aktif, saringan bulan diganti.
    const batasRentang = rentangB ? (() => { const d = new Date(); d.setDate(d.getDate() - (rentangB === '7H' ? 6 : 13)); return d.toLocaleDateString('sv-SE'); })() : '';
    const grupPeriode = (rentangB
      ? data.pembayaranGrup.filter((g) => g.tgl >= batasRentang)
      : data.pembayaranGrup.filter((g) => g.tgl.startsWith(bulanAktif)))
      .filter((g) => metodeB === 'semua' || g.metode.split(' & ').includes(metodeB));
    const totalBayar = grupPeriode.reduce((a, g) => a + g.jumlah, 0);
    const qB = kunciNama(cariBTunda);
    const adaPersisB = !!qB && grupPeriode.some((g) => g.nama.split(' · ').some((n) => kunciNama(n) === qB) || g.key.split('|')[0] === qB);
    const grupBulan = grupPeriode.filter((g) => !qB || (adaPersisB
      ? (g.nama.split(' · ').some((n) => kunciNama(n) === qB) || g.key.split('|')[0] === qB)
      : kunciNama(g.nama).includes(qB)));
    const arahB = urutB === 'lama' ? 1 : -1;
    const perOrangBRaw = new Map<string, { nama: string; namaSet: Set<string>; items: typeof grupBulan; total: number }>();
    for (const g of grupBulan) {
      // Kunci orang dari key grup, bukan dari nama tampil gabungan
      // ("Klowor (Hj. Nani) · Hj. Nani" tidak boleh jadi orang lain).
      const k = g.key.split('|')[0];
      if (!perOrangBRaw.has(k)) perOrangBRaw.set(k, { nama: g.nama, namaSet: new Set(), items: [], total: 0 });
      for (const n of g.nama.split(' · ')) perOrangBRaw.get(k)!.namaSet.add(n);
      perOrangBRaw.get(k)!.nama = gabungNama(perOrangBRaw.get(k)!.namaSet);
      perOrangBRaw.get(k)!.items.push(g); perOrangBRaw.get(k)!.total += g.jumlah;
    }
    const perOrangB = [...perOrangBRaw.entries()].map(([key, v]) => {
      const items = [...v.items].sort((a, b) => arahB * a.tgl.localeCompare(b.tgl));
      const { namaSet, ...vv } = v; return { key, ...vv, items, kunci: (arahB === 1 ? items[0]?.tgl : items[items.length - 1]?.tgl) || '' };
    }).sort((a, b) => arahB * a.kunci.localeCompare(b.kunci) || a.nama.localeCompare(b.nama));
    const perTglBRaw = new Map<string, { tgl: string; items: typeof grupBulan; total: number }>();
    for (const g of grupBulan) {
      if (!perTglBRaw.has(g.tgl)) perTglBRaw.set(g.tgl, { tgl: g.tgl, items: [], total: 0 });
      perTglBRaw.get(g.tgl)!.items.push(g); perTglBRaw.get(g.tgl)!.total += g.jumlah;
    }
    const perTglB = [...perTglBRaw.values()]
      .map((v) => ({ ...v, items: [...v.items].sort((a, b) => a.nama.localeCompare(b.nama)) }))
      .sort((a, b) => arahB * a.tgl.localeCompare(b.tgl));
    return {
      pihak, total, perTanggal, perOrang,
      bulanList, bulanAktif, totalBayar,
      perOrangB, perTglB,
      jumlahGrup: data.pembayaranGrup.length,
      jumlahGrupBulan: grupPeriode.length,
      // Saran nama untuk kolom pencarian (nama yang benar-benar ada).
      namaTagihan: [...new Set(data.entri.map((e) => e.nama))].sort((a, b) => a.localeCompare(b)),
      namaBayar: [...new Set(grupPeriode.flatMap((g) => g.nama.split(' · ')))].sort((a, b) => a.localeCompare(b)),
    };
  }, [data, cariTunda, urut, cariBTunda, urutB, bulanBayar, rentangB, metodeB]);

  const toggleSemua = () => {
    const next = !semuaBuka;
    setSemuaBuka(next);
    if (!vm) return;
    const st: Record<string, boolean> = {};
    if (mode === 'tanggal') vm.perTanggal.forEach((g) => { st['t-' + g.hari] = next; });
    else vm.perOrang.forEach((o) => { st['o-' + o.key] = next; });
    setBuka(st);
  };
  const toggleSemuaB = () => {
    const next = !semuaBukaB;
    setSemuaBukaB(next);
    if (!vm) return;
    const st: Record<string, boolean> = {};
    if (modeB === 'tanggal') vm.perTglB.forEach((g) => { st['bt-' + g.tgl] = next; });
    else vm.perOrangB.forEach((o) => { st['bo-' + o.key] = next; });
    setBukaB(st);
  };

  // bayarDariBon() web: lompat ke Penjualan pada tanggal transaksi belum
  // lunas TERTUA milik nama itu (Pengecer didahulukan, lalu Diluar), agar
  // tombol + Bayar di sana yang ditekan. Untuk entri Kontanan (per
  // transaksi) tujuannya tanggal entri itu sendiri.
  const bayarDariBon = (nama: string, entriId?: string) => {
    if (!data) return;
    let target: EntriTagihan | undefined;
    if (entriId) target = data.entri.find((e) => e.id === entriId);
    if (!target) {
      const milik = data.entri
        .filter((e) => kunciGrup(e.nama) === kunciGrup(nama))
        .sort((a, b) => a.hari.localeCompare(b.hari));
      target = milik.find((e) => e.kat === 'Pengecer') ?? milik[0];
    }
    if (target) {
      // Lompat ke tanggal BARANG: di Penjualan transaksi tampil di bawah
      // barangnya, bukan pada tanggal ambil yang dipakai Bon.
      const tujuan = target.hariBarang || target.hari;
      setTanggalBersama(tujuan);
      // Auto-scroll + sorot baris tujuannya di Penjualan (permintaan
      // Jamalul 9 Des 13:24, meniru lompat Rekap Nota).
      navigation.navigate('Penjualan', { tanggal: tujuan, lompat: { kat: target.kat, id: target.id, nonce: Date.now() } });
    } else {
      navigation.navigate('Penjualan');
    }
  };

  const bukaPopupBulan = () => {
    if (vm?.bulanAktif) setTahunPopup(Number(vm.bulanAktif.slice(0, 4)));
    setBulanPopup(true);
  };

  const toolbar = (
    m: 'orang' | 'tanggal', setM: (v: 'orang' | 'tanggal') => void,
    u: 'lama' | 'baru', setU: (v: 'lama' | 'baru') => void,
    onSemua: () => void, semua: boolean,
    nilaiCari: string, setNilaiCari: (v: string) => void,
    namaSaran: string[] = [],
  ) => {
    // Saran nama hanya tampil saat mengetik (pola popup Pengecer): disaring
    // dari ketikan, hilang bila sudah sama persis dengan nama yang ada.
    const q = kunciNama(nilaiCari);
    const saran = q ? namaSaran.filter((n) => kunciNama(n).includes(q) && kunciNama(n) !== q).slice(0, 8) : [];
    return (
      <View style={{ marginBottom: 12 }}>
        <View style={s.toolbar}>
          <View style={s.segMode}>
            <TouchableOpacity style={[s.segModeBtn, m === 'orang' && s.segModeBtnOn]} onPress={() => setM('orang')} activeOpacity={0.75}>
              <PhIcon name="user" size={21} color={m === 'orang' ? '#fff' : '#475569'} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.segModeBtn, m === 'tanggal' && s.segModeBtnOn]} onPress={() => setM('tanggal')} activeOpacity={0.75}>
              <PhIcon name="calendar-blank" size={21} color={m === 'tanggal' ? '#fff' : '#475569'} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={s.toolBtn} onPress={() => setU(u === 'lama' ? 'baru' : 'lama')} activeOpacity={0.75}>
            <PhIcon name={u === 'lama' ? 'caret-double-down' : 'caret-double-up'} size={18} color="#334155" />
          </TouchableOpacity>
          <TouchableOpacity style={s.toolBtn} onPress={onSemua} activeOpacity={0.75}>
            <PhIcon name={semua ? 'arrows-in-simple' : 'arrows-out-simple'} size={19} color="#334155" />
          </TouchableOpacity>
          <View style={s.cariBox}>
            <FaIcon name="cari" size={12} color="#64748b" />
            <TextInput style={s.cariInput} value={nilaiCari} onChangeText={setNilaiCari} placeholder="Cari nama..." placeholderTextColor="#94a3b8" />
            {nilaiCari ? (
              <TouchableOpacity onPress={() => setNilaiCari('')} activeOpacity={0.7} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                <Text style={s.cariX}>✕</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
        {saran.length ? (
          <View style={s.saranRow}>
            {saran.map((n) => (
              <TouchableOpacity key={n} style={s.saranChip} activeOpacity={0.75} onPress={() => setNilaiCari(n)}>
                <Text style={s.saranChipT}>{n}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  const grupHead = (id: string, judul: string, sub: string, total: number, warna: string, bukaMap: Record<string, boolean>, setBukaMap: (v: any) => void, paksaBuka = false) => {
    // Saat pencarian aktif, grup yang cocok tampil terbuka (bukaCocokBon web).
    const open = !!bukaMap[id] || paksaBuka;
    return (
      <TouchableOpacity style={s.grupHead} activeOpacity={0.75} onPress={() => setBukaMap((b: any) => ({ ...b, [id]: !open }))}>
        <Text style={[s.panah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.grupJudul} numberOfLines={1}>{judul}</Text>
          <Text style={s.grupSub}>{sub}</Text>
        </View>
        <Text style={[s.grupTotal, { color: warna }]}>{formatRupiah(total)}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={screenStyles.root}>
      <AppHeader sticky />
      <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
      <TabKartuDua
        aktif={tab}
        onPilih={setTab}
        opsi={[
          { id: 'belum', label: 'Belum Bayar', sub: `${vm?.pihak ?? 0} pihak`, icon: <PhIcon name="clock-countdown" size={17} color={tab === 'belum' ? '#fff' : '#475569'} /> },
          { id: 'pembayaran', label: 'Pembayaran', sub: `${vm?.jumlahGrup ?? 0} pembayaran`, icon: <PhIcon name="wallet" size={17} color={tab === 'pembayaran' ? '#fff' : '#475569'} /> },
        ]}
      />
      <StateView loading={loading && !data} error={error} onRetry={() => load(true)} />

      {vm && tab === 'belum' ? (
        <>
          <Card style={{ padding: 20 }}>
            <Text style={s.totalLabel}>Total Belum Bayar (Pengecer &amp; Diluar)</Text>
            <Text style={s.totalValRose}>{formatRupiah(vm.total)}</Text>
            <Text style={s.totalSub}>{vm.pihak} pihak belum lunas</Text>
          </Card>
          {toolbar(mode, setMode, urut, setUrut, toggleSemua, semuaBuka, cari, setCari, vm.namaTagihan)}
          {vm.perTanggal.length === 0 && vm.perOrang.length === 0 ? (
            <Card><Text style={s.kosong}>Tidak ada catatan belum bayar.</Text></Card>
          ) : mode === 'tanggal' ? vm.perTanggal.slice(0, batasGrup).map((g) => {
            const id = 't-' + g.hari;
            const open = !!buka[id] || cariTunda.trim() !== '';
            return (
              <View key={id} style={s.grupCard}>
                {grupHead(id, formatTanggal(g.hari), `${g.items.length} pihak belum bayar`, g.total, '#be123c', buka, setBuka, cariTunda.trim() !== '')}
                {open ? g.items.map((it, i) => (
                  <View key={i} style={s.itemRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={s.itemNamaRow}>
                        <Text style={s.itemNama}>{it.nama}</Text>
                        <Text style={s.katBadge}>{it.kat}</Text>
                        {it.tu ? <Text style={s.tuBadge}>TU</Text> : null}
                      </View>
                      {it.rinci.map((r, j) => <Text key={j} style={s.rinciText}>{r}</Text>)}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.itemValRose}>{formatRupiah(it.sisa)}</Text>
                      <View style={s.btnBaris}>
                        <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => bayarDariBon(namaBonDariTampil(it.nama), it.entriId)}>
                            <Text style={s.cetakBtnText}>Bayar</Text>
                          </TouchableOpacity>
                        <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(it.nama), entriId: it.entriId })}>
                          <RiIcon name="printer-fill" size={14} color="#ffffff" /><Text style={s.cetakBtnText}>Cetak Bon</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )) : null}
              </View>
            );
          }) : vm.perOrang.slice(0, batasGrup).map((o) => {
            const id = 'o-' + o.key;
            const open = !!buka[id] || cariTunda.trim() !== '';
            return (
              <View key={id} style={s.grupCard}>
                {grupHead(id, o.nama, `${o.items.length} transaksi belum lunas`, o.total, '#be123c', buka, setBuka, cariTunda.trim() !== '')}
                {open ? (<>
                  {o.items.map((it, i) => (
                    <View key={i} style={s.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={s.itemNamaRow}>
                          <Text style={s.itemTgl}>{formatTanggal(it.hari)}</Text>
                        </View>
                        {it.rinci.map((r, j) => <Text key={j} style={s.rinciText}>{r}</Text>)}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.itemValRose}>{formatRupiah(it.sisa)}</Text>
                        <View style={s.btnBaris}>
                          <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => bayarDariBon(namaBonDariTampil(o.nama), it.entriId)}>
                            <Text style={s.cetakBtnText}>Bayar</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(o.nama), entriId: it.entriId })}>
                            <RiIcon name="printer-fill" size={14} color="#ffffff" /><Text style={s.cetakBtnText}>Cetak Bon</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  ))}
                  <View style={s.grupFooter}>
                    <Text style={s.grupFooterLabel}>Total belum bayar</Text>
                    <Text style={[s.grupFooterVal, { color: '#be123c' }]}>{formatRupiah(o.total)}</Text>
                  </View>
                </>) : null}
              </View>
            );
          })}
        </>
      ) : null}

      {vm && tab === 'pembayaran' ? (
        <>
          <Card style={{ padding: 20 }}>
            <Text style={s.totalLabel}>Total pembayaran bon</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              {(() => {
                const teksTotal = formatRupiah(vm.totalBayar);
                // Ukuran pasti dari panjang teks (pola ukuranNilaiStrip Nota,
                // tanpa auto-shrink): nominal panjang tidak menabrak kotak bulan.
                const fs = teksTotal.length > 15 ? 27 : teksTotal.length > 13 ? 30 : 32;
                return <Text style={[s.totalValEmerald, { flex: 1, fontSize: fs }]} numberOfLines={1}>{teksTotal}</Text>;
              })()}
              {vm.bulanList.length ? (
                <TouchableOpacity style={s.bulanBox} activeOpacity={0.75} onPress={bukaPopupBulan}>
                  <Text style={s.bulanTeks}>{rentangB ? (rentangB === '7H' ? '7 hari' : '14 hari') : vm.bulanAktif ? `${vm.bulanAktif.slice(5, 7)}/${vm.bulanAktif.slice(2, 4)}` : '-'}</Text>
                  <Text style={s.bulanChevron}>▾</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <Text style={s.totalSub}>{rentangB ? `${vm.jumlahGrupBulan} pembayaran · ${rentangB === '7H' ? 'seminggu terakhir' : '2 minggu terakhir'}` : `${vm.jumlahGrupBulan} pembayaran di bulan ini`}</Text>
          </Card>
          {toolbar(modeB, setModeB, urutB, setUrutB, toggleSemuaB, semuaBukaB, cariB, setCariB, vm.namaBayar)}
          <View style={s.metodeRow}>
            {([['semua', 'Semua'], ['Tf', 'TF'], ['Cash', 'Cash']] as const).map(([k, lb]) => (
              <TouchableOpacity key={k} activeOpacity={0.8} onPress={() => setMetodeB(k)}
                style={[s.metodeChip, metodeB === k && s.metodeChipOn]}>
                <Text style={[s.metodeChipT, metodeB === k && s.metodeChipTOn]}>{lb}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {vm.perOrangB.length === 0 ? (
            <Card><Text style={s.kosong}>{rentangB ? 'Tidak ada pembayaran pada rentang ini.' : 'Tidak ada pembayaran pada bulan ini.'}</Text></Card>
          ) : modeB === 'orang' ? vm.perOrangB.slice(0, batasGrup).map((o) => {
            const id = 'bo-' + o.key;
            const open = !!bukaB[id] || cariBTunda.trim() !== '';
            return (
              <View key={id} style={s.grupCard}>
                {grupHead(id, o.nama, `${o.items.length} pembayaran`, o.total, '#047857', bukaB, setBukaB, cariBTunda.trim() !== '')}
                {open ? o.items.map((g) => (
                  <View key={g.key} style={s.itemRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {g.rinci.length ? g.rinci.map((r, j) => (
                        <View key={j} style={s.rinciGrup}>
                          <Text style={s.rinciTgl}>{r.tanggal}{r.kat === 'Diluar' ? ' · Diluar' : ''}</Text>
                          {r.detail.map((d, k) => <Text key={k} style={s.rinciText}>{d}</Text>)}
                        </View>
                      )) : <Text style={s.rinciText}>{g.jenis === 'TU' ? 'Saldo TU, belum dipakai untuk tagihan' : 'Belum terhubung ke transaksi'}</Text>}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={s.itemValEmerald}>{formatRupiah(g.jumlah)}</Text>
                      <Text style={s.itemMeta}>{formatTanggal(g.tgl)}</Text>
                      <Text style={s.itemMeta}>{g.metode} · {g.jenis}</Text>
                      <View style={s.btnBaris}>
                        <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(g.nama), siklusPayIds: g.payIds })}>
                          <RiIcon name="printer-fill" size={14} color="#ffffff" /><Text style={s.cetakBtnText}>Cetak Bon</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )) : null}
              </View>
            );
          }) : vm.perTglB.slice(0, batasGrup).map((g) => {
            const id = 'bt-' + g.tgl;
            const open = !!bukaB[id] || cariBTunda.trim() !== '';
            return (
              <View key={id} style={s.grupCard}>
                {grupHead(id, formatTanggal(g.tgl), `${g.items.length} pembayaran`, g.total, '#047857', bukaB, setBukaB, cariBTunda.trim() !== '')}
                {open ? (<>
                  {g.items.map((it) => (
                    <View key={it.key} style={s.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.itemNama}>{it.nama}</Text>
                        {it.rinci.map((r, j) => (
                          <View key={j} style={s.rinciGrup}>
                            <Text style={s.rinciTgl}>{r.tanggal}{r.kat === 'Diluar' ? ' · Diluar' : ''}</Text>
                            {r.detail.map((d, k) => <Text key={k} style={s.rinciText}>{d}</Text>)}
                          </View>
                        ))}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={s.itemValEmerald}>{formatRupiah(it.jumlah)}</Text>
                        <Text style={s.itemMeta}>{it.metode} · {it.jenis}</Text>
                        <View style={s.btnBaris}>
                          <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(it.nama), siklusPayIds: it.payIds })}>
                            <RiIcon name="printer-fill" size={14} color="#ffffff" /><Text style={s.cetakBtnText}>Cetak Bon</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  ))}
                  <View style={s.grupFooter}>
                    <Text style={s.grupFooterLabel}>Total tanggal ini</Text>
                    <Text style={[s.grupFooterVal, { color: '#047857' }]}>{formatRupiah(g.total)}</Text>
                  </View>
                </>) : null}
              </View>
            );
          })}
        </>
      ) : null}
      {vm && ((tab === 'belum' && (mode === 'tanggal' ? vm.perTanggal.length : vm.perOrang.length) > batasGrup)
        || (tab === 'pembayaran' && (modeB === 'orang' ? vm.perOrangB.length : vm.perTglB.length) > batasGrup)) ? (
        <TouchableOpacity style={s.lagiBtn} activeOpacity={0.8} onPress={() => setBatasGrup((b) => b + 30)}>
          <Text style={s.lagiBtnText}>Tampilkan lagi</Text>
        </TouchableOpacity>
      ) : null}
      </ScrollView>
      <Modal visible={bulanPopup} transparent animationType="fade" onRequestClose={() => setBulanPopup(false)}>
        <View style={s.popupLatar}>
          <View style={s.popupPanel}>
            <View style={s.popupHead}>
              <Text style={s.popupJudul}>Pilih bulan</Text>
              <TouchableOpacity onPress={() => setBulanPopup(false)} activeOpacity={0.7} style={s.popupX}><Text style={s.popupXT}>✕</Text></TouchableOpacity>
            </View>
            {/* Pilihan cepat rentang DI DALAM popup pilihan bulan
                (perintah Jamalul 9 Des 20:24 — bukan kotak terpisah
                di luar seperti sebelumnya). */}
            {(['7H', '14H'] as const).map((k) => (
              <TouchableOpacity key={k} activeOpacity={0.8}
                style={[s.popRentang, rentangB === k ? s.popRentangOn : null]}
                onPress={() => { setRentangB(rentangB === k ? null : k); setBukaB({}); setBulanPopup(false); }}>
                <Text style={[s.popRentangT, rentangB === k ? s.popRentangTOn : null]}>{k === '7H' ? 'Seminggu terakhir' : '2 minggu terakhir'}</Text>
                {rentangB === k ? <Text style={s.popRentangTOn}>✓</Text> : null}
              </TouchableOpacity>
            ))}
            <View style={s.tahunRow}>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t - 1)}><Text style={s.tahunBtnT}>‹</Text></TouchableOpacity>
              <Text style={s.tahunTeks}>{tahunPopup}</Text>
              <TouchableOpacity style={s.tahunBtn} activeOpacity={0.7} onPress={() => setTahunPopup((t) => t + 1)}><Text style={s.tahunBtnT}>›</Text></TouchableOpacity>
            </View>
            <View style={s.blnGrid}>
              {['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'].map((lb, i) => {
                const b = `${tahunPopup}-${String(i + 1).padStart(2, '0')}`;
                const ada = (vm?.bulanList ?? []).includes(b);
                const aktif = !rentangB && vm?.bulanAktif === b;
                return (
                  <TouchableOpacity key={b} disabled={!ada} activeOpacity={0.75}
                    style={[s.blnSel, aktif ? s.blnSelOn : !ada && s.blnSelOff]}
                    onPress={() => { setBulanBayar(b); setRentangB(null); setBukaB({}); setBulanPopup(false); }}>
                    <Text style={[s.blnSelT, aktif && s.blnSelTOn]}>{lb}</Text>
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

// ============================================================================
// Layar CETAK BON — layout web view 'cetak' (9 Des 13:51: disamakan ke web
// dulu, gaya tetap senada menu lain): kartu Cetak Bon + panel Buat Bon,
// editor Transaksi (ketuk untuk mengeluarkan baris dari bon), kertas bon
// dengan kaki persis bpFooter() web, tombol WA melayang.
// ============================================================================
interface BarisNota { tgl: string; desk: string; qty: number | null; harga: number | null; nominal?: number; potongan: number; kunciItem?: string; potonganPerBaris?: boolean }
interface Cicilan { tgl: string; metode: string; jumlah: number; jenis?: string }

const totalBarisNota = (r: BarisNota) => (r.nominal !== undefined ? r.nominal : (r.qty ?? 0) * (r.harga ?? 0));

// Harga bayar pangkat (Jamalul 20 Des 20:11 WIB): potongan baris ini
// mengandung kelipatan Rp1.000 per kilo DAN harga bayarnya sendiri
// kelipatan Rp1.000, jadi tampilannya tidak pernah desimal (mis. harga
// 85.500 dipotong 1.000/kg = 84.500 tidak ditandai). Potongan Diluar
// banyak item menempel di item pertama untuk kaki bon, bukan potongan
// per baris, jadi tidak boleh melahirkan tanda harga bayar.
function hargaBayarPangkat(r: BarisNota): string | undefined {
  if (!r.potonganPerBaris || !(r.potongan > 0) || !r.qty || !r.harga) return undefined;
  // Potongan bisa campuran: kelipatan 1rb/kg ditambah potongan biasa
  // (Nasikin 20 Des: motong 1rb/kg + 10rb biasa) — pangkatnya harga
  // bayar dari bagian kelipatan ribunya saja. Toleransi seperseribu
  // rupiah per kilo untuk qty berkoma: 12.300 / 12,3 kg hitungan
  // float-nya 999,999… dan tanpa toleransi tandanya hilang, padahal
  // pas 1rb/kg; potongan kurang Rp1 pun tidak ikut terangkat.
  const perKiloBulat = Math.floor((r.potongan / r.qty + 0.001) / 1000) * 1000;
  if (perKiloBulat < 1000) return undefined;
  const bayar = r.harga - perKiloBulat;
  if (bayar <= 0 || bayar % 1000 !== 0) return undefined;
  return formatModalSingkat(bayar);
}

// Port notaAktifData() web: baris bon = item yang belum lunas dari nama
// itu PLUS item lain yang terhubung lewat pembayaran TU yang sama
// (item Pengecer yang sudah lunas tetap tidak tampil; Diluar yang
// terhubung tampil walau lunas). Cicilan = pembayaran aktif: semua
// pembayaran Diluar + pembayaran Pengecer yang menyentuh item terbuka.
function notaAktifBon(data: DataBon, nama: string, entriId?: string): { hasHistory: boolean; allLunas: boolean; rows: BarisNota[]; cicilan: Cicilan[]; pilihKontanan?: boolean } {
  const kosong = { hasHistory: false, allLunas: false, rows: [] as BarisNota[], cicilan: [] as Cicilan[] };
  const nm = kunciGrup(namaBonDariTampil(nama));
  if (!nm) return kosong;
  // Kontanan BUKAN satu orang (keputusan Jamalul 8 Des 16:19): bonnya
  // per transaksi, tidak boleh menggabungkan transaksi orang berbeda
  // (dibereskan 11 Des 09:15). Tanpa transaksi terpilih, layar Cetak
  // Bon menampilkan daftar transaksi Kontanan untuk dipilih.
  if (nm === 'kontanan') {
    if (!entriId) return { hasHistory: true, allLunas: false, rows: [], cicilan: [], pilihKontanan: true };
    const { alok } = data;
    const t = data.trx.find((x) => x.id === entriId && !isLapak(x));
    const x = !t ? data.diluar.find((y) => y.id === entriId) : undefined;
    if (!t && !x) return { hasHistory: true, allLunas: false, rows: [], cicilan: [], pilihKontanan: true };
    const rows: BarisNota[] = [];
    if (t) {
      rows.push({ tgl: t.hari || '', desk: data.namaBarang.get(t.id) || '', qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(t.id)?.potongan ?? 0, kunciItem: 'P:' + t.id, potonganPerBaris: true });
    } else if (x) {
      const pot = alok.diluar.get(x.id)?.potongan ?? 0;
      if (x.mode === 'nominal') rows.push({ tgl: x.hari || '', desk: '', qty: null, harga: null, nominal: Number(x.nominal) || 0, potongan: pot, kunciItem: 'D:' + x.id });
      else (x.items ?? []).forEach((sub, idx) => rows.push({ tgl: x.hari || '', desk: sub.nama || '', qty: Number(sub.berat ?? sub.qty) || 0, harga: Number(sub.harga) || 0, potongan: idx === 0 ? pot : 0, kunciItem: idx === 0 ? 'D:' + x.id : undefined, potonganPerBaris: (x.items ?? []).length === 1 }));
    }
    const a = t ? alok.trx.get(t.id) : alok.diluar.get(x!.id);
    const payById = new Map(data.pembayaran.map((pp) => [pp.id, pp]));
    const cicilan: Cicilan[] = (a?.rincian ?? []).filter((r) => r.jumlah > 0).map((r) => {
      const pp = payById.get(r.payId);
      return { tgl: pp?.tgl || '', metode: pp?.metode || 'Cash', jumlah: r.jumlah };
    });
    return { hasHistory: true, allLunas: false, rows, cicilan };
  }
  const { alok } = data;
  const allTrx = data.trx.filter((t) => !isLapak(t) && kunciGrup(t.pengecer) === nm);
  const allDil = data.diluar.filter((x) => kunciGrup(x.nama) === nm);
  const hasHistory = allTrx.length > 0 || allDil.length > 0;
  if (!hasHistory) return kosong;
  const hasUnpaid = allTrx.some((t) => sisaTrx(t, alok) > 0) || allDil.some((x) => sisaDiluar(x, alok) > 0);
  if (!hasUnpaid) return { hasHistory: true, allLunas: true, rows: [], cicilan: [] };

  type Item = { kind: 'P' | 'D'; id: string; hari: string; lunas: boolean };
  const items: Item[] = [
    ...allTrx.map((t) => ({ kind: 'P' as const, id: t.id, hari: t.hari || '', lunas: alok.trx.get(t.id)?.lunas ?? false })),
    ...allDil.map((x) => ({ kind: 'D' as const, id: x.id, hari: x.hari || '', lunas: alok.diluar.get(x.id)?.lunas ?? false })),
  ].sort((a, b) => a.hari.localeCompare(b.hari));
  const allPays = data.pembayaran
    .filter((p) => kunciGrup(p.nama) === nm)
    .sort((a, b) => (a.tgl || '').localeCompare(b.tgl || ''));

  const includedKeys = new Set<string>();
  const includedPayIds = new Set<string>();
  items.forEach((it) => { if (!it.lunas) includedKeys.add(it.kind + ':' + it.id); });
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of allPays) {
      if (includedPayIds.has(c.id)) continue;
      const k = (c.kind || 'P') === 'D' ? 'D' : 'P';
      const cIds = c.target_ids ?? [];
      const touches = cIds.length === 0 || cIds.some((id) => includedKeys.has(k + ':' + id));
      if (touches) {
        includedPayIds.add(c.id);
        changed = true;
        for (const id of cIds) includedKeys.add(k + ':' + id);
      }
    }
  }
  const activeItems = items.filter((it) => includedKeys.has(it.kind + ':' + it.id));
  const activePayments = allPays.filter((c) => includedPayIds.has(c.id));

  const trxById = new Map(data.trx.map((t) => [t.id, t]));
  const dilById = new Map(data.diluar.map((x) => [x.id, x]));
  const rows: BarisNota[] = [];
  for (const it of activeItems) {
    // Seluruh transaksi siklus tampil, termasuk yang sudah tertutup
    // TU/lunas sebagian (Jamalul 17 Des 06:28).
    if (it.kind === 'P') {
      const t = trxById.get(it.id);
      if (!t) continue;
      rows.push({ tgl: it.hari, desk: tandaPengambil(t.pengecer, data.namaBarang.get(it.id) || ''), qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(it.id)?.potongan ?? 0, kunciItem: 'P:' + it.id, potonganPerBaris: true });
    } else {
      const x = dilById.get(it.id);
      if (!x) continue;
      const pot = alok.diluar.get(it.id)?.potongan ?? 0;
      if (x.mode === 'nominal') {
        rows.push({ tgl: it.hari, desk: tandaPengambil(x.nama, ''), qty: null, harga: null, nominal: Number(x.nominal) || 0, potongan: pot, kunciItem: 'D:' + it.id });
      } else {
        (x.items ?? []).forEach((sub, idx) => {
          rows.push({ tgl: it.hari, desk: tandaPengambil(x.nama, sub.nama || ''), qty: Number(sub.berat ?? sub.qty) || 0, harga: Number(sub.harga) || 0, potongan: idx === 0 ? pot : 0, kunciItem: idx === 0 ? 'D:' + it.id : undefined, potonganPerBaris: (x.items ?? []).length === 1 });
        });
      }
    }
  }
  // Cicilan bon = pembayaran yang uangnya benar-benar masuk ke item
  // yang TAMPIL sebagai baris bon, sebesar PORSI yang masuk ke baris
  // itu — bukan jumlah penuh pembayaran (keluhan Jamalul 9 Des 15:29:
  // TU yang tampil belum benar; aturan lama menampilkan jumlah penuh
  // pembayaran / menyaring pakai target yang tak cocok untuk simpanan
  // aplikasi yang target_ids TU-nya kosong).
  const porsi = new Map<string, number>();
  for (const it of activeItems) {
    const a = it.kind === 'P' ? alok.trx.get(it.id) : alok.diluar.get(it.id);
    for (const r of a?.rincian ?? []) if (r.jumlah > 0) porsi.set(r.payId, (porsi.get(r.payId) ?? 0) + r.jumlah);
  }
  const cicilan: Cicilan[] = activePayments
    .filter((c) => (porsi.get(c.id) ?? 0) > 0)
    .map((c) => ({ tgl: c.tgl || '', metode: c.metode || 'Cash', jumlah: c.niat === 'TU' ? (Number(c.jumlah) || 0) : (porsi.get(c.id) ?? 0), jenis: c.niat ?? undefined }));
  return { hasHistory: true, allLunas: false, rows, cicilan };
}

// Port bpFooter() web: JUMLAH (hanya bila baris tampil > 1), cicilan
// dikelompokkan per jenis (TF bila metode Tf, selain itu TU) + tanggal
// bayar dengan nilai "- Rp X" merah kecil, lalu SISA; baris data + baris
// kaki diisi baris kosong sampai total 13.
interface BarisTukar { desk: string; qty: number; harga: number; hari?: string }
function kakiBon(rowsTampil: BarisNota[], cicilan: Cicilan[], tukar: BarisTukar[] = []): EntriKaki[] {
  const out: EntriKaki[] = [];
  const total = rowsTampil.reduce((s, r) => s + totalBarisNota(r), 0);
  // Nilai kaki TANPA awalan "Rp" (perintah Jamalul 9 Des 19:21) agar
  // teks tidak perlu diperkecil demi muat kolom — ukuran font wajar.
  const potAwal = rowsTampil.reduce((s, r) => s + r.potongan, 0);
  const bayarAwal = cicilan.filter((c) => c.jumlah > 0).reduce((s, c) => s + c.jumlah, 0);
  // Bon lunas: JUMLAH langsung jumlah bayarnya (Jamalul 17 Des 06:24),
  // potongan tidak ditampilkan, hanya warna total barisnya dibedakan.
  const jumlahTampil = bayarAwal >= total - potAwal && bayarAwal > 0 ? bayarAwal : total - potAwal;
  // Kaki bon lunas simpel (Jamalul 21 Des): bayar sama JUMLAH, lingkari
  // JUMLAH-nya saja tanpa baris LUNAS dobel; ada potongan, lingkari
  // bayarnya (LUNAS) dan POTONGAN tampil di bawahnya.
  const tukarTotalAwal = tukar.filter((t) => t.qty > 0 && t.harga > 0).reduce((a, t) => a + Math.round(t.qty * t.harga), 0);
  const simpelSama = bayarAwal > 0 && bayarAwal + tukarTotalAwal === total;
  if (simpelSama && rowsTampil.length === 1 && !tukarTotalAwal) out.push({ l: 'LINGKARI_BARIS', v: '', lingkaran: true });
  else if (simpelSama) out.push({ l: 'JUMLAH', v: formatAngka(total), tebal: true, warna: '#047857', lingkaran: true });
  else if (!(bayarAwal > 0 && bayarAwal + tukarTotalAwal >= total - potAwal) && (rowsTampil.length > 1 || cicilan.length > 0 || potAwal > 0)) out.push({ l: 'JUMLAH', v: formatAngka(total), tebal: true });
  const cicilanValid = cicilan.filter((c) => c.jumlah > 0);
  const grup = new Map<string, number>();
  for (const c of cicilanValid) {
    const jenis = c.jenis === 'Lunas' ? ((c.metode || '').toLowerCase() === 'tf' ? 'TF' : 'CASH') : (c.metode || '').toLowerCase() === 'tukar' ? 'TUKAR' : (c.metode || '').toLowerCase() === 'tf' ? 'TF' : 'TU';
    const k = jenis + '|' + c.tgl;
    grup.set(k, (grup.get(k) ?? 0) + c.jumlah);
  }
  for (const [k, jml] of grup) {
    const [jenis, tgl] = k.split('|');
    // Tanggal label cicilan DD/MM/YY — pakai tahun lagi (perintah
    // Jamalul 9 Des 20:39, membatalkan penyingkatan DD/MM 18:56;
    // ukuran huruf label kecil menyesuaikan, lihat fsL).
    const dm = tgl.length >= 10 ? `${tgl.slice(8, 10)}/${tgl.slice(5, 7)}/${tgl.slice(2, 4)}` : formatTanggal(tgl);
    out.push({ l: `${jenis}-${dm}`, v: '- ' + formatAngka(jml), red: true, kecil: true });
  }
  // Tukar barang (Jamalul 17 Des 05:05): barang yang diambil dari
  // pembeli memotong tagihannya, tampil per barang di kaki bon.
  // Barang centengan tampil sebagai baris bon sendiri (negatif,
  // jarak satu baris kosong), bukan baris "TUKAR" di kaki
  // (Jamalul 17 Des 05:20).
  const tukarValid = tukar.filter((t) => t.qty > 0 && t.harga > 0);
  if (tukarValid.length) {
    out.push({ l: '', v: '' });
    for (const t of tukarValid) {
      out.push({
        l: '', v: '', warna: '#047857',
        baris: {
          tgl: t.hari && t.hari.length >= 10 ? `${t.hari.slice(8, 10)}/${t.hari.slice(5, 7)}/${t.hari.slice(2, 4)}` : '',
          desk: t.desk || 'Barang', qty: formatAngka(t.qty), harga: formatAngka(t.harga),
          total: formatAngka(Math.round(t.qty * t.harga)),
        },
      });
    }
    out.push({ l: 'JUMLAH', v: formatAngka(tukarValid.reduce((a, t) => a + Math.round(t.qty * t.harga), 0)), tebal: true, warna: '#047857' });
  }
  if (cicilanValid.length > 0 || tukarValid.length > 0) {
    const bayar = cicilan.reduce((s, c) => s + c.jumlah, 0);
    const pot = rowsTampil.reduce((s, r) => s + r.potongan, 0);
    const tukarTotal = tukarValid.reduce((s, t) => s + Math.round(t.qty * t.harga), 0);
    const sisaAkhir = jumlahTampil - bayar - tukarTotal;
    if (sisaAkhir === 0 && !simpelSama) out.push({ l: 'LUNAS', v: formatAngka(bayar + tukarTotal), tebal: true, warna: '#047857', lingkaran: true });
    else if (!simpelSama) out.push({ l: 'SISA', v: formatAngka(sisaAkhir), tebal: true, ...(sisaAkhir < 0 ? { warna: '#be123c' } : {}) });
    // Potongan yang tampil harus ketemu: JUMLAH asli - LUNAS.
    const potTampil = sisaAkhir === 0 ? total - (bayar + tukarTotal) : pot;
    if (potTampil > 0) out.push({ l: 'POTONGAN', v: '- ' + formatAngka(potTampil), red: true, kecil: true });
  }
  for (let i = rowsTampil.length + out.length; i < 13; i++) out.push({ l: '', v: '' });
  return out;
}

/** Ukuran huruf nama "Kepada Yth" mengikuti panjang nama agar selalu
 *  satu baris di kolom TOTAL (~110px di HP 412): nama pendek tetap
 *  15.5 seperti canvas web, nama panjang dikecilkan bertahap.
 *  Dikalibrasi dari lebar nyata Open Sans ExtraBold. */
function ukuranNamaYth(nama: string): number {
  const n = (nama || '').trim().length;
  if (n <= 10) return 15.5;
  if (n <= 12) return 13.5;
  if (n <= 14) return 11.5;
  if (n <= 17) return 10;
  if (n <= 20) return 9;
  return 8;
}

// Bon per siklus dari tab Pembayaran (Jamalul 17 Des 05:48): hanya
// lewat menu Bon Pembayaran, menampilkan transaksi siklus pembayaran
// itu (termasuk yang sudah lunas) agar datanya bisa dilihat/dicetak,
// berbeda dari bon Belum Bayar yang hanya sisa tagihan.
function bonSiklus(data: DataBon, nama: string, payIds: string[]): { rows: BarisNota[]; cicilan: Cicilan[] } {
  const nm = kunciGrup(namaBonDariTampil(nama));
  const paySet = new Set(payIds);
  const { alok } = data;
  type Item = { kind: 'P' | 'D'; id: string; hari: string };
  const semua: Item[] = [
    ...data.trx.filter((t) => !isLapak(t) && kunciGrup(t.pengecer) === nm)
      .map((t) => ({ kind: 'P' as const, id: t.id, hari: t.hari || '' })),
    ...data.diluar.filter((x) => kunciGrup(x.nama) === nm)
      .map((x) => ({ kind: 'D' as const, id: x.id, hari: x.hari || '' })),
  ].sort((a, b) => a.hari.localeCompare(b.hari));
  const alokItem = (it: Item) => (it.kind === 'P' ? alok.trx.get(it.id) : alok.diluar.get(it.id));
  // Baris TU se-grup pelunasan (saldo positif / penyeimbang negatif
  // potongan TU) bukan pembayaran siklus ini: saldo positif yang
  // menutup transaksi berikutnya tidak boleh menyeret transaksi
  // itu masuk bon lunas siklus ini.
  const grupPelunasan = new Set(data.pembayaran.filter((pp) => pp.niat === 'Lunas' && pp.grup_id).map((pp) => pp.grup_id));
  const idSaldoTu = new Set(data.pembayaran
    .filter((pp) => pp.niat === 'TU' && !!pp.grup_id && grupPelunasan.has(pp.grup_id))
    .map((pp) => pp.id));
  const tersentuh = semua.filter((it) => {
    const a = alokItem(it);
    return a && (a.rincian.some((r) => paySet.has(r.payId) && !idSaldoTu.has(r.payId)) || (a.lunasPayId && paySet.has(a.lunasPayId)));
  });
  // Satu siklus tutup saat ada pelunasan: isinya transaksi yang
  // ditutup pelunasan itu (target_ids) plus yang tersentuh
  // pembayarannya — bukan sebagian saja (screenshot Jamalul
  // 17 Des 05:55: hanya 4 dari 9 transaksi H. SK yang tampil).
  const targetIds = new Set<string>();
  for (const pp of data.pembayaran) {
    if (paySet.has(pp.id)) (pp.target_ids ?? []).forEach((id) => targetIds.add(id));
  }
  const adaPelunasan = data.pembayaran.some((pp) => paySet.has(pp.id) && pp.niat === 'Lunas');
  // Tombol Cetak Bon mana pun dalam satu siklus (TU maupun
  // pelunasan) menampilkan siklus itu utuh (Jamalul 20 Des
  // 17:15-17:23, kasus TU H. SK hanya tampil 1 transaksi):
  // perluas dari pembayaran yang diketuk lewat grup pelunasan,
  // targetnya, dan pembayaran penutup tiap transaksi, berulang
  // sampai tidak ada yang baru. Nomor siklus mesin tidak bisa
  // dipakai: pelunasan per transaksi memecah sisa ke nomor baru.
  const payByIdAwal = new Map(data.pembayaran.map((pp) => [pp.id, pp]));
  const itemIds = new Set<string>();
  let berubah = true;
  while (berubah) {
    berubah = false;
    const tambahPay = (id: string | null | undefined) => {
      if (id && !paySet.has(id) && payByIdAwal.has(id)) { paySet.add(id); berubah = true; }
    };
    const tambahItem = (id: string) => { if (!itemIds.has(id)) { itemIds.add(id); berubah = true; } };
    for (const pp of data.pembayaran) {
      if (!paySet.has(pp.id)) continue;
      if (pp.grup_id) data.pembayaran.filter((x) => x.grup_id === pp.grup_id).forEach((x) => tambahPay(x.id));
      (pp.target_ids ?? []).forEach(tambahItem);
    }
    for (const it of semua) {
      const a = alokItem(it);
      if (!a) continue;
      const tersentuhPay = a.rincian.some((r) => paySet.has(r.payId) && !idSaldoTu.has(r.payId))
        || (!!a.lunasPayId && paySet.has(a.lunasPayId));
      if (tersentuhPay) tambahItem(it.id);
      if (itemIds.has(it.id)) {
        tambahPay(a.lunasPayId);
        a.rincian.forEach((r) => { if (!idSaldoTu.has(r.payId)) tambahPay(r.payId); });
      }
    }
  }
  const adaLunasSiklus = data.pembayaran.some((pp) => paySet.has(pp.id) && pp.niat === 'Lunas');
  // Belum ada pelunasan: siklus masih terbuka, transaksi baru
  // yang belum lunas ikut tampil dan terus nambah.
  const items = itemIds.size
    ? semua.filter((it) => itemIds.has(it.id) || (!adaLunasSiklus && !(alokItem(it)?.lunas ?? false)))
    : adaPelunasan
      ? semua.filter((it) => targetIds.has(it.id) || tersentuh.includes(it))
      : semua.filter((it) => tersentuh.includes(it) || !(alokItem(it)?.lunas ?? false));
  const trxById = new Map(data.trx.map((t) => [t.id, t]));
  const dilById = new Map(data.diluar.map((x) => [x.id, x]));
  const rows: BarisNota[] = [];
  for (const it of items) {
    if (it.kind === 'P') {
      const t = trxById.get(it.id);
      if (t) rows.push({ tgl: it.hari, desk: tandaPengambil(t.pengecer, data.namaBarang.get(it.id) || ''), qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(it.id)?.potongan ?? 0, kunciItem: 'P:' + it.id, potonganPerBaris: true });
    } else {
      const x = dilById.get(it.id);
      if (!x) continue;
      const pot = alok.diluar.get(it.id)?.potongan ?? 0;
      if (x.mode === 'nominal') rows.push({ tgl: it.hari, desk: tandaPengambil(x.nama, ''), qty: null, harga: null, nominal: Number(x.nominal) || 0, potongan: pot, kunciItem: 'D:' + it.id });
      else (x.items ?? []).forEach((sub, idx) => rows.push({ tgl: it.hari, desk: tandaPengambil(x.nama, sub.nama || ''), qty: Number(sub.berat ?? sub.qty) || 0, harga: Number(sub.harga) || 0, potongan: idx === 0 ? pot : 0, kunciItem: idx === 0 ? 'D:' + it.id : undefined, potonganPerBaris: (x.items ?? []).length === 1 }));
    }
  }
  const payById = new Map(data.pembayaran.map((pp) => [pp.id, pp]));
  const cicilan: Cicilan[] = [];
  const tuTerhitung = new Set<string>();
  const lunasPerPay = new Map<string, number>();
  for (const it of items) {
    for (const r of alokItem(it)?.rincian ?? []) {
      if (r.jumlah <= 0) continue;
      const pp = payById.get(r.payId);
      if (r.jenis === 'TU') {
        if (tuTerhitung.has(r.payId)) continue;
        tuTerhitung.add(r.payId);
        cicilan.push({ tgl: pp?.tgl || '', metode: pp?.metode || 'Cash', jumlah: Number(pp?.jumlah) || r.jumlah, jenis: 'TU' });
      } else {
        lunasPerPay.set(r.payId, (lunasPerPay.get(r.payId) ?? 0) + r.jumlah);
      }
    }
  }
  for (const [payId, jumlah] of lunasPerPay) {
    const pp = payById.get(payId);
    // Uang sebenarnya baris pelunasan (sama Pembayaran Bon): baris
    // konversi TU berpotongan hanya terhitung porsi Lunas-nya.
    let tampil = jumlah;
    if (pp && (pp.target_ids ?? []).length === 1) {
      const a = ((pp.kind || 'P') === 'D' ? alok.diluar : alok.trx).get((pp.target_ids ?? [])[0]);
      if (a && a.lunasPayId === pp.id && a.rincian.some((x) => x.jenis === 'TU')) {
        const teralokasi = a.rincian.filter((x) => x.payId === pp.id && x.jenis === 'Lunas').reduce((s2, x) => s2 + x.jumlah, 0);
        tampil = Math.min(Number(pp.jumlah) || 0, teralokasi);
      }
    }
    cicilan.push({ tgl: pp?.tgl || '', metode: pp?.metode || 'Cash', jumlah: tampil, jenis: 'Lunas' });
  }
  // Penyeimbang negatif + saldo positif potongan TU (17 Des 12:42):
  // Cash yang tampil harus uang tunai persis (baris Lunas bersisa
  // dikurangi penyeimbang), dan TU yang tampil hanya yang terpakai
  // di siklus ini (TU penuh dikurangi saldo yang mengalir ke
  // transaksi berikutnya), agar JUMLAH = TU + Cash klop.
  for (const pp of data.pembayaran) {
    if (!paySet.has(pp.id) || !idSaldoTu.has(pp.id)) continue;
    const jml = Number(pp.jumlah) || 0;
    if (jml < 0) {
      let sisaKurangi = -jml;
      for (let i = cicilan.length - 1; i >= 0 && sisaKurangi > 0; i--) {
        if (cicilan[i].jenis !== 'Lunas') continue;
        const kurangi = Math.min(cicilan[i].jumlah, sisaKurangi);
        cicilan[i] = { ...cicilan[i], jumlah: cicilan[i].jumlah - kurangi };
        sisaKurangi -= kurangi;
      }
    } else if (jml > 0) {
      let sisaKurangi = jml;
      for (let i = cicilan.length - 1; i >= 0 && sisaKurangi > 0; i--) {
        if (cicilan[i].jenis !== 'TU') continue;
        const kurangi = Math.min(cicilan[i].jumlah, sisaKurangi);
        cicilan[i] = { ...cicilan[i], jumlah: cicilan[i].jumlah - kurangi };
        sisaKurangi -= kurangi;
      }
    }
  }
  const cicilanBersih = cicilan.filter((c) => c.jumlah > 0);
  cicilanBersih.sort((a, b) => a.tgl.localeCompare(b.tgl));
  return { rows, cicilan: cicilanBersih };
}

function CetakBon({ route }: any) {
  const kepadaParam: string | undefined = route?.params?.kepada;
  const entriParam: string | undefined = route?.params?.entriId;
  const siklusParam: string[] | undefined = route?.params?.siklusPayIds;
  const [kepada, setKepada] = useState('');
  const [kontananId, setKontananId] = useState<string | undefined>(undefined);
  const [siklusPayIds, setSiklusPayIds] = useState<string[] | undefined>(undefined);
  const [data, setData] = useState<DataBon | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [namaLangsung, setNamaLangsung] = useState('');
  const [tanggal, setTanggal] = useState(hariIniISO());
  const [items, setItems] = useState<Array<{ deskripsi: string; qty: string; harga: string }>>([{ deskripsi: '', qty: '', harga: '' }]);
  // Mode 'langsung' web: baris hasil panel Buat Bon (menimpa baris tagihan).
  const [manual, setManual] = useState<BarisNota[] | null>(null);
  // Indeks baris yang dikeluarkan dari bon (editor Transaksi web).
  const [keluar, setKeluar] = useState<number[]>([]);
  const [tukarOpen, setTukarOpen] = useState(false);
  const [tukarItems, setTukarItems] = useState<Array<{ id: string; pengirimId: string; pengirim: string; deskripsi: string; hari: string; qty: string; harga: string }>>([]);
  const [tukarCari, setTukarCari] = useState('');

  const versiData = pakaiVersiData();
  const urutanMuatRef = useRef(0);
  const muat = useCallback(async (paksa = false) => {
    const urutan = ++urutanMuatRef.current;
    try {
      const hasil = await muatDataBon(paksa);
      if (urutan !== urutanMuatRef.current) return;
      setData((lama) => (lama === hasil ? lama : hasil)); setError(null);
    }
    catch (e) { if (urutan === urutanMuatRef.current) setError(e instanceof Error ? e.message : 'Gagal memuat data'); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { void muat(); }, [muat]));
  React.useEffect(() => {
    if (kepadaParam) { setKepada(kepadaParam); setKontananId(entriParam); setSiklusPayIds(siklusParam); setManual(null); setKeluar([]); setTukarItems([]); setTukarOpen(false); }
  }, [kepadaParam, entriParam, siklusParam]);

  const auto = useMemo(() => (data ? notaAktifBon(data, kepada, kontananId) : null), [data, kepada, kontananId]);
  const siklus = useMemo(
    () => (data && siklusPayIds?.length ? bonSiklus(data, kepada, siklusPayIds) : null),
    [data, kepada, siklusPayIds],
  );
  const rowsMentah: BarisNota[] = manual ?? siklus?.rows ?? (auto && !auto.allLunas ? auto.rows : []);
  const rowsTampil = rowsMentah.filter((_, i) => !keluar.includes(i));
  const tukarBaris: BarisTukar[] = tukarItems
    .map((r) => ({ desk: r.deskripsi.trim(), qty: keDesimal(r.qty), harga: Number(r.harga) || 0, hari: r.hari }))
    .filter((r) => r.qty > 0 && r.harga > 0);
  // Baris dikeluarkan lewat editor Transaksi: TU/cash di kaki bon
  // harus porsi baris yang TAMPIL saja (pola notaBayar web), bukan
  // pembayaran siklus penuh — kalau tidak, JUMLAH sebagian bertemu
  // LUNAS/POTONGAN siklus penuh dan angkanya tidak ketemu.
  const cicilanTampil: Cicilan[] = (() => {
    if (manual) return [];
    if (!keluar.length || !data) return siklus?.cicilan ?? auto?.cicilan ?? [];
    const payById = new Map(data.pembayaran.map((pp) => [pp.id, pp]));
    const hasil: Cicilan[] = [];
    for (const r of rowsTampil) {
      if (!r.kunciItem) continue;
      const [kind, id] = [r.kunciItem.slice(0, 1), r.kunciItem.slice(2)];
      const a = kind === 'D' ? data.alok.diluar.get(id) : data.alok.trx.get(id);
      for (const x of a?.rincian ?? []) {
        if (x.jumlah <= 0) continue;
        const pp = payById.get(x.payId);
        hasil.push({ tgl: pp?.tgl || x.tgl || '', metode: pp?.metode || 'Cash', jumlah: x.jumlah, jenis: x.jenis });
      }
    }
    return hasil;
  })();
  const footer = kakiBon(rowsTampil, cicilanTampil, tukarBaris);
  // Baris kertas: tanggal hanya tampil pada baris pertama tanggal yang
  // sama (tglTampil web).
  const barisKertasTagihan = rowsTampil.map((r, i) => ({
    // Tanggal kolom pertama DD/MM/YY — pakai tahun lagi (perintah
    // Jamalul 9 Des 20:39, membatalkan penyingkatan DD/MM 18:58;
    // kolom TGL diperlebar sedikit agar muat).
    tgl: i === 0 || rowsTampil[i - 1].tgl !== r.tgl ? (r.tgl.length >= 10 ? `${r.tgl.slice(8, 10)}/${r.tgl.slice(5, 7)}/${r.tgl.slice(2, 4)}` : formatTanggal(r.tgl)) : '',
    desk: r.desk,
    qty: r.qty ? formatAngka(r.qty) : '',
    harga: r.harga ? formatAngka(r.harga) : '',
    total: totalBarisNota(r) ? formatAngka(totalBarisNota(r)) : '', pot: r.potongan || 0, bayar: hargaBayarPangkat(r), lingkaran: footer.some((f) => f.l === 'LINGKARI_BARIS'),
  }));
  const barisKertas = barisKertasTagihan;

  // Saran nama dari daftar tagihan (datalist web): hanya nama yang masih
  // punya tagihan, disaring dari ketikan, hilang bila sudah sama persis.
  const saranNama = useMemo(() => {
    if (!data || !kepada.trim()) return [];
    const k = kunciNama(kepada);
    const unikMap = new Map<string, string>();
    for (const e of data.entri) if (!unikMap.has(kunciNama(e.nama))) unikMap.set(kunciNama(e.nama), e.nama);
    return [...unikMap.values()].filter((n) => kunciNama(n).includes(k) && kunciNama(n) !== k).slice(0, 8);
  }, [data, kepada]);

  // Alur Enter panel Buat Bon (perintah Jamalul 9 Des 20:51, pola yang
  // sama dengan popup CRUD): Enter pindah ke kolom berikutnya
  // (Nama Pembeli → Nama Barang → Qty → Harga → baris berikutnya),
  // Enter di kolom terakhir langsung membuat bon (validasi di
  // buatBonLangsung).
  const inputRefs = useRef(new Map<string, TextInput>());
  const daftarRef = (kunci: string) => (el: TextInput | null) => {
    if (el) inputRefs.current.set(kunci, el); else inputRefs.current.delete(kunci);
  };
  const urutanKolom = ['nama', ...items.flatMap((_, i) => [`desk-${i}`, `qty-${i}`, `harga-${i}`])];
  const enterBerikut = (kunci: string) => {
    const idx = urutanKolom.indexOf(kunci);
    const berikut = urutanKolom[idx + 1];
    if (berikut) inputRefs.current.get(berikut)?.focus();
    else buatBonLangsung();
  };

  const buatBonLangsung = () => {
    const nama = namaLangsung.trim();
    const valid = items.filter((r) => r.deskripsi.trim() && (keDesimal(r.qty) > 0 || (Number(r.harga) || 0) > 0));
    if (!nama || valid.length === 0) { Alert.alert('Buat Bon', 'Isi nama pembeli dan minimal satu barang.'); return; }
    setManual(valid.map((r) => ({ tgl: tanggal, desk: r.deskripsi.trim(), qty: keDesimal(r.qty), harga: Number(r.harga) || 0, potongan: 0 })));
    setKepada(nama);
    setKeluar([]);
    setPanelOpen(false);
  };

  const buatPdf = async (): Promise<string | null> => {
    if (!kepada.trim() || rowsTampil.length === 0) { Alert.alert('Cetak Bon', 'Isi nama pembeli dulu sampai baris bonnya muncul.'); return null; }
    const html = bonHtml(kepada, barisKertas, footer);
    const { uri } = await Print.printToFileAsync({ html, width: 298, height: 420 });
    return uri;
  };
  // Tombol WA melayang persis web (kirimBonGambar): bon difoto jadi
  // GAMBAR PNG lalu dibagikan (permintaan Jamalul 9 Des 14:51: harus
  // berupa gambar, bukan PDF). Modul view-shot dideteksi dulu; bila
  // tidak tersedia di perangkat, jatuh ke berbagi PDF agar tombolnya
  // tetap berfungsi.
  const kertasRef = useRef<View>(null);
  const kirimWA = async () => {
    try {
      if (!(NativeModules as unknown as Record<string, unknown>).RNViewShot) throw new Error('view-shot tidak tersedia');
      const uri = await captureRef(kertasRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Kirim bon ke WhatsApp' });
    } catch {
      const uri = await buatPdf();
      if (uri) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Kirim bon ke WhatsApp' });
    }
  };

  const labelKolom = { fontSize: 11.5, fontWeight: '600' as const, color: '#475569' };

  return (
    <View style={screenStyles.root}>
      <AppHeader sticky />
      <ScrollView contentContainerStyle={[screenStyles.list, { paddingHorizontal: 10 }]} refreshControl={<RefreshControl refreshing={false} onRefresh={() => void muat(true)} />}>
        {error ? <StateView error={error} onRetry={() => void muat(true)} /> : !data ? <StateView loading /> : (<>
          <View style={s.cetakCard}>
            <View style={s.cetakHead}>
              <Text style={s.cetakTitle}>Cetak Bon</Text>
              <TouchableOpacity style={s.buatBtn} activeOpacity={0.85} onPress={() => setPanelOpen((o) => !o)}>
                <PhIcon name="file-plus" size={15} color="#fff" />
                <Text style={s.buatBtnText}>Buat Bon</Text>
              </TouchableOpacity>
            </View>
            <Text style={s.label}>Kepada Yth</Text>
            <View style={s.kepadaWrap}>
              <TextInput
                style={s.kepadaInput}
                value={kepada}
                onChangeText={(t) => { setKepada(t); setKontananId(undefined); setManual(null); setKeluar([]); setTukarItems([]); setTukarCari(''); setSiklusPayIds(undefined); }}
                placeholder="Ketik nama pembeli"
                placeholderTextColor="#94a3b8"
              />
              {kepada ? (
                <TouchableOpacity style={s.kepadaX} activeOpacity={0.7} onPress={() => { setKepada(''); setKontananId(undefined); setManual(null); setKeluar([]); setTukarItems([]); setTukarOpen(false); setSiklusPayIds(undefined); }}>
                  <Text style={s.kepadaXTeks}>×</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {saranNama.length > 0 ? (
              <View style={s.saranRow}>
                {saranNama.map((n) => (
                  <TouchableOpacity key={n} style={s.saranChip} activeOpacity={0.8} onPress={() => { setKepada(n); setKontananId(undefined); setManual(null); setKeluar([]); setTukarItems([]); setTukarOpen(false); setSiklusPayIds(undefined); }}>
                    <Text style={s.saranChipT}>{n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            <Text style={s.noteTop}>Tagihan belum lunas muncul otomatis. Untuk pembelian langsung, gunakan tombol Buat Bon.</Text>
            {!siklus && auto?.hasHistory && auto?.allLunas ? (
              <View style={s.lunasBox}><Text style={s.lunasText}>Semua transaksi sudah lunas.</Text></View>
            ) : null}
            {auto?.pilihKontanan && data ? (
              <View style={s.panel}>
                <Text style={s.panelTitle}>Pilih transaksi Kontanan</Text>
                <Text style={s.notePanel}>Kontanan bukan satu orang — bon dibuat per transaksi. Ketuk transaksi yang mau dicetak:</Text>
                {data.entri.filter((e) => kunciNama(e.nama) === 'kontanan').length === 0 ? (
                  <Text style={s.kosong}>Tidak ada transaksi Kontanan yang belum lunas.</Text>
                ) : data.entri.filter((e) => kunciNama(e.nama) === 'kontanan')
                  .sort((a, b) => a.hari.localeCompare(b.hari)).map((e) => (
                    <TouchableOpacity key={e.id} style={s.kontananRow} activeOpacity={0.75}
                      onPress={() => { setKontananId(e.id); setManual(null); setKeluar([]); }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.itemTgl}>{formatTanggal(e.hari)} · {e.kat}</Text>
                        {e.rinci.map((r, j) => <Text key={j} style={s.rinciText}>{r}</Text>)}
                      </View>
                      <Text style={s.itemValRose}>{formatRupiah(e.sisa)}</Text>
                    </TouchableOpacity>
                  ))}
              </View>
            ) : null}

            {kepada.trim() && (data?.barangPengirim ?? []).some((b) => kunciNama(b.pengirim) === kunciNama(kepada)) ? (
              <TouchableOpacity style={[s.addBtn, { marginTop: 10, alignSelf: 'flex-start' }]} activeOpacity={0.85} onPress={() => setTukarOpen((o) => !o)}>
                <Text style={s.addText}>{tukarOpen ? 'Tutup Tukar Barang' : '+ Tukar Barang'}</Text>
              </TouchableOpacity>
            ) : null}
            {tukarOpen ? (
              <View style={s.panel}>
                <Text style={s.panelTitle}>Pilih Centengan {kepada.trim()}</Text>
                <Text style={s.notePanel}>Ketuk untuk memilih.</Text>
                <View style={[s.editorGrid, { marginTop: 10 }]}>
                  {(data?.barangPengirim ?? [])
                    .filter((b) => kunciNama(b.pengirim) === kunciNama(kepada))
                    .slice(0, 30)
                    .map((b) => {
                      const sudah = tukarItems.some((t) => t.id === b.id);
                      return (
                        <TouchableOpacity key={b.id} style={[s.editorChip, sudah ? null : s.editorChipOut]} activeOpacity={0.8}
                          onPress={() => setTukarItems((arr) => sudah
                            ? arr.filter((t) => t.id !== b.id)
                            : [...arr, {
                              id: b.id, pengirimId: b.pengirimId, pengirim: b.pengirim,
                              deskripsi: b.nama, hari: b.hari,
                              qty: b.qty ? String(b.qty).replace('.', ',') : '',
                              harga: b.modal ? String(Math.round(b.modal)) : '',
                            }])}>
                          <Text style={[s.editorChipTeks, sudah ? null : s.editorChipTeksOut]} numberOfLines={1}>
                            {`${formatTanggal(b.hari)} · ${b.nama} · ${formatRupiah(Math.round(b.qty * b.modal))}`}
                          </Text>
                          <Text style={[s.editorChipMark, { color: sudah ? '#047857' : '#059669' }]}>{sudah ? '✓' : '+'}</Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
                <Text style={s.notePanel}>Hanya tampilan bon, pembayaran dicatat manual.</Text>
              </View>
            ) : null}

            {panelOpen ? (
              <View style={s.panel}>
                <View style={s.cetakHead}>
                  <Text style={s.panelTitle}>Buat Bon Pembelian Langsung</Text>
                  <TouchableOpacity onPress={() => setPanelOpen(false)} activeOpacity={0.7}><Text style={s.panelClose}>×</Text></TouchableOpacity>
                </View>
                <Text style={s.label}>Nama Pembeli</Text>
                <TextInput ref={daftarRef('nama')} style={s.input} value={namaLangsung} onChangeText={setNamaLangsung} placeholder="Nama pembeli" placeholderTextColor="#94a3b8" returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => enterBerikut('nama')} />
                <Text style={s.label}>Tanggal</Text>
                <PemilihTanggal nilai={tanggal} onUbah={setTanggal} />
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
                  <View style={{ flex: 5 }}><Text style={labelKolom}>Nama Barang</Text></View>
                  <View style={{ flex: 2 }}><Text style={labelKolom}>Qty</Text></View>
                  <View style={{ flex: 4 }}><Text style={labelKolom}>Harga</Text></View>
                  <View style={{ width: 30 }} />
                </View>
                {items.map((r, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 8 }}>
                    <TextInput ref={daftarRef(`desk-${i}`)} style={[s.input, { flex: 5 }]} value={r.deskripsi} onChangeText={(t) => setItems((arr) => arr.map((x, j) => (j === i ? { ...x, deskripsi: t } : x)))} placeholder="Nama barang" placeholderTextColor="#94a3b8" returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => enterBerikut(`desk-${i}`)} />
                    <TextInput ref={daftarRef(`qty-${i}`)} style={[s.input, { flex: 2, textAlign: 'center' }]} value={r.qty} onChangeText={(t) => setItems((arr) => arr.map((x, j) => (j === i ? { ...x, qty: formatKetikDesimal(t) } : x)))} placeholder="Qty" placeholderTextColor="#94a3b8" keyboardType="decimal-pad" returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => enterBerikut(`qty-${i}`)} />
                    <TextInput ref={daftarRef(`harga-${i}`)} style={[s.input, { flex: 4 }]} value={r.harga ? formatKetik(r.harga) : ''} onChangeText={(t) => setItems((arr) => arr.map((x, j) => (j === i ? { ...x, harga: t.replace(/[^\d]/g, '') } : x)))} placeholder="Harga" placeholderTextColor="#94a3b8" keyboardType="numeric" returnKeyType={i === items.length - 1 ? 'done' : 'next'} blurOnSubmit={false} onSubmitEditing={() => enterBerikut(`harga-${i}`)} />
                    {items.length > 1 ? (
                      <TouchableOpacity style={s.hapusBtn} onPress={() => setItems((arr) => arr.filter((_, j) => j !== i))} activeOpacity={0.7}><Text style={s.hapusText}>×</Text></TouchableOpacity>
                    ) : <View style={{ width: 30 }} />}
                  </View>
                ))}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <TouchableOpacity style={s.addBtn} activeOpacity={0.85} onPress={() => setItems((arr) => [...arr, { deskripsi: '', qty: '', harga: '' }])}>
                    <Text style={s.addText}>+ Tambah Barang</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.panelBuat} activeOpacity={0.85} onPress={buatBonLangsung}>
                    <Text style={s.panelBuatText}>Buat Bon</Text>
                  </TouchableOpacity>
                </View>
                <Text style={s.notePanel}>Bukti ini hanya untuk dicetak/dikirim. Tidak membuat tagihan atau mengubah status pembayaran.</Text>
              </View>
            ) : null}
          </View>

          {kepada.trim() && rowsMentah.length > 0 ? (
            <View style={s.editorWrap}>
              <View style={s.editorHead}>
                <Text style={s.editorLabel}>Transaksi</Text>
                <TouchableOpacity onPress={() => setKeluar([])} activeOpacity={0.7}><Text style={s.editorReset}>Reset</Text></TouchableOpacity>
              </View>
              <View style={s.editorGrid}>
                {rowsMentah.map((r, i) => {
                  const out = keluar.includes(i);
                  return (
                    <TouchableOpacity key={i} style={[s.editorChip, out ? s.editorChipOut : null]} activeOpacity={0.8}
                      onPress={() => setKeluar((arr) => (out ? arr.filter((x) => x !== i) : [...arr, i]))}>
                      <Text style={[s.editorChipTeks, out ? s.editorChipTeksOut : null]} numberOfLines={1}>
                        {`${formatTanggal(r.tgl)} · ${r.desk || '-'} · ${formatRupiah(totalBarisNota(r))}`}
                      </Text>
                      <Text style={[s.editorChipMark, { color: out ? '#059669' : '#e11d48' }]}>{out ? '+' : '×'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View ref={kertasRef} collapsable={false} style={s.paper}>
            <View style={s.kopRow}>
              <Image source={LOGO} style={s.kopLogo} resizeMode="contain" />
              <View style={{ flex: 1 }}>
                <Text style={s.kopNama}>{USAHA.nama}</Text>
                <Text style={s.kopLine}>{USAHA.tagline}</Text>
                <Text style={[s.kopLine, { fontFamily: theme.font.sansBlack, fontSize: 13.5 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{USAHA.blok}</Text>
                <Text style={s.kopLine2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{USAHA.alamat1}</Text>
                <Text style={s.kopLine2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{USAHA.alamat2} | Tlp. {USAHA.telp}</Text>
                <Text style={[s.kopLine2, { fontFamily: theme.font.sansBlack, fontSize: 12 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{USAHA.rekening}</Text>
              </View>
            </View>
            <View style={s.kopRule} />
            <View style={s.ythRow}>
              <Text style={[s.ythLabel, { flex: 68.3, textAlign: 'right', paddingRight: 4 }]}>Kepada Yth :</Text>
              <View style={{ flex: 31.7, borderBottomWidth: 1, borderBottomColor: theme.colors.navy, borderStyle: 'dotted', paddingBottom: 2 }}>
                {/* Nama panjang TIDAK boleh patah ke baris kedua: hurufnya
                    dikecilkan mengikuti panjang nama (perintah Jamalul
                    10 Des 21:28). Ukuran pasti dari panjang teks, pola
                    ukuranNilaiStrip — adjustsFontSizeToFit tidak dipakai
                    karena di Android bisa menyusut berlebihan/hilang. */}
                <Text style={[s.ythNama, { paddingLeft: 3, fontSize: ukuranNamaYth(kepada) }]} numberOfLines={1}>{kepada || ''}</Text>
              </View>
            </View>
            <View style={s.tabel}>
              <View style={[s.tr, s.trHead]}>
                <Text style={[s.thCell, { flex: 16.5 }]}>TGL</Text>
                <Text style={[s.thCell, { flex: 16.5 }]}>Barang</Text>
                <Text style={[s.thCell, { flex: 15.8 }]}>QTY</Text>
                <Text style={[s.thCell, { flex: 19.5 }]}>HARGA</Text>
                <Text style={[s.thCell, { flex: 31.7 }]}>TOTAL HARGA</Text>
                {[16.5, 33, 48.8, 68.3].map((p) => (
                  <View key={'gh' + p} pointerEvents="none" style={[s.garisVHead, { left: `${p}%` as any }]} />
                ))}
                <View pointerEvents="none" style={[s.garisVHead, { right: 0 }]} />
              </View>
              {barisKertas.map((r, i) => (
                <View key={i} style={s.tr}>
                  <Text style={[s.tdCell, { flex: 16.5, textAlign: 'center', fontSize: 11.5 }]} numberOfLines={1}>{r.tgl}</Text>
                  <Text style={[s.tdCell, { flex: 16.5, paddingLeft: 5 }]} numberOfLines={1}>{r.desk}</Text>
                  <Text style={[s.tdCell, { flex: 15.8, textAlign: 'center' }]} numberOfLines={1}>{r.qty}</Text>
                  <View style={[s.tdCell, { flex: 19.5, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start' }]}><Text style={{ fontSize: 13, color: '#0b2f5b' }}>{r.harga}</Text>{r.bayar ? <Text style={{ fontSize: 10, color: '#047857', fontFamily: theme.font.sansBlack, lineHeight: 12, marginLeft: 2, marginTop: 1 }}>{r.bayar}</Text> : null}</View>
                  {r.lingkaran ? (
                  <View style={[s.tdCell, { flex: 31.7, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 4 }]}>
                    <View style={{ borderTopWidth: 2, borderBottomWidth: 3, borderLeftWidth: 2.5, borderRightWidth: 3.5, borderColor: 'rgba(4,120,87,0.9)', borderRadius: 999, paddingHorizontal: 20, paddingVertical: 7, shadowColor: '#047857', shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.45, shadowRadius: 0, marginVertical: -11, marginRight: -14, transform: [{ rotate: '-4deg' }] }}>
                      <Text style={{ color: '#1e293b', fontFamily: theme.font.sansSemi, fontSize: 13.5, transform: [{ rotate: '4deg' }] }} numberOfLines={1}>{r.total}</Text>
                    </View>
                  </View>
                  ) : (
                  <Text style={[s.tdCell, i === barisKertas.length - 1 && footer[0]?.tebal ? { borderBottomWidth: 2.5, borderBottomColor: '#333333' } : null, { flex: 31.7, textAlign: 'right', paddingRight: 10 }, r.pot > 0 ? { color: '#be123c', fontWeight: '800' } : null]}>{r.total}</Text>
                  )}
                </View>
              ))}
              {footer.filter((f) => f.l !== 'LINGKARI_BARIS').map((f, i) => {
                // Garis tebal JUMLAH/SISA: garis BAWAH sel nilai baris
                // DI ATASnya yang ditebalkan (2.5 #333). SELURUH sel
                // tabel (kepala/isi/kaki) kini Text polos dengan
                // konstruksi yang sama persis — pelajaran dari
                // screenshot Jamalul 9 Des 20:28: garis di atas JUMLAH
                // (sel Text baris isi) tampil sempurna, sedangkan garis
                // di atas SISA (sel View pembungkus baris kaki) tampil
                // sebagai kotak bolong yang melebar keluar kolom.
                // View pembungkus sel nilai kaki sudah dibuang.
                // Ukuran teks kaki dihitung dari panjangnya: 
                // adjustsFontSizeToFit membuat teks menyusut HILANG
                // di Android (dilaporkan Jamalul 9 Des 18:49).
                const next = footer[i + 1];
                // Kalibrasi lebar Open Sans ExtraBold (lebih lebar dari
                // Roboto): ambang lama membuat "Rp 29.625.0…" terpotong
                // (screenshot Jamalul 9 Des 18:55).
                // Tanpa "Rp" nilai kaki pendek (9–12 huruf) — satu
                // ukuran wajar 15 untuk semua, pengaman 13 bila belasan.
                const fsV = f.v.length <= 14 ? 15 : 13;
                const fsL = f.kecil ? (f.l.length <= 9 ? 11.5 : f.l.length <= 11 ? 10 : 9.5) : (f.l.length <= 7 ? 14 : 12.5);
                if (f.baris) return (
                <View key={'f' + i} style={[s.tr, { backgroundColor: '#ecfdf5' }]}>
                  <Text style={[s.tdCell, { flex: 16.5, textAlign: 'center', fontSize: 11.5, color: f.warna }]} numberOfLines={1}>{f.baris.tgl}</Text>
                  <Text style={[s.tdCell, { flex: 16.5, paddingLeft: 5, color: f.warna }]} numberOfLines={1}>{f.baris.desk}</Text>
                  <Text style={[s.tdCell, { flex: 15.8, textAlign: 'center', color: f.warna }]} numberOfLines={1}>{f.baris.qty}</Text>
                  <Text style={[s.tdCell, { flex: 19.5, textAlign: 'center', color: f.warna }]} numberOfLines={1}>{f.baris.harga}</Text>
                  <Text style={[s.tdCell, { flex: 31.7, textAlign: 'right', paddingRight: 10, color: f.warna }]} numberOfLines={1}>{f.baris.total}</Text>
                </View>
                );
                return (
                <React.Fragment key={'f' + i}>
                <View style={s.tr}>
                  <Text style={[s.tdCell, { flex: 16.5 }]}>{''}</Text>
                  <Text style={[s.tdCell, { flex: 16.5 }]}>{''}</Text>
                  <Text style={[s.tdCell, { flex: 15.8 }]}>{''}</Text>
                  <Text style={[s.tdCell, s.footLabel, f.warna ? { color: f.warna } : f.red ? { color: '#be123c' } : null, f.kecil ? { fontFamily: theme.font.sansSemi } : null, { fontSize: fsL, flex: 19.5 }]} numberOfLines={1}>{f.l}</Text>
                  {f.lingkaran ? (
                  <View style={[s.tdCell, { flex: 31.7, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 4 }]}>
                    <View style={{ borderTopWidth: 2, borderBottomWidth: 3, borderLeftWidth: 2.5, borderRightWidth: 3.5, borderColor: 'rgba(4,120,87,0.9)', borderRadius: 999, paddingHorizontal: 20, paddingVertical: 7, shadowColor: '#047857', shadowOffset: { width: 2, height: 2 }, shadowOpacity: 0.45, shadowRadius: 0, marginVertical: -11, marginRight: -14, transform: [{ rotate: '-4deg' }] }}>
                      <Text style={[s.footVal, { color: '#1e293b', fontSize: fsV, transform: [{ rotate: '4deg' }] }]} numberOfLines={1}>{f.v}</Text>
                    </View>
                  </View>
                  ) : (
                  <Text style={[s.tdCell, s.footVal, f.warna ? { color: f.warna } : f.red ? { color: '#be123c' } : null, next?.tebal ? { borderBottomWidth: 2.5, borderBottomColor: '#333333' } : null, { fontSize: fsV, flex: 31.7, textAlign: 'right', paddingRight: 10 }]} numberOfLines={1}>{f.v}</Text>
                  )}
                </View>
                </React.Fragment>
                );
              })}
              {[16.5, 33, 48.8, 68.3].map((p) => (
                <View key={'gv' + p} pointerEvents="none" style={[s.garisV, { left: `${p}%` as any }]} />
              ))}
              <View pointerEvents="none" style={[s.garisV, { right: 0 }]} />
            </View>
            {footer.some((f) => f.l === 'LUNAS' || f.lingkaran) ? (
              <View pointerEvents="none" style={s.stempelLunas}>
                <Text style={s.stempelLunasT}>LUNAS</Text>
              </View>
            ) : null}
            <View style={s.paperFoot}>
              <View style={s.kontakRow}>
                <View style={s.kontakIkon}><PhIcon name="phone" size={18} color="#fff" /></View>
                <View>
                  {USAHA.kontak.map((k) => <Text key={k} style={s.kontakText}>{k}</Text>)}
                </View>
              </View>
              <Text style={s.hormat}>Hormat Kami{'\n\n'}Rudi</Text>
            </View>
          </View>

        </>)}
      </ScrollView>
      {data && kepada.trim() && rowsTampil.length > 0 ? (
        <TouchableOpacity style={s.waBtn} activeOpacity={0.85} onPress={kirimWA} accessibilityLabel="Kirim bon ke WhatsApp">
          <PhIcon name="whatsapp-logo" size={29} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export default function BonScreen({ route, navigation }: any) {
  // Tab "Bon" = daftar tagihan web (view 'bon'); tab "Cetak Bon" = view 'cetak'.
  if (route?.params?.mode === 'cetak') return <CetakBon route={route} navigation={navigation} />;
  return <BonTagihan navigation={navigation} />;
}

const s = StyleSheet.create({
  totalLabel: { fontSize: 12, fontWeight: '600', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.8 },
  totalValRose: { fontFamily: theme.font.sansBlack, fontSize: 32, color: '#be123c', marginTop: 4, fontVariant: ['tabular-nums'] },
  totalValEmerald: { fontFamily: theme.font.sansBlack, fontSize: 32, color: '#047857', marginTop: 4, fontVariant: ['tabular-nums'] },
  totalSub: { fontSize: 13, color: '#64748b', marginTop: 3 },
  lagiBtn: { alignSelf: 'center', backgroundColor: '#0b2f5b', borderRadius: 999, paddingHorizontal: 22, paddingVertical: 11, marginTop: 4, marginBottom: 18 },
  lagiBtnText: { color: '#fff', fontWeight: '700', fontSize: 13.5 },
  kosong: { textAlign: 'center', color: '#94a3b8', fontStyle: 'italic', fontSize: 14, paddingVertical: 12 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cariX: { fontSize: 13, color: '#94a3b8', fontWeight: '700', paddingHorizontal: 2 },
  saranRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  saranChip: { backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, ...theme.shadowCard },
  saranChipT: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  segMode: { flexDirection: 'row', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, padding: 2, ...theme.shadowCard },
  segModeBtn: { width: 52, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segModeBtnOn: { backgroundColor: '#334155' },
  toolBtn: { width: 42, height: 42, borderRadius: 12, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  cariBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, height: 42, paddingHorizontal: 9, ...theme.shadowCard },
  cariInput: { flex: 1, fontSize: 12.5, color: '#1e293b', paddingVertical: 0 },
  btnBaris: { flexDirection: 'row', gap: 6, marginTop: 5 },
  grupCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 10, overflow: 'hidden', ...theme.shadowCard },
  grupHead: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: 'rgba(248,250,252,0.85)', paddingHorizontal: 15, paddingVertical: 11 },
  panah: { fontSize: 13, color: '#64748b' },
  grupJudul: { fontSize: 16, fontWeight: '800', color: '#0b2f5b' },
  grupSub: { fontSize: 13, color: '#64748b', marginTop: 1 },
  grupTotal: { fontFamily: theme.font.sansBlack, fontSize: 17, fontVariant: ['tabular-nums'] },
  grupFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'rgba(248,250,252,0.7)', paddingHorizontal: 15, paddingVertical: 9 },
  grupFooterLabel: { fontSize: 13.5, fontWeight: '700', color: '#64748b' },
  grupFooterVal: { fontFamily: theme.font.sansBlack, fontSize: 14.5, fontVariant: ['tabular-nums'] },
  itemRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 15, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.06)' },
  itemNamaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  itemNama: { fontSize: 15.5, fontWeight: '700', color: '#0f172a' },
  katBadge: { fontSize: 11.5, fontWeight: '700', backgroundColor: '#f5f5f4', color: '#44403c', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  tuBadge: { fontSize: 11.5, fontWeight: '700', backgroundColor: '#ffedd5', color: '#9a3412', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  lunasBadge: { fontSize: 11.5, fontWeight: '700', backgroundColor: '#d1fae5', color: '#065f46', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  saklarRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12, paddingHorizontal: 2 },
  saklar: { width: 46, height: 27, borderRadius: 999, backgroundColor: '#cbd5e1', padding: 3, justifyContent: 'center' },
  saklarOn: { backgroundColor: '#059669' },
  saklarKnob: { width: 21, height: 21, borderRadius: 999, backgroundColor: '#fff' },
  saklarKnobOn: { alignSelf: 'flex-end' },
  saklarTeks: { fontSize: 13.5, fontWeight: '600', color: '#334155' },
  metodeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  metodeChip: { paddingHorizontal: 16, height: 38, borderRadius: 999, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.75)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)' },
  metodeChipOn: { backgroundColor: '#334155', borderColor: '#334155' },
  metodeChipT: { fontSize: 13.5, fontWeight: '700', color: '#475569' },
  metodeChipTOn: { color: '#fff' },
  rinciText: { fontSize: 12.5, color: '#64748b', lineHeight: 17, marginTop: 1 },
  // Tanggal rincian pembayaran dibuat kepala kelompok yang jelas: navy
  // tebal + blok bergaris aksen kiri, detail transaksinya lebih kecil
  // abu menjorok di bawahnya — keluhan Jamalul 9 Des 13:53: tanggal dan
  // transaksi tampak mirip karena warna & hurufnya sama persis.
  rinciGrup: { borderLeftWidth: 2, borderLeftColor: '#cbd5e1', paddingLeft: 8, marginTop: 6 },
  rinciTgl: { fontSize: 13.5, fontWeight: '800', color: theme.colors.navy, marginTop: 1 },
  itemTgl: { fontSize: 13.5, color: '#64748b' },
  itemValRose: { fontFamily: theme.font.sansBlack, fontSize: 16.5, color: '#be123c', fontVariant: ['tabular-nums'] },
  itemValEmerald: { fontFamily: theme.font.sansBlack, fontSize: 16.5, color: '#047857', fontVariant: ['tabular-nums'] },
  itemMeta: { fontSize: 12.5, color: '#64748b', marginTop: 2 },
  cetakBtn: { backgroundColor: theme.colors.navy, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 6 },
  cetakBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  bulanBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, height: 40, paddingHorizontal: 11, ...theme.shadowCard },
  bulanTeks: { fontSize: 13, fontWeight: '600', color: '#334155' },
  bulanChevron: { fontSize: 11, color: '#64748b' },
  popupLatar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  popupPanel: { backgroundColor: '#ffffff', borderRadius: 28, padding: 20, width: '100%', maxWidth: 380 },
  popupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  popupJudul: { fontSize: 19, fontWeight: '800', color: '#0b2f5b' },
  popupX: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  popupXT: { fontSize: 16, color: '#94a3b8', fontWeight: '700' },
  tahunRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, paddingHorizontal: 2 },
  tahunBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  tahunBtnT: { fontSize: 19, color: '#334155', fontWeight: '700' },
  tahunTeks: { fontSize: 17, fontWeight: '800', color: '#0b2f5b' },
  blnGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  blnSel: { width: '31.5%', backgroundColor: '#f1f5f9', borderRadius: 14, paddingTop: 11, paddingBottom: 8, alignItems: 'center', marginBottom: 8 },
  blnSelOn: { backgroundColor: '#334155' },
  blnSelOff: { opacity: 0.38 },
  blnSelT: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
  blnSelTOn: { color: '#fff' },
  // --- Cetak Bon ---
  cetakCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', padding: 16, marginBottom: 16, ...theme.shadowCard },
  cetakHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cetakTitle: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  buatBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#059669', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  buatBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  label: { fontSize: 11.5, fontWeight: '600', color: '#475569', marginTop: 12, marginBottom: 5 },
  input: { backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.input, paddingHorizontal: 13, paddingVertical: 12, color: theme.colors.text, fontSize: 13.5 },
  noteTop: { fontSize: 11, color: '#64748b', marginTop: 6, lineHeight: 15 },
  lunasBox: { marginTop: 9, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8 },
  lunasText: { fontSize: 11.5, fontWeight: '600', color: '#047857' },
  kontananRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.06)' },
  panel: { borderWidth: 1, borderColor: '#a7f3d0', backgroundColor: 'rgba(236,253,245,0.5)', borderRadius: 14, padding: 13, marginTop: 14 },
  panelTitle: { fontSize: 13.5, fontWeight: '700', color: '#064e3b' },
  panelClose: { fontSize: 20, color: '#94a3b8', lineHeight: 22, paddingHorizontal: 4 },
  itemBox: { marginTop: 8 },
  subtotal: { fontSize: 12, fontWeight: '600', color: theme.colors.text, marginTop: 2 },
  hapusBtn: { width: 30, height: 38, alignItems: 'center', justifyContent: 'center' },
  hapusText: { fontSize: 19, fontWeight: '700', color: '#e11d48' },
  addBtn: { flex: 1, backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
  addText: { color: theme.colors.navy, fontWeight: '700', fontSize: 12 },
  panelBuat: { flex: 1, backgroundColor: theme.colors.navy, borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
  panelBuatText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  totalForm: { fontSize: 15, fontWeight: '800', color: theme.colors.text, marginTop: 12, fontVariant: ['tabular-nums'] },
  notePanel: { fontSize: 11, color: '#065f46', marginTop: 8, lineHeight: 15 },
  // Gaya baru Cetak Bon (penyamaan ke web 9 Des 13:51):
  kepadaWrap: { flexDirection: 'row', alignItems: 'center', position: 'relative' },
  kepadaInput: { flex: 1, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 12, height: 44, paddingHorizontal: 12, paddingRight: 34, fontSize: 14, color: '#0f172a', ...theme.shadowCard },
  kepadaX: { position: 'absolute', right: 6, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  kepadaXTeks: { fontSize: 20, fontWeight: '700', color: '#94a3b8', lineHeight: 22 },
  // Bawah editor diberi jarak dari kertas bon (keluhan Jamalul 9 Des
  // 14:52: bagian bawahnya mepet dengan bon).
  editorWrap: { marginTop: 2, marginBottom: 14 },
  editorHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  editorLabel: { fontSize: 12.5, fontWeight: '600', color: '#475569' },
  editorReset: { fontSize: 11.5, fontWeight: '700', color: '#4338ca' },
  editorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  editorChip: { width: '49%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 6 },
  editorChipOut: { borderStyle: 'dashed', borderColor: '#cbd5e1' },
  editorChipTeks: { flex: 1, fontSize: 11, color: '#1e293b' },
  editorChipTeksOut: { color: '#94a3b8', textDecorationLine: 'line-through' },
  editorChipMark: { fontSize: 14, fontWeight: '800' },
  // bottom 100: di atas tab bar melayang agar tidak tertutup (keluhan
  // Jamalul 9 Des 14:47; web memakai bottom-24 di HP untuk alasan sama).
  waBtn: { position: 'absolute', right: 16, bottom: 100, width: 60, height: 60, borderRadius: 30, backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#0f172a', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  // Dua kotak pilihan rentang pembayaran, satu baris (9 Des 13:58):
  popRentang: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 8 },
  popRentangOn: { backgroundColor: '#334155' },
  popRentangT: { fontSize: 14, fontWeight: '700', color: '#334155' },
  popRentangTOn: { color: '#fff', fontSize: 14, fontWeight: '700' },
  // Kertas dilebarkan (padding layar 10 + kertas 14) dan bawahnya
  // diberi ruang lega agar teks kaki tidak mepet batas gambar
  // (keluhan Jamalul 9 Des 15:05).
  // Kertas & kop DISAMAKAN PERSIS ke gambar bon web (kirimBonGambar,
  // W=460): padX 22 -> padding mendatar 18, logo kotak 90, teks kop
  // 26/900 serif, 12.5/700, 11/700, rekening 11/800, langkah baris
  // 30/16.5/15.5/14.5/14.5 (perintah Jamalul 9 Des 16:01: web sudah
  // rapi, tinggal ikuti). Logo memakai aset terpangkas margin.
  paper: { position: 'relative', backgroundColor: '#ffffff', borderRadius: theme.radius.card, paddingHorizontal: 18, paddingTop: 20, paddingBottom: 20, marginBottom: 16, ...theme.shadowCard },
  stempelLunas: {
    position: 'absolute', top: '52%', left: 0, right: 0, alignItems: 'center',
    transform: [{ rotate: '-14deg' }], zIndex: 5,
  },
  stempelLunasT: {
    fontFamily: theme.font.sansBlack, fontSize: 54, letterSpacing: 6, color: 'rgba(4,120,87,0.15)',
    borderWidth: 5, borderColor: 'rgba(4,120,87,0.15)', borderRadius: 12,
    paddingHorizontal: 22, paddingVertical: 4, overflow: 'hidden',
  },
  kopRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  kopLogo: { width: 92, height: 92, marginLeft: 22 },
  kopNama: { fontFamily: theme.font.displayBlack, fontSize: 26, color: theme.colors.navy, textAlign: 'center', lineHeight: 30 },
  kopLine: { fontFamily: theme.font.sansBold, fontSize: 12.5, color: theme.colors.navy, textAlign: 'center', lineHeight: 16 },
  kopLine2: { fontFamily: theme.font.sansBold, fontSize: 11, color: theme.colors.navy, textAlign: 'center', lineHeight: 14.5 },
  kopRule: { borderBottomWidth: 4, borderBottomColor: theme.colors.navy, marginTop: 10, marginBottom: 12 },
  // Kepada Yth seperti gambar jadi web: nama besar tebal, garis titik
  // memanjang sampai tepi kanan.
  // Kepada Yth persis canvas web: label rata kanan berakhir 4px
  // sebelum garis kanan kolom HARGA (flex 72,1), nama mulai 3px
  // sesudahnya di kolom TOTAL (flex 27,9), garis titik di bawah nama
  // selebar kolom TOTAL; tinggi baris 24.
  ythRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  ythLabel: { fontFamily: theme.font.sansBlack, fontSize: 15.5, color: theme.colors.navy },
  ythNama: { fontFamily: theme.font.sansBlack, fontSize: 15.5, color: theme.colors.navy },
  tabel: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: '#64748b' },
  tr: { flexDirection: 'row' },
  trHead: { backgroundColor: '#4a6a92' },
  // Kepala 13; sel 13.5 SEMI-TEBAL gelap (keluhan 9 Des 15:05: font
  // kurang tebal) dan baris diturunkan (tinggi minimal 28 — sebelumnya
  // 34 dinilai terlalu tinggi).
  thCell: { fontFamily: theme.font.sansBold, fontSize: 12, color: '#fff', textAlign: 'center', paddingVertical: 8, paddingHorizontal: 3, borderBottomWidth: 1, borderColor: '#475569' },
  tdCell: { fontFamily: theme.font.sansSemi, fontSize: 13.5, color: '#1e293b', paddingVertical: 5, paddingHorizontal: 3, borderBottomWidth: 1, borderColor: '#94a3b8', minHeight: 26, fontVariant: ['tabular-nums'] },
  // Garis vertikal tabel FIX (perintah Jamalul 9 Des 20:33): digambar
  // sebagai garis absolut di posisi persen kolom yang tetap, BUKAN
  // border per sel — border per sel terbukti bergeser di baris kaki
  // (terukur dari screenshotnya: batas kolom baris JUMLAH/TU bergeser
  // +3 s.d. +12px dari baris isi). Garis horizontal tetap border bawah
  // sel, yang memang lurus.
  garisV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: '#94a3b8', zIndex: 1 },
  garisVHead: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: '#475569', zIndex: 2 },
  footLabel: { fontFamily: theme.font.sansBlack, textAlign: 'right', fontSize: 14 },
  footVal: { fontFamily: theme.font.sansBlack, textAlign: 'right', fontSize: 15, fontVariant: ['tabular-nums'] },
  paperFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingHorizontal: 4 },
  kontakRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 10 },
  kontakIkon: { width: 33, height: 33, borderRadius: 17, backgroundColor: theme.colors.navy, alignItems: 'center', justifyContent: 'center' },
  kontakText: { fontFamily: theme.font.sansBlack, fontSize: 11.5, color: theme.colors.navy, lineHeight: 16 },
  hormat: { fontFamily: theme.font.sansBlack, fontSize: 14.5, color: theme.colors.navy, textAlign: 'center' },
  cta: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, padding: 14, alignItems: 'center', marginBottom: 8 },
  ctaText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
