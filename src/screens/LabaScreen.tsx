import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { ambilTabel } from '../lib/supabase';
import type { BarangMasuk, Pembayaran, TransaksiPengecer } from '../lib/types';
import { formatRupiah } from '../lib/format';
import { Card, ScreenHeader, StateView, screenStyles } from '../components/common';

/**
 * Laba sederhana & jujur soal asumsi:
 * Web menghitung laba dari rincian modal per barang (termasuk pecahan_nota).
 * Di sini modal diperkirakan dari barang_masuk: untuk tiap transaksi, modal
 * per unit = barang.modal / barang.qty, laba unit = harga - modal per unit.
 * Transaksi yang barangnya tidak ditemukan dilewati dan dihitung jumlahnya.
 * TODO: port penuh perhitungan laba web (pecahan nota, ongkos pengirim, Lapak/TU).
 */
export default function LabaScreen() {
  const [hasil, setHasil] = useState<{ penjualan: number; pembayaran: number; modalEst: number; labaEst: number; terlewat: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [trx, barang, bayar] = await Promise.all([
        ambilTabel<TransaksiPengecer>('transaksi_pengecer', 1000),
        ambilTabel<BarangMasuk>('barang_masuk', 1000),
        ambilTabel<Pembayaran>('pembayaran', 1000),
      ]);
      const byId = new Map(barang.map((b) => [b.id, b]));
      let modalEst = 0; let terlewat = 0;
      for (const t of trx) {
        const b = t.barang_masuk_id ? byId.get(t.barang_masuk_id) : undefined;
        if (!b || !b.qty) { terlewat++; continue; }
        modalEst += ((Number(b.modal) || 0) / Number(b.qty)) * (Number(t.qty) || 0);
      }
      const penjualan = trx.reduce((a, r) => a + (Number(r.total) || 0), 0);
      setHasil({
        penjualan,
        pembayaran: bayar.reduce((a, r) => a + (Number(r.jumlah) || 0), 0),
        modalEst, labaEst: penjualan - modalEst, terlewat,
      });
    } catch (e: any) { setError(e?.message ?? 'Gagal memuat'); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <ScreenHeader title="Laba" />
      <Text style={screenStyles.title}>Laba</Text>
      <Text style={screenStyles.subtitle}>Ringkasan dari data Supabase (maks 1000 baris per tabel)</Text>
      <StateView loading={loading && !hasil} error={error} onRetry={load} />
      {hasil ? <>
        <Card><Text style={screenStyles.rowSub}>Total penjualan</Text><Text style={screenStyles.rowAmount}>{formatRupiah(hasil.penjualan)}</Text></Card>
        <Card><Text style={screenStyles.rowSub}>Total pembayaran diterima</Text><Text style={screenStyles.rowAmount}>{formatRupiah(hasil.pembayaran)}</Text></Card>
        <Card><Text style={screenStyles.rowSub}>Estimasi modal (dari barang_masuk)</Text><Text style={screenStyles.rowAmount}>{formatRupiah(hasil.modalEst)}</Text></Card>
        <Card><Text style={screenStyles.rowSub}>Estimasi laba kotor (penjualan − modal)</Text><Text style={screenStyles.rowAmount}>{formatRupiah(hasil.labaEst)}</Text>
          <Text style={screenStyles.rowSub}>Catatan: {hasil.terlewat} transaksi dilewati karena barang/modalnya tidak ditemukan. Ini BUKAN angka laba final versi web — perhitungan web memakai pecahan nota & ongkos. Lihat TODO di kode.</Text></Card>
      </> : null}
    </ScrollView>
  );
}
