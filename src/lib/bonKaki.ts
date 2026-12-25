import { formatAngka, formatModalSingkat, formatTanggal } from './format';
import { barisHidup, type HasilAlokasi } from './hitung';
import type { Diluar, Pembayaran } from './types';

// Logika kertas bon yang murni hitungan (tanpa React Native), dipisah
// dari BonScreen agar bisa diuji harness uji/uji-bayar.js dengan kode
// aslinya, bukan replika (audit 21 Des: harness tertinggal dari aturan).

export interface BarisNota {
  tgl: string; desk: string; pengambil?: string; qty: number | null; harga: number | null;
  nominal?: number; potongan: number;
  kunciItem?: string; // 'P:<id>' / 'D:<id>' — item sumber baris ini
  kunciBaris?: string; // identitas stabil per baris (editor Transaksi)
  potonganPerBaris?: boolean;
  lunas?: boolean; // item sumber sudah lunas menurut alokasi
}
export interface Cicilan { tgl: string; metode: string; jumlah: number; jenis?: string; payId?: string }
export interface BarisTukar { desk: string; qty: number; harga: number; hari?: string }
export interface BarisBonPdf { tgl: string; desk: string; pengambil?: string; qty: string; harga: string; total: string; bayar?: string; totalBayar?: string }
// tglDiBawahLabel: tanggal kecil hitam di bawah kata LUNAS.
export interface EntriKaki { l: string; tglDiBawahLabel?: string; v: string; red?: boolean; kecil?: boolean; tebal?: boolean; baris?: BarisBonPdf; warna?: string; lingkaran?: boolean }

export const totalBarisNota = (r: BarisNota) => (r.nominal !== undefined ? r.nominal : (r.qty ?? 0) * (r.harga ?? 0));

/** Jumlah bayar satu baris bon bila beda dari total harga aslinya
 *  karena potongan (Jamalul 22 Des: tampilkan juga jumlah bayarnya).
 *  Harga asli tetap tampil warna sama saja, jumlah bayar hijau di
 *  bawahnya tanpa teks label, font standar. Bon satu
 *  baris/transaksi tidak menampilkannya karena
 *  jumlah bayar yang sama sudah ada di kaki bon. Tanpa potongan
 *  tidak ada baris kedua. Pangkat harga bayar di kolom HARGA tetap
 *  harga per kilo, jumlah bayar ini total barisnya — dua keterangan
 *  berbeda, tidak dobel. */
export function jumlahBayarBaris(r: BarisNota, jumlahBarisBon: number): number | undefined {
  if (jumlahBarisBon <= 1 || r.potonganPerBaris === false) return undefined;
  const total = Math.round(totalBarisNota(r));
  const pot = Math.round(r.potongan || 0);
  if (pot <= 0 || total <= 0) return undefined;
  return Math.max(0, total - pot);
}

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
export function buatBarisDiluar(x: Diluar, potongan: number, pengambil: string, lunas = false): BarisNota[] {
  // Pengambil (anak buah satu bos) data sendiri, bukan ditempel ke
  // DESK: kertas bon menampilkannya kecil di atas nama barang
  // (pilihan C Jamalul 25 Des), jadi barang panjang/nama anak
  // panjang masing-masing hanya mengecilkan barisnya sendiri.
  const ambil = pengambil || undefined;
  const items = x.items ?? [];
  if (x.mode === 'nominal' || !items.length) {
    return [{
      tgl: x.hari || '', desk: '', pengambil: ambil, qty: null, harga: null,
      nominal: Number(x.nominal) || 0, potongan,
      kunciItem: 'D:' + x.id, kunciBaris: 'D:' + x.id + ':0', potonganPerBaris: true, lunas,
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
      tgl: x.hari || '', desk: sub.nama || '', pengambil: ambil,
      qty: Number(sub.berat ?? sub.qty) || 0, harga: Number(sub.harga) || 0,
      potongan: pot, kunciItem: 'D:' + x.id, kunciBaris: 'D:' + x.id + ':' + idx,
      potonganPerBaris: items.length === 1 ? true : false, lunas,
    };
  });
}

/** Id baris pembayaran yang uangnya sah dihitung sekali — penjaga
 *  bersama cicilan kaki bon dan nominal grup tab Pembayaran agar
 *  keduanya tidak beda angka (audit ulang 22 Des sesudah dobel
 *  Sugianto/Bg: penjaga lama hanya membuang target hilang, jadi
 *  baris yatim yang targetnya ada tetapi sudah lunas/orang lain,
 *  representasi dobel beda metode/tanggal, dan penyeimbang sisi D
 *  tetap menggandakan uang). Aturan per grup simpan:
 *  - id dobel di array: kemunculan pertama saja.
 *  - kind selain P/D (termasuk huruf kecil, sama seperti mesin
 *    alokasi) bukan uang bon.
 *  - target terisi tetapi semua targetnya hilang di sisi itu dan
 *    barisnya tidak teralokasi ke mana pun: yatim, bukan uang bon
 *    ini (target Lapak ikut hilang karena alokasi tanpa Lapak).
 *  - representasi persis (jumlah + target sama, target terisi)
 *    dalam satu grup: sekali, yang teralokasi didahulukan. Baris
 *    target kosong tidak didedupe begini (P+D sah bisa sama jumlah).
 *  - baris positif tanpa rincian alokasi dan bukan penutup item,
 *    dalam grup yang sudah punya baris teralokasi sejenis: yatim/
 *    representasi dobel, bukan uang kedua. Grup tersendiri tanpa
 *    alokasi tetap dihitung (bayar kedua/kelebihan sungguhan tak
 *    terbedakan dari representasi dobel beda grup).
 *  - penyeimbang TU negatif se-grup pelunasan: satu saja (sisi P
 *    didahulukan), salinan sisi D/metode lain bukan pengurang kedua. */
