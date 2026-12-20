import React, { useCallback, useMemo, useRef, useState } from 'react';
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
import { PemilihTanggal, formatKetik, idBaru, idLamaBaru, keAngka, lemparBilaGagal } from '../components/CrudPenjualan';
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
 * Tulis ke Supabase mengikuti pola CrudNota (insert baris baru ber-id
 * baru; hapus = soft-delete dihapus=true).
 */
export function UangMakanIsi() {
  // Akun hanya-lihat: semua tulisan Uang Makan dikunci di jalankan().
  const { bacaSaja } = useAuth();
  const [anak, setAnak] = useState<UangMakanAnak[]>([]);
  const [bayar, setBayar] = useState<UangMakanBayar[]>([]);
  const [absen, setAbsen] = useState<UangMakanAbsen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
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
  const pastikanAnakNyata = async (a: { id: string; nama: string; nyata: boolean }) => {
    if (a.nyata) return a.id;
    const id = idBaru();
    await lemparBilaGagal(supabase.from('uang_makan_anak').insert({ id, id_lama: idLamaBaru(), nama: a.nama }));
    invalidateCache('uang_makan_anak');
    return id;
  };

  const jalankan = async (fn: () => Promise<void>) => {
    if (bacaSaja || sibuk) return;
    setSibuk(true);
    try { await fn(); await load(); }
    catch (e: any) { Alert.alert('Gagal menyimpan', e?.message ?? 'Terjadi kesalahan'); }
    finally { setSibuk(false); }
  };

  const toggleAbsen = (h: string, a: { id: string; nama: string; nyata: boolean }) => {
    if (h > batas) return;
    jalankan(async () => {
      const anakId = await pastikanAnakNyata(a);
      const row = absen.find((x) => x.hari === h && x.anak_id === anakId);
      if (row) {
        await lemparBilaGagal(supabase.from('uang_makan_absen').update({ tidak_hadir: !row.tidak_hadir }).eq('id', row.id));
      } else {
        await lemparBilaGagal(supabase.from('uang_makan_absen').insert({
          id: idBaru(), id_lama: idLamaBaru(), anak_id: anakId, hari: h, tidak_hadir: true,
        }));
      }
      invalidateCache('uang_makan_absen');
    });
  };

  const simpanBayar = () => {
    if (!form) return;
    const j = keAngka(form.jumlah);
    if (!form.tanggal || !j) { Alert.alert('Belum lengkap', 'Isi tanggal dan jumlah uang makan.'); return; }
    if (form.mulai && form.mulai > form.tanggal) { Alert.alert('Tanggal terbalik', 'Periode mulai tidak boleh sesudah tanggal pemberian.'); return; }
    const f = form;
    jalankan(async () => {
      const a = daftar.find((x) => x.id === f.anakId);
      const anakId = a ? await pastikanAnakNyata(a) : f.anakId;
      if (f.editId) {
        await lemparBilaGagal(supabase.from('uang_makan_bayar')
          .update({ anak_id: anakId, tanggal: f.tanggal, jumlah: j }).eq('id', f.editId));
      } else {
        await lemparBilaGagal(supabase.from('uang_makan_bayar').insert({
          id: idBaru(), id_lama: idLamaBaru(), anak_id: anakId, tanggal: f.tanggal, jumlah: j,
        }));
      }
      // Periode kelewat: tanam penanda awal rentang anak ini bila
      // "Periode mulai" mundur dari awal pencatatannya.
      if (f.mulai && f.mulai < awalAnak(anakId)) {
        await lemparBilaGagal(supabase.from('uang_makan_absen').insert({
          id: idBaru(), id_lama: idLamaBaru(), anak_id: anakId, hari: f.mulai, tidak_hadir: false,
        }));
        invalidateCache('uang_makan_absen');
      }
      invalidateCache('uang_makan_bayar');
      setForm(null);
    });
  };

  const hapusBayar = (b: UangMakanBayar) => {
    Alert.alert('Hapus pemberian', `Hapus pemberian ${formatRp(Number(b.jumlah) || 0)}?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive', onPress: () => jalankan(async () => {
          await lemparBilaGagal(supabase.from('uang_makan_bayar').update({ dihapus: true }).eq('id', b.id));
          invalidateCache('uang_makan_bayar');
          if (form?.editId === b.id) setForm(null);
        }),
      },
    ]);
  };

  const hapusAnak = (a: { id: string; nama: string; nyata: boolean }) => {
    if (!a.nyata) return;
    Alert.alert('Hapus anak buah', `Hapus ${a.nama} beserta riwayatnya?`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus', style: 'destructive', onPress: () => jalankan(async () => {
          await lemparBilaGagal(supabase.from('uang_makan_anak').update({ dihapus: true }).eq('id', a.id));
          const bIds = bayar.filter((b) => b.anak_id === a.id).map((b) => b.id);
          const aIds = absen.filter((x) => x.anak_id === a.id).map((x) => x.id);
          if (bIds.length) await lemparBilaGagal(supabase.from('uang_makan_bayar').update({ dihapus: true }).in('id', bIds));
          if (aIds.length) await lemparBilaGagal(supabase.from('uang_makan_absen').update({ dihapus: true }).in('id', aIds));
          invalidateCache(['uang_makan_anak', 'uang_makan_bayar', 'uang_makan_absen']);
          if (form?.anakId === a.id) setForm(null);
        }),
      },
    ]);
  };

  const pv = preview();

  return (
    <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(true)} />}>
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
                      <FaIcon name="trash" size={13} color={theme.colors.rose600} />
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
                    <TextInput style={s.input} value={form.jumlah} keyboardType="number-pad" placeholder="Rp 0"
                      onChangeText={(t) => setForm({ ...form, jumlah: formatKetik(t) })} />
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
                  <TouchableOpacity style={[s.btnNavy, { flex: 1 }]} activeOpacity={0.8} disabled={sibuk} onPress={simpanBayar}>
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
                  return (
                    <TouchableOpacity key={d} activeOpacity={0.75} onPress={() => toggleAbsen(d, a)}
                      style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>
                      <Text style={[s.chipTgl, { color: tidak ? theme.colors.rose800 : theme.colors.emerald800 }]}>{tglSingkat(d)}</Text>
                      <Text style={[s.chipStatus, { color: tidak ? theme.colors.rose800 : theme.colors.emerald800 }]}>{tidak ? 'Tidak' : 'Hadir'}</Text>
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
                              <FaIcon name="pen" size={13} color={theme.colors.navy} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => hapusBayar(b)}>
                              <FaIcon name="trash" size={13} color={theme.colors.rose600} />
                            </TouchableOpacity>
                          </>
                        ) : null}
                      </View>
                      {sedangEdit ? (
                        <View style={s.chipGrid}>
                          {periodeHariBayar(b).map((d) => {
                            const tidak = absenHari(d, a.id);
                            return (
                              <TouchableOpacity key={d} activeOpacity={0.75} onPress={() => toggleAbsen(d, a)}
                                style={[s.chip, tidak ? s.chipTidak : s.chipHadir]}>
                                <Text style={[s.chipTgl, { color: tidak ? theme.colors.rose800 : theme.colors.emerald800 }]}>{tglSingkat(d)}</Text>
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
  cardTitle: { fontSize: 19, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  penjelasan: { fontSize: 13, color: theme.colors.slate500, marginTop: 6, lineHeight: 18 },
  kosong: { fontSize: 13, color: theme.colors.slate400, fontStyle: 'italic', marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  // Rekap per nama TETAP berkotak agar rapi (perintah Jamalul 9 Des
  // 20:48) — tapi satu kotak saja per nama: kotak lembut tanpa garis
  // tepi dan tanpa bayangan keras, nama teks polos di dalamnya (bukan
  // kotak putih di dalam kotak seperti versi yang ia keluhkan
  // 20:39–20:44).
  // TANPA shadow/elevation: elevation pada elemen tembus pandang
  // menggambar PERSEGI PUTIH di dalamnya di Android (artefak yang
  // dikeluhkan Jamalul 9 Des 21:44 sebagai "kotak putih di dalam" —
  // pelajaran yang sama dengan shadowCard di theme.ts).
  miniCard: { flexBasis: '30%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: 16, padding: 10, gap: 8 },
  namaPill: { alignSelf: 'stretch', textAlign: 'center', paddingVertical: 2, fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.navy, overflow: 'hidden' },
  kotakRow: { flexDirection: 'row', gap: 6 },
  kotakHadir: { flex: 1, backgroundColor: theme.colors.emerald50, borderWidth: 1, borderColor: theme.colors.ca7f3d7, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  kotakHadirTxt: { fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.emerald700, fontVariant: ['tabular-nums'] },
  kotakTidak: { flex: 1, backgroundColor: theme.colors.rose50, borderWidth: 1, borderColor: theme.colors.cfecdd3, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  kotakTidakTxt: { fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.rose700, fontVariant: ['tabular-nums'] },
  kepalaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  namaBesar: { fontSize: 18, fontFamily: theme.font.sansBold, color: theme.colors.navy },
  subJudul: { fontSize: 12, color: theme.colors.slate500, marginTop: 3, lineHeight: 16 },
  kepalaBtn: { alignItems: 'flex-end', gap: 8 },
  btnNavy: { backgroundColor: theme.colors.navy, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 9, alignItems: 'center' },
  btnNavyTxt: { color: theme.colors.white, fontSize: 13, fontFamily: theme.font.sansBold },
  hapusTxt: { color: theme.colors.rose600, fontSize: 12, fontFamily: theme.font.sansSemi },
  editTxt: { color: theme.colors.indigo700, fontSize: 12, fontFamily: theme.font.sansSemi },
  formBox: { backgroundColor: 'rgba(248,250,252,0.85)', borderRadius: theme.radius.input, padding: 13, marginTop: 13, gap: 10 },
  formJudul: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate600 },
  label: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate600, marginBottom: 5 },
  input: { backgroundColor: theme.colors.slate100, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: theme.colors.navy },
  previewTxt: { fontSize: 12, color: theme.colors.c57534e },
  btnLight: { backgroundColor: theme.colors.slate200, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 9, alignItems: 'center' },
  btnLightTxt: { color: theme.colors.slate700, fontSize: 13, fontFamily: theme.font.sansBold },
  terakhirLabel: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate600, marginTop: 14 },
  terakhirSub: { color: theme.colors.slate400 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { flexBasis: '18%', flexGrow: 0, borderRadius: 10, borderWidth: 1, paddingVertical: 6, alignItems: 'center' },
  chipHadir: { backgroundColor: theme.colors.emerald50, borderColor: theme.colors.ca7f3d7 },
  chipTidak: { backgroundColor: theme.colors.rose100, borderColor: theme.colors.rose300 },
  chipTgl: { fontSize: 12, fontFamily: theme.font.sansBold, fontVariant: ['tabular-nums'] },
  chipStatus: { fontSize: 9, fontFamily: theme.font.sansSemi },
  riwayatBox: { borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: theme.radius.input, marginTop: 14, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.55)' },
  riwayatHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 9 },
  riwayatHeadTxt: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate600 },
  riwayatRow: { borderTopWidth: 1, borderTopColor: theme.colors.slate100, paddingHorizontal: 12, paddingVertical: 9 },
  riwayatMain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  riwayatJumlah: { fontSize: 14, fontFamily: theme.font.sansSemi, color: theme.colors.navy, fontVariant: ['tabular-nums'] },
  riwayatSub: { fontSize: 11, color: theme.colors.slate500, marginTop: 2 },
  lihatSemuaBtn: { paddingVertical: 9, alignItems: 'center', borderTopWidth: 1, borderTopColor: theme.colors.slate100 },
  lihatSemuaTxt: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.indigo700 },
});
