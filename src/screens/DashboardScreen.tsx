import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, Image, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, Vibration, View, type TextStyle, type ViewStyle } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import { hitungBelumLengkap } from '../lib/belumLengkap';
import { formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import { buatAlokasi, buatLapakBayar, hitungLabaPerBulan, hitungSetoranBelum, sisaDiluar, sisaTrx, type HasilSetorBelum } from '../lib/hitung';
import {
  bacaBackupTerakhir, bacaTeksFile, catatBackupTerakhir, eksporCsvCadangan, kumpulkanCadangan,
  pesanBackup, pulihkanCadangan, simpanJsonCadangan, teksRingkasan, validasiCadangan, verifikasiChecksumCadangan,
} from '../lib/cadangan';
import { PREFIX_FILE_APP, useGoogleDrive, type DriveFile } from '../lib/drive';
import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, SetoranPengirim, TransaksiPengecer, UangMakanAbsen, UangMakanBayar } from '../lib/types';
import { useAuth } from '../context/AuthContext';
import { AppHeader, GlassCard, StateView, screenStyles } from '../components/common';
import { FaIcon, PhIcon, RiIcon, type PhName, type RiName } from '../components/icons';
import { theme } from '../theme';

// Logo transparan agar menyatu dengan kartu kop kaca (tanpa kotak putih).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo-transparent.png');

// Teks persis dari index.html web (font-arabic, dir=rtl).
const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

// Menu Dashboard tinggal empat (perintah Jamalul 22 Des 2026): ubin
// Uang Makan dan Cetak Bon dihapus — Uang Makan tetap tab di menu Laba,
// Cetak Bon tetap tombol Cetak di menu Bon. Label ubin sama persis tab
// menu floating; teks deskripsinya mengikuti tab di dalam menunya
// (Jamalul 22 Des 2026: yang diubah teks deskripsinya, tetap ditampilkan).
// Ikon sama web (remixicon penjualan/nota, phosphor fill laba/bon).
const MENU: Array<{ target: string; label: string; desc: string; set: 'ri' | 'ph'; icon: RiName | PhName }> = [
  { target: 'Penjualan', label: 'Penjualan', desc: 'Pengecer/Lapak', set: 'ri', icon: 'shopping-cart-2-fill' },
  { target: 'Nota', label: 'Nota', desc: 'Pengirim/Centengan/Rekap', set: 'ri', icon: 'file-edit-fill' },
  { target: 'Laba', label: 'Laba', desc: 'Omzet/UM/Rekap', set: 'ph', icon: 'chart-line-up' },
  { target: 'Bon', label: 'Bon', desc: 'Belum Bayar/Pembayaran/Cetak', set: 'ph', icon: 'receipt' },
];

interface BulanRow { key: string; label: string; hari: number; untung: number; }

const isoOf = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// Ukuran font nilai strip dihitung pasti dari panjang teksnya. JANGAN pakai
// adjustsFontSizeToFit untuk teks ini: di Android ia menyusutkan teks
// (apalagi yang bersarang) secara berlebihan sampai tampil kecil sekali —
// itu penyebab tulisan strip tampil kecil di HP Jamalul (8 Des 00:17 &
// 00:27), dan minimumFontScale tidak berpengaruh di Android.
const ukuranNilaiStrip = (n: number) => {
  const len = formatRupiah(n).length;
  if (len <= 10) return 19;
  if (len <= 12) return 17.5;
  if (len <= 14) return 15.5;
  return 14.5;
};

// Kerangka berkilau saat pemuatan pertama (saran tampilan yang disetujui
// Jamalul 8 Des 00:14): balok-balok redup berdenyut menggantikan spinner,
// mengikuti bentuk kartu Dashboard.
function SkeletonDashboard() {
  const op = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const anim = Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(op, { toValue: 0.45, duration: 700, useNativeDriver: true }),
    ]));
    anim.start();
    return () => anim.stop();
  }, [op]);
  const bar = (w: number | string, h: number, mt = 10) => (
    <Animated.View style={{ opacity: op, width: w as any, height: h, marginTop: mt, borderRadius: theme.radius.xs, backgroundColor: 'rgba(11,47,91,0.10)' }} />
  );
  return (
    <GlassCard>
      {bar('55%', 16, 0)}
      {bar('100%', 46)}
      {bar('84%', 14)}
      {bar('63%', 14)}
    </GlassCard>
  );
}

// Baris kop rata kiri-kanan (justify sungguhan, permintaan Jamalul
// 22 Des 2026): kata — atau huruf untuk judul satu kata — disebar
// space-between sampai tepi kiri dan kanan kolom sama persis.
// textAlign:'justify' saja tidak meregangkan baris tunggal/terakhir di RN.
function BarisRataKiriKanan({ teks, style, wadahStyle, perHuruf }: {
  teks: string; style: TextStyle; wadahStyle?: ViewStyle; perHuruf?: boolean;
}) {
  const token = perHuruf ? teks.split('') : teks.split(' ');
  return (
    <View style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }, wadahStyle]}
      accessible accessibilityLabel={teks}>
      {token.map((t, i) => (
        <Text key={i} style={[style, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit>{t}</Text>
      ))}
    </View>
  );
}

