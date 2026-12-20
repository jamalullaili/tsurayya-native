import React, { useMemo, useState } from 'react';
import { theme } from '../theme';
import { FaIcon } from './icons';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import type { BarangMasuk, PecahanNota, Pengirim, SetoranPengirim } from '../lib/types';
import { hitungUnitSetoran, kunciNama, type UnitSetoranInti } from '../lib/hitung';
import { formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import {
  Kerangka, Label, PemilihTanggal, Pilihan, formatKetik, idBaru, idLamaBaru,
  keAngka, lemparBilaGagal, pakaiSimpan,
} from './CrudPenjualan';

/**
 * Popup Bayar Setoran (menu Nota) — logika PERSIS web (modal kind
 * 'nota': bayarInfo/simpanBayar/bayarStatus/riwayatBayarModal), tampilan
 * mengikuti pola popup Bayar Penjualan agar seragam antar menu
 * (perintah Jamalul 9 Des 01:44–01:45: logika samakan web, tampilan
 * samakan menu lain).
 *
 * Aturan web yang dipertahankan:
 *  - Tagihan adalah UNIT per nama per hari (id unit = tanggalnya);
 *    daftar centang memuat unit yang belum lunas.
 *  - Simpan = SATU baris setoran_pengirim (bukan pecahan per unit):
 *    jumlah total, niat TU/Lunas, flag potongan, tanggal_tagihan =
 *    hari-hari terpilih (Lunas) / semua unit terbuka (TU).
 *  - Metode: pengirim biasa selalu 'Tf' (kolom metode disembunyikan,
 *    persis web); Centengan memilih Cash/Tf.
 *  - Potongan: selisih 0 < x < Rp50.000 hanya jadi Lunas bila kotak
 *    "Anggap lunas, selisih jadi potongan" dicentang (bayarStatus web).
 *  - Riwayat menampilkan pembayaran yang relevan dengan unit hari
 *    yang diketuk (relevan() web), dengan Edit/Hapus per baris.
 * Angka utama daftar centang = TOTAL tagihan unit itu, keterangan
 * "tertutup TU" / "sisa Rp X" di bawahnya — aturan tampilan aplikasi
 * yang ditetapkan Jamalul 9 Des 01:33 untuk daftar centang Bayar.
 */

export interface TargetBayarSetoran {
  nama: string;
  jenis: 'Pengirim' | 'Centengan';
  pengirimId: string;
  hariFokus: string;
}

export interface DataSetoran {
  pengirim: Pengirim[];
  barang: BarangMasuk[];
  setoran: SetoranPengirim[];
  pecahan: PecahanNota[];
}

interface ItemUnit {
  id: string; hari: string; sisa: number; total: number; status: 'TU' | 'Belum';
}

function buatItems(units: Map<string, UnitSetoranInti> | undefined): ItemUnit[] {
  if (!units) return [];
  const out: ItemUnit[] = [];
  for (const u of [...units.values()].sort((a, b) => a.hari.localeCompare(b.hari))) {
    if (u.lunas) continue;
    const sisa = Math.max(0, u.total - u.alloc - u.potongan);
    if (sisa <= 0 && u.alloc <= 0 && !u.aktif) continue;
    // Status persis bayarInfo web: (u.aktif || u.alloc > 0) ? TU : Belum.
    out.push({ id: u.hari, hari: u.hari, sisa, total: u.total, status: u.aktif || u.alloc > 0 ? 'TU' : 'Belum' });
  }
  return out;
}

interface StatusSetoran { teks: string; ok: boolean; bisaPotongan: boolean; selisih: number; lunas: boolean }

/** bayarStatus() web untuk setoran (aturan potongan < Rp50.000 web). */
export function statusSetoran(jenis: string, j: number, target: number, adaPilihan: boolean, potonganFlag: boolean): StatusSetoran {
  if (jenis !== 'Lunas') {
    if (j <= 0) return { teks: '-', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    if (target <= 0) return { teks: 'Tidak ada tagihan', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih: 0, lunas: false };
    return { teks: 'KU', ok: true, bisaPotongan: false, selisih: 0, lunas: false };
  }
  const selisih = target - j;
  if (!adaPilihan) return { teks: 'Pilih transaksi', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (target === 0 && j === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0, lunas: true };
  if (j <= 0) return { teks: '-', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (j > target) return { teks: 'Melebihi sisa', ok: false, bisaPotongan: false, selisih, lunas: false };
  if (selisih === 0) return { teks: 'Lunas', ok: true, bisaPotongan: false, selisih: 0, lunas: true };
  if (selisih < 50000) {
    return { teks: potonganFlag ? 'Lunas' : 'Kurang ' + formatRupiah(selisih), ok: potonganFlag, bisaPotongan: true, selisih, lunas: potonganFlag };
  }
  return { teks: 'Kurang ' + formatRupiah(selisih), ok: false, bisaPotongan: false, selisih, lunas: false };
}

export function PopupBayarSetoran({ target, data, onClose, onSaved, onBerubah }: {
  target: TargetBayarSetoran; data: DataSetoran;
  onClose: () => void; onSaved: () => void; onBerubah: () => void;
}) {
  const k = kunciNama(target.nama);
  const namaDariId = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of data.pengirim) m.set(p.id, kunciNama(p.nama));
    return m;
  }, [data.pengirim]);

  const [editId, setEditId] = useState<string | null>(null);
  const [jenis, setJenis] = useState('Lunas');
  const [tgl, setTgl] = useState(hariIniISO());
  const [jumlah, setJumlah] = useState('');
  const [metode, setMetode] = useState('Cash');
  const [potonganFlag, setPotonganFlag] = useState(false);
  // Centang awal (web openBayar): unit tertutup TU (sisa 0) tercentang.
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(
    buatItems(hitungUnitSetoran(data.pengirim, data.barang, data.setoran, data.pecahan).unitByNama.get(k))
      .filter((i) => i.sisa <= 0).map((i) => i.id),
  ));
  const { sibuk, jalankan, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, 'setoran_pengirim');

  const hasilPenuh = useMemo(
    () => hitungUnitSetoran(data.pengirim, data.barang, data.setoran, data.pecahan),
    [data.pengirim, data.barang, data.setoran, data.pecahan],
  );
  const hasil = useMemo(
    () => (editId
      ? hitungUnitSetoran(data.pengirim, data.barang, data.setoran.filter((s) => s.id !== editId), data.pecahan)
      : hasilPenuh),
    [data.pengirim, data.barang, data.setoran, data.pecahan, editId, hasilPenuh],
  );
  const items = useMemo(() => buatItems(hasil.unitByNama.get(k)), [hasil, k]);

  const j = keAngka(jumlah);
  const terpilih = items.filter((i) => pilih.has(i.id));
  const targetJumlah = jenis === 'Lunas'
    ? terpilih.reduce((a, i) => a + i.sisa, 0)
    : items.reduce((a, i) => a + i.sisa, 0);
  const st = statusSetoran(jenis, j, targetJumlah, terpilih.length > 0, potonganFlag);

  // Riwayat pembayaran relevan dengan unit hari fokus (relevan() web).
  const riwayat = useMemo(() => {
    const u = hasilPenuh.unitByNama.get(k)?.get(target.hariFokus);
    if (!u) return [];
    const pays = hasilPenuh.paysByNama.get(k) ?? [];
    return data.setoran
      .filter((s) => namaDariId.get(s.pengirim_id ?? '') === k)
      .filter((s) => {
        if (s.niat === 'Lunas') return u.lunasPayId === s.id;
        if (u.rincian.some((r) => r.payId === s.id)) return true;
        if (u.lunas && u.siklusNo != null) {
          const info = pays.find((p) => p.id === s.id);
          return !!info?.siklusNos.includes(u.siklusNo);
        }
        return false;
      })
      .sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || '') || (Number(b.id_lama) || 0) - (Number(a.id_lama) || 0));
  }, [data.setoran, hasilPenuh, k, target.hariFokus, namaDariId]);

  const gantiJenis = (v: string) => {
    setJenis(v);
    if (v === 'Lunas') {
      setPilih((p) => {
        const n = new Set(p);
        items.filter((i) => i.sisa <= 0).forEach((i) => n.add(i.id));
        return n;
      });
    }
  };
  const togglePilih = (id: string) => setPilih((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const resetForm = () => {
    setEditId(null);
    setJenis('Lunas'); setTgl(hariIniISO()); setJumlah('');
    setMetode('Cash'); setPotonganFlag(false);
    setPilih(new Set(buatItems(hasilPenuh.unitByNama.get(k)).filter((i) => i.sisa <= 0).map((i) => i.id)));
  };

  const masukEdit = (row: SetoranPengirim) => {
    const tanpa = hitungUnitSetoran(data.pengirim, data.barang, data.setoran.filter((s) => s.id !== row.id), data.pecahan);
    const itemsEdit = buatItems(tanpa.unitByNama.get(k));
    setEditId(row.id);
    setJenis(row.niat === 'Lunas' ? 'Lunas' : 'TU');
    setTgl(row.tanggal || hariIniISO());
    setJumlah(formatAngka(Number(row.jumlah) || 0));
    setMetode(row.metode === 'Cash' ? 'Cash' : 'Tf');
    setPotonganFlag(!!row.potongan);
    setPilih(row.niat === 'Lunas'
      ? new Set((row.tanggal_tagihan ?? []).filter((h) => itemsEdit.some((i) => i.id === h)))
      : new Set());
  };

  const simpan = jalankan(async () => {
    if (!st.ok) return;
    const pakai = jenis === 'Lunas' ? terpilih : items;
    const tt = pakai.map((i) => i.id);
    const baris = {
      id: idBaru(), id_lama: idLamaBaru(), pengirim_id: target.pengirimId,
      hari: tt[0] ?? tgl, tanggal: tgl, jumlah: j,
      metode: target.jenis === 'Centengan' ? metode : 'Tf',
      niat: jenis, potongan: jenis === 'Lunas' && st.lunas && st.selisih > 0,
      tanggal_tagihan: tt.length ? tt : [tgl], dihapus: false,
    };
    // Tulis baris baru dulu, hapus baris lama sesudahnya (pelajaran
    // insiden Lipi: kegagalan di tengah tidak mengotori data).
    await lemparBilaGagal(supabase.from('setoran_pengirim').insert(baris));
    if (editId) {
      await lemparBilaGagal(supabase.from('setoran_pengirim').update({ dihapus: true }).eq('id', editId));
    }
  });

  const hapusBaris = (row: SetoranPengirim) => konfirmasiHapus(
    `Hapus pembayaran ${formatRupiah(Number(row.jumlah) || 0)} (${row.niat === 'Lunas' ? 'Lunas' : 'KU'})? Tagihannya akan terbuka lagi.`,
    async () => {
      await lemparBilaGagal(supabase.from('setoran_pengirim').update({ dihapus: true }).eq('id', row.id));
    },
  );

  const editRow = editId ? data.setoran.find((s) => s.id === editId) : undefined;

  // Kunci keras akun hanya-lihat: popup bayar setoran tidak tampil.
  const { bacaSaja } = useAuth();
  if (bacaSaja) return null;

  return (
    <Kerangka
      judul={editId ? `Edit pembayaran - ${target.nama}` : `Pembayaran - ${target.nama}`}
      onClose={onClose} onSimpan={simpan} simpanDisabled={!st.ok} sibuk={sibuk}
      onBatalEdit={editId ? resetForm : undefined}
      onHapus={editRow ? () => hapusBaris(editRow) : undefined}
    >
      <View style={s.ringkasanBox}>
        <View style={s.ringkasanSel}>
          <Text style={s.ringkasanLabel}>{jenis === 'TU' ? 'Total belum bayar' : 'Sisa dipilih'}</Text>
          <Text style={s.ringkasanVal}>{formatRupiah(targetJumlah)}</Text>
        </View>
        <View style={[s.ringkasanSel, s.ringkasanSelGaris]}>
          <Text style={s.ringkasanLabel}>Jumlah bayar</Text>
          <Text style={s.ringkasanVal}>{formatRupiah(j)}</Text>
        </View>
        <View style={[s.ringkasanSel, s.ringkasanSelGaris]}>
          <Text style={s.ringkasanLabel}>Status</Text>
          <Text style={[s.ringkasanVal, { color: st.ok ? theme.colors.emerald700 : theme.colors.rose700 }]}>{st.teks}</Text>
        </View>
      </View>

      {jenis === 'Lunas' ? (
        <View style={s.cekKartu}>
          <View style={s.cekKepala}>
            <Text style={s.cekJudul}>Pilih tagihan yang dilunasi</Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <TouchableOpacity onPress={() => setPilih(new Set(items.map((i) => i.id)))} activeOpacity={0.7}><Text style={s.cekLink}>Semua</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setPilih(new Set())} activeOpacity={0.7}><Text style={s.cekLink}>Reset</Text></TouchableOpacity>
            </View>
          </View>
          {items.length === 0 ? <Text style={s.cekKosong}>Tidak ada yang belum dibayar.</Text> : items.map((it, idx) => {
            const on = pilih.has(it.id);
            return (
              <View key={it.id} style={idx > 0 ? s.cekBarisGaris : null}>
                <TouchableOpacity style={s.cekBaris} activeOpacity={0.7} onPress={() => togglePilih(it.id)}>
                  <View style={[s.cekKotak, on ? s.cekKotakOn : null]}>{on ? <Text style={s.cekCentang}>✓</Text> : null}</View>
                  <Text style={s.cekLabel}>{formatTanggal(it.hari)}</Text>
                  <View style={[s.lencana, it.status === 'TU' ? s.lencanaTU : s.lencanaBelum]}>
                    <Text style={[s.lencanaTeks, { color: it.status === 'TU' ? theme.colors.orange800 : theme.colors.rose800 }]}>{it.status === 'TU' ? 'KU' : it.status}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={s.cekTotal}>{formatRupiah(it.total)}</Text>
                    {it.sisa <= 0 && it.status === 'TU' ? (
                      <Text style={s.cekTertutup}>tertutup KU</Text>
                    ) : it.status === 'TU' && it.sisa < it.total ? (
                      <Text style={s.cekTertutup}>sisa {formatRupiah(it.sisa)}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={s.duaKolom}>
        <View style={{ flex: 1 }}>
          <Label teks="Tanggal bayar" />
          <PemilihTanggal nilai={tgl} onUbah={setTgl} kecil />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Label teks="Jumlah (Rp)" />
            <TouchableOpacity onPress={() => setJumlah(formatAngka(targetJumlah))} activeOpacity={0.7}>
              <Text style={s.isiSisa}>Isi sisa</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={s.input} value={jumlah} placeholder="Rp 0" placeholderTextColor={theme.colors.slate400}
            keyboardType="number-pad" onChangeText={(v) => setJumlah(formatKetik(v))}
            returnKeyType="done" onSubmitEditing={() => { if (st.ok) simpan(); }}
          />
        </View>
      </View>

      <View style={s.duaKolom}>
        {target.jenis === 'Centengan' ? (
          <View style={{ flex: 1 }}>
            <Label teks="Metode" />
            <Pilihan opsi={[{ nilai: 'Cash', label: 'Cash' }, { nilai: 'Tf', label: 'Tf' }]} nilai={metode} onPilih={setMetode} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Label teks="Status" />
          <Pilihan opsi={[{ nilai: 'TU', label: 'KU' }, { nilai: 'Lunas', label: 'Lunas' }]} nilai={jenis} onPilih={gantiJenis} />
        </View>
      </View>

      {st.bisaPotongan ? (
        <TouchableOpacity style={s.potonganBox} activeOpacity={0.8} onPress={() => setPotonganFlag((v) => !v)}>
          <View style={[s.cekKotak, potonganFlag ? s.cekKotakOn : null]}>{potonganFlag ? <Text style={s.cekCentang}>✓</Text> : null}</View>
          <Text style={s.potonganBoxTeks}>Anggap lunas, selisih <Text style={{ fontFamily: theme.font.sansBlack }}>{formatRupiah(st.selisih)}</Text> jadi potongan</Text>
        </TouchableOpacity>
      ) : null}

      {riwayat.length > 0 ? (
        <View style={s.riwayatKartu}>
          <Text style={s.cekJudul}>Riwayat pembayaran</Text>
          {riwayat.map((r, idx) => (
            <View key={r.id} style={[s.riwayatBaris, idx === 0 ? { borderTopWidth: 0 } : null]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.riwayatJumlah}>
                  {formatRupiah(Number(r.jumlah) || 0)}
                  {editId === r.id ? <Text style={{ color: theme.colors.amber700, fontSize: 12 }}> · sedang diedit</Text> : null}
                </Text>
                <Text style={s.riwayatSub}>
                  {r.niat === 'Lunas' ? 'Lunas' : 'KU'} · {formatTanggal(r.tanggal)}
                  {target.jenis === 'Centengan' ? ` · ${r.metode === 'Cash' ? 'Cash' : 'Tf'}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={s.riwayatBtn} activeOpacity={0.8} onPress={() => masukEdit(r)}>
                <FaIcon name="pen" size={12} color={theme.colors.navy} />
              </TouchableOpacity>
              <TouchableOpacity style={s.riwayatBtnHapus} activeOpacity={0.8} onPress={() => hapusBaris(r)}>
                <FaIcon name="trash" size={12} color={theme.colors.rose600} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}
    </Kerangka>
  );
}

const s = StyleSheet.create({
  input: { backgroundColor: theme.colors.slate100, borderRadius: theme.radius.input, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: theme.colors.slate900 },
  duaKolom: { flexDirection: 'row', gap: 10, marginTop: 14 },
  isiSisa: { fontSize: 12, fontFamily: theme.font.sansBlack, color: theme.colors.indigo700, textDecorationLine: 'underline', marginBottom: 6 },
  ringkasanBox: { flexDirection: 'row', backgroundColor: theme.colors.slate50, borderRadius: 16, paddingVertical: 12, marginTop: 6 },
  ringkasanSel: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  ringkasanSelGaris: { borderLeftWidth: 1, borderLeftColor: 'rgba(11,47,91,0.10)' },
  ringkasanLabel: { fontSize: 10, fontFamily: theme.font.sansBold, letterSpacing: 0.5, textTransform: 'uppercase', color: theme.colors.slate500, textAlign: 'center' },
  ringkasanVal: { fontSize: 16, fontFamily: theme.font.sansBlack, color: theme.colors.slate900, marginTop: 4, textAlign: 'center' },
  cekKartu: { borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: 16, padding: 14, marginTop: 14 },
  cekKepala: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cekJudul: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.slate700 },
  cekLink: { fontSize: 13, fontFamily: theme.font.sansBold, color: theme.colors.indigo700, textDecorationLine: 'underline' },
  cekKosong: { fontSize: 13, color: theme.colors.ca8a29e, fontStyle: 'italic', textAlign: 'center', paddingVertical: 8 },
  cekBaris: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  cekBarisGaris: { borderTopWidth: 1, borderTopColor: theme.colors.slate100 },
  cekKotak: { width: 21, height: 21, borderRadius: 6, borderWidth: 1.5, borderColor: theme.colors.slate300, backgroundColor: theme.colors.white, alignItems: 'center', justifyContent: 'center' },
  cekKotakOn: { backgroundColor: theme.colors.navy, borderColor: theme.colors.navy },
  cekCentang: { color: theme.colors.white, fontSize: 12, fontFamily: theme.font.sansBlack },
  cekLabel: { flex: 1, fontSize: 14, color: theme.colors.slate900 },
  cekTotal: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.slate700 },
  cekTertutup: { fontSize: 10, fontFamily: theme.font.sansBold, color: theme.colors.orange800, marginTop: 1 },
  lencana: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radius.pill },
  lencanaTU: { backgroundColor: theme.colors.orange100 },
  lencanaBelum: { backgroundColor: theme.colors.rose100 },
  lencanaTeks: { fontSize: 11, fontFamily: theme.font.sansBlack },
  potonganBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.colors.amber50, borderWidth: 1, borderColor: theme.colors.amber200, borderRadius: theme.radius.input, padding: 11, marginTop: 12 },
  potonganBoxTeks: { flex: 1, fontSize: 13, color: theme.colors.amber800 },
  riwayatKartu: { borderWidth: 1, borderColor: theme.colors.slate200, borderRadius: 16, padding: 14, marginTop: 14 },
  riwayatBaris: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: 1, borderTopColor: theme.colors.slate100, borderRadius: 8, paddingHorizontal: 4 },
  riwayatJumlah: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.slate900 },
  riwayatSub: { fontSize: 11, color: theme.colors.slate500, marginTop: 1 },
  riwayatAksi: { fontSize: 14, fontFamily: theme.font.sansBlack, color: theme.colors.navy },
  riwayatBtn: { backgroundColor: theme.colors.biruLembut, borderRadius: theme.radius.pill, paddingHorizontal: 14, paddingVertical: 7 },
  riwayatBtnHapus: { backgroundColor: theme.colors.rose50, borderRadius: theme.radius.pill, paddingHorizontal: 14, paddingVertical: 7 },
});
