import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Modal, NativeModules, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions, type TextInputInstance, type ViewInstance } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useFocusEffect } from '@react-navigation/native';
import { FaIcon, PhIcon, RiIcon } from '../components/icons';
import * as Print from 'expo-print';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import type { BarangMasuk, Diluar, Pembayaran, Pengirim, TransaksiPengecer } from '../lib/types';
import { escapeHtml, formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { barisHidup, buatAlokasi, isLapak, kunciGrup, kunciNama, labelSuratMap, namaInduk, sisaDiluar, sisaTrx, totalDiluar, type HasilAlokasi } from '../lib/hitung';
import { buatBarisDiluar, cicilanBonDariPembayaran, cicilanDariBarisTampil, hargaBayarPangkat, idBarisUangPembayaran, jumlahBayarBaris, potonganGrupPembayaran, potonganTampilKaki, uangTunaiBarisLunas, kakiBon, nilaiTampilBelumBayar, totalBarisNota, type BarisBonPdf, type BarisNota, type BarisTukar, type Cicilan, type EntriKaki } from '../lib/bonKaki';
import { AppHeader, Card, StateView, TabKartuDua, screenStyles } from '../components/common';
import { theme } from '../theme';
import { setTanggalBersama } from '../lib/tanggalBersama';
import { PemilihTanggal, formatKetik, keDesimal, formatKetikDesimal } from '../components/CrudPenjualan';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo-trim.png');
const CORETAN = require('../../assets/coretan-lingkaran.png');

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
const namaPengambil = (nama: string | null | undefined) => {
  const t = (nama || '').trim();
  const m = t.match(/\(([^()]+)\)\s*$/);
  return m ? t.slice(0, m.index).trim() : '';
};
// Rinci daftar Belum Bayar/Pembayaran tetap satu baris teks
// "anak · barang"; kertas bon memakai data pengambil terpisah.
const tandaPengambil = (nama: string | null | undefined, desk: string) => {
  const pengambil = namaPengambil(nama);
  return pengambil ? (desk ? `${pengambil} · ${desk}` : pengambil) : desk;
};
// Angka baris Belum Bayar: total transaksi + keterangan tertutup TU /
// sisa di bawahnya (pola daftar centang Bayar) — dipakai per tanggal,
// per orang, dan pemilih Kontanan agar tidak beda-beda.
function NilaiBelumBayar({ total, sisa, tu }: { total: number; sisa: number; tu: boolean }) {
  const v = nilaiTampilBelumBayar(total, sisa, tu);
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={s.itemValRose}>{formatRupiah(v.utama)}</Text>
      {v.tertutupTu ? <Text style={s.tertutupTuTeks}>tertutup TU</Text>
        : v.sisaTampil !== null ? <Text style={s.tertutupTuTeks}>sisa {formatRupiah(v.sisaTampil)}</Text> : null}
    </View>
  );
}
// Metode di data warisan bisa 'Tf'/'TF'/'tf' (dan spasi liar): satu
// bentuk kanonis untuk kunci grup, saringan, label, dan cicilan bon.
const normMetode = (m: string | null | undefined) => {
  const v = (m || '').trim();
  if (/^tf$/i.test(v)) return 'TF';
  if (/^cash$/i.test(v)) return 'Cash';
  return v || 'Cash';
};

// Kop & kontak diambil persis dari konstanta USAHA + template #bon-cetak di index.html web.
const USAHA = {
  nama: 'ATS-TSURAYYA',
  tagline: 'Supplier dan Distributor Hasil Bumi',
  blok: 'BLOK H NO.54',
  alamat1: 'Pasar Induk Sayur Mayur Kramat Jati',
  alamat2: 'Jakarta Timur',
  telp: '081285633799',
  rekening: '(BCA) 6825012501 • Rud Bati Kamaruddin',
  kontak: ['081217931081', '089525786091', '087810254999'],
};