export default function DashboardScreen({ navigation }: any) {
  const { session, signOut, peran, bacaSaja } = useAuth();
  const [bulanRows, setBulanRows] = useState<BulanRow[]>([]);
  const [tagihan, setTagihan] = useState(0);
  const [setorBelum, setSetorBelum] = useState<HasilSetorBelum | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Sudah pernah berhasil memuat? Strip angka hanya tampil sesudah itu:
  // gagal muat pertama tidak boleh menampilkan strip Rp0 seolah data kosong.
  const [pernahMuat, setPernahMuat] = useState(false);
  const [keluarBusy, setKeluarBusy] = useState(false);
  const [hubungBusy, setHubungBusy] = useState(false);
  // Baris centengan modal-kosong-semua: kartu gabungan hitungSetoranBelum
  // hanya lahir bila sisa > 0, jadi baris Rp0 ini ditampilkan sendiri.
  const [centenganKosong, setCentenganKosong] = useState<Array<{ nama: string; hari: string; pId: string; ket: string; daftarBarang: string[] }>>([]);
  const [storageOpen, setStorageOpen] = useState(false);
  // Keadaan akordeon Penyimpanan & Cadangan (tombol-tombol web yang berfungsi).
  const [backupTerakhir, setBackupTerakhir] = useState(0);
  const [cadBusy, setCadBusy] = useState<string | null>(null);
  const [cadStatus, setCadStatus] = useState('');
  // Backup Drive hanya admin (keputusan Jamalul 22 Des 2026).
  const drive = useGoogleDrive(peran === 'admin');
  const [driveStatus, setDriveStatus] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFile[]>([]);
  const [drivePilih, setDrivePilih] = useState('');
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveSemua, setDriveSemua] = useState(false);
  const driveSapaRef = useRef(false);

  const [hariIni, setHariIni] = useState(hariIniISO());
  const hariIniRef = useRef(hariIni);
  const [cal, setCal] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [selected, setSelected] = useState(hariIniISO());
  const [adaSet, setAdaSet] = useState<Set<string>>(new Set());
  const [modalKosongSet, setModalKosongSet] = useState<Set<string>>(new Set());
  const [belumLengkapSet, setBelumLengkapSet] = useState<Set<string>>(new Set());

  // "Laba per bulan" + "Belum bayar" persis dua kartu di bawah Menu pada web.
  // Keduanya memakai perhitungan yang SAMA dengan layar Laba & Bon (bukan
  // estimasi terpisah): laba dari hitungLabaPerBulan() (rumus hariDetail web)
  // dan Belum bayar = Σ sisa tagihan pengecer (non-Lapak) + diluar dari
  // alokasi pembayaran buatAlokasi() — angka yang sama dengan total di Bon.
  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const refsRef = useRef<unknown[] | null>(null);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    // Spinner hanya untuk muat pertama / tarik-sengaja: sesudah ada data,
    // penyegaran berjalan diam-diam di latar (15 Des).
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const [trx, barang, pengirim, diluar, pembayaran, makan, absen, setoran, pecahan, rincian] = await Promise.all([
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1500, { segar: paksa }),
        ambilTabel<BarangMasuk>('barang_masuk', 800, { segar: paksa }),
        ambilTabel<Pengirim>('pengirim', 400, { segar: paksa }),
        ambilTabel<Diluar>('diluar', 500, { segar: paksa }),
        ambilTabel<Pembayaran>('pembayaran', 1500, { segar: paksa }),
        ambilTabel<UangMakanBayar>('uang_makan_bayar', 300, { segar: paksa }),
        ambilTabel<UangMakanAbsen>('uang_makan_absen', 600, { segar: paksa }),
        ambilTabel<SetoranPengirim>('setoran_pengirim', 600, { segar: paksa }),
        ambilTabel<PecahanNota>('pecahan_nota', 200, { segar: paksa }),
        ambilTabel<PembayaranRincian>('pembayaran_rincian', 2000, { segar: paksa }),
      ]);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      setPernahMuat(true);
      const refs = [trx, barang, pengirim, diluar, pembayaran, makan, absen, setoran, pecahan, rincian];
      if (!paksa && refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
      refsRef.current = refs;
      // Titik hijau kalender dari data yang sama (dulu 3 query terpisah
      // tiap Dashboard difokuskan): tanggal ada barang/diluar/pengirim.
      setAdaSet(new Set([
        ...barang.map((b) => b.hari), ...diluar.map((d) => d.hari), ...pengirim.map((p) => p.hari),
      ].filter(Boolean) as string[]));
      // Tanda ⚠ tanggal yang datanya belum lengkap (qty tak klop,
      // harga/Lapak kosong, modal kosong) — Jamalul 15 Des 23:47.
      setBelumLengkapSet(new Set(hitungBelumLengkap(pengirim, barang, trx, diluar, pecahan, hariIniISO(), true).keys()));
      // Pengirim (per tanggal) yang masih punya barang modal kosong —
      // untuk tanda ⚠ di samping tanggal pada kartu Setoran Belum Lunas
      // (perintah Jamalul 9 Des 20:15). Barang terpecah nota dihitung
      // terisi bila salah satu pecahannya bermodal.
      setModalKosongSet(new Set(
        barang
          .filter((b) => (Number(b.qty) || 0) > 0 && (Number(b.modal) || 0) <= 0
            && !pecahan.some((pc) => pc.barang_masuk_id === b.id && (Number(pc.modal) || 0) > 0))
          .map((b) => b.pengirim_id || '')
          .filter(Boolean),
      ));
      const alok = buatAlokasi(pembayaran, trx, diluar);
      let sisa = 0;
      for (const t of trx) sisa += sisaTrx(t, alok);
      for (const x of diluar) sisa += sisaDiluar(x, alok);
      setTagihan(sisa);
      setBulanRows(hitungLabaPerBulan({ trx, barang, pengirim, diluar, makan, absen, alok, pecahan, lapakBayar: buatLapakBayar(rincian) }, NAMA_BULAN, hariIniISO()));
      // "Setoran Belum Lunas" di bawah kartu Belum bayar, persis web
      // (setorBelumGrouped): kartu per pengirim + kartu gabungan Centengan,
      // hanya tampil bila ada setoran yang belum lunas.
      setSetorBelum(hitungSetoranBelum(pengirim, barang, setoran, pecahan));
      // Centengan yang barangnya modal kosong SEMUA pada hari itu
      // (predikat sama dengan hitungSetoranBelum): tetap ditampilkan
      // walau kartu gabungannya tidak lahir karena sisa Rp0.
      setCentenganKosong(pengirim
        .filter((pg) => pg.jenis === 'Centengan')
        .flatMap((pg) => {
          const bs = barang.filter((b) => b.pengirim_id === pg.id && (Number(b.qty) || 0) > 0);
          const kosongSemua = bs.length > 0 && bs.every((b) => (Number(b.modal) || 0) <= 0
            && !pecahan.some((pc) => pc.barang_masuk_id === b.id && (Number(pc.modal) || 0) > 0));
          return kosongSemua && pg.hari
            ? [{ nama: pg.nama ?? '-', hari: pg.hari, pId: pg.id, ket: bs.map((b) => b.nama || '-').join(', '), daftarBarang: bs.map((b) => b.nama || '-') }]
            : [];
        }));
    } catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat data'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);

  // Hari ini/kalender sinkron saat fokus dan tepat tengah malam:
  // pilihan & bulan yang sedang mengikuti hari lama ikut pindah,
  // pilihan tanggal lain yang disengaja tidak diganggu.
  const segarkanHariIni = useCallback(() => {
    const kini = hariIniISO();
    if (kini === hariIniRef.current) return;
    const lama = hariIniRef.current;
    hariIniRef.current = kini;
    setHariIni(kini);
    setSelected((sel) => (sel === lama ? kini : sel));
    const [ly, lm] = lama.split('-').map(Number);
    const [ky, km] = kini.split('-').map(Number);
    setCal((c) => (c.y === ly && c.m === lm - 1 ? { y: ky, m: km - 1 } : c));
    load();
  }, [load]);
  useEffect(() => {
    const kini = new Date();
    const tengahMalam = new Date(kini.getFullYear(), kini.getMonth(), kini.getDate() + 1, 0, 0, 1);
    const timer = setTimeout(segarkanHariIni, tengahMalam.getTime() - kini.getTime());
    return () => clearTimeout(timer);
  }, [hariIni, segarkanHariIni]);
  useFocusEffect(useCallback(() => { segarkanHariIni(); load(); }, [load, segarkanHariIni]));
  useFocusEffect(useCallback(() => { if (!bacaSaja) bacaBackupTerakhir().then(setBackupTerakhir).catch(() => {}); }, [bacaSaja]));

  // ---- Penyimpanan & Cadangan: perangkat ----
  const terapkanPemulihan = useCallback(async (teks: string, sumber: string) => {
    // Akun hanya-lihat tidak boleh memulihkan cadangan (itu menulis data).
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa memulihkan cadangan.'); return; }
    let cek;
    let checksumCocok = false;
    try {
      cek = validasiCadangan(teks);
      checksumCocok = await verifikasiChecksumCadangan(cek.data);
    }
    catch (e: any) { Alert.alert('Cadangan ditolak', `${e?.message ?? 'Format tidak valid'} Data aplikasi tidak diubah.`); return; }
    const tglDibuat = cek.ringkasan.exportedAt ? new Date(cek.ringkasan.exportedAt) : null;
    const dibuat = tglDibuat && !Number.isNaN(tglDibuat.getTime())
      ? tglDibuat.toLocaleString('id-ID')
      : (cek.ringkasan.exportedAt ?? 'tidak tercatat');
    Alert.alert(
      'Pulihkan cadangan?',
      `${teksRingkasan(cek.ringkasan)}\n\nTotal ${cek.ringkasan.total} baris. Sumber: ${sumber}. Dibuat: ${dibuat}. ${checksumCocok ? 'Checksum cocok.' : 'Cadangan lama tanpa checksum.'}\n\nPemulihan MENIMPA data aplikasi saat ini dengan isi cadangan (baris yang tidak ada di cadangan akan ditandai terhapus; tabel cadangan yang kosong dikosongkan). Lanjutkan?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Pulihkan', style: 'destructive', onPress: async () => {
            setCadBusy('pulih'); setDriveBusy(true);
            try {
              const n = await pulihkanCadangan(cek.data);
              await load(true);
              Alert.alert('Pemulihan selesai', `${n} baris berhasil dipulihkan dari cadangan.`);
            } catch (e: any) {
              // Gagal sebagian: muat ulang agar yang tampil keadaan
              // sebenarnya, bukan data sebelum pemulihan.
              await load(true).catch(() => {});
              Alert.alert('Pemulihan gagal', e?.message ?? 'Terjadi kesalahan.');
            }
            finally { setCadBusy(null); setDriveBusy(false); }
          },
        },
      ],
    );
  }, [load, bacaSaja]);

  const onSimpanJson = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa menyimpan cadangan JSON.'); return; }
    setCadBusy('json'); setCadStatus('');
    try {
      const { nama, tersimpan } = await simpanJsonCadangan();
      if (tersimpan) {
        setBackupTerakhir(Date.now());
        setCadStatus(`✓ Cadangan ${nama} tersimpan di folder pilihan.`);
      } else {
        // Jalur bagikan: penyelesaian/batal tidak terdeteksi, jadi
        // cadangan terakhir tidak dicatat.
        setCadStatus(`Cadangan ${nama} disiapkan untuk dibagikan. Belum tercatat sebagai cadangan terakhir sampai benar-benar tersimpan.`);
      }
    } catch (e: any) { Alert.alert('Simpan JSON gagal', e?.message ?? 'Terjadi kesalahan.'); }
    finally { setCadBusy(null); }
  }, [bacaSaja]);

  const onMuatJson = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa memulihkan cadangan.'); return; }
    try {
      const hasil = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
      if (hasil.canceled || !hasil.assets?.length) return;
      const teks = await bacaTeksFile(hasil.assets[0].uri);
      await terapkanPemulihan(teks, 'berkas perangkat');
    } catch (e: any) { Alert.alert('Muat JSON gagal', e?.message ?? 'Berkas tidak bisa dibaca.'); }
  }, [terapkanPemulihan, bacaSaja]);

  const onEksporCsv = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa mengekspor CSV.'); return; }
    setCadBusy('csv'); setCadStatus('');
    try {
      const nama = await eksporCsvCadangan();
      setCadStatus(`Ekspor ${nama} disiapkan untuk dibagikan.`);
    } catch (e: any) { Alert.alert('Ekspor CSV gagal', e?.message ?? 'Terjadi kesalahan.'); }
    finally { setCadBusy(null); }
  }, [bacaSaja]);

  // ---- Penyimpanan & Cadangan: Google Drive ----
  useEffect(() => { if (drive.galatAuth) setDriveStatus(`Gagal: ${drive.galatAuth}`); }, [drive.galatAuth]);
  // Token berubah/mati: daftar & pilihan milik sesi/akun sebelumnya
  // dibuang, sapaan daftar dijalankan lagi untuk token baru.
  useEffect(() => {
    setDriveFiles([]);
    setDrivePilih('');
    setDriveSemua(false);
    driveSapaRef.current = false;
  }, [drive.versiToken]);
  // Pasang daftar baru: tampil yang terbaru saja, sisanya lewat
  // "Lihat semua"; pilihan selalu cadangan terbaru.
  const terapkanDaftarDrive = useCallback((files: DriveFile[]) => {
    setDriveFiles(files);
    // Daftar baru selalu mulai dari yang terbaru saja; pilihan ikut
    // yang terbaru agar tombol Pulihkan tidak menunjuk berkas tersembunyi.
    setDriveSemua(false);
    setDrivePilih(files[0]?.id ?? '');
  }, []);
  useEffect(() => {
    if (bacaSaja || !drive.terhubung || driveSapaRef.current) return;
    driveSapaRef.current = true;
    (async () => {
      setDriveBusy(true);
      try {
        const files = await drive.listBackups();
        terapkanDaftarDrive(files);
        setDriveStatus('✓ Google Drive terhubung · folder ATS-TSURAYYA BACKUP siap.');
      } catch (e: any) { setDriveStatus(`Gagal: ${e?.message ?? e}`); }
      finally { setDriveBusy(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bacaSaja, drive.terhubung, drive.versiToken]);

  const onDriveBackup = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa backup ke Google Drive.'); return; }
    if (!drive.terhubung) { setDriveStatus('Hubungkan Google Drive dulu.'); return; }
    setDriveBusy(true); setDriveStatus('Membuat backup ke Google Drive...');
    try {
      const data = await kumpulkanCadangan();
      const nama = PREFIX_FILE_APP + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
      await drive.uploadJson(JSON.stringify(data, null, 2), nama);
      await catatBackupTerakhir();
      setBackupTerakhir(Date.now());
      await drive.pruneBackups().catch(() => {});
      const files = await drive.listBackups();
      terapkanDaftarDrive(files);
      setDriveStatus(`✓ Backup Drive berhasil · ${new Date().toLocaleString('id-ID')}`);
    } catch (e: any) { setDriveStatus(`Backup gagal: ${e?.message ?? e}`); }
    finally { setDriveBusy(false); }
  }, [bacaSaja, drive, terapkanDaftarDrive]);

  const onDriveList = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa melihat backup Google Drive.'); return; }
    if (!drive.terhubung) { setDriveStatus('Hubungkan Google Drive dulu.'); return; }
    setDriveBusy(true);
    try {
      const files = await drive.listBackups();
      terapkanDaftarDrive(files);
      setDriveStatus(`${files.length} cadangan ditemukan di Google Drive.`);
    } catch (e: any) { setDriveStatus(`Gagal membaca backup: ${e?.message ?? e}`); }
    finally { setDriveBusy(false); }
  }, [bacaSaja, drive, terapkanDaftarDrive]);

  const onDriveRestore = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa memulihkan cadangan.'); return; }
    if (!drive.terhubung) return;
    // Pilihan harus benar-benar ada di daftar terakhir.
    if (!drivePilih || !driveFiles.some((f) => f.id === drivePilih)) {
      setDrivePilih('');
      setDriveStatus('Pilihan cadangan sudah tidak ada di daftar. Tekan Lihat Backup lalu pilih lagi.');
      return;
    }
    setDriveBusy(true);
    try {
      const teks = await drive.downloadText(drivePilih);
      await terapkanPemulihan(teks, 'Google Drive');
    } catch (e: any) { setDriveStatus(`Pemulihan gagal: ${e?.message ?? e}. Data aplikasi tidak diubah.`); }
    finally { setDriveBusy(false); }
  }, [bacaSaja, drive, drivePilih, driveFiles, terapkanPemulihan]);

  const onKeluar = useCallback(async () => {
    if (keluarBusy || driveBusy || cadBusy !== null) return;
    setKeluarBusy(true);
    try { await signOut(); }
    catch (e: any) { Alert.alert('Keluar gagal', e?.message ?? 'Terjadi kesalahan saat keluar.'); }
    finally { setKeluarBusy(false); }
  }, [keluarBusy, driveBusy, cadBusy, signOut]);

  const onHubungkanDrive = useCallback(async () => {
    if (bacaSaja) { Alert.alert('Mode hanya lihat', 'Akun ini hanya bisa melihat data, tidak bisa menghubungkan Google Drive.'); return; }
    if (hubungBusy || driveBusy || cadBusy !== null) return;
    setHubungBusy(true);
    try { await drive.hubungkan(); }
    catch (e: any) { setDriveStatus(`Gagal: ${e?.message ?? e}`); }
    finally { setHubungBusy(false); }
  }, [bacaSaja, hubungBusy, driveBusy, cadBusy, drive]);

  const geser = (n: number) => setCal((c) => {
    const d = new Date(c.y, c.m + n, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  // Strip ringkasan 3 angka (saran yang disetujui Jamalul 8 Des 00:14):
  // Laba bulan berjalan, Belum Bayar, dan total sisa Setoran Belum Lunas.
  const firstLoading = loading && !pernahMuat;
  const labaBulanIni = bulanRows.find((b) => b.key === hariIni.slice(0, 7))?.untung ?? 0;
  const setoranBelumTotal = setorBelum
    ? setorBelum.pengirimCards.reduce((a, c) => a + c.sisa, 0) + (setorBelum.centenganCard?.sisa ?? 0)
    : 0;

  const jumlahHari = new Date(cal.y, cal.m + 1, 0).getDate();
  const offset = (new Date(cal.y, cal.m, 1).getDay() + 6) % 7; // Senin = kolom pertama, sama seperti web
  const sel: Array<number | null> = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: jumlahHari }, (_, i) => i + 1),
  ];
  while (sel.length % 7) sel.push(null);

  // Dua surat nama sama satu hari: tanggal (dan nama Centengan)
  // tampil sekali, nominal tagihannya tetap terpisah per surat
  // menurut urutan masuknya (Jamalul 25 Des 01:49).
  const grupTanggal = (rows: any[], pakaiNama = false) => {
    const out: Array<{ hari: string; nama: string; rows: any[] }> = [];
    for (const r of rows) {
      const kunci = r.hari + '|' + (pakaiNama ? String(r.nama || '').toLowerCase() : '');
      const g = out.find((x) => x.hari + '|' + (pakaiNama ? x.nama.toLowerCase() : '') === kunci);
      if (g) g.rows.push(r);
      else out.push({ hari: r.hari, nama: r.nama || '', rows: [r] });
    }
    return out;
  };
  const bukaNotaSurat = (r: any) => navigation.navigate('Nota', { tanggal: r.hari, pengirimId: r.pId, nonce: Date.now() });

  return (
    <View style={screenStyles.root}>
      <AppHeader sticky />
      <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>

      <Text style={s.bismillah}>{BISMILLAH}</Text>

      {/* Kartu kop besar — putih kaca, tanpa garis biru di atasnya
          (permintaan Jamalul 22 Des 2026). */}
      <GlassCard style={s.kop}>
        <View style={s.kopRow}>
          <Image source={LOGO} style={s.kopLogo} resizeMode="contain" />
          <View style={{ flex: 1, minWidth: 0, paddingRight: 16 }}>
            <BarisRataKiriKanan teks="ATS-TSURAYYA" style={s.kopNama} perHuruf />
            <BarisRataKiriKanan teks="Supplier dan Distributor Hasil Bumi" style={s.kopTagline} wadahStyle={{ marginTop: 4 }} />
            <Text style={s.kopBlok}>BLOK H NO. 54</Text>
            <BarisRataKiriKanan teks="Pasar Induk Sayur Mayur Kramat Jati -" style={s.kopAlamat} wadahStyle={{ marginTop: 2 }} />
            <Text style={s.kopAlamatBawah}>Jakarta Timur - DKI Jakarta</Text>
          </View>
        </View>
      </GlassCard>

      {/* Strip ringkasan 3 angka — di bawah kop (dikembalikan ke sini atas
          permintaan Jamalul 8 Des 00:23, setelah sempat di bawah kalender).
          Ukuran angka dihitung pasti lewat ukuranNilaiStrip() — bukan
          adjustsFontSizeToFit yang menyusutkan teks secara berlebihan di
          Android. Kartu "Laba per bulan" dan "Belum bayar" di bawah DIHAPUS
          karena sudah terwakili strip ini. */}
      {pernahMuat ? (
        <GlassCard radius={theme.radius.card} style={{ paddingVertical: 14, paddingHorizontal: 4 }}>
          <View style={s.stripRow}>
            <TouchableOpacity style={s.stripCell} activeOpacity={0.7} onPress={() => navigation.navigate('Laba')}>
              <PhIcon name="chart-line-up" size={19} color="#047857" />
              <Text style={s.stripLabel}>Laba Bulan Ini</Text>
              <Text style={[s.stripVal, { color: labaBulanIni >= 0 ? '#047857' : '#be123c', fontSize: ukuranNilaiStrip(labaBulanIni) }]} numberOfLines={1}>{formatRupiah(labaBulanIni)}</Text>
            </TouchableOpacity>
            <View style={s.stripDivider} />
            <TouchableOpacity style={s.stripCell} activeOpacity={0.7} onPress={() => navigation.navigate('Bon')}>
              <PhIcon name="wallet" size={19} color="#be123c" />
              <Text style={s.stripLabel}>Belum Bayar</Text>
              <Text style={[s.stripVal, { color: '#be123c', fontSize: ukuranNilaiStrip(tagihan) }]} numberOfLines={1}>{formatRupiah(tagihan)}</Text>
            </TouchableOpacity>
            <View style={s.stripDivider} />
            <TouchableOpacity style={s.stripCell} activeOpacity={0.7} onPress={() => navigation.navigate('Nota')}>
              <PhIcon name="clock-countdown" size={19} color="#b45309" />
              <Text style={s.stripLabel}>Setoran Belum Lunas</Text>
              <Text style={[s.stripVal, { color: '#0f172a', fontSize: ukuranNilaiStrip(setoranBelumTotal) }]} numberOfLines={1}>{formatRupiah(setoranBelumTotal)}</Text>
            </TouchableOpacity>
          </View>
        </GlassCard>
      ) : null}

      {pernahMuat && error ? (
        <GlassCard style={{ paddingVertical: 12 }}>
          <Text style={{ color: '#be123c', fontSize: 12.5, lineHeight: 18 }}>
            ⚠ Data lama ditampilkan — penyegaran terakhir gagal: {error}
          </Text>
          <TouchableOpacity activeOpacity={0.8} onPress={() => load(true)} accessibilityRole="button" accessibilityLabel="Coba segarkan data lagi">
            <Text style={{ color: theme.colors.navy, fontWeight: '700', fontSize: 12.5, marginTop: 6 }}>Coba lagi</Text>
          </TouchableOpacity>
        </GlassCard>
      ) : null}

      {/* Buka catatan + kalender */}
      <GlassCard>
        {/* Tanpa lapisan putih tambahan di dalam kartu (keluhan Jamalul
            22 Des 2026: kotak putih di dalam kotak Dashboard tidak rapi);
            warna ubin tanggal keisi tetap stone seperti semula. */}
        <Text style={s.calTitle}>Buka catatan</Text>
        <Text style={s.calSub}>Pilih tanggal untuk membuka catatan penjualan pada hari itu.</Text>
        <View style={s.calHead}>
          <TouchableOpacity style={s.calBtn} activeOpacity={0.7} onPress={() => geser(-1)} accessibilityRole="button" accessibilityLabel="Bulan sebelumnya"><Text style={s.calBtnText}>‹</Text></TouchableOpacity>
          <Text style={s.calMonth}>{NAMA_BULAN[cal.m]} {cal.y}</Text>
          <TouchableOpacity style={s.calBtn} activeOpacity={0.7} onPress={() => geser(1)} accessibilityRole="button" accessibilityLabel="Bulan berikutnya"><Text style={s.calBtnText}>›</Text></TouchableOpacity>
        </View>
        <View style={s.calGrid}>
          {HARI_ID.map((h) => <Text key={h} style={[s.calCell, s.calDow]}>{h}</Text>)}
          {sel.map((d, i) => {
            if (d === null) return <View key={'e' + i} style={s.calCellWrap} />;
            const iso = isoOf(cal.y, cal.m, d);
            const aktif = iso === selected;
            const ada = adaSet.has(iso);
            const iniHariIni = iso === hariIni;
            return (
              <TouchableOpacity key={iso} style={s.calCellWrap} activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Buka catatan ${d} ${NAMA_BULAN[cal.m]} ${cal.y}${iniHariIni ? ', hari ini' : ''}${belumLengkapSet.has(iso) ? ', data belum lengkap' : ''}`}
                onPress={() => { Vibration.vibrate(8); setSelected(iso); navigation.navigate('Penjualan', { tanggal: iso, nonce: Date.now() }); }}>
                <View style={[s.calDay, ada && !aktif && s.calDayAda, aktif && s.calDayActive, iniHariIni && !aktif && s.calDayToday]}>
                  {belumLengkapSet.has(iso) ? <Text style={s.calDayWarn}>⚠</Text> : null}
                  <Text style={[s.calDayText, ada && !aktif && s.calDayTextAda, aktif && s.calDayTextActive]}>{d}</Text>
                  {ada ? <View style={[s.dot, aktif && s.dotActive]} /> : <View style={s.dotPlaceholder} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </GlassCard>

      {/* Penyimpanan & Cadangan — akordeon di bawah kalender, persis web */}
      <GlassCard style={{ padding: 14 }}>
        <TouchableOpacity style={s.storeHead} activeOpacity={0.75} onPress={() => setStorageOpen((o) => !o)}>
          <View style={s.storeIcon}><FaIcon name="database" size={19} color="#334155" /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.storeTitle}>{bacaSaja ? 'Penyimpanan & Akun' : 'Penyimpanan & Cadangan'}</Text>
            <Text style={s.storeStatus}>{bacaSaja ? 'Akun hanya lihat — ekspor & cadangan khusus admin.' : pesanBackup(backupTerakhir)}</Text>
            <Text style={s.storeSub}>{bacaSaja ? 'Lokal · Cloud' : 'Lokal · Cloud · Google Drive · JSON'}</Text>
          </View>
          <Text style={s.storeLink}>{storageOpen ? 'Tutup' : 'Lihat semua'}</Text>
          <FaIcon name="chevron-down" size={15} color={theme.colors.muted} style={{ transform: [{ rotate: storageOpen ? '180deg' : '0deg' }] }} />
        </TouchableOpacity>
        {storageOpen ? (
          <View style={{ marginTop: 12, gap: 10 }}>
            <View style={s.storeCard}>
              <View style={s.storeCardHead}>
                <Text style={s.storeCardTitle}>Penyimpanan &amp; Cloud</Text>
                <Text style={s.storeBadge}>Lokal utama</Text>
              </View>
              <View style={s.storeBox}>
                <Text style={s.storeBoxText}>{session?.user.email ? `Cloud: ${session.user.email}` : 'Cloud belum terhubung.'}</Text>
                {session?.user.email ? (
                  <Text style={[s.storeBoxText, { marginTop: 4, fontWeight: '700', color: peran === 'admin' ? '#047857' : '#b45309' }]}>
                    {peran === 'admin' ? 'Peran: Admin — bisa tambah, edit, hapus & bayar.' : 'Peran: Hanya lihat — tidak bisa mengubah data.'}
                  </Text>
                ) : null}
                {!bacaSaja ? (
                  <Text style={[s.storeBoxText, { marginTop: 4 }]}>Cadangan cloud aplikasi tersimpan sebagai berkas JSON di Google Drive — gunakan bagian Google Drive di bawah, terhubung ke akun Google yang sama.</Text>
                ) : null}
                {session?.user.email ? (
                  <TouchableOpacity style={[s.storeBtn, (keluarBusy || driveBusy || cadBusy !== null) && s.actBtnMati]} activeOpacity={0.8}
                    disabled={keluarBusy || driveBusy || cadBusy !== null} onPress={onKeluar}
                    accessibilityRole="button" accessibilityLabel="Keluar dari akun">
                    <Text style={s.storeBtnText}>{keluarBusy ? 'Keluar…' : 'Keluar'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
            {!bacaSaja ? (
            <View style={s.storeCard}>
              <View style={s.storeCardHead}>
                <Text style={s.storeCardTitle}>Google Drive · Backup tambahan</Text>
                <Text style={s.storeBadge}>JSON</Text>
              </View>
              <Text style={s.storeBoxText}>{driveStatus || 'Belum terhubung. Hubungkan akun Google untuk mengaktifkan backup Drive.'}</Text>
              <TouchableOpacity style={[s.actBtn, s.actBtnLight, { marginTop: 8 }, (hubungBusy || driveBusy || cadBusy !== null) && s.actBtnMati]} activeOpacity={0.8}
                disabled={hubungBusy || driveBusy || cadBusy !== null} onPress={onHubungkanDrive}>
                <Text style={s.actBtnTextDark}>{hubungBusy ? 'Menghubungkan…' : drive.terhubung ? 'Perbarui izin Google Drive' : 'Hubungkan Google Drive'}</Text>
              </TouchableOpacity>
              <Text style={s.storeNote}>{drive.keteranganJalur}</Text>
              <View style={s.actRow}>
                <TouchableOpacity style={[s.actBtn, s.actBtnNavy, (!drive.terhubung || driveBusy) && s.actBtnMati]} activeOpacity={0.8} disabled={!drive.terhubung || driveBusy} onPress={onDriveBackup}>
                  <Text style={s.actBtnText}>Backup Sekarang</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.actBtn, s.actBtnLight, (!drive.terhubung || driveBusy) && s.actBtnMati]} activeOpacity={0.8} disabled={!drive.terhubung || driveBusy} onPress={onDriveList}>
                  <Text style={s.actBtnTextDark}>Lihat Backup</Text>
                </TouchableOpacity>
              </View>
              {driveFiles.length ? (
                <View style={{ gap: 6, marginTop: 2 }}>
                  {(driveSemua ? driveFiles : driveFiles.slice(0, 1)).map((f) => (
                    <TouchableOpacity key={f.id} activeOpacity={0.75} onPress={() => setDrivePilih(f.id)}
                      style={[s.driveFile, drivePilih === f.id && s.driveFilePilih]}>
                      <Text style={s.driveFileNama} numberOfLines={1}>{f.name}</Text>
                      <Text style={s.driveFileTgl}>{f.createdTime ? new Date(f.createdTime).toLocaleString('id-ID') : ''}</Text>
                    </TouchableOpacity>
                  ))}
                  {driveFiles.length > 1 ? (
                    <TouchableOpacity style={[s.actBtn, s.actBtnLight]} activeOpacity={0.8} onPress={() => {
                      // Menutup daftar: pilihan kembali ke yang terbaru,
                      // jangan sampai Pulihkan menunjuk berkas tersembunyi.
                      if (driveSemua) setDrivePilih(driveFiles[0]?.id ?? '');
                      setDriveSemua((v) => !v);
                    }}>
                      <Text style={s.actBtnTextDark}>{driveSemua ? 'Tampilkan yang terbaru saja' : `Lihat semua ${driveFiles.length} cadangan`}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={[s.actBtn, s.actBtnLight, (!drivePilih || driveBusy) && s.actBtnMati]} activeOpacity={0.8} disabled={!drivePilih || driveBusy} onPress={onDriveRestore}>
                    <Text style={s.actBtnTextDark}>Pulihkan dari Google Drive</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <Text style={s.storeNote}>Menyimpan maksimal 30 cadangan terbaru. Pemulihan meminta konfirmasi dan tidak menghapus cadangan lain.</Text>
            </View>
            ) : null}
            {!bacaSaja ? (
            <View style={s.storeCard}>
              <Text style={[s.storeCardTitle, { marginBottom: 8 }]}>Cadangan perangkat</Text>
              <View style={s.actRow}>
                <TouchableOpacity style={[s.actBtn, s.actBtnNavy, cadBusy !== null && s.actBtnMati]} activeOpacity={0.8} disabled={cadBusy !== null} onPress={onSimpanJson}>
                  <Text style={s.actBtnText}>{cadBusy === 'json' ? 'Memproses…' : 'Simpan JSON'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.actBtn, s.actBtnLight, cadBusy !== null && s.actBtnMati]} activeOpacity={0.8} disabled={cadBusy !== null} onPress={onMuatJson}>
                  <Text style={s.actBtnTextDark}>Muat JSON</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity style={[s.actBtn, s.actBtnLight, { marginTop: 8 }, cadBusy !== null && s.actBtnMati]} activeOpacity={0.8} disabled={cadBusy !== null} onPress={onEksporCsv}>
                <Text style={s.actBtnTextDark}>{cadBusy === 'csv' ? 'Memproses…' : 'Ekspor Excel (CSV)'}</Text>
              </TouchableOpacity>
              {cadStatus ? <Text style={[s.storeBoxText, { marginTop: 8 }]}>{cadStatus}</Text> : null}
            </View>
            ) : null}
          </View>
        ) : null}
      </GlassCard>

      {firstLoading ? <SkeletonDashboard /> : !pernahMuat ? <StateView error={error} onRetry={() => load(true)} /> : null}

      {/* Menu — persis kartu menu web */}
      <GlassCard>
        <Text style={s.calTitle}>Menu</Text>
        <View style={s.menuGrid}>
          {MENU.map((m) => (
            <TouchableOpacity key={m.label} style={s.menuItem} activeOpacity={0.75}
              onPress={() => navigation.navigate(m.target, { nonce: Date.now() })}>
              {m.set === 'ri'
                ? <RiIcon name={m.icon as RiName} size={24} color={theme.colors.navy} />
                : <PhIcon name={m.icon as PhName} size={24} color={theme.colors.navy} />}
              <Text style={s.menuLabel}>{m.label}</Text>
              <Text style={s.menuDesc}>{m.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </GlassCard>

      {/* Kartu "Laba per bulan" dan "Belum bayar" DIHAPUS atas permintaan
          Jamalul 8 Des 00:23 — keduanya sudah terwakili strip 3 angka di
          bawah kop. Rincian laba tetap ada di layar Laba (ketuk strip). */}

      {/* Setoran Belum Lunas — persis bagian web setelah kartu Menu:
          kartu per pengirim (header warnaNama) + satu kartu gabungan
          Centengan. Hanya tampil bila ada setoran yang belum lunas.
          Ketuk baris tanggal membuka Nota pada tanggal itu (di web:
          bukaAndScroll ke kartu setoran tanggal tsb). */}
      {(setorBelum && (setorBelum.pengirimCards.length > 0 || setorBelum.centenganCard))
        || centenganKosong.length > 0 ? (
        <View>
          {(setorBelum?.pengirimCards ?? []).map((card) => (
            <View key={card.nama + '|' + card.rows.map((r) => r.hari + r.pId).join(',')} style={s.setorCard}>
              <View style={[s.setorHead, { backgroundColor: card.warna }]}>
                <Text style={s.setorHeadLabel}>Setoran Pengirim</Text>
                <Text style={s.setorHeadNama}>{card.nama}</Text>
              </View>
              <View style={s.setorThRow}>
                <Text style={[s.th, { width: 86 }]}>Tanggal</Text>
                <Text style={[s.th, { flex: 1, textAlign: 'right' }]}>Tagihan</Text>
              </View>
              {grupTanggal(card.rows).map((g) => (
                <View key={g.hari} style={s.setorRow}>
                  <View style={{ width: 86 }}>
                    <Text style={s.setorTgl}>{formatTanggal(g.hari)}</Text>
                  </View>
                  <View style={[s.setorTagihanGrup, { flex: 1 }]}>
                    {g.rows.map((r) => {
                      return (
                        <TouchableOpacity key={r.pId} style={s.setorTagihanItem} activeOpacity={0.7}
                          onPress={() => bukaNotaSurat(r)}>
                          {r.modalKosong
                            ? <Text style={s.setorModalKosong}>⚠ Modal kosong</Text>
                            : <Text style={s.setorNominal}>{modalKosongSet.has(r.pId) ? '⚠ ' : ''}{formatRupiah(r.tagihan)}</Text>}
                          {(r.alloc > 0 || r.tu.length > 0) ? <Text style={s.setorSisaTxt}>Sisa {formatRupiah(r.sisa)}</Text> : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
              <View style={s.setorFootTotal}>
                <Text style={s.setorFootLabel}>Jumlah Tagihan</Text>
                <Text style={s.setorFootVal}>{formatRupiah(card.totalTagihan)}</Text>
              </View>
              {card.payments.map((p) => (
                <View key={p.id} style={s.setorFootTu}>
                  <Text style={s.setorFootTuLabel}>{p.jenis === 'TU' ? 'KU - ' : ''}{formatTanggal(p.tanggal)}</Text>
                  <Text style={s.setorFootTuVal}>{formatRupiah(p.jumlah)}</Text>
                </View>
              ))}
              {card.rows.some((r) => r.alloc > 0 || r.tu.length > 0) ? (
                <View style={s.setorFootSisa}>
                  <Text style={s.setorFootLabelRose}>Sisa Tagihan</Text>
                  <Text style={s.setorFootValRose}>{formatRupiah(card.sisa)}</Text>
                </View>
              ) : null}
            </View>
          ))}

          {setorBelum?.centenganCard ? (
            <View style={[s.setorCard, { borderColor: '#fcd34d' }]}>
              <View style={[s.setorHead, { backgroundColor: '#b45309' }]}>
                <Text style={[s.setorHeadLabel, { color: '#fde68a' }]}>Setoran Gabungan</Text>
                <Text style={s.setorHeadNama}>Centengan Belum Lunas</Text>
              </View>
              <View style={[s.setorThRow, { backgroundColor: 'rgba(255,251,235,0.7)' }]}>
                <Text style={[s.th, { width: 78 }]}>Tanggal</Text>
                <Text style={[s.th, { flex: 1 }]}>Nama Centengan</Text>
                <Text style={[s.th, { textAlign: 'right' }]}>Tagihan</Text>
              </View>
              {grupTanggal(setorBelum.centenganCard.rows, true).map((g) => (
                <View key={g.hari + '-' + g.nama} style={s.setorRow}>
                  <View style={{ width: 78 }}>
                    <Text style={s.setorTgl}>{formatTanggal(g.hari)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.setorNama}>{g.nama}</Text>
                    {g.rows.map((r, idxSurat) => (
                      <View key={r.pId} style={[s.setorSuratCentengan, idxSurat > 0 && s.setorSuratCentenganBerikut]}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          {(r.daftarBarang?.length ? r.daftarBarang : r.ket ? [r.ket] : []).map((barang: string, idxBarang: number, semua: string[]) => (
                            <Text key={idxBarang} style={s.setorKet}>{barang}{idxBarang === semua.length - 1 && modalKosongSet.has(r.pId) ? ' ⚠' : ''}</Text>
                          ))}
                          {!r.daftarBarang?.length && !r.ket && modalKosongSet.has(r.pId) ? <Text style={s.setorKet}>⚠</Text> : null}
                        </View>
                        <TouchableOpacity style={s.setorTagihanItem} activeOpacity={0.7}
                          onPress={() => bukaNotaSurat(r)}>
                          {r.modalKosong
                            ? <Text style={s.setorModalKosong}>⚠ Modal kosong</Text>
                            : <Text style={s.setorNominal}>{formatRupiah(r.tagihan)}</Text>}
                          {(r.alloc > 0 || r.tu.length > 0) ? <Text style={s.setorSisaAbu}>sisa {formatRupiah(r.sisa)}</Text> : null}
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
              <View style={s.setorFootTotal}>
                <Text style={s.setorFootLabel}>Jumlah Tagihan</Text>
                <Text style={s.setorFootVal}>{formatRupiah(setorBelum.centenganCard.totalTagihan)}</Text>
              </View>
              {setorBelum.centenganCard.payments.map((p) => (
                <View key={p.id} style={s.setorFootTu}>
                  <Text style={s.setorFootTuLabel}>{p.nama ? p.nama + ' · ' : ''}{p.jenis === 'TU' ? 'KU - ' : ''}{formatTanggal(p.tanggal)}</Text>
                  <Text style={s.setorFootTuVal}>{formatRupiah(p.jumlah)}</Text>
                </View>
              ))}
              {setorBelum.centenganCard.rows.some((r) => r.alloc > 0 || r.tu.length > 0) ? (
                <View style={s.setorFootSisa}>
                  <Text style={s.setorFootLabelRose}>Sisa Tagihan</Text>
                  <Text style={s.setorFootValRose}>{formatRupiah(setorBelum.centenganCard.sisa)}</Text>
                </View>
              ) : null}
            </View>
          ) : centenganKosong.length > 0 ? (
            // Kartu gabungan tidak lahir (sisa Rp0 karena modal kosong
            // semua), tetapi centengannya tetap harus kelihatan.
            <View style={[s.setorCard, { borderColor: '#fcd34d' }]}>
              <View style={[s.setorHead, { backgroundColor: '#b45309' }]}>
                <Text style={[s.setorHeadLabel, { color: '#fde68a' }]}>Setoran Gabungan</Text>
                <Text style={s.setorHeadNama}>Centengan Belum Lunas</Text>
              </View>
              {grupTanggal(centenganKosong, true).map((g) => (
                <View key={g.hari + '-' + g.nama} style={s.setorRow}>
                  <View style={{ width: 78 }}>
                    <Text style={s.setorTgl}>{formatTanggal(g.hari)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.setorNama}>{g.nama}</Text>
                    {g.rows.map((r, idxSurat) => (
                      <View key={r.pId} style={[s.setorSuratCentengan, idxSurat > 0 && s.setorSuratCentenganBerikut]}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          {(r.daftarBarang?.length ? r.daftarBarang : r.ket ? [r.ket] : []).map((barang: string, idxBarang: number) => (
                            <Text key={idxBarang} style={s.setorKet}>{barang}</Text>
                          ))}
                        </View>
                        <TouchableOpacity style={s.setorTagihanItem} activeOpacity={0.7}
                          onPress={() => bukaNotaSurat(r)}>
                          <Text style={s.setorModalKosong}>⚠ Modal kosong</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  // Kaligrafi memakai font TERTANAM Aref Ruqaa — font yang sama dengan web
  // (di web: font-family 'Aref Ruqaa'). Aref Ruqaa punya metrik tinggi, jadi
  // lineHeight dibuat longgar agar tanda baca/diakritik Arab tidak terpotong.
  bismillah: { textAlign: 'center', fontFamily: theme.font.arabic, fontSize: 32, color: '#111111', marginVertical: 10, lineHeight: 56 },
  // Tanpa garis atas biru/navy (dihilangkan atas permintaan Jamalul
  // 22 Des 2026); tepi kartu kop sama kartu kaca lain.
  kop: { paddingVertical: 22 },
  kopRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  kopLogo: { width: 106, height: 106 },
  // Judul kop: Playfair Display Black tertanam (serif bold tegas, pendekatan
  // Georgia webfont di screenshot). fontWeight normal: bobot dari file font.
  kopNama: { fontFamily: theme.font.displayBlack, fontSize: 30, color: '#101623' },
  // Judul, tagline, dan baris Pasar rata kiri-kanan lewat
  // BarisRataKiriKanan; BLOK H dan baris paling bawah kembali asal
  // (permintaan Jamalul 22 Des 2026). Kolom teks mepet kiri di samping
  // logo (gap kecil) dan diberi ruang di kanan agar tidak mepet tepi.
  kopTagline: { fontSize: 11.5, fontWeight: '600', color: '#101623' },
  kopBlok: { fontSize: 23, fontWeight: '900', color: '#101623', marginTop: 6, letterSpacing: 0.4 },
  kopAlamat: { fontSize: 11.5, color: '#4b4237', lineHeight: 16 },
  kopAlamatBawah: { fontSize: 11.5, color: '#4b4237', lineHeight: 16, textAlign: 'justify' },
  calTitle: { fontSize: 19, fontWeight: '800', color: theme.colors.navy },
  calSub: { fontSize: 13, color: theme.colors.muted, marginTop: 5, lineHeight: 19 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 10 },
  calBtn: { width: 32, height: 32, borderRadius: 999, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', shadowColor: '#35507a', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 5, elevation: 1 },
  calBtnText: { fontSize: 15, fontWeight: '700', color: theme.colors.ink, lineHeight: 17 },
  calMonth: { fontSize: 14, fontWeight: '700', color: '#1c1917' },
  calWarn: { fontSize: 15, color: '#d97706' },
  calDayWarn: { position: 'absolute', top: 0, right: 1, fontSize: 13, fontWeight: '900', color: '#d97706' },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: '14.28%', textAlign: 'center' },
  calDow: { fontSize: 12, fontWeight: '600', color: '#a39e93', paddingVertical: 6 },
  calCellWrap: { width: '14.28%', padding: 1 },
  // Sel hari: kotak rounded sedang (radius 14) — lingkaran penuh (radius 999/20
  // pada ubin ~44px) ditolak Jamalul 7 Des 23:05: "terlalu bulet, ga bagus".
  // Ubin memenuhi sel (width 100%) + padding sel 1 agar jarak antar tanggal
  // mepet, tidak longgar (permintaan Jamalul 7 Des 23:23).
  calDay: { width: '100%', aspectRatio: 1, borderRadius: theme.radius.md, overflow: 'hidden', alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  // Tanggal berisi transaksi persis web: bg-stone-100 (#f5f5f4), teks stone-900.
  // Sempat disamakan gaya ubin menu 22 Des, Jamalul minta dikembalikan
  // seperti semula hari yang sama — warna ini jangan diubah lagi.
  calDayAda: { backgroundColor: '#f5f5f4' },
  // Tanggal terpilih persis web: bg-stone-900 (#1c1917), teks putih, tanpa bayangan.
  calDayActive: { backgroundColor: '#334155' },
  calDayText: { fontSize: 12, fontWeight: '600', color: '#78716c' },
  calDayTextAda: { color: '#1c1917', fontWeight: '800' },
  calDayTextActive: { color: '#ffffff', fontWeight: '800' },
  // Ring khusus hari ini (saran disetujui 8 Des): lingkaran garis navy tebal,
  // hanya bila hari ini bukan tanggal terpilih (yang terpilih sudah gelap).
  calDayToday: { borderWidth: 2.5, borderColor: '#0b2f5b' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10b981', marginTop: 2 },
  // Buletan hijau tetap tampil saat tanggal terpilih berisi (Jamalul 22 Des:
  // sebelumnya disembunyikan saat aktif jadi tidak kelihatan). Di atas kotak
  // gelap terpilih hijaunya diterangkan + ring putih tipis agar jelas.
  dotActive: { backgroundColor: '#34d399', borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
  dotPlaceholder: { width: 6, height: 6, marginTop: 2 },
  storeHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Kotak ikon database: latar putih 65% tanpa border tenggelam di kartu
  // kaca (keluhan Jamalul 22 Des: kotaknya tidak kelihatan), jadi putih
  // hampir pekat + bayangan lembut; garisnya dilembutkan lagi hari yang
  // sama (terlalu mencolok) ke navy 7%, senada ubin menu.
  storeIcon: { width: 40, height: 40, borderRadius: theme.radius.control, backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 1, borderColor: 'rgba(11,47,91,0.07)', alignItems: 'center', justifyContent: 'center', ...theme.shadowSoft },
  storeTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  storeStatus: { fontSize: 11, color: '#64748b', marginTop: 1 },
  storeSub: { fontSize: 10, color: '#94a3b8', marginTop: 1 },
  storeLink: { fontSize: 12, fontWeight: '600', color: theme.colors.navy },
  storeCard: { backgroundColor: theme.colors.card, borderRadius: theme.radius.inner, padding: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)' },
  storeCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  storeCardTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  storeBadge: { fontSize: 10, fontWeight: '600', color: '#475569', backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  storeBox: { backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: theme.radius.control, padding: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' },
  storeBoxText: { fontSize: 12, color: '#475569', lineHeight: 17 },
  storeBtn: { marginTop: 8, alignSelf: 'flex-start', backgroundColor: theme.colors.navy, borderRadius: theme.radius.sm, paddingHorizontal: 12, paddingVertical: 7 },
  storeBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  // Tombol aksi akordeon Penyimpanan (mengikuti btn-navy / btn-light web).
  actRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  actBtn: { flex: 1, borderRadius: theme.radius.buttonSm, paddingVertical: 9, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  actBtnNavy: { backgroundColor: theme.colors.navy },
  actBtnLight: { backgroundColor: 'rgba(255,255,255,0.7)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)' },
  actBtnMati: { opacity: 0.5 },
  actBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  actBtnTextDark: { color: '#334155', fontWeight: '700', fontSize: 12 },
  storeNote: { fontSize: 10, color: '#94a3b8', lineHeight: 14, marginTop: 8 },
  driveFile: { borderRadius: theme.radius.buttonSm, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: 'rgba(255,255,255,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)' },
  driveFilePilih: { borderColor: theme.colors.navy, backgroundColor: 'rgba(255,255,255,0.85)' },
  driveFileNama: { fontSize: 11.5, fontWeight: '600', color: '#0f172a' },
  driveFileTgl: { fontSize: 10.5, color: '#64748b', marginTop: 1 },
  // Strip ringkasan 3 angka di bawah kop.
  stripRow: { flexDirection: 'row', alignItems: 'stretch' },
  stripCell: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  stripDivider: { width: 1, backgroundColor: 'rgba(11,47,91,0.10)', marginVertical: 2 },
  stripLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748b', marginTop: 5, textAlign: 'center', lineHeight: 13 },
  stripVal: { fontWeight: '900', marginTop: 3, fontVariant: ['tabular-nums'], textAlign: 'center', letterSpacing: -0.3 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  // Satu permukaan saja: ikon + label + deskripsi langsung di atas ubin kaca
  // semi-transparan (tanpa kotak putih inset dan tanpa elevation, agar di
  // Android tidak muncul lapisan persegi kedua di dalam ubin).
  // Menu 2 ubin per baris (perintah Jamalul 22 Des 2026, tinggal empat
  // menu; sebelumnya 3 per baris).
  // Ubin menu dibuat lebih tegas (keluhan Jamalul 22 Des: kotak menu
  // kurang kelihatan): putih 62% + border putih di atas kartu kaca
  // terlalu samar, kini putih 88%. Garis + bayangannya dilembutkan lagi
  // hari yang sama (terlalu mencolok): garis navy 7% senada kotak ikon
  // database, bayangan lebih tipis. Elevation
  // tetap 0 (artefak persegi Android di kartu tembus).
  menuItem: { flexBasis: '47%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1, borderColor: 'rgba(11,47,91,0.07)', borderRadius: theme.radius.tile, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', shadowColor: '#35507a', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08, shadowRadius: 8, elevation: 0 },
  menuLabel: { fontSize: 13, fontWeight: '800', color: theme.colors.ink, marginTop: 7, textAlign: 'center' },
  menuDesc: { fontSize: 10.5, color: theme.colors.muted, marginTop: 2, lineHeight: 14, textAlign: 'center' },
  th: { fontSize: 11, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  // --- Setoran Belum Lunas (kartu per pengirim & gabungan Centengan, web) ---
  // Permukaan mengikuti kartu "Laba per bulan": card kaca, radius card,
  // overflow hidden agar header berwarna rata mengikuti sudut kartu.
  setorCard: {
    backgroundColor: theme.colors.card, borderRadius: theme.radius.card,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
    overflow: 'hidden', marginBottom: 16, ...theme.shadowCard,
    // elevation Android pada kartu tembus pandang + overflow hidden menggambar
    // persegi putih di dalam kartu — matikan (bayangan iOS tetap dari shadowCard).
    elevation: 0,
  },
  setorHead: { paddingHorizontal: 16, paddingVertical: 12 },
  // Label kecil uppercase di header berwarna: web text-sky-200 (di kartu
  // Centengan diganti amber-200 lewat style tambahan).
  setorHeadLabel: { fontSize: 10.5, fontWeight: '700', color: '#bae6fd', textTransform: 'uppercase', letterSpacing: 1 },
  setorHeadNama: { fontSize: 15.5, fontWeight: '800', color: '#ffffff', marginTop: 1 },
  setorThRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: 'rgba(248,250,252,0.85)', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  setorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  // Kolom tanggal lebar tetap 86 (web: td tanggal tidak memakan ruang
  // fleksibel); kolom Tagihan mengisi sisa ruang dan rata kanan penuh.
  // (Di kartu Centengan lebar tanggal ditimpa 62 lewat style tambahan.)
  setorTagihanGrup: { gap: 8 },
  // Centengan: satu barang satu baris ke bawah; blok surat berikutnya
  // di bawahnya. Sisa kecil per tagihan tetap di bawah nominalnya
  // seperti asal; KU di kaki kartu, bukan di bawah tanggal.
  setorSuratCentengan: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  setorSuratCentenganBerikut: { marginTop: 8 },
  setorTagihanItem: { alignItems: 'flex-end' },
  setorTgl: { width: 86, fontSize: 14, fontWeight: '500', color: '#334155', fontVariant: ['tabular-nums'], paddingTop: 1 },
  // Nominal tagihan dibuat ekstra tebal (900) + lebih besar agar jelas
  // terbaca (permintaan Jamalul 7 Des 23:22, ditebalkan lagi 23:31).
  setorNominal: { fontSize: 18, fontWeight: '900', color: '#0f172a', textAlign: 'right', fontVariant: ['tabular-nums'] },
  setorModalKosong: { fontSize: 13.5, fontWeight: '800', color: '#b45309' },
  setorSisaTxt: { fontSize: 11, fontWeight: '600', color: '#be123c', textAlign: 'right', marginTop: 1 },
  setorSisaAbu: { fontSize: 11, fontWeight: '500', color: '#64748b', textAlign: 'right', marginTop: 1, fontVariant: ['tabular-nums'] },
  setorNama: { fontSize: 14, fontWeight: '600', color: '#1e293b' },
  setorKet: { fontSize: 12, color: '#64748b', marginTop: 1, lineHeight: 16 },
  // Footer tabel: Jumlah Tagihan (navy, latar slate-50, garis atas 2px),
  // baris TU (latar emerald tipis), Sisa Tagihan (rose, latar rose tipis).
  setorFootTotal: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: 'rgba(248,250,252,0.85)', borderTopWidth: 2, borderTopColor: '#cbd5e1' },
  setorFootLabel: { flex: 1, textAlign: 'right', fontSize: 13.5, fontWeight: '900', color: '#0b2f5b', textTransform: 'uppercase', letterSpacing: 0.5 },
  setorFootVal: { fontSize: 18, fontWeight: '900', color: '#0b2f5b', fontVariant: ['tabular-nums'] },
  setorFootTu: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: 'rgba(236,253,245,0.3)', borderTopWidth: 1, borderTopColor: 'rgba(226,232,240,0.7)' },
  // Baris KU kaki kartu sama besar baris Jumlah/Sisa di atas-bawahnya:
  // label 13,5 dan nominal 18 (Jamalul 22 Des: kekecilan).
  setorFootTuLabel: { flex: 1, textAlign: 'right', fontSize: 13.5, color: '#334155' },
  setorFootTuVal: { fontSize: 18, fontWeight: '800', color: '#1e293b', fontVariant: ['tabular-nums'] },
  setorFootSisa: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: 'rgba(255,241,242,0.7)', borderTopWidth: 1, borderTopColor: '#cbd5e1' },
  setorFootLabelRose: { flex: 1, textAlign: 'right', fontSize: 13.5, fontWeight: '900', color: '#be123c', textTransform: 'uppercase', letterSpacing: 0.5 },
  setorFootValRose: { fontSize: 18, fontWeight: '900', color: '#be123c', fontVariant: ['tabular-nums'] },
});
