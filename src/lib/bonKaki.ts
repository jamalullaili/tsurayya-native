import { formatAngka, formatModalSingkat, formatTanggal } from './format';
import type { HasilAlokasi } from './hitung';
import type { Diluar, Pembayaran } from './types';

// Logika kertas bon yang murni hitungan (tanpa React Native), dipisah
// dari BonScreen agar bisa diuji harness uji/uji-bayar.js dengan kode
// aslinya, bukan replika (audit 21 Des: harness tertinggal dari aturan).

export interface BarisNota {
  tgl: string; desk: string; qty: number | null; harga: number | null;
  nominal?: number; potongan: number;
  kunciItem?: string; // 'P:<id>' / 'D:<id>' — item sumber baris ini
  kunciBaris?: string; // identitas stabil per baris (editor Transaksi)
  potonganPerBaris?: boolean;
  lunas?: boolean; // item sumber sudah lunas menurut alokasi
}
export interface Cicilan { tgl: string; metode: string; jumlah: number; jenis?: string; payId?: string }
export interface BarisTukar { desk: string; qty: number; harga: number; hari?: string }
export interface BarisBonPdf { tgl: string; desk: string; qty: string; harga: string; total: string; pot?: number; bayar?: string }
export interface EntriKaki { l: string; v: string; red?: boolean; kecil?: boolean; tebal?: boolean; baris?: BarisBonPdf; warna?: string; lingkaran?: boolean }

export const totalBarisNota = (r: BarisNota) => (r.nominal !== undefined ? r.nominal : (r.qty ?? 0) * (r.harga ?? 0));

/** Nilai tampil satu baris Belum Bayar (per tanggal, per orang,
 *  pemilih Kontanan): angka utama SELALU total transaksi, sama pola
 *  daftar centang Bayar. Transaksi tertutup TU penuh sisanya Rp0 —
 *  menampilkan sisa membuatnya terbaca nol (Jamalul 22 Des), jadi
 *  totalnya yang tampil dengan keterangan "tertutup TU"; tertutup
 *  sebagian keterangannya sisa sebenarnya. Total grup/kepala tetap
 *  jumlah sisa, bukan jumlah angka utama ini. */
export function nilaiTampilBelumBayar(total: number, sisa: number, tu: boolean): { utama: number; tertutupTu: boolean; sisaTampil: number | null } {
  const utama = total > 0 ? total : sisa;
  if (tu && sisa <= 0 && total > 0) return { utama, tertutupTu: true, sisaTampil: null };
  if (sisa < utama) return { utama, tertutupTu: false, sisaTampil: sisa };
  return { utama, tertutupTu: false, sisaTampil: null };
}

/** Baris bon untuk satu Diluar. Diluar banyak item: SEMUA sub-baris
 *  membawa kunciItem yang sama dan potongan dibagi sebanding total
 *  tiap sub-baris — dulu hanya item pertama yang berkunci, jadi
 *  mengeluarkan satu sub-baris lewat editor Transaksi membuat kaki
 *  bon melawan cicilan/potongan item penuh (audit 21 Des temuan 6). */
export function buatBarisDiluar(x: Diluar, potongan: number, awalanDesk: string, lunas = false): BarisNota[] {
  const desk = (sub: string) => (awalanDesk ? (sub ? `${awalanDesk} · ${sub}` : awalanDesk) : sub);
  const items = x.items ?? [];
  if (x.mode === 'nominal' || !items.length) {
    return [{
      tgl: x.hari || '', desk: desk(''), qty: null, harga: null,
      nominal: Number(x.nominal) || 0, potongan,
      kunciItem: 'D:' + x.id, kunciBaris: 'D:' + x.id + ':0', lunas,
    }];
  }
  const subTotal = items.map((sub) => (Number(sub.berat ?? sub.qty) || 0) * (Number(sub.harga) || 0));
  const total = subTotal.reduce((s, v) => s + v, 0);
  let potTerbagi = 0;
  return items.map((sub, idx) => {
    const terakhir = idx === items.length - 1;
    const pot = total > 0
      ? (terakhir ? potongan - potTerbagi : Math.round((potongan * subTotal[idx]) / total))
      : (idx === 0 ? potongan : 0);
    potTerbagi += pot;
    return {
      tgl: x.hari || '', desk: desk(sub.nama || ''),
      qty: Number(sub.berat ?? sub.qty) || 0, harga: Number(sub.harga) || 0,
      potongan: pot, kunciItem: 'D:' + x.id, kunciBaris: 'D:' + x.id + ':' + idx,
      potonganPerBaris: items.length === 1, lunas,
    };
  });
}

