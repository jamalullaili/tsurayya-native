import { useEffect, useMemo, useRef, useState } from 'react';
import { FaIcon, RiIcon } from './icons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ambilTabel, pakaiVersiData } from '../lib/supabase';
import { buatAlokasi, isLapak, kunciGrup, kunciNama, namaInduk, totalDiluar, type HasilAlokasi } from '../lib/hitung';
import { formatRupiah, formatTanggal } from '../lib/format';
import type { BarangMasuk, Diluar, Pembayaran, TransaksiPengecer } from '../lib/types';
import { theme } from '../theme';

interface Hasil {
  type: 'Pengecer' | 'Diluar';
  nama: string; // nama induk bon (bos) / Kontanan
  info: string;
  kunci: string; // kunciGrup nama induk
  kunciCari: string[]; // semua ejaan yang boleh dicari (nama penuh + induk)
  kontananId?: string; // Kontanan berdiri sendiri per transaksi
}
interface BarisPopup {
  tipe: 'Pengecer' | 'Diluar'; kat: 'Pengecer' | 'Diluar'; id: string;
  hari: string; barang: string; total: number; sisa: number;
}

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
  const [pembayaran, setPembayaran] = useState<Pembayaran[]>([]);
  const [statusMuat, setStatusMuat] = useState<'memuat' | 'siap' | 'gagal'>('memuat');
  const [galatMuat, setGalatMuat] = useState('');
  const [muatNonce, setMuatNonce] = useState(0);

  const versiData = pakaiVersiData();
  const refsRef = useRef<unknown[] | null>(null);
  const urutanMuatRef = useRef(0);
  useEffect(() => {
    if (buka) { setQuery(''); setPilih(null); setLunasBuka(false); }
  }, [buka]);
  useEffect(() => {
    if (!buka) return;
    const urutan = ++urutanMuatRef.current;
    if (!refsRef.current) setStatusMuat('memuat');
    (async () => {
      try {
        const [t, d, b, p] = await Promise.all([
          ambilTabel<TransaksiPengecer>('transaksi_pengecer', 3000),
          ambilTabel<Diluar>('diluar', 1000),
          ambilTabel<BarangMasuk>('barang_masuk', 1000),
          ambilTabel<Pembayaran>('pembayaran', 3000),
        ]);
        if (urutan !== urutanMuatRef.current) return;
        setStatusMuat('siap'); setGalatMuat('');
        // Tabel sama persis dengan bukaan sebelumnya: jangan hitung
        // alokasi + render ulang, tombol Cari langsung terasa ringan.
        const refs = [t, d, b, p];
        if (refsRef.current && refs.every((r, i) => refsRef.current![i] === r)) return;
        refsRef.current = refs;
        setTrx(t); setDiluar(d); setBarang(b); setPembayaran(p);
      } catch (e: any) {
        if (urutan !== urutanMuatRef.current) return;
        // Gagal muat ditampilkan apa adanya, bukan hasil kosong palsu.
        setStatusMuat('gagal');
        setGalatMuat(e?.message ?? 'Gagal memuat data pencarian.');
      }
    })();
  }, [buka, versiData, muatNonce]);

  // Indeks nama unik dihitung sekali per data, bukan tiap ketikan:
  // dulu tiap huruf memindai seluruh transaksi sambil menormalkan
  // nama satu-satu, itu yang membuat ketik di pencarian berat.
  const daftarNama = useMemo(() => {
    // Satu entri per BON: "Klowor (Hj. Nani)" + "Tibi (Hj. Nani)" +
    // "Hj. Nani" sendiri menyatu ke induknya, sama seperti Bon/Cetak
    // Bon. Kontanan pengecualian: bukan satu orang, tiap transaksi
    // entri sendiri-sendiri.
    const map = new Map<string, Hasil & { namaPenuh: Set<string>; adaPengecer: boolean; adaDiluar: boolean }>();
    const namaBarang = new Map(barang.map((b) => [b.id, b.nama || '-']));
    const hariBarang = new Map(barang.map((b) => [b.id, b.hari]));
    const tambah = (namaMentah: string, kat: 'Pengecer' | 'Diluar', id: string, ketKontanan: string) => {
      const nama = (namaMentah || '').trim();
      if (!nama) return;
      if (kunciNama(nama) === 'kontanan') {
        map.set(`kontanan:${kat}:${id}`, {
          type: kat, nama, info: ketKontanan, kunci: 'kontanan',
          kunciCari: ['kontanan'], kontananId: id,
          namaPenuh: new Set([nama]), adaPengecer: kat === 'Pengecer', adaDiluar: kat === 'Diluar',
        });
        return;
      }
      const kunci = kunciGrup(nama);
      if (!kunci) return;
      let e = map.get(kunci);
      if (!e) {
        e = {
          type: kat, nama: namaInduk(nama), info: '', kunci, kunciCari: [],
          namaPenuh: new Set(), adaPengecer: false, adaDiluar: false,
        };
        map.set(kunci, e);
      }
      e.namaPenuh.add(nama);
      if (kat === 'Pengecer') e.adaPengecer = true; else e.adaDiluar = true;
      e.type = e.adaPengecer ? 'Pengecer' : 'Diluar';
      for (const k of [kunciNama(nama), kunci]) {
        if (k && !e.kunciCari.includes(k)) e.kunciCari.push(k);
      }
    };
    for (const t of trx) {
      if (isLapak(t)) continue;
      const hari = String(hariBarang.get(String(t.barang_masuk_id)) || t.hari || '');
      tambah(t.pengecer || '', 'Pengecer', t.id,
        `${formatTanggal(hari)} · ${namaBarang.get(String(t.barang_masuk_id)) || '-'} · total ${formatRupiah(Number(t.total) || 0)}`);
    }
    for (const d of diluar) {
      const barangDiluar = (d.items || []).map((i) => i.nama).filter(Boolean).join(', ') || '-';
      tambah(d.nama || '', 'Diluar', d.id,
        `${formatTanggal(String(d.hari || ''))} · ${barangDiluar} · total ${formatRupiah(totalDiluar(d))}`);
    }
    return [...map.values()].map((e) => ({
      ...e,
      info: e.kontananId ? e.info
        : [...e.namaPenuh].filter((n) => kunciNama(n) !== e.kunci).join(' · ')
          || (e.adaPengecer && e.adaDiluar ? 'Transaksi harian · Catatan Diluar'
            : e.adaPengecer ? 'Transaksi harian' : 'Catatan Diluar'),
    }));
  }, [trx, diluar, barang]);

  const hasil: Hasil[] = useMemo(() => {
    // Kunci nama sama seperti menu lain: beda titik/spasi/kapital
    // tidak memunculkan nama dobel dan tetap ketemu saat dicari.
    const q = kunciNama(query);
    if (!q) return [];
    // Yang persis sama di atas, lalu yang diawali ketikan, baru yang
    // sekadar mengandung — nama identik tidak tenggelam di bawah
    // nama mirip lain.
    const skor = (h: Hasil) => (h.kunciCari.some((k) => k === q) ? 0
      : h.kunciCari.some((k) => k.startsWith(q)) ? 1 : 2);
    return daftarNama
      .filter((h) => h.kunciCari.some((k) => k.includes(q)))
      .sort((a, b) => skor(a) - skor(b) || a.nama.localeCompare(b.nama, 'id'))
      .slice(0, 8);
  }, [query, daftarNama]);

  // Alokasi penuh seluruh riwayat baru dihitung saat nama dipilih:
  // membuka panel dan mengetik tidak membayar hitungan itu.
  const alok = useMemo<HasilAlokasi | null>(
    () => (pilih ? buatAlokasi(pembayaran, trx, diluar) : null),
    [pilih, pembayaran, trx, diluar],
  );

  const detail = useMemo(() => {
    if (!pilih || !alok) return null;
    const namaBarang = new Map(barang.map((b) => [b.id, b.nama || '-']));
    const hariBarang = new Map(barang.map((b) => [b.id, b.hari]));
    const rows: BarisPopup[] = [];
    const sisaDari = (kat: 'Pengecer' | 'Diluar', id: string, total: number) => {
      const a = (kat === 'Pengecer' ? alok.trx : alok.diluar).get(id);
      return a ? Math.max(0, total - a.jumlah - a.potongan) : total;
    };
    for (const t of trx) {
      if (isLapak(t)) continue;
      // Kontanan hanya transaksi itu; selainnya seluruh bon induk
      // (anak buah Nama (Bos) + bosnya sendiri).
      if (pilih.kontananId ? t.id !== pilih.kontananId : kunciGrup(t.pengecer) !== pilih.kunci) continue;
      const total = Number(t.total) || 0;
      rows.push({
        // Tanggal barang, bukan tanggal ambil: tombol Buka lompat ke
        // Penjualan tempat transaksi itu tampil di bawah barangnya.
        tipe: 'Pengecer', kat: 'Pengecer', id: t.id,
        hari: String(hariBarang.get(String(t.barang_masuk_id)) || t.hari || ''),
        barang: (kunciNama(t.pengecer) !== pilih.kunci && !pilih.kontananId
          ? `${(t.pengecer || '').trim()} · ` : '') + (namaBarang.get(String(t.barang_masuk_id)) || '-'),
        total, sisa: sisaDari('Pengecer', t.id, total),
      });
    }
    for (const d of diluar) {
      if (pilih.kontananId ? d.id !== pilih.kontananId : kunciGrup(d.nama) !== pilih.kunci) continue;
      const total = totalDiluar(d);
      rows.push({
        tipe: 'Diluar', kat: 'Diluar', id: d.id, hari: String(d.hari || ''),
        barang: (kunciNama(d.nama) !== pilih.kunci && !pilih.kontananId
          ? `${(d.nama || '').trim()} · ` : '')
          + ((d.items || []).map((i) => i.nama).filter(Boolean).join(', ') || '-'),
        total, sisa: sisaDari('Diluar', d.id, total),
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
      <Text style={[s.barisSisa, { color: lunas ? '#047857' : '#be123c' }]}>{lunas ? 'Lunas' : `Sisa ${formatRupiah(r.sisa)}`}</Text>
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
                <FaIcon name="cari" size={14} color="#64748b" />
                <TextInput style={s.input} value={query} onChangeText={setQuery} autoFocus
                  placeholder="Cari pengecer, centengan..." placeholderTextColor="#94a3b8" />
                {query ? (
                  <TouchableOpacity onPress={() => setQuery('')} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
                ) : null}
                <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
              </View>
              {query.trim() ? <Text style={s.hasilJudul}>Hasil Pencarian</Text> : null}
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 380 }}>
                {hasil.map((h) => (
                  <TouchableOpacity key={h.kontananId ?? h.kunci} style={s.hasilRow} activeOpacity={0.7}
                    onPress={() => { setPilih(h); setLunasBuka(false); }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.hasilNama} numberOfLines={1}>{h.nama}</Text>
                      <Text style={s.hasilInfo}>{h.info}</Text>
                    </View>
                    <View style={[s.lencana, h.type === 'Pengecer' ? s.lencanaBiru : s.lencanaAbu]}>
                      <Text style={[s.lencanaT, { color: h.type === 'Pengecer' ? '#0369a1' : '#44403c' }]}>{h.type}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
                {statusMuat === 'memuat' ? <Text style={s.kosong}>Memuat data…</Text> : null}
                {statusMuat === 'gagal' ? (
                  <View>
                    <Text style={[s.kosong, { color: '#be123c' }]}>Gagal memuat data pencarian. {galatMuat}</Text>
                    <TouchableOpacity style={s.bukaBtn} activeOpacity={0.8} onPress={() => setMuatNonce((n) => n + 1)}>
                      <Text style={s.bukaBtnT}>Coba lagi</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {statusMuat === 'siap' && query.trim() && !hasil.length ? <Text style={s.kosong}>Tidak ada nama yang cocok.</Text> : null}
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
                      <Text style={[s.lencanaT, { color: pilih.type === 'Pengecer' ? '#0369a1' : '#44403c' }]}>{pilih.type}</Text>
                    </View>
                  </View>
                  <Text style={s.detailSub}>Transaksi yang belum dibayar, dan 3 transaksi lunas terakhir. Ketuk Buka untuk langsung ke tanggalnya.</Text>
                </View>
                <TouchableOpacity onPress={onTutup} activeOpacity={0.7}><Text style={s.x}>✕</Text></TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 430 }} showsVerticalScrollIndicator={false}>
                {!detail ? (
                  <Text style={s.kosong}>{statusMuat === 'gagal' ? `Gagal memuat data. ${galatMuat}` : 'Memuat data…'}</Text>
                ) : (<>
                <View style={s.ringkasBar}>
                  <Text style={s.ringkasT}>Belum dibayar · {detail?.belum.length ?? 0} transaksi</Text>
                  <Text style={s.ringkasV}>{formatRupiah(detail?.totalSisa ?? 0)}</Text>
                </View>
                <Text style={s.grupLabel}>Belum dibayar <Text style={s.grupLabelSub}>(paling lama di atas)</Text></Text>
                <View style={s.grupBox}>
                  {detail && detail.belum.length ? detail.belum.map((r) => barisView(r, false))
                    : <Text style={s.kosong}>Tidak ada yang belum dibayar.</Text>}
                </View>
                {detail.lunas.length ? (
                  <View style={s.lunasBox}>
                    <TouchableOpacity style={s.lunasHead} activeOpacity={0.7} onPress={() => setLunasBuka((v) => !v)}>
                      <Text style={s.lunasHeadT}>3 Lunas terbaru</Text>
                      <Text style={s.lunasHeadT}>{lunasBuka ? 'Tutup ▲' : 'Lihat ▼'}</Text>
                    </TouchableOpacity>
                    {lunasBuka ? detail.lunas.slice(0, 3).map((r) => barisView(r, true)) : null}
                  </View>
                ) : null}
                </>)}
              </ScrollView>
              <View style={s.kakiRow}>
                <TouchableOpacity style={s.btnNavy} activeOpacity={0.85}
                  onPress={() => { onTutup(); navigation.navigate('CetakBon', { kepada: pilih.nama, entriId: pilih.kontananId, nonce: Date.now() }); }}>
                  <RiIcon name="printer-fill" size={15} color="#ffffff" /><Text style={s.btnNavyT}>Cetak Bon</Text>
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
  panel: { backgroundColor: '#fff', borderRadius: theme.radius.glass, padding: 16, maxWidth: 560, width: '100%', alignSelf: 'center', ...theme.shadowCard },
  cariRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f1f5f9', borderRadius: theme.radius.control, paddingHorizontal: 12, paddingVertical: 4 },
  input: { flex: 1, fontSize: 13.5, color: theme.colors.navy, paddingVertical: 8 },
  x: { fontSize: 15, color: '#94a3b8', fontWeight: '700', paddingHorizontal: 4 },
  hasilJudul: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.8, color: '#64748b', marginTop: 12, marginBottom: 4, textTransform: 'uppercase' },
  hasilRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  hasilNama: { fontSize: 13.5, fontWeight: '700', color: theme.colors.navy },
  hasilInfo: { fontSize: 10.5, color: '#94a3b8', marginTop: 1 },
  lencana: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  lencanaBiru: { backgroundColor: '#e0f2fe' },
  lencanaAbu: { backgroundColor: '#f5f5f4' },
  lencanaT: { fontSize: 10.5, fontWeight: '700' },
  kosong: { fontSize: 12.5, color: '#94a3b8', fontStyle: 'italic', paddingVertical: 12 },
  detailHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderBottomWidth: 1, borderBottomColor: '#e7e5e4', paddingBottom: 10, marginBottom: 10 },
  detailNama: { fontSize: 19, fontWeight: '800', color: theme.colors.navy },
  detailSub: { fontSize: 11.5, color: '#64748b', marginTop: 3, lineHeight: 16 },
  ringkasBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#fff1f2', borderWidth: 1, borderColor: '#fecdd3', borderRadius: theme.radius.control, paddingHorizontal: 13, paddingVertical: 9 },
  ringkasT: { fontSize: 12, fontWeight: '600', color: '#9f1239' },
  ringkasV: { fontSize: 14, fontWeight: '800', color: '#be123c', fontVariant: ['tabular-nums'] },
  grupLabel: { fontSize: 12, fontWeight: '600', color: '#475569', marginTop: 12, marginBottom: 5 },
  grupLabelSub: { fontWeight: '400', color: '#94a3b8' },
  grupBox: { borderWidth: 1, borderColor: '#f1f5f9', borderRadius: theme.radius.inner, paddingHorizontal: 10 },
  baris: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f8fafc' },
  barisBarang: { fontSize: 13, fontWeight: '600', color: theme.colors.navy },
  barisInfo: { fontSize: 10.5, color: '#64748b', marginTop: 1 },
  barisSisa: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bukaBtn: { backgroundColor: '#f1f5f9', borderRadius: theme.radius.xs, paddingHorizontal: 10, paddingVertical: 5 },
  bukaBtnT: { fontSize: 11.5, fontWeight: '700', color: '#334155' },
  lunasBox: { borderWidth: 1, borderColor: '#e7e5e4', borderRadius: theme.radius.inner, marginTop: 12, paddingHorizontal: 10, paddingBottom: 4 },
  lunasHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  lunasHeadT: { fontSize: 13, fontWeight: '600', color: '#44403c' },
  kakiRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 12 },
  btnNavy: { backgroundColor: theme.colors.navy, borderRadius: theme.radius.buttonSm, paddingHorizontal: 13, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  btnNavyT: { color: '#fff', fontSize: 12, fontWeight: '700' },
  btnLight: { backgroundColor: '#f1f5f9', borderRadius: theme.radius.buttonSm, paddingHorizontal: 14, paddingVertical: 8 },
  btnLightT: { fontSize: 12, fontWeight: '700', color: '#334155' },
});
