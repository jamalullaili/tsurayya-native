import React, { useCallback, useMemo, useState } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { formatRupiah, hariIniISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { AppHeader, GlassCard, StateView, screenStyles } from '../components/common';
import { theme } from '../theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LOGO = require('../../assets/logo.png');

// Teks persis dari index.html web (font-arabic, dir=rtl).
const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

// Menu persis daftar `menu` di index.html web (label + desc sama).
const MENU: Array<{ target: string; label: string; desc: string; icon: keyof typeof MaterialIcons.glyphMap }> = [
  { target: 'Penjualan', label: 'Penjualan', desc: 'Catatan barang & pengecer', icon: 'shopping-cart' },
  { target: 'Nota', label: 'Nota', desc: 'Rekap & setoran pengirim', icon: 'edit-note' },
  { target: 'Laba', label: 'Laba', desc: 'Per bulan & per hari', icon: 'show-chart' },
  { target: 'Bon', label: 'Bon', desc: 'Yang belum dibayar (Pengecer & Diluar)', icon: 'receipt' },
  { target: 'UangMakan', label: 'Uang Makan', desc: 'Anak buah & rekap kehadiran', icon: 'restaurant' },
  { target: 'CetakBon', label: 'Cetak Bon', desc: 'Cetak bon untuk tagihan', icon: 'print' },
];

interface Ringkasan { trx: number; totalPenjualan: number; totalPembayaran: number; barang: number; trxHariIni: number; totalHariIni: number; }
interface DayRow { key: string; judul: string; total: number; }

const isoOf = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export default function DashboardScreen({ navigation }: any) {
  const { session, signOut } = useAuth();
  const [data, setData] = useState<Ringkasan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const today = useMemo(() => new Date(), []);
  const [cal, setCal] = useState(() => ({ y: today.getFullYear(), m: today.getMonth() }));
  const [selected, setSelected] = useState(hariIniISO());
  const [adaSet, setAdaSet] = useState<Set<string>>(new Set());
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  const [dayTotal, setDayTotal] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const hariIni = hariIniISO();
      const [trxRes, bayarRes, barangRes] = await Promise.all([
        supabase.from('transaksi_pengecer').select('total,hari').eq('dihapus', false).limit(1000),
        supabase.from('pembayaran').select('jumlah').eq('dihapus', false).limit(1000),
        supabase.from('barang_masuk').select('id', { count: 'exact', head: true }).eq('dihapus', false),
      ]);
      if (trxRes.error) throw new Error(trxRes.error.message);
      if (bayarRes.error) throw new Error(bayarRes.error.message);
      const trx = trxRes.data ?? [];
      const hari = trx.filter((r: any) => r.hari === hariIni);
      setData({
        trx: trx.length,
        totalPenjualan: trx.reduce((a: number, r: any) => a + (Number(r.total) || 0), 0),
        totalPembayaran: (bayarRes.data ?? []).reduce((a: number, r: any) => a + (Number(r.jumlah) || 0), 0),
        barang: barangRes.count ?? 0,
        trxHariIni: hari.length,
        totalHariIni: hari.reduce((a: number, r: any) => a + (Number(r.total) || 0), 0),
      });
    } catch (e: any) { setError(e?.message ?? 'Gagal memuat data'); }
    finally { setLoading(false); }
  }, []);

  // Titik hijau kalender: SEMIRIP calHari() di web — tanggal ditandai bila ada
  // transaksi_pengecer ATAU pengirim pada kolom `hari` di tanggal itu.
  // diluar juga memakai kolom `hari` yang sama dan termasuk catatan penjualan,
  // jadi ikut ditandai. (pembayaran memakai kolom `tgl`, bukan `hari`, jadi tidak dipakai di sini.)
  const loadKalender = useCallback(async (y: number, m: number) => {
    const awal = isoOf(y, m, 1);
    const akhir = isoOf(y, m, new Date(y, m + 1, 0).getDate());
    try {
      const cols = 'hari';
      const [t, d, p] = await Promise.all([
        supabase.from('transaksi_pengecer').select(cols).eq('dihapus', false).gte('hari', awal).lte('hari', akhir).limit(2000),
        supabase.from('diluar').select(cols).eq('dihapus', false).gte('hari', awal).lte('hari', akhir).limit(500),
        supabase.from('pengirim').select(cols).eq('dihapus', false).gte('hari', awal).lte('hari', akhir).limit(500),
      ]);
      const set = new Set<string>();
      for (const res of [t, d, p]) for (const r of (res.data ?? []) as any[]) if (r.hari) set.add(r.hari);
      setAdaSet(set);
    } catch { /* titik hijau gagal dimuat: kalender tetap tampil tanpa titik */ }
  }, []);

  const loadHari = useCallback(async (iso: string) => {
    try {
      const [t, d] = await Promise.all([
        supabase.from('transaksi_pengecer').select('id,pengecer,jenis,total').eq('dihapus', false).eq('hari', iso).limit(100),
        supabase.from('diluar').select('id,nama,nominal').eq('dihapus', false).eq('hari', iso).limit(50),
      ]);
      const rows: DayRow[] = [
        ...((t.data ?? []) as any[]).map((r) => ({ key: 't' + r.id, judul: r.pengecer || r.jenis || 'Transaksi pengecer', total: Number(r.total) || 0 })),
        ...((d.data ?? []) as any[]).map((r) => ({ key: 'd' + r.id, judul: r.nama || 'Penjualan di luar', total: Number(r.nominal) || 0 })),
      ];
      setDayRows(rows);
      setDayTotal(rows.reduce((a, r) => a + r.total, 0));
    } catch { setDayRows([]); setDayTotal(0); }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useFocusEffect(useCallback(() => { loadKalender(cal.y, cal.m); }, [loadKalender, cal]));
  useFocusEffect(useCallback(() => { loadHari(selected); }, [loadHari, selected]));

  const geser = (n: number) => setCal((c) => {
    const d = new Date(c.y, c.m + n, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  const jumlahHari = new Date(cal.y, cal.m + 1, 0).getDate();
  const offset = (new Date(cal.y, cal.m, 1).getDay() + 6) % 7; // Senin = kolom pertama, sama seperti web
  const sel: Array<number | null> = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: jumlahHari }, (_, i) => i + 1),
  ];
  while (sel.length % 7) sel.push(null);

  return (
    <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <AppHeader onSearchPress={() => navigation.navigate('Penjualan')} />

      <Text style={s.bismillah}>{BISMILLAH}</Text>

      {/* Kartu kop besar — persis screenshot HP web */}
      <GlassCard style={s.kop}>
        <View style={s.kopRow}>
          <Image source={LOGO} style={s.kopLogo} resizeMode="contain" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.kopNama} numberOfLines={1} adjustsFontSizeToFit>ATS-TSURAYYA</Text>
            <Text style={s.kopTagline} numberOfLines={1} adjustsFontSizeToFit>Supplier  dan  Distributor  Hasil  Bumi</Text>
            <Text style={s.kopBlok}>BLOK H NO. 54</Text>
            <Text style={s.kopAlamat}>Pasar Induk Sayur Mayur Kramat Jati -{'\n'}Jakarta Timur - DKI Jakarta</Text>
          </View>
        </View>
      </GlassCard>

      {/* Buka catatan + kalender */}
      <GlassCard>
        <Text style={s.calTitle}>Buka catatan</Text>
        <Text style={s.calSub}>Pilih tanggal untuk membuka catatan penjualan pada hari itu.</Text>
        <View style={s.calHead}>
          <TouchableOpacity style={s.calBtn} onPress={() => geser(-1)}><Text style={s.calBtnText}>‹</Text></TouchableOpacity>
          <Text style={s.calMonth}>{NAMA_BULAN[cal.m]} {cal.y}</Text>
          <TouchableOpacity style={s.calBtn} onPress={() => geser(1)}><Text style={s.calBtnText}>›</Text></TouchableOpacity>
        </View>
        <View style={s.calGrid}>
          {HARI_ID.map((h) => <Text key={h} style={[s.calCell, s.calDow]}>{h}</Text>)}
          {sel.map((d, i) => {
            if (d === null) return <View key={'e' + i} style={s.calCellWrap} />;
            const iso = isoOf(cal.y, cal.m, d);
            const aktif = iso === selected;
            const ada = adaSet.has(iso);
            return (
              <TouchableOpacity key={iso} style={s.calCellWrap} activeOpacity={0.7}
                onPress={() => { setSelected(iso); loadHari(iso); }}>
                <View style={[s.calDay, aktif && s.calDayActive]}>
                  <Text style={[s.calDayText, aktif && s.calDayTextActive]}>{d}</Text>
                  {ada && !aktif ? <View style={s.dot} /> : <View style={s.dotPlaceholder} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={s.legend}>
          <View style={[s.dot, { marginTop: 5 }]} />
          <Text style={s.legendText}>Klik tanggal untuk membuka catatan. Titik hijau = ada transaksi.</Text>
        </View>

        {/* Ringkasan tanggal terpilih */}
        <View style={s.dayBox}>
          <Text style={s.dayTitle}>Catatan {selected.split('-').reverse().join('/')}</Text>
          <Text style={s.daySub}>{dayRows.length} catatan • Total {formatRupiah(dayTotal)}</Text>
          {dayRows.slice(0, 5).map((r) => (
            <View key={r.key} style={s.dayRow}>
              <Text style={s.dayName} numberOfLines={1}>{r.judul}</Text>
              <Text style={s.dayAmt}>{formatRupiah(r.total)}</Text>
            </View>
          ))}
          {dayRows.length > 5 ? <Text style={s.daySub}>+{dayRows.length - 5} catatan lain…</Text> : null}
          <TouchableOpacity style={s.dayBtn} onPress={() => navigation.navigate('Penjualan', { tanggal: selected })}>
            <Text style={s.dayBtnText}>Buka di Penjualan</Text>
          </TouchableOpacity>
        </View>
      </GlassCard>

      <StateView loading={loading && !data} error={error} onRetry={load} />

      {/* Menu — persis kartu menu web */}
      <GlassCard>
        <Text style={s.calTitle}>Menu</Text>
        <View style={s.menuGrid}>
          {MENU.map((m) => (
            <TouchableOpacity key={m.label} style={s.menuItem} activeOpacity={0.75}
              onPress={() => navigation.navigate(m.target)}>
              <MaterialIcons name={m.icon} size={26} color={theme.colors.navy} />
              <Text style={s.menuLabel}>{m.label}</Text>
              <Text style={s.menuDesc}>{m.desc}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </GlassCard>

      {data ? (
        <View style={s.grid}>
          <View style={s.box}><Text style={s.label}>Penjualan hari ini</Text><Text style={s.value}>{formatRupiah(data.totalHariIni)}</Text><Text style={s.sub}>{data.trxHariIni} transaksi</Text></View>
          <View style={s.box}><Text style={s.label}>Total penjualan</Text><Text style={s.value}>{formatRupiah(data.totalPenjualan)}</Text><Text style={s.sub}>{data.trx} transaksi (maks 1000 terakhir)</Text></View>
          <View style={s.box}><Text style={s.label}>Total pembayaran</Text><Text style={s.value}>{formatRupiah(data.totalPembayaran)}</Text></View>
          <View style={s.box}><Text style={s.label}>Barang masuk</Text><Text style={s.value}>{data.barang}</Text><Text style={s.sub}>baris tercatat</Text></View>
        </View>
      ) : null}

      <Text style={s.email}>{session?.user.email ?? ''}</Text>
      <TouchableOpacity style={s.logout} onPress={signOut}><Text style={s.logoutText}>Keluar / Logout</Text></TouchableOpacity>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  // Kaligrafi memakai font TERTANAM Aref Ruqaa — font yang sama dengan web
  // (di web: font-family 'Aref Ruqaa'). Aref Ruqaa punya metrik tinggi, jadi
  // lineHeight dibuat longgar agar tanda baca/diakritik Arab tidak terpotong.
  bismillah: { textAlign: 'center', fontFamily: theme.font.arabic, fontSize: 32, color: '#111111', marginVertical: 10, lineHeight: 56 },
  kop: { paddingVertical: 22 },
  kopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  kopLogo: { width: 86, height: 86 },
  // Judul kop: Playfair Display Black tertanam (serif bold tegas, pendekatan
  // Georgia webfont di screenshot). fontWeight normal: bobot dari file font.
  kopNama: { fontFamily: theme.font.displayBlack, fontSize: 28, color: '#101623', letterSpacing: 0.3 },
  // Tagline di screenshot tersebar memenuhi lebar kolom (justify antar-kata di web);
  // di RN didekati dengan spasi ganda antar-kata + letterSpacing.
  kopTagline: { fontSize: 11.5, fontWeight: '600', color: '#101623', marginTop: 4, letterSpacing: 0.8 },
  kopBlok: { fontSize: 23, fontWeight: '900', color: '#101623', marginTop: 6, letterSpacing: 0.4 },
  kopAlamat: { fontSize: 11.5, color: '#4b4237', marginTop: 2, lineHeight: 16 },
  calTitle: { fontSize: 19, fontWeight: '800', color: theme.colors.navy },
  calSub: { fontSize: 13, color: theme.colors.muted, marginTop: 5, lineHeight: 19 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 10 },
  calBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', shadowColor: '#35507a', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.12, shadowRadius: 8, elevation: 2 },
  calBtnText: { fontSize: 20, fontWeight: '700', color: theme.colors.ink, lineHeight: 22 },
  calMonth: { fontSize: 16.5, fontWeight: '800', color: theme.colors.navy },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: '14.28%', textAlign: 'center' },
  calDow: { fontSize: 12, fontWeight: '600', color: '#a39e93', paddingVertical: 6 },
  calCellWrap: { width: '14.28%', alignItems: 'center', paddingVertical: 3 },
  calDay: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  calDayActive: { backgroundColor: theme.colors.navyDark, shadowColor: '#0b2f5b', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 14, elevation: 6 },
  calDayText: { fontSize: 14.5, fontWeight: '600', color: '#5f7089' },
  calDayTextActive: { color: '#ffffff', fontWeight: '700' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.greenDot, marginTop: 2 },
  dotPlaceholder: { width: 6, height: 6, marginTop: 2 },
  legend: { flexDirection: 'row', gap: 7, marginTop: 12, paddingRight: 8 },
  legendText: { flex: 1, fontSize: 13, color: '#54657c', lineHeight: 19 },
  dayBox: { marginTop: 16, backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)' },
  dayTitle: { fontSize: 14.5, fontWeight: '800', color: theme.colors.navy },
  daySub: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 7 },
  dayName: { flex: 1, fontSize: 13, color: theme.colors.ink },
  dayAmt: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  dayBtn: { marginTop: 12, backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, paddingVertical: 10, alignItems: 'center' },
  dayBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  menuItem: { flexBasis: '47%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.8)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: 18, padding: 14 },
  menuLabel: { fontSize: 14.5, fontWeight: '800', color: theme.colors.ink, marginTop: 8 },
  menuDesc: { fontSize: 11.5, color: theme.colors.muted, marginTop: 2, lineHeight: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 10 },
  box: { flexBasis: '47%', flexGrow: 1, backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)', padding: 14, ...theme.shadow, shadowOpacity: 0.08 },
  label: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6, color: theme.colors.muted, fontWeight: '700' },
  value: { fontSize: 17, fontWeight: '800', color: theme.colors.text, marginTop: 6 },
  sub: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  email: { textAlign: 'center', fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  logout: { marginTop: 8, borderWidth: 1, borderColor: 'rgba(254,202,202,0.9)', backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: theme.radius.button, padding: 12, alignItems: 'center' },
  logoutText: { color: theme.colors.danger, fontWeight: '700' },
});