export function idBarisUangPembayaran(pembayaranMentah: Pembayaran[], alok: HasilAlokasi): Set<string> {
  // Pembayaran terhapus (dihapus=true, mis. dari cache lama) bukan
  // uang sah — Sugianto/Bg 22 Des TF aktif satu, bon tampil dobel.
  pembayaranMentah = barisHidup(pembayaranMentah);
  const pembayaran: Pembayaran[] = [];
  const idTerlihat = new Set<string>();
  for (const pp of pembayaranMentah) {
    if (idTerlihat.has(pp.id)) continue;
    idTerlihat.add(pp.id);
    pembayaran.push(pp);
  }
  const semuaSet = new Set<string>([
    ...[...alok.trx.keys()].map((id) => 'P:' + id),
    ...[...alok.diluar.keys()].map((id) => 'D:' + id),
  ]);
  const rincianPerPay = new Map<string, number>();
  const penutup = new Set<string>();
  for (const peta of [alok.trx, alok.diluar]) {
    for (const a of peta.values()) {
      if (a.lunasPayId) penutup.add(a.lunasPayId);
      for (const x of a.rincian) rincianPerPay.set(x.payId, (rincianPerPay.get(x.payId) ?? 0) + Math.abs(x.jumlah));
    }
  }
  const grupDari = (pp: Pembayaran) => pp.grup_id || pp.id;
  const grupAdaLunas = new Set(pembayaran.filter((pp) => pp.niat === 'Lunas' && pp.grup_id).map((pp) => pp.grup_id as string));
  const jenisEfektif = (pp: Pembayaran) => pp.niat === 'Lunas'
    || (pp.niat === 'TU' && (Number(pp.jumlah) || 0) < 0 && !!pp.grup_id && grupAdaLunas.has(pp.grup_id))
    ? 'Lunas' : 'TU';
  const teralokasi = (pp: Pembayaran) => (rincianPerPay.get(pp.id) ?? 0) > 0 || penutup.has(pp.id);
  const grupTeralokasi = new Map<string, Set<string>>();
  for (const pp of pembayaran) {
    if (!teralokasi(pp)) continue;
    const g = grupDari(pp);
    if (!grupTeralokasi.has(g)) grupTeralokasi.set(g, new Set());
    grupTeralokasi.get(g)!.add(jenisEfektif(pp));
  }
  const sah = new Set<string>();
  const representasi = new Set<string>();
  const representasiLintasGrup = new Set<string>();
  const penyeimbangGrup = new Set<string>();
  // Baris teralokasi dan penyeimbang sisi P diproses dulu agar yang
  // dipertahankan adalah baris yang benar-benar menutup item.
  const urut = pembayaran
    .map((pp, i) => ({ pp, i }))
    .sort((a, b) => Number(teralokasi(b.pp)) - Number(teralokasi(a.pp))
      || Number((a.pp.kind || 'P') === 'D') - Number((b.pp.kind || 'P') === 'D')
      || a.i - b.i)
    .map((x) => x.pp);
  for (const pp of urut) {
    const kind = pp.kind || 'P';
    if (kind !== 'P' && kind !== 'D') continue;
    const grup = grupDari(pp);
    const jumlah = Number(pp.jumlah) || 0;
    const target = [...(pp.target_ids ?? [])].sort();
    if (target.length && !teralokasi(pp)
      && !target.some((id) => semuaSet.has((kind === 'D' ? 'D:' : 'P:') + id))) continue;
    if (target.length) {
      const kunciRep = [grup, jumlah, target.join(',')].join('|');
      if (representasi.has(kunciRep)) continue;
      representasi.add(kunciRep);
      // Representasi persis BEDA grup (hapus pembayaran lalu bayar
      // lagi, salinan lama masih hidup di cache HP sebagai aktif —
      // Sugianto/Bg 22 Des 06:44 TF dobel sesudah Reload): baris
      // yang tidak teralokasi dan persis sama kind/niat/jumlah/
      // target dengan baris yang sudah teralokasi bukan uang kedua.
      // Bayar dua kali sungguhan bentuknya sama persis dan tidak
      // terbedakan; kelebihan bayar SATU baris tetap tampil penuh.
      const kunciLintas = [kind, pp.niat || '', jumlah, target.join(',')].join('|');
      if (!teralokasi(pp) && representasiLintasGrup.has(kunciLintas)) continue;
      if (teralokasi(pp)) representasiLintasGrup.add(kunciLintas);
      // Pelunasan tidak teralokasi yang semua targetnya sudah lunas
      // oleh pembayaran LAIN sebesar alokasi targetnya: salinan
      // pelunasan yang sama (bentuk konversi/cash beda jumlah dari
      // penutupnya), bukan uang kedua.
      if (pp.niat === 'Lunas' && jumlah > 0 && !teralokasi(pp)) {
        const peta = kind === 'D' ? alok.diluar : alok.trx;
        let allocTarget = 0;
        let semuaLunasLain = true;
        for (const id of target) {
          const a = peta.get(id);
          if (!a || !a.lunas || !a.lunasPayId || a.lunasPayId === pp.id) { semuaLunasLain = false; break; }
          allocTarget += a.jumlah;
        }
        if (semuaLunasLain && Math.abs(jumlah - allocTarget) <= 1) continue;
      }
    }
    if (pp.niat === 'TU' && jumlah < 0 && pp.grup_id && grupAdaLunas.has(pp.grup_id)) {
      if (penyeimbangGrup.has(grup)) continue;
      penyeimbangGrup.add(grup);
    } else if (jumlah > 0 && !teralokasi(pp)
      && grupTeralokasi.get(grup)?.has(jenisEfektif(pp))) {
      continue;
    }
    sah.add(pp.id);
  }
  return sah;
}

