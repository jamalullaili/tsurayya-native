import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FaIcon, RiIcon } from './icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import { buatAlokasi, kunciNama, type HasilAlokasi } from '../lib/hitung';
import { formatRupiah, formatTanggal } from '../lib/format';
import type { BarangMasuk, Diluar, Pembayaran, TransaksiPengecer } from '../lib/types';
import { theme } from '../theme';

interface Hasil { type: 'Pengecer' | 'Diluar'; nama: string; info: string; hari: string }
interface BarisPopup {
  tipe: 'Pengecer' | 'Diluar'; kat: 'Pengecer' | 'Diluar'; id: string;
  hari: string; barang: string; total: number; sisa: number;
}

const totalDiluar = (d: Diluar) => (d.items && d.items.length)
  ? d.items.reduce((s, i) => s + (Number(i.berat ?? i.qty) || 0) * (Number(i.harga) || 0), 0)
  : (Number(d.nominal) || 0);

/**
 * Pencarian global header — port searchResults() + transaksiPopup() +
 * modal pencarian web (perintah Jamalul 9 Des 20:53: kolom pencarian di
 * header belum berfungsi). Ketik nama → dropdown nama unik dari
 * transaksi Pengecer (bukan Lapak) & Diluar (maks 8); ketuk nama →
 * rincian transaksinya: ringkasan belum dibayar, daftar belum dibayar
 * (paling lama di atas) & 3 lunas terakhir, tombol Buka lompat ke
 * Penjualan pada tanggalnya + menyorot barisnya (mekanisme lompat yang
 * sama dengan tombol Bayar Bon), dan tombol Cetak Bon.
 */