/** Cicilan untuk baris yang TAMPIL sesudah editor Transaksi
 *  mengeluarkan sebagian baris: porsi rincian alokasi tiap item,
 *  diskalakan sebanding bagian item yang masih tampil (Diluar banyak
 *  item yang dikeluarkan sebagian sub-barisnya). */
export function cicilanDariBarisTampil(
  rowsMentah: BarisNota[], rowsTampil: BarisNota[],
  alok: HasilAlokasi, pembayaran: Pembayaran[],
): Cicilan[] {
  const totalMentah = new Map<string, number>();
  for (const r of rowsMentah) if (r.kunciItem) totalMentah.set(r.kunciItem, (totalMentah.get(r.kunciItem) ?? 0) + totalBarisNota(r));
  const totalTampil = new Map<string, number>();
  for (const r of rowsTampil) if (r.kunciItem) totalTampil.set(r.kunciItem, (totalTampil.get(r.kunciItem) ?? 0) + totalBarisNota(r));
  const payById = new Map(pembayaran.map((pp) => [pp.id, pp]));
  const hasil: Cicilan[] = [];
  for (const [kunci, tampil] of totalTampil) {
    const mentah = totalMentah.get(kunci) ?? 0;
    if (mentah <= 0 || tampil <= 0) continue;
    const [kind, id] = [kunci.slice(0, 1), kunci.slice(2)];
    const a = kind === 'D' ? alok.diluar.get(id) : alok.trx.get(id);
    // Pembulatan sisa-terbesar per item: porsi tiap cicilan diskala
    // sebanding bagian tampil, lalu dibulatkan bersama-sama supaya
    // JUMLAH porsi pas = total teralokasi yang tampil (dibulatkan).
    // Membulatkan sendiri-sendiri bisa meleset beberapa rupiah
    // (mis. dua porsi 1,5 jadi 2 + 2 padahal totalnya 3).
    const calon = (a?.rincian ?? []).filter((x) => x.jumlah > 0).map((x, urutan) => {
      let eksak = (x.jumlah * tampil) / mentah;
      const dekat = Math.round(eksak);
      if (Math.abs(eksak - dekat) < 1e-6) eksak = dekat; // float qty berkoma
      const bawah = Math.floor(eksak);
      return { x, urutan, eksak, jumlah: bawah, sisa: eksak - bawah };
    });
    const target = Math.round(calon.reduce((s, c) => s + c.eksak, 0));
    let bagi = target - calon.reduce((s, c) => s + c.jumlah, 0);
    const urutSisa = [...calon].sort((p, q) => q.sisa - p.sisa || q.eksak - p.eksak || p.urutan - q.urutan);
    for (const c of urutSisa) {
      if (bagi <= 0) break;
      c.jumlah += 1;
      bagi -= 1;
    }
    for (const c of calon) {
      if (c.jumlah <= 0) continue;
      const pp = payById.get(c.x.payId);
      hasil.push({ tgl: pp?.tgl || c.x.tgl || '', metode: pp?.metode || 'Cash', jumlah: c.jumlah, jenis: c.x.jenis, payId: c.x.payId });
    }
  }
  // Penanda pelunasan Rp0 (konversi TU penuh / potongan penuh): item
  // tampil yang sudah lunas tetapi pembayaran penutupnya tidak punya
  // rincian uang Lunas tetap harus melahirkan LUNAS di kaki bon,
  // bukan SISA 0 (audit 21 Des).
  for (const [kunci] of totalTampil) {
    const [kind, id] = [kunci.slice(0, 1), kunci.slice(2)];
    const a = kind === 'D' ? alok.diluar.get(id) : alok.trx.get(id);
    if (!a?.lunas || !a.lunasPayId) continue;
    if (hasil.some((c) => c.payId === a.lunasPayId && c.jenis === 'Lunas')) continue;
    const pp = payById.get(a.lunasPayId);
    hasil.push({ tgl: pp?.tgl || '', metode: pp?.metode || 'Cash', jumlah: 0, jenis: 'Lunas', payId: a.lunasPayId });
  }
  return hasil;
}