function bonHtml(kepada: string, rows: BarisBonPdf[], footer: EntriKaki[], gambar?: { logo?: string; coretan?: string }): string {
  // PDF/cetak semirip kertas layar (audit 21 Des temuan 10): kop
  // berlogo, Yth di kolom TOTAL, tukar berlatar hijau lembut,
  // lingkaran LUNAS gambar coretan hitam agak transparan
  // (Jamalul 22 Des: hijau menutupi teks LUNAS yang hijau juga),
  // stempel LUNAS miring samar,
  // dan tinggi mengalir antar halaman (siklus panjang tidak terpotong).
  // Kepala kolom DESK (singkatan DESKRIPSI, Jamalul 22 Des)
  // supaya kolomnya tidak lebar: kembali 16,5% seperti semula,
  // QTY 15,8%. Lebar isi ±263pt, kolomnya ±57,9px, bantalan
  // padding 1mm kiri-kanan ±7,6px, huruf dasar tabel 9px. Isi
  // yang kepanjangan dikecilkan sedikit saja agar satu baris,
  // dan tinggi barisnya sama (line-height + vertical-align
  // tengah) supaya sejajar rapi dengan kolom lain.
  const lebarKolomDeskPdf = 263 * 0.165 / 0.75;
  const ukuranKepalaDeskPdf = ukuranDeskripsi('DESK', lebarKolomDeskPdf, 9, 7.6);
  // Isi selain tanggal ukuran dasarnya sama isi DESK PDF
  // (9px), tetapi pengecilan HANYA untuk kolom DESK yang
  // kepanjangan (Jamalul 24 Des: 'Ori (petik)' membuat QTY/
  // HARGA/TOTAL sebaris ikut kecil). Kolom angka tetap 9px
  // sama baris lain; pangkat harga bayar tetap kecil.
  const gayaDeskPdf = (desk: string) => `font-size:${ukuranDeskripsi(desk, lebarKolomDeskPdf, 9, 7.6)}px;font-weight:400;font-variant-numeric:tabular-nums`;
  const gayaAngkaPdf = 'font-size:9px;font-weight:400;font-variant-numeric:tabular-nums';
  // TOTAL HARGA ada Disc = dua nominal bertumpuk: HARGA
  // vertical-align middle agar di tengah atas-bawahnya,
  // sejajar batas kedua nominal (Jamalul 22 Des), sama layar.
  // Total asli warna sama saja, jumlah bayarnya hijau dan
  // miring; Disc• di kaki juga miring (Jamalul 22 Des).
  const body = rows.map((r) => {
    const g = gayaDeskPdf(r.desk);
    // Pilihan C Jamalul 25 Des: nama anak buah kecil abu di ATAS
    // barang; hanya nama kecil itu yang mengecil bila panjang,
    // barang/angka tidak ikut. Angka digeser turun setinggi baris
    // nama kecil (7,5px × 1,2 = 9px) agar sejajar baris barang;
    // HARGA ber-Disc tetap di tengah dua nominal TOTAL.
    const fsAmbilPdf = r.pengambil ? ukuranDeskripsi(r.pengambil, lebarKolomDeskPdf, 7.5, 7.6) : 7.5;
    const deskPdf = r.pengambil
      ? `<div style="font-size:${fsAmbilPdf}px;line-height:1.2;color:#64748b;font-weight:400">${escapeHtml(r.pengambil)}</div><div>${escapeHtml(r.desk)}</div>`
      : escapeHtml(r.desk);
    const geserPdf = r.pengambil ? ';vertical-align:top;padding-top:calc(1mm + 9px)' : '';
    const geserHargaPdf = r.pengambil
      ? `;vertical-align:top;padding-top:calc(1mm + ${r.totalBayar !== undefined ? 15 : 9}px)`
      : ';vertical-align:middle';
    return `<tr><td style="${geserPdf}">${escapeHtml(r.tgl)}</td><td class="kiri deskripsi" style="${g}">${deskPdf}</td><td style="${gayaAngkaPdf}${geserPdf}">${escapeHtml(r.qty)}</td><td style="${gayaAngkaPdf}${geserHargaPdf}">${escapeHtml(r.harga)}${r.bayar ? `<sup style="font-size:7pt;color:#047857;font-weight:400"> ${escapeHtml(r.bayar)}</sup>` : ''}</td><td class="kanan" style="${gayaAngkaPdf}${geserPdf}">${escapeHtml(r.total)}${r.totalBayar !== undefined ? `<br><span style="color:#047857;font-style:italic;padding-right:1.6mm;margin-right:-1.6mm">${escapeHtml(r.totalBayar)}</span>` : ''}</td></tr>`;
  }).join('');
  const foot = footer.map((f) => {
    // Baris tukar di tfoot: tanpa gaya ini ikut tebal 700 kaki
    // tabel, beda dari isi DESK; samakan persis (tanggal tetap).
    if (f.baris) { const g = gayaDeskPdf(f.baris.desk); return `<tr style="color:${f.warna || '#047857'};background:#ecfdf5"><td>${escapeHtml(f.baris.tgl)}</td><td class="kiri deskripsi" style="${g}">${escapeHtml(f.baris.desk)}</td><td style="${gayaAngkaPdf}">${escapeHtml(f.baris.qty)}</td><td style="${gayaAngkaPdf}">${escapeHtml(f.baris.harga)}</td><td class="kanan" style="${gayaAngkaPdf}">${escapeHtml(f.baris.total)}</td></tr>`; }
    const warnaKaki = f.warna || (f.red ? '#be123c' : '');
    // Ukuran JUMLAH, cicilan TU, dan SISA disamakan sekalian
    // dengan isi DESK PDF (9px), hanya ukurannya: ketebalannya
    // tetap seperti semula (JUMLAH/SISA ikut tebal 700 kaki
    // tabel, cicilan tetap berat normal), dan label tanggal
    // cicilan tetap kecil seperti semula. Teks LUNAS dan
    // nominalnya dibuat tebal 700 senada JUMLAH (Jamalul
    // 22 Des); tanggal TU/TF dikecilkan sedikit lagi.
    const discKakiPdf = f.l === 'Disc•';
    const cicilanKakiPdf = f.kecil && !discKakiPdf;
    const lunasKakiPdf = f.l === 'LUNAS';
    const tetapKakiPdf = f.l === 'JUMLAH' || f.l === 'SISA' || cicilanKakiPdf;
    // Tulisan TF/TU dikecilkan sedikit lagi (Jamalul
    // 22 Des): 8,25pt -> 7,75pt, tetap satu baris dan
    // rapi; TUKAR yang lebih panjang tetap 7,5pt agar
    // tidak terpotong.
    const gayaFontLabelPdf = cicilanKakiPdf
      ? `;font-size:${f.l.startsWith('TUKAR-') ? '7.5' : '7.75'}pt;font-weight:400;white-space:nowrap`
      : tetapKakiPdf || lunasKakiPdf
        ? ';font-size:9px;font-weight:700;font-variant-numeric:tabular-nums'
        : ';font-size:9px;font-weight:400;font-variant-numeric:tabular-nums';
    const gayaFontNilaiPdf = (tetapKakiPdf && !cicilanKakiPdf) || lunasKakiPdf
      ? ';font-size:9px;font-weight:700;font-variant-numeric:tabular-nums'
      : ';font-size:9px;font-weight:400;font-variant-numeric:tabular-nums';
    const gayaMiringPdf = discKakiPdf ? ';font-style:italic' : '';
    // Teks miring seperti kepotong di tepi kanan dan label
    // LUNAS + tanggalnya terlalu mepet garis kanan (Jamalul
    // 22 Des): bantalan kanan sel Disc/LUNAS ditambah agar
    // miringnya punya ruang dan tidak mepet garis.
    const gayaL = `text-align:right${warnaKaki ? `;color:${warnaKaki}` : ''}${gayaFontLabelPdf}${gayaMiringPdf}${discKakiPdf || lunasKakiPdf ? ';padding-right:2.2mm' : ''}`;
    const gayaV = `text-align:right${warnaKaki ? `;color:${warnaKaki}` : ''}${gayaFontNilaiPdf}${gayaMiringPdf}${discKakiPdf ? ';padding-right:2.2mm' : ''}`;
    // Lingkaran dirapatkan (screenshot Jamalul 22 Des):
    // sebelumnya menjulur jauh keluar samping kanan tabel;
    // sekarang hanya sedikit melewati garis kanan, nominal
    // tetap ukuran penuh di tengah lingkaran. Sama layar.
    const nilai = f.lingkaran
      ? (gambar?.coretan
        ? `<span style="position:relative;display:inline-block;padding:1pt 5pt"><img src="${gambar.coretan}" style="position:absolute;left:-6pt;right:-6pt;top:-8pt;bottom:-8pt;width:calc(100% + 12pt);height:calc(100% + 16pt)">${escapeHtml(f.v)}</span>`
        : `<span style="position:relative;display:inline-block;padding:1pt 5pt"><svg style="position:absolute;left:-5pt;top:-5pt;width:calc(100% + 10pt);height:calc(100% + 10pt)" viewBox="0 0 120 40" preserveAspectRatio="none"><path d="M62 4 C30 2 6 8 5 19 C4 31 34 38 64 37 C96 36 116 30 115 18 C114 7 88 3 56 5" fill="none" stroke="rgba(0,0,0,0.7)" stroke-width="2.4" stroke-linecap="round"/></svg>${escapeHtml(f.v)}</span>`)
      : escapeHtml(f.v);
    // Tanggal pelunasan langsung tanpa TU: kecil hitam di bawah
    // kata LUNAS saja (Jamalul 22 Des), bukan sebaris.
    const label = escapeHtml(f.l) + (f.tglDiBawahLabel
      ? `<br><span style="font-size:7.75pt;font-weight:400;color:#000;white-space:nowrap">${escapeHtml(f.tglDiBawahLabel)}</span>` : '');
    return `<tr><td></td><td></td><td></td><td style="${gayaL}">${label}</td><td style="${gayaV}">${nilai}</td></tr>`;
  }).join('');
  const adaLunas = footer.some((f) => f.l === 'LUNAS');
  // Yth PDF mengikuti tataYth layar: nama kepanjangan
  // dikecilkan sedikit saja agar tetap satu baris, garis
  // titiknya tetap sampai ujung kanan seperti semula.
  // Lebar isi PDF A6 ±263pt, huruf nama dasar 10,5pt.
  const { flex: ythFlex, ukuran: ythUkuran } = tataYth(kepada, 263, 10.5, 7);
  // Ukuran A6 105x148mm seperti @page di bon-cetak-css web.
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 105mm 148mm; margin: 0; }
    body { margin:0; font-family: Arial, sans-serif; color:#0b2f5b; }
    .bp { position:relative; width:105mm; min-height:148mm; padding:6mm; box-sizing:border-box; display:flex; flex-direction:column; }
    .kop { display:flex; align-items:center; }
    .kop img { width:24mm; height:24mm; object-fit:contain; margin-left:4mm; }
    .kopTeks { flex:1; text-align:center; }
    .judul { font-family: 'Playfair Display', Georgia, serif; font-weight:900; font-size:19pt; margin:0; }
    .c { margin:0; font-size:9pt; font-weight:700; } .c2 { margin:0; font-size:8pt; font-weight:700; }
    .garis { height:1.1mm; background:#0b2f5b; margin:2mm 0; }
    .yth { display:flex; align-items:flex-end; margin-bottom:1.5mm; font-weight:800; }
    .ythL { width:${100 - ythFlex}%; text-align:right; padding-right:1mm; box-sizing:border-box; font-size:10.5pt; white-space:nowrap; overflow:hidden; }
    .ythN { width:${ythFlex}%; border-bottom:0.35mm dotted #0b2f5b; padding:0 0.7mm 0.6mm 1mm; box-sizing:border-box; font-size:${ythUkuran}pt; white-space:nowrap; overflow:hidden; }
    table { width:100%; border-collapse:collapse; font-size:9px; }
    thead { display:table-header-group; }
    tfoot { display:table-row-group; }
    tr { page-break-inside:avoid; }
    th,td { border:0.25mm solid #555; padding:1mm; text-align:center; vertical-align:middle; line-height:1.35; } th { background:#4a6a92; color:#fff; }
    td.kiri{text-align:left} td.kanan{text-align:right} tfoot td{font-weight:700}
    th.deskripsi, td.deskripsi { white-space:nowrap; overflow:hidden; }
    .stempel { position:absolute; top:46%; left:0; right:0; text-align:center; transform:rotate(-14deg); z-index:5; pointer-events:none; }
    .stempel span { display:inline-block; font-size:40pt; font-weight:900; letter-spacing:4pt; color:rgba(4,120,87,0.15); border:1.4mm solid rgba(4,120,87,0.15); border-radius:3mm; padding:1mm 5mm 1mm 8mm; }
    .foot { margin-top:auto; padding-top:4mm; display:flex; justify-content:space-between; align-items:center; font-size:8pt; font-weight:700; }
  </style></head><body><div class="bp">
    <div class="kop">${gambar?.logo ? `<img src="${gambar.logo}">` : ''}<div class="kopTeks">
      <p class="judul">${USAHA.nama}</p>
      <p class="c">${USAHA.tagline}</p><p class="c">${USAHA.blok}</p>
      <p class="c2">${USAHA.alamat1}</p>
      <p class="c2">${USAHA.alamat2} | Tlp. ${USAHA.telp}</p>
      <p class="c2">${USAHA.rekening}</p>
    </div></div>
    <div class="garis"></div>
    <div class="yth"><div class="ythL">Kepada Yth :</div><div class="ythN">${escapeHtml(kepada || '-')}</div></div>
    <table><colgroup><col style="width:16.5%"><col style="width:16.5%"><col style="width:15.8%"><col style="width:19.5%"><col style="width:31.7%"></colgroup>
    <thead><tr><th>TGL</th><th class="deskripsi" style="font-size:${ukuranKepalaDeskPdf}px">DESK</th><th>QTY</th><th>HARGA</th><th>TOTAL HARGA</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot>${foot}</tfoot></table>
    ${adaLunas ? '<div class="stempel"><span>LUNAS</span></div>' : ''}
    <div class="foot"><div>☎ ${USAHA.kontak.join('<br>&nbsp;&nbsp; ')}</div><div style="text-align:center">Hormat Kami<br><br>Rudi</div></div>
  </div></body></html>`;
}

// Logo + coretan lingkaran ditanam sebagai data URI agar PDF sama
// dengan kertas layar; gagal memuat = PDF tetap jalan tanpa gambar.
let gambarBonCache: Promise<{ logo?: string; coretan?: string }> | null = null;
function muatGambarBon(): Promise<{ logo?: string; coretan?: string }> {
  if (!gambarBonCache) {
    const satu = async (modul: number): Promise<string | undefined> => {
      try {
        const aset = Asset.fromModule(modul);
        await aset.downloadAsync();
        if (!aset.localUri) return undefined;
        const b64 = await FileSystem.readAsStringAsync(aset.localUri, { encoding: FileSystem.EncodingType.Base64 });
        return `data:image/png;base64,${b64}`;
      } catch { return undefined; }
    };
    gambarBonCache = (async () => ({ logo: await satu(LOGO), coretan: await satu(CORETAN) }))();
  }
  return gambarBonCache;
}

// ============================================================================
// Data bersama layar Bon & Cetak Bon
// ============================================================================
interface EntriTagihan {
  id: string; // id transaksi/diluar — untuk memisahkan Kontanan per transaksi
  nama: string; kat: 'Pengecer' | 'Diluar'; hari: string; sisa: number; total: number; tu: boolean;
  // Tanggal barang masuk: tujuan lompat ke Penjualan (tampilan Penjualan
  // mengikuti tanggal barang; hari di atas = tanggal ambil untuk Bon).
  hariBarang?: string;
  rinci: string[];
}
interface DataBon {
  alok: HasilAlokasi;
  // Sisa > 0, plus yang tertutup TU penuh (sisa 0 tetapi belum ada
  // pelunasan): yang terakhir tetap belum lunas, bukan hilang dari
  // Belum Bayar/saran Yth/pemilih Kontanan.
  entri: EntriTagihan[];
  pembayaranGrup: Array<{ key: string; kunciOrang: string; entriId?: string; nama: string; tgl: string; jumlah: number; potongan: number; metode: string; jenis: string; payIds: string[]; rinci: Array<{ tanggal: string; kat: string; detail: string[] }> }>;
  // Bahan mentah untuk logika Cetak Bon (notaAktifData web):
  trx: TransaksiPengecer[];
  diluar: Diluar[];
  pembayaran: Pembayaran[];
  namaBarang: Map<string, string>; // id transaksi → nama barang
  // Barang masuk per pengirim/centengan untuk pilihan Tukar Barang.
  barangPengirim: Array<{ id: string; pengirim: string; label: string; hari: string; nama: string; qty: number; modal: number }>;
}

let bonCache: { refs: unknown[]; hasil: DataBon } | null = null;

async function muatDataBon(paksa = false): Promise<DataBon> {
  const [trxMentah, diluarMentah, pembayaranMentah, barangMentah, pengirimMentah] = await Promise.all([
    ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1500, { segar: paksa }),
    ambilTabel<Diluar>('diluar', 500, { segar: paksa }),
    ambilTabel<Pembayaran>('pembayaran', 1500, { segar: paksa }),
    ambilTabel<BarangMasuk>('barang_masuk', 800, { segar: paksa }),
    ambilTabel<Pengirim>('pengirim', 400, { segar: paksa }),
  ]);
  // Baris terhapus lunak tidak masuk bon/cicilan/grup walau datang
  // dari cache lama (Sugianto/Bg 22 Des: TF aktif satu, bon dobel).
  const trx = barisHidup(trxMentah);
  const diluar = barisHidup(diluarMentah);
  const pembayaran = barisHidup(pembayaranMentah);
  const barang = barisHidup(barangMentah);
  const pengirim = barisHidup(pengirimMentah);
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
  // Tertutup TU penuh: sisa 0, belum lunas, ada uang TU teralokasi.
  // Tetap ditampilkan sebagai belum lunas; angka utamanya total
  // transaksi + keterangan tertutup TU, bukan Rp0 (Jamalul 22 Des).
  const tertutupTuPenuh = (sisa: number, total: number, a: { lunas: boolean; status: string; jumlah: number } | undefined) =>
    sisa === 0 && total > 0 && !!a && !a.lunas && a.status === 'TU' && a.jumlah > 0;
  for (const t of trx) {
    if (isLapak(t) || !t.pengecer) continue;
    const sisa = sisaTrx(t, alok);
    const a = alok.trx.get(t.id);
    if (sisa > 0 || tertutupTuPenuh(sisa, Number(t.total) || 0, a)) entri.push({
      id: t.id,
      nama: t.pengecer.trim(), kat: 'Pengecer', hari: t.hari || '', sisa, total: Number(t.total) || 0, tu: a?.status === 'TU',
      hariBarang: barangById.get(t.barang_masuk_id ?? '')?.hari || t.hari || '',
      rinci: [tandaPengambil(t.pengecer, rinciTrxWeb(t))],
    });
  }
  for (const x of diluar) {
    if (!x.nama) continue;
    const sisa = sisaDiluar(x, alok);
    const a = alok.diluar.get(x.id);
    if (sisa > 0 || tertutupTuPenuh(sisa, totalDiluar(x), a)) entri.push({
      id: x.id,
      nama: x.nama.trim(), kat: 'Diluar', hari: x.hari || '', sisa, total: totalDiluar(x), tu: a?.status === 'TU',
      rinci: [tandaPengambil(x.nama, detailDiluarWeb(x).join(', '))],
    });
  }
  // pembayaranBonList() web: pembayaran kind P/D digabung per grup
  // simpan (grup_id) atau, untuk warisan tanpa grup_id, per nama +
  // tanggal bayar + metode ternormalisasi. Kunci ORANG disimpan
  // eksplisit terpisah dari kunci grup: grup_id bukan orang (dulu
  // per-orang Pembayaran memecah satu orang per grup_id), dan
  // Kontanan warisan berdiri per target transaksinya.
  interface GrupMentah {
    key: string; kunciOrang: string; entriId?: string; nama: string; tgl: string; jumlah: number;
    metodeSet: Set<string>; jenisSet: Set<string>;
    rinciMap: Map<string, { hari: string; kat: string; detail: string[] }>; payIds: string[]; namaLengkap: Set<string>; namaTarget: Set<string>;
  }
  const grupMap = new Map<string, GrupMentah>();
  // Grup pelunasan yang membawa baris TU saldo/penyeimbang (kelebihan
  // atau potongan transaksi tertutup TU): baris TU itu bukan uang
  // tunai hari pelunasan dan bukan jenis pembayaran grupnya —
  // grup pelunasan tidak boleh berlabel "Lunas & TU" karenanya.
  const grupLunas = new Set(pembayaran.filter((p) => p.niat === 'Lunas' && p.grup_id).map((p) => p.grup_id));
  const trxById = new Map(trx.map((t) => [t.id, t]));
  const diluarById = new Map(diluar.map((x) => [x.id, x]));
  // Nama target hanya dari sisi barisnya: jatuh ke sisi lain membuat
  // baris D yatim menempelkan nama Pengecer ke grup orang lain.
  const namaTargetDari = (p: Pembayaran, id: string) =>
    ((p.kind || 'P') === 'D' ? diluarById.get(id)?.nama : trxById.get(id)?.pengecer) || '';
  const targetPertama = (p: Pembayaran) => (p.target_ids ?? [])[0];
  const adalahKontanan = (p: Pembayaran) => {
    const tp = targetPertama(p);
    return kunciGrup(p.nama) === 'kontanan' || (!!tp && kunciNama(namaTargetDari(p, tp)) === 'kontanan');
  };
  // Baris tanpa target di grup Kontanan (saldo/penyeimbang TU) ikut
  // target tunggal grupnya; grup berisi beberapa target Kontanan
  // dipecah per target agar tidak menggabungkan orang berbeda.
  const targetGrupKontanan = new Map<string, Set<string>>();
  for (const p of pembayaran) {
    if (!p.grup_id || !adalahKontanan(p)) continue;
    const tp = targetPertama(p);
    if (!tp) continue;
    if (!targetGrupKontanan.has(p.grup_id)) targetGrupKontanan.set(p.grup_id, new Set());
    targetGrupKontanan.get(p.grup_id)!.add(tp);
  }
  // Uang sah dihitung sekali: penjaga bersama cicilan kaki bon
  // (yatim target ada/sudah lunas, representasi dobel lintas
  // metode/tanggal/sisi, penyeimbang salinan — audit ulang 22 Des
  // sesudah dobel Sugianto/Bg). Baris tidak sah tetap masuk payIds
  // (potongan/siklus) tetapi nominal, nama, metode, jenis, dan
  // rinciannya tidak ikut tampil.
  const sahUang = idBarisUangPembayaran(pembayaran, alok);
  const metodeGrupLunas = new Map<string, string>();
  const tglGrupLunas = new Map<string, string>();
  for (const p of pembayaran) {
    if (p.grup_id && p.niat === 'Lunas' && sahUang.has(p.id) && !metodeGrupLunas.has(p.grup_id)) {
      metodeGrupLunas.set(p.grup_id, normMetode(p.metode));
      tglGrupLunas.set(p.grup_id, p.tgl || '');
    }
  }
  const idGrupTerlihat = new Set<string>();
  for (const p of pembayaran) {
    if (!((p.kind || 'P') === 'P' || p.kind === 'D')) continue;
    if (idGrupTerlihat.has(p.id)) continue;
    idGrupTerlihat.add(p.id);
    const sah = sahUang.has(p.id);
    const nama = (p.nama || '-').trim();
    // Penyeimbang negatif menempel metode/tanggal baris cash grupnya
    // agar tidak jadi grup negatif sendiri yang hilang dari total.
    const penyeimbang = p.niat === 'TU' && (Number(p.jumlah) || 0) < 0
      && !!p.grup_id && grupLunas.has(p.grup_id);
    const metode = penyeimbang
      ? (metodeGrupLunas.get(p.grup_id!) ?? normMetode(p.metode))
      : normMetode(p.metode);
    const kontanan = adalahKontanan(p);
    const tuSeGrupLunas = p.niat === 'TU' && !!p.grup_id && grupLunas.has(p.grup_id);
    // Rincian dari target_ids; warisan tanpa target memakai cadangan
    // alokasi (perBayar mesin) agar tidak kosong. Baris TU
    // saldo/penyeimbang se-grup pelunasan dikecualikan: alirannya
    // milik transaksi berikutnya, bukan rincian grup ini.
    const idsRinciAwal = tuSeGrupLunas ? []
      : (p.target_ids ?? []).length ? (p.target_ids ?? [])
      : (alok.perBayar.get(p.id) ?? []);
    // Satu baris warisan Kontanan bisa menyentuh beberapa transaksi
    // orang berbeda: pecah per target (nominal = porsi alokasi ke
    // target itu) agar tidak menggabungkan Kontanan berbeda.
    const subTarget: Array<string | undefined> = kontanan && idsRinciAwal.length > 1
      ? idsRinciAwal : [undefined];
    for (const sub of subTarget) {
      const targetGrup = p.grup_id ? targetGrupKontanan.get(p.grup_id) : undefined;
      const entriId = kontanan
        ? (sub ?? idsRinciAwal[0] ?? (targetGrup && targetGrup.size === 1 ? [...targetGrup][0] : undefined))
        : undefined;
      const kunciOrang = kontanan
        ? 'kontanan::' + (entriId ?? p.id)
        : (kunciGrup(nama) || kunciGrup(targetPertama(p) ? namaTargetDari(p, targetPertama(p)!) : '') || kunciNama(nama));
      // Grup tampil dipecah per orang, tanggal, metode, dan jenis:
      // satu grup_id berisi orang/tanggal/metode lain tidak menyatu
      // nominal, label, dan saringannya ke baris pertama.
      const jenisKey = tuSeGrupLunas ? 'Lunas' : (p.niat || 'TU');
      const key = [p.grup_id || kunciOrang, kunciOrang, penyeimbang ? (tglGrupLunas.get(p.grup_id!) ?? p.tgl ?? '') : (p.tgl || ''), metode, jenisKey,
        kontanan && entriId ? 'kontanan|' + entriId : ''].join('|');
      let g = grupMap.get(key);
      if (!g) {
        g = { key, kunciOrang, entriId, nama: namaInduk(nama), tgl: penyeimbang ? (tglGrupLunas.get(p.grup_id!) ?? p.tgl ?? '') : (p.tgl || ''), jumlah: 0, metodeSet: new Set(), jenisSet: new Set(), rinciMap: new Map(), payIds: [], namaLengkap: new Set(), namaTarget: new Set() };
        grupMap.set(key, g);
      }
      const idsRinci = sub ? [sub] : idsRinciAwal;
      if (sah) {
        g.namaLengkap.add(nama);
        for (const id of idsRinci) {
          const tn = namaTargetDari(p, id);
          if (tn) { g.namaLengkap.add(tn.trim()); g.namaTarget.add(tn.trim()); }
        }
      }
      // Nominal yang tampil = uang SEBENARNYA, sama seperti riwayat
      // Edit Bayar (Jamalul 17 Des 03:06: nominal di Pembayaran Bon
      // berubah dari riwayatnya). Baris pelunasan transaksi tertutup
      // TU yang dipasangi potongan menyimpan jumlah = total -
      // potongan (pembukuan konversi TU), bukan uang tunai hari itu;
      // yang terhitung hanya porsi yang benar-benar teralokasi.
      const saldoTu = tuSeGrupLunas && (Number(p.jumlah) || 0) > 0;
      let jumlahTampil = !sah || saldoTu ? 0
        : p.niat === 'Lunas' ? uangTunaiBarisLunas(p, alok)
        : Number(p.jumlah) || 0;
      if (sub) {
        const a = ((p.kind || 'P') === 'D' ? alok.diluar : alok.trx).get(sub);
        jumlahTampil = !sah ? 0 : (a?.rincian ?? [])
          .filter((x) => x.payId === p.id)
          .reduce((s2, x) => s2 + x.jumlah, 0);
      }
      g.jumlah += jumlahTampil;
      if (!g.payIds.includes(p.id)) g.payIds.push(p.id);
      // Label metode/jenis hanya dari baris yang uangnya tampil
      // (atau penanda pelunasan Rp0), bukan baris yatim/saldo.
      const penanda = p.niat === 'Lunas' && (Number(p.jumlah) || 0) === 0;
      if (sah && (jumlahTampil !== 0 || penanda)) {
        g.metodeSet.add(metode);
        if (!tuSeGrupLunas) g.jenisSet.add(p.niat || 'TU');
        else if (penanda) g.jenisSet.add('Lunas');
      }
      const sisiDiluar = (p.kind || 'P') === 'D';
      for (const idItem of sah && !tuSeGrupLunas ? idsRinci : []) {
        const hari = sisiDiluar ? diluarById.get(idItem)?.hari : trxById.get(idItem)?.hari;
        if (!hari) continue;
        // Kunci tanggal + kategori: Pengecer dan Diluar tanggal sama
        // tidak boleh menyatu jadi satu kelompok berlabel Diluar.
        const kat = sisiDiluar ? 'Diluar' : 'Pengecer';
        const kunciRinci = hari + '|' + kat;
        let r = g.rinciMap.get(kunciRinci);
        if (!r) { r = { hari, kat, detail: [] }; g.rinciMap.set(kunciRinci, r); }
        if (sisiDiluar) {
          r.detail.push(...detailDiluarWeb(diluarById.get(idItem)!));
        } else {
          r.detail.push(rinciTrxWeb(trxById.get(idItem)!));
        }
      }
    }
  }
  const lunasPayIds = new Set<string>();
  for (const peta of [alok.trx, alok.diluar]) {
    for (const a of peta.values()) if (a.lunasPayId) lunasPayIds.add(a.lunasPayId);
  }
  const pembayaranGrup: DataBon['pembayaranGrup'] = [...grupMap.values()]
    .filter((g) => g.jumlah > 0 || (g.jumlah === 0 && g.payIds.some((id) => lunasPayIds.has(id))))
    .map((g) => ({
    // Nama tampil sesuai transaksi yang dibayar: bos yang ikut ambil
    // sendiri tetap tampil namanya, bukan hilang tertelan nama anak
    // buahnya. Tanpa target/rincian alokasi, pakai nama pembayaran.
    key: g.key, kunciOrang: g.kunciOrang, entriId: g.entriId,
    nama: gabungNama(g.namaTarget.size ? g.namaTarget : ([...g.namaLengkap].filter((n) => n !== g.nama).length ? [...g.namaLengkap].filter((n) => n !== g.nama) : [g.nama])),
    tgl: g.tgl, jumlah: g.jumlah, potongan: potonganGrupPembayaran(g.payIds, alok, g.entriId), payIds: g.payIds,
    metode: [...g.metodeSet].join(' & '), jenis: [...g.jenisSet].join(' & '),
    rinci: [...g.rinciMap.values()].sort((a, b) => a.hari.localeCompare(b.hari) || a.kat.localeCompare(b.kat))
      .map((r) => ({ tanggal: formatTanggal(r.hari), kat: r.kat, detail: r.detail })),
  }));
  const namaBarangByTrx = new Map(trx.map((t) => [t.id, namaBarang(t)]));
  const namaPengirimById = new Map(pengirim.map((x) => [x.id, x.nama || '']));
  const labelSurat = labelSuratMap(pengirim);
  const barangPengirim = barang
    .map((b) => ({
      id: b.id, pengirim: namaPengirimById.get(b.pengirim_id ?? '') || '',
      label: labelSurat.get(b.pengirim_id ?? '') || '',
      hari: b.hari || '', nama: b.nama || 'Barang',
      qty: Number(b.qty) || 0, modal: Number(b.modal) || 0,
    }))
    .filter((b) => b.pengirim)
    .sort((a, b) => b.hari.localeCompare(a.hari));
  const hasil: DataBon = { alok, entri, pembayaranGrup, trx, diluar, pembayaran, namaBarang: namaBarangByTrx, barangPengirim };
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
  const [metodeB, setMetodeB] = useState<'semua' | 'TF' | 'Cash'>('semua');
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
    interface ItemTgl { k: string; nama: string; kat: string; sisa: number; total: number; tu: boolean; rinci: string[]; entriId?: string }
    const perTglMap = new Map<string, Map<string, ItemTgl & { kats: Set<string>; namaSet: Set<string> }>>();
    for (const e of entri) {
      if (!perTglMap.has(e.hari)) perTglMap.set(e.hari, new Map());
      const m = perTglMap.get(e.hari)!;
      const k = kunciPihak(e);
      const g = m.get(k) ?? { k, nama: e.nama, namaSet: new Set<string>(), kat: '', kats: new Set<string>(), sisa: 0, total: 0, tu: false, rinci: [], entriId: kunciNama(e.nama) === 'kontanan' ? e.id : undefined };
      g.namaSet.add(e.nama); g.nama = gabungNama(g.namaSet);
      g.sisa += e.sisa; g.total += e.total; g.tu = g.tu || e.tu; g.kats.add(e.kat);
      for (const r of e.rinci) if (!g.rinci.includes(r)) g.rinci.push(r);
      m.set(k, g);
    }
    const perTanggal = [...perTglMap.entries()]
      .map(([hari, m]) => {
        const items: ItemTgl[] = [...m.values()].map(({ kats, namaSet, ...g }) => ({ ...g, kat: [...kats].join(' & ') }))
          .sort((a, b) => b.sisa - a.sisa || b.total - a.total);
        return { hari, items, total: items.reduce((a, x) => a + x.sisa, 0) };
      })
      .sort((a, b) => arah * a.hari.localeCompare(b.hari));
    // Per orang — _tagihanPerOrangRaw web dibangun DARI daftar per tanggal;
    // urutan orang mengikuti tanggal tagihan pertamanya (lama) / terakhirnya
    // (baru), seri diurutkan nama.
    const perOrangMap = new Map<string, { nama: string; namaSet: Set<string>; perHari: Map<string, { sisa: number; total: number; tu: boolean; rinci: string[]; entriId?: string }> }>();
    for (const g of perTanggal) {
      for (const it of g.items) {
        if (!perOrangMap.has(it.k)) perOrangMap.set(it.k, { nama: it.nama, namaSet: new Set(), perHari: new Map() });
        for (const n of it.nama.split(' · ')) perOrangMap.get(it.k)!.namaSet.add(n);
        perOrangMap.get(it.k)!.nama = gabungNama(perOrangMap.get(it.k)!.namaSet);
        const o = perOrangMap.get(it.k)!;
        const h = o.perHari.get(g.hari) ?? { sisa: 0, total: 0, tu: false, rinci: [], entriId: it.entriId };
        h.sisa += it.sisa; h.total += it.total; h.tu = h.tu || it.tu;
        for (const r of it.rinci) if (!h.rinci.includes(r)) h.rinci.push(r);
        o.perHari.set(g.hari, h);
      }
    }
    const perOrang = [...perOrangMap.entries()].map(([key, o]) => {
      const items = [...o.perHari.entries()].map(([hari, v]) => ({ hari, ...v })).sort((a, b) => arah * a.hari.localeCompare(b.hari));
      // Tanda TU di samping nama kepala grup: ada TU di transaksi
      // mana pun milik orang ini, kelihatan tanpa klik (22 Des).
      return { key, nama: o.nama, items, tu: items.some((v) => v.tu), total: items.reduce((a, v) => a + v.sisa, 0), kunci: (arah === 1 ? items[0]?.hari : items[items.length - 1]?.hari) || '' };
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
    // Cari persis nama bos harus memuat grup anak buahnya (satu bon):
    // kecocokan persis diuji ke kunciOrang eksplisit (kunci bos),
    // bukan hanya nama tampil anak buah / potongan kunci grup.
    const cocokPersisB = (g: (typeof grupPeriode)[number]) =>
      g.kunciOrang === qB || g.nama.split(' · ').some((n) => kunciNama(n) === qB);
    const adaPersisB = !!qB && grupPeriode.some(cocokPersisB);
    const grupBulan = grupPeriode.filter((g) => !qB || (adaPersisB
      ? cocokPersisB(g)
      : kunciNama(g.nama).includes(qB) || g.kunciOrang.includes(qB)));
    const arahB = urutB === 'lama' ? 1 : -1;
    const perOrangBRaw = new Map<string, { nama: string; namaSet: Set<string>; items: typeof grupBulan; total: number }>();
    for (const g of grupBulan) {
      // Kunci orang eksplisit dari data grup, bukan turunan kunci
      // grup (grup_id bukan orang) dan bukan nama tampil gabungan
      // ("Klowor (Hj. Nani) · Hj. Nani" tidak boleh jadi orang lain).
      const k = g.kunciOrang;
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
      namaBayar: [...new Set(grupPeriode.flatMap((g) => [
        ...g.nama.split(' · '),
        // Nama bos ikut disarankan agar cari persis bos bisa dipilih.
        ...(g.kunciOrang.startsWith('kontanan::') ? [] : [namaInduk(g.nama.split(' · ')[0])]),
      ]))].sort((a, b) => a.localeCompare(b)),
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

  const grupHead = (id: string, judul: string, sub: string, total: number, warna: string, bukaMap: Record<string, boolean>, setBukaMap: (v: any) => void, paksaBuka = false, tandaTu = false) => {
    // Saat pencarian aktif, grup yang cocok tampil terbuka (bukaCocokBon web).
    const open = !!bukaMap[id] || paksaBuka;
    return (
      <TouchableOpacity style={s.grupHead} activeOpacity={0.75} onPress={() => setBukaMap((b: any) => ({ ...b, [id]: !open }))}>
        <Text style={[s.panah, open && { transform: [{ rotate: '90deg' }] }]}>▶</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={s.grupJudulRow}>
            <Text style={s.grupJudul} numberOfLines={1}>{judul}</Text>
            {tandaTu ? <Text style={s.tuBadge}>TU</Text> : null}
          </View>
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
            <View style={s.totalRow}>
              {(() => {
                const teksTotal = formatRupiah(vm.total);
                // Ukuran pasti dari panjang teks (pola total Pembayaran,
                // tanpa auto-shrink): nominal panjang tidak menabrak
                // tombol Cetak Bon di sampingnya.
                const fs = teksTotal.length > 15 ? 24 : teksTotal.length > 13 ? 27 : teksTotal.length > 11 ? 29 : 32;
                return <Text style={[s.totalValRose, { flex: 1, marginTop: 0, fontSize: fs }]} numberOfLines={1}>{teksTotal}</Text>;
              })()}
              {/* Tombol Cetak Bon pindah dari menu floating ke sini, di
                  samping nominal Belum Bayar (perintah Jamalul 22 Des 2026). */}
              <TouchableOpacity style={[s.cetakBtn, s.cetakTotalBtn]} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon')}>
                <RiIcon name="printer-fill" size={15} color="#ffffff" /><Text style={s.cetakBtnText}>Cetak</Text>
              </TouchableOpacity>
            </View>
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
                      <NilaiBelumBayar total={it.total} sisa={it.sisa} tu={it.tu} />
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
                {grupHead(id, o.nama, `${o.items.length} transaksi belum lunas`, o.total, '#be123c', buka, setBuka, cariTunda.trim() !== '', o.tu)}
                {open ? (<>
                  {o.items.map((it, i) => (
                    <View key={i} style={s.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={s.itemNamaRow}>
                          <Text style={s.itemTgl}>{formatTanggal(it.hari)}</Text>
                          {it.tu ? <Text style={s.tuBadge}>TU</Text> : null}
                        </View>
                        {it.rinci.map((r, j) => <Text key={j} style={s.rinciText}>{r}</Text>)}
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <NilaiBelumBayar total={it.total} sisa={it.sisa} tu={it.tu} />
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
            {([['semua', 'Semua'], ['TF', 'TF'], ['Cash', 'Cash']] as const).map(([k, lb]) => (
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
                      {g.potongan > 0 ? <Text style={s.itemPotongan}>Disc• {formatRupiah(g.potongan)}</Text> : null}
                      <View style={s.btnBaris}>
                        <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(g.nama), siklusPayIds: g.payIds, entriId: g.entriId })}>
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
                        {it.potongan > 0 ? <Text style={s.itemPotongan}>Disc• {formatRupiah(it.potongan)}</Text> : null}
                        <View style={s.btnBaris}>
                          <TouchableOpacity style={s.cetakBtn} activeOpacity={0.8} onPress={() => navigation.navigate('CetakBon', { kepada: namaBonDariTampil(it.nama), siklusPayIds: it.payIds, entriId: it.entriId })}>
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
      {/* Tombol Cetak floating hanya ikon (perintah Jamalul 22 Des 2026),
          tombol Cetak di atas samping nominal tetap dibiarkan juga. */}
      <TouchableOpacity style={s.cetakFloatBtn} activeOpacity={0.85} accessibilityLabel="Cetak Bon" onPress={() => navigation.navigate('CetakBon')}>
        <RiIcon name="printer-fill" size={26} color="#ffffff" />
      </TouchableOpacity>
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
      rows.push({ tgl: t.hari || '', desk: data.namaBarang.get(t.id) || '', qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(t.id)?.potongan ?? 0, kunciItem: 'P:' + t.id, kunciBaris: 'P:' + t.id, potonganPerBaris: true, lunas: alok.trx.get(t.id)?.lunas ?? false });
    } else if (x) {
      rows.push(...buatBarisDiluar(x, alok.diluar.get(x.id)?.potongan ?? 0, '', alok.diluar.get(x.id)?.lunas ?? false));
    }
    const cicilan = cicilanBonDariPembayaran(rows, data.pembayaran, alok);
    return { hasHistory: true, allLunas: false, rows, cicilan };
  }
  const { alok } = data;
  const allTrx = data.trx.filter((t) => !isLapak(t) && kunciGrup(t.pengecer) === nm);
  const allDil = data.diluar.filter((x) => kunciGrup(x.nama) === nm);
  const hasHistory = allTrx.length > 0 || allDil.length > 0;
  if (!hasHistory) return kosong;
  // Tertutup TU penuh (sisa 0) BUKAN lunas: selama masih ada item
  // belum lunas, bonnya bon belum lunas (SISA 0 + cicilan TU),
  // bukan "semua transaksi sudah lunas".
  const hasUnpaid = allTrx.some((t) => !(alok.trx.get(t.id)?.lunas ?? false))
    || allDil.some((x) => !(alok.diluar.get(x.id)?.lunas ?? false));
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
      rows.push({ tgl: it.hari, desk: data.namaBarang.get(it.id) || '', pengambil: namaPengambil(t.pengecer) || undefined, qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(it.id)?.potongan ?? 0, kunciItem: 'P:' + it.id, kunciBaris: 'P:' + it.id, potonganPerBaris: true, lunas: alok.trx.get(it.id)?.lunas ?? false });
    } else {
      const x = dilById.get(it.id);
      if (!x) continue;
      rows.push(...buatBarisDiluar(x, alok.diluar.get(it.id)?.potongan ?? 0, namaPengambil(x.nama), alok.diluar.get(it.id)?.lunas ?? false));
    }
  }
  // Cicilan bon = uang pembayaran ASLI grup yang menyentuh item
  // tampil (TU/CASH tidak dikurangi potongan — Jamalul 22 Des),
  // porsinya saja bila TU lintas siklus. Satu derivasi bersama
  // cicilanBonDariPembayaran untuk semua jalur bon.
  const cicilan = cicilanBonDariPembayaran(rows, data.pembayaran, alok, activePayments.map((c) => c.id));
  return { hasHistory: true, allLunas: false, rows, cicilan };
}

/** Tata nama "Kepada Yth": ukuran huruf nama dasar 15,5 layar /
 *  10,5pt PDF. Nama yang masih kepanjangan sesudah label
 *  bergeser dikecilkan sedikit saja, pas secukupnya agar tetap
 *  satu baris dan tidak patah (Jamalul 22 Des). Garis titiknya
 *  tetap sampai ujung kanan
 *  seperti semula (Jamalul 22 Des): lebar kolom sekurang-
 *  kurangnya selebar kolom TOTAL (flex 31,7), dan untuk nama
 *  panjang dihitung dari lebar huruf nyata Open Sans
 *  ExtraBold per karakter (metrik berkas font-nya) +
 *  bantalan kiri/kanan + pengaman kecil, jadi nama tidak
 *  melewati garis titiknya. Nama pendek mulai di kolom TOTAL
 *  seperti semula (label berakhir flex 68,3) dan garis
 *  titiknya sampai tepi kanan; nama yang lebih panjang dari
 *  kolom TOTAL labelnya bergeser ke kiri secukupnya, garis
 *  titiknya tetap sampai tepi kanan. Kolom dibatasi flex 64
 *  agar label tetap muat; nama yang masih lebih panjang dari
 *  itu dikecilkan pas secukupnya (dengan pengaman 2%) agar
 *  tetap satu baris di dalam garis titik. Lebar isi
 *  layar memakai lebar jendela nyata agar pas di HP apa pun.
 *  Satu patokan untuk kertas layar (gambar WA ikut kertas)
 *  dan PDF (WA jatuh PDF ikut HTML). Nama kosong: garis titik
 *  kosong selebar kolom TOTAL seperti semula. */
const LEBAR_HURUF_YTH: Record<string, number> = {
  A: 0.726, B: 0.674, C: 0.649, D: 0.734, E: 0.549, F: 0.539, G: 0.74,
  H: 0.766, I: 0.348, J: 0.352, K: 0.687, L: 0.582, M: 0.967, N: 0.834,
  O: 0.797, P: 0.632, Q: 0.797, R: 0.677, S: 0.577, T: 0.591, U: 0.757,
  V: 0.694, W: 1.039, X: 0.723, Y: 0.664, Z: 0.611,
  a: 0.623, b: 0.643, c: 0.539, d: 0.643, e: 0.618, f: 0.413, g: 0.606,
  h: 0.67, i: 0.325, j: 0.324, k: 0.659, l: 0.323, m: 1, n: 0.67,
  o: 0.637, p: 0.643, q: 0.643, r: 0.469, s: 0.517, t: 0.46, u: 0.67,
  v: 0.611, w: 0.91, x: 0.63, y: 0.61, z: 0.507,
  ' ': 0.26, '.': 0.289, ',': 0.309, ':': 0.289, ';': 0.297, '/': 0.442,
  '-': 0.318, '(': 0.359, ')': 0.359, '&': 0.799, "'": 0.29,
};
function tataYth(nama: string, lebarIsi = 304, ukuranFont = 15.5, bantalan = 8): { flex: number; ukuran: number } {
  const bersih = (nama || '').trim();
  if (!bersih) return { flex: 31.7, ukuran: ukuranFont };
  let em = 0;
  for (const c of bersih) {
    em += LEBAR_HURUF_YTH[c] ?? (c >= '0' && c <= '9' ? 0.586 : 0.72);
  }
  // Pengaman 6%: lebar nyata di HP bisa sedikit lebih besar dari
  // metrik font (pembulatan Android, huruf di luar tabel), dan
  // hitungan yang pas-pasan terbukti masih patah/terpotong di HP
  // Jamalul 22 Des. Kolom maksimum juga dibatasi agar label
  // "Kepada Yth :" (±6,44em + bantalan) selalu muat satu baris,
  // termasuk di HP sempit — sebelumnya flex 64 tetap membuat
  // labelnya patah di lebar kecil.
  const aman = 1.06;
  const flexMaks = Math.min(64, Math.max(31.7, 100 - ((6.44 * ukuranFont + 8) / lebarIsi) * 100));
  const perlu = ((em * aman * ukuranFont + bantalan) / lebarIsi) * 100;
  if (perlu <= flexMaks) return { flex: Math.max(31.7, perlu), ukuran: ukuranFont };
  // Kecilkan pas secukupnya untuk kolom maksimum, dibulatkan ke
  // bawah 0,1 agar tetap satu baris di dalam garis titik.
  const ukuran = Math.max(6, Math.floor(((lebarIsi * flexMaks) / 100 - bantalan) / (em * aman) * 10) / 10);
  return { flex: flexMaks, ukuran };
}

/** Ukuran huruf isi/kepala kolom DESKRIPSI Cetak Bon agar tetap
 *  satu baris, tidak patah (Jamalul 22 Des: sesudah kolom
 *  kembali DESKRIPSI, tulisannya patah karena kolomnya sempit).
 *  Yang sudah muat tetap ukuran dasar; yang kepanjangan
 *  dikecilkan sedikit saja, pas secukupnya dari lebar huruf
 *  nyata + pengaman kecil. Satu patokan
 *  untuk kertas layar (gambar WA ikut kertas) dan PDF (WA
 *  jatuh PDF ikut HTML); lebar kolom tidak diubah. */
function ukuranDeskripsi(teks: string, lebarKolom: number, ukuranDasar: number, bantalan: number): number {
  const bersih = (teks || '').trim();
  if (!bersih) return ukuranDasar;
  let em = 0;
  for (const c of bersih) {
    em += LEBAR_HURUF_YTH[c] ?? (c >= '0' && c <= '9' ? 0.586 : 0.72);
  }
  // Metrik tabelnya ExtraBold, lebih lebar dari Bold kepala
  // dan SemiBold isi kolom ini, jadi pengaman 3% saja cukup
  // dan kecilnya tidak berlebihan.
  const aman = 1.03;
  if (em * aman * ukuranDasar + bantalan <= lebarKolom) return ukuranDasar;
  return Math.max(6, Math.floor((lebarKolom - bantalan) / (em * aman) * 10) / 10);
}

// Bon per siklus dari tab Pembayaran (Jamalul 17 Des 05:48): hanya
// lewat menu Bon Pembayaran, menampilkan transaksi siklus pembayaran
// itu (termasuk yang sudah lunas) agar datanya bisa dilihat/dicetak,
// berbeda dari bon Belum Bayar yang hanya sisa tagihan.
function bonSiklus(data: DataBon, nama: string, payIds: string[], entriId?: string): { rows: BarisNota[]; cicilan: Cicilan[] } {
  const nm = kunciGrup(namaBonDariTampil(nama));
  const payById = new Map(data.pembayaran.map((pp) => [pp.id, pp]));
  const seedIds = [...new Set(payIds)].filter((id) => payById.has(id));
  // Pembayaran siklusnya sudah terhapus: jangan jatuh ke fallback
  // "semua belum lunas" (audit 21 Des) — bon siklus kosong.
  if (!seedIds.length) return { rows: [], cicilan: [] };
  const { alok } = data;
  type Item = { kind: 'P' | 'D'; id: string; hari: string };
  const semua: Item[] = [
    ...data.trx.filter((t) => !isLapak(t) && kunciGrup(t.pengecer) === nm)
      .map((t) => ({ kind: 'P' as const, id: t.id, hari: t.hari || '' })),
    ...data.diluar.filter((x) => kunciGrup(x.nama) === nm)
      .map((x) => ({ kind: 'D' as const, id: x.id, hari: x.hari || '' })),
  ]
    // Kontanan per transaksi: bon siklusnya dibatasi transaksi itu.
    .filter((it) => nm !== 'kontanan' || !entriId || it.id === entriId)
    .sort((a, b) => a.hari.localeCompare(b.hari));
  const alokItem = (it: Item) => (it.kind === 'P' ? alok.trx.get(it.id) : alok.diluar.get(it.id));
  const itemById = new Map(semua.map((it) => [it.id, it]));
  // Baris TU se-grup pelunasan (saldo positif / penyeimbang negatif
  // potongan TU) bukan pembayaran siklus ini: saldo positif yang
  // menutup transaksi berikutnya tidak boleh menyeret transaksi
  // itu masuk bon lunas siklus ini.
  const grupPelunasan = new Set(data.pembayaran.filter((pp) => pp.niat === 'Lunas' && pp.grup_id).map((pp) => pp.grup_id));
  const idSaldoTu = new Set(data.pembayaran
    .filter((pp) => pp.niat === 'TU' && !!pp.grup_id && grupPelunasan.has(pp.grup_id))
    .map((pp) => pp.id));

  // Perluasan siklus BERARAH, bukan graf tak berarah lama: pembayaran
  // Lunas (pelunasan) boleh memperluas ke item target/tersentuhnya,
  // tetapi pembayaran TU yang ditemukan lewat item TIDAK boleh
  // memperluas ke item lain yang disentuhnya — TU bisa lintas
  // siklus (sisa TU menutup transaksi siklus berikut), dan graf
  // lama menyeret siklus berikut masuk bon ini. TU hanya masuk
  // sebagai cicilan sebesar porsi rincian item siklus ini.
  const paySet = new Set<string>(seedIds);
  const payPerluas = new Set<string>(); // pembayaran Lunas penentu item siklus
  const itemIds = new Set<string>();
  const tambahPay = (id: string | null | undefined, perluas = false) => {
    if (!id || !payById.has(id)) return;
    paySet.add(id);
    if (perluas && payById.get(id)?.niat === 'Lunas') payPerluas.add(id);
  };
  const tambahItem = (id: string) => { if (itemById.has(id)) itemIds.add(id); };
  const perluasGrup = () => {
    for (const pp of data.pembayaran) {
      if (!paySet.has(pp.id) || !pp.grup_id) continue;
      for (const x of data.pembayaran) if (x.grup_id === pp.grup_id) tambahPay(x.id, x.niat === 'Lunas');
    }
  };
  perluasGrup();
  // Pelunasan awal tanpa grup_id tetap penentu item siklusnya.
  for (const id of seedIds) tambahPay(id, true);
  const adaLunasSeed = [...paySet].some((id) => payById.get(id)?.niat === 'Lunas');
  if (!adaLunasSeed) {
    // Tombol TU: item yang disentuh TU awal adalah calon siklusnya.
    // Bila sebagian sudah ditutup pelunasan, siklusnya adalah siklus
    // pelunasan PERTAMA (nomor siklus terkecil) di antara item itu;
    // item siklus berikut yang ikut tertutup sisa TU yang sama
    // tidak ikut diseret. Belum ada pelunasan: siklus masih terbuka.
    const disentuhSeed = semua.filter((it) => {
      const a = alokItem(it);
      return !!a && (seedIds.some((id) => (payById.get(id)?.target_ids ?? []).includes(it.id))
        || a.rincian.some((r) => seedIds.includes(r.payId) && !idSaldoTu.has(r.payId))
        || (!!a.lunasPayId && seedIds.includes(a.lunasPayId)));
    });
    const lunasDisentuh = disentuhSeed.filter((it) => alokItem(it)?.lunas && alokItem(it)?.lunasPayId);
    if (lunasDisentuh.length) {
      const nomor = lunasDisentuh.map((it) => alokItem(it)?.siklusNo).filter((n): n is number => n != null);
      const jangkar = nomor.length
        ? lunasDisentuh.filter((it) => alokItem(it)?.siklusNo === Math.min(...nomor))
        : (() => {
          const tglAwal = lunasDisentuh.map((it) => payById.get(alokItem(it)!.lunasPayId!)?.tgl || '').sort()[0];
          return lunasDisentuh.filter((it) => (payById.get(alokItem(it)!.lunasPayId!)?.tgl || '') === tglAwal);
        })();
      for (const it of jangkar) { tambahItem(it.id); tambahPay(alokItem(it)?.lunasPayId, true); }
    } else {
      for (const it of disentuhSeed) tambahItem(it.id);
    }
  }
  let berubah = true;
  while (berubah) {
    const sebelum = paySet.size + payPerluas.size + itemIds.size;
    perluasGrup();
    for (const pp of data.pembayaran) {
      if (!payPerluas.has(pp.id)) continue;
      (pp.target_ids ?? []).forEach(tambahItem);
      // Pelunasan warisan tanpa target: item yang disentuh alokasinya.
      for (const it of semua) {
        const a = alokItem(it);
        if (a && (a.lunasPayId === pp.id || a.rincian.some((r) => r.payId === pp.id && r.jenis === 'Lunas'))) tambahItem(it.id);
      }
    }
    for (const it of semua) {
      if (!itemIds.has(it.id)) continue;
      const a = alokItem(it);
      if (!a) continue;
      tambahPay(a.lunasPayId, true);
      for (const r of a.rincian) {
        if (idSaldoTu.has(r.payId)) continue;
        // TU masuk sebagai cicilan saja, tidak memperluas item.
        tambahPay(r.payId, r.jenis === 'Lunas');
      }
    }
    berubah = paySet.size + payPerluas.size + itemIds.size !== sebelum;
  }
  const adaLunasSiklus = [...paySet].some((id) => payById.get(id)?.niat === 'Lunas');
  // Belum ada pelunasan: siklus masih terbuka, transaksi baru yang
  // belum lunas ikut tampil dan terus nambah (Kontanan tidak:
  // transaksinya berdiri sendiri-sendiri).
  const items = semua.filter((it) => itemIds.has(it.id)
    || (!adaLunasSiklus && nm !== 'kontanan' && !(alokItem(it)?.lunas ?? false)));
  const trxById = new Map(data.trx.map((t) => [t.id, t]));
  const dilById = new Map(data.diluar.map((x) => [x.id, x]));
  const rows: BarisNota[] = [];
  for (const it of items) {
    if (it.kind === 'P') {
      const t = trxById.get(it.id);
      if (t) rows.push({ tgl: it.hari, desk: data.namaBarang.get(it.id) || '', pengambil: namaPengambil(t.pengecer) || undefined, qty: Number(t.qty) || 0, harga: Number(t.harga) || 0, potongan: alok.trx.get(it.id)?.potongan ?? 0, kunciItem: 'P:' + it.id, kunciBaris: 'P:' + it.id, potonganPerBaris: true, lunas: alok.trx.get(it.id)?.lunas ?? false });
    } else {
      const x = dilById.get(it.id);
      if (!x) continue;
      rows.push(...buatBarisDiluar(x, alok.diluar.get(it.id)?.potongan ?? 0, namaPengambil(x.nama), alok.diluar.get(it.id)?.lunas ?? false));
    }
  }
  // Cicilan = uang pembayaran ASLI grup siklus ini (TU/CASH tidak
  // dikurangi potongan — Jamalul 22 Des: TU Bandi 10jt, bukan
  // 9.980.000), porsinya saja bila TU lintas siklus. Satu derivasi
  // bersama cicilanBonDariPembayaran untuk layar/PDF/WA.
  const cicilan = cicilanBonDariPembayaran(rows, data.pembayaran, alok, [...paySet]);
  return { rows, cicilan };
}

/** Kolom ketik Cetak Bon lokal: huruf tampil seketika, derivasi
 *  bon/saran/filter di induk baru jalan 150ms sesudah berhenti
 *  mengetik — ketik nama tidak memindai seluruh data dan tidak
 *  me-render kertas bon tiap huruf. */
function InputTundaBon({ nilai, onUbahTunda, style, placeholder, denganHapus }: {
  nilai: string; onUbahTunda: (v: string) => void; style: any; placeholder: string; denganHapus?: boolean;
}) {
  const [lokal, setLokal] = useState(nilai);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terkirim = useRef(nilai);
  React.useEffect(() => {
    if (nilai !== terkirim.current) {
      terkirim.current = nilai;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(nilai);
    }
  }, [nilai]);
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const kirim = (v: string) => { terkirim.current = v; onUbahTunda(v); };
  return (<>
    <TextInput style={style} value={lokal} placeholder={placeholder} placeholderTextColor="#94a3b8"
      onChangeText={(v) => {
        setLokal(v);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(v); }, 150);
      }} />
    {denganHapus && lokal ? (
      <TouchableOpacity style={s.kepadaX} activeOpacity={0.7} onPress={() => {
        if (timer.current) { clearTimeout(timer.current); timer.current = null; }
        setLokal(''); kirim('');
      }}>
        <Text style={s.kepadaXTeks}>×</Text>
      </TouchableOpacity>
    ) : null}
  </>);
}

/** Panel Buat Bon manual lokal: ketik nama/barang/qty/harga hanya
 *  me-render panel ini, bukan kertas bon besar di belakangnya. */
function PanelBuatBon({ onTutup, onBuat }: {
  onTutup: () => void;
  onBuat: (nama: string, tanggal: string, items: Array<{ deskripsi: string; qty: string; harga: string }>) => void;
}) {
  const [namaLangsung, setNamaLangsung] = useState('');
  const [tanggal, setTanggal] = useState(hariIniISO());
  const [items, setItems] = useState<Array<{ deskripsi: string; qty: string; harga: string }>>([{ deskripsi: '', qty: '', harga: '' }]);
  const inputRefs = useRef(new Map<string, TextInputInstance>());
  const daftarRef = (kunci: string) => (el: TextInputInstance | null) => {
    if (el) inputRefs.current.set(kunci, el); else inputRefs.current.delete(kunci);
  };
  const urutanKolom = ['nama', ...items.flatMap((_, i) => [`desk-${i}`, `qty-${i}`, `harga-${i}`])];
  const enterBerikut = (kunci: string) => {
    const idx = urutanKolom.indexOf(kunci);
    const berikut = urutanKolom[idx + 1];
    if (berikut) inputRefs.current.get(berikut)?.focus();
    else onBuat(namaLangsung, tanggal, items);
  };
  const labelKolom = { fontSize: 11.5, fontWeight: '600' as const, color: '#475569' };
  return (
    <View style={s.panel}>
      <View style={s.cetakHead}>
        <Text style={s.panelTitle}>Buat Bon Pembelian Langsung</Text>
        <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.panelClose}>×</Text></TouchableOpacity>
      </View>
      <Text style={s.label}>Nama Pembeli</Text>
      <TextInput ref={daftarRef('nama')} style={s.input} value={namaLangsung} onChangeText={setNamaLangsung} placeholder="Nama pembeli" placeholderTextColor="#94a3b8" returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => enterBerikut('nama')} autoFocus />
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
        <TouchableOpacity style={s.panelBuat} activeOpacity={0.85} onPress={() => onBuat(namaLangsung, tanggal, items)}>
          <Text style={s.panelBuatText}>Buat Bon</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.notePanel}>Bukti ini hanya untuk dicetak/dikirim. Tidak membuat tagihan atau mengubah status pembayaran.</Text>
    </View>
  );
}

function CetakBon({ route, navigation }: any) {
  const kepadaParam: string | undefined = route?.params?.kepada;
  const entriParam: string | undefined = route?.params?.entriId;
  const siklusParam: string[] | undefined = route?.params?.siklusPayIds;
  const [kepada, setKepada] = useState('');
  const [kontananId, setKontananId] = useState<string | undefined>(undefined);
  const [siklusPayIds, setSiklusPayIds] = useState<string[] | undefined>(undefined);
  const [data, setData] = useState<DataBon | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  // Mode 'langsung' web: baris hasil panel Buat Bon (menimpa baris tagihan).
  const [manual, setManual] = useState<BarisNota[] | null>(null);
  // Kunci baris yang dikeluarkan dari bon (editor Transaksi web).
  // Berbasis identitas baris, bukan indeks: sesudah data segar
  // urutan bisa bergeser dan indeks lama menghilangkan baris lain.
  const [keluar, setKeluar] = useState<string[]>([]);
  const [tukarOpen, setTukarOpen] = useState(false);
  // Pilihan tukar hanya menyimpan id: nama/qty/modal/tanggalnya
  // selalu diturunkan segar dari data terakhir, bukan snapshot saat
  // diketuk yang bisa basi sesudah data berubah/dimuat ulang.
  const [tukarIds, setTukarIds] = useState<string[]>([]);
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
    if (kepadaParam) { setKepada(kepadaParam); setKontananId(entriParam); setSiklusPayIds(siklusParam); setManual(null); setKeluar([]); setTukarIds([]); setTukarOpen(false); setTukarCari(''); }
    if (kepadaParam || entriParam || siklusParam) navigation?.setParams?.({ kepada: undefined, entriId: undefined, siklusPayIds: undefined, nonce: undefined });
  }, [kepadaParam, entriParam, siklusParam, route?.params?.nonce]);

  const auto = useMemo(() => (data ? notaAktifBon(data, kepada, kontananId) : null), [data, kepada, kontananId]);
  const siklus = useMemo(
    () => (data && siklusPayIds?.length ? bonSiklus(data, kepada, siklusPayIds, kontananId) : null),
    [data, kepada, siklusPayIds, kontananId],
  );
  // Label Yth di kertas/PDF selalu nama bos: ketikan manual
  // "Klowor (Hj. Nani)" bonnya atas Hj. Nani (baris tagihan tetap
  // bertanda pengambilnya), sama seperti memilih dari saran.
  const kepadaLabel = namaInduk(kepada.trim());
  // Lebar isi kertas nyata: jendela - padding layar 10x2 -
  // padding kertas 18x2, agar nama panjang muat tanpa
  // melewati garis titik di lebar HP apa pun.
  const lebarJendela = useWindowDimensions().width;
  const { flex: ythFlex, ukuran: ythUkuran } = tataYth(kepadaLabel, Math.max(240, lebarJendela - 56));
  // Kepala kolom DESK (singkatan DESKRIPSI, Jamalul 22 Des)
  // supaya kolomnya tidak lebar: kembali flex 16,5 seperti
  // semula, QTY 15,8, TOTAL dan Yth tidak digeser. Kepala
  // (dasar 12, bantalan 1+1) dan isi (dasar 13,5, bantalan
  // kiri 5 + kanan 3) yang kepanjangan dikecilkan sedikit
  // saja agar satu baris. Tinggi baris semua sel sama
  // (lineHeight di thCell/tdCell) supaya teksnya sejajar rapi
  // dengan kolom lain, bukan cuma satu baris.
  const lebarKolomDesk = Math.max(240, lebarJendela - 56) * 0.165;
  // Kolom label kaki (HARGA, flex 19,5) untuk ukuran tulisan
  // TF/TU: diperbesar sedikit, dihitung pas lebar kolomnya
  // agar tetap satu baris, tidak patah/terpotong, dan rapi.
  const lebarKolomLabelKaki = Math.max(240, lebarJendela - 56) * 0.195;
  const ukuranKepalaDesk = ukuranDeskripsi('DESK', lebarKolomDesk, 12, 2);
  const rowsMentah: BarisNota[] = manual ?? siklus?.rows ?? (auto && !auto.allLunas ? auto.rows : []);
  const kunciBarisDari = (r: BarisNota, i: number) => r.kunciBaris ?? `manual:${i}:${r.tgl}:${r.desk}`;
  const rowsTampil = rowsMentah.filter((r, i) => !keluar.includes(kunciBarisDari(r, i)));
  // Pangkas kunci keluar yang barisnya sudah hilang dari data segar,
  // agar kunci basi tidak mengeluarkan baris lain di kemudian hari.
  const kunciRowsTeks = rowsMentah.map((r, i) => kunciBarisDari(r, i)).join('\u0000');
  React.useEffect(() => {
    if (!data) return;
    const valid = new Set(kunciRowsTeks ? kunciRowsTeks.split('\u0000') : []);
    setKeluar((arr) => {
      const saring = arr.filter((k) => valid.has(k));
      return saring.length === arr.length ? arr : saring;
    });
  }, [data, kunciRowsTeks]);
  const tukarTerpilih = tukarIds
    .map((id) => (data?.barangPengirim ?? []).find((b) => b.id === id && kunciGrup(b.pengirim) === kunciGrup(kepada)))
    .filter((b): b is NonNullable<typeof b> => !!b);
  const tukarValidTeks = tukarTerpilih.map((b) => b.id).join('\u0000');
  React.useEffect(() => {
    if (!data) return;
    const valid = new Set(tukarValidTeks ? tukarValidTeks.split('\u0000') : []);
    setTukarIds((arr) => {
      const saring = arr.filter((id) => valid.has(id));
      return saring.length === arr.length ? arr : saring;
    });
  }, [data, kepada, tukarValidTeks]);
  const tukarBaris: BarisTukar[] = tukarTerpilih
    .map((b) => ({ desk: b.nama, qty: b.qty, harga: Math.round(b.modal), hari: b.hari }))
    .filter((r) => r.qty > 0 && r.harga > 0);
  // Baris dikeluarkan lewat editor Transaksi: TU/cash di kaki bon
  // harus porsi baris yang TAMPIL saja (pola notaBayar web), bukan
  // pembayaran siklus penuh — kalau tidak, JUMLAH sebagian bertemu
  // LUNAS/POTONGAN siklus penuh dan angkanya tidak ketemu.
  const cicilanTampil: Cicilan[] = manual || !data
    ? []
    : keluar.length
      ? cicilanDariBarisTampil(rowsMentah, rowsTampil, data.alok, data.pembayaran)
      : siklus?.cicilan ?? auto?.cicilan ?? [];
  // Editor mengosongkan semua baris: tukar tidak tampil sendirian
  // sebagai SISA minus tanpa tagihan.
  const tukarTampil = rowsTampil.length ? tukarBaris : [];
  const footer = kakiBon(rowsTampil, cicilanTampil, tukarTampil);
  // Potongan baris diskalakan ke POTONGAN kaki sebenarnya: data
  // dobel potongan ala Bandi kakinya tanpa POTONGAN (uang dibayar
  // penuh), jadi barisnya tanpa jumlah bayar kedua yang
  // jumlahnya melawan LUNAS.
  const potKaki = potonganTampilKaki(rowsTampil, cicilanTampil, tukarTampil);
  const potBarisTotal = rowsTampil.reduce((a, r) => a + (r.potongan || 0), 0);
  const potEfektif = (r: BarisNota) => potKaki === null || potBarisTotal <= 0
    ? (r.potongan || 0)
    : Math.round((r.potongan || 0) * Math.min(1, potKaki / potBarisTotal));
  // Baris kertas: tanggal hanya tampil pada baris pertama tanggal yang
  // sama (tglTampil web).
  const barisKertasTagihan = rowsTampil.map((r, i) => ({
    // Tanggal kolom pertama DD/MM/YY — pakai tahun lagi (perintah
    // Jamalul 9 Des 20:39, membatalkan penyingkatan DD/MM 18:58;
    // kolom TGL diperlebar sedikit agar muat).
    tgl: i === 0 || rowsTampil[i - 1].tgl !== r.tgl ? (r.tgl.length >= 10 ? `${r.tgl.slice(8, 10)}/${r.tgl.slice(5, 7)}/${r.tgl.slice(2, 4)}` : formatTanggal(r.tgl)) : '',
    // Tanpa nama barang, nama anak buah jadi DESK-nya sendiri
    // (tidak ada barang untuk ditumpangi baris kecil).
    desk: r.desk || r.pengambil || '',
    pengambil: r.desk ? r.pengambil : undefined,
    qty: r.qty ? formatAngka(r.qty) : '',
    harga: r.harga ? formatAngka(r.harga) : '',
    total: totalBarisNota(r) ? formatAngka(totalBarisNota(r)) : '',
    bayar: potEfektif(r) > 0 ? hargaBayarPangkat(r) : undefined,
    totalBayar: jumlahBayarBaris({ ...r, potongan: potEfektif(r) }, rowsTampil.length) !== undefined
      ? formatAngka(jumlahBayarBaris({ ...r, potongan: potEfektif(r) }, rowsTampil.length)!) : undefined,
  }));
  const barisKertas = barisKertasTagihan;

  // Saran nama dari daftar tagihan (datalist web): hanya nama yang masih
  // punya tagihan, disaring dari ketikan, hilang bila sudah sama persis.
  const saranNama = useMemo(() => {
    if (!data || !kepada.trim()) return [];
    const k = kunciNama(kepada);
    // Satu chip per bon: "Klowor (Hj. Nani)" dan "Tibi (Hj. Nani)"
    // tampil nama lengkapnya, tetapi Yth yang terisi nama bosnya
    // (audit 21 Des: Yth anak buah membuat tombol tukar hilang).
    const perBon = new Map<string, { bos: string; label: string[] }>();
    for (const e of data.entri) {
      const g = kunciGrup(e.nama);
      if (!perBon.has(g)) perBon.set(g, { bos: namaInduk(e.nama), label: [] });
      const ent = perBon.get(g)!;
      if (!ent.label.includes(e.nama)) ent.label.push(e.nama);
    }
    return [...perBon.values()]
      .filter((v) => v.label.some((n) => kunciNama(n).includes(k)) && kunciNama(v.bos) !== k)
      .slice(0, 8)
      .map((v) => ({ bos: v.bos, label: gabungNama(v.label) }));
  }, [data, kepada]);

  const buatBonLangsung = (namaLangsung: string, tanggal: string, items: Array<{ deskripsi: string; qty: string; harga: string }>) => {
    const nama = namaLangsung.trim();
    const valid = items.filter((r) => r.deskripsi.trim() && (keDesimal(r.qty) > 0 || (Number(r.harga) || 0) > 0));
    if (!nama || valid.length === 0) { Alert.alert('Buat Bon', 'Isi nama pembeli dan minimal satu barang.'); return; }
    setManual(valid.map((r, i) => {
      const qty = keDesimal(r.qty);
      const harga = Number(r.harga) || 0;
      // Harga diisi tanpa qty = nominal langsung; dulu totalnya 0
      // dan barisnya hilang dari kertas (audit 21 Des).
      return qty > 0
        ? { tgl: tanggal, desk: r.deskripsi.trim(), qty, harga, potongan: 0, kunciBaris: `manual:${i}` }
        : { tgl: tanggal, desk: r.deskripsi.trim(), qty: null, harga: null, nominal: harga, potongan: 0, kunciBaris: `manual:${i}` };
    }));
    setKepada(nama);
    setKeluar([]);
    // Bon manual tidak mewarisi tukar barang nama sebelumnya.
    setTukarIds([]); setTukarOpen(false); setTukarCari('');
    setSiklusPayIds(undefined); setKontananId(undefined);
    setPanelOpen(false);
  };

  const buatPdf = async (): Promise<string | null> => {
    if (!kepadaLabel || rowsTampil.length === 0) { Alert.alert('Cetak Bon', 'Isi nama pembeli dulu sampai baris bonnya muncul.'); return null; }
    const html = bonHtml(kepadaLabel, barisKertas, footer, await muatGambarBon());
    const { uri } = await Print.printToFileAsync({ html, width: 298, height: 420 });
    return uri;
  };
  // Tombol WA melayang persis web (kirimBonGambar): bon difoto jadi
  // GAMBAR PNG lalu dibagikan (permintaan Jamalul 9 Des 14:51: harus
  // berupa gambar, bukan PDF). Modul view-shot dideteksi dulu; bila
  // tidak tersedia di perangkat, jatuh ke berbagi PDF agar tombolnya
  // tetap berfungsi.
  const kertasRef = useRef<ViewInstance>(null);
  const kirimWA = async () => {
    const batal = (e: unknown) => /abort|cancel|dismiss/i.test(e instanceof Error ? e.message : String(e ?? ''));
    const gagal = () => Alert.alert('Kirim Bon', 'Gagal membagikan bon. Coba lagi.');
    // Error capture dan batal/gagal share dipisah: hanya capture
    // yang gagal yang jatuh ke PDF. Pengguna membatalkan share
    // gambar tidak boleh tiba-tiba disodori share PDF, dan share
    // yang gagal diberi pesan, bukan diam/diulang sebagai PDF.
    let uriGambar: string | null = null;
    try {
      if (!(NativeModules as unknown as Record<string, unknown>).RNViewShot) throw new Error('view-shot tidak tersedia');
      uriGambar = await captureRef(kertasRef, { format: 'png', quality: 1, result: 'tmpfile' });
    } catch {
      uriGambar = null;
    }
    if (uriGambar) {
      try {
        await Sharing.shareAsync(uriGambar, { mimeType: 'image/png', dialogTitle: 'Kirim bon ke WhatsApp' });
      } catch (e) {
        if (!batal(e)) gagal();
      }
      return;
    }
    try {
      const uri = await buatPdf();
      if (uri) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Kirim bon ke WhatsApp' });
    } catch (e) {
      if (!batal(e)) gagal();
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
              <InputTundaBon nilai={kepada} style={s.kepadaInput} placeholder="Ketik nama pembeli" denganHapus
                onUbahTunda={(t) => { setKepada(t); setKontananId(undefined); setManual(null); setKeluar([]); setTukarIds([]); setTukarOpen(false); setTukarCari(''); setSiklusPayIds(undefined); }} />
            </View>
            {saranNama.length > 0 ? (
              <View style={s.saranRow}>
                {saranNama.map((n) => (
                  <TouchableOpacity key={n.bos} style={s.saranChip} activeOpacity={0.8} onPress={() => { setKepada(n.bos); setKontananId(undefined); setManual(null); setKeluar([]); setTukarIds([]); setTukarOpen(false); setTukarCari(''); setSiklusPayIds(undefined); }}>
                    <Text style={s.saranChipT}>{n.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
            <Text style={s.noteTop}>Tagihan belum lunas muncul otomatis. Untuk pembelian langsung, gunakan tombol Buat Bon.</Text>
            {siklusPayIds?.length && siklus && siklus.rows.length === 0 ? (
              <View style={s.lunasBox}><Text style={s.lunasText}>Pembayaran siklus ini sudah tidak ada.</Text></View>
            ) : null}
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
                      <NilaiBelumBayar total={e.total} sisa={e.sisa} tu={e.tu} />
                    </TouchableOpacity>
                  ))}
              </View>
            ) : null}

            {kepada.trim() && (data?.barangPengirim ?? []).some((b) => kunciGrup(b.pengirim) === kunciGrup(kepada)) ? (
              <TouchableOpacity style={[s.addBtn, { marginTop: 10, alignSelf: 'flex-start' }]} activeOpacity={0.85} onPress={() => setTukarOpen((o) => !o)}>
                <Text style={s.addText}>{tukarOpen ? 'Tutup Tukar Barang' : '+ Tukar Barang'}</Text>
              </TouchableOpacity>
            ) : null}
            {tukarTerpilih.length ? (
              <View style={s.panel}>
                <Text style={s.panelTitle}>Centengan terpilih</Text>
                <View style={[s.editorGrid, { marginTop: 8 }]}>
                  {tukarTerpilih.map((b) => (
                    <TouchableOpacity key={b.id} style={s.editorChip} activeOpacity={0.8}
                      onPress={() => setTukarIds((arr) => arr.filter((id) => id !== b.id))}>
                      <Text style={s.editorChipTeks} numberOfLines={1}>
                        {b.qty > 0 && b.modal > 0
                          ? `${formatTanggal(b.hari)} · ${b.nama} · ${formatRupiah(Math.round(b.qty * b.modal))}`
                          : `${formatTanggal(b.hari)} · ${b.nama} · modal kosong`}
                      </Text>
                      <Text style={[s.editorChipMark, { color: '#e11d48' }]}>×</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}
            {tukarOpen ? (
              <View style={s.panel}>
                <Text style={s.panelTitle}>Pilih Centengan {namaInduk(kepada.trim())}</Text>
                <Text style={s.notePanel}>Ketuk untuk memilih.</Text>
                <InputTundaBon nilai={tukarCari} onUbahTunda={setTukarCari}
                  style={[s.input, { marginTop: 8 }]} placeholder="Cari barang / tanggal..." />
                <View style={[s.editorGrid, { marginTop: 10 }]}>
                  {(() => {
                    const q = kunciNama(tukarCari);
                    const cocok = (data?.barangPengirim ?? [])
                      .filter((b) => kunciGrup(b.pengirim) === kunciGrup(kepada))
                      .filter((b) => !q || kunciNama(b.nama).includes(q) || kunciNama(formatTanggal(b.hari)).includes(q) || b.hari.includes(tukarCari.trim()));
                    return (<>
                      {cocok.slice(0, 30).map((b) => {
                        const sudah = tukarIds.includes(b.id);
                        const bisa = b.qty > 0 && b.modal > 0;
                        return (
                          <TouchableOpacity key={b.id} disabled={!bisa && !sudah} style={[s.editorChip, sudah ? null : s.editorChipOut, !bisa && !sudah ? { opacity: 0.45 } : null]} activeOpacity={0.8}
                            onPress={() => setTukarIds((arr) => sudah
                              ? arr.filter((id) => id !== b.id)
                              : [...arr, b.id])}>
                            <Text style={[s.editorChipTeks, sudah ? null : s.editorChipTeksOut]} numberOfLines={1}>
                              {bisa
                                ? `${formatTanggal(b.hari)}${b.label.match(/\((I|II|III|IV|V)\)$/) ? ` (${b.label.match(/\((I|II|III|IV|V)\)$/)![1]})` : ''} · ${b.nama} · ${formatRupiah(Math.round(b.qty * b.modal))}`
                                : `${formatTanggal(b.hari)}${b.label.match(/\((I|II|III|IV|V)\)$/) ? ` (${b.label.match(/\((I|II|III|IV|V)\)$/)![1]})` : ''} · ${b.nama} · modal kosong`}
                            </Text>
                            <Text style={[s.editorChipMark, { color: sudah ? '#047857' : '#059669' }]}>{sudah ? '✓' : '+'}</Text>
                          </TouchableOpacity>
                        );
                      })}
                      {cocok.length > 30 ? <Text style={s.notePanel}>Menampilkan 30 dari {cocok.length} — cari untuk mempersempit.</Text> : null}
                      {cocok.length === 0 ? <Text style={s.notePanel}>Tidak ada centengan yang cocok.</Text> : null}
                    </>);
                  })()}
                </View>
                <Text style={s.notePanel}>Hanya tampilan bon, pembayaran dicatat manual.</Text>
              </View>
            ) : null}

            {panelOpen ? (
              <PanelBuatBon onTutup={() => setPanelOpen(false)} onBuat={buatBonLangsung} />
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
                  const kb = kunciBarisDari(r, i);
                  const out = keluar.includes(kb);
                  return (
                    <TouchableOpacity key={kb} style={[s.editorChip, out ? s.editorChipOut : null]} activeOpacity={0.8}
                      onPress={() => setKeluar((arr) => (out ? arr.filter((x) => x !== kb) : [...arr, kb]))}>
                      <Text style={[s.editorChipTeks, out ? s.editorChipTeksOut : null]} numberOfLines={1}>
                        {`${formatTanggal(r.tgl)} · ${r.pengambil ? r.pengambil + ' · ' : ''}${r.desk || '-'} · ${formatRupiah(totalBarisNota(r))}`}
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
              <Text style={[s.ythLabel, { flex: 100 - ythFlex, textAlign: 'right', paddingRight: 4 }]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>Kepada Yth :</Text>
              <View style={{ flex: ythFlex, borderBottomWidth: 1, borderBottomColor: theme.colors.navy, borderStyle: 'dotted', paddingBottom: 2, overflow: 'hidden' }}>
                {/* Ukuran nama dasar 15,5 (s.ythNama) dan garis
                    titiknya tetap sampai ujung kanan seperti
                    semula (tataYth), nama tidak melewati garis
                    titiknya. Nama pendek mulai di kolom TOTAL,
                    nama panjang labelnya bergeser ke kiri
                    secukupnya; yang masih kepanjangan dikecilkan
                    sedikit saja pas secukupnya agar tetap satu
                    baris, tidak patah. adjustsFontSizeToFit tidak
                    dipakai karena di Android bisa menyusut
                    berlebihan/hilang. */}
                <Text style={[s.ythNama, { fontSize: ythUkuran, paddingLeft: 3, paddingRight: 2 }]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{kepadaLabel || ''}</Text>
              </View>
            </View>
            <View style={s.tabel}>
              <View style={[s.tr, s.trHead]}>
                <Text style={[s.thCell, { flex: 16.5 }]}>TGL</Text>
                <Text style={[s.thCell, { flex: 16.5, fontSize: ukuranKepalaDesk, paddingHorizontal: 1 }]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>DESK</Text>
                <Text style={[s.thCell, { flex: 15.8 }]}>QTY</Text>
                <Text style={[s.thCell, { flex: 19.5 }]}>HARGA</Text>
                <Text style={[s.thCell, { flex: 31.7 }]}>TOTAL HARGA</Text>
                {[16.5, 33, 48.8, 68.3].map((p) => (
                  <View key={'gh' + p} pointerEvents="none" style={[s.garisVHead, { left: `${p}%` as any }]} />
                ))}
                <View pointerEvents="none" style={[s.garisVHead, { right: 0 }]} />
              </View>
              {barisKertas.map((r, i) => {
                // Isi selain tanggal ukuran dasarnya sama isi
                // DESK layar (13,5 SemiBold), tetapi pengecilan
                // HANYA kolom DESK yang kepanjangan (Jamalul
                // 24 Des: 'Ori (petik)' membuat QTY/HARGA/TOTAL
                // sebaris ikut kecil). Kolom angka tetap 13,5
                // sama baris lain, skala font HP tetap dikunci,
                // pangkat harga bayar tetap kecil.
                const fsDesk = ukuranDeskripsi(r.desk, lebarKolomDesk, 13.5, 8);
                const fsIsi = 13.5;
                // Pilihan C Jamalul 25 Des: nama anak buah kecil
                // abu di ATAS barang, hanya nama kecil itu yang
                // mengecil bila panjang; barang/angka tetap
                // normal dan angka digeser turun setinggi baris
                // nama kecil (12) agar sejajar baris barang.
                // Tanpa anak buah baris persis seperti semula.
                const fsAmbil = r.pengambil ? ukuranDeskripsi(r.pengambil, lebarKolomDesk, 10.5, 8) : 10.5;
                const geserIsi = r.pengambil ? 12 : 0;
                return (
                <View key={i} style={s.tr}>
                  <Text style={[s.tdCell, { flex: 16.5, textAlign: 'center', fontSize: 11.5, paddingTop: 5 + geserIsi }]} numberOfLines={1}>{r.tgl}</Text>
                  {r.pengambil ? (
                  <View style={[s.tdCell, { flex: 16.5, paddingLeft: 5, paddingRight: 3 }]}>
                    <Text style={{ fontSize: fsAmbil, lineHeight: 12, color: '#64748b', fontFamily: theme.font.sansSemi }} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{r.pengambil}</Text>
                    <Text style={{ fontSize: fsDesk, lineHeight: 16, color: '#1e293b', fontFamily: theme.font.sansSemi, fontVariant: ['tabular-nums'] }} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{r.desk}</Text>
                  </View>
                  ) : (
                  <Text style={[s.tdCell, { flex: 16.5, paddingLeft: 5, paddingRight: 3, fontSize: fsDesk }]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{r.desk}</Text>
                  )}
                  <Text style={[s.tdCell, { flex: 15.8, textAlign: 'center', fontSize: fsIsi, paddingTop: 5 + geserIsi }]} numberOfLines={1} allowFontScaling={false}>{r.qty}</Text>
                  {/* TOTAL HARGA ada Disc = dua nominal bertumpuk
                      (asli di atas, bayar di bawah): HARGA dibuat
                      di tengah atas-bawahnya (Jamalul 22 Des),
                      digeser setengah tinggi baris (8 dari
                      lineHeight 16) agar pusatnya sejajar batas
                      kedua nominal; pangkat ikut geser sama agar
                      tetap pangkat. Tanpa Disc tidak digeser. */}
                  <View style={[s.tdCell, { flex: 19.5, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start' }]}><Text style={{ fontSize: fsIsi, lineHeight: 16, color: '#0b2f5b', fontFamily: theme.font.sansSemi, fontVariant: ['tabular-nums'], marginTop: geserIsi + (r.totalBayar !== undefined ? 8 : 0) }} allowFontScaling={false}>{r.harga}</Text>{r.bayar ? <Text style={{ fontSize: 10, color: '#047857', fontFamily: theme.font.sansSemi, lineHeight: 12, marginLeft: 2, marginTop: geserIsi + (r.totalBayar !== undefined ? 9 : 1) }} allowFontScaling={false}>{r.bayar}</Text> : null}</View>
                  <View style={[s.tdCell, i === barisKertas.length - 1 && footer[0]?.tebal ? { borderBottomWidth: 2.5, borderBottomColor: '#333333' } : null, { flex: 31.7, alignItems: 'flex-end', paddingRight: 10, paddingTop: 5 + geserIsi }]}>
                    {/* TOTAL HARGA warna sama saja walau ada Disc
                        (Jamalul 22 Des); yang hijau hanya jumlah
                        bayar di bawahnya dan miring (Jamalul
                        22 Des). */}
                    <Text style={{ fontSize: fsIsi, lineHeight: 16, color: '#1e293b', fontFamily: theme.font.sansSemi, fontVariant: ['tabular-nums'] }} numberOfLines={1} allowFontScaling={false}>{r.total}</Text>
                    {/* Spasi ekor (NBSP, tidak terpangkas layout): miring Android memotong glyph
                        terakhir di batas advance-nya walau ada
                        padding (screenshot Jamalul 22 Des);
                        spasi memberi ruang miring, margin negatif
                        mengembalikan nominal sejajar total di
                        atasnya. */ }
                    {r.totalBayar !== undefined ? <Text style={{ fontSize: fsIsi, lineHeight: 16, color: '#047857', fontFamily: theme.font.sansSemi, fontStyle: 'italic', fontVariant: ['tabular-nums'], paddingRight: 4, marginRight: -8 }} numberOfLines={1} allowFontScaling={false}>{r.totalBayar + '\u00A0'}</Text> : null}
                  </View>
                </View>
                );
              })}
              {footer.map((f, i) => {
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
                // Ukuran JUMLAH, cicilan TU, dan SISA disamakan
                // sekalian dengan isi DESK layar (13,5), hanya
                // ukurannya: ketebalannya tetap seperti semula
                // (JUMLAH/SISA dan nominal cicilan tetap
                // sansBlack, label cicilan tetap SemiBold), dan
                // label tanggal cicilan tetap kecil seperti
                // semula. Teks LUNAS dan nominalnya dibuat
                // tebal sansBlack senada JUMLAH (Jamalul
                // 22 Des); tanggal TU/TF dikecilkan sedikit
                // lagi, termasuk di bawah kata LUNAS.
                const discKaki = f.l === 'Disc•';
                const cicilanKaki = f.kecil && !discKaki;
                const lunasKaki = f.l === 'LUNAS';
                const tetapKaki = f.l === 'JUMLAH' || f.l === 'SISA' || cicilanKaki;
                const fsV = 13.5;
                // Tulisan TF/TU dikecilkan sedikit lagi
                // (Jamalul 22 Des): dasar 10,5, dihitung dari
                // lebar huruf
                // nyata pas kolom HARGA (bantalan kanan 2,
                // padding kiri label cicilan dibuang) agar
                // tetap satu baris dan rapi di lebar HP apa
                // pun, dan mengecil pas secukupnya di HP
                // sempit daripada terpotong. Hanya tulisan TF/TU
                // yang diubah: tanggal saja (Lunas Cash)
                // tetap 11,5 dan TUKAR tetap 9,5 seperti
                // semula.
                const fsL = cicilanKaki
                  ? (f.l.startsWith('TF-') || f.l.startsWith('TU-')
                    ? ukuranDeskripsi(f.l, lebarKolomLabelKaki, 10.5, 2)
                    : f.l.length <= 9 ? 11.5 : 9.5)
                  : 13.5;
                if (f.baris) {
                const fsDeskTukar = ukuranDeskripsi(f.baris.desk, lebarKolomDesk, 13.5, 8);
                const fsIsiTukar = 13.5;
                return (
                <View key={'f' + i} style={[s.tr, { backgroundColor: '#ecfdf5' }]}>
                  <Text style={[s.tdCell, { flex: 16.5, textAlign: 'center', fontSize: 11.5, color: f.warna }]} numberOfLines={1}>{f.baris.tgl}</Text>
                  <Text style={[s.tdCell, { flex: 16.5, paddingLeft: 5, paddingRight: 3, color: f.warna, fontSize: fsDeskTukar }]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{f.baris.desk}</Text>
                  <Text style={[s.tdCell, { flex: 15.8, textAlign: 'center', color: f.warna, fontSize: fsIsiTukar }]} numberOfLines={1} allowFontScaling={false}>{f.baris.qty}</Text>
                  <Text style={[s.tdCell, { flex: 19.5, textAlign: 'center', color: f.warna, fontSize: fsIsiTukar }]} numberOfLines={1} allowFontScaling={false}>{f.baris.harga}</Text>
                  <Text style={[s.tdCell, { flex: 31.7, textAlign: 'right', paddingRight: 10, color: f.warna, fontSize: fsIsiTukar }]} numberOfLines={1} allowFontScaling={false}>{f.baris.total}</Text>
                </View>
                );
                }
                return (
                <React.Fragment key={'f' + i}>
                <View style={s.tr}>
                  <Text style={[s.tdCell, { flex: 16.5 }]}>{''}</Text>
                  <Text style={[s.tdCell, { flex: 16.5 }]}>{''}</Text>
                  <Text style={[s.tdCell, { flex: 15.8 }]}>{''}</Text>
                  {f.tglDiBawahLabel ? (
                  <View style={[s.tdCell, { flex: 19.5, alignItems: 'flex-end', paddingRight: 9 }]}>
                    <Text style={[s.footLabel, { color: f.warna, fontSize: fsL }, tetapKaki || lunasKaki ? { lineHeight: 16, fontVariant: ['tabular-nums'] } : { fontFamily: theme.font.sansSemi, lineHeight: 16, fontVariant: ['tabular-nums'] }]} numberOfLines={1} allowFontScaling={tetapKaki && !lunasKaki ? undefined : false}>{f.l}</Text>
                    {/* Tanggal di bawah kata LUNAS saja: font standar
                        kecil, warna hitam (Jamalul 22 Des). */}
                    <Text style={{ fontFamily: theme.font.sansSemi, fontSize: 10.5, color: '#000000', fontVariant: ['tabular-nums'] }} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{f.tglDiBawahLabel}</Text>
                  </View>
                  ) : (
                  <Text style={[s.tdCell, s.footLabel, f.warna ? { color: f.warna } : f.red ? { color: '#be123c' } : null, (!tetapKaki && !lunasKaki) || f.kecil ? { fontFamily: theme.font.sansSemi } : null, { fontSize: fsL, flex: 19.5 }, cicilanKaki ? { paddingLeft: 0, paddingRight: 2 } : null, discKaki ? { fontStyle: 'italic', paddingRight: 3 } : null, lunasKaki ? { paddingRight: 9 } : null]} numberOfLines={1} ellipsizeMode="clip" allowFontScaling={false}>{discKaki ? f.l + '\u00A0' : f.l}</Text>
                  )}
                  {f.lingkaran ? (
                  /* Lingkaran dirapatkan (screenshot Jamalul
                     22 Des): sebelumnya menjulur jauh keluar
                     samping kanan tabel. Nominal kini sejajar
                     nominal kaki lain (12 dari garis kanan),
                     lingkaran hanya sedikit melewati garis. */
                  <View style={[s.tdCell, { flex: 31.7, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 6 }]}>
                    <View style={{ position: 'relative', paddingHorizontal: 6, paddingVertical: 4 }}>
                      <Image source={CORETAN} style={{ position: 'absolute', left: -9, right: -9, top: -12, bottom: -12, width: undefined, height: undefined }} resizeMode="stretch" />
                      <Text style={[s.footVal, { color: '#047857', fontSize: fsV }, tetapKaki || lunasKaki ? { lineHeight: 16 } : { fontFamily: theme.font.sansSemi, lineHeight: 16 }]} numberOfLines={1} allowFontScaling={tetapKaki && !lunasKaki ? undefined : false}>{f.v}</Text>
                    </View>
                  </View>
                  ) : (
                  <Text style={[s.tdCell, s.footVal, f.warna ? { color: f.warna } : f.red ? { color: '#be123c' } : null, tetapKaki || lunasKaki ? null : { fontFamily: theme.font.sansSemi }, next?.tebal ? { borderBottomWidth: 2.5, borderBottomColor: '#333333' } : null, { fontSize: fsV, flex: 31.7, textAlign: 'right', paddingRight: discKaki ? 6 : 10 }, discKaki ? { fontStyle: 'italic' } : null]} numberOfLines={1} allowFontScaling={false}>{discKaki ? f.v + '\u00A0' : f.v}</Text>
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
            {footer.some((f) => f.l === 'LUNAS') ? (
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
      {data && kepadaLabel && rowsTampil.length > 0 ? (
        <TouchableOpacity style={s.waBtn} activeOpacity={0.85} onPress={kirimWA} accessibilityLabel="Kirim bon ke WhatsApp">
          <PhIcon name="whatsapp-logo" size={29} color="#fff" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export default function BonScreen({ route, navigation }: any) {
  // Rute "Bon" = daftar tagihan web (view 'bon'); rute "CetakBon" (mode
  // cetak, tersembunyi dari menu floating) = view 'cetak'.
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
  segMode: { flexDirection: 'row', backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.control, padding: 2, ...theme.shadowCard },
  segModeBtn: { width: 52, height: 38, borderRadius: theme.radius.buttonSm, alignItems: 'center', justifyContent: 'center' },
  segModeBtnOn: { backgroundColor: '#334155' },
  toolBtn: { width: 42, height: 42, borderRadius: theme.radius.control, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', alignItems: 'center', justifyContent: 'center', ...theme.shadowCard },
  cariBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.control, height: 42, paddingHorizontal: 9, ...theme.shadowCard },
  cariInput: { flex: 1, fontSize: 12.5, color: '#1e293b', paddingVertical: 0 },
  btnBaris: { flexDirection: 'row', gap: 6, marginTop: 5 },
  grupCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', marginBottom: 10, overflow: 'hidden', ...theme.shadowCard },
  grupHead: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: 'rgba(248,250,252,0.85)', paddingHorizontal: 15, paddingVertical: 11 },
  panah: { fontSize: 13, color: '#64748b' },
  grupJudulRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  grupJudul: { fontSize: 16, fontWeight: '800', color: '#0b2f5b', flexShrink: 1 },
  grupSub: { fontSize: 13, color: '#64748b', marginTop: 1 },
  grupTotal: { fontFamily: theme.font.sansBlack, fontSize: 17, fontVariant: ['tabular-nums'] },
  grupFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'rgba(248,250,252,0.7)', paddingHorizontal: 15, paddingVertical: 9 },
  grupFooterLabel: { fontSize: 13.5, fontWeight: '700', color: '#64748b' },
  grupFooterVal: { fontFamily: theme.font.sansBlack, fontSize: 14.5, fontVariant: ['tabular-nums'] },
  itemRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 15, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.06)' },
  itemNamaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  itemNama: { fontSize: 15.5, fontWeight: '700', color: '#0f172a' },
  katBadge: { fontSize: 11.5, fontWeight: '700', backgroundColor: '#f5f5f4', color: '#44403c', borderRadius: theme.radius.micro, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  tuBadge: { fontSize: 11.5, fontWeight: '700', backgroundColor: '#ffedd5', color: '#9a3412', borderRadius: theme.radius.micro, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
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
  itemPotongan: { fontSize: 12.5, color: '#be123c', marginTop: 2, fontFamily: 'OpenSans_600SemiBold', fontStyle: 'italic' },
  tertutupTuTeks: { fontSize: 12, fontWeight: '700', color: '#9a3412', marginTop: 1 },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  cetakBtn: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.sm, paddingHorizontal: 11, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 6 },
  // Tombol Cetak di samping nominal total: teks di bawah ikon (perintah
  // Jamalul 22 Des 2026), radius sebanding ukurannya (control).
  cetakTotalBtn: { flexDirection: 'column', justifyContent: 'center', gap: 2, borderRadius: theme.radius.control, paddingHorizontal: 14, paddingVertical: 8 },
  cetakBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  // Floating hanya ikon, lingkaran seperti tombol WA, di atas tab bar
  // melayang (bottom 100) agar tidak tertutup.
  cetakFloatBtn: { position: 'absolute', right: 16, bottom: 100, width: 60, height: 60, borderRadius: 30, backgroundColor: theme.colors.navy, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#0f172a', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  bulanBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.control, height: 40, paddingHorizontal: 11, ...theme.shadowCard },
  bulanTeks: { fontSize: 13, fontWeight: '600', color: '#334155' },
  bulanChevron: { fontSize: 11, color: '#64748b' },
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
  blnSelOn: { backgroundColor: '#334155' },
  blnSelOff: { opacity: 0.38 },
  blnSelT: { fontSize: 14.5, fontWeight: '700', color: '#1e293b' },
  blnSelTOn: { color: '#fff' },
  // --- Cetak Bon ---
  cetakCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', padding: 16, marginBottom: 16, ...theme.shadowCard },
  cetakHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cetakTitle: { fontSize: 15, fontWeight: '700', color: '#1e293b' },
  buatBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#059669', borderRadius: theme.radius.buttonSm, paddingHorizontal: 12, paddingVertical: 8 },
  buatBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  label: { fontSize: 11.5, fontWeight: '600', color: '#475569', marginTop: 12, marginBottom: 5 },
  input: { backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.input, paddingHorizontal: 13, paddingVertical: 12, color: theme.colors.text, fontSize: 13.5 },
  noteTop: { fontSize: 11, color: '#64748b', marginTop: 6, lineHeight: 15 },
  lunasBox: { marginTop: 9, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0', borderRadius: theme.radius.buttonSm, paddingHorizontal: 11, paddingVertical: 8 },
  lunasText: { fontSize: 11.5, fontWeight: '600', color: '#047857' },
  kontananRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: 'rgba(11,47,91,0.06)' },
  panel: { borderWidth: 1, borderColor: '#a7f3d0', backgroundColor: 'rgba(236,253,245,0.5)', borderRadius: theme.radius.inner, padding: 13, marginTop: 14 },
  panelTitle: { fontSize: 13.5, fontWeight: '700', color: '#064e3b' },
  panelClose: { fontSize: 20, color: '#94a3b8', lineHeight: 22, paddingHorizontal: 4 },
  hapusBtn: { width: 30, height: 38, alignItems: 'center', justifyContent: 'center' },
  hapusText: { fontSize: 19, fontWeight: '700', color: '#e11d48' },
  addBtn: { flex: 1, backgroundColor: 'rgba(255,255,255,0.85)', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.buttonSm, paddingVertical: 9, alignItems: 'center' },
  addText: { color: theme.colors.navy, fontWeight: '700', fontSize: 12 },
  panelBuat: { flex: 1, backgroundColor: theme.colors.navy, borderRadius: theme.radius.buttonSm, paddingVertical: 9, alignItems: 'center' },
  panelBuatText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  notePanel: { fontSize: 11, color: '#065f46', marginTop: 8, lineHeight: 15 },
  // Gaya baru Cetak Bon (penyamaan ke web 9 Des 13:51):
  kepadaWrap: { flexDirection: 'row', alignItems: 'center', position: 'relative' },
  kepadaInput: { flex: 1, backgroundColor: theme.colors.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.md, height: 44, paddingHorizontal: 12, paddingRight: 34, fontSize: 14, color: '#0f172a', ...theme.shadowCard },
  kepadaX: { position: 'absolute', right: 6, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  kepadaXTeks: { fontSize: 20, fontWeight: '700', color: '#94a3b8', lineHeight: 22 },
  // Bawah editor diberi jarak dari kertas bon (keluhan Jamalul 9 Des
  // 14:52: bagian bawahnya mepet dengan bon).
  editorWrap: { marginTop: 2, marginBottom: 14 },
  editorHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  editorLabel: { fontSize: 12.5, fontWeight: '600', color: '#475569' },
  editorReset: { fontSize: 11.5, fontWeight: '700', color: '#4338ca' },
  editorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  editorChip: { width: '49%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.sm, paddingHorizontal: 8, paddingVertical: 6 },
  editorChipOut: { borderStyle: 'dashed', borderColor: '#cbd5e1' },
  editorChipTeks: { flex: 1, fontSize: 11, color: '#1e293b' },
  editorChipTeksOut: { color: '#94a3b8', textDecorationLine: 'line-through' },
  editorChipMark: { fontSize: 14, fontWeight: '800' },
  // bottom 100: di atas tab bar melayang agar tidak tertutup (keluhan
  // Jamalul 9 Des 14:47; web memakai bottom-24 di HP untuk alasan sama).
  waBtn: { position: 'absolute', right: 16, bottom: 100, width: 60, height: 60, borderRadius: 30, backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#0f172a', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  // Dua kotak pilihan rentang pembayaran, satu baris (9 Des 13:58):
  popRentang: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#f1f5f9', borderRadius: theme.radius.control, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 8 },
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
    borderWidth: 5, borderColor: 'rgba(4,120,87,0.15)', borderRadius: theme.radius.control,
    paddingHorizontal: 22, paddingVertical: 4, overflow: 'hidden',
  },
  kopRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  kopLogo: { width: 92, height: 92, marginLeft: 22 },
  kopNama: { fontFamily: theme.font.displayBlack, fontSize: 26, color: theme.colors.navy, textAlign: 'center', lineHeight: 30 },
  kopLine: { fontFamily: theme.font.sansBold, fontSize: 12.5, color: theme.colors.navy, textAlign: 'center', lineHeight: 16 },
  kopLine2: { fontFamily: theme.font.sansBold, fontSize: 11, color: theme.colors.navy, textAlign: 'center', lineHeight: 14.5 },
  kopRule: { borderBottomWidth: 4, borderBottomColor: theme.colors.navy, marginTop: 10, marginBottom: 12 },
  // Kepada Yth: nama besar tebal, garis titik tetap sampai
  // ujung kanan seperti semula (Jamalul 22 Des).
  // Nama pendek: label rata kanan berakhir 4px sebelum kolom TOTAL
  // (flex 68,3), nama mulai 3px sesudahnya selebar kolom TOTAL.
  // Nama panjang: label bergeser ke kiri secukupnya (tataYth,
  // maks flex 64); yang masih kepanjangan hurufnya dikecilkan
  // sedikit saja agar satu baris, garis titik tetap sampai
  // tepi kanan dan nama tidak melewatinya.
  ythRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 6 },
  ythLabel: { fontFamily: theme.font.sansBlack, fontSize: 15.5, color: theme.colors.navy, paddingBottom: 2 },
  ythNama: { fontFamily: theme.font.sansBlack, fontSize: 15.5, color: theme.colors.navy },
  tabel: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: '#64748b' },
  tr: { flexDirection: 'row' },
  trHead: { backgroundColor: '#4a6a92' },
  // Kepala 13; sel 13.5 SEMI-TEBAL gelap (keluhan 9 Des 15:05: font
  // kurang tebal) dan baris diturunkan (tinggi minimal 28 — sebelumnya
  // 34 dinilai terlalu tinggi).
  thCell: { fontFamily: theme.font.sansBold, fontSize: 12, lineHeight: 15, color: '#fff', textAlign: 'center', textAlignVertical: 'center', paddingVertical: 8, paddingHorizontal: 3, borderBottomWidth: 1, borderColor: '#475569' },
  tdCell: { fontFamily: theme.font.sansSemi, fontSize: 13.5, lineHeight: 16, color: '#1e293b', textAlignVertical: 'center', paddingVertical: 5, paddingHorizontal: 3, borderBottomWidth: 1, borderColor: '#94a3b8', minHeight: 26, fontVariant: ['tabular-nums'] },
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
});