/** Uang tunai satu baris Lunas: baris konversi tertutup TU bentuk
 *  split menyimpan jumlah = total − potongan (pembukuan), uang
 *  tunainya hanya porsi rincian Lunas teralokasi. Bentuk itu hanya
 *  bila jumlah baris ≈ alokasi item targetnya (a.jumlah = total −
 *  potongan) dan itemnya ber-rincian TU; baris cash biasa yang
 *  lebih kecil dari alokasi item (TU sebagian + cash, termasuk
 *  kelebihan bayar) uangnya jumlah baris itu sendiri, dan baris
 *  multi-target warisan berflag potongan dengan jumlah ≈ Σ alokasi
 *  targetnya juga konversi. */
export function uangTunaiBarisLunas(pp: Pembayaran, alok: HasilAlokasi): number {
  if (pp.dihapus === true) return 0;
  const jml = Number(pp.jumlah) || 0;
  const target = pp.target_ids ?? [];
  if (pp.niat !== 'Lunas' || !target.length || jml <= 0) return jml;
  const peta = (pp.kind || 'P') === 'D' ? alok.diluar : alok.trx;
  let allocTarget = 0;
  let rincianLunas = 0;
  let adaTu = false;
  for (const id of target) {
    const a = peta.get(id);
    if (!a) continue;
    allocTarget += a.jumlah;
    if (a.rincian.some((x) => x.jenis === 'TU' && x.jumlah > 0)) adaTu = true;
    rincianLunas += a.rincian
      .filter((x) => x.payId === pp.id && x.jenis === 'Lunas')
      .reduce((s, x) => s + x.jumlah, 0);
  }
  const bentukKonversi = adaTu && allocTarget > 0 && jml >= allocTarget - 1
    && (target.length === 1 || !!pp.potongan);
  return bentukKonversi ? Math.min(jml, rincianLunas) : jml;
}

/** Cicilan kaki bon = UANG PEMBAYARAN ASLI per grup pembayaran
 *  (pembayaran.jumlah grup itu), bukan porsi rincian alokasi.
 *  Rincian alokasi sudah dikurangi potongan yang direklasifikasi
 *  dari TU (mesin hitung.ts): TU 10jt dengan potongan 20rb di
 *  transaksi tertutup TU rinciannya tinggal 9.980.000, dan Jamalul
 *  menegaskan 22 Des TU-nya tetap 10jt — potongan tidak memotong
 *  uang TU/CASH yang tampil. Rincian hanya dipakai menentukan
 *  PORSI grup yang milik baris tampil (TU lintas siklus, editor
 *  mengeluarkan baris, Kontanan per transaksi), lalu porsi itu
 *  diskalakan ke uang asli grupnya:
 *  - TU: rincian TU baris tampil + potongan tertutup TU yang
 *    direklasifikasi dari TU itu = bagian TU asli siklus ini.
 *  - CASH/TF pelunasan: uang tunai asli grup (baris konversi
 *    tertutup TU hanya terhitung porsi teralokasinya, baris TU
 *    penyeimbang negatif mengurangi, saldo TU positif bukan uang
 *    tunai grup itu), dibagi sebanding rincian Lunas baris tampil.
 *  Kasus normal berpotongan ketemu: TU asli + CASH asli +
 *  POTONGAN = JUMLAH. Data lama dobel potongan (Bandi: uang penuh
 *  TU 10jt + CASH 5.920.000 tetapi potongan 20rb ikut tersimpan)
 *  tampil uang penuhnya dan kakiBon tidak menampilkan POTONGAN
 *  dobelnya. */