// Harga bayar pangkat (Jamalul 20 Des 20:11 WIB): potongan baris ini
// mengandung kelipatan Rp1.000 per kilo DAN harga bayarnya sendiri
// kelipatan Rp1.000, jadi tampilannya tidak pernah desimal (mis. harga
// 85.500 dipotong 1.000/kg = 84.500 tidak ditandai). Potongan Diluar
// banyak item bukan potongan per baris, jadi tidak melahirkan tanda.
export function hargaBayarPangkat(r: BarisNota): string | undefined {
  if (!r.potonganPerBaris || !(r.potongan > 0) || !r.qty || !r.harga) return undefined;
  // Potongan bisa campuran: kelipatan 1rb/kg ditambah potongan biasa
  // (Nasikin 20 Des: motong 1rb/kg + 10rb biasa) — pangkatnya harga
  // bayar dari bagian kelipatan ribunya saja. Toleransi seperseribu
  // rupiah per kilo untuk qty berkoma: 12.300 / 12,3 kg hitungan
  // float-nya 999,999… dan tanpa toleransi tandanya hilang, padahal
  // pas 1rb/kg; potongan kurang Rp1 pun tidak ikut terangkat.
  const perKiloBulat = Math.floor((r.potongan / r.qty + 0.001) / 1000) * 1000;
  if (perKiloBulat < 1000) return undefined;
  const bayar = r.harga - perKiloBulat;
  if (bayar <= 0 || bayar % 1000 !== 0) return undefined;
  return formatModalSingkat(bayar);
}

/** Kaki bon aturan final Jamalul:
 *  - JUMLAH = total asli baris tampil (hanya bila baris > 1; satu
 *    transaksi tanpa JUMLAH).
 *  - Baris TU/CASH/TF tampil bila cicilan > 1, atau ada tukar, atau
 *    belum lunas / kelebihan bayar; satu cicilan yang melunasi
 *    disembunyikan (LUNAS saja cukup).
 *  - POTONGAN tampil SEBELUM baris penutup (LUNAS/SISA) agar kaki
 *    bon terbaca urut dari atas: JUMLAH − cicilan − POTONGAN =
 *    SISA, atau JUMLAH − POTONGAN = LUNAS (Jamalul 22 Des: POTONGAN
 *    di bawah SISA membuat bon Bandi terbaca hancur).
 *  - LUNAS hijau dilingkari = bayar + tukar; POTONGAN-nya sebesar
 *    JUMLAH − LUNAS agar ketemu.
 *  - Sisa bertanda: negatif merah (kelebihan / Jamalul yang bayar),
 *    baris cicilannya tetap tampil sebagai penjelasan. */
