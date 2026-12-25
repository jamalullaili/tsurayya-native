import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FaIcon } from '../components/icons';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ambilTabel, invalidateCache, pakaiVersiData, supabase } from '../lib/supabase';
import type { UangMakanAbsen, UangMakanAnak, UangMakanBayar } from '../lib/types';
import { formatRupiah, hariIniISO } from '../lib/format';

const formatRp = formatRupiah;
const hariIni = hariIniISO;
import { AppHeader, GlassCard, StateView, screenStyles } from '../components/common';
import { useAuth } from '../context/AuthContext';
import { PemilihTanggal, daftarFlushInput, flushSemuaInput, formatKetik, idBaru, idLamaBaru, keAngka, lemparBilaGagal, lemparBilaGagalInsert } from '../components/CrudPenjualan';
import { antreSimpan, tungguAntreSimpan, type TugasSimpan } from '../lib/antreSimpan';
import { theme } from '../theme';

// Anak bawaan web bila daftar anak masih kosong.
const ANAK_FALLBACK = ['Rosi', 'Muhlis', 'Alul'];
const tglSingkat = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}` : iso;
};
const dmy = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const isoDari = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// batasHariMakan() web: hari berjalan mulai pukul 12.00 siang — sebelum
// jam 12, hari terakhir yang dihitung adalah kemarin.
const batasHariMakan = () => {
  const n = new Date();
  return isoDari(new Date(n.getFullYear(), n.getMonth(), n.getDate() - (n.getHours() >= 12 ? 0 : 1)));
};

interface FormBayar { anakId: string; tanggal: string; jumlah: string; editId: string | null; mulai: string }

/**
 * Uang Makan — logika & tampilan disamakan dengan web (view 'uangmakan'),
 * perintah Jamalul 9 Des 20:17. Port persis fungsi web:
 *  - Hari dihitung sebagai rentang kalender penuh dari pencatatan pertama
 *    s.d. batasHariMakan (aturan jam 12.00); baris absen hanya menandai
 *    hari TIDAK hadir (tidak_hadir), hari tanpa catatan = hadir.
 *  - Rekap & subjudul memakai periode sejak pemberian terakhir
 *    (makanPeriode/makanBelumHadir/makanBelumTidak web).
 *  - "+ Beri uang makan" membuka form di dalam kartu anak itu (Tanggal +
 *    Jumlah + pratinjau hari hadir & nilai per hari), Edit dari riwayat
 *    membuka form yang sama; chip hari bisa diketuk untuk mengubah
 *    kehadiran (toggleAbsen); riwayat terlipat menampilkan 3 terakhir +
 *    "Lihat semua"; Hapus anak menghapus anak + riwayatnya.
 * Tulis ke Supabase: pemberian baru insert ber-id baru, edit/hapus
 * soft-delete dihapus=true; baris penanda periode (tidak_hadir=false)
 * tidak pernah ikut ter-toggle chip hari.
 */
/** Kolom Jumlah lokal: ketikan tampil seketika, induk diperbarui
 *  dengan jeda 60ms agar mengetik tidak me-render ulang seluruh
 *  layar Uang Makan (kartu + chip hari) tiap huruf. */
function InputJumlahMakan({ nilai, onUbah }: { nilai: string; onUbah: (v: string) => void }) {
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
  const kirim = (v: string) => { const f = formatKetik(v); terkirim.current = f; onUbah(f); };
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (formatKetik(lokal) !== terkirim.current) kirim(lokal);
  };
  useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <TextInput style={s.input} value={lokal} keyboardType="number-pad" placeholder="Rp 0" autoFocus
      onChangeText={(v) => {
        setLokal(formatKetik(v));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(v); }, 60);
      }}
      onBlur={() => flushRef.current()} />
  );
}

export function UangMakanIsi({ header }: { header?: React.ReactNode }) {
  // Akun hanya-lihat: semua tulisan Uang Makan dikunci di jalankan().
  const { bacaSaja } = useAuth();
  const [anak, setAnak] = useState<UangMakanAnak[]>([]);
  const [bayar, setBayar] = useState<UangMakanBayar[]>([]);
  const [absen, setAbsen] = useState<UangMakanAbsen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormBayar | null>(null);
  const [riwayatBuka, setRiwayatBuka] = useState<Set<string>>(new Set());
  const [riwayatSemua, setRiwayatSemua] = useState<Set<string>>(new Set());

  const versiData = pakaiVersiData();
  const adaDataRef = useRef(false);
  const urutanLoadRef = useRef(0);
  const load = useCallback(async (paksa = false) => {
    const urutan = ++urutanLoadRef.current;
    setLoading(paksa || !adaDataRef.current); setError(null);
    try {
      const [a, b, ab] = await Promise.all([
        ambilTabel<UangMakanAnak>('uang_makan_anak', 100, { segar: paksa }),
        ambilTabel<UangMakanBayar>('uang_makan_bayar', 300, { segar: paksa }),
        ambilTabel<UangMakanAbsen>('uang_makan_absen', 2000, { segar: paksa }),
      ]);
      if (urutan !== urutanLoadRef.current) return;
      adaDataRef.current = true;
      // Data sama persis = lewati setState agar tidak render ulang.
      setAnak((lama) => (lama === a ? lama : a));
      setBayar((lama) => (lama === b ? lama : b));
      setAbsen((lama) => (lama === ab ? lama : ab));
    } catch (e: any) { if (urutan === urutanLoadRef.current) setError(e?.message ?? 'Gagal memuat'); }
    finally { if (urutan === urutanLoadRef.current) setLoading(false); }
  }, [versiData]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const daftar = anak.length
    ? anak.map((a) => ({ id: a.id, nama: a.nama || 'Anak', nyata: true }))
    : ANAK_FALLBACK.map((n, i) => ({ id: 'f' + i, nama: n, nyata: false }));

  // Rentang hari penuh (makanDays web): dari tanggal paling awal yang
  // tercatat (bayar/absen tidak-hadir) s.d. batas hari makan; tanpa data
  // = hari batas. Baris absen tidak_hadir=false = penanda periode
  // kelewat per anak ("Periode mulai" di form, 11 Des 09:09): rentang
  // anak itu saja yang mundur ke tanggal penanda, anak lain tetap.
  const batas = batasHariMakan();
  const awalGlobal = useMemo(() =>
    [...bayar.map((b) => b.tanggal), ...absen.filter((a) => a.tidak_hadir).map((a) => a.hari)]
      .filter((d): d is string => !!d).sort()[0] || batas,
  [bayar, absen, batas]);
  const rentangDari = (awal: string): string[] => {
    if (awal > batas) return [];
    const out: string[] = [];
    const cur = new Date(+awal.slice(0, 4), +awal.slice(5, 7) - 1, +awal.slice(8, 10));
    for (;;) {
      const iso = isoDari(cur);
      if (iso > batas) break;
      out.push(iso);
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  };
  const awalAnak = (anakId: string) => {
    const tanda = absen.filter((a) => !a.tidak_hadir && a.anak_id === anakId && a.hari)
      .map((a) => String(a.hari)).sort()[0];
    return tanda && tanda < awalGlobal ? tanda : awalGlobal;
  };
  const hariAnak = (anakId: string) => rentangDari(awalAnak(anakId));

  const absenHari = (h: string, anakId: string) =>
    absen.some((x) => x.hari === h && x.anak_id === anakId && x.tidak_hadir);
  const bayarOrang = (anakId: string) =>
    bayar.filter((b) => b.anak_id === anakId && b.tanggal)
      .slice().sort((x, y) => String(x.tanggal).localeCompare(String(y.tanggal)));
  const terakhir = (anakId: string) => {
    const l = bayarOrang(anakId);
    return l.length ? String(l[l.length - 1].tanggal) : '';
  };
  const periode = (anakId: string) => {
    const from = terakhir(anakId);
    return hariAnak(anakId).filter((d) => d > from);
  };
  const belumHadir = (anakId: string) => periode(anakId).filter((d) => !absenHari(d, anakId)).length;
  const belumTidak = (anakId: string) => periode(anakId).filter((d) => absenHari(d, anakId)).length;
  const periodeBayar = (b: UangMakanBayar) => {
    const prev = bayarOrang(String(b.anak_id)).filter((x) => x.id !== b.id && String(x.tanggal) < String(b.tanggal)).slice(-1)[0];
    const from = prev ? String(prev.tanggal) : '';
    const hari = hariAnak(String(b.anak_id)).filter((d) => d > from && d <= String(b.tanggal) && !absenHari(d, String(b.anak_id))).length;
    return { hari, perHari: hari ? Math.round((Number(b.jumlah) || 0) / hari) : 0 };
  };
  const periodeHariBayar = (b: UangMakanBayar) => {
    const prev = bayarOrang(String(b.anak_id)).filter((x) => x.id !== b.id && String(x.tanggal) < String(b.tanggal)).slice(-1)[0];
    const from = prev ? String(prev.tanggal) : '';
    return hariAnak(String(b.anak_id)).filter((d) => d > from && d <= String(b.tanggal));
  };
  const preview = () => {
    if (!form || !form.tanggal) return null;
    const prev = bayarOrang(form.anakId).filter((x) => x.id !== form.editId && String(x.tanggal) < form.tanggal).slice(-1)[0];
    const from = prev ? String(prev.tanggal) : '';
    // Hari dihitung dari "Periode mulai" form s.d. tanggal pemberian,
    // tetap sesudah pemberian sebelumnya — inilah jalan menambah
    // uang makan periode kelewat sebelum data pertama.
    const hari = rentangDari(form.mulai || awalAnak(form.anakId))
      .filter((d) => d > from && d <= form.tanggal && !absenHari(d, form.anakId)).length;
    const j = keAngka(form.jumlah);
    return { hari, perHari: hari && j ? Math.round(j / hari) : 0 };
  };

  // Anak fallback (Rosi/Muhlis/Alul sebelum tabel terisi) dibuat nyata
  // dulu di Supabase sebelum ada tulisan yang menargetkannya.
  const pastikanAnakNyata = async (a: { id: string; nama: string; nyata: boolean }, idTetap?: string) => {
    if (a.nyata) return a.id;
    const id = idTetap ?? idBaru();
    await lemparBilaGagalInsert(supabase.from('uang_makan_anak').insert({ id, id_lama: idLamaBaru(), nama: a.nama }));
    invalidateCache('uang_makan_anak');
    return id;
  };

  // Simpan satset: snapshot diambil seketika, form/chip langsung
  // berubah, tulisan jalan berurutan di antrean bersama. Gagal =
  // peringatan + Coba lagi snapshot yang sama, layar disegarkan dari
  // server sesudah antrean kosong.
  const loadRef = useRef(load);
  loadRef.current = load;
  const jalankan = (tulis: () => Promise<void>) => {
    if (bacaSaja) return;
    const tugas: TugasSimpan = {
      jalan: tulis,
      berhasil: () => loadRef.current(),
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

  const toggleAbsen = (h: string, a: { id: string; nama: string; nyata: boolean }) => {
    if (h > batas || bacaSaja) return;
    const rowsHari = absen.filter((x) => x.hari === h && x.anak_id === a.id);
    const tidakRows = rowsHari.filter((x) => x.tidak_hadir);
    const penandaRows = rowsHari.filter((x) => !x.tidak_hadir);
    // Baris penanda periode mulai (tidak_hadir=false) TIDAK pernah
    // di-toggle: menandai tidak hadir di hari penanda menambah baris
    // tidak_hadir sendiri, penandanya tetap utuh. Kembali hadir =
    // baris tidak_hadir dihapus lunak, bukan dibalik jadi false (itu
    // akan melahirkan penanda baru). Baris dobel hari yang sama
    // dibersihkan sekalian. Chip berubah seketika (optimistis untuk
    // anak nyata), tulisannya menyusul di antrean.
    const hapusIds = penandaRows.slice(1).map((x) => x.id);
    const idBarisBaru = idBaru(); const idLama = idLamaBaru(); const idAnakTetap = idBaru();
    if (tidakRows.length) hapusIds.push(...tidakRows.map((x) => x.id));
    if (a.nyata) {
      setAbsen((lama) => {
        const bersih = lama.filter((x) => !hapusIds.includes(x.id));
        return tidakRows.length ? bersih
          : [...bersih, { id: idBarisBaru, anak_id: a.id, hari: h, tidak_hadir: true } as UangMakanAbsen];
      });
    }
    jalankan(async () => {
      const anakId = await pastikanAnakNyata(a, idAnakTetap);
      if (!tidakRows.length) {
        await lemparBilaGagalInsert(supabase.from('uang_makan_absen').insert({
          id: idBarisBaru, id_lama: idLama, anak_id: anakId, hari: h, tidak_hadir: true,
        }));
      }
      if (hapusIds.length) {
        await lemparBilaGagal(supabase.from('uang_makan_absen').update({ dihapus: true }).in('id', hapusIds));
      }
      invalidateCache('uang_makan_absen');
    });
  };

  const formRef = useRef<FormBayar | null>(null);
  formRef.current = form;
  const kunciSimpanRef = useRef(0);
  const simpanBayar = () => {
    const kini = Date.now();
    if (kini - kunciSimpanRef.current < 400) return;
    kunciSimpanRef.current = kini;
    // Kirim ketikan jumlah yang masih tertunda, lalu snapshot form
    // terbaru satu tick kemudian.
    flushSemuaInput();
    setTimeout(() => {
      const f = formRef.current;
      if (!f) { kunciSimpanRef.current = 0; return; }
      const j = keAngka(f.jumlah);
      if (!f.tanggal || !j) { kunciSimpanRef.current = 0; Alert.alert('Belum lengkap', 'Isi tanggal dan jumlah uang makan.'); return; }
      if (f.tanggal > hariIni()) { kunciSimpanRef.current = 0; Alert.alert('Tanggal masa depan', 'Tanggal pemberian tidak boleh sesudah hari ini.'); return; }
      if (f.mulai && f.mulai > f.tanggal) { kunciSimpanRef.current = 0; Alert.alert('Tanggal terbalik', 'Periode mulai tidak boleh sesudah tanggal pemberian.'); return; }
      const a = daftar.find((x) => x.id === f.anakId);
      const idBayar = idBaru(); const idLamaBayar = idLamaBaru();
      const idPenanda = idBaru(); const idLamaPenanda = idLamaBaru();
      const idAnakTetap = idBaru();
      const awal = a?.nyata ? awalAnak(a.id) : '';
      setForm(null);
      jalankan(async () => {
        const anakId = a ? await pastikanAnakNyata(a, idAnakTetap) : f.anakId;
        if (f.editId) {
          await lemparBilaGagal(supabase.from('uang_makan_bayar')
            .update({ anak_id: anakId, tanggal: f.tanggal, jumlah: j }).eq('id', f.editId));
        } else {
          await lemparBilaGagalInsert(supabase.from('uang_makan_bayar').insert({
            id: idBayar, id_lama: idLamaBayar, anak_id: anakId, tanggal: f.tanggal, jumlah: j,
          }));
        }
        // Periode kelewat: tanam penanda awal rentang anak ini bila
        // "Periode mulai" mundur dari awal pencatatannya.
        if (f.mulai && (!awal || f.mulai < awal)) {
          await lemparBilaGagalInsert(supabase.from('uang_makan_absen').insert({
            id: idPenanda, id_lama: idLamaPenanda, anak_id: anakId, hari: f.mulai, tidak_hadir: false,
          }));
          invalidateCache('uang_makan_absen');
        }
        invalidateCache('uang_makan_bayar');
      });
    }, 0);
  };

  const hapusBayar = (b: UangMakanBayar) => {
    Alert.alert('Hapus pemberian', `Hapus pemberian ${formatRp(Number(b.jumlah) || 0)}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive', onPress: () => {
          if (form?.editId === b.id) setForm(null);
          jalankan(async () => {
            await lemparBilaGagal(supabase.from('uang_makan_bayar').update({ dihapus: true }).eq('id', b.id));
            invalidateCache('uang_makan_bayar');
          });
        },
      },
    ]);
  };

  const hapusAnak = (a: { id: string; nama: string; nyata: boolean }) => {
    if (!a.nyata) return;
    Alert.alert('Hapus anak buah', `Hapus ${a.nama} beserta riwayatnya?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive', onPress: () => {
          const bIds = bayar.filter((b) => b.anak_id === a.id).map((b) => b.id);
          const aIds = absen.filter((x) => x.anak_id === a.id).map((x) => x.id);
          if (form?.anakId === a.id) setForm(null);
          jalankan(async () => {
            try {
              if (bIds.length) await lemparBilaGagal(supabase.from('uang_makan_bayar').update({ dihapus: true }).in('id', bIds));
              if (aIds.length) await lemparBilaGagal(supabase.from('uang_makan_absen').update({ dihapus: true }).in('id', aIds));
              await lemparBilaGagal(supabase.from('uang_makan_anak').update({ dihapus: true }).eq('id', a.id));
            } catch (e) {
              // Rollback lunak: kegagalan di tengah tidak meninggalkan
              // anak hilang dengan riwayat yatim (atau sebaliknya).
              try {
                if (bIds.length) await supabase.from('uang_makan_bayar').update({ dihapus: false }).in('id', bIds);
                if (aIds.length) await supabase.from('uang_makan_absen').update({ dihapus: false }).in('id', aIds);
                await supabase.from('uang_makan_anak').update({ dihapus: false }).eq('id', a.id);
              } catch { /* best effort */ }
              throw e;
            }
            invalidateCache(['uang_makan_anak', 'uang_makan_bayar', 'uang_makan_absen']);
          });
        },
      },
    ]);
  };

  const pv = preview();

  return (
    <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
      {header}
      <StateView loading={loading && daftar.length === 0} error={error} onRetry={() => load(true)} />

      {/* Rekap Kehadiran — persis kartu web: pill nama + dua kotak angka */}
      <GlassCard>
        <Text style={s.cardTitle}>Rekap Kehadiran</Text>
        <Text style={s.penjelasan}>Perhitungan hari dimulai setiap pukul 12.00 siang, bukan saat pergantian tanggal. Hari yang sudah dibayar tidak dihitung lagi.</Text>
        <View style={s.grid}>
          {daftar.map((a) => (
            <View key={a.id} style={s.miniCard}>
              <Text style={s.namaPill} numberOfLines={1}>{a.nama}</Text>
              <View style={s.kotakRow}>
                <View style={s.kotakHadir}><Text style={s.kotakHadirTxt}>{belumHadir(a.id)}</Text></View>
                <View style={s.kotakTidak}><Text style={s.kotakTidakTxt}>{belumTidak(a.id)}</Text></View>
              </View>
            </View>
          ))}
        </View>
        {!anak.length && !loading ? <Text style={s.kosong}>Belum ada anak buah.</Text> : null}
      </GlassCard>

      {/* Kartu per anak — persis web */}
      {daftar.map((a) => {
        const t = terakhir(a.id);
        const hariPeriode = periode(a.id);
        const riwayat = bayarOrang(a.id).slice().reverse();
        const buka = riwayatBuka.has(a.id);
        const semua = riwayatSemua.has(a.id);
        const tampilRiwayat = semua ? riwayat : riwayat.slice(0, 3);
        return (
          <GlassCard key={a.id}>
            <View style={s.kepalaRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.namaBesar}>{a.nama}</Text>
                <Text style={s.subJudul}>
                  Sejak {t ? `pemberian ${dmy(t)}` : 'awal pencatatan'}:{'\n'}hadir {belumHadir(a.id)} hari · tidak hadir {belumTidak(a.id)} hari
                </Text>
              </View>
              {!bacaSaja ? (
                <View style={s.kepalaBtn}>
                  <TouchableOpacity style={s.btnNavy} activeOpacity={0.8}
                    onPress={() => { const t = terakhir(a.id); setForm({ anakId: a.id, tanggal: hariIni(), jumlah: '', editId: null, mulai: t ? isoDari(new Date(new Date(t + 'T12:00:00').getTime() + 86400000)) : awalAnak(a.id) }); }}>
                    <Text style={s.btnNavyTxt}>+ Beri uang makan</Text>
                  </TouchableOpacity>
                  {a.nyata ? (
                    <TouchableOpacity activeOpacity={0.7} onPress={() => hapusAnak(a)}>
                      <FaIcon name="trash" size={13} color="#e11d48" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Form pemberian (muncul untuk orang yang dipilih) — web */}
            {form && form.anakId === a.id ? (
              <View style={s.formBox}>
                <Text style={s.formJudul}>{form.editId ? 'Ubah pemberian' : 'Pemberian baru'}</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>Tanggal</Text>
                    <PemilihTanggal nilai={form.tanggal} onUbah={(iso) => setForm({ ...form, tanggal: iso })} kecil />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>Jumlah (Rp)</Text>
                    <InputJumlahMakan nilai={form.jumlah} onUbah={(v) => setForm((f) => (f ? { ...f, jumlah: v } : f))} />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>Periode mulai</Text>
                    <PemilihTanggal nilai={form.mulai} onUbah={(iso) => setForm({ ...form, mulai: iso })} kecil />
                  </View>
                  <View style={{ flex: 1, justifyContent: 'flex-end' }}>
                    <Text style={s.previewTxt}>Untuk periode kelewat, mundurkan tanggal ini.</Text>
                  </View>
                </View>
                {pv && pv.hari > 0 ? (
                  <Text style={s.previewTxt}>
                    Dihitung {pv.hari} hari hadir{keAngka(form.jumlah) ? ` → ${formatRp(pv.perHari)} per hari` : ''}
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity style={s.btnLight} activeOpacity={0.8} onPress={() => setForm(null)}>
                    <Text style={s.btnLightTxt}>Batal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.btnNavy, { flex: 1 }]} activeOpacity={0.8} onPress={simpanBayar}>
                    <Text style={s.btnNavyTxt}>{form.editId ? 'Simpan perubahan' : 'Simpan'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {/* Hari sejak pemberian terakhir: ketuk untuk mengubah */}
            <Text style={s.terakhirLabel}>
              Hari sejak pemberian terakhir{' '}
              <Text style={s.terakhirSub}>(hijau hadir, merah tidak; ketuk untuk ubah)</Text>
            </Text>
            {hariPeriode.length ? (
              <View style={s.chipGrid}>
                {hariPeriode.map((d) => {
                  const tidak = absenHari(d, a.id);
                  const isiChip = (<>
                    <Text style={[s.chipTgl, { color: tidak ? '#9f1239' : '#065f46' }]}>{tglSingkat(d)}</Text>
                    <Text style={[s.chipStatus, { color: tidak ? '#9f1239' : '#065f46' }]}>{tidak ? 'Tidak' : 'Hadir'}</Text>
                  </>);
                  return bacaSaja ? (
                    <View key={d} style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>{isiChip}</View>
                  ) : (
                    <TouchableOpacity key={d} activeOpacity={0.75} onPress={() => toggleAbsen(d, a)}
                      style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>
                      {isiChip}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <Text style={s.kosong}>Belum ada hari baru sejak pemberian terakhir.</Text>
            )}

            {/* Riwayat pemberian: dilipat, 3 terakhir — web */}
            {riwayat.length ? (
              <View style={s.riwayatBox}>
                <TouchableOpacity style={s.riwayatHead} activeOpacity={0.7}
                  onPress={() => setRiwayatBuka((prev) => { const n = new Set(prev); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })}>
                  <Text style={s.riwayatHeadTxt}>Riwayat pemberian ({riwayat.length})</Text>
                  <Text style={s.riwayatHeadTxt}>{buka ? '▲' : '▼'}</Text>
                </TouchableOpacity>
                {buka ? tampilRiwayat.map((b) => {
                  const info = periodeBayar(b);
                  const sedangEdit = form?.editId === b.id;
                  return (
                    <View key={b.id} style={s.riwayatRow}>
                      <View style={s.riwayatMain}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.riwayatJumlah}>{formatRp(Number(b.jumlah) || 0)}</Text>
                          <Text style={s.riwayatSub}>{dmy(String(b.tanggal))} · {info.hari} hari · {formatRp(info.perHari)}/hari</Text>
                        </View>
                        {!bacaSaja ? (
                          <>
                            <TouchableOpacity activeOpacity={0.7}
                              onPress={() => { const prev = bayarOrang(a.id).filter((x) => x.id !== b.id && String(x.tanggal) < String(b.tanggal)).slice(-1)[0]; setForm({ anakId: a.id, tanggal: String(b.tanggal), jumlah: formatKetik(String(Number(b.jumlah) || '')), editId: b.id, mulai: prev ? isoDari(new Date(new Date(String(prev.tanggal) + 'T12:00:00').getTime() + 86400000)) : awalAnak(a.id) }); }}>
                              <FaIcon name="pen" size={13} color="#0b2f5b" />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => hapusBayar(b)}>
                              <FaIcon name="trash" size={13} color="#e11d48" />
                            </TouchableOpacity>
                          </>
                        ) : null}
                      </View>
                      {sedangEdit ? (
                        <View style={s.chipGrid}>
                          {periodeHariBayar(b).map((d) => {
                            const tidak = absenHari(d, a.id);
                            const isiChip = <Text style={[s.chipTgl, { color: tidak ? '#9f1239' : '#065f46' }]}>{tglSingkat(d)}</Text>;
                            return bacaSaja ? (
                              <View key={d} style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>{isiChip}</View>
                            ) : (
                              <TouchableOpacity key={d} activeOpacity={0.75} onPress={() => toggleAbsen(d, a)}
                                style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>
                                {isiChip}
                              </TouchableOpacity>
                            );
                          })}
                          {!periodeHariBayar(b).length ? <Text style={s.kosong}>Tidak ada hari dalam periode ini.</Text> : null}
                        </View>
                      ) : null}
                    </View>
                  );
                }) : null}
                {buka && riwayat.length > 3 ? (
                  <TouchableOpacity style={s.lihatSemuaBtn} activeOpacity={0.7}
                    onPress={() => setRiwayatSemua((prev) => { const n = new Set(prev); if (n.has(a.id)) n.delete(a.id); else n.add(a.id); return n; })}>
                    <Text style={s.lihatSemuaTxt}>{semua ? 'Tutup' : `Lihat semua (${riwayat.length})`}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </GlassCard>
        );
      })}
    </ScrollView>
  );
}

export default function UangMakanScreen() {
  return (
    <View style={screenStyles.root}>
      <AppHeader sticky />
      <UangMakanIsi />
    </View>
  );
}

const s = StyleSheet.create({
  cardTitle: { fontSize: 19, fontWeight: '800', color: theme.colors.navy },
  penjelasan: { fontSize: 12.5, color: '#64748b', marginTop: 6, lineHeight: 18 },
  kosong: { fontSize: 12.5, color: '#94a3b8', fontStyle: 'italic', marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 14 },
  // Rekap per nama TETAP berkotak agar rapi (perintah Jamalul 9 Des
  // 20:48) — tapi satu kotak saja per nama: kotak lembut tanpa garis
  // tepi dan tanpa bayangan keras, nama teks polos di dalamnya (bukan
  // kotak putih di dalam kotak seperti versi yang ia keluhkan
  // 20:39–20:44).
  // TANPA shadow/elevation: elevation pada elemen tembus pandang
  // menggambar PERSEGI PUTIH di dalamnya di Android (artefak yang
  // dikeluhkan Jamalul 9 Des 21:44 sebagai "kotak putih di dalam" —
  // pelajaran yang sama dengan shadowCard di theme.ts).
  miniCard: { flexBasis: '30%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: theme.radius.tile, padding: 10, gap: 8 },
  namaPill: { alignSelf: 'stretch', textAlign: 'center', paddingVertical: 2, fontSize: 14, fontWeight: '700', color: theme.colors.navy, overflow: 'hidden' },
  kotakRow: { flexDirection: 'row', gap: 6 },
  kotakHadir: { flex: 1, backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d7', borderRadius: theme.radius.buttonSm, paddingVertical: 8, alignItems: 'center' },
  kotakHadirTxt: { fontSize: 14, fontWeight: '700', color: '#047857', fontVariant: ['tabular-nums'] },
  kotakTidak: { flex: 1, backgroundColor: '#fff1f2', borderWidth: 1, borderColor: '#fecdd3', borderRadius: theme.radius.buttonSm, paddingVertical: 8, alignItems: 'center' },
  kotakTidakTxt: { fontSize: 14, fontWeight: '700', color: '#be123c', fontVariant: ['tabular-nums'] },
  kepalaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  namaBesar: { fontSize: 18, fontWeight: '700', color: theme.colors.navy },
  subJudul: { fontSize: 12, color: '#64748b', marginTop: 3, lineHeight: 16 },
  kepalaBtn: { alignItems: 'flex-end', gap: 7 },
  btnNavy: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.control, paddingHorizontal: 13, paddingVertical: 9, alignItems: 'center' },
  btnNavyTxt: { color: '#fff', fontSize: 13, fontWeight: '700' },
  formBox: { backgroundColor: 'rgba(248,250,252,0.85)', borderRadius: theme.radius.inner, padding: 13, marginTop: 13, gap: 10 },
  formJudul: { fontSize: 12, fontWeight: '600', color: '#475569' },
  label: { fontSize: 12, fontWeight: '600', color: '#475569', marginBottom: 5 },
  input: { backgroundColor: '#f1f5f9', borderRadius: theme.radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: theme.colors.navy },
  previewTxt: { fontSize: 12, color: '#57534e' },
  btnLight: { backgroundColor: '#e2e8f0', borderRadius: theme.radius.control, paddingHorizontal: 16, paddingVertical: 9, alignItems: 'center' },
  btnLightTxt: { color: '#334155', fontSize: 13, fontWeight: '700' },
  terakhirLabel: { fontSize: 12.5, fontWeight: '700', color: '#475569', marginTop: 14 },
  terakhirSub: { fontWeight: '400', color: '#94a3b8' },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { flexBasis: '18%', flexGrow: 0, borderRadius: theme.radius.sm, borderWidth: 1, paddingVertical: 6, alignItems: 'center' },
  chipHadir: { backgroundColor: '#ecfdf5', borderColor: '#a7f3d7' },
  chipTidak: { backgroundColor: '#ffe4e6', borderColor: '#fda4af' },
  chipTgl: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chipStatus: { fontSize: 9, fontWeight: '600' },
  riwayatBox: { borderWidth: 1, borderColor: '#e7e5e4', borderRadius: theme.radius.inner, marginTop: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.55)' },
  riwayatHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9 },
  riwayatHeadTxt: { fontSize: 12, fontWeight: '600', color: '#475569' },
  riwayatRow: { borderTopWidth: 1, borderTopColor: '#f5f5f4', paddingHorizontal: 12, paddingVertical: 9 },
  riwayatMain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  riwayatJumlah: { fontSize: 14, fontWeight: '600', color: theme.colors.navy, fontVariant: ['tabular-nums'] },
  riwayatSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  lihatSemuaBtn: { paddingVertical: 9, alignItems: 'center', borderTopWidth: 1, borderTopColor: '#f5f5f4' },
  lihatSemuaTxt: { fontSize: 12, fontWeight: '600', color: '#4338ca' },
});
