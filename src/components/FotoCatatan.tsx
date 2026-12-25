import { useEffect, useMemo, useRef, useState } from 'react';
import { theme } from '../theme';
import {
  ActivityIndicator, Alert, Image, Linking, Modal, ScrollView, StyleSheet,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { supabase, ambilTabel, invalidateCache } from '../lib/supabase';
import { formatAngka } from '../lib/format';
import { ambilKunciGemini, simpanKunciGemini, bacaFotoCatatan } from '../lib/bacaFoto';
import { daftarFlushInput, flushSemuaInput, idBaru, idLamaBaru, keAngka, keDesimal, formatKetik, formatKetikDesimal, lemparBilaGagal, lemparBilaGagalInsert, PemilihTanggal } from './CrudPenjualan';
import { antreSimpan, type TugasSimpan } from '../lib/antreSimpan';

// FITUR FOTO CATATAN (permintaan Jamalul 9 Des 23:30 WIB): foto buku
// catatan harian → dibaca AI (Gemini, kunci milik pengguna) → layar
// PERIKSA yang semua barisnya bisa diedit/dihapus/ditambah → sekali
// Simpan masuk semua sebagai data Penjualan biasa (pengirim hari itu,
// barang masuk, transaksi pengecer/Lapak, Diluar) yang sesudahnya tetap
// bisa diedit lewat popup CRUD seperti biasa.

interface BarisE { nama: string; lapak: boolean; lapakJenis: 'Lapak' | 'Lapak II'; dus: string; qty: string; harga: string; totalTertulis: number | null; du: string; tanggalLain: string | null }
interface BarangE { nama: string; dus: string; qtyTotal: string; modal: string; pembeli: BarisE[] }
interface PengirimE { nama: string; jenis: string; ongkos: string; barang: BarangE[] }
interface DiluarE { nama: string; items: Array<{ nama: string; qty: string; harga: string }> }
interface FotoPilih { uri: string; base64: string; mimeType?: string }

const kunciNama = (n: string | null | undefined) => (n || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const rp = (n: number) => 'Rp ' + formatAngka(n);
const namaIndukFoto = (n: string) => {
  const bersih = n.trim();
  const m = bersih.match(/\(([^()]+)\)\s*$/);
  return m && bersih.slice(0, m.index).trim() ? m[1].trim() : bersih;
};
/** Ejaan lama dipakai lagi, termasuk ejaan bos di dalam kurung:
 *  "Budi (hj nani)" menjadi "Budi (Hj. Nani)" bila bos itu sudah ada. */
function seragamNama(nama: string, daftar: string[]): string {
  const bersih = nama.trim();
  if (!bersih) return '';
  const persis = daftar.find((nm) => kunciNama(nm) === kunciNama(bersih));
  if (persis) return persis;
  const kurung = bersih.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (kurung && kurung[1].trim()) {
    const bosLama = daftar.map(namaIndukFoto).find((bos) => kunciNama(bos) === kunciNama(kurung[2]));
    const anakLama = daftar
      .map((nm) => { const m = nm.match(/^(.+?)\s*\(([^()]+)\)\s*$/); return m ? m[1].trim() : nm.trim(); })
      .find((anak) => kunciNama(anak) === kunciNama(kurung[1]));
    if (bosLama || anakLama) return `${anakLama ?? kurung[1].trim()} (${bosLama ?? kurung[2].trim()})`;
  }
  return bersih;
}
/** Penyeragam satu impor: varian ejaan di dalam impor yang sama
 *  (termasuk ejaan bos) mengikuti bentuk pertama yang muncul. */
function buatPenyeragam(awal: string[]) {
  const terlihat = [...awal];
  return (nama: string) => {
    const hasil = seragamNama(nama, terlihat);
    if (hasil && !terlihat.some((nm) => kunciNama(nm) === kunciNama(hasil))) terlihat.push(hasil);
    return hasil;
  };
}
/** Total baris pembeli: Lapak ber-Du memakai Du (uang yang berlaku). */
const totalBarisFoto = (r: BarisE) =>
  r.lapak && keAngka(r.du) > 0 ? keAngka(r.du) : Math.round(keDesimal(r.qty) * keAngka(r.harga));
// Input nama dengan saran nama yang SUDAH ADA (Jamalul 17 Des 03:00):
// mengetik memunculkan chip nama lama yang mirip, ketuk = pakai ejaan
// persisnya, jadi tidak lahir nama ganda gara-gara spasi/titik/kapital.
function NamaInput({ nilai, onUbah, daftar, placeholder, tebal }: {
  nilai: string; onUbah: (v: string) => void; daftar: string[]; placeholder: string; tebal?: boolean;
}) {
  // Ketikan lokal dulu, induk (seluruh pohon Periksa) diperbarui
  // dengan jeda 80ms: mengetik di satu baris tidak me-render ulang
  // semua pengirim/barang/pembeli tiap huruf. Simpan meng-flush
  // ketikan terakhir dulu.
  const [lokal, setLokal] = useState(nilai);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terkirim = useRef(nilai);
  useEffect(() => {
    if (nilai !== terkirim.current) {
      terkirim.current = nilai;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(nilai);
    }
  }, [nilai]);
  const kirim = (v: string) => { terkirim.current = v; onUbah(v); };
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (lokal !== terkirim.current) kirim(lokal);
  };
  useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const daftarBos = useMemo(() => [...new Map(daftar.map((n) => {
    const m = n.match(/\(([^()]+)\)\s*$/);
    const bos = m && n.slice(0, m.index).trim() ? m[1].trim() : n;
    return [kunciNama(bos), bos] as const;
  })).values()], [daftar]);
  const kurung = lokal.match(/^(.+?)\s*\(([^()]*)$/);
  const q = kunciNama(kurung ? kurung[2] : lokal);
  // Saran bos baru sesudah ada huruf di dalam kurung.
  const saran = kurung && !/[A-Za-z]/.test(kurung[2]) ? [] : kurung
    ? daftarBos
      .filter((bos) => !q || kunciNama(bos).includes(q))
      .map((bos) => `${kurung[1].trim()} (${bos})`)
      .filter((n) => n !== lokal).slice(0, 6)
    : q
      ? daftar.filter((n) => kunciNama(n).includes(q) && n !== lokal).slice(0, 6)
      : [];
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <TextInput value={lokal}
        onChangeText={(v) => {
          setLokal(v);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => { timer.current = null; kirim(v); }, 80);
        }}
        onBlur={() => flushRef.current()}
        style={[s.input, tebal ? { fontWeight: '800' } : null]}
        placeholder={placeholder} placeholderTextColor="#94a3b8" />
      {saran.length ? (
        <View style={s.saranRow}>
          {saran.map((n) => (
            <TouchableOpacity key={n} style={s.saranChip} activeOpacity={0.75} onPress={() => { setLokal(n); kirim(n); }}>
              <Text style={s.saranChipTeks}>{n}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Kolom angka Periksa lokal berdebounce, pola sama NamaInput. */
function InputFotoLokal({ nilai, onUbah, format, style, placeholder, keyboardType }: {
  nilai: string; onUbah: (v: string) => void; format: (v: string) => string;
  style: any; placeholder: string; keyboardType: 'numeric' | 'decimal-pad';
}) {
  const [lokal, setLokal] = useState(nilai);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terkirim = useRef(nilai);
  useEffect(() => {
    if (nilai !== terkirim.current) {
      terkirim.current = nilai;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(nilai);
    }
  }, [nilai]);
  const kirim = (v: string) => { terkirim.current = v; onUbah(v); };
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (lokal !== terkirim.current) kirim(lokal);
  };
  useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <TextInput value={lokal}
      onChangeText={(v) => {
        const f = format(v);
        setLokal(f);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(f); }, 80);
      }}
      onBlur={() => flushRef.current()}
      style={style} placeholder={placeholder} placeholderTextColor="#94a3b8" keyboardType={keyboardType} />
  );
}

const tglSingkat = (iso: string) => { const [, m, d] = iso.split('-'); return `${d}/${m}`; };

export function FotoCatatanModal({ tanggalAwal, onClose, onSaved, onBerubah }: {
  tanggalAwal: string; onClose: () => void; onSaved: () => void; onBerubah?: () => void;
}) {
  const [langkah, setLangkah] = useState<'kunci' | 'pilih' | 'proses' | 'periksa'>('pilih');
  const [kunci, setKunci] = useState('');
  const [kunciIsi, setKunciIsi] = useState('');
  const [foto, setFoto] = useState<FotoPilih[]>([]);
  const [statusBaca, setStatusBaca] = useState('');
  const [tanggal, setTanggal] = useState(tanggalAwal);
  const [pengirim, setPengirim] = useState<PengirimE[]>([]);
  const [diluar, setDiluar] = useState<DiluarE[]>([]);
  const [dilewati, setDilewati] = useState<string[]>([]);
  const [namaPengirimLama, setNamaPengirimLama] = useState<string[]>([]);
  const [jenisPengirimLama, setJenisPengirimLama] = useState<Record<string, string>>({});
  const [namaPembeliLama, setNamaPembeliLama] = useState<string[]>([]);
  const [namaBarangLama, setNamaBarangLama] = useState<string[]>([]);

  useEffect(() => { (async () => { const k = await ambilKunciGemini(); setKunci(k); if (!k) setLangkah('kunci'); })(); }, []);
  // Nama-nama yang sudah ada untuk saran + penyeragaman ejaan.
  useEffect(() => { (async () => {
    try {
      const [peng, trx, dil, brg] = await Promise.all([
        ambilTabel<any>('pengirim'), ambilTabel<any>('transaksi_pengecer'),
        ambilTabel<any>('diluar'), ambilTabel<any>('barang_masuk'),
      ]);
      const unik = (arr: string[]) => {
        const set = new Map<string, string>();
        for (const x of arr) {
          const nm = String(x || '').trim();
          if (nm && !set.has(kunciNama(nm))) set.set(kunciNama(nm), nm);
        }
        return [...set.values()].sort((a, b) => a.localeCompare(b));
      };
      setNamaPengirimLama(unik(peng.map((x) => x.nama)));
      const jm: Record<string, string> = {};
      for (const x of peng) if (x.nama) jm[kunciNama(String(x.nama))] = x.jenis || 'Pengirim';
      setJenisPengirimLama(jm);
      setNamaPembeliLama(unik([...trx.filter((x) => !String(x.jenis || '').startsWith('Lapak')).map((x) => x.pengecer), ...dil.map((x) => x.nama)]));
      setNamaBarangLama(unik(brg.map((x) => x.nama)));
    } catch { /* saran nama hanya bantuan; gagal muat tidak menghalangi */ }
  })(); }, []);

  const simpanKunci = () => {
    if (kunciIsi.trim().length < 20) { Alert.alert('Kunci belum benar', 'Tempel kunci API dari Google AI Studio dulu.'); return; }
    const isi = kunciIsi;
    setKunci(isi.trim()); setKunciIsi(''); setLangkah('pilih');
    antreSimpan({
      jalan: async () => { await simpanKunciGemini(isi); },
      gagal: (e: any) => Alert.alert('Gagal menyimpan kunci', e?.message ?? 'Terjadi kesalahan'),
    });
  };

  const tambahFoto = async (dari: 'kamera' | 'galeri') => {
    try {
      const izin = dari === 'kamera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!izin.granted) { Alert.alert('Izin ditolak', 'Aplikasi butuh izin kamera/galeri untuk memilih foto catatan.'); return; }
      const hasil = dari === 'kamera'
        ? await ImagePicker.launchCameraAsync({ quality: 0.75, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75, base64: true, allowsMultipleSelection: true, selectionLimit: 3 });
      if (hasil.canceled) return;
      const baru = hasil.assets.filter((a) => a.base64).map((a) => ({ uri: a.uri, base64: a.base64 as string, mimeType: a.mimeType ?? undefined }));
      if (!baru.length) { Alert.alert('Foto tidak terbaca', 'Coba pilih foto lagi.'); return; }
      // Foto yang dilewati (tidak terbaca / melebihi batas 3) diberi
      // tahu, tidak hilang diam-diam.
      const takTerbaca = hasil.assets.length - baru.length;
      const diterima = baru.slice(0, Math.max(0, 3 - foto.length));
      const kelebihan = baru.length - diterima.length;
      if (diterima.length) setFoto((f) => [...f, ...diterima].slice(0, 3));
      if (takTerbaca > 0 || kelebihan > 0) {
        Alert.alert('Sebagian foto dilewati',
          [takTerbaca > 0 ? `${takTerbaca} foto tidak terbaca.` : '',
           kelebihan > 0 ? `${kelebihan} foto melebihi batas 3 foto.` : ''].filter(Boolean).join(' '));
      }
    } catch (e: any) { Alert.alert('Gagal membuka foto', e?.message ?? 'Terjadi kesalahan'); }
  };

  const bacaRef = useRef(false);
  const baca = async () => {
    if (!foto.length || bacaRef.current) return;
    bacaRef.current = true;
    setLangkah('proses');
    setStatusBaca('');
    try {
      const hasil = await bacaFotoCatatan(kunci, foto, setStatusBaca);
      // Tanggal TIDAK diambil dari bacaan foto (sering salah baca, mis.
      // 17 terbaca 14): tetap tanggal terpilih Penjualan, bisa diganti
      // manual di pemilih tanggal layar Periksa.
      // Varian ejaan dalam satu impor diseragamkan (termasuk ejaan
      // bos dalam kurung) mengikuti ejaan lama / bentuk pertama.
      const seragamPengirim = buatPenyeragam(namaPengirimLama);
      const seragamBarang = buatPenyeragam(namaBarangLama);
      const seragamPembeli = buatPenyeragam(namaPembeliLama);
      setPengirim(hasil.pengirim.map((p) => {
        const namaP = seragamPengirim(p.nama);
        return {
          nama: namaP,
          jenis: jenisPengirimLama[kunciNama(namaP)] || jenisPengirimLama[kunciNama(p.nama)] || 'Pengirim',
          ongkos: p.ongkos ? formatAngka(p.ongkos) : '',
          barang: p.barang.map((b) => ({
            nama: seragamBarang(b.nama), dus: b.dus ? formatAngka(b.dus) : '', qtyTotal: b.qtyTotal ? formatAngka(b.qtyTotal) : '', modal: '',
            pembeli: b.pembeli.map((x) => ({
              nama: x.lapak ? '' : seragamPembeli(x.nama), lapak: x.lapak,
              lapakJenis: x.lapakJenis === 'Lapak II' ? 'Lapak II' as const : 'Lapak' as const,
              dus: x.dus ? formatAngka(x.dus) : '',
              qty: x.qty ? formatAngka(x.qty) : '', harga: x.harga ? formatAngka(x.harga) : '',
              totalTertulis: x.totalTertulis,
              du: x.lapak && x.totalTertulis ? formatAngka(x.totalTertulis) : '',
              tanggalLain: x.tanggalLain,
            })),
          })),
        };
      }));
      setDiluar(hasil.diluar.map((d) => ({
        nama: seragamPembeli(d.nama),
        items: d.items.map((it) => ({ nama: seragamBarang(it.nama), qty: it.qty ? formatAngka(it.qty) : '', harga: it.harga ? formatAngka(it.harga) : '' })),
      })));
      setDilewati(hasil.dilewati);
      setLangkah('periksa');
    } catch (e: any) {
      Alert.alert('Gagal membaca foto', e?.message ?? 'Terjadi kesalahan');
      setLangkah('pilih');
    } finally { bacaRef.current = false; }
  };

  // ---- penyuntingan layar periksa ----
  const setP = (i: number, ubah: (p: PengirimE) => PengirimE) => setPengirim((arr) => arr.map((p, j) => (j === i ? ubah(p) : p)));
  const setB = (i: number, k: number, ubah: (b: BarangE) => BarangE) => setP(i, (p) => ({ ...p, barang: p.barang.map((b, j) => (j === k ? ubah(b) : b)) }));
  const setBaris = (i: number, k: number, l: number, ubah: (r: BarisE) => BarisE) =>
    setB(i, k, (b) => ({ ...b, pembeli: b.pembeli.map((r, j) => (j === l ? ubah(r) : r)) }));
  const setD = (i: number, ubah: (d: DiluarE) => DiluarE) => setDiluar((arr) => arr.map((d, j) => (j === i ? ubah(d) : d)));

  // Barang tanpa pembeli pun bisa disimpan (qty totalnya dicatat,
  // pembelinya menyusul lewat Penjualan), jadi barang ikut dihitung.
  const jumlahBaris = pengirim.reduce((a, p) => a + p.barang.reduce((x, b) => x + 1 + b.pembeli.length, 0), 0)
    + diluar.reduce((a, d) => a + d.items.length, 0);
  const bisaSimpan = pengirim.length > 0 || diluar.length > 0;

  const snapshotRef = useRef({ pengirim, diluar, tanggal, namaPengirimLama, namaBarangLama, namaPembeliLama });
  snapshotRef.current = { pengirim, diluar, tanggal, namaPengirimLama, namaBarangLama, namaPembeliLama };
  const kunciSimpanRef = useRef(0);
  const simpanSemua = () => {
    const kini = Date.now();
    if (kini - kunciSimpanRef.current < 400) return;
    kunciSimpanRef.current = kini;
    // Kirim ketikan lokal yang masih tertunda, snapshot satu tick
    // kemudian, lalu modal langsung tertutup: impornya jalan di
    // antrean simpan bersama, tidak menunggu jaringan di sini.
    flushSemuaInput();
    setTimeout(() => simpanSnapshot(), 0);
  };
  const simpanSnapshot = () => {
    const { pengirim, diluar, tanggal, namaPengirimLama, namaBarangLama, namaPembeliLama } = snapshotRef.current;
    // Validasi ringan; baris kosong total dibuang, sisanya wajib lengkap.
    for (const p of pengirim) {
      if (!p.nama.trim()) { kunciSimpanRef.current = 0; Alert.alert('Belum lengkap', 'Ada nama pengirim yang masih kosong.'); return; }
      for (const b of p.barang) {
        if (!b.nama.trim()) { kunciSimpanRef.current = 0; Alert.alert('Belum lengkap', `Ada nama barang kosong di ${p.nama}.`); return; }
        for (const r of b.pembeli) {
          if (keDesimal(r.qty) <= 0) { kunciSimpanRef.current = 0; Alert.alert('Belum lengkap', `Qty baris "${r.lapak ? r.lapakJenis : r.nama || '?'}" di barang ${b.nama} masih kosong.`); return; }
          if (!r.lapak && !r.nama.trim() && !r.tanggalLain) { kunciSimpanRef.current = 0; Alert.alert('Belum lengkap', `Ada nama pembeli kosong di barang ${b.nama}.`); return; }
        }
      }
    }
    // Semua baris direncanakan dulu, lalu ditulis batch per tabel
    // (satu request per tabel). Bila ada langkah gagal, baris yang
    // sudah terlanjur masuk dibersihkan lagi (rollback lunak:
    // dihapus=true) dan ongkos lama dikembalikan, agar tidak ada
    // impor sebagian yang dobel saat dicoba lagi.
    const dilewatiSimpan: string[] = [];
    const pengirimBaru: any[] = [];
    const barangBaru: any[] = [];
    const trxBaru: any[] = [];
    const diluarBaru: any[] = [];
    const ongkosRencana: Array<{ id: string; ongkos: number; lama: number }> = [];
    const ongkosTerubah: Array<{ id: string; lama: number }> = [];
    let hasilSimpan = '';
    let rencanaSebelumnya: {
      pengirimBaru: any[]; barangBaru: any[]; trxBaru: any[]; diluarBaru: any[];
      ongkosTerubah: Array<{ id: string; lama: number }>;
    } | null = null;
    const tugas: TugasSimpan = {
      jalan: async () => {
    // Coba lagi: bersihkan dulu rencana percobaan sebelumnya (baris
    // yang sempat masuk + ongkos yang sempat berubah) sebelum
    // merencanakan ulang dengan id baru, agar tidak dobel. Bila
    // pembersihan gagal, berhenti dan beri tahu — jangan menumpuk.
    if (rencanaSebelumnya) {
      const lama = rencanaSebelumnya;
      let bersihGagal = false;
      const bersihkanLama = async (tabel: string, rows: any[]) => {
        if (!rows.length) return;
        const { error } = await supabase.from(tabel).update({ dihapus: true }).in('id', rows.map((r) => r.id));
        if (error) bersihGagal = true;
      };
      await bersihkanLama('transaksi_pengecer', lama.trxBaru);
      await bersihkanLama('diluar', lama.diluarBaru);
      await bersihkanLama('barang_masuk', lama.barangBaru);
      for (const u of lama.ongkosTerubah) {
        const { error } = await supabase.from('pengirim').update({ ongkos: u.lama }).eq('id', u.id);
        if (error) bersihGagal = true;
      }
      await bersihkanLama('pengirim', lama.pengirimBaru);
      if (bersihGagal) {
        throw new Error('Pembersihan data percobaan sebelumnya gagal — periksa Penjualan tanggal ini sebelum mencoba lagi agar tidak dobel.');
      }
      rencanaSebelumnya = null;
      pengirimBaru.length = 0; barangBaru.length = 0; trxBaru.length = 0;
      diluarBaru.length = 0; ongkosRencana.length = 0; ongkosTerubah.length = 0;
      dilewatiSimpan.length = 0;
    }
    try {
      const semuaPengirim: any[] = await ambilTabel('pengirim', undefined, { segar: true });
      const seragamPengirim = buatPenyeragam(namaPengirimLama);
      const seragamBarang = buatPenyeragam(namaBarangLama);
      const seragamPembeli = buatPenyeragam(namaPembeliLama);
      // Satu baris pengirim hanya diklaim satu grup dalam impor ini:
      // grup kedua se-nama di hari yang sama adalah surat kedua
      // (ongkos/jenis sendiri), bukan menempel ke surat pertama.
      const diklaim = new Set<string>();
      for (const p of pengirim) {
        const namaP = seragamPengirim(p.nama);
        let barisP = semuaPengirim.find((x) => !diklaim.has(x.id) && x.hari === tanggal && kunciNama(String(x.nama || '')) === kunciNama(namaP));
        if (barisP) diklaim.add(barisP.id);
        if (!barisP) {
          const contoh = semuaPengirim.find((x) => kunciNama(String(x.nama || '')) === kunciNama(namaP));
          barisP = {
            id: idBaru(), id_lama: idLamaBaru(), hari: tanggal, nama: namaP,
            jenis: p.jenis || contoh?.jenis || 'Pengirim', ongkos: keAngka(p.ongkos), dihapus: false,
          };
          pengirimBaru.push(barisP);
          semuaPengirim.push(barisP);
          diklaim.add(barisP.id);
        } else if (!(Number(barisP.ongkos) > 0) && keAngka(p.ongkos) > 0) {
          const pending = pengirimBaru.find((x) => x.id === barisP.id);
          if (pending) pending.ongkos = keAngka(p.ongkos);
          else if (!ongkosRencana.some((x) => x.id === barisP.id)) {
            ongkosRencana.push({ id: barisP.id, ongkos: keAngka(p.ongkos), lama: Number(barisP.ongkos) || 0 });
          }
        }
        for (const b of p.barang) {
          const jumlahPembeli = b.pembeli.reduce((a, r) => a + keDesimal(r.qty), 0);
          const qtyBarang = keDesimal(b.qtyTotal) > 0 ? keDesimal(b.qtyTotal) : jumlahPembeli;
          // Barang tanpa pembeli tetap disimpan (qty boleh 0 bila
          // belum diketahui; tanda belum lengkap akan menandainya).
          const idB = idBaru();
          barangBaru.push({
            id: idB, id_lama: idLamaBaru(), pengirim_id: barisP.id, hari: tanggal,
            nama: seragamBarang(b.nama), dus: keDesimal(b.dus), qty: qtyBarang, modal: keAngka(b.modal), modal_awal: keAngka(b.modal) > 0 ? keAngka(b.modal) : null, dihapus: false,
          });
          for (const r of b.pembeli) {
            const qty = keDesimal(r.qty);
            let harga = keAngka(r.harga);
            let total = Math.round(qty * harga);
            const du = r.lapak ? keAngka(r.du) : 0;
            if (r.lapak && du > 0) {
              // Du = uang Lapak yang berlaku; harga menyesuaikan total.
              total = du;
              if (qty > 0) harga = Math.round(total / qty);
            }
            // hari SELALU tanggal barang masuk, termasuk baris Ss yang di
            // buku terjual tanggal lain: transaksi bertanggal beda dari
            // barangnya tidak kelihatan di Penjualan (app lama & web)
            // tapi muncul di Bon sebagai tagihan hantu tak terhapus.
            // Jamalul 10 Des 21:21: "yang penting ga ada transaksi hantu".
            trxBaru.push({
              id: idBaru(), id_lama: idLamaBaru(), barang_masuk_id: idB, hari: tanggal,
              jenis: r.lapak ? r.lapakJenis : 'Lain', pengecer: r.lapak ? '' : (r.nama.trim() ? seragamPembeli(r.nama) : 'Ss'),
              qty, harga, total, dihapus: false,
            });
          }
        }
      }
      for (const d of diluar) {
        const items: any[] = [];
        for (const it of d.items) {
          if (keDesimal(it.qty) > 0) {
            items.push({ nama: seragamBarang(it.nama), berat: keDesimal(it.qty), harga: keAngka(it.harga) });
          } else if (it.nama.trim() || keAngka(it.harga) > 0) {
            dilewatiSimpan.push(`item Diluar "${it.nama.trim() || '(tanpa nama)'}" di ${d.nama.trim() || '(tanpa nama)'} (qty kosong)`);
          }
        }
        if (!d.nama.trim() || !items.length) {
          if (d.nama.trim() || d.items.some((it) => it.nama.trim() || keDesimal(it.qty) > 0 || keAngka(it.harga) > 0)) {
            dilewatiSimpan.push(`Diluar "${d.nama.trim() || '(tanpa nama)'}" (${!d.nama.trim() ? 'nama kosong' : 'tidak ada item ber-qty'})`);
          }
          continue;
        }
        diluarBaru.push({
          id: idBaru(), id_lama: idLamaBaru(), hari: tanggal, nama: seragamPembeli(d.nama),
          mode: 'rincian', nominal: 0, items, dihapus: false,
        });
      }
      rencanaSebelumnya = { pengirimBaru, barangBaru, trxBaru, diluarBaru, ongkosTerubah };
      if (pengirimBaru.length) await lemparBilaGagalInsert(supabase.from('pengirim').insert(pengirimBaru));
      for (const u of ongkosRencana) {
        await lemparBilaGagal(supabase.from('pengirim').update({ ongkos: u.ongkos }).eq('id', u.id));
        ongkosTerubah.push({ id: u.id, lama: u.lama });
      }
      if (barangBaru.length) await lemparBilaGagalInsert(supabase.from('barang_masuk').insert(barangBaru));
      if (trxBaru.length) await lemparBilaGagalInsert(supabase.from('transaksi_pengecer').insert(trxBaru));
      if (diluarBaru.length) await lemparBilaGagalInsert(supabase.from('diluar').insert(diluarBaru));
      rencanaSebelumnya = null;
      hasilSimpan = `${barangBaru.length} barang masuk, ${trxBaru.length} baris penjualan, ${diluarBaru.length} Diluar untuk ${tanggal.split('-').reverse().join('/')} sudah masuk.`
        + (dilewatiSimpan.length ? `\n\nDilewati: ${dilewatiSimpan.join('; ')}.` : '');
    } catch (e: any) {
      // Rollback lunak sebisa kode: bersihkan batch yang sudah masuk
      // (urutan terbalik) dan kembalikan ongkos yang sempat diubah.
      let rollbackGagal = false;
      const bersihkan = async (tabel: string, rows: any[]) => {
        if (!rows.length) return;
        const { error } = await supabase.from(tabel).update({ dihapus: true }).in('id', rows.map((r) => r.id));
        if (error) rollbackGagal = true;
      };
      await bersihkan('transaksi_pengecer', trxBaru);
      await bersihkan('diluar', diluarBaru);
      await bersihkan('barang_masuk', barangBaru);
      for (const u of ongkosTerubah) {
        const { error } = await supabase.from('pengirim').update({ ongkos: u.lama }).eq('id', u.id);
        if (error) rollbackGagal = true;
      }
      await bersihkan('pengirim', pengirimBaru);
      throw new Error((e?.message ?? 'Terjadi kesalahan')
        + (rollbackGagal
          ? '\n\nPembersihan data sebagian gagal — periksa Penjualan tanggal ini sebelum mencoba lagi agar tidak dobel.'
          : '\n\nData yang sempat masuk sudah dibersihkan lagi; aman dicoba ulang.'));
    }
      },
      berhasil: () => {
        invalidateCache(['pengirim', 'barang_masuk', 'transaksi_pengecer', 'diluar']);
        onBerubah?.();
        Alert.alert('Tersimpan', hasilSimpan);
      },
      gagal: (e: any) => {
        invalidateCache(['pengirim', 'barang_masuk', 'transaksi_pengecer', 'diluar']);
        onBerubah?.();
        Alert.alert('Gagal menyimpan',
          `${e?.message ?? 'Terjadi kesalahan'}\n\nIsianmu tidak hilang. Ketuk Coba lagi untuk mengirim ulang yang sama.`,
          [
            { text: 'Tutup', style: 'cancel' },
            { text: 'Coba lagi', onPress: () => antreSimpan(tugas) },
          ]);
      },
    };
    antreSimpan(tugas);
    onSaved();
  };

  const judul = langkah === 'kunci' ? 'Kunci Pembaca Foto' : langkah === 'periksa' ? 'Periksa Hasil Bacaan' : 'Foto Catatan';

  return (
    <Modal transparent animationType="fade" onRequestClose={() => { if (langkah !== 'proses') onClose(); }}>
      <View style={s.latar}>
        <View style={s.kartu}>
          <View style={s.kepala}>
            <Text style={s.judul}>{judul}</Text>
            <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={[s.tutup, langkah === 'proses' ? { opacity: 0.35 } : null]} disabled={langkah === 'proses'}><Text style={s.tutupTeks}>×</Text></TouchableOpacity>
          </View>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            <View style={s.isi}>
              {langkah === 'kunci' ? (
                <>
                  <Text style={s.teks}>Fitur ini membaca foto buku catatanmu memakai AI gambar Gemini. Masukkan <Text style={{ fontWeight: '800' }}>kunci API Gemini punyamu</Text> (gratis) — tersimpan hanya di HP ini, tidak dikirim ke mana-mana selain ke Google saat membaca foto.</Text>
                  <Text style={s.label}>Kunci API Gemini</Text>
                  <TextInput value={kunciIsi} onChangeText={setKunciIsi} placeholder="Tempel kunci (diawali AIza…)" placeholderTextColor="#94a3b8" style={s.input} autoCapitalize="none" autoCorrect={false} secureTextEntry autoComplete="off" />
                  <TouchableOpacity style={s.btnUtama} activeOpacity={0.85} onPress={() => Linking.openURL('https://aistudio.google.com/apikey')}>
                    <Text style={s.btnUtamaTeks}>Ambil kunci gratis di Google AI Studio</Text>
                  </TouchableOpacity>
                  <Text style={s.teksKecil}>Di halaman itu: masuk dengan akun Googlemu → "Create API key" → salin kuncinya → tempel di sini.</Text>
                </>
              ) : null}

              {langkah === 'pilih' ? (
                <>
                  <Text style={s.teks}>Foto halaman buku catatan hari yang mau dimasukkan (maksimal 3 foto, mis. dua halaman sekaligus). Hasil bacaan tampil dulu untuk diperiksa — belum langsung tersimpan.</Text>
                  <View style={s.fotoBaris}>
                    {foto.map((f, i) => (
                      <View key={i} style={s.fotoBungkus}>
                        <Image source={{ uri: f.uri }} style={s.foto} />
                        <TouchableOpacity style={s.fotoHapus} onPress={() => setFoto((arr) => arr.filter((_, j) => j !== i))}>
                          <Text style={s.fotoHapusTeks}>×</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity style={[s.btnPilih, { flex: 1 }]} activeOpacity={0.85} onPress={() => tambahFoto('kamera')}>
                      <Text style={s.btnPilihTeks}>Ambil Foto</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.btnPilih, { flex: 1 }]} activeOpacity={0.85} onPress={() => tambahFoto('galeri')}>
                      <Text style={s.btnPilihTeks}>Dari Galeri</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => setLangkah('kunci')} activeOpacity={0.7}>
                    <Text style={s.tautan}>Ganti kunci API</Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {langkah === 'proses' ? (
                <View style={{ alignItems: 'center', paddingVertical: 34 }}>
                  <ActivityIndicator size="large" color="#0b2f5b" />
                  <Text style={[s.teks, { marginTop: 14, textAlign: 'center' }]}>{statusBaca || 'Sedang membaca tulisan tanganmu…'}{'\n'}Biasanya di bawah 30 detik.</Text>
                </View>
              ) : null}

              {langkah === 'periksa' ? (
                <>
                  <Text style={s.label}>Tanggal catatan</Text>
                  <PemilihTanggal nilai={tanggal} onUbah={setTanggal} />
                  {dilewati.length ? <Text style={s.teksKecil}>Dilewati (bukan penjualan): {dilewati.join(' · ')}</Text> : null}
                  {pengirim.map((p, i) => (
                    <View key={i} style={s.grup}>
                      <View style={s.baris}>
                        <NamaInput nilai={p.nama} daftar={namaPengirimLama} placeholder="Nama pengirim" tebal
                          onUbah={(v) => setP(i, (x) => ({ ...x, nama: v, jenis: jenisPengirimLama[kunciNama(v)] || x.jenis }))} />
                        {(() => {
                          const kembar = pengirim.filter((x) => kunciNama(x.nama) === kunciNama(p.nama) && kunciNama(p.nama));
                          if (kembar.length < 2) return null;
                          const urut = kembar.indexOf(p);
                          return <Text style={s.grupTotal}>({['I', 'II', 'III', 'IV', 'V'][urut] ?? urut + 1})</Text>;
                        })()}
                        <TouchableOpacity style={s.btnX} onPress={() => setPengirim((arr) => arr.filter((_, j) => j !== i))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                      </View>
                      {p.jenis !== 'Centengan' ? (
                        <View style={s.baris}>
                          <Text style={s.kolomLabel}>Ongkos</Text>
                          <InputFotoLokal nilai={p.ongkos} onUbah={(v) => setP(i, (x) => ({ ...x, ongkos: v }))} format={formatKetik} style={[s.input, { flex: 1 }]} placeholder="Ongkos" keyboardType="numeric" />
                        </View>
                      ) : null}
                      <View style={s.jenisRow}>
                        {(['Pengirim', 'Centengan'] as const).map((j) => (
                          <TouchableOpacity key={j} activeOpacity={0.8}
                            style={[s.jenisChip, p.jenis === j && s.jenisChipOn]}
                            onPress={() => setP(i, (x) => ({ ...x, jenis: j }))}>
                            <Text style={[s.jenisChipTeks, p.jenis === j && s.jenisChipTeksOn]}>{j}</Text>
                          </TouchableOpacity>
                        ))}
                        <Text style={s.grupTotal}>
                          {rp(p.barang.reduce((a, b) => a + b.pembeli.reduce((x, r) => x + totalBarisFoto(r), 0), 0))}
                        </Text>
                      </View>
                      {p.barang.map((b, k) => {
                        const jumlah = b.pembeli.reduce((a, r) => a + keDesimal(r.qty), 0);
                        const totalBuku = keDesimal(b.qtyTotal);
                        const takKlop = totalBuku > 0 && jumlah !== totalBuku;
                        return (
                          <View key={k} style={s.barang}>
                            <View style={s.baris}>
                              <NamaInput nilai={b.nama} daftar={namaBarangLama} placeholder="Nama barang" tebal
                                onUbah={(v) => setB(i, k, (x) => ({ ...x, nama: v }))} />
                              <TouchableOpacity style={s.btnX} onPress={() => setP(i, (x) => ({ ...x, barang: x.barang.filter((_, j) => j !== k) }))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                            </View>
                            <View style={s.labelKolomRow}>
                              <Text style={[s.labelKolom, { flex: 1 }]}>Dus</Text>
                              <Text style={[s.labelKolom, { flex: 1 }]}>Qty total</Text>
                              <Text style={[s.labelKolom, { flex: 1.4 }]}>Modal/kg</Text>
                            </View>
                            <View style={s.baris}>
                              <InputFotoLokal nilai={b.dus} onUbah={(v) => setB(i, k, (x) => ({ ...x, dus: v }))} format={formatKetikDesimal} style={[s.input, { flex: 1, textAlign: 'center' }]} placeholder="Dus" keyboardType="decimal-pad" />
                              <InputFotoLokal nilai={b.qtyTotal} onUbah={(v) => setB(i, k, (x) => ({ ...x, qtyTotal: v }))} format={formatKetikDesimal} style={[s.input, { flex: 1, textAlign: 'center' }]} placeholder="Qty" keyboardType="decimal-pad" />
                              <InputFotoLokal nilai={b.modal} onUbah={(v) => setB(i, k, (x) => ({ ...x, modal: v }))} format={formatKetik} style={[s.input, { flex: 1.4 }]} placeholder="Modal/kg" keyboardType="numeric" />
                            </View>
                            {takKlop ? <Text style={s.ingat}>Jumlah pembeli {formatAngka(jumlah)} ≠ total buku {formatAngka(totalBuku)} — periksa lagi</Text> : null}
                            {b.pembeli.length ? <Text style={[s.labelKolom, { textAlign: 'left', marginTop: 4, marginBottom: 4 }]}>Pembeli</Text> : null}
                            {b.pembeli.map((r, l) => {
                              const total = totalBarisFoto(r);
                              const selisih = !r.lapak && r.totalTertulis && r.totalTertulis !== Math.round(keDesimal(r.qty) * keAngka(r.harga))
                                ? Math.round(keDesimal(r.qty) * keAngka(r.harga)) - r.totalTertulis : 0;
                              return (
                                <View key={l}>
                                  <View style={s.baris}>
                                    {r.lapak
                                      ? (
                                        <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                                          {(['Lapak', 'Lapak II'] as const).map((j) => (
                                            <TouchableOpacity key={j} activeOpacity={0.8}
                                              style={[s.input, s.lapakKotak, r.lapakJenis === j ? null : { backgroundColor: '#f1f5f9' }]}
                                              onPress={() => setBaris(i, k, l, (x) => ({ ...x, lapakJenis: j }))}>
                                              <Text style={[s.lapakTeks, r.lapakJenis === j ? null : { color: '#64748b' }]}>{j}</Text>
                                            </TouchableOpacity>
                                          ))}
                                        </View>
                                      )
                                      : <NamaInput nilai={r.nama} daftar={namaPembeliLama} placeholder="Pembeli"
                                          onUbah={(v) => setBaris(i, k, l, (x) => ({ ...x, nama: v }))} />}
                                    <TouchableOpacity style={s.btnX} onPress={() => setB(i, k, (x) => ({ ...x, pembeli: x.pembeli.filter((_, j) => j !== l) }))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                                  </View>
                                  <View style={s.baris}>
                                    <Text style={s.kolomLabel}>Qty</Text>
                                    <InputFotoLokal nilai={r.qty} onUbah={(v) => setBaris(i, k, l, (x) => ({ ...x, qty: v }))} format={formatKetikDesimal} style={[s.input, { flex: 1, textAlign: 'center' }]} placeholder="Qty" keyboardType="decimal-pad" />
                                    <Text style={s.kolomLabel}>Harga</Text>
                                    <InputFotoLokal nilai={r.harga} format={formatKetik} onUbah={(v) => setBaris(i, k, l, (x) => {
                                      const hargaBaru = v;
                                      // Harga Lapak diedit: Du ikut total baru,
                                      // tidak menahan total lama diam-diam.
                                      if (x.lapak && keAngka(x.du) > 0) {
                                        const duBaru = Math.round(keDesimal(x.qty) * keAngka(hargaBaru));
                                        return { ...x, harga: hargaBaru, du: duBaru ? formatAngka(duBaru) : '', totalTertulis: duBaru || null };
                                      }
                                      return { ...x, harga: hargaBaru };
                                    })} style={[s.input, { flex: 1.4 }]} placeholder="Harga" keyboardType="numeric" />
                                  </View>
                                  {r.lapak ? (
                                    <View style={s.baris}>
                                      <Text style={s.kolomLabel}>Du</Text>
                                      <InputFotoLokal nilai={r.du} format={formatKetik} onUbah={(v) => setBaris(i, k, l, (x) => ({ ...x, du: v, totalTertulis: keAngka(v) || null }))}
                                        style={[s.input, { flex: 1 }]} placeholder="Total uang Lapak (Du) — kosongkan bila tidak ada" keyboardType="numeric" />
                                      {r.du ? (
                                        <TouchableOpacity style={s.btnX} onPress={() => setBaris(i, k, l, (x) => ({ ...x, du: '', totalTertulis: null }))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                                      ) : null}
                                    </View>
                                  ) : null}
                                  <Text style={s.barisInfo}>
                                    = {rp(total)}
                                    {r.lapak && keAngka(r.du) > 0 ? ' · dari Du' : ''}
                                    {r.dus ? ` · ${r.dus} dus` : ''}
                                    {r.tanggalLain ? ` · terjual ${tglSingkat(r.tanggalLain)}` : ''}
                                  </Text>
                                  {selisih !== 0 ? <Text style={s.potonganInfo}>Di buku tertulis {rp(r.totalTertulis as number)} — selisih {rp(Math.abs(selisih))} = potongan saat bayar nanti</Text> : null}
                                </View>
                              );
                            })}
                            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                              <TouchableOpacity style={s.btnMini} onPress={() => setB(i, k, (x) => ({ ...x, pembeli: [...x.pembeli, { nama: '', lapak: false, lapakJenis: 'Lapak', dus: '', qty: '', harga: '', totalTertulis: null, du: '', tanggalLain: null }] }))}>
                                <Text style={s.btnMiniTeks}>+ Pembeli</Text>
                              </TouchableOpacity>
                              <TouchableOpacity style={s.btnMini} onPress={() => setB(i, k, (x) => ({ ...x, pembeli: [...x.pembeli, { nama: '', lapak: true, lapakJenis: 'Lapak', dus: '', qty: '', harga: '', totalTertulis: null, du: '', tanggalLain: null }] }))}>
                                <Text style={s.btnMiniTeks}>+ Lapak</Text>
                              </TouchableOpacity>
                              <TouchableOpacity style={s.btnMini} onPress={() => setB(i, k, (x) => ({ ...x, pembeli: [...x.pembeli, { nama: '', lapak: true, lapakJenis: 'Lapak II', dus: '', qty: '', harga: '', totalTertulis: null, du: '', tanggalLain: null }] }))}>
                                <Text style={s.btnMiniTeks}>+ Lapak II</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        );
                      })}
                      <TouchableOpacity style={s.btnMini} onPress={() => setP(i, (x) => ({ ...x, barang: [...x.barang, { nama: '', dus: '', qtyTotal: '', modal: '', pembeli: [] }] }))}>
                        <Text style={s.btnMiniTeks}>+ Barang</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                  <TouchableOpacity style={s.btnMini} onPress={() => setPengirim((arr) => [...arr, { nama: '', jenis: 'Pengirim', ongkos: '', barang: [] }])}>
                    <Text style={s.btnMiniTeks}>+ Pengirim</Text>
                  </TouchableOpacity>

                  {diluar.map((d, i) => (
                    <View key={i} style={s.grup}>
                      <View style={s.baris}>
                        <Text style={s.grupLabel}>Diluar</Text>
                        <NamaInput nilai={d.nama} daftar={namaPembeliLama} placeholder="Nama pembeli Diluar" tebal
                          onUbah={(v) => setD(i, (x) => ({ ...x, nama: v }))} />
                        <TouchableOpacity style={s.btnX} onPress={() => setDiluar((arr) => arr.filter((_, j) => j !== i))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                      </View>
                      <View style={s.jenisRow}>
                        <Text style={s.grupTotal}>
                          {rp(d.items.reduce((a, it) => a + Math.round(keDesimal(it.qty) * keAngka(it.harga)), 0))}
                        </Text>
                      </View>
                      {d.items.length ? <Text style={[s.labelKolom, { textAlign: 'left', marginTop: 4, marginBottom: 4 }]}>Barang Diluar</Text> : null}
                      {d.items.map((it, k) => (
                        <View key={k}>
                          <View style={s.baris}>
                            <NamaInput nilai={it.nama} daftar={namaBarangLama} placeholder="Barang"
                              onUbah={(v) => setD(i, (x) => ({ ...x, items: x.items.map((y, j) => (j === k ? { ...y, nama: v } : y)) }))} />
                            <TouchableOpacity style={s.btnX} onPress={() => setD(i, (x) => ({ ...x, items: x.items.filter((_, j) => j !== k) }))}><Text style={s.btnXTeks}>×</Text></TouchableOpacity>
                          </View>
                          <View style={s.baris}>
                            <Text style={s.kolomLabel}>Qty</Text>
                            <InputFotoLokal nilai={it.qty} format={formatKetikDesimal} onUbah={(v) => setD(i, (x) => ({ ...x, items: x.items.map((y, j) => (j === k ? { ...y, qty: v } : y)) }))} style={[s.input, { flex: 1, textAlign: 'center' }]} placeholder="Qty" keyboardType="decimal-pad" />
                            <Text style={s.kolomLabel}>Harga</Text>
                            <InputFotoLokal nilai={it.harga} format={formatKetik} onUbah={(v) => setD(i, (x) => ({ ...x, items: x.items.map((y, j) => (j === k ? { ...y, harga: v } : y)) }))} style={[s.input, { flex: 1.4 }]} placeholder="Harga" keyboardType="numeric" />
                          </View>
                          <Text style={s.barisInfo}>= {rp(Math.round(keDesimal(it.qty) * keAngka(it.harga)))}</Text>
                        </View>
                      ))}
                      <TouchableOpacity style={s.btnMini} onPress={() => setD(i, (x) => ({ ...x, items: [...x.items, { nama: '', qty: '', harga: '' }] }))}>
                        <Text style={s.btnMiniTeks}>+ Barang Diluar</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                  <TouchableOpacity style={s.btnMini} onPress={() => setDiluar((arr) => [...arr, { nama: '', items: [{ nama: '', qty: '', harga: '' }] }])}>
                    <Text style={s.btnMiniTeks}>+ Diluar</Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
          </ScrollView>
          <View style={s.kaki}>
            <TouchableOpacity style={s.btnBatal} activeOpacity={0.8} onPress={onClose} disabled={langkah === 'proses'}>
              <Text style={s.btnBatalTeks}>Batal</Text>
            </TouchableOpacity>
            {langkah === 'kunci' ? (
              <TouchableOpacity style={s.btnSimpan} activeOpacity={0.8} onPress={simpanKunci}>
                <Text style={s.btnSimpanTeks}>Simpan Kunci</Text>
              </TouchableOpacity>
            ) : null}
            {langkah === 'pilih' ? (
              <TouchableOpacity style={[s.btnSimpan, !foto.length ? { opacity: 0.45 } : null]} activeOpacity={0.8} onPress={baca} disabled={!foto.length}>
                <Text style={s.btnSimpanTeks}>Baca Foto</Text>
              </TouchableOpacity>
            ) : null}
            {langkah === 'periksa' ? (
              <TouchableOpacity style={[s.btnSimpan, !bisaSimpan ? { opacity: 0.45 } : null]} activeOpacity={0.8} onPress={simpanSemua} disabled={!bisaSimpan}>
                <Text style={s.btnSimpanTeks}>{`Simpan Semua (${jumlahBaris})`}</Text>
              </TouchableOpacity>
            ) : null}
            {langkah === 'proses' ? (
              <View style={[s.btnSimpan, { opacity: 0.45 }]}><Text style={s.btnSimpanTeks}>Membaca…</Text></View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  latar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)', justifyContent: 'center', padding: 16 },
  kartu: { backgroundColor: '#ffffff', borderRadius: theme.radius.glass, maxHeight: '94%', shadowColor: '#0f172a', shadowOpacity: 0.28, shadowRadius: 28, shadowOffset: { width: 0, height: 14 }, elevation: 12 },
  kepala: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22, paddingTop: 20, paddingBottom: 4 },
  judul: { fontSize: 19, fontWeight: '800', color: '#0f172a', flex: 1 },
  tutup: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  tutupTeks: { fontSize: 24, color: '#94a3b8', lineHeight: 26 },
  isi: { paddingHorizontal: 22, paddingTop: 2, paddingBottom: 14 },
  label: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: '#94a3b8', marginTop: 14, marginBottom: 7 },
  teks: { fontSize: 14, lineHeight: 20, color: '#334155', marginTop: 8 },
  teksKecil: { fontSize: 12, lineHeight: 17, color: '#64748b', marginTop: 8 },
  input: { borderRadius: theme.radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14.5, color: '#0f172a', backgroundColor: '#f1f5f9' },
  btnUtama: { marginTop: 14, backgroundColor: '#0b2f5b', borderRadius: theme.radius.md, paddingVertical: 13, alignItems: 'center' },
  btnUtamaTeks: { color: '#ffffff', fontSize: 14.5, fontWeight: '800' },
  btnPilih: { marginTop: 12, backgroundColor: '#eef4fb', borderRadius: theme.radius.md, paddingVertical: 13, alignItems: 'center', borderWidth: 1, borderColor: '#c7dbf5' },
  btnPilihTeks: { color: '#0b2f5b', fontSize: 14.5, fontWeight: '800' },
  tautan: { marginTop: 14, fontSize: 13, fontWeight: '700', color: '#4338ca', textDecorationLine: 'underline' },
  fotoBaris: { flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' },
  fotoBungkus: { position: 'relative' },
  foto: { width: 92, height: 120, borderRadius: theme.radius.inner, backgroundColor: '#e2e8f0' },
  fotoHapus: { position: 'absolute', top: -7, right: -7, width: 24, height: 24, borderRadius: 12, backgroundColor: '#dc2626', alignItems: 'center', justifyContent: 'center' },
  fotoHapusTeks: { color: '#ffffff', fontSize: 15, fontWeight: '800', lineHeight: 17 },
  kaki: { flexDirection: 'row', gap: 10, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 18 },
  btnBatal: { paddingHorizontal: 20, paddingVertical: 13, borderRadius: 999, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  btnBatalTeks: { fontSize: 14.5, fontWeight: '700', color: '#475569' },
  btnSimpan: { flex: 1, paddingVertical: 13, borderRadius: 999, backgroundColor: '#0b2f5b', alignItems: 'center', justifyContent: 'center' },
  btnSimpanTeks: { fontSize: 14.5, fontWeight: '800', color: '#ffffff' },
  grup: { backgroundColor: '#f8fafc', borderRadius: theme.radius.tile, padding: 12, marginTop: 14 },
  grupLabel: { fontSize: 12, fontWeight: '800', color: '#64748b', alignSelf: 'center' },
  barang: { backgroundColor: '#ffffff', borderRadius: theme.radius.md, padding: 10, marginTop: 10 },
  baris: { flexDirection: 'row', gap: 6, alignItems: 'center', marginBottom: 6 },
  barisInfo: { fontSize: 12, color: '#64748b', marginLeft: 4, marginBottom: 7 },
  ingat: { fontSize: 12, fontWeight: '700', color: '#dc2626', marginBottom: 7 },
  potonganInfo: { fontSize: 12, fontWeight: '600', color: '#b45309', marginLeft: 4, marginTop: -5, marginBottom: 7 },
  lapakKotak: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fdf2f8' },
  lapakTeks: { fontSize: 13.5, fontWeight: '800', color: '#be185d' },
  btnX: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#fee2e2', alignItems: 'center', justifyContent: 'center' },
  btnXTeks: { color: '#dc2626', fontSize: 15, fontWeight: '800', lineHeight: 17 },
  saranRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  saranChip: { backgroundColor: '#eef4fb', borderWidth: 1, borderColor: '#c7dbf5', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  saranChipTeks: { fontSize: 12.5, fontWeight: '700', color: '#0b2f5b' },
  jenisRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  jenisChip: { borderRadius: 999, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#ffffff', paddingHorizontal: 12, paddingVertical: 5 },
  jenisChipOn: { backgroundColor: '#0b2f5b', borderColor: '#0b2f5b' },
  jenisChipTeks: { fontSize: 12, fontWeight: '700', color: '#475569' },
  jenisChipTeksOn: { color: '#ffffff' },
  grupTotal: { flex: 1, textAlign: 'right', fontSize: 13.5, fontWeight: '800', color: '#0b2f5b' },
  kolomLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', color: '#94a3b8', width: 52 },
  labelKolomRow: { flexDirection: 'row', gap: 6, marginTop: 2, marginBottom: 4, paddingHorizontal: 2 },
  labelKolom: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: '#94a3b8', textAlign: 'center' },
  btnMini: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#ffffff' },
  btnMiniTeks: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
});