export function cicilanBonDariPembayaran(
  rows: BarisNota[], pembayaranMentah: Pembayaran[], alok: HasilAlokasi,
  payIds?: string[], bobotItem?: Map<string, number>,
): Cicilan[] {
  const kunciTampil = [...new Set(rows.map((r) => r.kunciItem).filter((k): k is string => !!k))];
  if (!kunciTampil.length) return [];
  // Baris pembayaran yang sama tidak boleh terhitung dua kali hanya
  // karena id-nya muncul dobel di array (screenshot Sugianto/Bg
  // 22 Des: TF 8.280.000 tampil -16.560.000, SISA -8.280.000).
  pembayaranMentah = barisHidup(pembayaranMentah);
  const pembayaran: Pembayaran[] = [];
  const idSudah = new Set<string>();
  for (const pp of pembayaranMentah) {
    if (idSudah.has(pp.id)) continue;
    idSudah.add(pp.id);
    pembayaran.push(pp);
  }
  const sahUang = idBarisUangPembayaran(pembayaran, alok);
  const bobot = (kunci: string) => bobotItem?.get(kunci) ?? 1;
  const alokItem = (kunci: string) => (kunci.startsWith('D:') ? alok.diluar : alok.trx).get(kunci.slice(2));
  const payById = new Map(pembayaran.map((pp) => [pp.id, pp]));
  const grupDari = (pp: Pembayaran) => pp.grup_id || pp.id;

  // Semua item alokasi (untuk porsi lintas siklus / di luar tampil).
  const semuaKunci: string[] = [
    ...[...alok.trx.keys()].map((id) => 'P:' + id),
    ...[...alok.diluar.keys()].map((id) => 'D:' + id),
  ];

  // Potongan yang direklasifikasi dari TU: baris pelunasan bertarget
  // tunggal berflag potongan sebesar total − potongan pada item yang
  // rinciannya TU (konversi tertutup TU). Potongan itu dikembalikan
  // ke pembayaran TU-nya agar TU tampil uang aslinya; potongan di
  // transaksi bersisa tidak ikut (barisnya sebesar sisa − potongan,
  // rincian TU-nya lebih kecil dari jumlah baris itu).
  const reklasPerPay = new Map<string, Map<string, number>>(); // kunciItem -> payId -> jumlah
  for (const kunci of semuaKunci) {
    const a = alokItem(kunci);
    if (!a || a.potongan <= 0) continue;
    const id = kunci.slice(2);
    const tuRincian = a.rincian.filter((x) => x.jenis === 'TU' && x.jumlah > 0);
    const tuTotal = tuRincian.reduce((s, x) => s + x.jumlah, 0);
    if (tuTotal <= 0) continue;
    const konversi = pembayaran.some((pp) => pp.niat === 'Lunas' && pp.potongan
      && (pp.target_ids ?? []).length === 1 && (pp.target_ids ?? [])[0] === id
      && ((pp.kind || 'P') === 'D') === kunci.startsWith('D:')
      && (Number(pp.jumlah) || 0) > 0 && (Number(pp.jumlah) || 0) >= a.jumlah - 1);
    if (!konversi) continue;
    const per = new Map<string, number>();
    for (const x of tuRincian) per.set(x.payId, (per.get(x.payId) ?? 0) + (a.potongan * x.jumlah) / tuTotal);
    reklasPerPay.set(kunci, per);
  }

  // Grup yang relevan: payIds lingkup pemanggil (siklus/aktif), atau
  // grup yang menyentuh baris tampil (rincian, penutup, target).
  const grupRelevan = new Set<string>();
  if (payIds?.length) {
    for (const id of payIds) { const pp = payById.get(id); if (pp) grupRelevan.add(grupDari(pp)); }
  } else {
    const tampilSet = new Set(kunciTampil);
    for (const kunci of kunciTampil) {
      const a = alokItem(kunci);
      for (const x of a?.rincian ?? []) { const pp = payById.get(x.payId); if (pp) grupRelevan.add(grupDari(pp)); }
      if (a?.lunasPayId) { const pp = payById.get(a.lunasPayId); if (pp) grupRelevan.add(grupDari(pp)); }
    }
    for (const pp of pembayaran) {
      const sisi = (pp.kind || 'P') === 'D' ? 'D:' : 'P:';
      if ((pp.target_ids ?? []).some((id) => tampilSet.has(sisi + id))) grupRelevan.add(grupDari(pp));
    }
  }

  const normMetode = (m: string | null | undefined) => {
    const v = (m || '').trim();
    if (/^tf$/i.test(v)) return 'TF';
    if (/^cash$/i.test(v)) return 'Cash';
    return v || 'Cash';
  };

  interface Sub { grup: string; jenis: string; tgl: string; metode: string; rows: Pembayaran[]; urutan: number }
  const subs: Sub[] = [];
  const subByKey = new Map<string, Sub>();
  const grupAdaLunas = new Set(pembayaran.filter((pp) => pp.niat === 'Lunas').map(grupDari));
  pembayaran.forEach((pp, urutan) => {
    const grup = grupDari(pp);
    if (!grupRelevan.has(grup)) return;
    // Saldo TU positif se-grup pelunasan bukan uang tunai grup itu,
    // tetapi cicilan bon transaksi yang ditutupnya: buang hanya bila
    // rinciannya tidak menyentuh baris tampil (bon siklus pelunasan
    // lama), pertahankan sebagai TU di bon siklus berikut yang
    // tertutup saldo itu (audit 22 Des: saldo warisan hilang).
    if (pp.niat === 'TU' && grupAdaLunas.has(grup) && (Number(pp.jumlah) || 0) > 0
      && !kunciTampil.some((kunci) => alokItem(kunci)?.rincian.some((x) => x.payId === pp.id))) return;
    let jenis = pp.niat === 'Lunas'
      || (pp.niat === 'TU' && (Number(pp.jumlah) || 0) < 0 && grupAdaLunas.has(grup))
      ? 'Lunas' : 'TU';
    if (!pp.niat) {
      // Baris tanpa niat (data sangat lama): jenis dari rinciannya.
      for (const kunci of semuaKunci) {
        const x = alokItem(kunci)?.rincian.find((r) => r.payId === pp.id);
        if (x) { jenis = x.jenis === 'Lunas' ? 'Lunas' : 'TU'; break; }
      }
    }
    const metode = normMetode(pp.metode);
    const tgl = pp.tgl || '';
    const key = [grup, jenis, metode, tgl].join('|');
    let sub = subByKey.get(key);
    if (!sub) { sub = { grup, jenis, tgl, metode, rows: [], urutan }; subByKey.set(key, sub); subs.push(sub); }
    sub.rows.push(pp);
  });

  // Penyeimbang negatif yang metode/tanggalnya beda dari baris cash
  // grupnya (data lama) tetap pengurang uang tunai grup itu, bukan
  // sub sendiri yang eksaknya ter-clamp 0 dan hilang.
  for (let i = subs.length - 1; i >= 0; i--) {
    const sub = subs[i];
    if (sub.jenis !== 'Lunas' || !sub.rows.length
      || !sub.rows.every((pp) => pp.niat === 'TU' && (Number(pp.jumlah) || 0) < 0)) continue;
    const tujuan = subs.find((x) => x !== sub && x.grup === sub.grup && x.jenis === 'Lunas'
      && x.rows.some((pp) => pp.niat === 'Lunas'));
    if (!tujuan) continue;
    tujuan.rows.push(...sub.rows);
    subs.splice(i, 1);
  }

  const rincianSub = (sub: Sub, jenisRincian: string, kunci: string) => {
    const ids = new Set(sub.rows.map((pp) => pp.id));
    return (alokItem(kunci)?.rincian ?? [])
      .filter((x) => x.jenis === jenisRincian && ids.has(x.payId))
      .reduce((s, x) => s + x.jumlah, 0);
  };

  // Baris uang asli satu sub-grup: hanya baris sah penjaga bersama
  // idBarisUangPembayaran (yatim/representasi dobel/penyeimbang
  // salinan sudah dibuang di sana, lintas metode/tanggal/sisi) DAN
  // uangnya milik baris tampil ini. Baris se-grup yang targetnya
  // item di luar bon (nama lain, item total 0 / tertutup TU tanpa
  // rincian Lunas) sah sebagai uang grupnya sendiri, tetapi bukan
  // uang bon ini: penyebut rincian hanya item tampil, jadi tanpa
  // saringan ini kelebihannya terbaca milik bon tampil dan TF
  // dobel (Sugianto/Bg 22 Des 06:21, sesudah Reload: grup
  // Pembayaran benar 8.280.000, Cetak Bon TF -16.560.000).
  // Baris tanpa target (warisan/penyeimbang) dan baris yang
  // rinciannya/penutupnya menyentuh baris tampil tetap milik bon.
  const tampilSet = new Set(kunciTampil);
  const milikBarisTampil = (pp: Pembayaran): boolean => {
    for (const kunci of kunciTampil) {
      const a = alokItem(kunci);
      if (a?.lunasPayId === pp.id || a?.rincian.some((x) => x.payId === pp.id)) return true;
    }
    const target = pp.target_ids ?? [];
    if (!target.length) return true;
    const sisi = (pp.kind || 'P') === 'D' ? 'D:' : 'P:';
    return target.some((id) => tampilSet.has(sisi + id));
  };
  // Regresi ae41f8e (22 Des, "kemarin tidak ada masalah"): sebelum
  // uang-asli-per-grup, cicilan murni rincian alokasi per item,
  // jadi baris pembayaran ekstra apa pun (yatim, salinan terhapus
  // di cache, nama lain se-grup, representasi dobel) menyumbang
  // Rp0. Sesudahnya uang asli dijumlah dari SEMUA baris grup dan
  // baris ekstra itu menggandakan TF. Batasnya dikembalikan:
  // uang asli hanya dari baris yang benar-benar teralokasi ke
  // item mana pun atau penutup item (kelebihan bayar satu baris
  // teralokasi sebagian, uang penuhnya tetap tampil), ditambah
  // penyeimbang negatif dan penanda Rp0. Potongan tetap tidak
  // memotong TU/CASH tampil (alasan ae41f8e, kasus Bandi).
  const teralokasiBon = new Set<string>();
  for (const peta of [alok.trx, alok.diluar]) {
    for (const a of peta.values()) {
      if (a.lunasPayId) teralokasiBon.add(a.lunasPayId);
      for (const x of a.rincian) if (x.jumlah !== 0) teralokasiBon.add(x.payId);
    }
  }
  const barisUangAsli = (sub: Sub): Pembayaran[] =>
    sub.rows.filter((pp) => sahUang.has(pp.id) && milikBarisTampil(pp)
      && (teralokasiBon.has(pp.id) || (Number(pp.jumlah) || 0) <= 0));

  interface Calon { sub: Sub; eksak: number; jumlah: number; sisa: number }
  const calon: Calon[] = [];
  for (const sub of subs) {
    const ids = new Set(sub.rows.map((pp) => pp.id));
    let eksak = 0;
    if (sub.jenis === 'TU') {
      const asli = barisUangAsli(sub).reduce((s, pp) => s + (Number(pp.jumlah) || 0), 0);
      let pembilang = 0; // bagian baris tampil (berbobot editor)
      let pembilangUtuh = 0;
      let penyebut = 0; // seluruh bagian TU ini di semua item
      for (const kunci of semuaKunci) {
        const bagian = rincianSub(sub, 'TU', kunci)
          + [...(reklasPerPay.get(kunci)?.entries() ?? [])]
            .filter(([payId]) => ids.has(payId)).reduce((s, [, v]) => s + v, 0);
        penyebut += bagian;
        if (kunciTampil.includes(kunci)) {
          pembilangUtuh += bagian;
          pembilang += bagian * bobot(kunci);
        }
      }
      if (penyebut > 0) {
        const diLuar = penyebut - pembilangUtuh;
        if (asli > penyebut && diLuar <= 0.5 && kunciTampil.every((k) => bobot(k) >= 1)) {
          eksak = asli; // kelebihan TU belum teralokasi milik bon ini
        } else {
          eksak = pembilang * Math.min(1, Math.max(0, asli) / penyebut);
          if (asli <= 0) eksak = pembilang; // jumlah baris hilang: rincian jadi cadangan
        }
      }
    } else {
      // Uang tunai asli grup pelunasan.
      let asli = 0;
      for (const pp of barisUangAsli(sub)) {
        asli += pp.niat === 'TU' ? (Number(pp.jumlah) || 0) : uangTunaiBarisLunas(pp, alok);
      }
      let pembilang = 0;
      let pembilangUtuh = 0;
      let penyebut = 0;
      for (const kunci of semuaKunci) {
        const bagian = rincianSub(sub, 'Lunas', kunci);
        penyebut += bagian;
        if (kunciTampil.includes(kunci)) { pembilangUtuh += bagian; pembilang += bagian * bobot(kunci); }
      }
      if (penyebut > 0) {
        if (asli > penyebut && (penyebut - pembilangUtuh > 0.5
          || kunciTampil.some((k) => bobot(k) < 1))) {
          // Kelebihan grup tidak bocor proporsional ke bon subset/
          // editor: porsi tampil hanya rincian tampilnya.
          eksak = pembilang;
        } else {
          eksak = asli > 0 ? (asli * pembilang) / penyebut : pembilang;
        }
      } else if (asli > 0 && payIds?.length
        && kunciTampil.every((k) => bobot(k) >= 1)
        && kunciTampil.some((k) => alokItem(k)?.lunas)) {
        // Uang pelunasan grup lingkup bon ini yang tidak teralokasi
        // (bayar kedua/kelebihan) tetap tampil, tetapi hanya bila
        // item tampil memang sudah lunas — baris orang lain/tanggal
        // terlalu awal yang menyentuh target tidak melahirkan
        // LUNAS palsu di bon yang alokasinya belum lunas.
        eksak = asli;
      }
      if (eksak < 0) eksak = 0;
    }
    const dekat = Math.round(eksak);
    if (Math.abs(eksak - dekat) < 1e-6) eksak = dekat; // float qty berkoma
    if (eksak > 0) calon.push({ sub, eksak, jumlah: Math.floor(eksak), sisa: eksak - Math.floor(eksak) });
  }

  // Pembulatan sisa-terbesar bersama: jumlah cicilan pas total
  // eksaknya (dibulatkan), tidak meleset beberapa rupiah.
  const target = Math.round(calon.reduce((s, c) => s + c.eksak, 0));
  let bagi = target - calon.reduce((s, c) => s + c.jumlah, 0);
  const urutSisa = [...calon].sort((p, q) => q.sisa - p.sisa || q.eksak - p.eksak || p.sub.urutan - q.sub.urutan);
  for (const c of urutSisa) {
    if (bagi <= 0) break;
    c.jumlah += 1;
    bagi -= 1;
  }

  const hasil: Cicilan[] = calon
    .filter((c) => c.jumlah > 0)
    .sort((p, q) => p.sub.tgl.localeCompare(q.sub.tgl)
      || (p.sub.jenis === q.sub.jenis ? p.sub.urutan - q.sub.urutan : p.sub.jenis === 'TU' ? -1 : 1))
    .map((c) => ({
      tgl: c.sub.tgl, metode: c.sub.metode, jumlah: c.jumlah, jenis: c.sub.jenis,
      payId: c.sub.rows[0]?.id,
    }));

  // Penanda pelunasan Rp0 (konversi TU penuh / potongan penuh, atau
  // editor mengeluarkan baris cash-nya): item tampil yang sudah
  // lunas tetapi grup penutupnya tidak menyumbang cicilan Lunas
  // tetap harus melahirkan LUNAS di kaki bon, bukan SISA 0.
  for (const kunci of kunciTampil) {
    if (bobot(kunci) <= 0) continue;
    const a = alokItem(kunci);
    if (!a?.lunas || !a.lunasPayId) continue;
    const pp = payById.get(a.lunasPayId);
    const grup = pp ? grupDari(pp) : a.lunasPayId;
    const adaCicilanGrup = calon.some((c) => c.sub.grup === grup && c.sub.jenis === 'Lunas' && c.jumlah > 0);
    if (adaCicilanGrup || hasil.some((c) => c.payId === a.lunasPayId && c.jenis === 'Lunas')) continue;
    hasil.push({ tgl: pp?.tgl || '', metode: normMetode(pp?.metode), jumlah: 0, jenis: 'Lunas', payId: a.lunasPayId });
  }
  return hasil;
}

