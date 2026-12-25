import { useEffect, useMemo, useRef, useState } from 'react';
import { theme } from '../theme';
import { FaIcon } from './icons';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import type { BarangMasuk, PecahanNota, Pengirim, SetoranPengirim } from '../lib/types';
import { hitungUnitSetoran, kunciNama, labelSuratMap, targetUnitSetoran, type UnitSetoranInti } from '../lib/hitung';
import { formatAngka, formatRupiah, formatTanggal, hariIniISO } from '../lib/format';
import {
  Kerangka, Label, PemilihTanggal, Pilihan, daftarFlushInput, formatKetik, idBaru, idLamaBaru,
  keAngka, lemparBilaGagal, lemparBilaGagalInsert, pakaiSimpan,
} from './CrudPenjualan';

/** Kolom Jumlah lokal: ketikan tampil seketika di kolom ini, induk
 *  (status + daftar tagihan) diperbarui dengan jeda 60ms agar mengetik
 *  tidak me-render ulang seluruh popup tiap huruf. Simpan meng-flush
 *  ketikan terakhir dulu lewat daftarFlushInput. */
function InputJumlahSetoran({ nilai, onUbah, onEnter }: {
  nilai: string; onUbah: (v: string) => void; onEnter: () => void;
}) {
  const [lokal, setLokal] = useState(nilai);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terkirim = useRef(nilai);
  useEffect(() => {
    if (nilai !== terkirim.current) {
      terkirim.current = nilai;
      if (timer.current) { clearTimeout(timer.current); timer.current = null; }
      setLokal(nilai);
    }
  }, [nilai]);
  const kirim = (v: string) => { const f = formatKetik(v); terkirim.current = f; onUbah(f); };
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (formatKetik(lokal) !== terkirim.current) kirim(lokal);
  };
  useEffect(() => daftarFlushInput(() => flushRef.current()), []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <TextInput
      style={s.input} value={lokal} placeholder="Rp 0" placeholderTextColor="#94a3b8"
      keyboardType="number-pad"
      onChangeText={(v) => {
        setLokal(formatKetik(v));
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => { timer.current = null; kirim(v); }, 60);
      }}
      onBlur={() => flushRef.current()}
      returnKeyType="done" onSubmitEditing={() => { flushRef.current(); setTimeout(onEnter, 0); }}
    />
  );
}

