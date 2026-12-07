import React, { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ambilTabel, supabase } from '../lib/supabase';
import type { Pembayaran, Pengirim, SetoranPengirim } from '../lib/types';
import { formatRupiah, formatTanggal } from '../lib/format';
import { Card, ScreenHeader, StateView, screenStyles } from '../components/common';
import { theme } from '../theme';

type Row = { key: string; judul: string; sub: string; jumlah: number; lunas: boolean };

export default function NotaScreen() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [bayar, setoran, pengirim] = await Promise.all([
        ambilTabel<Pembayaran>('pembayaran', 200),
        ambilTabel<SetoranPengirim>('setoran_pengirim', 100),
        ambilTabel<Pengirim>('pengirim', 200),
      ]);
      const namaPengirim = new Map(pengirim.map((p) => [p.id, p.nama ?? '']));
      void supabase; // client tersedia untuk pengembangan rincian pembayaran
      const a: Row[] = bayar.filter((r) => r.kind !== 'L').map((r) => ({
        key: 'p-' + r.id, judul: r.nama || 'Pembayaran',
        sub: `${formatTanggal(r.tgl)} • ${r.metode ?? 'Cash'} • Nota`,
        jumlah: Number(r.jumlah) || 0, lunas: r.niat === 'Lunas',
      }));
      const b: Row[] = setoran.map((r) => ({
        key: 's-' + r.id, judul: namaPengirim.get(r.pengirim_id ?? '') || 'Setoran pengirim',
        sub: `${formatTanggal(r.tanggal)} • ${r.metode ?? ''} • Setoran`,
        jumlah: Number(r.jumlah) || 0, lunas: r.niat === 'Lunas',
      }));
      setRows([...a, ...b]);
    } catch (e: any) { setError(e?.message ?? 'Gagal memuat'); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const state = loading ? <StateView loading /> : error ? <StateView error={error} onRetry={load} /> : rows.length === 0 ? <StateView empty="Belum ada nota / setoran." /> : null;
  return (
    <FlatList style={screenStyles.root} data={rows} keyExtractor={(r) => r.key} refreshing={loading} onRefresh={load}
      contentContainerStyle={screenStyles.list} ListEmptyComponent={state}
      ListHeaderComponent={<><ScreenHeader title="Nota" /><Text style={screenStyles.title}>Nota & Setoran</Text><Text style={screenStyles.subtitle}>Pembayaran pengecer dan setoran ke pengirim</Text></>}
      renderItem={({ item }) => (
        <Card><View style={screenStyles.row}>
          <View style={{ flex: 1 }}><Text style={screenStyles.rowTitle}>{item.judul}</Text><Text style={screenStyles.rowSub}>{item.sub}</Text></View>
          <View style={{ alignItems: 'flex-end' }}><Text style={screenStyles.rowAmount}>{formatRupiah(item.jumlah)}</Text>
            <Text style={[s.badge, { backgroundColor: item.lunas ? '#dcfce7' : '#ffedd5', color: item.lunas ? theme.colors.success : '#9a3412' }]}>{item.lunas ? 'LUNAS' : 'TU / BELUM'}</Text></View>
        </View></Card>
      )} />
  );
}
const s = StyleSheet.create({ badge: { fontSize: 10, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, overflow: 'hidden', marginTop: 4 } });
