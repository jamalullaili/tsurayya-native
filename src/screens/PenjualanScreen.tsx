import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ambilTabel } from '../lib/supabase';
import type { Diluar, TransaksiPengecer } from '../lib/types';
import { formatRupiah, formatTanggal } from '../lib/format';
import { Card, ScreenHeader, StateView, screenStyles } from '../components/common';
import { theme } from '../theme';

type Row = { key: string; judul: string; sub: string; total: number; hari?: string | null };

export default function PenjualanScreen({ route }: any) {
  // Tanggal dari kalender Dashboard ("Buka catatan" di web: setDay() lalu go('penjualan')).
  const tanggalParam: string | undefined = route?.params?.tanggal;
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [trx, diluar] = await Promise.all([
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 200),
        ambilTabel<Diluar>('diluar', 100),
      ]);
      const a: Row[] = trx.map((r) => ({
        key: 't-' + r.id,
        judul: r.pengecer || r.jenis || 'Transaksi pengecer',
        sub: `${formatTanggal(r.hari)} • ${r.jenis ?? '-'} • Qty ${r.qty ?? 0} × ${formatRupiah(r.harga)}`,
        total: Number(r.total) || 0, hari: r.hari,
      }));
      const b: Row[] = diluar.map((r) => ({
        key: 'd-' + r.id,
        judul: r.nama || 'Penjualan di luar',
        sub: `${formatTanggal(r.hari)} • Di luar • ${r.mode ?? ''}`,
        total: Number(r.nominal) || 0, hari: r.hari,
      }));
      setRows([...a, ...b]);
    } catch (e: any) { setError(e?.message ?? 'Gagal memuat'); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const [filterTanggal, setFilterTanggal] = useState<string | null>(null);
  useEffect(() => { setFilterTanggal(null); }, [tanggalParam]);
  const tanggalAktif = filterTanggal ?? tanggalParam ?? null;
  const filtered = useMemo(() => rows
    .filter((r) => !tanggalAktif || r.hari === tanggalAktif)
    .filter((r) => (r.judul + r.sub).toLowerCase().includes(q.toLowerCase())), [rows, q, tanggalAktif]);
  const state = loading ? <StateView loading /> : error ? <StateView error={error} onRetry={load} /> : filtered.length === 0 ? <StateView empty="Belum ada transaksi." /> : null;

  return (
    <View style={screenStyles.root}>
      <FlatList data={filtered} keyExtractor={(r) => r.key} refreshing={loading} onRefresh={load}
        contentContainerStyle={screenStyles.list} ListEmptyComponent={state}
        ListHeaderComponent={<>
          <ScreenHeader title="Penjualan" />
          <Text style={screenStyles.subtitle}>Transaksi pengecer + penjualan di luar (data Supabase)</Text>
          {tanggalAktif ? (
            <View style={s.banner}>
              <Text style={s.bannerText}>Catatan tanggal {formatTanggal(tanggalAktif)}</Text>
              <TouchableOpacity onPress={() => setFilterTanggal('')}><Text style={s.bannerBtn}>Lihat semua</Text></TouchableOpacity>
            </View>
          ) : null}
          <TextInput style={s.search} placeholder="Cari pengecer / jenis…" value={q} onChangeText={setQ} placeholderTextColor={theme.colors.muted} />
        </>}
        renderItem={({ item }) => (
          <Card><View style={screenStyles.row}>
            <View style={{ flex: 1 }}><Text style={screenStyles.rowTitle}>{item.judul}</Text><Text style={screenStyles.rowSub}>{item.sub}</Text></View>
            <Text style={screenStyles.rowAmount}>{formatRupiah(item.total)}</Text>
          </View></Card>
        )} />
    </View>
  );
}
const s = StyleSheet.create({
  search: { backgroundColor: 'rgba(255,255,255,0.9)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.pill, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 14, color: theme.colors.text },
  banner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 10 },
  bannerText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  bannerBtn: { color: '#bfdbfe', fontWeight: '700', fontSize: 13 },
});
