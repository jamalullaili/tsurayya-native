import React, { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ambilTabel } from '../lib/supabase';
import type { UangMakanAbsen, UangMakanAnak, UangMakanBayar } from '../lib/types';
import { formatRupiah, formatTanggal } from '../lib/format';
import { Card, ScreenHeader, StateView, screenStyles } from '../components/common';

type Row = { key: string; judul: string; sub: string; jumlah?: number };

export default function UangMakanScreen() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [anak, bayar, absen] = await Promise.all([
        ambilTabel<UangMakanAnak>('uang_makan_anak', 100),
        ambilTabel<UangMakanBayar>('uang_makan_bayar', 200),
        ambilTabel<UangMakanAbsen>('uang_makan_absen', 200),
      ]);
      const nama = new Map(anak.map((a) => [a.id, a.nama ?? 'Anak']));
      const out: Row[] = [
        ...bayar.map((r) => ({ key: 'b-' + r.id, judul: nama.get(r.anak_id ?? '') || 'Pembayaran uang makan', sub: `Bayar • ${formatTanggal(r.tanggal)}`, jumlah: Number(r.jumlah) || 0 })),
        ...absen.filter((r) => r.tidak_hadir).map((r) => ({ key: 'a-' + r.id, judul: nama.get(r.anak_id ?? '') || 'Absen', sub: `Tidak hadir • ${formatTanggal(r.hari)}` })),
        ...anak.map((r) => ({ key: 'n-' + r.id, judul: r.nama || 'Anak', sub: 'Anak terdaftar uang makan' })),
      ];
      setRows(out);
      setTotal(bayar.reduce((a, r) => a + (Number(r.jumlah) || 0), 0));
    } catch (e: any) { setError(e?.message ?? 'Gagal memuat'); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const state = loading ? <StateView loading /> : error ? <StateView error={error} onRetry={load} /> : rows.length === 0 ? <StateView empty="Belum ada data uang makan." /> : null;
  return (
    <FlatList style={screenStyles.root} data={rows} keyExtractor={(r) => r.key} refreshing={loading} onRefresh={load}
      contentContainerStyle={screenStyles.list} ListEmptyComponent={state}
      ListHeaderComponent={<><ScreenHeader title="Uang Makan" /><Text style={screenStyles.title}>Uang Makan</Text><Text style={screenStyles.subtitle}>Total pembayaran tercatat: {formatRupiah(total)}</Text></>}
      renderItem={({ item }) => (
        <Card><View style={screenStyles.row}>
          <View style={{ flex: 1 }}><Text style={screenStyles.rowTitle}>{item.judul}</Text><Text style={screenStyles.rowSub}>{item.sub}</Text></View>
          {item.jumlah !== undefined ? <Text style={screenStyles.rowAmount}>{formatRupiah(item.jumlah)}</Text> : null}
        </View></Card>
      )} />
  );
}
