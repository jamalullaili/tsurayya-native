import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { BonItem } from '../lib/types';
import { escapeHtml, formatAngka, formatRupiah, hariIniISO } from '../lib/format';
import { ScreenHeader, screenStyles } from '../components/common';
import { theme } from '../theme';

// Kop & kontak diambil persis dari konstanta USAHA + template #bon-cetak di index.html web.
export const USAHA = {
  nama: 'ATS-TSURAYYA',
  tagline: 'Supplier dan Distributor Hasil Bumi',
  blok: 'BLOK H NO.54',
  alamat1: 'Pasar Induk Sayur Mayur Kramat Jati',
  alamat2: 'Jakarta Timur',
  telp: '081285633799',
  rekening: '(BCA) 6825012501 • Rud Bati Kamaruddin',
  kontak: ['081217931081', '089525786091', '087810254999'],
};

export function bonHtml(kepada: string, tanggal: string, items: BonItem[]): string {
  const rows = items.map((r) => {
    const total = r.qty * r.harga;
    return `<tr><td>${escapeHtml(tanggal)}</td><td class="kiri">${escapeHtml(r.deskripsi)}</td><td>${formatAngka(r.qty)}</td><td class="kanan">${formatAngka(r.harga)}</td><td class="kanan">${formatAngka(total)}</td></tr>`;
  }).join('');
  const grand = items.reduce((a, r) => a + r.qty * r.harga, 0);
  // Ukuran A6 105x148mm seperti @page di bon-cetak-css web.
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: 105mm 148mm; margin: 0; }
    body { margin:0; font-family: Arial, sans-serif; color:#0b2f5b; }
    .bp { width:105mm; height:148mm; padding:6mm; box-sizing:border-box; display:flex; flex-direction:column; }
    .judul { font-family: 'Playfair Display', Georgia, serif; font-weight:900; font-size:19pt; text-align:center; margin:0; }
    .c { text-align:center; margin:0; font-size:9pt; font-weight:700; } .c2 { text-align:center; margin:0; font-size:8pt; font-weight:700; }
    .garis { height:1.1mm; background:#0b2f5b; margin:2mm 0; }
    .yth { font-size:9pt; font-weight:700; margin-bottom:1.5mm; }
    table { width:100%; border-collapse:collapse; font-size:9px; }
    th,td { border:0.25mm solid #555; padding:1mm; text-align:center; } th { background:#4a6a92; color:#fff; }
    td.kiri{text-align:left} td.kanan{text-align:right} tfoot td{font-weight:700}
    .foot { margin-top:auto; display:flex; justify-content:space-between; align-items:center; font-size:8pt; font-weight:700; }
  </style></head><body><div class="bp">
    <p class="judul">${USAHA.nama}</p>
    <p class="c">${USAHA.tagline}</p><p class="c">${USAHA.blok}</p>
    <p class="c2">${USAHA.alamat1}</p>
    <p class="c2">${USAHA.alamat2} | Tlp. ${USAHA.telp}</p>
    <p class="c2">${USAHA.rekening}</p>
    <div class="garis"></div>
    <div class="yth">Kepada Yth : ${escapeHtml(kepada || '-')}</div>
    <table><thead><tr><th>TGL</th><th>DESKRIPSI</th><th>QTY</th><th>HARGA</th><th>TOTAL HARGA</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="4" class="kanan">TOTAL</td><td class="kanan">${formatAngka(grand)}</td></tr></tfoot></table>
    <div class="foot"><div>☎ ${USAHA.kontak.join('<br>&nbsp;&nbsp; ')}</div><div style="text-align:center">Hormat Kami<br><br>Rudi</div></div>
  </div></body></html>`;
}

export default function BonScreen({ route }: any) {
  // Tab "Cetak Bon" membuka layar ini dalam mode cetak (initialParams mode:'cetak' di App.tsx),
  // sama seperti web yang memakai bon yang sama untuk view 'bon' dan 'cetak'.
  const modeCetak = route?.params?.mode === 'cetak';
  const [kepada, setKepada] = useState('');
  const [tanggal, setTanggal] = useState(hariIniISO());
  const [items, setItems] = useState<BonItem[]>([{ deskripsi: '', qty: 1, harga: 0 }]);
  const [busy, setBusy] = useState(false);
  const total = items.reduce((a, r) => a + (Number(r.qty) || 0) * (Number(r.harga) || 0), 0);

  const setItem = (i: number, patch: Partial<BonItem>) => setItems((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const cetak = async () => {
    if (!items.some((r) => r.deskripsi.trim())) { Alert.alert('Bon kosong', 'Isi minimal satu item dengan deskripsi.'); return; }
    setBusy(true);
    try {
      const { uri } = await Print.printToFileAsync({ html: bonHtml(kepada, tanggal, items.filter((r) => r.deskripsi.trim())) });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Bon ATS-TSURAYYA' });
      else await Print.printAsync({ html: bonHtml(kepada, tanggal, items) });
    } catch (e: any) { Alert.alert('Gagal membuat PDF', e?.message ?? 'Terjadi kesalahan'); }
    finally { setBusy(false); }
  };

  return (
    <ScrollView style={screenStyles.root} contentContainerStyle={screenStyles.list}>
      <ScreenHeader title={modeCetak ? 'Cetak Bon' : 'Bon'} />
      <Text style={screenStyles.title}>{modeCetak ? 'Cetak Bon' : 'Buat Bon'}</Text>
      <Text style={screenStyles.subtitle}>Bon pembelian langsung — hanya untuk dicetak/dikirim, tidak membuat tagihan (sama seperti web).</Text>
      <Text style={s.label}>Kepada Yth</Text>
      <TextInput style={s.input} value={kepada} onChangeText={setKepada} placeholder="Nama pembeli" placeholderTextColor={theme.colors.muted} />
      <Text style={s.label}>Tanggal (YYYY-MM-DD)</Text>
      <TextInput style={s.input} value={tanggal} onChangeText={setTanggal} placeholder="2024-01-05" placeholderTextColor={theme.colors.muted} />
      {items.map((r, i) => (
        <View key={i} style={s.itemBox}>
          <TextInput style={s.input} value={r.deskripsi} onChangeText={(t) => setItem(i, { deskripsi: t })} placeholder={`Deskripsi item ${i + 1}`} placeholderTextColor={theme.colors.muted} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput style={[s.input, { flex: 1 }]} value={String(r.qty)} keyboardType="numeric" onChangeText={(t) => setItem(i, { qty: Number(t) || 0 })} placeholder="Qty" />
            <TextInput style={[s.input, { flex: 2 }]} value={r.harga ? String(r.harga) : ''} keyboardType="numeric" onChangeText={(t) => setItem(i, { harga: Number(t) || 0 })} placeholder="Harga" placeholderTextColor={theme.colors.muted} />
          </View>
          <Text style={s.subtotal}>Subtotal: {formatRupiah(r.qty * r.harga)}</Text>
        </View>
      ))}
      <TouchableOpacity style={s.add} onPress={() => setItems((p) => [...p, { deskripsi: '', qty: 1, harga: 0 }])}><Text style={s.addText}>+ Tambah item</Text></TouchableOpacity>
      <Text style={s.total}>Total: {formatRupiah(total)}</Text>
      <TouchableOpacity style={[s.cta, busy && { opacity: 0.6 }]} disabled={busy} onPress={cetak}><Text style={s.ctaText}>{busy ? 'Membuat PDF…' : 'Cetak / Share PDF Bon (A6)'}</Text></TouchableOpacity>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.muted, marginTop: 10, marginBottom: 5, textTransform: 'uppercase' },
  // Input membulat + putih semi-transparan, konsisten gaya kaca semua menu.
  input: { backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', borderRadius: theme.radius.pill, paddingHorizontal: 16, paddingVertical: 10, color: theme.colors.text, marginBottom: 8 },
  itemBox: { backgroundColor: theme.colors.card, borderRadius: theme.radius.card, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', padding: 12, marginTop: 10, ...theme.shadow, shadowOpacity: 0.08 },
  subtotal: { fontSize: 13, fontWeight: '700', color: theme.colors.text },
  add: { marginTop: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)', backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: theme.radius.button, padding: 11, alignItems: 'center' },
  addText: { color: theme.colors.navy, fontWeight: '700' },
  total: { fontSize: 18, fontWeight: '800', color: theme.colors.text, marginVertical: 14 },
  cta: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.button, padding: 14, alignItems: 'center' },
  ctaText: { color: '#fff', fontWeight: '800' },
});