export default function CariGlobal({ buka, onTutup }: { buka: boolean; onTutup: () => void }) {
  const navigation = useNavigation<any>();
  const [query, setQuery] = useState('');
  const [pilih, setPilih] = useState<Hasil | null>(null);
  const [lunasBuka, setLunasBuka] = useState(false);
  const [trx, setTrx] = useState<TransaksiPengecer[]>([]);
  const [diluar, setDiluar] = useState<Diluar[]>([]);
  const [barang, setBarang] = useState<BarangMasuk[]>([]);
  const [alok, setAlok] = useState<HasilAlokasi | null>(null);

  const versiData = pakaiVersiData();
  const refsRef = useRef<unknown[] | null>(null);
  useEffect(() => {
    if (buka) { setQuery(''); setPilih(null); setLunasBuka(false); }
  }, [buka]);
  useEffect(() => {
    if (!buka) return;
    (async () => {
      try {
        const [t, d, b, p] = await Promise.all([
          ambilTabel<TransaksiPengecer>('transaksi_pengecer', 3000),
          ambilTabel<Diluar>('diluar', 1000),
          ambilTabel<BarangMasuk>('barang_masuk', 1000),
          ambilTabel<Pembayaran>('pembayaran', 3000),
        ]);
        // Tabel sama persis dengan bukaan sebelumnya: jangan hitung
        // alokasi + render ulang, tombol Cari langsung terasa ringan.
        const refs = [t, d, b, p];
        if (refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
        refsRef.current = refs;
        setTrx(t); setDiluar(d); setBarang(b);
        setAlok(buatAlokasi(p, t, d));
      } catch { /* pencarian tetap bisa ditutup; hasil kosong */ }
    })();
  }, [buka, versiData]);

  // Indeks nama unik dihitung sekali per data, bukan tiap ketikan:
  // dulu tiap huruf memindai seluruh transaksi sambil menormalkan
  // nama satu-satu, itu yang membuat ketik di pencarian berat.
  const daftarNama = useMemo(() => {
    const map = new Map<string, Hasil & { kunci: string }>();
    for (const t of trx) {
      if (String(t.jenis || '').startsWith('Lapak')) continue;
      const nama = (t.pengecer || '').trim();
      const kunci = kunciNama(nama);
      if (nama && !map.has(kunci)) {
        map.set(kunci, { type: 'Pengecer', nama, info: 'Transaksi harian', hari: String(t.hari || ''), kunci });
      }
    }
    for (const d of diluar) {
      const nama = (d.nama || '').trim();
      const kunci = kunciNama(nama);
      if (nama && !map.has(kunci)) {
        map.set(kunci, { type: 'Diluar', nama, info: 'Catatan Diluar', hari: String(d.hari || ''), kunci });
      }
    }
    return [...map.values()];
  }, [trx, diluar]);

  const hasil: Hasil[] = useMemo(() => {
    // Kunci nama sama seperti menu lain: beda titik/spasi/kapital
    // tidak memunculkan nama dobel dan tetap ketemu saat dicari.
    const q = kunciNama(query);
    if (!q) return [];
    return daftarNama.filter((h) => h.kunci.includes(q)).slice(0, 8);
  }, [query, daftarNama]);

  const detail = useMemo(() => {
    if (!pilih || !alok) return null;
    const k = kunciNama(pilih.nama);
    const namaBarang = new Map(barang.map((b) => [b.id, b.nama || '-']));
    const hariBarang = new Map(barang.map((b) => [b.id, b.hari]));
    const rows: BarisPopup[] = [];
    const sisaDari = (kat: 'Pengecer' | 'Diluar', id: string, total: number) => {
      const a = (kat === 'Pengecer' ? alok.trx : alok.diluar).get(id);
      return a ? Math.max(0, total - a.jumlah - a.potongan) : total;
    };
    for (const t of trx) {
      if (String(t.jenis || '').startsWith('Lapak')) continue;
      if (kunciNama(t.pengecer) !== k) continue;
      const total = Number(t.total) || 0;
      rows.push({
        // Tanggal barang, bukan tanggal ambil: tombol Buka lompat ke
        // Penjualan tempat transaksi itu tampil di bawah barangnya.
        tipe: 'Pengecer', kat: 'Pengecer', id: t.id,
        hari: String(hariBarang.get(String(t.barang_masuk_id)) || t.hari || ''),
        barang: namaBarang.get(String(t.barang_masuk_id)) || '-', total, sisa: sisaDari('Pengecer', t.id, total),
      });
    }
    for (const d of diluar) {
      if (kunciNama(d.nama) !== k) continue;
      const total = totalDiluar(d);
      rows.push({
        tipe: 'Diluar', kat: 'Diluar', id: d.id, hari: String(d.hari || ''),
        barang: (d.items || []).map((i) => i.nama).filter(Boolean).join(', ') || '-', total, sisa: sisaDari('Diluar', d.id, total),
      });
    }
    const belum = rows.filter((r) => r.sisa > 0).sort((a, b) => a.hari.localeCompare(b.hari));
    const lunas = rows.filter((r) => r.sisa <= 0).sort((a, b) => b.hari.localeCompare(a.hari));
    return { belum, lunas, totalSisa: belum.reduce((s, r) => s + r.sisa, 0) };
  }, [pilih, alok, trx, diluar, barang]);

  const bukaBaris = (r: BarisPopup) => {
    onTutup();
    navigation.navigate('Penjualan', { tanggal: r.hari, lompat: { kat: r.kat, id: r.id, nonce: Date.now() } });
  };

  const barisView = (r: BarisPopup, lunas: boolean) => (
    <View key={r.kat + r.id} style={s.baris}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.barisBarang} numberOfLines={1}>{r.barang}</Text>
        <Text style={s.barisInfo}>{formatTanggal(r.hari)} · {r.tipe} · total {formatRupiah(r.total)}</Text>
      </View>
      <Text style={[s.barisSisa, { color: lunas ? theme.colors.emerald700 : theme.colors.rose700 }]}>{lunas ? 'Lunas' : `Sisa ${formatRupiah(r.sisa)}`}</Text>
      <TouchableOpacity style={s.bukaBtn} activeOpacity={0.8} onPress={() => bukaBaris(r)}>
        <Text style={s.bukaBtnT}>Buka</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <Modal visible={buka} transparent animationType="fade" onRequestClose={onTutup}>
      <View style={s.latar}>
        {/* Ketuk di mana saja di luar panel = tutup pencarian
            (Jamalul 17 Des 05:03), tidak harus tombol silang. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onTutup} />
        <View style={s.panel} onStartShouldSetResponder={() => true}>
          {!pilih ? (
            <>
              <View style={s.cariRow}>
                <FaIcon name="cari" size={14} color={theme.colors.slate500} />
                <TextInput style={s.input} value={query} onChangeText={setQuery} autoFocus
                  placeholder="Cari pengecer, centengan..." placeholderTextColor={theme.colors.slate400} />
                {query ? (
                  <TouchableOpacity onPress={() => setQuery('')} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
              </View>
              {query.trim() ? <Text style={s.hasilJudul}>Hasil Pencarian</Text> : null}
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 380 }}>
                {hasil.map((h) => (
                  <TouchableOpacity key={h.type + h.nama} style={s.hasilRow} activeOpacity={0.7}
                    onPress={() => { setPilih(h); setLunasBuka(false); }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.hasilNama} numberOfLines={1}>{h.nama}</Text>
                      <Text style={s.hasilInfo}>{h.info}</Text>
                    </View>
                    <View style={[s.lencana, h.type === 'Pengecer' ? s.lencanaBiru : s.lencanaAbu]}>
                      <Text style={[s.lencanaT, { color: h.type === 'Pengecer' ? theme.colors.c0369a1 : theme.colors.stone700 }]}>{h.type}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
                {query.trim() && !hasil.length ? <Text style={s.kosong}>Tidak ada nama yang cocok.</Text> : null}
                {!query.trim() ? <Text style={s.kosong}>Ketik nama pengecer atau pihak diluar untuk mencari transaksinya.</Text> : null}
              </ScrollView>
            </>
          ) : (
            <>
              <View style={s.detailHead}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={s.detailNama} numberOfLines={1}>{pilih.nama}</Text>
                    <View style={[s.lencana, pilih.type === 'Pengecer' ? s.lencanaBiru : s.lencanaAbu]}>
                      <Text style={[s.lencanaT, { color: pilih.type === 'Pengecer' ? theme.colors.c0369a1 : theme.colors.stone700 }]}>{pilih.type}</Text>
                    </View>
                  </View>
                  <Text style={s.detailSub}>Transaksi yang belum dibayar, dan 3 transaksi lunas terakhir. Ketuk Buka untuk langsung ke tanggalnya.</Text>
                </View>
                <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 430 }} showsVerticalScrollIndicator={false}>
                <View style={s.ringkasBar}>
                  <Text style={s.ringkasT}>Belum dibayar · {detail?.belum.length ?? 0} transaksi</Text>
                  <Text style={s.ringkasV}>{formatRupiah(detail?.totalSisa ?? 0)}</Text>
                </View>
                <Text style={s.grupLabel}>Belum dibayar <Text style={s.grupLabelSub}>(paling lama di atas)</Text></Text>
                <View style={s.grupBox}>
                  {detail && detail.belum.length ? detail.belum.map((r) => barisView(r, false))
                    : <Text style={s.kosong}>Tidak ada yang belum dibayar.</Text>}
                </View>
                {detail && detail.lunas.length ? (
                  <View style={s.lunasBox}>
                    <TouchableOpacity style={s.lunasHead} activeOpacity={0.7} onPress={() => setLunasBuka((v) => !v)}>
                      <Text style={s.lunasHeadT}>3 Lunas terbaru</Text>
                      <Text style={s.lunasHeadT}>{lunasBuka ? 'Tutup ▲' : 'Lihat ▼'}</Text>
                    </TouchableOpacity>
                    {lunasBuka ? detail.lunas.slice(0, 3).map((r) => barisView(r, true)) : null}
                  </View>
                ) : null}
              </ScrollView>
              <View style={s.kakiRow}>
                <TouchableOpacity style={s.btnNavy} activeOpacity={0.85}
                  onPress={() => { onTutup(); navigation.navigate('CetakBon', { kepada: pilih.nama }); }}>
                  <RiIcon name="printer-fill" size={15} color={theme.colors.white} /><Text style={s.btnNavyT}>Cetak Bon</Text>
                </TouchableOpacity>
                <View style={{ flex: 1 }} />
                <TouchableOpacity style={s.btnLight} activeOpacity={0.85} onPress={() => setPilih(null)}>
                  <Text style={s.btnLightT}>Kembali</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btnLight} activeOpacity={0.85} onPress={onTutup}>
                  <Text style={s.btnLightT}>Tutup</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  latar: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-start', paddingHorizontal: 14, paddingTop: 64 },
  panel: { backgroundColor: theme.colors.white, borderRadius: theme.radius.card, padding: 16, maxWidth: 560, width: '100%', alignSelf: 'center', ...theme.shadowCard },
  cariRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.colors.slate100, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  input: { flex: 1, fontSize: 14, color: theme.colors.navy, paddingVertical: 8 },
  x: { fontSize: 15, color: theme.colors.slate400, fontFamily: theme.font.sansBold, paddingHorizontal: 4 },
  hasilJudul: { fontSize: 11, fontFamily: theme.font.sansBold, letterSpacing: 0.8, color: theme.colors.slate500, marginTop: 12, marginBottom: 4, textTransform: 'uppercase' },
  hasilRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: theme.colors.slate100 },
  hasilNama: { fontSize: 14, fontFamily: theme.font.sansBold, color: theme.colors.navy },
  hasilInfo: { fontSize: 11, color: theme.colors.slate400, marginTop: 1 },
  lencana: { borderRadius: theme.radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  lencanaBiru: { backgroundColor: theme.colors.sky100 },
  lencanaAbu: { backgroundColor: theme.colors.slate100 },
  lencanaT: { fontSize: 11, fontFamily: theme.font.sansBold },
  kosong: { fontSize: 13, color: theme.colors.slate400, fontStyle: 'italic', paddingVertical: 12 },
  detailHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.slate200, paddingBottom: 10, marginBottom: 10 },
  detailNama: { fontSize: 19, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  detailSub: { fontSize: 12, color: theme.colors.slate500, marginTop: 3, lineHeight: 16 },
  ringkasBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.colors.rose50, borderWidth: 1, borderColor: theme.colors.cfecdd3, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 9 },
  ringkasT: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.rose800 },
  ringkasV: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.rose700, fontVariant: ['tabular-nums'] },
  grupLabel: { fontSize: 12, fontFamily: theme.font.sansSemi, color: theme.colors.slate600, marginTop: 12, marginBottom: 5 },
  grupLabelSub: { color: theme.colors.slate400 },
  grupBox: { borderWidth: 1, borderColor: theme.colors.slate100, borderRadius: 12, paddingHorizontal: 10 },
  baris: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.colors.slate50 },
  barisBarang: { fontSize: 13, fontFamily: theme.font.sansSemi, color: theme.colors.navy },
  barisInfo: { fontSize: 11, color: theme.colors.slate500, marginTop: 1 },
  barisSisa: { fontSize: 12, fontFamily: theme.font.sansBold, fontVariant: ['tabular-nums'] },
  bukaBtn: { backgroundColor: theme.colors.slate100, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  bukaBtnT: { fontSize: 12, fontFamily: theme.font.sansBold, color: theme.colors.slate700 },
  lunasBox: { borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: 12, marginTop: 12, paddingHorizontal: 10, paddingBottom: 4 },
  lunasHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  lunasHeadT: { fontSize: 13, fontFamily: theme.font.sansSemi, color: theme.colors.stone700 },
  kakiRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: theme.colors.slate100, paddingTop: 12 },
  btnNavy: { backgroundColor: theme.colors.navy, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  btnNavyT: { color: theme.colors.white, fontSize: 12, fontFamily: theme.font.sansBold },
  btnLight: { backgroundColor: theme.colors.slate100, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  btnLightT: { fontSize: 12, fontFamily: theme.font.sansBold, color: theme.colors.slate700 },
});
