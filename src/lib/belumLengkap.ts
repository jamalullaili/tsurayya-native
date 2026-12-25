import { formatAngka } from './format';
import { labelSuratMap } from './hitung';
import type { BarangMasuk, Diluar, PecahanNota, Pengirim, TransaksiPengecer } from './types';

// Penanda data belum lengkap per tanggal (permintaan Jamalul
// 15 Des 2026 23:47): tanda ⚠ di kalender Dashboard + rincian strip
// kuning di Penjualan. Yang dianggap belum lengkap:
//  1. Qty terjual (semua pembeli, termasuk Lapak & Ss) tidak sama
//     dengan qty barang masuk. Kelebihan ditandai kapan pun; kekurangan
//     hanya untuk tanggal yang sudah lewat, karena hari ini penjualan
//     masih berjalan dan sisa belum tentu salah catat.
//  2. Harga masih kosong/nol — pengecer, Lapak (termasuk total uang
//     Lapak nol), dan Diluar.
//  3. Modal barang masih kosong (barang terpecah nota: ada pecahan
//     bermodal kosong, atau pecahan hanya menutup sebagian qty dan
//     sisa qty-nya masih memakai modal barang yang kosong).
// Tanda hilang sendiri begitu datanya dibetulkan.

export function hitungBelumLengkap(
  pengirim: Pengirim[],
  barang: BarangMasuk[],
  trx: TransaksiPengecer[],
  diluar: Diluar[],
  pecahan: PecahanNota[],
  hariIni: string,
  // Kalender Dashboard tidak menandai modal kosong (Jamalul 19 Des:
  // cukup tanda di pengirim Dashboard); strip Penjualan tetap.
  abaikanModal = false,
): Map<string, string[]> {
  const hasil = new Map<string, string[]>();
  const tambah = (tanggal: string | null | undefined, teks: string) => {
    if (!tanggal) return;
    if (!hasil.has(tanggal)) hasil.set(tanggal, []);
    const daftar = hasil.get(tanggal)!;
    if (!daftar.includes(teks)) daftar.push(teks);
  };
  const pengirimById = new Map(pengirim.map((p) => [p.id, p]));
  const labelSurat = labelSuratMap(pengirim);
  const barangById = new Map(barang.map((b) => [b.id, b]));
  const terjualByBarang = new Map<string, number>();
  for (const t of trx) {
    if (!t.barang_masuk_id) continue;
    terjualByBarang.set(t.barang_masuk_id, (terjualByBarang.get(t.barang_masuk_id) ?? 0) + (Number(t.qty) || 0));
  }
  const pecahanByBarang = new Map<string, PecahanNota[]>();
  for (const pc of pecahan) {
    if (!pc.barang_masuk_id) continue;
    if (!pecahanByBarang.has(pc.barang_masuk_id)) pecahanByBarang.set(pc.barang_masuk_id, []);
    pecahanByBarang.get(pc.barang_masuk_id)!.push(pc);
  }

  for (const b of barang) {
    const qty = Number(b.qty) || 0;
    if (!b.hari) continue;
    const nama = (b.nama || 'Barang').trim();
    const namaPengirim = (labelSurat.get(b.pengirim_id ?? '') || pengirimById.get(b.pengirim_id ?? '')?.nama || '').trim();
    const label = namaPengirim ? `${nama} (${namaPengirim})` : nama;
    const terjual = terjualByBarang.get(b.id) ?? 0;
    // Barang qty 0 yang ternyata ada penjualannya tetap ditandai;
    // qty 0 tanpa penjualan tidak dibuatkan tanda modal/qty.
    if (qty <= 0 && terjual <= 0.001) continue;
    const selisih = terjual - qty;
    if (selisih > 0.001) {
      tambah(b.hari, `${label} lebih ${formatAngka(Math.round(selisih * 100) / 100)} kg`);
    } else if (selisih < -0.001 && b.hari < hariIni) {
      tambah(b.hari, `${label} kurang ${formatAngka(Math.round(-selisih * 100) / 100)} kg`);
    }
    const pcs = pecahanByBarang.get(b.id) ?? [];
    const qtyPecahan = pcs.reduce((a, pc) => a + Math.max(0, Number(pc.qty) || 0), 0);
    const modalKosong = pcs.length
      ? pcs.some((pc) => (Number(pc.qty) || 0) > 0 && (Number(pc.modal) || 0) <= 0)
        // Pecahan baru menutup sebagian qty: sisa qty di luar pecahan
        // memakai modal barang, jadi modal barang kosong tetap kurang.
        || (qtyPecahan < qty - 0.001 && (Number(b.modal) || 0) <= 0)
      : (Number(b.modal) || 0) <= 0;
    if (modalKosong && !abaikanModal) tambah(b.hari, `${label} modal kosong`);
  }

  for (const t of trx) {
    if ((Number(t.qty) || 0) <= 0) continue;
    if ((Number(t.harga) || 0) > 0 && (Number(t.total) || 0) > 0) continue;
    const b = barangById.get(t.barang_masuk_id ?? '');
    const tanggal = b?.hari || t.hari;
    if (String(t.jenis || '').startsWith('Lapak')) {
      tambah(tanggal, `Lapak ${(b?.nama || '').trim()} harga masih kosong`.replace('  ', ' '));
    } else {
      const nm = (t.pengecer || '').trim();
      if (nm) tambah(tanggal, `harga nol: ${nm}`);
    }
  }

  for (const x of diluar) {
    const items = x.items ?? [];
    const nol = x.mode === 'nominal'
      ? (Number(x.nominal) || 0) <= 0
      // Rincian tanpa item dan tanpa nominal = total Rp0, sama belum
      // lengkapnya dengan item berharga nol.
      : (!items.length && (Number(x.nominal) || 0) <= 0)
        || items.some((it) => (Number(it.berat ?? it.qty) || 0) > 0 && (Number(it.harga) || 0) <= 0)
        || (items.length > 0 && items.reduce((a, it) => a + (Number(it.berat ?? it.qty) || 0) * (Number(it.harga) || 0), 0) <= 0);
    const nm = (x.nama || '').trim();
    if (nol && nm) tambah(x.hari, `harga nol: ${nm}`);
  }

  return hasil;
}