/** Potongan milik satu grup pembayaran di tab Pembayaran menu Bon:
 *  jumlah potongan item yang ditutup pelunasan grup itu
 *  (lunasPayId-nya salah satu baris grup). Nominal grup tetap uang
 *  tunai asli; potongan tampil sebagai keterangan di bawahnya agar
 *  ketemu dengan total transaksi — sebelumnya grup hanya membawa
 *  nominal, jadi pelunasan berpotongan (termasuk data lama yang
 *  potongannya belum diperbaiki) terbaca kurang bayar tanpa
 *  penjelasan (Jamalul 22 Des). Kontanan yang dipecah per transaksi
 *  dibatasi itemnya sendiri (entriId) agar potongan orang lain
 *  tidak ikut; grup TU murni potongannya 0 karena potongan hanya
 *  lahir di pelunasan. */
export function potonganGrupPembayaran(payIds: string[], alok: HasilAlokasi, entriId?: string): number {
  const ids = new Set(payIds);
  let total = 0;
  for (const peta of [alok.trx, alok.diluar]) {
    for (const [id, a] of peta) {
      if (entriId && id !== entriId) continue;
      if (a.potongan > 0 && a.lunasPayId && ids.has(a.lunasPayId)) total += a.potongan;
    }
  }
  return Math.round(total);
}

