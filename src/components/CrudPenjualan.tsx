import React, { useEffect, useMemo, useRef, useState } from 'react';
import { theme } from '../theme';
import { FaIcon } from './icons';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextInputInstance } from 'react-native';
import * as Crypto from 'expo-crypto';
import { ambilTabel, invalidateCache, supabase } from '../lib/supabase';
import { antreSimpan, type TugasSimpan } from '../lib/antreSimpan';
import { rpcHapusGrupPembayaran, rpcSimpanGrupPembayaran } from '../lib/rpcPembayaran';
import { useAuth } from '../context/AuthContext';
import type { BarangMasuk, Diluar, Pembayaran, Pengirim, TransaksiPengecer } from '../lib/types';
import { batasTanggalBayar, buatAlokasi, discGrup, idSaldoTuGrup, isLapak, kunciGrup, kunciItemGrup, kunciNama, kunciTerbuka, namaInduk, pembayaranTanpaGrupEdit, riwayatGrupIds, sisaDiluar, sisaTrx, totalDiluar } from '../lib/hitung';
import { formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { PopupKalender } from './common';

/**
 * Popup CRUD Penjualan — AKTIF sejak 8 Des 04:04 atas permintaan Jamalul.
 * Isi & perilaku popup DISAMAKAN DENGAN WEB 8 Des 04:19 (permintaan
 * Jamalul "popup bayar, pengirim, edit bayar samakan dg website
 * semuanya"), mengikuti modal-modal index.html web:
 *  - Pengirim (type 'nota' web): jenis Pengirim (pemasok) / Centengan
 *    (sesama pedagang), nama dengan TIGA PENGIRIM TETAP web sebagai
 *    chip pilihan cepat — P. Imam Kbm, P. Karmidi Blt, P. Kayun Tmgg —
 *    plus saran nama agar ejaan selalu benar (nama adalah kunci
 *    penghubung pembayaran/bon/setoran), ongkos (sembunyi untuk
 *    Centengan).
 *  - Barang (type 'barang'): chip nama cepat Ori/Cmk/Rm/Tm/Spa persis
 *    web, Dus & Qty, Modal per kg.
 *  - Pengecer (type 'trx'): jenis Pengecer lain ('Lain' seperti web) /
 *    Lapak / Lapak II, saran nama pengecer dari nama yang pernah
 *    dipakai, Qty dengan keterangan SISA QTY barang (permintaan Jamalul
 *    8 Des 04:21), Harga satuan, Total (bisa diketik langsung untuk
 *    Lapak seperti web).
 *  - Barang, Pengecer & Diluar punya tombol "Simpan & tambah lagi"
 *    persis web (saveModalLanjut) pada mode tambah.
 *  - Bayar (type 'bayar', kind 'orang'): popup "Pembayaran - {nama}"
 *    web — kotak ringkasan Sisa dipilih/Jumlah bayar/Status, daftar
 *    centang transaksi yang dilunasi lintas tanggal, status & potongan
 *    mengikuti bayarStatus() web, dan Riwayat pembayaran dengan
 *    Edit/Hapus per grup pembayaran.
 * Penyimpanan menulis langsung ke Supabase dengan bentuk baris
 * supabase-write.js (insert id uuid + id_lama angka besar, update per
 * id, hapus lunak dihapus=true dari dalam popup edit).
 */
export type CrudTarget =
  | { jenis: 'pengirim'; data?: Pengirim; label?: string }
  | { jenis: 'barang'; pengirim: Pengirim; data?: BarangMasuk; label?: string }
  | { jenis: 'pengecer'; barang: BarangMasuk; data?: TransaksiPengecer }
  | { jenis: 'diluar'; data?: Diluar }
  | { jenis: 'bayar'; nama: string; editGrup?: string; fokus?: { side: 'P' | 'D'; id: string } };

export interface DataSemua {
  trx: TransaksiPengecer[];
  diluar: Diluar[];
  pembayaran: Pembayaran[];
  barang: BarangMasuk[];
}

/** Tiga pengirim tetap web (datalist daftar-pengirim di index.html). */
export const PENGIRIM_TETAP = ['P. Imam Kbm', 'P. Karmidi Blt', 'P. Kayun Tmgg'];
/** Chip nama barang cepat web (modal barang). */
// Chip nama barang cepat: urutan & daftar FINAL dari Jamalul
// 8 Des 13:31 (web hanya punya Ori, Cmk, Rm, Tm, Spa).
const BARANG_CEPAT = ['Ori', 'Tv', 'Rm', 'Rm.P', 'Rp', 'Cmk', 'Tm', 'Spa', 'Sp', 'Chk', 'Chb'];

export const idBaru = () => Crypto.randomUUID();
export const idLamaBaru = () => String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
export const keAngka = (s: string) => Number(String(s).replace(/[^\d]/g, '')) || 0;
export const formatKetik = (s: string) => { const d = String(s).replace(/[^\d]/g, ''); return d ? formatAngka(Number(d)) : ''; };

/** Angka desimal cara web dg(): koma = pemisah desimal ("16,5" = 16.5),
 *  titik = pemisah ribuan. Untuk qty/berat yang bisa berkoma
 *  (keluhan Jamalul 10 Des 21:44: "0,5 1,5" tidak bisa dimasukkan —
 *  keAngka membuang koma sehingga 16,5 terbaca 165). */
export const keDesimal = (s: string) => {
  let t = String(s ?? '').trim().replace(/[^0-9.,-]/g, '');
  if (!t) return 0;
  if (t.includes(',')) {
    const a = t.split(',');
    t = a.slice(0, -1).join('').replace(/[.,]/g, '') + '.' + a[a.length - 1].replace(/\./g, '');
  } else t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
};

/** Format saat mengetik desimal: bagian bulat diberi titik ribuan,
 *  koma + angka desimal dipertahankan apa adanya (maks 3) agar
 *  "16," dan "16,05" bisa diketik tanpa hilang di tengah jalan. */
export const formatKetikDesimal = (s: string) => {
  const t = String(s ?? '').replace(/[^0-9,]/g, '');
  if (!t) return '';
  const i = t.lastIndexOf(',');
  if (i < 0) return formatAngka(Number(t) || 0);
  const bulat = t.slice(0, i).replace(/,/g, '');
  const des = t.slice(i + 1).slice(0, 3);
  return (bulat ? formatAngka(Number(bulat) || 0) : '0') + ',' + des;
};

export async function lemparBilaGagal(p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error) throw new Error(error.message);
}

/** Insert yang id barisnya sudah tetap dari snapshot: bila jawaban
 *  server hilang di jalan padahal barisnya sudah masuk, coba lagi
 *  menabrak kunci utama yang sama — itu berarti sudah tersimpan,
 *  bukan gagal, dan tidak boleh melahirkan baris dobel. */
export async function lemparBilaGagalInsert(p: PromiseLike<{ error: { message: string } | null }>) {
  const { error } = await p;
  if (error && !/duplicate key|already exists|unique constraint/i.test(error.message)) {
    throw new Error(error.message);
  }
}

// Kolom angka mengirim ketikan ke induk dengan jeda singkat agar
// mengetik tidak me-render ulang form/layar besar tiap huruf. Saat
// Simpan diketuk, semua ketikan yang masih tertunda dikirim DULU
// (flush) agar snapshot simpan membaca angka terakhir, bukan angka
// sebelum ketikan terakhir.
const flushInputTerdaftar = new Set<() => void>();
export function daftarFlushInput(fn: () => void): () => void {
  flushInputTerdaftar.add(fn);
  return () => { flushInputTerdaftar.delete(fn); };
}
export function flushSemuaInput() {
  for (const fn of [...flushInputTerdaftar]) fn();
}

// ---------- Komponen isian ----------

export function Label({ teks }: { teks: string }) {
  return <Text style={s.label}>{teks}</Text>;
}

// Alur tombol Enter keyboard (permintaan Jamalul 8 Des 14:14): Enter di
// satu kolom pindah ke kolom berikutnya tanpa menyentuh layar; Enter di
// kolom terakhir langsung Simpan. refInput = ref kolom ini, onEnter =
// aksi Enter-nya, enterTerakhir = tombol Enter berubah "selesai".
// blurOnSubmit hanya di kolom terakhir/tanpa rantai: pindah kolom
// tidak menutup-buka keyboard (keluhan Jamalul 11 Des 09:06).
type IsiProps = {
  value: string; onChangeText: (v: string) => void; placeholder?: string;
  refInput?: React.Ref<TextInputInstance>;
  onEnter?: () => void; enterTerakhir?: boolean; autoFocus?: boolean;
};

function InputTeks({ value, onChangeText, placeholder, refInput, onEnter, enterTerakhir, autoFocus }: IsiProps) {
  return (
    <TextInput
      ref={refInput} autoFocus={autoFocus} style={s.input} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#94a3b8"
      returnKeyType={onEnter ? (enterTerakhir ? 'done' : 'next') : undefined}
      onSubmitEditing={onEnter} blurOnSubmit={!onEnter || !!enterTerakhir}
    />
  );
}

function InputAngka({ value, onChangeText, placeholder, refInput, onEnter, enterTerakhir }: IsiProps) {
  // Nilai uang lama bisa berkoma desimal ("1.234,5"): tampilkan
  // dibulatkan, jangan sampai koma dibuang dan terbaca 10x lipat.
  const normal = (v: string) => (v ? formatKetik(String(Math.round(keDesimal(v)))) : '');
  const [lokal, setLokal] = React.useState(() => normal(value));
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Nilai terakhir yang dikirim komponen ini ke induk (pola InputDisc):
  // perubahan `value` dari luar (Isi sisa, masuk Edit, reset form)
  // diikuti dan kiriman tertunda dibatalkan, agar ketikan lama tidak
  // menimpa nilai baru saat timer/blur jalan.
  const terkirim = React.useRef(value);
  React.useEffect(() => {
    if (value !== terkirim.current) {
      terkirim.current = value;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(normal(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // Cleanup: timer kiriman tertunda mati saat popup ditutup/unmount.
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flushRef = React.useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (formatKetik(lokal) !== terkirim.current) kirim(lokal);
  };
  React.useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  const kirim = (teks: string) => { const f = formatKetik(teks); terkirim.current = f; onChangeText(f); };
  const flush = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (formatKetik(lokal) !== terkirim.current) kirim(lokal);
  };
  return (
    <TextInput
      ref={refInput}
      style={s.input} value={lokal} placeholder={placeholder} placeholderTextColor="#94a3b8"
      onBlur={flush}
      keyboardType="number-pad"
      onChangeText={(v) => {
        setLokal(formatKetik(v));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(v); }, 60);
      }}
      returnKeyType={onEnter ? (enterTerakhir ? 'done' : 'next') : undefined}
      // Enter: kirim ketikan terakhir DULU (flush), baru aksi Enter —
      // ditunda sekejap agar state induk sempat ter-commit, kalau
      // tidak Simpan/pindah kolom membaca nilai sebelum ketikan ini.
      onSubmitEditing={onEnter ? () => { flush(); setTimeout(onEnter, 0); } : undefined}
      blurOnSubmit={!onEnter || !!enterTerakhir}
    />
  );
}

function InputDisc({ value, onChangeText }: { value: string; onChangeText: (v: string) => void }) {
  const [lokal, setLokal] = React.useState(value);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Nilai terakhir yang dikirim komponen ini ke induk. Perubahan `value`
  // yang BUKAN dari kiriman sendiri berarti induk mengubahnya dari luar
  // (Taruh semua di transaksi terakhir, masuk Edit riwayat, reset form):
  // ikuti nilai baru itu dan batalkan kiriman tertunda, supaya ketikan
  // lama tidak menimpa nilai baru saat timer/blur jalan.
  const terkirim = React.useRef(value);
  React.useEffect(() => {
    if (value !== terkirim.current) {
      terkirim.current = value;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(value);
    }
  }, [value]);
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const kirim = (t: string) => { const f = formatKetik(t); terkirim.current = f; onChangeText(f); };
  const flushRef = React.useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (formatKetik(lokal) !== terkirim.current) kirim(lokal);
  };
  React.useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  return (
    <TextInput value={lokal}
      onBlur={() => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } if (formatKetik(lokal) !== terkirim.current) kirim(lokal); }}
      onChangeText={(t) => {
        setLokal(formatKetik(t));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(t); }, 120);
      }}
      placeholder="Rp 0" placeholderTextColor="#a8a29e" keyboardType="number-pad" style={s.discInput} />
  );
}

function InputDesimal({ value, onChangeText, placeholder, refInput, onEnter, enterTerakhir, autoFocus }: IsiProps) {
  return (
    <TextInput
      ref={refInput} autoFocus={autoFocus}
      style={s.input} value={value} placeholder={placeholder} placeholderTextColor="#94a3b8"
      keyboardType="decimal-pad" onChangeText={(v) => onChangeText(formatKetikDesimal(v))}
      returnKeyType={onEnter ? (enterTerakhir ? 'done' : 'next') : undefined}
      onSubmitEditing={onEnter} blurOnSubmit={!onEnter || !!enterTerakhir}
    />
  );
}