/**
 * Popup Bayar Setoran (menu Nota) — logika PERSIS web (modal kind
 * 'nota': bayarInfo/simpanBayar/bayarStatus/riwayatBayarModal), tampilan
 * mengikuti pola popup Bayar Penjualan agar seragam antar menu
 * (perintah Jamalul 9 Des 01:44–01:45: logika samakan web, tampilan
 * samakan menu lain).
 *
 * Aturan web yang dipertahankan:
 *  - Tagihan adalah UNIT per surat (baris pengirim); nama sama dua
 *    surat hari sama tampil dua item berlabel Romawi, daftar centang
 *    memuat unit yang belum lunas.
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
  label?: string;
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
  id: string; pengirimId: string; hari: string; sisa: number; total: number;
  status: 'TU' | 'Belum'; label: string;
}

function buatItems(
  units: Map<string, UnitSetoranInti> | undefined,
  labelSurat?: Map<string, string>,
): ItemUnit[] {
  if (!units) return [];
  const semua = [...units.values()];
  const out: ItemUnit[] = [];
  for (const u of semua.sort((a, b) => a.hari.localeCompare(b.hari) || a.urutan - b.urutan)) {
    if (u.lunas) continue;
    const sisa = Math.max(0, u.total - u.alloc - u.potongan);
    if (sisa <= 0 && u.alloc <= 0 && !u.aktif) continue;
    // Status persis bayarInfo web: (u.aktif || u.alloc > 0) ? TU : Belum.
    const kembar = semua.some((x) => x !== u && x.hari === u.hari);
    const roman = (labelSurat?.get(u.pengirimId) ?? '').match(/\((I|II|III|IV|V)\)$/)?.[1];
    out.push({
      id: u.id, pengirimId: u.pengirimId, hari: u.hari, sisa, total: u.total,
      status: u.aktif || u.alloc > 0 ? 'TU' : 'Belum',
      label: formatTanggal(u.hari) + (kembar && roman ? ` (${roman})` : ''),
    });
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
  const labelSurat = useMemo(() => labelSuratMap(data.pengirim), [data.pengirim]);

  const [editId, setEditId] = useState<string | null>(null);
  const [jenis, setJenis] = useState('Lunas');
  const [tgl, setTgl] = useState(hariIniISO());
  const [jumlah, setJumlah] = useState('');
  const [metode, setMetode] = useState('Cash');
  const [potonganFlag, setPotonganFlag] = useState(false);
  // Centang awal (web openBayar): unit tertutup TU (sisa 0) tercentang.
  const [pilih, setPilih] = useState<Set<string>>(() => new Set(
    buatItems(hitungUnitSetoran(data.pengirim, data.barang, data.setoran, data.pecahan).unitByNama.get(k), labelSuratMap(data.pengirim))
      .filter((i) => i.sisa <= 0).map((i) => i.id),
  ));
  const { sibuk, jalankan, tutup, konfirmasiHapus } = pakaiSimpan(onSaved, onBerubah, 'setoran_pengirim');

  const hasilPenuh = useMemo(
    () => hitungUnitSetoran(data.pengirim, data.barang, data.setoran, data.pecahan),
    [data.pengirim, data.barang, data.setoran, data.pecahan],
  );
  // Unit yang disentuh satu pembayaran menurut alokasi penuh:
  // target tanggal_tagihan-nya, unit yang rincian alokasinya memuat
  // pembayaran itu, dan unit yang pembayaran itu penutupnya.
  const unitDisentuh = (row: SetoranPengirim): Set<string> => {
    const units = [...(hasilPenuh.unitByNama.get(k)?.values() ?? [])];
    const out = new Set<string>(targetUnitSetoran(
      units, (row.tanggal_tagihan ?? []).filter(Boolean), row.pengirim_id));
    for (const u of units) {
      if (u.lunasPayId === row.id || u.rincian.some((r) => r.payId === row.id)) out.add(u.id);
    }
    return out;
  };
  // Setoran yang dihitung saat satu baris dikeluarkan untuk diedit.
  // Pembayaran sesudah baris itu (KU maupun Lunas, termasuk tanggal
  // sama — pola P. Eman di Penjualan) yang di data penuh tidak
  // menyentuh unit baris ini adalah untuk siklus berikutnya: jangan
  // mengalir ke unit yang diedit hanya karena barisnya dikeluarkan.
  // Pembayaran yang memang menyentuh unit itu tetap dihitung.
  const setoranTanpaEdit = (row: SetoranPengirim): SetoranPengirim[] => {
    const subjek = unitDisentuh(row);
    if (row.niat === 'Lunas' && subjek.size === 0 && row.hari) {
      for (const id of targetUnitSetoran([...(hasilPenuh.unitByNama.get(k)?.values() ?? [])], [row.hari], row.pengirim_id)) subjek.add(id);
    }
    return data.setoran.filter((s) => {
      if (s.id === row.id) return false;
      if (!row.tanggal || namaDariId.get(s.pengirim_id ?? '') !== k) return true;
      if ((s.tanggal || '') < row.tanggal) return true;
      return [...unitDisentuh(s)].some((h) => subjek.has(h));
    });
  };

  const hasil = useMemo(() => {
    const rowEdit = editId ? data.setoran.find((s) => s.id === editId) : undefined;
    return rowEdit
      ? hitungUnitSetoran(data.pengirim, data.barang, setoranTanpaEdit(rowEdit), data.pecahan)
      : hasilPenuh;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.pengirim, data.barang, data.setoran, data.pecahan, editId, hasilPenuh, k, namaDariId]);
  const items = useMemo(() => buatItems(hasil.unitByNama.get(k), labelSurat), [hasil, k, labelSurat]);

  const j = keAngka(jumlah);
  const terpilih = items.filter((i) => pilih.has(i.id));
  const targetJumlah = jenis === 'Lunas'
    ? terpilih.reduce((a, i) => a + i.sisa, 0)
    : items.reduce((a, i) => a + i.sisa, 0);
  const stDasar = statusSetoran(jenis, j, targetJumlah, terpilih.length > 0, potonganFlag);
  // Pelunasan bertanggal sebelum unit terpilih tertua tidak menemukan
  // tagihannya di mesin alokasi (unitnya belum ada pada tanggal itu)
  // dan uangnya menggantung — blokir Simpan, tanggal sama tetap boleh.
  const unitTertua = terpilih.reduce((a, i) => (!a || i.hari < a ? i.hari : a), '');
  const tglTerlaluAwal = jenis === 'Lunas' && !!unitTertua && !!tgl && tgl < unitTertua;
  const st = tglTerlaluAwal ? { ...stDasar, teks: 'Tanggal terlalu awal', ok: false } : stDasar;

  // Riwayat pembayaran relevan dengan unit hari fokus (relevan() web).
  // Baris Lunas yang menargetkan unit fokus selalu tampil walau mesin
  // tidak mencatatnya sebagai penutup — Lunas Rp0 (dilewati mesin)
  // dan Lunas bertanggal sebelum unitnya ada (uang menggantung)
  // harus tetap bisa diedit/dihapus, bukan hilang dari riwayat.
  const riwayat = useMemo(() => {
    const unitsFokus = [...(hasilPenuh.unitByNama.get(k)?.values() ?? [])];
    const u = unitsFokus.find((x) => x.pengirimId === target.pengirimId && x.hari === target.hariFokus)
      ?? unitsFokus.find((x) => x.hari === target.hariFokus);
    const pays = hasilPenuh.paysByNama.get(k) ?? [];
    return data.setoran
      .filter((s) => namaDariId.get(s.pengirim_id ?? '') === k)
      .filter((s) => {
        if (s.niat === 'Lunas') {
          if (!u) return false;
          return u.lunasPayId === s.id
            || targetUnitSetoran(unitsFokus, (s.tanggal_tagihan ?? []).filter(Boolean), s.pengirim_id).includes(u.id)
            || (!(s.tanggal_tagihan ?? []).length && s.hari === target.hariFokus
              && targetUnitSetoran(unitsFokus, [target.hariFokus], s.pengirim_id).includes(u.id));
        }
        if (!u) return false;
        if (u.rincian.some((r) => r.payId === s.id)) return true;
        if (u.lunas && u.siklusNo != null) {
          const info = pays.find((p) => p.id === s.id);
          return !!info?.siklusNos.includes(u.siklusNo);
        }
        return false;
      })
      .sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || '') || (Number(b.id_lama) || 0) - (Number(a.id_lama) || 0));
  }, [data.setoran, hasilPenuh, k, target.hariFokus, target.pengirimId, namaDariId]);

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
    setPilih(new Set(buatItems(hasilPenuh.unitByNama.get(k), labelSurat).filter((i) => i.sisa <= 0).map((i) => i.id)));
  };

  const masukEdit = (row: SetoranPengirim) => {
    const tanpa = hitungUnitSetoran(data.pengirim, data.barang, setoranTanpaEdit(row), data.pecahan);
    const itemsEdit = buatItems(tanpa.unitByNama.get(k), labelSurat);
    setEditId(row.id);
    setJenis(row.niat === 'Lunas' ? 'Lunas' : 'TU');
    setTgl(row.tanggal || hariIniISO());
    setJumlah(formatAngka(Number(row.jumlah) || 0));
    setMetode(row.metode === 'Cash' ? 'Cash' : 'Tf');
    setPotonganFlag(!!row.potongan);
    // Centangan dari tanggal_tagihan; baris warisan tanpa
    // tanggal_tagihan dicentang dari unit yang ditutupnya menurut
    // alokasi penuh (pola grup warisan Penjualan), bukan kosong.
    const centang = [...unitDisentuh(row)];
    setPilih(row.niat === 'Lunas'
      ? new Set(centang.filter((h) => itemsEdit.some((i) => i.id === h)))
      : new Set());
  };

  const simpan = jalankan(() => {
    if (!st.ok) throw new Error(`Belum bisa disimpan — status: ${st.teks}.`);
    const pakai = jenis === 'Lunas' ? terpilih : items;
    // tanggal_tagihan tetap array tanggal (format lama): tanggal
    // dobel = kedua surat hari itu; tanggal sekali + pengirim_id
    // baris ini menunjuk surat mana yang dilunasi.
    const tt = pakai.map((i) => i.hari);
    const buatBaris = (pengirimId: string, hari: string, jumlah: number, tanggalTagihan: string[], potongan: boolean) => ({
      id: idBaru(), id_lama: idLamaBaru(), pengirim_id: pengirimId,
      hari, tanggal: tgl, jumlah,
      metode: target.jenis === 'Centengan' ? metode : 'Tf',
      niat: jenis, potongan,
      tanggal_tagihan: tanggalTagihan.length ? tanggalTagihan : [tgl], dihapus: false,
    });
    // Ambigu: surat terpilih yang kembarannya hari itu tidak ikut
    // terpilih. Satu tanggal ambigu cukup ditunjuk pengirim_id;
    // ambigu di dua tanggal berbeda tidak bisa ditunjuk satu
    // pengirim_id, jadi disimpan satu baris per unit terpilih.
    const semuaUnit = [...(hasil.unitByNama.get(k)?.values() ?? [])];
    const tanggalAmbigu = new Set(terpilih
      .filter((i) => semuaUnit.some((u) => u.hari === i.hari && u.id !== i.id)
        && !terpilih.some((x) => x.hari === i.hari && x.id !== i.id))
      .map((i) => i.hari));
    const potonganAda = jenis === 'Lunas' && st.lunas && st.selisih > 0;
    let daftarBaris: ReturnType<typeof buatBaris>[];
    if (jenis === 'Lunas' && tanggalAmbigu.size > 1) {
      daftarBaris = terpilih.map((i, idx) => buatBaris(
        i.pengirimId, i.hari,
        i.sisa - (potonganAda && idx === terpilih.length - 1 ? st.selisih : 0),
        [i.hari],
        potonganAda && idx === terpilih.length - 1,
      ));
    } else {
      const barisEdit = editId ? data.setoran.find((x) => x.id === editId) : undefined;
      const penunjuk = jenis === 'Lunas' && tanggalAmbigu.size === 1
        ? terpilih.find((i) => tanggalAmbigu.has(i.hari))!.pengirimId
        // Edit mempertahankan jangkar surat baris lama, tidak pindah
        // ke kartu surat sebelah tempat popup dibuka.
        : (barisEdit?.pengirim_id || target.pengirimId);
      daftarBaris = [buatBaris(penunjuk, tt[0] ?? tgl, j, tt, potonganAda)];
    }
    const editIdSnapshot = editId;
    return async () => {
      // Tulis baris baru dulu, hapus baris lama sesudahnya (pelajaran
      // insiden Lipi: kegagalan di tengah tidak mengotori data). Bila
      // hapus baris lama gagal, baris baru dibersihkan lagi (rollback
      // lunak) agar tidak ada setoran dobel. Coba lagi memakai id yang
      // sama: baris yang sempat dibersihkan dihidupkan lagi dulu.
      try {
        await supabase.from('setoran_pengirim').update({ dihapus: false })
          .in('id', daftarBaris.map((b) => b.id));
        await lemparBilaGagalInsert(supabase.from('setoran_pengirim').insert(daftarBaris));
        if (editIdSnapshot) {
          await lemparBilaGagal(supabase.from('setoran_pengirim').update({ dihapus: true }).eq('id', editIdSnapshot));
        }
      } catch (e) {
        try {
          await supabase.from('setoran_pengirim').update({ dihapus: true })
            .in('id', daftarBaris.map((b) => b.id));
        } catch { /* best effort */ }
        throw e;
      }
    };
  });

  const hapusBaris = (row: SetoranPengirim) => konfirmasiHapus(
    `Hapus pembayaran ${formatRupiah(Number(row.jumlah) || 0)} (${row.niat === 'Lunas' ? 'Lunas' : 'KU'})? Tagihannya akan terbuka lagi.`,
    () => async () => {
      await lemparBilaGagal(supabase.from('setoran_pengirim').update({ dihapus: true }).eq('id', row.id));
    },
  );

  const editRow = editId ? data.setoran.find((s) => s.id === editId) : undefined;

  // Kunci keras akun hanya-lihat: popup bayar setoran tidak tampil.
  const { bacaSaja } = useAuth();
  if (bacaSaja) return null;

  return (
    <Kerangka
      judul={editId ? `Edit pembayaran - ${target.label ?? target.nama}` : `Pembayaran - ${target.label ?? target.nama}`}
      onClose={tutup(onClose)} onSimpan={simpan} simpanDisabled={!st.ok} sibuk={sibuk}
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
          <Text style={[s.ringkasanVal, { color: st.ok ? '#047857' : '#be123c' }]}>{st.teks}</Text>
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
                  <Text style={s.cekLabel}>{it.label}</Text>
                  <View style={[s.lencana, it.status === 'TU' ? s.lencanaTU : s.lencanaBelum]}>
                    <Text style={[s.lencanaTeks, { color: it.status === 'TU' ? '#9a3412' : '#9f1239' }]}>{it.status === 'TU' ? 'KU' : it.status}</Text>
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
          <InputJumlahSetoran nilai={jumlah} onUbah={setJumlah} onEnter={() => { if (st.ok) simpan(); }} />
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
          <Text style={s.potonganBoxTeks}>Anggap lunas, selisih <Text style={{ fontWeight: '800' }}>{formatRupiah(st.selisih)}</Text> jadi potongan</Text>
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
                  {editId === r.id ? <Text style={{ color: '#b45309', fontSize: 11.5 }}> · sedang diedit</Text> : null}
                </Text>
                <Text style={s.riwayatSub}>
                  {r.niat === 'Lunas' ? 'Lunas' : 'KU'} · {formatTanggal(r.tanggal)}
                  {target.jenis === 'Centengan' ? ` · ${r.metode === 'Cash' ? 'Cash' : 'Tf'}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={s.riwayatBtn} activeOpacity={0.8} onPress={() => masukEdit(r)}>
                <FaIcon name="pen" size={12} color="#0b2f5b" />
              </TouchableOpacity>
              <TouchableOpacity style={s.riwayatBtnHapus} activeOpacity={0.8} onPress={() => hapusBaris(r)}>
                <FaIcon name="trash" size={12} color="#e11d48" />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}
    </Kerangka>
  );
}

const s = StyleSheet.create({
  input: { backgroundColor: '#f1f5f9', borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15.5, color: '#0f172a' },
  duaKolom: { flexDirection: 'row', gap: 10, marginTop: 14 },
  isiSisa: { fontSize: 12, fontWeight: '800', color: '#4338ca', textDecorationLine: 'underline', marginBottom: 6 },
  ringkasanBox: { flexDirection: 'row', backgroundColor: '#f8fafc', borderRadius: theme.radius.inner, paddingVertical: 12, marginTop: 6 },
  ringkasanSel: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  ringkasanSelGaris: { borderLeftWidth: 1, borderLeftColor: 'rgba(11,47,91,0.10)' },
  ringkasanLabel: { fontSize: 9.5, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', color: '#78716c', textAlign: 'center' },
  ringkasanVal: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 4, textAlign: 'center' },
  cekKartu: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.inner, padding: 14, marginTop: 14 },
  cekKepala: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cekJudul: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  cekLink: { fontSize: 12.5, fontWeight: '700', color: '#4338ca', textDecorationLine: 'underline' },
  cekKosong: { fontSize: 12.5, color: '#a8a29e', fontStyle: 'italic', textAlign: 'center', paddingVertical: 8 },
  cekBaris: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9 },
  cekBarisGaris: { borderTopWidth: 1, borderTopColor: '#f5f5f4' },
  cekKotak: { width: 21, height: 21, borderRadius: theme.radius.micro, borderWidth: 1.5, borderColor: '#cbd5e1', backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  cekKotakOn: { backgroundColor: '#0b2f5b', borderColor: '#0b2f5b' },
  cekCentang: { color: '#ffffff', fontSize: 12, fontWeight: '900' },
  cekLabel: { flex: 1, fontSize: 13.5, color: '#1c1917' },
  cekTotal: { fontSize: 13.5, fontWeight: '800', color: '#334155' },
  cekTertutup: { fontSize: 10, fontWeight: '700', color: '#9a3412', marginTop: 1 },
  lencana: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  lencanaTU: { backgroundColor: '#ffedd5' },
  lencanaBelum: { backgroundColor: '#ffe4e6' },
  lencanaTeks: { fontSize: 10.5, fontWeight: '800' },
  potonganBox: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: theme.radius.md, padding: 11, marginTop: 12 },
  potonganBoxTeks: { flex: 1, fontSize: 12.5, color: '#92400e' },
  riwayatKartu: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: theme.radius.inner, padding: 14, marginTop: 14 },
  riwayatBaris: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, borderTopWidth: 1, borderTopColor: '#f5f5f4', borderRadius: theme.radius.buttonSm, paddingHorizontal: 4 },
  riwayatJumlah: { fontSize: 13.5, fontWeight: '800', color: '#1c1917' },
  riwayatSub: { fontSize: 11, color: '#78716c', marginTop: 1 },
  riwayatBtn: { backgroundColor: '#eef4fb', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  riwayatBtnHapus: { backgroundColor: '#fff1f2', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
});