/** Cicilan untuk baris yang TAMPIL sesudah editor Transaksi
 *  mengeluarkan sebagian baris: uang asli grup pembayaran,
 *  diskalakan sebanding bagian item yang masih tampil (Diluar
 *  banyak item yang dikeluarkan sebagian sub-barisnya). */
export function cicilanDariBarisTampil(
  rowsMentah: BarisNota[], rowsTampil: BarisNota[],
  alok: HasilAlokasi, pembayaran: Pembayaran[],
): Cicilan[] {
  const totalMentah = new Map<string, number>();
  for (const r of rowsMentah) if (r.kunciItem) totalMentah.set(r.kunciItem, (totalMentah.get(r.kunciItem) ?? 0) + totalBarisNota(r));
  const totalTampil = new Map<string, number>();
  for (const r of rowsTampil) if (r.kunciItem) totalTampil.set(r.kunciItem, (totalTampil.get(r.kunciItem) ?? 0) + totalBarisNota(r));
  const bobot = new Map<string, number>();
  for (const [kunci, mentah] of totalMentah) {
    bobot.set(kunci, mentah !== 0
      ? Math.max(0, Math.min(1, (totalTampil.get(kunci) ?? 0) / mentah))
      : (rowsTampil.some((r) => r.kunciItem === kunci) ? 1 : 0));
  }
  return cicilanBonDariPembayaran(rowsMentah, pembayaran, alok, undefined, bobot);
}