export function kakiBon(rowsTampil: BarisNota[], cicilan: Cicilan[], tukar: BarisTukar[] = []): EntriKaki[] {
  const out: EntriKaki[] = [];
  // Dibulatkan ke rupiah: qty berkoma (10,7 x 85.000) hasil float-nya
  // 909.499,999… dan tanpa pembulatan bon lunas tampil SISA -0.
  const total = Math.round(rowsTampil.reduce((s, r) => s + totalBarisNota(r), 0));
  const pot = Math.round(rowsTampil.reduce((s, r) => s + r.potongan, 0));
  const cicilanValid = cicilan.filter((c) => c.jumlah > 0);
  const bayar = Math.round(cicilanValid.reduce((s, c) => s + c.jumlah, 0));
  // Penanda pelunasan Rp0 (konversi TU/potongan penuh) bukan cicilan
  // uang, tetapi tetap bukti siklus ditutup pembayaran Lunas.
  const adaLunas = cicilan.some((c) => c.jenis === 'Lunas');
  const tukarValid = tukar.filter((t) => t.qty > 0 && t.harga > 0);
  const tukarTotal = tukarValid.reduce((a, t) => a + Math.round(t.qty * t.harga), 0);
  const sisaAkhir = total - pot - bayar - tukarTotal;
  // Tertutup TU/tukar penuh BUKAN lunas: LUNAS hanya bila ada
  // pembayaran berniat Lunas yang menutupnya (selain itu SISA 0).
  const semuaBarisLunas = rowsTampil.length > 0 && rowsTampil.every((r) => r.lunas);
  const lunasPenuh = adaLunas && (sisaAkhir === 0
    // Editor mengeluarkan sebagian sub-baris Diluar: pembulatan
    // sebanding cicilan/potongan bisa menggeser Rp1; itemnya sendiri
    // sudah lunas menurut alokasi, jadi tetap LUNAS.
    || (semuaBarisLunas && Math.abs(sisaAkhir) <= 1)
    // Data lama tidak konsisten (Bandi 13 Des, screenshot Jamalul
    // 22 Des): potongan baris tertutup TU terhitung dobel — rincian
    // TU dan cash sama-sama berkurang potongan — sehingga sisa
    // akhir persis sebesar potongan padahal seluruh baris sudah
    // ditutup pelunasan. Siklus begitu tetap LUNAS (POTONGAN tampil
    // JUMLAH − LUNAS agar kaki ketemu), bukan SISA sebesar potongan
    // lalu POTONGAN di bawahnya. Syarat semua baris lunas menjaga
    // pelunasan sebagian yang sisanya kebetulan ≤ potongan tetap
    // tampil SISA.
    || (semuaBarisLunas && sisaAkhir > 0 && sisaAkhir <= pot));

  if (rowsTampil.length > 1) out.push({ l: 'JUMLAH', v: formatAngka(total), tebal: true });

  const grup = new Map<string, number>();
  for (const c of cicilanValid) {
    const metodeTf = (c.metode || '').toLowerCase() === 'tf';
    // TU yang dibayar via TF tetap TU (TU-TF), tidak menyatu labelnya
    // dengan pelunasan TF tanggal sama sampai hilang dari kaki bon.
    const jenis = c.jenis === 'Lunas' ? (metodeTf ? 'TF' : 'CASH')
      : (c.metode || '').toLowerCase() === 'tukar' ? 'TUKAR' : metodeTf ? 'TU-TF' : 'TU';
    const k = jenis + '|' + c.tgl;
    grup.set(k, (grup.get(k) ?? 0) + c.jumlah);
  }
  // CASH/TF pelunasan satu grup tanggal sama tidak dobel dengan
  // LUNAS: baris cicilannya disembunyikan, LUNAS saja yang tampil.
  // TU (termasuk TU-TF) dan cicilan tanggal/metode berbeda tetap
  // tampil sebagai penjelasan. Dua TU tanggal sama tetap dua cicilan
  // walau tergabung satu baris grup (audit 21 Des).
  const kunciGrupCicilan = [...grup.keys()];
  const sembunyikanCicilan = lunasPenuh && tukarValid.length === 0
    && (kunciGrupCicilan.length === 0
      || (kunciGrupCicilan.length === 1 && /^(CASH|TF)\|/.test(kunciGrupCicilan[0])));
  if (!sembunyikanCicilan) {
    for (const [k, jml] of grup) {
      const [jenis, tgl] = k.split('|');
      const dm = tgl.length >= 10 ? `${tgl.slice(8, 10)}/${tgl.slice(5, 7)}/${tgl.slice(2, 4)}` : formatTanggal(tgl);
      out.push({ l: `${jenis}-${dm}`, v: '- ' + formatAngka(jml), red: true, kecil: true });
    }
  }

  // Tukar barang (Jamalul 17 Des 05:05): barang centengan tampil
  // sebagai baris bon sendiri hijau, totalnya berlabel JUMLAH.
  if (tukarValid.length) {
    out.push({ l: '', v: '' });
    for (const t of tukarValid) {
      out.push({
        l: '', v: '', warna: '#047857',
        baris: {
          tgl: t.hari && t.hari.length >= 10 ? `${t.hari.slice(8, 10)}/${t.hari.slice(5, 7)}/${t.hari.slice(2, 4)}` : '',
          desk: t.desk || 'Barang', qty: formatAngka(t.qty), harga: formatAngka(t.harga),
          total: formatAngka(Math.round(t.qty * t.harga)),
        },
      });
    }
    out.push({ l: 'JUMLAH', v: formatAngka(tukarTotal), tebal: true, warna: '#047857' });
  }

  if (cicilanValid.length > 0 || tukarValid.length > 0 || adaLunas) {
    // POTONGAN sebelum penutup: lunas sebesar JUMLAH − LUNAS (data
    // lama dobel potongan ikut ketemu), belum lunas sebesar potongan
    // barisnya.
    const potTampil = lunasPenuh ? total - (bayar + tukarTotal) : pot;
    if (potTampil > 0) out.push({ l: 'POTONGAN', v: '- ' + formatAngka(potTampil), red: true, kecil: true });
    if (lunasPenuh) {
      out.push({ l: 'LUNAS', v: formatAngka(bayar + tukarTotal), tebal: true, warna: '#047857', lingkaran: true });
    } else {
      out.push({ l: 'SISA', v: formatAngka(sisaAkhir), tebal: true, ...(sisaAkhir < 0 ? { warna: '#be123c' } : {}) });
    }
  }
  for (let i = rowsTampil.length + out.length; i < 13; i++) out.push({ l: '', v: '' });
  return out;
}