export function Pilihan({ opsi, nilai, onPilih }: { opsi: Array<{ nilai: string; label: string }>; nilai: string; onPilih: (v: string) => void }) {
  // Segmented control minimalis (konsep opsi 4): rel abu lembut, segmen
  // terpilih pil putih berbayang dengan teks navy tebal.
  return (
    <View style={s.pilihanBaris}>
      {opsi.map((o) => {
        const aktif = o.nilai === nilai;
        return (
          <TouchableOpacity key={o.nilai} style={[s.pilihan, aktif ? s.pilihanAktif : null]} activeOpacity={0.8} onPress={() => onPilih(o.nilai)}>
            <Text style={[s.pilihanTeks, aktif ? s.pilihanTeksAktif : null]} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Nama tidak terpengaruh huruf besar/kecil (Jamalul 12 Des 01:06):
 *  mengetik "h. sk" tersimpan mengikuti ejaan nama lama "H. SK" bila
 *  orangnya sama, agar tidak muncul nama kembar beda kapital. */
export function ejaanNama(nama: string, daftar: string[]): string {
  const bersih = nama.trim();
  const q = kunciNama(bersih);
  const persis = daftar.find((nm) => kunciNama(nm) === q);
  if (persis) return persis;
  // Anak baru dari bos lama: "Budi (hj nani)" -> bosnya memakai ejaan
  // lama "Hj. Nani" walau nama lengkapnya belum pernah ada, agar satu
  // bon tidak pecah hanya karena ejaan bosnya beda spasi/titik/kapital.
  const kurung = bersih.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (kurung && kurung[1].trim()) {
    const bosLama = daftar.map((nm) => namaInduk(nm))
      .find((bos) => kunciNama(bos) === kunciNama(kurung[2]));
    const anakLama = daftar
      .map((nm) => { const m = nm.match(/^(.+?)\s*\(([^()]+)\)\s*$/); return m ? m[1].trim() : nm.trim(); })
      .find((anak) => kunciNama(anak) === kunciNama(kurung[1]));
    if (bosLama || anakLama) return `${anakLama ?? kurung[1].trim()} (${bosLama ?? kurung[2].trim()})`;
  }
  return bersih;
}

/** Chip saran nama — mengetuk mengisi kolom nama (ejaan selalu benar). */
function SaranNama({ daftar, nilai, onPilih, rata, atas, grid, kolom }: { daftar: string[]; nilai: string; onPilih: (v: string) => void; rata?: boolean; atas?: boolean; grid?: boolean; kolom?: number }) {
  if (!daftar.length) return null;
  const chip = (nm: string, gaya?: object) => {
    const aktif = nilai === nm;
    return (
      <TouchableOpacity key={nm} style={[s.saranChip, gaya, aktif ? s.saranChipAktif : null]} activeOpacity={0.8} onPress={() => onPilih(nm)}>
        <Text style={[s.saranTeks, aktif ? s.saranTeksAktif : null]} numberOfLines={1}>{nm}</Text>
      </TouchableOpacity>
    );
  };
  // Mode grid (permintaan Jamalul 8 Des 13:31 "buat rapih tampilannya",
  // lalu 13:33 "jadi 2 baris saja"): chip nama barang disusun 6 per
  // baris (11 nama = 2 baris), lebar sama semua, teks di tengah; baris
  // terakhir dilengkapi ruang kosong tak terlihat agar lebar chip tetap
  // sama persis dengan baris di atasnya.
  if (grid) {
    const per = kolom ?? 6;
    const baris: string[][] = [];
    for (let i = 0; i < daftar.length; i += per) baris.push(daftar.slice(i, i + per));
    return (
      <View style={[s.saranGrid, atas ? s.saranBarisAtas : null]}>
        {baris.map((b, bi) => (
          <View key={bi} style={s.saranGridBaris}>
            {b.map((nm) => chip(nm, s.saranChipGrid))}
            {Array.from({ length: per - b.length }).map((_, i) => <View key={'kosong' + i} style={{ flex: 1 }} />)}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={[s.saranBaris, atas ? s.saranBarisAtas : null]}>
      {daftar.map((nm) => chip(nm, rata ? s.saranChipRata : undefined))}
    </View>
  );
}

export function PemilihTanggal({ nilai, onUbah, kecil }: { nilai: string; onUbah: (iso: string) => void; kecil?: boolean }) {
  const geser = (n: number) => {
    const d = new Date(nilai + 'T12:00:00');
    d.setDate(d.getDate() + n);
    onUbah(d.toLocaleDateString('sv-SE'));
  };
  // Pill tanggal BISA DIKETUK membuka kalender popup, sama seperti
  // tanggal Penjualan (permintaan Jamalul 8 Des 18:06).
  const [buka, setBuka] = useState(false);
  return (
    <View style={s.tglBaris}>
      <TouchableOpacity style={[s.tglBtn, kecil ? { width: 29, height: 34 } : null]} onPress={() => geser(-1)} activeOpacity={0.7}><Text style={s.tglBtnTeks}>‹</Text></TouchableOpacity>
      <TouchableOpacity onPress={() => setBuka(true)} activeOpacity={0.7}>
        <Text style={[s.tglPill, kecil ? { fontSize: 13, paddingHorizontal: 7 } : null]}>{formatTanggal(nilai)}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.tglBtn, kecil ? { width: 29, height: 34 } : null]} onPress={() => geser(1)} activeOpacity={0.7}><Text style={s.tglBtnTeks}>›</Text></TouchableOpacity>
      {buka ? <PopupKalender tanggal={nilai} onPilih={(iso) => { onUbah(iso); setBuka(false); }} onTutup={() => setBuka(false)} /> : null}
    </View>
  );
}

// ---------- Kerangka popup ----------

export function Kerangka({ judul, onClose, onSimpan, onSimpanLagi, onHapus, onBatalEdit, simpanDisabled, sibuk, children }: {
  judul: string; onClose: () => void; onSimpan: () => void; onSimpanLagi?: () => void; onHapus?: () => void;
  onBatalEdit?: () => void; simpanDisabled?: boolean; sibuk: boolean; children: React.ReactNode;
}) {
  // Kerangka popup GAYA MINIMALIS MODERN (8 Des 13:10, pilihan Jamalul
  // dari gambar konsep opsi 4): panel putih bersih sudut besar, banyak
  // ruang lega. Kaki (koreksi 13:18): "Simpan & tambah lagi" pil garis
  // selebar panel bila ada, lalu SATU baris Hapus — Batal — Simpan
  // dengan Simpan (pil navy berbayang) memenuhi sisa lebar agar paling
  // menonjol; "Batal edit" teks kecil di atas baris itu. Pola ini satu
  // untuk SEMUA popup CRUD agar seragam.
  return (
    <Modal transparent animationType="none" onRequestClose={() => { if (!sibuk) onClose(); }}>
      {/* behavior=padding: di Android tepi-ke-tepi jendela tidak menyusut
          saat keyboard naik, jadi tanpa ini bagian bawah popup (kolom
          terakhir + tombol Simpan) tertutup keyboard (keluhan Jamalul
          10 Des 20:32, sama seperti Login). Area tampil menyusut sebesar
          tinggi keyboard dan kartu tetap terlihat utuh di atasnya. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
      <View style={s.latar}>
        <View style={s.kartu}>
          <View style={s.kepala}>
            <Text style={s.judul}>{judul}</Text>
            <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={[s.tutup, sibuk ? { opacity: 0.35 } : null]} disabled={sibuk}><Text style={s.tutupTeks}>×</Text></TouchableOpacity>
          </View>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            <View style={s.isi}>{children}</View>
          </ScrollView>
          <View style={s.kaki}>
            {onBatalEdit ? (
              <View style={{ alignItems: 'flex-end' }}>
                <TouchableOpacity style={s.btnBatalPil} activeOpacity={0.8} onPress={onBatalEdit} disabled={sibuk}>
                  <Text style={s.btnBatalTeks}>Batal edit</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            {onSimpanLagi ? (
              <TouchableOpacity style={s.btnLagi} activeOpacity={0.8} onPress={onSimpanLagi} disabled={sibuk}>
                <Text style={s.btnLagiTeks}>Simpan & tambah lagi</Text>
              </TouchableOpacity>
            ) : null}
            {/* Satu baris: Hapus — Batal — Simpan, dengan Simpan paling
                menonjol (pil navy memenuhi sisa lebar). Perintah Jamalul
                8 Des 13:18. */}
            <View style={s.kakiBaris}>
              {onHapus ? (
                <TouchableOpacity style={s.btnHapusPil} activeOpacity={0.8} onPress={onHapus} disabled={sibuk}>
                  <Text style={s.btnHapusTeks}>Hapus</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={s.btnBatalBaris} activeOpacity={0.8} onPress={onClose} disabled={sibuk}>
                <Text style={s.btnBatalBarisTeks}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.btnSimpan, simpanDisabled ? { opacity: 0.45 } : null]}
                activeOpacity={0.8} onPress={onSimpan} disabled={sibuk || simpanDisabled}
              >
                <Text style={s.btnSimpanTeks}>{sibuk ? 'Menyimpan…' : 'Simpan'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Simpan satset (keluhan Jamalul 25 Des 21:35): snapshot isian diambil
 * seketika, form langsung kosong/fokus lagi ("Simpan & tambah lagi")
 * atau tertutup ("Simpan"), dan tulisannya jalan berurutan di latar
 * lewat antreSimpan — tidak menunggu jaringan dan tidak menunggu
 * layar besar di belakang render ulang.
 *
 * `siapkan` berjalan seketika saat Simpan diketuk: validasi di sini
 * (gagal = popup tetap terbuka, isian utuh), lalu kembalikan fungsi
 * tulisannya dengan snapshot + id baris yang sudah tetap. Bila
 * tulisan di latar gagal, muncul peringatan dengan tombol Coba lagi
 * yang mengirim ulang snapshot yang sama persis (id sama, tidak
 * dobel); isian tidak hilang diam-diam.
 *
 * Penyegaran layar sesudah "Simpan & tambah lagi" ditahan selama
 * popup masih terbuka (layar di belakang tidak kelihatan, render
 * ulangnya hanya membuat ketikan berikutnya tersendat) dan dijalankan
 * saat popup ditutup; sesudah "Simpan" biasa penyegaran jalan begitu
 * tulisan berhasil.
 */
export type SiapkanSimpan = () => () => Promise<void>;

export function pakaiSimpan(onSaved: () => void, onBerubah: () => void, tabelBerubah?: string | string[]) {
  // sibuk tidak lagi menahan form: tombol tetap hidup, penjaga
  // anti-ketuk-dobel di bawah yang bekerja (ref, berubah seketika).
  const sibuk = false;
  const kunciRef = useRef(0);
  const popupTerbukaRef = useRef(true);
  const segarTertundaRef = useRef(false);
  const cbRef = useRef({ onSaved, onBerubah, tabelBerubah });
  cbRef.current = { onSaved, onBerubah, tabelBerubah };
  const siapkanJalankanRef = useRef<SiapkanSimpan | null>(null);
  const siapkanLanjutRef = useRef<SiapkanSimpan | null>(null);
  const sesudahLanjutRef = useRef<(() => void) | undefined>(undefined);

  const antrekan = (tulis: () => Promise<void>, tahanSegar: boolean) => {
    const tugas: TugasSimpan = {
      jalan: tulis,
      berhasil: () => {
        // Hanya tabel yang berubah yang dibuang dari cache: membuang
        // semua tabel membuat setiap simpan memuat ulang riwayat.
        invalidateCache(cbRef.current.tabelBerubah);
        if (tahanSegar && popupTerbukaRef.current) segarTertundaRef.current = true;
        else cbRef.current.onBerubah();
      },
      gagal: (e: any) => {
        // Segarkan layar juga saat gagal: bila jawaban server hilang
        // padahal tulisan sebenarnya sudah masuk, yang tampil adalah
        // keadaan sebenarnya, bukan data lama yang mengundang dobel.
        invalidateCache(cbRef.current.tabelBerubah);
        if (!popupTerbukaRef.current) cbRef.current.onBerubah();
        Alert.alert('Gagal menyimpan',
          `${e?.message ?? 'Terjadi kesalahan'}\n\nIsianmu tidak hilang. Ketuk Coba lagi untuk mengirim ulang yang sama.`,
          [
            { text: 'Tutup', style: 'cancel' },
            { text: 'Coba lagi', onPress: () => antreSimpan(tugas) },
          ]);
      },
    };
    antreSimpan(tugas);
  };

  // Ketukan Simpan: kirim dulu ketikan angka yang masih tertunda,
  // tunggu satu tick agar state induk ter-commit, baru snapshot dari
  // siapkan TERBARU (ref diperbarui tiap render) — angka terakhir
  // tidak tertinggal, dan form siap lagi dalam sekejap.
  const ketuk = (ambil: () => { siapkan: SiapkanSimpan; sesudah: () => void; tahanSegar: boolean }) => () => {
    const kini = Date.now();
    if (kini - kunciRef.current < 400) return;
    kunciRef.current = kini;
    flushSemuaInput();
    setTimeout(() => {
      try {
        const { siapkan, sesudah, tahanSegar } = ambil();
        const tulis = siapkan();
        antrekan(tulis, tahanSegar);
        sesudah();
      } catch (e: any) {
        kunciRef.current = 0;
        Alert.alert('Gagal menyimpan', e?.message ?? 'Terjadi kesalahan');
      }
    }, 0);
  };

  /** Simpan lalu tutup popup seketika; tulisan menyusul di antrean. */
  const jalankan = (siapkan: SiapkanSimpan) => {
    siapkanJalankanRef.current = siapkan;
    return ketuk(() => ({
      siapkan: siapkanJalankanRef.current!,
      sesudah: () => { popupTerbukaRef.current = false; cbRef.current.onSaved(); },
      tahanSegar: false,
    }));
  };
  /** "Simpan & tambah lagi": form dikosongkan + fokus lagi seketika
   *  lewat `sesudah`, tulisan menyusul di antrean. */
  const lanjut = (siapkan: SiapkanSimpan, sesudah?: () => void) => {
    siapkanLanjutRef.current = siapkan;
    sesudahLanjutRef.current = sesudah;
    return ketuk(() => ({
      siapkan: siapkanLanjutRef.current!,
      sesudah: () => sesudahLanjutRef.current?.(),
      tahanSegar: true,
    }));
  };
  /** Tutup popup (Batal/×): jalankan penyegaran yang ditahan selama
   *  popup terbuka. Tulisan yang masih di antrean menyegarkan sendiri
   *  begitu berhasil, karena popupnya sudah tertutup. */
  const tutup = (onClose: () => void) => () => {
    popupTerbukaRef.current = false;
    if (segarTertundaRef.current) {
      segarTertundaRef.current = false;
      cbRef.current.onBerubah();
    }
    onClose();
  };
  const konfirmasiHapus = (pesan: string, siapkan: SiapkanSimpan) => {
    Alert.alert('Hapus data', pesan, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive',
        onPress: ketuk(() => ({
          siapkan,
          sesudah: () => { popupTerbukaRef.current = false; cbRef.current.onSaved(); },
          tahanSegar: false,
        })),
      },
    ]);
  };
  return { sibuk, jalankan, lanjut, tutup, konfirmasiHapus, antrekan };
}

// ---------- Form Pengirim (web type 'nota') ----------

function FormPengirim({ target, tanggal, onClose, onSaved, onBerubah }: {
  target: Extract<CrudTarget, { jenis: 'pengirim' }>; tanggal: string;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const d = target.data;
  const [nama, setNama] = useState(d?.nama ?? '');
  const [jenis, setJenis] = useState(d?.jenis === 'Centengan' ? 'Centengan' : 'Pengirim');
  const [ongkos, setOngkos] = useState(d ? formatAngka(Number(d.ongkos) || 0) : '');
  const namaRef = useRef<TextInputInstance>(null);
  const ongkosRef = useRef<TextInputInstance>(null);
  const [centenganLama, setCentenganLama] = useState<string[]>([]);
  const [pengirimLama, setPengirimLama] = useState<string[]>([]);
  useEffect(() => {
    let hidup = true;
    ambilTabel('pengirim').then((rows: any[]) => {
      if (!hidup) return;
      const set = new Map<string, string>();
      const semua = new Map<string, string>();
      for (const x of rows) {
        const nm = String(x.nama || '').trim();
        if (nm && !semua.has(kunciNama(nm))) semua.set(kunciNama(nm), nm);
        if (x.jenis === 'Centengan' && nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
      }
      setCentenganLama([...set.values()].sort((a, c) => a.localeCompare(c)));
      setPengirimLama([...semua.values()]);
    }).catch(() => {});
    return () => { hidup = false; };
  }, []);
  const saranCentengan = useMemo(() => {
    const q = kunciNama(nama);
    if (!q) return [];
    return centenganLama.filter((nm) => kunciNama(nm).includes(q) && nm !== nama).slice(0, 18);
  }, [centenganLama, nama]);
  const { sibuk, jalankan, tutup, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, ['pengirim', 'barang_masuk', 'transaksi_pengecer']);

  const simpan = jalankan(() => {
    if (!nama.trim()) throw new Error('Nama pengirim belum diisi.');
    const hari = d?.hari ?? tanggal;
    const nilai = { nama: ejaanNama(nama, [...PENGIRIM_TETAP, ...pengirimLama]), jenis, ongkos: jenis === 'Centengan' ? 0 : keAngka(ongkos) };
    const idBaris = idBaru(); const idLama = idLamaBaru();
    // Nama sama di hari yang sama BOLEH dua surat (Jamalul 24 Des
    // 21:51): tambah baru selalu baris surat baru dengan ongkosnya
    // sendiri, tidak digabung ke surat lama; edit (termasuk cuma
    // ganti ongkos) hanya mengubah baris itu sendiri dan tidak
    // ditolak sebagai dobel. Ejaan tetap diseragamkan ke ejaan lama.
    return async () => {
      if (d) await lemparBilaGagal(supabase.from('pengirim').update(nilai).eq('id', d.id));
      else await lemparBilaGagalInsert(supabase.from('pengirim').insert({ id: idBaris, id_lama: idLama, hari, ...nilai, dihapus: false }));
    };
  });

  const hapus = d ? () => konfirmasiHapus(`Hapus pengirim "${target.label ?? d.nama}" beserta barang & transaksinya di hari ini?`, () => async () => {
    const { data: bs, error: errBarang } = await supabase.from('barang_masuk').select('id').eq('pengirim_id', d.id).eq('hari', d.hari ?? tanggal);
    // Error query barang tidak boleh ditelan: tanpa daftar barangnya,
    // pengirim terhapus tetapi barang/transaksinya tertinggal yatim.
    if (errBarang) throw new Error(errBarang.message);
    const bids = (bs ?? []).map((b: any) => b.id);
    if (bids.length) {
      await lemparBilaGagal(supabase.from('transaksi_pengecer').update({ dihapus: true }).in('barang_masuk_id', bids));
      await lemparBilaGagal(supabase.from('barang_masuk').update({ dihapus: true }).in('id', bids));
    }
    await lemparBilaGagal(supabase.from('pengirim').update({ dihapus: true }).eq('id', d.id));
  }) : undefined;

  return (
    <Kerangka judul={d ? 'Edit pengirim / centengan' : 'Tambah pengirim / centengan'} onClose={tutup(onClose)} onSimpan={simpan} onHapus={hapus} sibuk={sibuk}>
      <Label teks="Jenis" />
      <Pilihan
        opsi={[{ nilai: 'Pengirim', label: 'Pengirim' }, { nilai: 'Centengan', label: 'Centengan' }]}
        nilai={jenis} onPilih={setJenis}
      />
      <Label teks="Nama" />
      <InputTeks autoFocus value={nama} onChangeText={setNama} placeholder="Contoh: P. Imam Kbm" refInput={namaRef} enterTerakhir={jenis === 'Centengan'} onEnter={() => { if (jenis === 'Centengan') simpan(); else ongkosRef.current?.focus(); }} />
      {jenis !== 'Centengan' ? <SaranNama daftar={PENGIRIM_TETAP} nilai={nama} onPilih={setNama} rata /> : saranCentengan.length ? <SaranNama daftar={saranCentengan} nilai={nama} onPilih={setNama} grid kolom={3} /> : null}
      {jenis !== 'Centengan' ? (<>
        <Label teks="Ongkos (Rp)" />
        <InputAngka value={ongkos} onChangeText={setOngkos} placeholder="0" refInput={ongkosRef} enterTerakhir onEnter={simpan} />
      </>) : null}
    </Kerangka>
  );
}

// ---------- Form Barang Masuk (web type 'barang') ----------

function FormBarang({ target, onClose, onSaved, onBerubah }: {
  target: Extract<CrudTarget, { jenis: 'barang' }>;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const d = target.data;
  const [nama, setNama] = useState(d?.nama ?? '');
  const [dus, setDus] = useState(d ? formatAngka(Number(d.dus) || 0) : '');
  const [qty, setQty] = useState(d ? formatAngka(Number(d.qty) || 0) : '');
  const [modal, setModal] = useState(d ? formatAngka(Number(d.modal) || 0) : '');
  const namaRef = useRef<TextInputInstance>(null);
  const dusRef = useRef<TextInputInstance>(null);
  const qtyRef = useRef<TextInputInstance>(null);
  const modalRef = useRef<TextInputInstance>(null);
  const { sibuk, jalankan, lanjut, tutup, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, ['barang_masuk', 'transaksi_pengecer']);

  const simpanSiap = () => {
    if (!nama.trim()) throw new Error('Nama barang belum diisi.');
    const modalBaru = keAngka(modal);
    const nilai: Record<string, unknown> = { nama: nama.trim(), dus: keDesimal(dus), qty: keDesimal(qty), modal: modalBaru };
    // Modal awal (Jamalul 15 Des 23:52, ditegaskan 16 Des 00:07):
    // harga di Penjualan adalah modal awalnya, jadi popup ini hanya
    // SATU kolom modal. Modal awal terisi dari modal pertama yang
    // dipasang di sini; perubahan harga modal sesudahnya lewat menu
    // Nota dan tidak menimpa modal awal. Edit di sini hanya menggeser
    // modal awal bila modal belum pernah berubah dari awalnya.
    const awalLama = Number(d?.modal_awal) || 0;
    if (modalBaru > 0 && (!d || !awalLama || (Number(d.modal) || 0) === awalLama)) {
      nilai.modal_awal = modalBaru;
    }
    const idBaris = idBaru(); const idLama = idLamaBaru();
    const pengirimId = target.pengirim.id; const hari = target.pengirim.hari ?? undefined;
    return async () => {
      const tulis = async (isi: Record<string, unknown>) => {
        if (d) return supabase.from('barang_masuk').update(isi).eq('id', d.id);
        return supabase.from('barang_masuk').insert({ id: idBaris, id_lama: idLama, pengirim_id: pengirimId, hari, ...isi, dihapus: false });
      };
      let hasil = await tulis(nilai);
      if (hasil.error && /modal_awal/.test(hasil.error.message)) {
        // Kolom modal_awal belum ada di server: simpan tanpa itu dulu.
        const { modal_awal, ...tanpaAwal } = nilai;
        hasil = await tulis(tanpaAwal);
      }
      if (hasil.error && !(!d && /duplicate key|already exists|unique constraint/i.test(hasil.error.message))) {
        throw new Error(hasil.error.message);
      }
    };
  };
  const simpan = jalankan(simpanSiap);
  const simpanLagi = !d ? lanjut(simpanSiap, () => {
    setNama(''); setDus(''); setQty(''); setModal('');
    // Langsung siap isi barang berikutnya: fokus kembali ke nama,
    // keyboard tidak ditutup-buka, tanpa menunggu jaringan.
    requestAnimationFrame(() => namaRef.current?.focus());
  }) : undefined;

  const hapus = d ? () => konfirmasiHapus(`Hapus barang "${d.nama}" beserta semua pengecernya?`, () => async () => {
    await lemparBilaGagal(supabase.from('transaksi_pengecer').update({ dihapus: true }).eq('barang_masuk_id', d.id));
    await lemparBilaGagal(supabase.from('barang_masuk').update({ dihapus: true }).eq('id', d.id));
  }) : undefined;

  return (
    <Kerangka judul={d ? 'Edit Barang' : 'Tambah Barang'} onClose={tutup(onClose)} onSimpan={simpan} onSimpanLagi={simpanLagi} onHapus={hapus} sibuk={sibuk}>
      <Text style={s.konteks}>Pengirim: {target.label ?? target.pengirim.nama}</Text>
      <Label teks="Nama barang" />
      <SaranNama daftar={BARANG_CEPAT} nilai={nama} onPilih={setNama} atas grid />
      <InputTeks autoFocus value={nama} onChangeText={setNama} placeholder="Nama barang" refInput={namaRef} onEnter={() => dusRef.current?.focus()} />
      <View style={s.duaKolom}>
        <View style={{ flex: 1 }}>
          <Label teks="Dus/Coli" />
          <InputDesimal value={dus} onChangeText={setDus} placeholder="0" refInput={dusRef} onEnter={() => qtyRef.current?.focus()} />
        </View>
        <View style={{ flex: 1 }}>
          <Label teks="Qty" />
          <InputDesimal value={qty} onChangeText={setQty} placeholder="200" refInput={qtyRef} onEnter={() => modalRef.current?.focus()} />
        </View>
      </View>
      <Label teks="Modal per kg (Rp)" />
      <InputAngka value={modal} onChangeText={setModal} placeholder="0" refInput={modalRef} enterTerakhir onEnter={simpan} />
    </Kerangka>
  );
}

// ---------- Form Pengecer (web type 'trx') ----------

function FormPengecer({ target, semua, onClose, onSaved, onBerubah }: {
  target: Extract<CrudTarget, { jenis: 'pengecer' }>; semua: DataSemua;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const d = target.data;
  const b = target.barang;
  const jenisAwal = String(d?.jenis ?? '').startsWith('Lapak II') ? 'Lapak II' : String(d?.jenis ?? '').startsWith('Lapak') ? 'Lapak' : 'Pengecer';
  const [jenisTrx, setJenisTrx] = useState(jenisAwal);
  const [nama, setNama] = useState(d?.pengecer ?? '');
  const [qty, setQty] = useState(d ? formatAngka(Number(d.qty) || 0) : '');
  const [harga, setHarga] = useState(d ? formatAngka(Number(d.harga) || 0) : '');
  const [total, setTotal] = useState(d ? formatAngka(Number(d.total) || 0) : '');
  // Tanggal ambil tersembunyi (Jamalul 12 Des 01:16): tampilan tetap
  // mengikuti tanggal barang, tetapi tanggal tagihan Bon mengikuti
  // tanggal ambil. Disimpan di kolom hari transaksi; awalnya sama
  // dengan tanggal barang, hanya diubah bila ambilnya beda hari.
  const [tanggalAmbil, setTanggalAmbil] = useState(d?.hari || b.hari || '');
  const [ambilBuka, setAmbilBuka] = useState(false);
  const namaRef = useRef<TextInputInstance>(null);
  const qtyRef = useRef<TextInputInstance>(null);
  const hargaRef = useRef<TextInputInstance>(null);
  const totalRef = useRef<TextInputInstance>(null);
  const { sibuk, jalankan, lanjut, tutup, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, 'transaksi_pengecer');
  const lapak = jenisTrx.startsWith('Lapak');

  // Sisa qty barang: total qty barang dikurangi yang sudah diambil
  // pengecer lain di barang ini (baris yang sedang diedit tidak dihitung).
  const [qtySesi, setQtySesi] = useState(0);
  const terambil = semua.trx
    .filter((t) => t.barang_masuk_id === b.id && t.id !== d?.id)
    .reduce((a, t) => a + (Number(t.qty) || 0), 0) + qtySesi;
  const sisaQty = (Number(b.qty) || 0) - terambil;
  const qtyIsi = keDesimal(qty);
  const lewatSisa = qtyIsi > sisaQty;

  // Saran nama DISAMAKAN dengan popup Diluar (permintaan Jamalul
  // 8 Des 14:29): gabungan nama pengecer + nama Diluar yang pernah
  // dipakai, agar ejaan konsisten (web memakai datalist nama unik).
  const saranNama = useMemo(() => {
    const set = new Map<string, string>();
    for (const t of semua.trx) {
      if (isLapak(t)) continue;
      const nm = (t.pengecer || '').trim();
      if (nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
    }
    for (const x of semua.diluar) {
      const nm = (x.nama || '').trim();
      if (nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
    }
    return [...set.values()].sort((a, c) => a.localeCompare(c));
  }, [semua]);
  // Kunci nama/bos dihitung sekali per daftar, bukan tiap ketikan:
  // mengetik nama tidak memindai+menormalkan ratusan nama berulang.
  const saranKunci = useMemo(() => saranNama.map((nm) => ({
    nm, kunci: kunciNama(nm), bos: namaInduk(nm), bosKunci: kunciNama(namaInduk(nm)),
  })), [saranNama]);

  // Saran nama DISARING dari ketikan, seperti datalist web (penjelasan
  // Jamalul 8 Des 14:10): saat mengetik, hanya nama lama yang cocok yang
  // tampil di atas keyboard — tidak bertumpuk, dan ejaannya terjaga
  // tetap SATU nama untuk orang yang sama karena nama adalah kunci
  // penghubung pembayaran, bon, dan setoran.
  const saranTampil = useMemo(() => {
    // Ketik "Klowor (hj" -> saran nama bos yang sudah ada, ketuk jadi
    // "Klowor (Hj. Nani)" (Jamalul 18 Des).
    const kurung = nama.match(/^(.+?)\s*\(([^()]*)$/);
    // Saran bos baru muncul sesudah ada huruf di dalam kurung; baru
    // mengetik "(" saja tidak memunculkan daftar bos.
    if (kurung && !/[A-Za-z]/.test(kurung[2])) return [];
    if (kurung) {
      const q = kunciNama(kurung[2]);
      const bosSet = new Map<string, string>();
      for (const x of saranKunci) if (!bosSet.has(x.bosKunci)) bosSet.set(x.bosKunci, x.bos);
      return [...bosSet.entries()]
        .filter(([bosKunci]) => !q || bosKunci.includes(q))
        .map(([, bos]) => `${kurung[1].trim()} (${bos})`)
        .filter((nm) => nm !== nama)
        .slice(0, 18);
    }
    const q = kunciNama(nama);
    if (!q) return [];
    return saranKunci.filter((x) => x.kunci.includes(q) && x.nm !== nama).slice(0, 18).map((x) => x.nm);
  }, [saranKunci, nama]);

  const ubahQty = (v: string) => { setQty(v); setTotal(formatKetik(String(Math.round(keDesimal(v) * keAngka(harga))))); };
  const ubahHarga = (v: string) => { setHarga(v); setTotal(formatKetik(String(Math.round(keDesimal(qty) * keAngka(v))))); };
  const ubahTotal = (v: string) => {
    setTotal(v);
    const q = keDesimal(qty);
    if (q > 0) setHarga(formatKetik(String(Math.round(keAngka(v) / q))));
  };

  const simpanSiap = () => {
    if (!lapak && !nama.trim()) throw new Error('Nama pengecer belum diisi.');
    const nilai = {
      jenis: lapak ? jenisTrx : 'Lain', pengecer: lapak ? '' : ejaanNama(nama, saranNama),
      qty: keDesimal(qty), harga: keAngka(harga), total: keAngka(total),
      hari: tanggalAmbil || b.hari || undefined,
    };
    const idBaris = idBaru(); const idLama = idLamaBaru(); const barangId = b.id;
    return async () => {
      if (d) await lemparBilaGagal(supabase.from('transaksi_pengecer').update(nilai).eq('id', d.id));
      else await lemparBilaGagalInsert(supabase.from('transaksi_pengecer').insert({ id: idBaris, id_lama: idLama, barang_masuk_id: barangId, ...nilai, dihapus: false }));
    };
  };
  const simpan = jalankan(simpanSiap);
  const simpanLagi = !d ? lanjut(simpanSiap, () => {
    setQtySesi((q) => q + keDesimal(qty));
    setNama(''); setQty(''); setHarga(''); setTotal('');
    requestAnimationFrame(() => (lapak ? qtyRef : namaRef).current?.focus());
  }) : undefined;

  const hapus = d ? () => konfirmasiHapus(`Hapus baris ${jenisAwal === 'Pengecer' ? (d.pengecer || '') : d.jenis} ini?`, () => async () => {
    await lemparBilaGagal(supabase.from('transaksi_pengecer').update({ dihapus: true }).eq('id', d.id));
  }) : undefined;

  return (
    <Kerangka judul={`${d ? 'Edit Pengecer' : 'Tambah Pengecer'} · ${b.nama}`} onClose={tutup(onClose)} onSimpan={simpan} onSimpanLagi={simpanLagi} onHapus={hapus} sibuk={sibuk}>
      {/* Tanpa label "Jenis" — langsung pilihan (permintaan Jamalul
          8 Des 14:20, biar enak). */}
      <View style={{ marginTop: 8 }}>
        <Pilihan
          opsi={[{ nilai: 'Pengecer', label: 'Pengecer' }, { nilai: 'Lapak', label: 'Lapak' }, { nilai: 'Lapak II', label: 'Lapak II' }]}
          nilai={jenisTrx} onPilih={setJenisTrx}
        />
      </View>
      {!lapak ? (<>
        <Label teks="Nama pengecer" />
        <InputTeks autoFocus value={nama} onChangeText={setNama} placeholder="Nama pengecer" refInput={namaRef} onEnter={() => qtyRef.current?.focus()} />
        {saranTampil.length > 0 ? (
          <ScrollView style={{ maxHeight: 96 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            <SaranNama daftar={saranTampil} nilai={nama} onPilih={setNama} grid kolom={3} />
          </ScrollView>
        ) : null}
      </>) : null}
      <View style={s.duaKolom}>
        <View style={{ flex: 1 }}>
          <Label teks="Qty" />
          <InputDesimal autoFocus={lapak} value={qty} onChangeText={ubahQty} placeholder="0" refInput={qtyRef} onEnter={() => hargaRef.current?.focus()} />
        </View>
        <View style={{ flex: 1 }}>
          <Label teks="Harga satuan (Rp)" />
          <InputAngka value={harga} onChangeText={ubahHarga} placeholder="0" refInput={hargaRef} enterTerakhir={!lapak} onEnter={() => { if (lapak) totalRef.current?.focus(); else simpan(); }} />
        </View>
      </View>
      <TouchableOpacity activeOpacity={0.7} onPress={() => ubahQty(formatAngka(Math.max(0, sisaQty)))}>
        <Text style={[s.sisaQty, lewatSisa ? { color: '#e11d48' } : null]} numberOfLines={1}>
          Sisa qty: {formatAngka(Math.max(0, sisaQty))} kg — ketuk untuk isi{lewatSisa ? ` · Melebihi ${formatAngka(qtyIsi - sisaQty)} kg!` : ''}
        </Text>
      </TouchableOpacity>
      <Label teks="Total (Rp)" />
      {lapak
        ? <InputAngka value={total} onChangeText={ubahTotal} placeholder="0" refInput={totalRef} enterTerakhir onEnter={simpan} />
        : <Text style={s.totalTampil}>{formatRupiah(keAngka(total))}</Text>}
      {lapak ? <Text style={s.catatanKecil} numberOfLines={1}>Isi salah satu (harga/total) — sisanya otomatis.</Text> : null}
      {/* Sangat tersembunyi (Jamalul 12 Des 01:20): hanya teks kecil;
          pemilih tanggal baru muncul bila diketuk, atau bila tanggal
          ambilnya memang sudah beda dari tanggal barang. */}
      {ambilBuka || (tanggalAmbil && tanggalAmbil !== b.hari) ? (<>
        <Label teks="Tanggal ambil" />
        <PemilihTanggal nilai={tanggalAmbil} onUbah={setTanggalAmbil} kecil />
      </>) : (
        <TouchableOpacity activeOpacity={0.7} onPress={() => setAmbilBuka(true)} style={{ alignSelf: 'flex-start', paddingVertical: 4 }}>
          <Text style={s.catatanKecil}>Ambil beda hari?</Text>
        </TouchableOpacity>
      )}
    </Kerangka>
  );
}

// ---------- Form Diluar (web type 'diluar') ----------

type ItemForm = { nama: string; berat: string; harga: string };

function FormDiluar({ target, tanggal, semua, onClose, onSaved, onBerubah }: {
  target: Extract<CrudTarget, { jenis: 'diluar' }>; tanggal: string; semua: DataSemua;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const d = target.data;
  const [nama, setNama] = useState(d?.nama ?? '');
  const [mode, setMode] = useState(d?.mode === 'nominal' ? 'Nominal' : 'Rincian');
  const [nominal, setNominal] = useState(d ? formatAngka(Number(d.nominal) || 0) : '');
  const [items, setItems] = useState<ItemForm[]>(
    d?.items?.length
      ? d.items.map((it) => ({ nama: it.nama ?? '', berat: it.berat ?? it.qty ? formatAngka(Number(it.berat ?? it.qty) || 0) : '', harga: formatAngka(Number(it.harga) || 0) }))
      // Tambah baru: langsung muncul 2 baris item (permintaan Jamalul
      // 8 Des 14:29); baris kosong tidak ikut tersimpan (disaring di
      // simpanInti), jadi aman.
      : [{ nama: '', berat: '', harga: '' }, { nama: '', berat: '', harga: '' }],
  );
  const { sibuk, jalankan, lanjut, tutup, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, 'diluar');
  const namaRef = useRef<TextInputInstance>(null);
  const nominalRef = useRef<TextInputInstance>(null);
  const itemRef = useRef<Record<string, TextInputInstance | null>>({});
  const fokusItem = (i: number, k: 'nama' | 'berat' | 'harga') => itemRef.current[`${k}${i}`]?.focus();

  const saranNama = useMemo(() => {
    const set = new Map<string, string>();
    for (const x of semua.diluar) {
      const nm = (x.nama || '').trim();
      if (nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
    }
    for (const t of semua.trx) {
      if (isLapak(t)) continue;
      const nm = (t.pengecer || '').trim();
      if (nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
    }
    return [...set.values()].sort((a, c) => a.localeCompare(c));
  }, [semua]);
  const saranKunci = useMemo(() => saranNama.map((nm) => ({
    nm, kunci: kunciNama(nm), bos: namaInduk(nm), bosKunci: kunciNama(namaInduk(nm)),
  })), [saranNama]);

  // Sama seperti popup Pengecer: saran disaring dari ketikan (datalist web).
  const saranTampil = useMemo(() => {
    // Ketik "Klowor (hj" -> saran nama bos yang sudah ada, ketuk jadi
    // "Klowor (Hj. Nani)" (Jamalul 18 Des).
    const kurung = nama.match(/^(.+?)\s*\(([^()]*)$/);
    // Saran bos baru muncul sesudah ada huruf di dalam kurung; baru
    // mengetik "(" saja tidak memunculkan daftar bos.
    if (kurung && !/[A-Za-z]/.test(kurung[2])) return [];
    if (kurung) {
      const q = kunciNama(kurung[2]);
      const bosSet = new Map<string, string>();
      for (const x of saranKunci) if (!bosSet.has(x.bosKunci)) bosSet.set(x.bosKunci, x.bos);
      return [...bosSet.entries()]
        .filter(([bosKunci]) => !q || bosKunci.includes(q))
        .map(([, bos]) => `${kurung[1].trim()} (${bos})`)
        .filter((nm) => nm !== nama)
        .slice(0, 18);
    }
    const q = kunciNama(nama);
    if (!q) return [];
    return saranKunci.filter((x) => x.kunci.includes(q) && x.nm !== nama).slice(0, 18).map((x) => x.nm);
  }, [saranKunci, nama]);

  const ubahItem = (i: number, k: keyof ItemForm, v: string) =>
    setItems((arr) => arr.map((it, j) => (j === i ? { ...it, [k]: k === 'nama' ? v : k === 'berat' ? formatKetikDesimal(v) : formatKetik(v) } : it)));
  const totalRincian = Math.round(items.reduce((a, it) => a + (keDesimal(it.berat) * keAngka(it.harga)), 0));

  const simpanSiap = () => {
    if (!nama.trim()) throw new Error('Nama belum diisi.');
    const nilai = mode === 'Nominal'
      ? { nama: ejaanNama(nama, saranNama), mode: 'nominal', nominal: keAngka(nominal), items: [] as any[] }
      : {
          nama: ejaanNama(nama, saranNama), mode: 'rincian', nominal: 0,
          items: items.filter((it) => it.nama.trim() || keDesimal(it.berat) > 0 || keAngka(it.harga) > 0).map((it) => ({ nama: it.nama.trim(), berat: keDesimal(it.berat), harga: keAngka(it.harga) })),
        };
    if (nilai.mode === 'rincian' && !nilai.items.length) throw new Error('Isi minimal satu barang rincian.');
    const idBaris = idBaru(); const idLama = idLamaBaru();
    return async () => {
      if (d) await lemparBilaGagal(supabase.from('diluar').update(nilai).eq('id', d.id));
      else await lemparBilaGagalInsert(supabase.from('diluar').insert({ id: idBaris, id_lama: idLama, hari: tanggal, ...nilai, dihapus: false }));
    };
  };
  const simpan = jalankan(simpanSiap);
  const simpanLagi = !d ? lanjut(simpanSiap, () => {
    setNama(''); setNominal(''); setItems([{ nama: '', berat: '', harga: '' }, { nama: '', berat: '', harga: '' }]);
    requestAnimationFrame(() => namaRef.current?.focus());
  }) : undefined;

  const hapus = d ? () => konfirmasiHapus(`Hapus entri Diluar "${d.nama}" ini?`, () => async () => {
    await lemparBilaGagal(supabase.from('diluar').update({ dihapus: true }).eq('id', d.id));
  }) : undefined;

  return (
    <Kerangka judul={d ? 'Edit Diluar' : 'Tambah Diluar'} onClose={tutup(onClose)} onSimpan={simpan} onSimpanLagi={simpanLagi} onHapus={hapus} sibuk={sibuk}>
      <Label teks="Nama" />
      <InputTeks autoFocus value={nama} onChangeText={setNama} placeholder="Ketik nama" refInput={namaRef} onEnter={() => { if (mode === 'Nominal') nominalRef.current?.focus(); else if (items.length) fokusItem(0, 'nama'); else simpan(); }} />
      {saranTampil.length > 0 ? (
        <ScrollView style={{ maxHeight: 96 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <SaranNama daftar={saranTampil} nilai={nama} onPilih={setNama} grid kolom={3} />
        </ScrollView>
      ) : null}
      <Label teks="Mode" />
      <Pilihan opsi={[{ nilai: 'Rincian', label: 'Rincian' }, { nilai: 'Nominal', label: 'Nominal' }]} nilai={mode} onPilih={setMode} />
      {mode === 'Nominal' ? (<>
        <Label teks="Nominal (Rp)" />
        <InputAngka value={nominal} onChangeText={setNominal} placeholder="0" refInput={nominalRef} enterTerakhir onEnter={simpan} />
      </>) : (<>
        {/* Item rincian TANPA kotak per item (permintaan Jamalul
            8 Des 14:37 — kotak antar item membuat popup tinggi):
            satu tabel simpel, label kolom sekali di atas, tiap item
            satu baris isian dengan tombol × di ujung, antar item
            hanya garis rambut. Tetap seragam: gaya tabel sama seperti
            tabel-tabel lain di aplikasi. */}
        <View style={s.itemTabel}>
          <View style={s.tigaKolom}>
            <View style={{ flex: 1.5 }}><Text style={s.itemKolomLabel}>Barang</Text></View>
            <View style={{ flex: 0.8 }}><Text style={s.itemKolomLabel}>Qty</Text></View>
            <View style={{ flex: 1.1 }}><Text style={s.itemKolomLabel}>Harga</Text></View>
            <View style={{ width: 30 }} />
          </View>
          {items.map((it, i) => (
            <View key={i} style={[s.itemBaris, i > 0 ? s.itemBarisPisah : null]}>
              <View style={{ flex: 1.5 }}>
                <InputTeks value={it.nama} onChangeText={(v) => ubahItem(i, 'nama', v)} placeholder="Nama" refInput={(el) => { itemRef.current[`nama${i}`] = el; }} onEnter={() => fokusItem(i, 'berat')} />
              </View>
              <View style={{ flex: 0.8 }}>
                <InputDesimal value={it.berat} onChangeText={(v) => ubahItem(i, 'berat', v)} placeholder="0" refInput={(el) => { itemRef.current[`berat${i}`] = el; }} onEnter={() => fokusItem(i, 'harga')} />
              </View>
              <View style={{ flex: 1.1 }}>
                <InputAngka value={it.harga} onChangeText={(v) => ubahItem(i, 'harga', v)} placeholder="0" refInput={(el) => { itemRef.current[`harga${i}`] = el; }} enterTerakhir={i === items.length - 1} onEnter={() => { if (i < items.length - 1) fokusItem(i + 1, 'nama'); else simpan(); }} />
              </View>
              <TouchableOpacity style={s.itemSilang} onPress={() => setItems((arr) => arr.filter((_, j) => j !== i))} activeOpacity={0.7}>
                <Text style={s.itemSilangTeks}>×</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
        <TouchableOpacity style={s.btnItem} activeOpacity={0.8} onPress={() => setItems((arr) => [...arr, { nama: '', berat: '', harga: '' }])}>
          <Text style={s.btnItemTeks}>+ Tambah item</Text>
        </TouchableOpacity>
        <Text style={s.totalBaris}>Total: {formatRupiah(totalRincian)}</Text>
      </>)}
    </Kerangka>
  );
}

// ---------- Form Bayar (web type 'bayar', kind 'orang') ----------

interface ItemBayar {
  key: string; side: 'P' | 'D'; rid: string; hari: string;
  sisa: number; total: number; status: string; label: string;
}

/** Port bayarStatus() web. */
function statusBayar(jenis: string, j: number, target: number, adaPilihan: boolean, potongan: boolean) {
  if (jenis !== 'Lunas') {
    if (j <= 0) return { teks: '-', ok: false, bisaPotongan: false, selisih: 0 };
    if (target <= 0) return { teks: 'Tidak ada tagihan', ok: false, bisaPotongan: false, selisih: 0 };
    if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih: 0 };
    return { teks: 'TU', ok: true, bisaPotongan: false, selisih: 0 };
  }
  const selisih = target - j;
  if (!adaPilihan) return { teks: 'Pilih transaksi', ok: false, bisaPotongan: false, selisih: 0 };
  if (target === 0 && j === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0 };
  // Jumlah 0 pun boleh bila seluruh sisa mau dipotong habis (kasus
  // transaksi yang sudah tertutup TU sebagian — dilaporkan Jamalul
  // 8 Des 19:26): kotak disc tetap muncul, Lunas lewat discPas.
  if (j <= 0) return { teks: target > 0 ? `Kurang ${formatRupiah(target)}` : '-', ok: false, bisaPotongan: target > 0, selisih: target };
  if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih: 0 };
  if (selisih === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0 };
  // Batas potongan < Rp50.000 web dilepas di aplikasi (keputusan
  // Jamalul 8 Des 18:50): selisih berapa pun bisa jadi potongan.
  return { teks: potongan ? 'Lunas' : `Kurang ${formatRupiah(selisih)}`, ok: potongan, bisaPotongan: true, selisih };
}

function FormBayar(props: {
  target: Extract<CrudTarget, { jenis: 'bayar' }>; semua: DataSemua;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const [siap, setSiap] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSiap(true), 30); return () => clearTimeout(t); }, []);
  // Nama kosong/hanya tanda baca tidak punya kunci grup: pembayaran
  // untuk nama seperti itu akan menggabungkan semua baris tak bernama
  // jadi satu bon. Blokir di sini, jangan buka form Bayar-nya.
  if (!kunciGrup(props.target.nama)) {
    return (
      <Kerangka judul="Pembayaran" onClose={props.onClose} onSimpan={() => {}} simpanDisabled sibuk={false}>
        <Text style={{ textAlign: 'center', color: '#be123c', fontWeight: '700', paddingVertical: 24 }}>
          Nama pembeli masih kosong atau hanya tanda baca. Isi nama yang benar dulu lewat Edit barisnya, baru catat pembayaran.
        </Text>
      </Kerangka>
    );
  }
  if (!siap) {
    return (
      <Kerangka judul={`Pembayaran - ${props.target.nama}`} onClose={props.onClose} onSimpan={() => {}} simpanDisabled sibuk={false}>
        <Text style={{ textAlign: 'center', color: '#64748b', paddingVertical: 24 }}>Memuat…</Text>
      </Kerangka>
    );
  }
  return <FormBayarIsi {...props} />;
}

function FormBayarIsi({ target, semua, onClose, onSaved, onBerubah }: {
  target: Extract<CrudTarget, { jenis: 'bayar' }>; semua: DataSemua;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const nama = namaInduk(target.nama);
  const k = kunciGrup(nama);
  const { sibuk, jalankan, lanjut, tutup } = pakaiSimpan(onSaved, onBerubah, ['pembayaran', 'pembayaran_rincian']);

  const [editIds, setEditIds] = useState<string[] | null>(null);
  const [tgl, setTgl] = useState(hariIniISO());
  const [jumlah, setJumlah] = useState('');
  const [metode, setMetode] = useState('Cash');
  const [jenis, setJenis] = useState('Lunas');
  const [potongan, setPotongan] = useState(false);
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  // Potongan per transaksi yang diisi sendiri oleh Jamalul (keputusan
  // 8 Des 18:42): kunci item -> teks nominal potongan untuk item itu.
  const [disc, setDisc] = useState<Record<string, string>>({});

  // Semua grup pembayaran orang ini (satu pembayaran bisa dua baris
  // P & D dengan grup_id sama) — dipakai mencari grup yang diedit.
  const grups = useMemo(() => {
    const map = new Map<string, Pembayaran[]>();
    for (const p of semua.pembayaran) {
      if (kunciGrup(p.nama) !== k) continue;
      if (p.kind !== 'P' && p.kind !== 'D') continue;
      const gk = p.grup_id ?? p.id;
      if (!map.has(gk)) map.set(gk, []);
      map.get(gk)!.push(p);
    }
    return [...map.entries()]
      .map(([gk, rows]) => ({ gk, rows, tgl: rows[0].tgl ?? '', total: rows.reduce((a, r) => a + (Number(r.jumlah) || 0), 0) }))
      .sort((a, b) => (b.tgl || '').localeCompare(a.tgl || ''));
  }, [semua.pembayaran, k]);

  // Riwayat pembayaran yang DITAMPILKAN dibatasi SATU SIKLUS tagihan,
  // persis riwayatBayarModal() web (koreksi Jamalul 8 Des 12:47 —
  // sebelumnya seluruh riwayat orang itu muncul): siklus dari baris
  // yang diklik (fokus), atau siklus yang masih terbuka, atau siklus
  // terakhir bila semua sudah lunas. Alokasi penuh (termasuk grup yang
  // sedang diedit) dipakai untuk nomor siklusnya.
  const alokPenuh = useMemo(
    () => buatAlokasi(semua.pembayaran, semua.trx, semua.diluar),
    [semua],
  );
  // Total grup yang DITAMPILKAN harus uang sebenarnya, sama seperti
  // isian Jumlah saat grup itu diedit. Baris pecahan pelunasan item
  // tertutup TU menyimpan jumlah = total - disc (pembukuan konversi
  // TU), jadi jumlah mentah baris-barisnya terlihat lebih besar dari
  // uang yang dibayar — membingungkan Jamalul 9 Des 00:45 (riwayat
  // Rp 3.574.000 padahal Jumlah Rp 1.950.000). Kurangi bagian
  // konversi itu: baris Lunas penutup item tertutup TU hanya
  // terhitung sebesar uang yang benar-benar teralokasi darinya.
  const grupsTampil = useMemo(() => grups.map((g) => {
    let total = g.total;
    // Baris TU saldo (kelebihan potongan transaksi tertutup TU,
    // disimpan se-grup dengan pelunasannya) bukan uang tunai baru:
    // uangnya sudah masuk sebagai TU sebelumnya, jadi tidak
    // dihitung ke total grup yang tampil.
    if (g.rows.some((r) => r.niat === 'Lunas')) {
      for (const r of g.rows) if (r.niat === 'TU' && (Number(r.jumlah) || 0) > 0) total -= Number(r.jumlah) || 0;
    }
    for (const r of g.rows) {
      if (r.niat !== 'Lunas' || (r.target_ids ?? []).length !== 1) continue;
      const a = (r.kind === 'D' ? alokPenuh.diluar : alokPenuh.trx).get((r.target_ids ?? [])[0]);
      if (!a || a.lunasPayId !== r.id || !a.rincian.some((x) => x.jenis === 'TU')) continue;
      const teralokasi = a.rincian.filter((x) => x.payId === r.id && x.jenis === 'Lunas').reduce((s2, x) => s2 + x.jumlah, 0);
      const j = Number(r.jumlah) || 0;
      if (teralokasi < j) total -= j - teralokasi;
    }
    return { ...g, total };
  }), [grups, alokPenuh]);
  const riwayat = useMemo(() => {
    // Satu siklus utuh lintas sisi Pengecer/Diluar (riwayatGrupIds di
    // hitung.ts, audit 21 Des temuan 3): fokus Diluar tetap menampilkan
    // TU Pengecer siklus itu dan sebaliknya, tanpa menyeret siklus lain.
    const inti = riwayatGrupIds(semua.pembayaran, semua.trx, semua.diluar, alokPenuh, k, target.fokus);
    return grupsTampil.filter((g) => inti.has(g.gk));
  }, [semua, alokPenuh, grupsTampil, k, target.fokus]);

  // Alokasi dihitung TANPA grup yang sedang diedit (port editBayarOrang
  // web) agar sisa tagihannya benar. Pembayaran sesudah grup itu yang
  // di data penuh tidak menyentuh transaksi grup ini adalah untuk
  // siklus berikutnya (kasus P. Eman: TU 14 Des untuk transaksi
  // 7 Des, bukan 5-6 Des yang dilunasi 9 Des) — jangan mengalir ke
  // transaksi yang diedit hanya karena grupnya sedang dikeluarkan
  // dari hitungan. Berlaku TU (termasuk tanggal sama) dan pelunasan
  // sesudahnya; pembayaran yang memang menyentuh transaksi grup ini
  // di data penuh tetap dihitung. Dipakai daftar centang DAN isian
  // Jumlah masukEdit — dua-duanya harus hitungan yang sama, kalau
  // tidak baris pertama terbaca baris konversi TU dan Jumlah kurang.
  const alokasiTanpaGrupEdit = (ids: string[]) => {
    const rows = semua.pembayaran.filter((p) => ids.includes(p.id));
    return buatAlokasi(pembayaranTanpaGrupEdit(semua.pembayaran, rows, alokPenuh, k), semua.trx, semua.diluar);
  };
  const alok = useMemo(
    () => (editIds ? alokasiTanpaGrupEdit(editIds) : buatAlokasi(semua.pembayaran, semua.trx, semua.diluar)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [semua, editIds, alokPenuh],
  );

  const items = useMemo<ItemBayar[]>(() => {
    // Tanggal di daftar centang = tanggal BARANG, seperti tampilan
    // Penjualan tempat popup ini dibuka. Kolom `hari` transaksi adalah
    // tanggal ambil dan hanya dipakai Bon/Cetak Bon; memakai itu di
    // sini membuat baris yang tampil di Penjualan tanggal 1 berlabel
    // tanggal 2 di daftar centang.
    const hariBarang = new Map(semua.barang.map((b) => [b.id, b.hari]));
    const namaBarangById = new Map(semua.barang.map((b) => [b.id, b.nama]));
    const hariTrx = (t: (typeof semua.trx)[number]) => hariBarang.get(t.barang_masuk_id ?? '') || t.hari || '';
    const out: ItemBayar[] = [];
    for (const t of semua.trx) {
      if (kunciGrup(t.pengecer) !== k || isLapak(t)) continue;
      const a = alok.trx.get(t.id);
      if (!a || a.lunas) continue;
      const sisa = sisaTrx(t, alok);
      if (sisa <= 0 && a.status !== 'TU') continue;
      const bNama = namaBarangById.get(t.barang_masuk_id ?? '') ?? '-';
      out.push({ key: 'P' + t.id, side: 'P', rid: t.id, hari: hariTrx(t), sisa, total: Number(t.total) || 0, status: a.status, label: `${formatTanggal(hariTrx(t))} · ${bNama}` });
    }
    for (const x of semua.diluar) {
      if (kunciGrup(x.nama) !== k) continue;
      const a = alok.diluar.get(x.id);
      if (!a || a.lunas) continue;
      const sisa = sisaDiluar(x, alok);
      if (sisa <= 0 && a.status !== 'TU') continue;
      const labelBarang = (x.items ?? []).map((i) => i.nama).filter(Boolean).join(', ') || 'Diluar';
      out.push({ key: 'D' + x.id, side: 'D', rid: x.id, hari: x.hari ?? '', sisa, total: totalDiluar(x), status: a.status, label: `${formatTanggal(x.hari)} · ${labelBarang}` });
    }
    const hasil = out.sort((a, b) => (a.hari || '').localeCompare(b.hari || ''));
    // Kontanan berdiri sendiri per transaksi (keputusan Jamalul
    // 8 Des 16:19): popup Bayar Kontanan hanya mengurus transaksi yang
    // diketuk, bukan seluruh tagihan bernama Kontanan.
    if (k === 'kontanan' && target.fokus && !editIds) {
      return hasil.filter((i) => i.side === target.fokus!.side && i.rid === target.fokus!.id);
    }
    // Mode edit: daftar centang WAJIB memuat transaksi milik grup
    // yang diedit itu sendiri (dari target_ids, rincian alokasi, dan
    // pembayaran penutup item) — transaksi itulah subjek editnya
    // (keluhan Jamalul 9 Des 00:14: yang muncul malah transaksi
    // belum lunas lain, transaksi pembayaran ini tidak muncul).
    // Tambahannya hanya transaksi terbuka dari siklus yang sama;
    // transaksi siklus lain tidak ikut tercampur.
    if (editIds) {
      const idSet = new Set(editIds);
      const grupRows = semua.pembayaran.filter((p) => idSet.has(p.id));
      // Baris TU saldo se-grup pelunasan mengalir ke transaksi
      // berikutnya; transaksi itu bukan subjek edit grup ini.
      const saldoIds = idSaldoTuGrup(grupRows);
      // Item grup dari alokasi penuh, bukan hanya target_ids: grup
      // warisan tanpa target tetap memuat transaksinya (temuan 2).
      const kunciItem = kunciItemGrup(grupRows, alokPenuh);
      const adaKunci = new Set(hasil.map((i) => i.key));
      const milik: ItemBayar[] = [];
      for (const key of kunciItem) {
        if (adaKunci.has(key)) continue;
        const side = key.slice(0, 1) as 'P' | 'D';
        const rid = key.slice(1);
        if (side === 'P') {
          const t = semua.trx.find((x) => x.id === rid);
          const a = alok.trx.get(rid);
          if (!t || !a) continue;
          const bNama = namaBarangById.get(t.barang_masuk_id ?? '') ?? '-';
          milik.push({ key, side, rid, hari: hariTrx(t), sisa: sisaTrx(t, alok), total: Number(t.total) || 0, status: a.lunas ? (a.rincian.some((r) => r.jenis === 'TU') ? 'TU' : 'Belum') : a.status, label: `${formatTanggal(hariTrx(t))} · ${bNama}` });
        } else {
          const x = semua.diluar.find((xx) => xx.id === rid);
          const a = alok.diluar.get(rid);
          if (!x || !a) continue;
          const labelBarang = (x.items ?? []).map((i) => i.nama).filter(Boolean).join(', ') || 'Diluar';
          milik.push({ key, side, rid, hari: x.hari ?? '', sisa: sisaDiluar(x, alok), total: totalDiluar(x), status: a.lunas ? (a.rincian.some((r) => r.jenis === 'TU') ? 'TU' : 'Belum') : a.status, label: `${formatTanggal(x.hari)} · ${labelBarang}` });
        }
      }
      // Siklus grup HANYA dari pembayaran grup itu sendiri
      // (siklusBayar). Nomor siklus item dari alokasi penuh TIDAK
      // dipakai: item yang tidak tertutup penuh oleh grup ini
      // terpecah ke siklus berikutnya bersama transaksi baru, dan
      // siklus itemnya akan menyeret transaksi siklus lain masuk
      // daftar edit (terbukti di uji simulasi pola Haryanto).
      const siklusGrup = new Set<number>();
      for (const id of editIds) { if (saldoIds.has(id)) continue; for (const no of alokPenuh.siklusBayar.get(id) ?? []) siklusGrup.add(no); }
      const sesiklus = siklusGrup.size ? hasil.filter((i) => {
        const a = (i.side === 'P' ? alokPenuh.trx : alokPenuh.diluar).get(i.rid);
        return !!a && a.siklusNo != null && siklusGrup.has(a.siklusNo);
      }) : [];
      const gabung = [...milik, ...hasil.filter((i) => kunciItem.has(i.key))];
      // Kontanan per transaksi: daftar edit hanya transaksi fokusnya,
      // nomor siklus per item tidak boleh menyeret Kontanan lain.
      if (k === 'kontanan') {
        const fokusKey = target.fokus ? target.fokus.side + target.fokus.id : null;
        return gabung.filter((i) => !fokusKey || i.key === fokusKey)
          .sort((a, b) => (a.hari || '').localeCompare(b.hari || ''));
      }
      const tambahan = sesiklus.length ? sesiklus.filter((i) => !kunciItem.has(i.key)) : (gabung.length ? [] : hasil);
      return [...gabung, ...tambahan].sort((a, b) => (a.hari || '').localeCompare(b.hari || ''));
    }
    return hasil;
  }, [semua, alok, alokPenuh, k, target.fokus, editIds]);

  const resetForm = (hapusIds?: string[]) => {
    setEditIds(null); setTgl(hariIniISO()); setJumlah(''); setMetode('Cash');
    setJenis('Lunas'); setPotongan(false); setDisc({});
    // Form Bayar baru sesudah Batal edit/Hapus grup mencentang tagihan
    // terbuka yang SEBENARNYA (audit 21 Des temuan 5), bukan daftar
    // item mode edit yang masih tersimpan di `items`. Sesudah Hapus,
    // alokasinya dihitung tanpa grup yang baru dihapus agar tagihan
    // yang terbuka lagi ikut tercentang walau data layar belum segar.
    const alokBaru = hapusIds?.length
      ? buatAlokasi(semua.pembayaran.filter((p) => !hapusIds.includes(p.id)), semua.trx, semua.diluar)
      : alokPenuh;
    setPilih(kunciTerbuka(semua.trx, semua.diluar, alokBaru, k, target.fokus));
  };

  const masukEdit = (rows: Pembayaran[]) => {
    const first = rows.find((r) => r.niat === 'Lunas') ?? rows[0];
    setEditIds(rows.map((r) => r.id));
    setTgl(first.tgl ?? hariIniISO());
    // Kolom Jumlah harus KEISI uang sebenarnya grup ini saat Edit
    // Bayar dibuka (permintaan Jamalul 9 Des 00:49). Yang tidak
    // dihitung hanya baris konversi TU: penutup item yang pada
    // alokasi-tanpa-grup sudah tertutup TU penuh (sisa 0) — baris
    // itu pembukuan, bukan uang. Baris uang untuk item tertutup TU
    // SEBAGIAN tetap dihitung penuh; saringan lama berbasis "item
    // punya rincian TU" keliru melewatkan baris uang seperti itu
    // sehingga isian Jumlah bisa kurang/kosong.
    const alokEdit = alokasiTanpaGrupEdit(rows.map((r) => r.id));
    const adaLunas = rows.some((r) => r.niat === 'Lunas');
    const barisKonversi = (r: Pembayaran) => {
      const tIds = r.target_ids ?? [];
      // TU saldo positif se-grup pelunasan bukan uang tunai grup
      // ini. Baris TU negatif adalah penyeimbang potongan TU yang
      // menutup selisih Jumlah, jadi tetap dihitung agar isian
      // Jumlah = uang tunai persis (kasus H. SK 17 Des 12:42).
      if (r.niat === 'TU') return adaLunas && (Number(r.jumlah) || 0) > 0;
      if (tIds.length !== 1) return false;
      const side = r.kind === 'D' ? 'D' : 'P';
      const a = (side === 'P' ? alokEdit.trx : alokEdit.diluar).get(tIds[0]);
      if (!a || a.status !== 'TU') return false;
      const sisa = side === 'P'
        ? (() => { const t = semua.trx.find((x) => x.id === tIds[0]); return t ? sisaTrx(t, alokEdit) : 1; })()
        : (() => { const x = semua.diluar.find((xx) => xx.id === tIds[0]); return x ? sisaDiluar(x, alokEdit) : 1; })();
      return sisa <= 0;
    };
    // Dibulatkan: total lama bisa berkoma desimal ("1.234,5") dan
    // kolom angka membuang koma sehingga terbaca 10x lipat.
    setJumlah(formatAngka(Math.round(rows.reduce((a, r) => (barisKonversi(r) ? a : a + (Number(r.jumlah) || 0)), 0))));
    // Metode lama bisa tertulis 'TF'/'tf'/'Tf': semuanya Tf, jangan
    // berubah jadi Cash hanya karena dibuka di Edit Bayar.
    setMetode(/^tf$/i.test(String(first.metode || '').trim()) ? 'Tf' : 'Cash');
    setJenis(rows.some((r) => r.niat === 'Lunas') ? 'Lunas' : 'TU');
    setPotongan(!!first.potongan);
    // Centangan dari transaksi yang benar-benar ditutup grup ini
    // menurut alokasi, bukan hanya target_ids: grup warisan web tanpa
    // target (pelunasan/TU/Kontanan) dulu tidak mencentang apa pun
    // sehingga editnya tidak bisa jalan (audit 21 Des temuan 2).
    // Kontanan tetap per transaksi fokusnya.
    let tercentang = kunciItemGrup(rows, alokPenuh);
    if (k === 'kontanan' && target.fokus) {
      const fokusKey = target.fokus.side + target.fokus.id;
      tercentang = new Set(tercentang.has(fokusKey) ? [fokusKey] : []);
    }
    setPilih(tercentang);
    // Isi ulang potongan per transaksi grup ini, hanya untuk item
    // tercentang — potongan item lain tidak ikut terisi.
    const d0: Record<string, string> = {};
    for (const [key, nilai] of discGrup(rows, alokPenuh, tercentang)) d0[key] = formatAngka(Math.round(nilai));
    setDisc(d0);
  };

  // Dibuka dari tombol Edit Bayar: langsung masuk mode edit grup itu.
  useEffect(() => {
    if (!target.editGrup) return;
    const g = grups.find((x) => x.gk === target.editGrup);
    if (g) masukEdit(g.rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const j = keAngka(jumlah);
  const terpilih = items.filter((i) => pilih.has(i.key));
  // Target pelunasan = SISA SEBENARNYA, TU sudah terhitung (total
  // tagihan dikurangi pembayaran TU yang sudah masuk) — keluhan
  // Jamalul 8 Des 21:04: "Isi sisa kok semua transaksi, TU-nya ga
  // keitung". Item tertutup TU penuh menyumbang 0; totalnya hanya
  // jadi batas disc pelunasannya.
  // Uang selalu rupiah bulat: sisa lama berkoma desimal dibulatkan
  // di target, agar Isi sisa tidak terbaca 10x lipat di kolom angka.
  const targetJumlah = Math.round(jenis === 'Lunas' ? terpilih.reduce((a, i) => a + i.sisa, 0) : items.reduce((a, i) => a + i.sisa, 0));
  const st = statusBayar(jenis, j, targetJumlah, terpilih.length > 0, potongan);
  // Penjaga tanggal bayar (audit 21 Des temuan 7): tanggal yang
  // dimundurkan melewati tanggal barang/TU penutupnya (Lunas) atau
  // pelunasan siklus sebelumnya (TU) membuat uang menggantung di
  // mesin alokasi. Simpan diblokir dengan keterangan pendek; tanggal
  // sama persis tetap boleh.
  const batasTgl = (() => {
    const hariMesin = new Map<string, string>([
      ...semua.trx.map((t) => ['P' + t.id, t.hari || ''] as const),
      ...semua.diluar.map((x) => ['D' + x.id, x.hari || ''] as const),
    ]);
    const tglTuPenutup = terpilih.flatMap((i) =>
      ((i.side === 'P' ? alok.trx : alok.diluar).get(i.rid)?.rincian ?? [])
        .filter((r) => r.jenis === 'TU').map((r) => r.tgl));
    const editRows = editIds ? semua.pembayaran.filter((pp) => editIds.includes(pp.id)) : [];
    const tglEditAwal = editRows.reduce((a, pp) => ((pp.tgl ?? '') > a ? (pp.tgl ?? '') : a), '');
    const itemEdit = editRows.length ? kunciItemGrup(editRows, alokPenuh) : new Set<string>();
    const tglPelunasanLainTerakhir = semua.pembayaran
      .filter((pp) => kunciGrup(pp.nama) === k && pp.niat === 'Lunas'
        && !(editIds ?? []).includes(pp.id)
        && (!tglEditAwal || (pp.tgl ?? '') < tglEditAwal)
        && ![...(alokPenuh.perBayar.get(pp.id) ?? []), ...(pp.target_ids ?? [])]
          .some((id) => itemEdit.has((pp.kind === 'D' ? 'D' : 'P') + id)))
      .reduce((a, pp) => ((pp.tgl ?? '') > a ? (pp.tgl ?? '') : a), '');
    return batasTanggalBayar({
      jenis, kunci: k,
      hariItemTerpilih: terpilih.map((i) => hariMesin.get(i.key) ?? ''),
      tglTuPenutup, tglPelunasanLainTerakhir,
    });
  })();
  const tglTerlaluAwal = !!batasTgl && !!tgl && tgl < batasTgl && (jenis === 'Lunas' ? terpilih.length > 0 : items.length > 0);
  // Potongan per transaksi: total disc yang diisi harus PAS menutup
  // selisih agar status Lunas; disc per item tak boleh melebihi sisanya.
  // Model Jamalul (ditegaskan 8 Des 21:16): sisa sebenarnya (TU
  // terhitung) 9.625.000, Jumlah diisi 9.600.000 -> selisih 25.000
  // itulah potongannya, tinggal dibagi ke transaksi mana pun yang
  // dicentang (bersisa maupun tertutup TU). Jadi disc SATU keranjang:
  // total disc harus pas = selisih; batas per item = sisa (item
  // bersisa) atau total (item tertutup TU). Selama selisih belum
  // tertutup disc, Simpan TIDAK aktif.
  const discDi = (i: ItemBayar) => keAngka(disc[i.key] ?? '');
  const adaTuPenuh = terpilih.some((i) => i.sisa <= 0 && i.status === 'TU');
  const totalDisc = terpilih.reduce((a, i) => a + discDi(i), 0);
  const discValid = terpilih.every((i) => discDi(i) <= (i.sisa > 0 ? i.sisa : i.status === 'TU' ? i.total : 0));
  const bisaDisc = jenis === 'Lunas' && terpilih.length > 0 && (st.bisaPotongan || adaTuPenuh);
  // Model Jamalul 17 Des 07:03 + 12:42, ditegaskan tanpa saldo
  // 17 Des 20:05: potongan di transaksi tertutup TU menutup selisih
  // (sisa - Jumlah) bersama potongan item bersisa — tidak dobel, dan
  // total potongan harus pas persis dengan selisih (kurang/lebih
  // sama-sama Simpan mati). Jumlah tunai tersimpan persis.
  const discTuForm = terpilih.filter((i) => i.sisa <= 0).reduce((a, i) => a + discDi(i), 0);
  const discPas = discValid && jenis === 'Lunas' && terpilih.length > 0
    && j <= targetJumlah && totalDisc === st.selisih;
  const stDasar = discPas && totalDisc > 0
    ? { ...st, teks: 'Lunas', ok: true }
    : jenis === 'Lunas' && terpilih.length > 0 && totalDisc !== st.selisih
      ? { ...st, teks: totalDisc > st.selisih ? `Lebih ${formatRupiah(totalDisc - st.selisih)}` : `Kurang ${formatRupiah(st.selisih - totalDisc)}`, ok: false }
      : st;
  const stEfektif = tglTerlaluAwal ? { ...stDasar, teks: 'Tanggal terlalu awal', ok: false } : stDasar;
  // Pelunasan yang menyertakan item tertutup TU penuh selalu memakai
  // jalur pecah per transaksi (termasuk konversi tanpa potongan,
  // agar pembayaran penandanya benar-benar tersimpan).
  const pakaiSplit = (totalDisc > 0 && stEfektif.ok) || (jenis === 'Lunas' && adaTuPenuh && stEfektif.ok);
  const taruhTerakhir = () => {
    if (!terpilih.length || st.selisih <= 0) return;
    const bersisa = terpilih.filter((i) => i.sisa > 0);
    const terakhir = bersisa[bersisa.length - 1] ?? terpilih[terpilih.length - 1];
    const d1: Record<string, string> = {};
    // Potongan transaksi tertutup TU yang sudah diisi dipertahankan;
    // sisanya ditaruh di transaksi bersisa terakhir.
    for (const i of terpilih) if (i.sisa <= 0 && discDi(i) > 0) d1[i.key] = disc[i.key];
    d1[terakhir.key] = formatAngka(Math.round(Math.max(0, st.selisih - discTuForm)));
    setDisc(d1);
  };

  // Hapus grup lewat RPC atomik (disetujui Jamalul 22 Des 2026):
  // pembayaran + rinciannya dihapus lunak dalam satu transaksi
  // server. Fallback batch lama hanya bila RPC belum diterapkan:
  // pembayaran dihapus dulu, rincian sesudahnya, dicoba dua kali.
  const hapusGrupTulis = async (ids: string[]) => {
    const rpc = await rpcHapusGrupPembayaran(ids);
    if (rpc.ok) return;
    await lemparBilaGagal(supabase.from('pembayaran').update({ dihapus: true }).in('id', ids));
    try {
      await lemparBilaGagal(supabase.from('pembayaran_rincian').update({ dihapus: true }).in('pembayaran_id', ids));
    } catch {
      await supabase.from('pembayaran_rincian').update({ dihapus: true }).in('pembayaran_id', ids);
    }
  };

  const hapusGrup = (rows: Pembayaran[], total: number) => {
    Alert.alert('Hapus pembayaran', `Hapus pembayaran ${formatRupiah(total)} untuk "${nama}" ini?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive',
        // Form langsung reset ke tagihan terbuka sebenarnya; hapus
        // grupnya jalan di antrean. Centang/disc/Jumlah lama tidak
        // menempel ke keadaan sesudah penghapusan.
        onPress: lanjut(
          () => { const ids = rows.map((r) => r.id); return async () => { await hapusGrupTulis(ids); }; },
          () => resetForm(rows.map((r) => r.id)),
        ),
      },
    ]);
  };

  const simpan = jalankan(() => {
    if (!k) throw new Error('Nama pembeli kosong atau hanya tanda baca.');
    if (!stEfektif.ok) throw new Error(`Belum bisa disimpan — status: ${stEfektif.teks}.`);
    // Simpan grup lewat RPC atomik (disetujui Jamalul 22 Des 2026):
    // baris baru + rincian + hapus grup lama satu transaksi server,
    // semua jadi atau semua batal. Fallback batch lama (insert batch
    // + hapus grup lama + rollback lunak) hanya bila RPC belum
    // diterapkan di Supabase.
    const barisBaru: Array<Record<string, unknown>> = [];
    const rincianBaru: Array<Record<string, unknown>> = [];
    if (pakaiSplit) {
      // Potongan diatur sendiri per transaksi: simpan sebagai
      // pembayaran terpisah per transaksi dalam SATU grup (tiap baris
      // target_ids=[item itu], jumlah = sisa - disc item, flag
      // potongan bila disc > 0) — web membaca hasilnya sama persis.
      // Item tertutup TU penuh: jumlah = total - disc (mesin
      // mereklasifikasi selisihnya dari TU menjadi potongan); tanpa
      // disc, jumlah 0 sebagai penanda konversi TU -> Lunas.
      const grupId = idBaru();
      // Potongan di transaksi tertutup TU tetap boleh (Jamalul
      // 17 Des 06:49), tapi tidak mengurangi uang tunai: Jumlah
      // yang diisi tersimpan persis, tanpa menggeser potongan ke
      // transaksi lain.
      const discTu = terpilih.filter((i) => i.sisa <= 0).reduce((a, i) => a + discDi(i), 0);
      for (const it of terpilih) {
        const d = discDi(it);
        const tuPenuh = it.sisa <= 0 && it.status === 'TU';
        const bayarItem = tuPenuh ? it.total - d : it.sisa - d;
        if (!tuPenuh && bayarItem <= 0 && d <= 0) continue;
        const jumlahTulis = tuPenuh && d <= 0 ? 0 : bayarItem;
        const payId = idBaru();
        barisBaru.push({
          id: payId, id_lama: idLamaBaru(), grup_id: grupId, kind: it.side, nama,
          tgl, jumlah: jumlahTulis, metode, niat: 'Lunas', potongan: d > 0,
          target_ids: [it.rid], dihapus: false,
        });
        if (jumlahTulis > 0) {
          // Tabel pembayaran_rincian TIDAK punya kolom id_lama/id
          // buatan — bentuk insert persis supabase-write.js web.
          rincianBaru.push({
            pembayaran_id: payId, transaksi_id: it.rid, jenis_transaksi: it.side, jumlah: jumlahTulis,
          });
        }
      }
      const discSisaSimpan = terpilih.filter((i) => i.sisa > 0).reduce((a, i) => a + discDi(i), 0);
      const selisihSimpan = Math.max(0, targetJumlah - j);
      // Baris penyeimbang negatif sebesar potongan TU yang menutup
      // selisih, agar nominal tampil = uang tunai persis. (Variabel
      // saldoBerikutnya di bawah selalu 0 pada model tanpa saldo —
      // total potongan wajib pas selisih — dan dipertahankan hanya
      // sebagai penjaga bentuk baris lama.)
      const penyeimbang = Math.min(discTu, Math.max(0, selisihSimpan - discSisaSimpan));
      const saldoBerikutnya = Math.max(0, discSisaSimpan + discTu - selisihSimpan);
      for (const jumlahTu of [-penyeimbang, saldoBerikutnya]) {
        if (jumlahTu === 0) continue;
        barisBaru.push({
          id: idBaru(), id_lama: idLamaBaru(), grup_id: grupId, kind: 'P', nama,
          tgl, jumlah: jumlahTu, metode, niat: 'TU', potongan: false,
          target_ids: [], dihapus: false,
        });
      }
    } else {
      const pakai = (jenis === 'Lunas' ? terpilih : items).slice();
      let sisaUang = j;
      const bagian = new Map<string, number>();
      for (const it of pakai) {
        const bgn = Math.min(sisaUang, it.sisa);
        if (bgn > 0) { bagian.set(it.key, bgn); sisaUang -= bgn; }
      }
      const grupId = idBaru();
      for (const side of ['P', 'D'] as const) {
        const sub = pakai.filter((i) => i.side === side);
        const jumlahSide = sub.reduce((a, i) => a + (bagian.get(i.key) || 0), 0);
        if (!sub.length || jumlahSide <= 0) continue;
        const payId = idBaru();
        barisBaru.push({
          id: payId, id_lama: idLamaBaru(), grup_id: grupId, kind: side, nama,
          tgl, jumlah: jumlahSide, metode, niat: jenis,
          potongan: jenis === 'Lunas' ? potongan : false,
          // Untuk Kontanan, TU pun diikat ke transaksinya lewat target_ids
          // agar tidak menyebar ke Kontanan lain (orangnya beda-beda).
          target_ids: jenis === 'Lunas' || k === 'kontanan' ? sub.map((i) => i.rid) : [],
          dihapus: false,
        });
        if (jenis === 'Lunas') {
          for (const it of sub) {
            const bgn = bagian.get(it.key) || 0;
            if (bgn <= 0) continue;
            rincianBaru.push({
              pembayaran_id: payId, transaksi_id: it.rid, jenis_transaksi: side, jumlah: bgn,
            });
          }
        }
      }
    }
    const idBaruSemua = barisBaru.map((r) => r.id as string);
    const editIdsSnapshot = editIds ? [...editIds] : null;
    return async () => {
      const rollbackBaru = async () => {
        if (!idBaruSemua.length) return;
        try { await hapusGrupTulis(idBaruSemua); } catch { /* best effort */ }
      };
      // RPC di luar try rollback: bila jawabannya hilang di jalan,
      // hasilnya tidak diketahui dan baris baru TIDAK boleh dibersihkan
      // (bisa saja transaksinya sudah jadi di server). Coba lagi dari
      // peringatan gagal memakai id baris yang sama persis.
      const rpc = barisBaru.length
        ? await rpcSimpanGrupPembayaran(barisBaru, rincianBaru, editIdsSnapshot ?? [])
        : { ok: false, belumAda: true };
      try {
        if (!rpc.ok) {
          if (barisBaru.length) {
            // Coba lagi sesudah rollback lunak: hidupkan lagi baris
            // yang sama (id tetap), insert dobelnya diabaikan.
            await supabase.from('pembayaran').update({ dihapus: false }).in('id', idBaruSemua);
            await lemparBilaGagalInsert(supabase.from('pembayaran').insert(barisBaru));
          }
          if (rincianBaru.length) {
            // Rincian tidak punya id sendiri: coba lagi sesudah
            // insert pertama sebenarnya masuk tidak boleh menggandakan
            // rincian, jadi hapus lunak rincian baris baru dulu.
            await supabase.from('pembayaran_rincian').update({ dihapus: true })
              .in('pembayaran_id', idBaruSemua);
            await lemparBilaGagal(supabase.from('pembayaran_rincian').insert(rincianBaru));
          }
          // Grup lama dihapus sesudah baris baru utuh.
          if (editIdsSnapshot) await hapusGrupTulis(editIdsSnapshot);
        }
      } catch (e) {
        // Gagal sebelum grup lama terhapus: bersihkan baris baru agar
        // keadaan kembali seperti sebelum Simpan. (Bila hapus grup lama
        // yang gagal di langkah pembayaran, grup lama masih hidup utuh
        // karena urutannya pembayaran-dulu di dalam hapusGrupTulis dan
        // rincian lama belum disentuh.)
        await rollbackBaru();
        throw e;
      }
    };
  });

  const hapusSedangEdit = editIds ? () => {
    const g = grupsTampil.find((x) => x.rows.some((r) => editIds.includes(r.id)));
    if (g) hapusGrup(g.rows, g.total);
  } : undefined;

  const togglePilih = (key: string) => setPilih((prev) => {
    const n = new Set(prev);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  return (
    <Kerangka
      judul={`${editIds ? 'Edit pembayaran' : 'Pembayaran'} - ${nama}`}
      onClose={tutup(onClose)} onSimpan={simpan} onHapus={hapusSedangEdit}
      onBatalEdit={editIds ? (target.editGrup ? tutup(onClose) : resetForm) : undefined} simpanDisabled={!stEfektif.ok} sibuk={sibuk}
    >
      <View style={s.ringkasanBox}>
        <View style={s.ringkasanSel}>
          <Text style={s.ringkasanLabel}>{jenis === 'TU' ? 'Total belum bayar' : 'Sisa dipilih'}</Text>
          <Text style={s.ringkasanVal}>{formatRupiah(targetJumlah)}</Text>
        </View>
        <View style={[s.ringkasanSel, s.ringkasanSelGaris]}>
          <Text style={s.ringkasanLabel}>Jumlah bayar</Text>
          <Text style={[s.ringkasanVal, { color: '#047857' }]}>{formatRupiah(j)}</Text>
        </View>
        <View style={[s.ringkasanSel, s.ringkasanSelGaris]}>
          <Text style={s.ringkasanLabel}>Status</Text>
          <Text style={s.ringkasanVal}>{stEfektif.teks}</Text>
        </View>
      </View>

      {jenis === 'Lunas' ? (
        <View style={s.cekKartu}>
          <View style={s.cekKepala}>
            <Text style={s.cekJudul}>Pilih transaksi yang dilunasi</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity onPress={() => setPilih(new Set(items.map((i) => i.key)))} activeOpacity={0.7}><Text style={s.cekLink}>Semua</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setPilih(new Set())} activeOpacity={0.7}><Text style={s.cekLink}>Reset</Text></TouchableOpacity>
            </View>
          </View>
          {items.length === 0 ? <Text style={s.cekKosong}>Tidak ada yang belum dibayar.</Text> : items.map((it, idx) => {
            const on = pilih.has(it.key);
            return (
              <View key={it.key} style={idx > 0 ? s.cekBarisGaris : null}>
                <TouchableOpacity style={s.cekBaris} activeOpacity={0.7} onPress={() => togglePilih(it.key)}>
                  <View style={[s.cekKotak, on ? s.cekKotakOn : null]}>{on ? <Text style={s.cekCentang}>✓</Text> : null}</View>
                  <Text style={s.cekLabel}>{it.label}</Text>
                  <View style={[s.lencana, it.status === 'TU' ? s.lencanaTU : s.lencanaBelum]}>
                    <Text style={[s.lencanaTeks, it.status === 'TU' ? { color: '#9a3412' } : { color: '#9f1239' }]}>{it.status}</Text>
                  </View>
                  {/* Angka utama SELALU total transaksi itu, agar daftar
                      terbaca sebagai daftar tagihan sebenarnya dan
                      totalnya klop (keluhan Jamalul 9 Des 01:33: dua
                      transaksi 580rb + TU 1jt tampil 580rb + 160rb
                      membingungkan). Yang sudah tertutup TU diberi
                      keterangan di bawahnya: penuh "tertutup TU",
                      sebagian "sisa Rp X". */}
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.cekTotal}>{formatRupiah(it.total)}</Text>
                    {it.sisa <= 0 && it.status === 'TU' ? (
                      <Text style={s.cekTertutup}>tertutup TU</Text>
                    ) : it.status === 'TU' && it.sisa < it.total ? (
                      <Text style={s.cekTertutup}>sisa {formatRupiah(it.sisa)}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
                {on && bisaDisc ? (
                  <View style={s.discBaris}>
                    <Text style={s.discLabel}>Potongan transaksi ini</Text>
                    <InputDisc value={disc[it.key] ?? ''} onChangeText={(t) => setDisc((p) => ({ ...p, [it.key]: t }))} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={s.duaKolom}>
        <View style={{ flex: 1 }}>
          <Label teks="Tanggal bayar" />
          <PemilihTanggal nilai={tgl} onUbah={setTgl} kecil />
          {tglTerlaluAwal ? (
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#be123c', marginTop: 6 }}>
              Tanggal bayar minimal {formatTanggal(batasTgl)}
            </Text>
          ) : null}
        </View>
        <View style={{ flex: 1 }}>
          <View style={s.labelBaris}>
            <Label teks="Jumlah (Rp)" />
            <TouchableOpacity onPress={() => setJumlah(formatAngka(Math.round(Math.max(0, targetJumlah - (jenis === 'Lunas' ? totalDisc : 0)))))} activeOpacity={0.7}>
              <Text style={s.isiSisa}>Isi sisa</Text>
            </TouchableOpacity>
          </View>
          <InputAngka value={jumlah} onChangeText={setJumlah} placeholder="Rp 0" enterTerakhir onEnter={() => { if (stEfektif.ok) simpan(); }} />
        </View>
      </View>
      <View style={s.duaKolom}>
        <View style={{ flex: 1 }}>
          <Label teks="Metode" />
          <Pilihan opsi={[{ nilai: 'Cash', label: 'Cash' }, { nilai: 'Tf', label: 'Tf' }]} nilai={metode} onPilih={setMetode} />
        </View>
        <View style={{ flex: 1 }}>
          <Label teks="Status" />
          <Pilihan opsi={[{ nilai: 'TU', label: 'TU' }, { nilai: 'Lunas', label: 'Lunas' }]} nilai={jenis} onPilih={setJenis} />
        </View>
      </View>

      {bisaDisc ? (
        <View style={s.discInfo}>
          <Text style={s.discInfoTeks}>
            Potongan: <Text style={{ fontWeight: '800', color: discPas && totalDisc > 0 ? '#047857' : '#92400e' }}>{formatRupiah(totalDisc)}</Text>
            {totalDisc > st.selisih ? ` · lebih ${formatRupiah(totalDisc - st.selisih)}` : discPas && totalDisc > 0 ? ' ✓' : st.selisih > totalDisc ? ` · kurang ${formatRupiah(st.selisih - totalDisc)}` : ''}
          </Text>
          {st.selisih > 0 ? (
            <TouchableOpacity onPress={taruhTerakhir} activeOpacity={0.7}>
              <Text style={s.discInfoLink}>Taruh semua di transaksi terakhir</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {riwayat.length > 0 ? (
        <View style={s.riwayatKartu}>
          <Text style={s.cekJudul}>Riwayat pembayaran</Text>
          {riwayat.map((g) => {
            const sedang = editIds ? g.rows.some((r) => editIds.includes(r.id)) : false;
            const first = g.rows.find((r) => r.niat === 'Lunas') ?? g.rows[0];
            return (
              <View key={g.gk} style={[s.riwayatBaris, sedang ? { backgroundColor: '#eef2ff' } : null]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.riwayatJumlah}>{formatRupiah(g.total)}{sedang ? ' · sedang diedit' : ''}</Text>
                  <Text style={s.riwayatSub}>{formatTanggal(first.tgl)} · {/^tf$/i.test(String(first.metode || '').trim()) ? 'Tf' : 'Cash'}</Text>
                </View>
                <View style={[s.lencana, first.niat === 'TU' ? s.lencanaTU : s.lencanaLunas]}>
                  <Text style={[s.lencanaTeks, first.niat === 'TU' ? { color: '#9a3412' } : { color: '#065f46' }]}>{first.niat === 'TU' ? 'TU' : 'Lunas'}</Text>
                </View>
                <TouchableOpacity style={s.riwayatBtn} onPress={() => masukEdit(g.rows)} activeOpacity={0.7}><FaIcon name="pen" size={12} color="#0b2f5b" /></TouchableOpacity>
                <TouchableOpacity style={s.riwayatBtnHapus} onPress={() => hapusGrup(g.rows, g.total)} activeOpacity={0.7}><FaIcon name="trash" size={12} color="#e11d48" /></TouchableOpacity>
              </View>
            );
          })}
        </View>
      ) : null}
    </Kerangka>
  );
}

// ---------- Komponen utama ----------

// React.memo: layar Penjualan di belakang popup render ulang tidak
// boleh menyeret popup ikut render + hitung ulang selama props sama
// (semuaCrud stabil, callback stabil dari PenjualanScreen).
export const PenjualanCrudModal = React.memo(function PenjualanCrudModal({ target, tanggal, semua, onClose, onSaved, onBerubah }: {
  target: CrudTarget; tanggal: string; semua: DataSemua;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  // Kunci keras akun hanya-lihat: popup tulis tidak pernah tampil.
  const { bacaSaja } = useAuth();
  if (bacaSaja) return null;
  switch (target.jenis) {
    case 'pengirim': return <FormPengirim target={target} tanggal={tanggal} onClose={onClose} onSaved={onSaved} onBerubah={onBerubah} />;
    case 'barang': return <FormBarang target={target} onClose={onClose} onSaved={onSaved} onBerubah={onBerubah} />;
    case 'pengecer': return <FormPengecer target={target} semua={semua} onClose={onClose} onSaved={onSaved} onBerubah={onBerubah} />;
    case 'diluar': return <FormDiluar target={target} tanggal={tanggal} semua={semua} onClose={onClose} onSaved={onSaved} onBerubah={onBerubah} />;
    case 'bayar': return <FormBayar target={target} semua={semua} onClose={onClose} onSaved={onSaved} onBerubah={onBerubah} />;
  }
});

const s = StyleSheet.create({
  latar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)', justifyContent: 'center', padding: 16 },
  kartu: {
    backgroundColor: '#ffffff', borderRadius: theme.radius.glass,
    maxHeight: '92%', shadowColor: '#0f172a', shadowOpacity: 0.28, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 12,
  },
  kepala: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 4 },
  judul: { fontSize: 19, fontWeight: '800', color: '#0f172a', flex: 1 },
  tutup: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  tutupTeks: { fontSize: 24, color: '#94a3b8', fontWeight: '400', lineHeight: 26 },
  isi: { paddingHorizontal: 22, paddingTop: 2, paddingBottom: 14 },
  konteks: { fontSize: 13, color: '#64748b', marginBottom: 4 },
  label: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: '#94a3b8', marginTop: 14, marginBottom: 7 },
  labelBaris: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  isiSisa: { fontSize: 11.5, fontWeight: '800', color: '#4338ca', textDecorationLine: 'underline', marginBottom: 6 },
  input: { borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15.5, color: '#0f172a', backgroundColor: '#f1f5f9' },
  pilihanBaris: { flexDirection: 'row', gap: 4, backgroundColor: '#f1f5f9', borderRadius: 999, padding: 4 },
  pilihan: { flex: 1, alignItems: 'center', paddingHorizontal: 8, paddingVertical: 9, borderRadius: 999, backgroundColor: 'transparent' },
  pilihanAktif: { backgroundColor: '#ffffff', shadowColor: '#0f172a', shadowOpacity: 0.14, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  pilihanTeks: { fontSize: 13.5, fontWeight: '600', color: '#64748b' },
  pilihanTeksAktif: { color: '#0b2f5b', fontWeight: '800' },
  saranBaris: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  saranBarisAtas: { marginTop: 2, marginBottom: 10 },
  saranGrid: { gap: 6, marginTop: 8 },
  saranGridBaris: { flexDirection: 'row', gap: 6 },
  saranChipGrid: { flex: 1, alignItems: 'center', paddingHorizontal: 4, paddingVertical: 7 },
  saranChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#e2e8f0', backgroundColor: '#ffffff' },
  saranChipAktif: { borderColor: '#0b2f5b', backgroundColor: '#eef4fb' },
  saranChipRata: { flex: 1, alignItems: 'center' },
  saranTeks: { fontSize: 12.5, fontWeight: '600', color: '#334155' },
  saranTeksAktif: { color: '#0b2f5b', fontWeight: '800' },
  duaKolom: { flexDirection: 'row', gap: 10 },
  tigaKolom: { flexDirection: 'row', gap: 8 },
  itemTabel: { marginTop: 14 },
  itemKolomLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: '#94a3b8', marginBottom: 7 },
  itemBaris: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 8 },
  itemBarisPisah: { borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  itemSilang: { width: 30, height: 30, borderRadius: 999, backgroundColor: '#fff1f2', alignItems: 'center', justifyContent: 'center' },
  itemSilangTeks: { color: '#e11d48', fontSize: 16, fontWeight: '800', lineHeight: 18 },
  totalBaris: { fontSize: 14.5, fontWeight: '800', color: '#0b2f5b', marginTop: 14 },
  totalTampil: { fontSize: 16, fontWeight: '800', color: '#0b2f5b', backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 12 },
  // Samakan dengan gaya keterangan sisa qty (sisaQty): ukuran, tebal,
  // dan jarak yang sama agar seragam (permintaan Jamalul 8 Des 14:23);
  // warnanya abu slate karena ini petunjuk, bukan status.
  catatanKecil: { fontSize: 12.5, fontWeight: '600', color: '#64748b', marginTop: 10, lineHeight: 17 },
  sisaQty: { fontSize: 12.5, fontWeight: '600', color: '#047857', marginTop: 10, lineHeight: 17 },
  tglBaris: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tglBtn: { width: 34, height: 40, borderRadius: theme.radius.control, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  tglBtnTeks: { fontSize: 19, fontWeight: '700', color: '#0b2f5b' },
  tglPill: { fontSize: 14, fontWeight: '700', color: '#0f172a', backgroundColor: '#f1f5f9', borderRadius: theme.radius.control, paddingHorizontal: 12, paddingVertical: 10 },
  btnItem: { marginTop: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: '#cbd5e1', borderRadius: theme.radius.control, paddingVertical: 10, alignItems: 'center' },
  btnItemTeks: { fontSize: 13.5, fontWeight: '700', color: '#0369a1' },
  ringkasanBox: { flexDirection: 'row', backgroundColor: '#f8fafc', borderRadius: theme.radius.inner, paddingVertical: 12, marginTop: 6 },
  ringkasanSel: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  // Perapihan popup Bayar (render konsep disetujui Jamalul 8 Des 18:06):
  // garis pemisah antar kolom ringkasan seperti strip, nilai lebih besar.
  ringkasanSelGaris: { borderLeftWidth: 1, borderLeftColor: 'rgba(11,47,91,0.10)' },
  ringkasanLabel: { fontSize: 9.5, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', color: '#78716c', textAlign: 'center' },
  ringkasanVal: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 4, textAlign: 'center' },
  cekKartu: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.inner, padding: 14, marginTop: 14 },
  cekKepala: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cekJudul: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  cekLink: { fontSize: 12.5, fontWeight: '700', color: '#4338ca', textDecorationLine: 'underline' },
  cekKosong: { fontSize: 12.5, color: '#a8a29e', fontStyle: 'italic', textAlign: 'center', paddingVertical: 8 },
  cekBaris: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9 },
  cekBarisGaris: { borderTopWidth: 1, borderTopColor: '#f5f5f4' },
  cekKotak: { width: 21, height: 21, borderRadius: theme.radius.micro, borderWidth: 1.5, borderColor: '#cbd5e1', backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  cekKotakOn: { backgroundColor: '#0b2f5b', borderColor: '#0b2f5b' },
  cekCentang: { color: '#ffffff', fontSize: 12, fontWeight: '900' },
  cekLabel: { flex: 1, fontSize: 13.5, color: '#1c1917' },
  lencana: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  lencanaTU: { backgroundColor: '#ffedd5' },
  lencanaBelum: { backgroundColor: '#ffe4e6' },
  lencanaLunas: { backgroundColor: '#d1fae5' },
  lencanaTeks: { fontSize: 10.5, fontWeight: '800' },
  cekTotal: { fontSize: 13.5, fontWeight: '800', color: '#334155' },
  cekTertutup: { fontSize: 10, fontWeight: '700', color: '#9a3412', marginTop: 1 },
  discBaris: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 30, paddingBottom: 9 },
  discLabel: { flex: 1, fontSize: 12, fontWeight: '700', color: '#047857' },
  discInput: { width: 110, backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#bbf7d0', borderRadius: theme.radius.buttonSm, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13.5, fontWeight: '700', color: '#065f46', textAlign: 'right' },
  discInfo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 12 },
  discInfoTeks: { flex: 1, fontSize: 12.5, color: '#78716c' },
  discInfoLink: { fontSize: 12.5, fontWeight: '800', color: '#4338ca', textDecorationLine: 'underline' },
  riwayatKartu: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.inner, padding: 14, marginTop: 14 },
  riwayatBaris: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#f5f5f4', borderRadius: theme.radius.buttonSm, paddingHorizontal: 4 },
  riwayatJumlah: { fontSize: 13.5, fontWeight: '800', color: '#1c1917' },
  riwayatSub: { fontSize: 11, color: '#78716c', marginTop: 1 },
  // Tombol Edit/Hapus dibuat pil besar yang gampang diketuk (koreksi
  // Jamalul 8 Des 13:16 — sebelumnya hanya teks kecil 12.5px).
  riwayatBtn: { backgroundColor: '#eef4fb', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  riwayatBtnHapus: { backgroundColor: '#fff1f2', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  kaki: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 18, gap: 10 },
  kakiBaris: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  btnHapusPil: { backgroundColor: '#fff1f2', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12 },
  btnHapusTeks: { fontSize: 15, fontWeight: '800', color: '#e11d48' },
  btnLagi: { borderWidth: 1.5, borderColor: '#0b2f5b', borderRadius: 999, paddingVertical: 12, alignItems: 'center', backgroundColor: '#ffffff' },
  btnLagiTeks: { fontSize: 15, fontWeight: '800', color: '#0b2f5b' },
  btnBatalPil: { paddingVertical: 7, paddingHorizontal: 6 },
  btnBatalTeks: { fontSize: 14.5, fontWeight: '600', color: '#64748b' },
  btnBatalBaris: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 20, paddingVertical: 12, alignItems: 'center' },
  btnBatalBarisTeks: { fontSize: 15, fontWeight: '700', color: '#475569' },
  btnSimpan: { flex: 1, borderRadius: 999, paddingVertical: 13, alignItems: 'center', backgroundColor: '#0b2f5b', shadowColor: '#0b2f5b', shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  btnSimpanTeks: { fontSize: 16, fontWeight: '800', color: '#ffffff' },
});