// Harga bayar pangkat (Jamalul 20 Des 20:11 WIB): potongan baris ini
// mengandung kelipatan Rp1.000 per kilo DAN harga bayarnya sendiri
// kelipatan Rp1.000, jadi tampilannya tidak pernah desimal (mis. harga
// 85.500 dipotong 1.000/kg = 84.500 tidak ditandai). Potongan Diluar
// banyak item bukan potongan per baris, jadi tidak melahirkan tanda.
/** Derivasi bersama bon + Penjualan (Jamalul 25 Des minta tanda yang
 *  sama muncul juga di Penjualan): satu fungsi agar angka pangkat di
 *  kedua menu tidak pernah beda. potonganPerBaris=false untuk Diluar
 *  banyak item — potongannya milik entri, bukan satu item. */
export function tandaHargaBayar(
  qty: number | null | undefined,
  harga: number | null | undefined,
  potongan: number,
  potonganPerBaris = true,
): string | undefined {
  const r = { qty, harga, potongan, potonganPerBaris };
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

export function hargaBayarPangkat(r: BarisNota): string | undefined {
  return tandaHargaBayar(r.qty, r.harga, r.potongan, !!r.potonganPerBaris);
}

/** POTONGAN yang tampil di kaki bon untuk baris/cicilan/tukar ini
 *  (null bila kaki tidak punya penutup). Jumlah bayar per baris
 *  diskalakan ke angka ini agar tidak melawan kaki pada data
 *  dobel potongan ala Bandi (baris berpotongan tetapi POTONGAN
 *  kaki 0 karena uang dibayar penuh). */
export function potonganTampilKaki(rowsTampil: BarisNota[], cicilan: Cicilan[], tukar: BarisTukar[] = []): number | null {
  const total = Math.round(rowsTampil.reduce((s, r) => s + totalBarisNota(r), 0));
  const pot = Math.round(rowsTampil.reduce((s, r) => s + r.potongan, 0));
  const bayar = Math.round(cicilan.filter((c) => c.jumlah > 0).reduce((s, c) => s + c.jumlah, 0));
  const adaLunas = cicilan.some((c) => c.jenis === 'Lunas');
  const tukarTotal = tukar.filter((t) => t.qty > 0 && t.harga > 0)
    .reduce((a, t) => a + Math.round(t.qty * t.harga), 0);
  if (!(bayar > 0 || tukarTotal > 0 || adaLunas)) return null;
  const sisaAkhir = total - pot - bayar - tukarTotal;
  const semuaBarisLunas = rowsTampil.length > 0 && rowsTampil.every((r) => r.lunas);
  const lunasPenuh = adaLunas && (sisaAkhir === 0
    || (tukarTotal === 0 && semuaBarisLunas && bayar <= total + 1 && bayar + pot >= total - 1));
  return lunasPenuh ? Math.max(0, total - (bayar + tukarTotal)) : pot;
}

/** Kaki bon aturan final Jamalul:
 *  - JUMLAH = total asli baris tampil (hanya bila baris > 1; satu
 *    transaksi tanpa JUMLAH).
 *  - Keterangan pembayaran (Jamalul 22 Des): TF, TU maupun Lunas,
 *    tampil "TF-dd/mm" tanpa tahun; TU Cash tampil "TU-dd/mm"
 *    tanpa tahun; Lunas Cash langsung tanggalnya saja.
 *    Pengelompokan nominal TU dan Lunas
 *    tetap terpisah walau keterangannya sama persis.
 *  - Baris pembayaran tampil bila cicilan > 1, atau ada tukar, atau
 *    belum lunas / kelebihan bayar; satu cicilan yang melunasi
 *    disembunyikan agar nominalnya tidak dobel dengan LUNAS, tetapi
 *    keterangannya (TF-tanggal / tanggal Lunas Cash) tampil kecil hitam
 *    di bawah kata LUNAS — pelunasan langsung tanpa TU sebelumnya
 *    tidak ada tanggalnya sama sekali di kaki bon (Jamalul 22 Des).
 *    Berlaku juga pelunasan Rp0 (potongan penuh / konversi TU) yang
 *    tanggal pelunasannya tidak tampil di baris cicilan mana pun.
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
  // Cicilan kini uang pembayaran ASLI (TU/CASH tidak dikurangi
  // potongan), jadi kaki ketemu sebagai TU + CASH + POTONGAN =
  // JUMLAH pada kasus normal. Data lama dobel potongan (Bandi
  // 13 Des, screenshot Jamalul 22 Des): uangnya dibayar PENUH
  // (TU 10jt + CASH 5.920.000 = JUMLAH 15.920.000) tetapi potongan
  // 20rb ikut tersimpan di baris tertutup TU — siklus begitu tetap
  // LUNAS sebesar uang penuhnya dan POTONGAN tampil hanya selisih
  // sebenarnya (JUMLAH − LUNAS = 0, tidak tampil), bukan SISA
  // sebesar potongan. Kelebihan bayar sungguhan (bayar > JUMLAH)
  // tetap SISA minus, dan pelunasan sebagian (bayar + potongan <
  // JUMLAH) tetap SISA; syarat semua baris lunas menjaga keduanya.
  // Pembulatan editor sub-baris Diluar bisa menggeser Rp1.
  // Tukar yang dipilih sesudah siklus lunas tidak boleh menyerap
  // POTONGAN menjadi LUNAS yang naik: toleransi dobel potongan
  // hanya tanpa tukar, selain itu kaki harus ketemu persis
  // (bayar + tukar + potongan = JUMLAH) atau SISA bertanda.
  const lunasPenuh = adaLunas && (sisaAkhir === 0
    || (tukarTotal === 0 && semuaBarisLunas && bayar <= total + 1
      && bayar + pot >= total - 1));

  if (rowsTampil.length > 1) out.push({ l: 'JUMLAH', v: formatAngka(total), tebal: true });

  const dmDari = (tgl: string) => (tgl.length >= 10 ? `${tgl.slice(8, 10)}/${tgl.slice(5, 7)}/${tgl.slice(2, 4)}` : formatTanggal(tgl));
  const dmTanpaTahun = (tgl: string) => (tgl.length >= 10
    ? `${tgl.slice(8, 10)}/${tgl.slice(5, 7)}`
    : formatTanggal(tgl).replace(/\/\d{2}$/, ''));
  // Keterangan pembayaran (Jamalul 22 Des): TF, TU maupun Lunas,
  // selalu "TF-dd/mm" tanpa tahun; TU Cash "TU-dd/mm" tanpa
  // tahun; Lunas Cash langsung tanggalnya saja.
  const labelBayar = (metode: string, tgl: string, jenis: string) => {
    const m = (metode || '').trim().toLowerCase();
    if (m === 'tf') return `TF-${dmTanpaTahun(tgl)}`;
    if (m === 'tukar') return `TUKAR-${dmDari(tgl)}`;
    if (jenis !== 'Lunas') return `TU-${dmTanpaTahun(tgl)}`;
    return dmDari(tgl);
  };
  interface GrupCicilan { jenis: string; metode: string; tgl: string; jumlah: number }
  const grup = new Map<string, GrupCicilan>();
  for (const c of cicilanValid) {
    // Jenis tetap bagian kunci pengelompokan: TU dan Lunas metode+
    // tanggal sama nominalnya tidak menyatu (TF sama-sama
    // TF-tanggal, Cash TU-tanggal vs tanggal Lunas).
    const jenis = c.jenis === 'Lunas' ? 'Lunas' : 'TU';
    const k = jenis + '|' + (c.metode || '').trim().toLowerCase() + '|' + c.tgl;
    const g = grup.get(k);
    if (g) g.jumlah += c.jumlah;
    else grup.set(k, { jenis, metode: c.metode || '', tgl: c.tgl, jumlah: c.jumlah });
  }
  // Pelunasan satu grup tidak dobel dengan LUNAS: baris cicilannya
  // disembunyikan, LUNAS saja yang tampil dengan keterangan
  // TF-tanggal / tanggal Lunas Cash kecil di bawahnya. TU dan cicilan
  // tanggal/metode berbeda tetap tampil sebagai penjelasan. Dua TU
  // tanggal sama tetap dua cicilan walau tergabung satu baris grup
  // (audit 21 Des).
  const grupCicilan = [...grup.values()];
  const sembunyikanCicilan = lunasPenuh && tukarValid.length === 0
    && (grupCicilan.length === 0
      || (grupCicilan.length === 1 && grupCicilan[0].jenis === 'Lunas'));
  if (!sembunyikanCicilan) {
    for (const g of grupCicilan) {
      out.push({ l: labelBayar(g.metode, g.tgl, g.jenis), v: '- ' + formatAngka(g.jumlah), red: true, kecil: true });
    }
  }
  // Keterangan pelunasan yang belum tampil di baris cicilan mana pun
  // (cicilan tunggal disembunyikan, atau penanda Rp0 konversi TU /
  // potongan penuh): tampil kecil hitam di bawah kata LUNAS saja
  // (Jamalul 22 Des), bukan sebaris LUNAS-tanggal; nominal satu kali.
  // TF tetap membawa awalan TF-, Lunas Cash tanggalnya saja.
  const tglCicilanTampil = new Set(sembunyikanCicilan ? []
    : grupCicilan.filter((g) => g.jenis === 'Lunas').map((g) => g.tgl));
  const labelLunasBelumTampil = [...new Map(cicilan
    .filter((c) => c.jenis === 'Lunas' && c.tgl && !tglCicilanTampil.has(c.tgl))
    .map((c) => [c.tgl + '|' + labelBayar(c.metode, c.tgl, c.jenis || 'Lunas'), { tgl: c.tgl, label: labelBayar(c.metode, c.tgl, c.jenis || 'Lunas') }])).values()]
    .sort((a, b) => a.tgl.localeCompare(b.tgl) || a.label.localeCompare(b.label));
  const tglLunasDiBawah = labelLunasBelumTampil.length
    ? labelLunasBelumTampil.map((x) => x.label).join(' · ') : undefined;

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
    // POTONGAN sebelum penutup: lunas sebesar selisih sebenarnya
    // JUMLAH − LUNAS (uang penuh data lama dobel potongan = 0,
    // tidak tampil), belum lunas sebesar potongan barisnya.
    const potTampil = lunasPenuh ? total - (bayar + tukarTotal) : pot;
    if (potTampil > 0) out.push({ l: 'Disc•', v: '- ' + formatAngka(potTampil), red: true, kecil: true });
    if (lunasPenuh) {
      out.push({ l: 'LUNAS', ...(tglLunasDiBawah ? { tglDiBawahLabel: tglLunasDiBawah } : {}), v: formatAngka(bayar + tukarTotal), tebal: true, warna: '#047857', lingkaran: true });
    } else {
      out.push({ l: 'SISA', v: formatAngka(sisaAkhir), tebal: true, ...(sisaAkhir < 0 ? { warna: '#be123c' } : {}) });
    }
  }
  for (let i = rowsTampil.length + out.length; i < 13; i++) out.push({ l: '', v: '' });
  return out;
}
