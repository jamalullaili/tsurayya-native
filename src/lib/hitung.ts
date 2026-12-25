import type { BarangMasuk, Diluar, PecahanNota, Pembayaran, PembayaranRincian, Pengirim, SetoranPengirim, TransaksiPengecer, UangMakanAbsen, UangMakanBayar } from './types';
import { formatAngka, formatRupiah } from './format';

// ============================================================================
// Perhitungan turunan mengikuti model web (index.html), HANYA dari data yang
// sudah dimuat dari Supabase — tidak menulis apa pun.
//
// Alokasi pembayaran pengecer/diluar dihitung ULANG persis cara web
// (alokasiNama() + alokasiInti() di index.html; data dibentuk seperti
// bentukState() di supabase-state.js):
//  - Web TIDAK memakai pembayaran_rincian untuk membaca alokasi. Rincian
//    adalah hasil tulis web (supabase-write.js); target pembayaran 'Lunas'
//    dibaca dari kolom target_ids pembayaran (uuid transaksi/diluar sesuai
//    kind pembayaran itu, seperti pemetaan bentukState).
//  - Pembayaran TU = saldo (lot) orang itu: otomatis menutup tagihan terbuka
//    tertua lebih dulu, TETAPI tagihan yang tertutup saldo TU berstatus TU,
//    bukan lunas. Satu pembayaran TU menandai seluruh siklus aktifnya TU.
//  - Pembayaran 'Lunas' menutup pool tagihannya (target_ids; atau semua
//    tagihan terbuka bila selectedScope — di data Supabase pembayaran Lunas
//    selalu selectedScope): memakai saldo TU dulu, lalu uangnya sendiri.
//    Kekurangan < Rp50.000 menjadi potongan bila flag potongan pembayaran
//    itu aktif. Sisa uang 'Lunas' tidak menjadi saldo.
//  - Status akhir per item mengikuti statusTransaksi() web; sisa mengikuti
//    sisaT()/sisaD() web (memakai alloc + potongan hasil alokasi ulang ini).
// ============================================================================

export type StatusBayar = 'Lunas' | 'TU' | 'Belum';
export interface Alokasi {
  jumlah: number;    // alloc web (t.bayar): pembayaran teralokasi ke item ini
  potongan: number;  // t.potongan web (dipertahankan hanya untuk item lunas)
  lunas: boolean;    // t.lunas web
  status: StatusBayar; // kata pertama statusTransaksi() web
  tgl: string | null;  // t.tanggal web: tgl pelunasan / pembayaran terakhir
  metode: string | null;
  rincian: Array<{ payId: string; tgl: string; jumlah: number; jenis: string }>; // rincianBayar web
  // Nomor siklus tagihan item ini (siklusNo web) — dipakai popup Bayar
  // untuk membatasi Riwayat pembayaran pada satu siklus, persis
  // riwayatBayarModal() web (8 Des 12:47).
  siklusNo: number | null;
  // Id pembayaran yang MENUTUP item ini (lunasPay web) — dipakai
  // tombol Edit Bayar agar membuka grup pelunasan yang benar, bukan
  // pembayaran TU yang kebetulan terakhir menyentuh item (kasus
  // Haryanto 8 Des 23:32: item tertutup TU di dalam pool pelunasan
  // rinciannya hanya berisi TU, jadi pencarian dari rincian salah
  // membuka edit TU).
  lunasPayId: string | null;
}
export interface HasilAlokasi {
  trx: Map<string, Alokasi>;
  diluar: Map<string, Alokasi>;
  // c.ids web: urutan id item yang disentuh tiap pembayaran — dipakai layar
  // Bon untuk merinci pembayaran, sama seperti pembayaranBonList() web.
  perBayar: Map<string, string[]>;
  // c.siklusNos web: nomor siklus yang disentuh tiap pembayaran.
  siklusBayar: Map<string, number[]>;
}

// Baris soft-delete (dihapus=true) TIDAK PERNAH ikut hitungan,
// walau array mentahnya datang dari cache lama yang tersimpan
// sebelum baris itu dihapus (Sugianto/Bg 22 Des: pembayaran TF
// aktif hanya satu 8.280.000, dua lain dihapus=true, tetapi bon
// di HP tampil TF -16.560.000). Sumber data memang menyaring
// dihapus=false, derivasi menyaring lagi sebagai penjaga kedua.
// Referensi array dipertahankan bila tidak ada yang terhapus agar
// cache alokasi/kecepatan tidak berubah.
export const barisHidup = <T extends { dihapus?: boolean | null }>(rows: T[]): T[] =>
  rows.some((r) => r.dihapus === true) ? rows.filter((r) => r.dihapus !== true) : rows;

export const kunciNama = (n: string | null | undefined) => (n || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
/**
 * Label tampil surat pengirim/centengan: bila nama yang sama punya
 * lebih dari satu surat di hari yang sama, tiap surat diberi tanda
 * Romawi dalam kurung menurut urutan masuknya — "Nama (I)",
 * "Nama (II)" (Jamalul 24 Des 21:53). Nama tersimpan tetap nama
 * asli yang sama; tanda ini HANYA tampilan, tidak pernah disimpan
 * atau dipakai sebagai kunci. Satu surat = tanpa tanda; tersisa
 * satu sesudah penghapusan = tanda hilang sendiri.
 */
export function labelSuratMap(
  daftar: Array<{ id: string; nama?: string | null; hari?: string | null; id_lama?: string | null }>,
): Map<string, string> {
  const grup = new Map<string, typeof daftar>();
  daftar.forEach((p, i) => {
    const k = `${p.hari ?? ''}|${kunciNama(p.nama)}`;
    if (!grup.has(k)) grup.set(k, []);
    grup.get(k)!.push({ ...p, _i: i } as any);
  });
  const out = new Map<string, string>();
  for (const rows of grup.values()) {
    const urut = [...rows].sort((a: any, b: any) =>
      (Number(a.id_lama) || a._i + 1) - (Number(b.id_lama) || b._i + 1) || a._i - b._i);
    urut.forEach((p, i) => {
      const nama = (p.nama || '').trim();
      out.set(p.id, rows.length > 1 ? `${nama} (${ROMAWI[i] ?? i + 1})` : nama);
    });
  }
  return out;
}

/** Nama induk bon: "Klowor (Hj. NN)" dan "Tibi (Hj. NN)" satu bon
 *  dengan "Hj. NN" (Jamalul 18 Des; kurung, bukan garis miring, karena
 *  ada nama asli bergaris miring seperti "B. Mar / P. De").
 *  Tanpa kurung di akhir, namanya sendiri. */
export const namaInduk = (n: string | null | undefined) => {
  const t = (n || '').trim();
  const m = t.match(/\(([^()]+)\)\s*$/);
  return m && t.slice(0, m.index).trim() ? m[1].trim() : t;
};
export const kunciGrup = (n: string | null | undefined) =>
  namaInduk(n).toLowerCase().replace(/[^a-z0-9]+/g, '');
export const isLapak = (t: TransaksiPengecer) => String(t.jenis || '').startsWith('Lapak');

/** totalD() web: nominal langsung, atau Σ berat × harga item rincian.
 *  Dibulatkan ke rupiah bulat PER ENTRI Diluar (bukan per item):
 *  qty berkoma hasil float-nya bisa 909.499,999… dan sisa/alokasi
 *  tidak boleh membawa pecahan rupiah. */
export function totalDiluar(x: Diluar): number {
  if (x.mode === 'nominal') return Math.round(Number(x.nominal) || 0);
  const items = x.items || [];
  if (!items.length) return Math.round(Number(x.nominal) || 0);
  return Math.round(items.reduce((s, i) => s + (Number(i.berat ?? i.qty) || 0) * (Number(i.harga) || 0), 0));
}

/** rincian() web untuk baris Diluar. */
export function rincianDiluar(x: Diluar): string {
  if (x.mode === 'nominal') return 'Nominal langsung';
  if (!x.items || !x.items.length) return '-';
  return x.items
    .map((i) => `${i.nama ? i.nama + ' ' : ''}${(Number(i.berat ?? i.qty) || 0).toLocaleString('id-ID')} kg × Rp ${(Number(i.harga) || 0).toLocaleString('id-ID')}`)
    .join(' + ');
}

// --- Mesin alokasiInti() web untuk satu nama (gabungan Pengecer + Diluar) ---
interface PayNama {
  id: string; idNum: number; tgl: string; jumlah: number; metode: string;
  niat: 'TU' | 'Lunas'; potongan: boolean; targetIds: string[]; selectedScope: boolean;
  ids: string[]; siklusNos: number[];
  // kind sisi pembayaran + ikatan item mentah dari target_ids (untuk
  // perlakuan khusus Kontanan: TU pun bisa terikat ke satu transaksi).
  // ikatMentah = target_ids mentah terisi SEBELUM disaring item yang
  // masih ada: target yang sudah terhapus tetap ikatan, bukan warisan
  // tanpa ikatan yang boleh mengalir ke Kontanan lain.
  kind: 'P' | 'D'; ikatIds: string[]; ikatMentah: boolean;
}
interface ItemInti {
  id: string; idNum: number; hari: string; total: number;
  alloc: number; potongan: number; lunas: boolean;
  lunasPay: PayNama | null; lastPay: PayNama | null; siklusNo: number | null;
  rincianBayar: Array<{ payId: string; tgl: string; jumlah: number; jenis: string }>;
  siklusTU?: boolean; tuMetodeSiklus?: string;
}

function alokasiIntiNama(items: ItemInti[], pays: PayNama[]): void {
  const lots: Array<{ c: PayNama; sisa: number }> = [];
  type Siklus = { no: number; trxIds: string[]; hasTU: boolean; tuMetode: string };
  const siklus: Siklus[] = [];
  let aktif: Siklus | null = null;
  const dibuat = new Set<string>();
  const bukaSiklus = () => {
    aktif = { no: siklus.length + 1, trxIds: [], hasTU: false, tuMetode: 'Cash' };
    siklus.push(aktif);
    return aktif;
  };
  const ikut = (t: ItemInti, c: PayNama) => {
    if (!c.ids.some((id) => String(id) === String(t.id))) c.ids.push(t.id);
    t.lastPay = c;
  };
  const sisaOf = (t: ItemInti) => Math.max(0, t.total - t.alloc);
  const pakaiLot = (t: ItemInti) => {
    if (t.siklusNo == null || t.lunas) return;
    let butuh = sisaOf(t);
    for (const l of lots) {
      if (butuh <= 0) break;
      if (l.sisa <= 0) continue;
      const p = Math.min(l.sisa, butuh);
      l.sisa -= p; butuh -= p; t.alloc += p;
      t.rincianBayar.push({ payId: l.c.id, tgl: l.c.tgl, jumlah: p, jenis: l.c.niat });
      ikut(t, l.c);
      if (!l.c.siklusNos.includes(t.siklusNo)) l.c.siklusNos.push(t.siklusNo);
    }
  };
  const bagiSaldoKeOpen = () => {
    items.filter((t) => !t.lunas && dibuat.has(String(t.id))).forEach(pakaiLot);
  };
  type Ev = { k: string; tipe: 0 | 1; t?: ItemInti; c?: PayNama };
  const kejadian: Ev[] = [
    ...items.map((t): Ev => ({ k: t.hari || '', tipe: 0, t })),
    ...pays.map((c): Ev => ({ k: c.tgl || '', tipe: 1, c })),
  ].sort((a, b) => a.k.localeCompare(b.k) || a.tipe - b.tipe ||
    ((a.t ? a.t.idNum : a.c!.idNum) - (b.t ? b.t.idNum : b.c!.idNum)));

  for (const ev of kejadian) {
    if (ev.tipe === 0) {
      const t = ev.t!;
      if (!aktif) bukaSiklus();
      aktif!.trxIds.push(t.id); t.siklusNo = aktif!.no; dibuat.add(String(t.id));
      pakaiLot(t);
      continue;
    }
    const c = ev.c!;
    if (c.niat !== 'Lunas') {
      if (c.jumlah < 0) {
        let kurang = -c.jumlah;
        for (let i = lots.length - 1; i >= 0 && kurang > 0; i--) {
          const p = Math.min(lots[i].sisa, kurang);
          lots[i].sisa -= p; kurang -= p;
        }
        continue;
      }
      if (c.jumlah === 0) continue;
      // Pembayaran TU: menjadi saldo; seluruh siklus aktif berstatus TU.
      if (!aktif) bukaSiklus();
      aktif!.hasTU = true;
      aktif!.tuMetode = c.metode || aktif!.tuMetode || 'Cash';
      if (!c.siklusNos.includes(aktif!.no)) c.siklusNos.push(aktif!.no);
      if (c.jumlah > 0) lots.push({ c, sisa: c.jumlah });
      bagiSaldoKeOpen();
      continue;
    }
    // Pembayaran 'Lunas': menutup pool targetnya (atau semua yang terbuka
    // bila tanpa target), memakai saldo TU dulu lalu uangnya sendiri.
    const hasTarget = c.selectedScope === true || c.targetIds.length > 0;
    const pool = items.filter((t) => !t.lunas && dibuat.has(String(t.id)) &&
      (!hasTarget || c.targetIds.some((id) => String(id) === String(t.id))));
    if (pool.length === 0) continue;
    const need = pool.reduce((s, t) => s + sisaOf(t), 0);
    const saldoTotal = lots.reduce((s, l) => s + l.sisa, 0);
    let uang = c.jumlah;
    const available = saldoTotal + uang;
    // Batas potongan < Rp50.000 dari web DILEPAS di aplikasi atas
    // keputusan Jamalul 8 Des 18:50: qty besar dengan kurang bayar
    // Rp1.000/kg bisa membuat selisih sah di atas 50rb.
    const potonganOk = !!c.potongan && (need - available) > 0;
    for (const t of pool) {
      // Item yang sudah tertutup TU penuh sebelum pembayaran ini:
      // pelunasannya bisa membawa potongan (permintaan Jamalul
      // 8 Des 20:00) — ditangani setelah item ditandai lunas di bawah.
      const tertutupTU = sisaOf(t) <= 0 && t.alloc > 0;
      let butuh = sisaOf(t);
      for (const l of lots) {
        if (butuh <= 0) break;
        if (l.sisa <= 0) continue;
        const p = Math.min(l.sisa, butuh);
        l.sisa -= p; butuh -= p; t.alloc += p;
        t.rincianBayar.push({ payId: l.c.id, tgl: l.c.tgl, jumlah: p, jenis: l.c.niat });
        ikut(t, l.c);
        if (aktif && !l.c.siklusNos.includes(aktif.no)) l.c.siklusNos.push(aktif.no);
      }
      if (butuh > 0 && uang > 0) {
        const p = Math.min(butuh, uang);
        uang -= p; butuh -= p; t.alloc += p;
        t.rincianBayar.push({ payId: c.id, tgl: c.tgl, jumlah: p, jenis: 'Lunas' });
        ikut(t, c);
        if (aktif && !c.siklusNos.includes(aktif.no)) c.siklusNos.push(aktif.no);
      }
      if (butuh > 0 && potonganOk) { t.potongan = butuh; butuh = 0; }
      if (butuh <= 0) {
        t.lunas = true; t.lunasPay = c;
        ikut(t, c);
        if (aktif && !c.siklusNos.includes(aktif.no)) c.siklusNos.push(aktif.no);
        // Pelunasan item tertutup TU dengan potongan: pembayaran
        // penutup bertarget tunggal ini membawa jumlah = total -
        // potongan, jadi selisihnya direklasifikasi dari alokasi TU
        // menjadi potongan (uang lot tidak kembali ke saldo —
        // potongan adalah penghapusan, seperti potongan biasa).
        if (tertutupTU && c.potongan && c.targetIds.length === 1 && String(c.targetIds[0]) === String(t.id)) {
          const discTU = t.total - (Number(c.jumlah) || 0);
          if (discTU > 0) {
            let potong = discTU;
            for (let i = t.rincianBayar.length - 1; i >= 0 && potong > 0; i--) {
              const r = t.rincianBayar[i];
              if (r.jenis !== 'TU') continue;
              const p = Math.min(r.jumlah, potong);
              r.jumlah -= p; t.alloc -= p; potong -= p;
            }
            t.potongan = discTU - potong;
            t.rincianBayar = t.rincianBayar.filter((r) => r.jumlah > 0);
          }
        }
      }
    }
    if (pool.length && pool.every((t) => t.lunas)) {
      // Pelunasan penuh pool mematikan penanda TU siklus asal pool itu.
      const terdampak = new Set(pool.map((t) => t.siklusNo).filter((no) => no != null));
      siklus.forEach((sc) => { if (terdampak.has(sc.no)) sc.hasTU = false; });
      if (aktif) {
        const sisaIds: string[] = aktif.trxIds.filter((id: string) => !items.find((t) => String(t.id) === String(id))!.lunas);
        if (sisaIds.length) {
          const baru: Siklus = { no: siklus.length + 1, trxIds: sisaIds, hasTU: false, tuMetode: 'Cash' };
          siklus.push(baru);
          sisaIds.forEach((id: string) => { const tr = items.find((t) => String(t.id) === String(id))!; tr.siklusNo = baru.no; });
          aktif.trxIds = aktif.trxIds.filter((id) => !sisaIds.includes(id));
          aktif = baru;
        } else {
          aktif = null;
        }
      }
    }
  }

  // Status akhir web: satu TU menandai seluruh transaksi pada siklus itu.
  const siklusByNo = new Map(siklus.map((sc) => [sc.no, sc]));
  for (const t of items) {
    const sc = t.siklusNo != null ? siklusByNo.get(t.siklusNo) : undefined;
    t.siklusTU = !!(sc && sc.hasTU);
    t.tuMetodeSiklus = sc?.tuMetode;
  }
}

function buatAlokasiInti(
  pembayaran: Pembayaran[],
  trx: TransaksiPengecer[],
  diluar: Diluar[],
): HasilAlokasi {
  const out: HasilAlokasi = { trx: new Map(), diluar: new Map(), perBayar: new Map(), siklusBayar: new Map() };
  const idNum = (idLama: string | null | undefined, idx: number) => Number(idLama) || idx + 1;

  // Item per nama: trxNama() (non-Lapak) + trxNamaD() web.
  const itemTrx = new Map<string, ItemInti>();
  trx.forEach((t, i) => {
    if (isLapak(t)) return;
    itemTrx.set(t.id, {
      id: t.id, idNum: idNum(t.id_lama, i), hari: t.hari || '', total: Number(t.total) || 0,
      alloc: 0, potongan: 0, lunas: false, lunasPay: null, lastPay: null, siklusNo: null, rincianBayar: [],
    });
  });
  const itemDil = new Map<string, ItemInti>();
  diluar.forEach((x, i) => {
    itemDil.set(x.id, {
      id: x.id, idNum: idNum(x.id_lama, i), hari: x.hari || '', total: totalDiluar(x),
      alloc: 0, potongan: 0, lunas: false, lunasPay: null, lastPay: null, siklusNo: null, rincianBayar: [],
    });
  });

  // Pembayaran per nama seperti bentukState(): abaikan kind 'L'; niat dari
  // kolom niat; target_ids (uuid) hanya untuk 'Lunas' dan hanya id dari sisi
  // kind pembayaran itu. Pelunasan warisan web yang target_ids-nya kosong
  // sama sekali menutup pool tagihan terbuka orang itu (selectedScope
  // false); target_ids terisi tetapi itemnya sudah tidak ada TIDAK
  // dialirkan ke tagihan lain (selectedScope tetap true, pool kosong).
  const paysByNama = new Map<string, PayNama[]>();
  pembayaran.forEach((p, i) => {
    const kind = p.kind || 'P';
    if (kind === 'L') return;
    if (kind !== 'P' && kind !== 'D') return;
    const k = kunciGrup(p.nama);
    if (!k) return;
    const niat: 'TU' | 'Lunas' = p.niat === 'Lunas' ? 'Lunas' : 'TU';
    const targetSet = kind === 'D' ? itemDil : itemTrx;
    const targetIds = niat === 'Lunas'
      ? (p.target_ids || []).filter((u) => targetSet.has(u))
      : [];
    if (!paysByNama.has(k)) paysByNama.set(k, []);
    paysByNama.get(k)!.push({
      id: p.id, idNum: idNum(p.id_lama, i), tgl: p.tgl || '', jumlah: Number(p.jumlah) || 0,
      metode: p.metode || 'Cash', niat, potongan: !!p.potongan, targetIds,
      selectedScope: niat === 'Lunas' && (p.target_ids ?? []).length > 0, ids: [], siklusNos: [],
      kind: kind as 'P' | 'D',
      ikatIds: (p.target_ids || []).filter((u) => targetSet.has(u)),
      ikatMentah: (p.target_ids ?? []).length > 0,
    });
  });
  for (const list of paysByNama.values()) {
    list.sort((a, b) => a.tgl.localeCompare(b.tgl) || a.idNum - b.idNum);
  }

  // alokasiNama() web per nama: gabungan P + D diurutkan hari lalu id_lama.
  const namaSet = new Set<string>([...paysByNama.keys()]);
  for (const t of trx) { const k = kunciGrup(t.pengecer); if (k && !isLapak(t)) namaSet.add(k); }
  for (const x of diluar) { const k = kunciGrup(x.nama); if (k) namaSet.add(k); }
  for (const k of namaSet) {
    // PERLAKUAN KHUSUS "Kontanan" (keputusan Jamalul 8 Des 16:19):
    // Kontanan BUKAN satu orang — orangnya berbeda-beda tiap transaksi.
    // Jadi tiap transaksi Kontanan berdiri sendiri: mesin alokasi
    // dijalankan per item, dan pembayaran hanya berlaku ke item yang
    // terikat dengannya (Lunas lewat target_ids; TU lewat ikatan yang
    // disimpan aplikasi di target_ids). Pembayaran warisan tanpa
    // ikatan (TU maupun pelunasan) berjalan ke item-item sisi itu dari
    // yang tertua seperlunya (mesin membatasi sebesar sisa tiap item),
    // sama seperti web yang menggabungkan Kontanan. Target mentah
    // terisi tetapi itemnya sudah terhapus BUKAN warisan: uangnya
    // tidak mengalir ke Kontanan lain (orangnya berbeda).
    if (k === 'kontanan') {
      const itemP = [...itemTrx.values()].filter((t) => {
        const src = trx.find((x) => x.id === t.id);
        return src && kunciNama(src.pengecer) === 'kontanan';
      });
      const itemD = [...itemDil.values()].filter((t) => {
        const src = diluar.find((x) => x.id === t.id);
        return src && kunciNama(src.nama) === 'kontanan';
      });
      const subsPerItem = new Map<string, PayNama[]>();
      for (const c of paysByNama.get(k) ?? []) {
        const sideItems = (c.kind === 'D' ? itemD : itemP).slice()
          .sort((a, b) => a.hari.localeCompare(b.hari) || a.idNum - b.idNum);
        const bound = c.niat === 'Lunas' ? c.targetIds : c.ikatIds;
        let targets = bound.length ? sideItems.filter((t) => bound.includes(t.id)) : [];
        if (!targets.length && !c.ikatMentah) {
          // Warisan tanpa ikatan: item tertua seperlunya saja, agar
          // sub bernilai 0 tidak menandai item berikutnya lunas/TU.
          let perlu = Math.max(0, c.jumlah);
          targets = sideItems.filter((t) => {
            if (perlu <= 0) return false;
            perlu -= t.total;
            return true;
          });
          if (!targets.length && c.jumlah > 0 && sideItems.length) targets = [sideItems[0]];
        }
        if (!targets.length) continue;
        let sisaUang = c.jumlah;
        targets.forEach((t, idx) => {
          const terakhir = idx === targets.length - 1;
          const beri = terakhir ? sisaUang : Math.min(sisaUang, t.total);
          sisaUang -= Math.min(sisaUang, t.total);
          // Sub bernilai 0 pada sebaran multi-item dilewati: di mesin,
          // TU sekecil apa pun menandai siklus item itu TU dan
          // pelunasan 0 menandai item tertutup TU sebagai lunas,
          // padahal uangnya tidak sampai ke item tersebut.
          if (beri <= 0 && targets.length > 1) return;
          const sub: PayNama = {
            ...c, jumlah: Math.max(0, beri), targetIds: [t.id], ikatIds: [t.id],
            ids: [], siklusNos: [], potongan: terakhir ? c.potongan : false,
          };
          if (!subsPerItem.has(t.id)) subsPerItem.set(t.id, []);
          subsPerItem.get(t.id)!.push(sub);
        });
      }
      for (const t of [...itemP, ...itemD]) {
        const subs = subsPerItem.get(t.id) ?? [];
        if (subs.length) alokasiIntiNama([t], subs);
        for (const c of subs) {
          out.perBayar.set(c.id, [...new Set([...(out.perBayar.get(c.id) ?? []), ...c.ids])]);
          out.siklusBayar.set(c.id, [...new Set([...(out.siklusBayar.get(c.id) ?? []), ...c.siklusNos])]);
        }
      }
      continue;
    }
    const gab: ItemInti[] = [
      ...[...itemTrx.values()].filter((t) => {
        const src = trx.find((x) => x.id === t.id);
        return src && kunciGrup(src.pengecer) === k;
      }),
      ...[...itemDil.values()].filter((t) => {
        const src = diluar.find((x) => x.id === t.id);
        return src && kunciGrup(src.nama) === k;
      }),
    ].sort((a, b) => a.hari.localeCompare(b.hari) || a.idNum - b.idNum);
    if (gab.length) alokasiIntiNama(gab, paysByNama.get(k) ?? []);
    for (const c of paysByNama.get(k) ?? []) { out.perBayar.set(c.id, [...c.ids]); out.siklusBayar.set(c.id, [...c.siklusNos]); }
  }

  const hasilItem = (t: ItemInti): Alokasi => {
    let status: StatusBayar;
    let tgl: string | null;
    let metode: string | null;
    if (t.lunas) {
      status = 'Lunas';
      tgl = t.lunasPay ? t.lunasPay.tgl || null : null;
      metode = (t.lastPay && t.lastPay.metode) || (t.lunasPay && t.lunasPay.metode) || 'Cash';
    } else if (t.alloc > 0 || t.siklusTU) {
      status = 'TU';
      tgl = t.lastPay ? t.lastPay.tgl || null : null;
      metode = (t.lastPay && t.lastPay.metode) || t.tuMetodeSiklus || 'Cash';
    } else {
      status = 'Belum'; tgl = null; metode = null;
    }
    return {
      jumlah: t.alloc, potongan: t.lunas ? t.potongan : 0, lunas: t.lunas,
      status, tgl, metode, rincian: t.rincianBayar.map((r) => ({ ...r })),
      siklusNo: t.siklusNo,
      lunasPayId: t.lunas && t.lunasPay ? t.lunasPay.id : null,
    };
  };
  for (const t of itemTrx.values()) out.trx.set(t.id, hasilItem(t));
  for (const t of itemDil.values()) out.diluar.set(t.id, hasilItem(t));
  return out;
}

/**
 * buatAlokasi dengan cache argumen terakhir — perbaikan kecepatan
 * 8 Des 04:19: mesin alokasi berjalan di atas SELURUH riwayat dan dulu
 * dihitung ulang oleh setiap layar setiap kali fokus, padahal datanya
 * sama (ambilTabel kini bercache sehingga referensi array-nya stabil).
 * Bila ketiga array-nya sama persis dengan hitungan sebelumnya, hasil
 * sebelumnya dipakai lagi — pindah menu jadi terasa instan.
 */
const cacheAlokasiList: Array<{ p: Pembayaran[]; t: TransaksiPengecer[]; d: Diluar[]; hasil: HasilAlokasi }> = [];
export function buatAlokasi(
  pembayaran: Pembayaran[],
  trx: TransaksiPengecer[],
  diluar: Diluar[],
): HasilAlokasi {
  pembayaran = barisHidup(pembayaran); trx = barisHidup(trx); diluar = barisHidup(diluar);
  const kena = cacheAlokasiList.find((c) => c.p === pembayaran && c.t === trx && c.d === diluar);
  if (kena) return kena.hasil;
  const hasil = buatAlokasiInti(pembayaran, trx, diluar);
  cacheAlokasiList.unshift({ p: pembayaran, t: trx, d: diluar, hasil });
  if (cacheAlokasiList.length > 6) cacheAlokasiList.pop();
  return hasil;
}

/**
 * Peta bayar Lapak persis bentukState() web: untuk transaksi Lapak, nilai
 * bayar = jumlah pada pembayaran_rincian jenis 'L' untuk transaksi itu,
 * atau total transaksi bila tidak ada rinciannya. Lapak TIDAK ikut mesin
 * alokasi (trxNama web menyingkirkan Lapak), jadi tanpa peta ini bayar
 * Lapak terbaca 0 dan Laba per bulan meleset pada hari yang basisnya
 * "bayar" (semua lunas) — inilah sisa selisih laba Dashboard vs web yang
 * dilaporkan Jamalul 7 Des 23:31.
 */
export function buatLapakBayar(rincian: PembayaranRincian[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of barisHidup(rincian)) {
    // Satu transaksi Lapak bisa punya beberapa baris rincian 'L'
    // (pembayaran pecah): bayarnya jumlah SEMUA baris itu, bukan
    // baris terakhir yang menimpa baris sebelumnya.
    if (r.jenis_transaksi === 'L' && r.transaksi_id) {
      map.set(r.transaksi_id, (map.get(r.transaksi_id) ?? 0) + (Number(r.jumlah) || 0));
    }
  }
  return map;
}

/** Nilai "bayar" satu transaksi seperti t.bayar web setelah normalizeTrx. */
export function bayarTrx(t: TransaksiPengecer, alok: HasilAlokasi, lapakBayar?: Map<string, number>): number {
  if (isLapak(t)) return lapakBayar?.get(t.id) ?? (Number(t.total) || 0);
  return alok.trx.get(t.id)?.jumlah ?? 0;
}

/** sisaT() web. Lapak selalu 0; item lunas 0; selain itu total − alloc − potongan. */
export function sisaTrx(t: TransaksiPengecer, alok: HasilAlokasi): number {
  if (isLapak(t)) return 0;
  const a = alok.trx.get(t.id);
  if (a?.lunas) return 0;
  return Math.max(0, (Number(t.total) || 0) - (a?.jumlah ?? 0) - (a?.potongan ?? 0));
}
/** sisaD() web. */
export function sisaDiluar(x: Diluar, alok: HasilAlokasi): number {
  const a = alok.diluar.get(x.id);
  if (a?.lunas) return 0;
  return Math.max(0, totalDiluar(x) - (a?.jumlah ?? 0) - (a?.potongan ?? 0));
}
/** statusTransaksi() web (kata pertamanya). Lapak diperlakukan lunas seperti sebelumnya. */
export function statusTrx(t: TransaksiPengecer, alok: HasilAlokasi): StatusBayar {
  if (isLapak(t)) return 'Lunas';
  return alok.trx.get(t.id)?.status ?? 'Belum';
}
export function statusDiluar(x: Diluar, alok: HasilAlokasi): StatusBayar {
  return alok.diluar.get(x.id)?.status ?? 'Belum';
}

// ---------- Helper popup Bayar/Edit Bayar (murni, diuji harness) ----------
// Kunci item di sini selalu berkualifikasi sisi: 'P'+id / 'D'+id.

/** Baris TU saldo positif se-grup pelunasan: bukan uang tunai grup itu
 *  dan alirannya ke transaksi berikutnya bukan subjek grup ini. */
export function idSaldoTuGrup(rowsMentah: Pembayaran[]): Set<string> {
  const rows = barisHidup(rowsMentah);
  return new Set(rows.some((r) => r.niat === 'Lunas')
    ? rows.filter((r) => r.niat === 'TU' && (Number(r.jumlah) || 0) > 0).map((r) => r.id)
    : []);
}

/** Item yang benar-benar ditutup/disentuh satu grup pembayaran menurut
 *  alokasi penuh — bukan hanya target_ids. Grup warisan web (pelunasan
 *  maupun TU tanpa target_ids, Kontanan warisan) tidak mencentang apa
 *  pun bila hanya target_ids yang dibaca (audit 21 Des temuan 2),
 *  padahal mesin tahu item mana yang ditutupnya: dari perBayar,
 *  rincian item, dan pembayaran penutup item (lunasPayId, untuk baris
 *  konversi TU yang rinciannya hanya TU). Baris TU saldo se-grup
 *  pelunasan dikecualikan: alirannya milik transaksi berikutnya. */
export function kunciItemGrup(rowsMentah: Pembayaran[], alokPenuh: HasilAlokasi): Set<string> {
  const rows = barisHidup(rowsMentah);
  const ids = new Set(rows.map((r) => r.id));
  const saldo = idSaldoTuGrup(rows);
  const kunci = new Set<string>();
  for (const r of rows) {
    if (saldo.has(r.id)) continue;
    const side = r.kind === 'D' ? 'D' : 'P';
    for (const id of r.target_ids ?? []) kunci.add(side + id);
    for (const id of alokPenuh.perBayar.get(r.id) ?? []) kunci.add(side + id);
  }
  const pindai = (peta: Map<string, Alokasi>, side: 'P' | 'D') => peta.forEach((a, id) => {
    if (a.lunasPayId && ids.has(a.lunasPayId)) kunci.add(side + id);
    if (a.rincian.some((x) => ids.has(x.payId) && !saldo.has(x.payId))) kunci.add(side + id);
  });
  pindai(alokPenuh.trx, 'P');
  pindai(alokPenuh.diluar, 'D');
  return kunci;
}

/** Potongan per item milik satu grup, HANYA untuk item tercentang:
 *  potongan item yang tidak tercentang tidak boleh ikut terisi di form
 *  edit (audit 21 Des temuan 2). Atribusi: pembayaran penutup item
 *  grup ini, rincian grup ini di item itu, atau item lunas yang
 *  ditarget grup ini. */
export function discGrup(rowsMentah: Pembayaran[], alokPenuh: HasilAlokasi, tercentang: Set<string>): Map<string, number> {
  const rows = barisHidup(rowsMentah);
  const ids = new Set(rows.map((r) => r.id));
  const saldo = idSaldoTuGrup(rows);
  const ditarget = new Set(rows.flatMap((r) => (r.target_ids ?? []).map((id) => (r.kind === 'D' ? 'D' : 'P') + id)));
  const out = new Map<string, number>();
  const petik = (peta: Map<string, Alokasi>, side: 'P' | 'D') => peta.forEach((a, id) => {
    const key = side + id;
    if (!tercentang.has(key) || (a.potongan || 0) <= 0) return;
    if ((a.lunasPayId && ids.has(a.lunasPayId))
      || a.rincian.some((r) => ids.has(r.payId) && !saldo.has(r.payId))
      || (a.lunas && ditarget.has(key))) out.set(key, a.potongan);
  });
  petik(alokPenuh.trx, 'P');
  petik(alokPenuh.diluar, 'D');
  return out;
}

/** Pembayaran yang dihitung saat satu grup dikeluarkan untuk diedit.
 *  Pembayaran sesudah grup itu (TU maupun pelunasan, TERMASUK tanggal
 *  sama — audit 21 Des temuan 4) yang di data penuh tidak menyentuh
 *  transaksi grup ini adalah untuk siklus berikutnya: jangan mengalir
 *  ke transaksi yang diedit hanya karena grupnya sedang dikeluarkan
 *  (kasus P. Eman). Pembayaran yang memang menyentuh transaksi grup
 *  ini di data penuh tetap dihitung. */
export function pembayaranTanpaGrupEdit(
  pembayaranMentah: Pembayaran[], rowsMentah: Pembayaran[], alokPenuh: HasilAlokasi, kunci: string,
): Pembayaran[] {
  const pembayaran = barisHidup(pembayaranMentah);
  const rows = barisHidup(rowsMentah);
  const idSet = new Set(rows.map((r) => r.id));
  const tglEdit = rows.reduce((a, p) => ((p.tgl ?? '') > a ? (p.tgl ?? '') : a), '');
  const itemGrup = new Set<string>();
  for (const r of rows) {
    for (const id of r.target_ids ?? []) itemGrup.add(id);
    for (const id of alokPenuh.perBayar.get(r.id) ?? []) itemGrup.add(id);
  }
  return pembayaran.filter((p) => {
    if (idSet.has(p.id)) return false;
    if (!tglEdit || kunciGrup(p.nama) !== kunci) return true;
    if ((p.tgl ?? '') < tglEdit) return true;
    const sentuh = [...(alokPenuh.perBayar.get(p.id) ?? []), ...(p.target_ids ?? [])];
    return sentuh.some((id) => itemGrup.has(id));
  });
}

/** Grup pembayaran satu siklus tagihan untuk Riwayat popup Bayar.
 *  Siklus mesin menggabungkan Pengecer + Diluar (nomor siklus sama
 *  lintas sisi), jadi riwayatnya pun harus utuh lintas sisi: fokus
 *  Diluar tetap menampilkan TU Pengecer siklus itu dan sebaliknya
 *  (audit 21 Des temuan 3). Perluasan graf lewat item yang disentuh
 *  (berkualifikasi sisi, agar id sisi lain tidak menyeret) dibatasi
 *  tanggal pembayaran inti awal, supaya pembayaran siklus berikutnya
 *  yang menyentuh item sama tidak ikut masuk. */
export function riwayatGrupIds(
  pembayaranMentah: Pembayaran[], trxMentah: TransaksiPengecer[], diluarMentah: Diluar[],
  alokPenuh: HasilAlokasi, kunci: string,
  fokus?: { side: 'P' | 'D'; id: string } | null,
): Set<string> {
  const pembayaran = barisHidup(pembayaranMentah);
  const trx = barisHidup(trxMentah);
  const diluar = barisHidup(diluarMentah);
  const inti = new Set<string>();
  const milikNama = (p: Pembayaran) => kunciGrup(p.nama) === kunci && (p.kind === 'P' || p.kind === 'D');
  if (kunci === 'kontanan') {
    if (!fokus) return inti;
    for (const p of pembayaran) {
      if (!milikNama(p) || p.kind !== fokus.side) continue;
      const ids = alokPenuh.perBayar.get(p.id) ?? [];
      if (ids.includes(fokus.id) || (p.target_ids ?? []).includes(fokus.id)) inti.add(p.grup_id ?? p.id);
    }
    return inti;
  }
  type Entri = { side: 'P' | 'D'; id: string; no: number | null; lunas: boolean };
  const entri: Entri[] = [];
  for (const t of trx) {
    if (kunciGrup(t.pengecer) !== kunci || isLapak(t)) continue;
    const a = alokPenuh.trx.get(t.id);
    if (a) entri.push({ side: 'P', id: t.id, no: a.siklusNo, lunas: a.lunas });
  }
  for (const x of diluar) {
    if (kunciGrup(x.nama) !== kunci) continue;
    const a = alokPenuh.diluar.get(x.id);
    if (a) entri.push({ side: 'D', id: x.id, no: a.siklusNo, lunas: a.lunas });
  }
  let no: number | null = null;
  if (fokus) {
    const f = entri.find((e) => e.side === fokus.side && e.id === fokus.id);
    if (f && f.no != null) no = f.no;
  }
  if (no == null) {
    const terbuka = entri.find((e) => e.no != null && !e.lunas);
    const pilihE = terbuka ?? entri.filter((e) => e.no != null).sort((a, b) => (b.no ?? 0) - (a.no ?? 0))[0];
    if (pilihE) no = pilihE.no;
  }
  if (no == null) return inti;
  const itemSiklus = new Set(entri.filter((e) => e.no === no).map((e) => e.side + e.id));
  for (const p of pembayaran) {
    if (!milikNama(p)) continue;
    const nos = alokPenuh.siklusBayar.get(p.id) ?? [];
    const ids = (alokPenuh.perBayar.get(p.id) ?? []).map((id) => (p.kind === 'D' ? 'D' : 'P') + id);
    if (nos.includes(no) || ids.some((id) => itemSiklus.has(id))) inti.add(p.grup_id ?? p.id);
  }
  // Perluasan graf (kasus Haryanto/P. Eman: nomor siklus mesin pecah
  // oleh pelunasan per transaksi, TU siklus sama bisa tertinggal):
  // dari pembayaran inti telusuri item yang disentuhnya, lalu
  // pembayaran lain yang menyentuh item itu, berulang sampai habis.
  // Batas tanggal dibekukan dari inti AWAL agar rantai tidak merambat
  // ke pembayaran sesudah pelunasan siklus ini.
  const tglBatas = pembayaran
    .filter((p) => inti.has(p.grup_id ?? p.id))
    .reduce((a, p) => ((p.tgl ?? '') > a ? (p.tgl ?? '') : a), '');
  let berubah = true;
  while (berubah) {
    berubah = false;
    const itemSentuh = new Set<string>();
    const nosInti = new Set<number>();
    // Baris TU saldo se-grup pelunasan mengalir ke siklus berikutnya:
    // item/nomor siklusnya tidak boleh menyeret pembayaran siklus itu.
    const saldoInti = new Set<string>();
    for (const gk of inti) {
      for (const id of idSaldoTuGrup(pembayaran.filter((p) => (p.grup_id ?? p.id) === gk))) saldoInti.add(id);
    }
    for (const p of pembayaran) {
      if (!milikNama(p) || !inti.has(p.grup_id ?? p.id) || saldoInti.has(p.id)) continue;
      const side = p.kind === 'D' ? 'D' : 'P';
      for (const id of alokPenuh.perBayar.get(p.id) ?? []) itemSentuh.add(side + id);
      for (const id of p.target_ids ?? []) itemSentuh.add(side + id);
      for (const no2 of alokPenuh.siklusBayar.get(p.id) ?? []) nosInti.add(no2);
    }
    for (const p of pembayaran) {
      if (!milikNama(p)) continue;
      const gk = p.grup_id ?? p.id;
      if (inti.has(gk)) continue;
      if (tglBatas && (p.tgl ?? '') > tglBatas) continue;
      const side = p.kind === 'D' ? 'D' : 'P';
      const ids = [...(alokPenuh.perBayar.get(p.id) ?? []), ...(p.target_ids ?? [])].map((id) => side + id);
      // Pelunasan per sisi memecah nomor siklus item yang tersisa,
      // jadi pembayaran sisi lain siklus asal hanya terhubung lewat
      // nomor siklus pembayaran TU bersama (temuan 3).
      const nos = alokPenuh.siklusBayar.get(p.id) ?? [];
      if (ids.some((id) => itemSentuh.has(id)) || nos.some((no2) => nosInti.has(no2))) {
        inti.add(gk); berubah = true;
      }
    }
  }
  return inti;
}

/** Kunci item tagihan yang masih terbuka menurut satu alokasi —
 *  centangan awal form Bayar baru (termasuk sesudah Batal edit/Hapus
 *  grup, audit 21 Des temuan 5). Kontanan hanya transaksi fokusnya. */
export function kunciTerbuka(
  trxMentah: TransaksiPengecer[], diluarMentah: Diluar[], alok: HasilAlokasi, kunci: string,
  fokusKontanan?: { side: 'P' | 'D'; id: string } | null,
): Set<string> {
  const trx = barisHidup(trxMentah);
  const diluar = barisHidup(diluarMentah);
  const out = new Set<string>();
  for (const t of trx) {
    if (kunciGrup(t.pengecer) !== kunci || isLapak(t)) continue;
    const a = alok.trx.get(t.id);
    if (!a || a.lunas) continue;
    if (sisaTrx(t, alok) <= 0 && a.status !== 'TU') continue;
    out.add('P' + t.id);
  }
  for (const x of diluar) {
    if (kunciGrup(x.nama) !== kunci) continue;
    const a = alok.diluar.get(x.id);
    if (!a || a.lunas) continue;
    if (sisaDiluar(x, alok) <= 0 && a.status !== 'TU') continue;
    out.add('D' + x.id);
  }
  if (kunci === 'kontanan' && fokusKontanan) {
    const key = fokusKontanan.side + fokusKontanan.id;
    return new Set(out.has(key) ? [key] : []);
  }
  return out;
}

/** Tanggal bayar paling awal yang tidak menghasilkan uang menggantung
 *  (audit 21 Des temuan 7). Mesin alokasi memproses kejadian urut
 *  tanggal: pelunasan bertanggal sebelum itemnya ada tidak menemukan
 *  pool dan uangnya hilang; pelunasan sebelum TU yang menutup itemnya
 *  membuat TU itu mengalir ke transaksi berikutnya. TU sendiri boleh
 *  mendahului barang (saldo membuka siklus), tetapi tidak boleh
 *  dimundurkan melewati pelunasan siklus sebelumnya, karena saldonya
 *  akan menutup transaksi siklus itu lebih dulu. Kontanan berdiri
 *  sendiri per transaksi, jadi pelunasan Kontanan lain tidak membatasi
 *  TU-nya. Mengembalikan '' bila tidak ada batas. */
export function batasTanggalBayar(opts: {
  jenis: string; kunci: string;
  hariItemTerpilih: string[]; tglTuPenutup: string[];
  tglPelunasanLainTerakhir: string;
}): string {
  const kandidat: string[] = [];
  if (opts.jenis === 'Lunas') kandidat.push(...opts.hariItemTerpilih, ...opts.tglTuPenutup);
  else if (opts.kunci !== 'kontanan' && opts.tglPelunasanLainTerakhir) kandidat.push(opts.tglPelunasanLainTerakhir);
  return kandidat.filter(Boolean).sort().pop() ?? '';
}

export interface LabaBulanRow { key: string; label: string; hari: number; untung: number; }

/**
 * "Laba per bulan" dengan rumus yang SAMA PERSIS dengan layar Laba
 * (hariDetail() web): per hari — modal = Σ barang.modal × qty; ongkos = Σ
 * ongkos pengirim non-Centengan; untung = (semua lunas ? bayar : jual)
 * − modal − ongkos − uang makan hari itu. Dipakai Dashboard agar nominalnya
 * tidak lagi estimasi terpisah. Hasil terurut bulan terbaru dulu.
 */
/**
 * makanHarianMap() web: biaya uang makan per hari. Tiap pembayaran uang makan
 * disebar rata (dibulatkan) ke hari-hari HADIR anak itu dalam periodenya —
 * periode = hari kalender (makanDays web: semua hari dari pencatatan pertama
 * s.d. batas hari makan) setelah pembayaran sebelumnya s.d. tanggal bayar,
 * hari absen dilewati. Batas hari makan web: jam >= 12 -> hari ini, sebelum
 * jam 12 -> kemarin (waktu lokal perangkat).
 */
export function makanHarianMap(
  makan: UangMakanBayar[],
  absen: UangMakanAbsen[],
  hariIni: string,
): Map<string, number> {
  const map = new Map<string, number>();
  // Awal pencatatan global dari pemberian + absen tidak-hadir. Baris
  // absen tidak_hadir=false adalah PENANDA periode kelewat per anak
  // (form Uang Makan "Periode mulai", 11 Des 09:09): hanya memperpanjang
  // rentang anak itu ke belakang, anak lain tidak ikut berubah. Web
  // mengabaikan baris penanda ini.
  const awal = [...makan.map((u) => u.tanggal), ...absen.filter((u) => u.tidak_hadir).map((u) => u.hari)]
    .filter((d): d is string => !!d).sort()[0];
  if (!awal) return map;
  const now = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const batas = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() >= 12 ? 0 : 1)));
  if (awal > batas) return map;
  const penanda = new Map<string, string>();
  for (const a of absen) {
    if (a.tidak_hadir || !a.anak_id || !a.hari) continue;
    const cur = penanda.get(a.anak_id);
    if (!cur || a.hari < cur) penanda.set(a.anak_id, a.hari);
  }
  const daysDari = (mulai: string): string[] => {
    const out: string[] = [];
    for (let d = new Date(+mulai.slice(0, 4), +mulai.slice(5, 7) - 1, +mulai.slice(8, 10)); iso(d) <= batas; d.setDate(d.getDate() + 1)) {
      out.push(iso(d));
    }
    return out;
  };
  const days = daysDari(awal);
  const absenSet = new Set(
    absen.filter((a) => a.tidak_hadir).map((a) => `${a.anak_id}|${a.hari}`),
  );
  const perAnak = new Map<string, UangMakanBayar[]>();
  for (const u of makan) {
    if (!u.anak_id || !u.tanggal) continue;
    if (!perAnak.has(u.anak_id)) perAnak.set(u.anak_id, []);
    perAnak.get(u.anak_id)!.push(u);
  }
  for (const [anakId, list] of perAnak.entries()) {
    const tanda = penanda.get(anakId);
    const daysAnak = tanda && tanda < awal ? daysDari(tanda) : days;
    const urut = [...list].sort((a, b) =>
      (a.tanggal || '').localeCompare(b.tanggal || '') || (Number(a.id_lama) || 0) - (Number(b.id_lama) || 0));
    for (const b of urut) {
      const prev = urut.filter((x) => x !== b && (x.tanggal || '') < (b.tanggal || '')).slice(-1)[0];
      const from = prev?.tanggal || '';
      const hadir = daysAnak.filter((d) => d > from && d <= (b.tanggal || '') && !absenSet.has(`${b.anak_id}|${d}`));
      const perHari = hadir.length ? Math.round((Number(b.jumlah) || 0) / hadir.length) : 0;
      if (!perHari) continue;
      for (const d of hadir) {
        if (d > hariIni) continue;
        map.set(d, (map.get(d) ?? 0) + perHari);
      }
    }
  }
  return map;
}

/**
 * "Laba per bulan" persis bulanList() + hariDetail() web: hari berasal dari
 * gabungan hari trx/barang/pengirim/diluar (<= hari ini); per hari — modal =
 * Σ barang.modal × qty; ongkos = Σ ongkos pengirim non-Centengan; makan dari
 * makanHarianMap(); untung = (semua lunas ? bayar : jual) − modal − ongkos
 * − makan. Kolom Hari = jumlah hari catatan bulan itu (tanpa hari makan).
 * Hasil terurut bulan terbaru dulu.
 */
export function hitungLabaPerBulan(
  data: { trx: TransaksiPengecer[]; barang: BarangMasuk[]; pengirim: Pengirim[]; diluar: Diluar[]; makan: UangMakanBayar[]; absen: UangMakanAbsen[]; alok: HasilAlokasi; lapakBayar?: Map<string, number>; pecahan?: PecahanNota[] },
  namaBulan: string[],
  hariIni: string,
): LabaBulanRow[] {
  const makanMap = makanHarianMap(data.makan, data.absen, hariIni);
  const daysSet = new Set<string>();
  // Hari transaksi = tanggal BARANG masuk, bukan tanggal ambil pengecer
  // (kolom hari transaksi), agar tanggal ambil tidak melahirkan hari
  // kosong / bulan baru di Laba.
  const hariBarangAwal = new Map(data.barang.map((b) => [b.id, b.hari]));
  for (const t of data.trx) {
    const h = hariBarangAwal.get(t.barang_masuk_id ?? '') || t.hari;
    if (h && h <= hariIni) daysSet.add(h);
  }
  for (const r of [...data.barang, ...data.pengirim, ...data.diluar]) {
    if (r.hari && r.hari <= hariIni) daysSet.add(r.hari);
  }
  const hariDetail = (m: string) => {
    const semua = new Set<string>();
    for (const d of daysSet) if (d.startsWith(m)) semua.add(d);
    for (const d of makanMap.keys()) if (d.startsWith(m)) semua.add(d);
    // Penjualan mengikuti tanggal BARANG masuk, bukan tanggal ambil
    // pengecer (kolom hari transaksi), agar sejalan modalnya.
    const hariBarang = new Map(data.barang.map((b) => [b.id, b.hari]));
    return [...semua].sort().map((d) => {
      const t = data.trx.filter((x) => (hariBarang.get(x.barang_masuk_id ?? '') || x.hari) === d);
      const jual = t.reduce((a, x) => a + (Number(x.total) || 0), 0);
      const bayar = t.reduce((a, x) => a + bayarTrx(x, data.alok, data.lapakBayar), 0);
      // Barang terpecah nota: modal dari pecahannya (web mencapai
      // angka sama lewat syncModal rata-rata tertimbang).
      const modal = data.barang.filter((b) => b.hari === d).reduce((a, b) => {
        const pcs = (data.pecahan ?? []).filter((pc) => pc.barang_masuk_id === b.id);
        return a + (pcs.length
          ? pcs.reduce((t, pc) => t + (Number(pc.modal) || 0) * (Number(pc.qty) || 0), 0)
          : (Number(b.modal) || 0) * (Number(b.qty) || 0));
      }, 0);
      const ongkos = data.pengirim.filter((pp) => pp.hari === d && pp.jenis !== 'Centengan').reduce((a, pp) => a + (Number(pp.ongkos) || 0), 0);
      const makan = makanMap.get(d) ?? 0;
      const semuaLunas = t.length > 0 && t.every((x) => sisaTrx(x, data.alok) <= 0);
      return { untung: (semuaLunas ? bayar : jual) - modal - ongkos - makan };
    });
  };
  const bulanSet = new Set<string>();
  for (const d of daysSet) bulanSet.add(d.slice(0, 7));
  for (const u of data.makan) if (u.tanggal && u.tanggal <= hariIni) bulanSet.add(u.tanggal.slice(0, 7));
  // Bulan yang hanya berisi sebaran uang makan (hari hadir di antara
  // dua pembayaran, tanpa transaksi dan tanpa pembayaran makan bulan
  // itu) tetap dibuat barisnya: hariDetail() sudah menghitung hari
  // makanMap, tetapi tanpa baris bulannya biaya itu hilang dari total.
  for (const d of makanMap.keys()) bulanSet.add(d.slice(0, 7));
  return [...bulanSet].sort().map((m) => ({
    key: m,
    label: `${namaBulan[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`,
    hari: [...daysSet].filter((d) => d.startsWith(m)).length,
    untung: hariDetail(m).reduce((a, h) => a + h.untung, 0),
  })).reverse();
}

// Palet warna header pengirim persis warnaPengirimP() web; Centengan selalu #b45309.
export const PALET_PENGIRIM = ['#0369a1', '#047857', '#4338ca', '#475569', '#0f766e', '#6d28d9', '#9d174d', '#4d7c0f'];
export function warnaPengirim(p: Pengirim, _semua: Pengirim[]): string {
  if (p.jenis === 'Centengan') return '#b45309';
  // Tiga pengirim tetap warnanya dikunci per nama, tidak ikut urutan
  // kemunculan di data (urutan bisa berubah dan warna tertukar —
  // keluhan Jamalul 18 Des: Karmidi dan Kayun tertukar). Pencocokan
  // kunci PERSIS, bukan includes: nama lain yang mengandung kata
  // yang sama (mis. Imamudin) bukan pengirim tetap itu.
  const kn = kunciNama(p.nama);
  if (kn === kunciNama('P. Imam Kbm')) return PALET_PENGIRIM[0];
  if (kn === kunciNama('P. Karmidi Blt')) return PALET_PENGIRIM[1];
  if (kn === kunciNama('P. Kayun Tmgg')) return PALET_PENGIRIM[2];
  // Pengirim lain: hash kunci nama, supaya warnanya tetap sama di
  // semua tanggal/menu walau urutan dan isi daftar pengirim berubah
  // (dulu indeks kemunculan pertama di daftar yang sedang dimuat).
  let h = 0;
  for (let i = 0; i < kn.length; i++) h = (h * 31 + kn.charCodeAt(i)) >>> 0;
  return PALET_PENGIRIM[h % PALET_PENGIRIM.length];
}

// ============================================================================
// Inti setoran pengirim/centengan — port setia hitungPengirim() + alokasiInti()
// web untuk unit per nama per hari:
//
//  - Tagihan unit per hari = Σ piecesOf(barang) qty × modal (pecahan nota
//    dihormati, seperti unitsPengirim() web).
//  - Pembayaran berasal dari setoran_pengirim (pembayaranP web): niat
//    'TU' | 'Lunas', flag potongan, dan targetIds = tanggal_tagihan bila ada,
//    else [hari setoran].
//  - Pembayaran TU menjadi saldo (lot) yang otomatis menutup tagihan terbuka
//    tertua lebih dulu, TETAPI tagihan yang tertutup saldo TU berstatus TU —
//    BELUM lunas. Tagihan hanya LUNAS bila ditutup pembayaran berniat 'Lunas'
//    (memakai saldo TU dulu, lalu uangnya sendiri; kekurangan < Rp50.000
//    menjadi potongan bila flag potongan pembayaran aktif).
//  - Sisa uang pembayaran 'Lunas' tidak menjadi saldo.
//
// Inilah logika yang sebelumnya disederhanakan menjadi waterfall biasa,
// sehingga tagihan yang di web sudah Lunas (ditutup pembayaran Lunas /
// potongan) di aplikasi terbaca masih TU.
// ============================================================================

export interface UnitSetoranInti {
  // Id unit = pengirim_id + hari: satu SURAT. Nama sama di hari yang
  // sama bisa dua surat (Jamalul 24 Des 21:51) dan tagihannya tidak
  // boleh digabung; peta unitByNama dikunci id ini, bukan tanggal.
  id: string; pengirimId: string; urutan: number;
  hari: string; total: number; alloc: number; potongan: number;
  lunas: boolean; lunasTgl: string | null;
  // Untuk popup Bayar Setoran (riwayat per unit persis relevan() web +
  // edit pembayaran penutup): id pembayaran penutup dan nomor siklus.
  lunasPayId: string | null; siklusNo: number | null;
  // u.aktif web: unit berada di siklus yang mempunyai TU.
  aktif: boolean;
  rincian: Array<{ payId: string; tgl: string; jumlah: number; jenis: string }>;
}
export interface HasilUnitSetoran {
  unitByNama: Map<string, Map<string, UnitSetoranInti>>;
  paysByNama: Map<string, Array<{ id: string; tgl: string; jumlah: number; niat: 'TU' | 'Lunas'; siklusNos: number[] }>>;
}

interface PayInti {
  id: string; idNum: number; tgl: string; jumlah: number;
  pengirimId: string;
  niat: 'TU' | 'Lunas'; potongan: boolean; targetIds: string[];
  // Target eksplisit dari tanggal_tagihan (bukan fallback [hari
  // setoran]): hanya pelunasan begini yang boleh menutup unit yang
  // tanggal tagihannya sesudah tanggal bayar, dan yang Rp0-nya
  // menutup unit tertutup KU.
  targetEksplisit: boolean;
  ids: string[]; siklusNos: number[];
}
interface UnitInti {
  id: string; pengirimId: string; urutan: number;
  hari: string; total: number; alloc: number; potongan: number;
  lunas: boolean; lunasPay: PayInti | null; lastPay: PayInti | null;
  siklusNo: number | null; siklusTU: boolean;
  rincianBayar: Array<{ payId: string; tgl: string; jumlah: number; jenis: string }>;
}

/**
 * Pecahkan tanggal_tagihan (array tanggal, format lama/web) menjadi
 * id unit surat. Tanggal yang muncul dua kali = kedua surat hari itu
 * ditargetkan; tanggal sekali padahal ada dua surat = surat milik
 * pengirim_id baris setoran itu (kartu yang diketuk saat membayar);
 * tanpa petunjuk itu surat tertua hari itu (data warisan). Begitu
 * dua surat nama sama satu hari bisa dilunasi sendiri-sendiri tanpa
 * mengubah skema/kolom tanggal_tagihan.
 */
export function targetUnitSetoran(
  units: Array<{ id: string; pengirimId: string; hari: string; urutan: number }>,
  tanggalTagihan: string[],
  pengirimId?: string | null,
): string[] {
  const hitung = new Map<string, number>();
  for (const h of tanggalTagihan) if (h) hitung.set(h, (hitung.get(h) ?? 0) + 1);
  const out: string[] = [];
  for (const [hari, n] of hitung) {
    const calon = units.filter((u) => u.hari === hari)
      .sort((a, b) => a.urutan - b.urutan || a.id.localeCompare(b.id));
    if (!calon.length) continue;
    if (n >= calon.length) { out.push(...calon.map((u) => u.id)); continue; }
    if (n === 1 && pengirimId) {
      const milik = calon.find((u) => u.pengirimId === pengirimId);
      if (milik) { out.push(milik.id); continue; }
    }
    out.push(...calon.slice(0, n).map((u) => u.id));
  }
  return out;
}

export function hitungUnitSetoran(
  pengirimMentah: Pengirim[],
  barangMentah: BarangMasuk[],
  setoranMentah: SetoranPengirim[],
  pecahanMentah: PecahanNota[] = [],
): HasilUnitSetoran {
  const pengirim = barisHidup(pengirimMentah);
  const barang = barisHidup(barangMentah);
  const setoran = barisHidup(setoranMentah);
  const pecahan = barisHidup(pecahanMentah);
  const namaDariId = (id?: string | null) => {
    const p = pengirim.find((x) => x.id === id);
    return p ? kunciNama(p.nama) : '';
  };
  // piecesOf() web: pecahan nota menggantikan baris barang asalnya.
  const piecesByBarang = new Map<string, Array<{ qty: number; modal: number }>>();
  for (const pc of [...pecahan].sort((a, b) => (Number(a.urutan) || 0) - (Number(b.urutan) || 0))) {
    if (!pc.barang_masuk_id) continue;
    if (!piecesByBarang.has(pc.barang_masuk_id)) piecesByBarang.set(pc.barang_masuk_id, []);
    piecesByBarang.get(pc.barang_masuk_id)!.push({ qty: Number(pc.qty) || 0, modal: Number(pc.modal) || 0 });
  }
  const totalBarang = (b: BarangMasuk) => {
    const pieces = piecesByBarang.get(b.id);
    if (pieces && pieces.length) return pieces.reduce((s, pc) => s + pc.qty * pc.modal, 0);
    return (Number(b.qty) || 0) * (Number(b.modal) || 0);
  };

  // Unit tagihan per SURAT (baris pengirim) per hari barangnya.
  // Dulu per nama per hari seperti web; sejak Jamalul menegaskan ada
  // hari pengirim sama dengan 2 surat, dua baris pengirim nama+tanggal
  // sama adalah dua unit terpisah, tidak digabung.
  const urutanPengirim = new Map(pengirim.map((p, i) => [p.id, Number(p.id_lama) || i + 1]));
  const unitByNama = new Map<string, Map<string, UnitInti>>();
  for (const b of barang) {
    if (!b.hari || !b.pengirim_id) continue;
    const k = namaDariId(b.pengirim_id);
    if (!k) continue;
    if (!unitByNama.has(k)) unitByNama.set(k, new Map());
    const perUnit = unitByNama.get(k)!;
    const idUnit = `${b.pengirim_id}|${b.hari}`;
    let u = perUnit.get(idUnit);
    if (!u) {
      u = {
        id: idUnit, pengirimId: b.pengirim_id, urutan: urutanPengirim.get(b.pengirim_id) ?? 0,
        hari: b.hari, total: 0, alloc: 0, potongan: 0, lunas: false, lunasPay: null, lastPay: null,
        siklusNo: null, siklusTU: false, rincianBayar: [],
      };
      perUnit.set(idUnit, u);
    }
    u.total += totalBarang(b);
  }

  // pembayaranP web dari setoran_pengirim (supabase-state.js).
  const paysByNama = new Map<string, PayInti[]>();
  setoran.forEach((s, i) => {
    const k = namaDariId(s.pengirim_id);
    if (!k) return;
    const jumlah = Number(s.jumlah) || 0;
    const niat: 'TU' | 'Lunas' = s.niat === 'Lunas' ? 'Lunas' : 'TU';
    const targetEksplisit = niat === 'Lunas' && !!(s.tanggal_tagihan && s.tanggal_tagihan.length);
    // Lunas Rp0 bertarget eksplisit adalah konversi unit yang sudah
    // tertutup KU penuh menjadi lunas — jangan dibuang. Rp0 lain
    // (TU, Lunas tanpa target) dan negatif tetap tidak masuk mesin.
    if (jumlah < 0 || (jumlah === 0 && !targetEksplisit)) return;
    const targetIds = niat === 'Lunas'
      ? ((s.tanggal_tagihan && s.tanggal_tagihan.length) ? s.tanggal_tagihan : [s.hari || '']).filter(Boolean)
      : [];
    if (!paysByNama.has(k)) paysByNama.set(k, []);
    paysByNama.get(k)!.push({
      id: s.id, idNum: Number(s.id_lama) || i + 1, tgl: s.tanggal || '', jumlah,
      pengirimId: s.pengirim_id ?? '',
      niat, potongan: !!s.potongan, targetIds, targetEksplisit, ids: [], siklusNos: [],
    });
  });
  for (const list of paysByNama.values()) {
    list.sort((a, b) => a.tgl.localeCompare(b.tgl) || a.idNum - b.idNum);
  }

  // alokasiInti() web, khusus daftar unit satu nama.
  const alokasiInti = (units: UnitInti[], pays: PayInti[]) => {
    // Target tanggal -> id unit surat (dua surat hari sama dibedakan
    // lewat tanggal dobel / pengirim_id baris setoran).
    for (const c of pays) {
      if (c.niat === 'Lunas') c.targetIds = targetUnitSetoran(units, c.targetIds, c.pengirimId);
    }
    const lots: Array<{ c: PayInti; sisa: number }> = [];
    type Siklus = { no: number; trxIds: string[]; hasTU: boolean };
    const siklus: Siklus[] = [];
    let aktif: Siklus | null = null;
    const dibuat = new Set<string>();
    const bukaSiklus = () => {
      aktif = { no: siklus.length + 1, trxIds: [], hasTU: false };
      siklus.push(aktif);
      return aktif;
    };
    const ikut = (t: UnitInti, c: PayInti) => {
      if (!c.ids.some((id) => String(id) === String(t.id))) c.ids.push(t.id);
      t.lastPay = c;
    };
    const sisaOf = (t: UnitInti) => Math.max(0, t.total - t.alloc);
    const pakaiLot = (t: UnitInti, hanyaLot?: { c: PayInti; sisa: number }) => {
      if (t.siklusNo == null || t.lunas) return;
      let butuh = sisaOf(t);
      // Lot KU dari kartu surat tertentu mendahulukan suratnya
      // sendiri; sisanya tetap saldo nama itu untuk unit berikutnya.
      const urutLot = hanyaLot ? [hanyaLot]
        : [...lots].sort((a, b) => Number(b.c.pengirimId === t.pengirimId) - Number(a.c.pengirimId === t.pengirimId));
      for (const l of urutLot) {
        if (butuh <= 0) break;
        if (l.sisa <= 0) continue;
        const p = Math.min(l.sisa, butuh);
        l.sisa -= p; butuh -= p; t.alloc += p;
        t.rincianBayar.push({ payId: l.c.id, tgl: l.c.tgl, jumlah: p, jenis: l.c.niat });
        ikut(t, l.c);
        if (!l.c.siklusNos.includes(t.siklusNo)) l.c.siklusNos.push(t.siklusNo);
      }
    };
    const bagiSaldoKeOpen = () => {
      const terbuka = units.filter((t) => !t.lunas && dibuat.has(String(t.id)));
      for (const l of lots) {
        if (l.sisa <= 0) continue;
        [...terbuka]
          .sort((a, b) => Number(b.pengirimId === l.c.pengirimId) - Number(a.pengirimId === l.c.pengirimId)
            || a.hari.localeCompare(b.hari) || a.urutan - b.urutan)
          .forEach((t) => pakaiLot(t, l));
      }
    };
    type Ev = { k: string; tipe: 0 | 1; t?: UnitInti; c?: PayInti };
    const kejadian: Ev[] = [
      ...units.map((t): Ev => ({ k: t.hari || '', tipe: 0, t })),
      ...pays.map((c): Ev => ({ k: c.tgl || '', tipe: 1, c })),
    ].sort((a, b) => a.k.localeCompare(b.k) || a.tipe - b.tipe ||
      ((a.c && b.c) ? a.c.idNum - b.c.idNum : 0));

    for (const ev of kejadian) {
      if (ev.tipe === 0) {
        const t = ev.t!;
        const siklusBaru = !aktif;
        if (!aktif) bukaSiklus();
        aktif!.trxIds.push(t.id); t.siklusNo = aktif!.no; dibuat.add(String(t.id));
        pakaiLot(t);
        // Unit yang sudah lunas sebelum harinya (pelunasan bertarget
        // eksplisit bertanggal lebih awal) dan membuka siklusnya
        // sendiri: siklus itu langsung tertutup, unit berikutnya
        // siklus baru — sama seperti pelunasan biasa menutup siklus.
        if (t.lunas && siklusBaru) aktif = null;
        continue;
      }
      const c = ev.c!;
      if (c.niat !== 'Lunas') {
        if (c.jumlah < 0) {
          let kurang = -c.jumlah;
          for (let i = lots.length - 1; i >= 0 && kurang > 0; i--) {
            const p = Math.min(lots[i].sisa, kurang);
            lots[i].sisa -= p; kurang -= p;
          }
          continue;
        }
        if (c.jumlah === 0) continue;
        if (!aktif) bukaSiklus();
        aktif!.hasTU = true;
        if (!c.siklusNos.includes(aktif!.no)) c.siklusNos.push(aktif!.no);
        if (c.jumlah > 0) lots.push({ c, sisa: c.jumlah });
        bagiSaldoKeOpen();
        continue;
      }
      // Pembayaran 'Lunas': hanya menutup tagihan yang ditargetkan
      // (targetIds), memakai saldo KU (TU) dulu lalu uangnya sendiri.
      // Target eksplisit tetap dialokasikan walau tanggal bayar
      // sebelum hari tagihannya — uangnya tidak hilang diam-diam;
      // saldo KU yang sudah ada tetap sah dipakai lebih dulu, dan KU
      // yang datang sesudahnya tetap saldo untuk tagihan berikutnya
      // bila unit target sudah tertutup pelunasan ini. Tanpa target
      // eksplisit, unit yang belum ada tidak ikut pool.
      const hasTarget = c.targetIds.length > 0;
      const pool = units.filter((t) => !t.lunas &&
        (dibuat.has(String(t.id)) || c.targetEksplisit) &&
        (!hasTarget || c.targetIds.some((id) => String(id) === String(t.id))));
      if (pool.length === 0) continue;
      const need = pool.reduce((s, t) => s + sisaOf(t), 0);
      // Saldo KU milik surat kembaran hari yang sama yang tidak ikut
      // dilunasi tidak boleh dipakai menutup surat ini.
      const lotTerkunci = (l: { c: PayInti; sisa: number }) => !!l.c.pengirimId
        && !pool.some((t) => t.pengirimId === l.c.pengirimId)
        && units.some((u) => u.pengirimId === l.c.pengirimId && !u.lunas && sisaOf(u) > 0
          && pool.some((t) => t.hari === u.hari));
      const saldoTotal = lots.filter((l) => !lotTerkunci(l)).reduce((s, l) => s + l.sisa, 0);
      let uang = c.jumlah;
      const available = saldoTotal + uang;
      // Potongan Nota memakai aturan web < Rp50.000 (popup Bayar
      // Setoran Nota juga begitu) — beda dari Penjualan yang cap-nya
      // dilepas atas keputusan Jamalul; jangan disamakan.
      const selisih = need - available;
      const potonganOk = !!c.potongan && selisih > 0 && selisih < 50000;
      for (const t of pool) {
        // Nomor siklus mengikuti unitnya, bukan siklus aktif saat
        // bayar: pelunasan awal bertarget unit masa depan belum
        // punya nomor (diisi belakangan dari unit yang disentuh).
        const catatSiklus = (pay: PayInti) => {
          if (t.siklusNo != null && !pay.siklusNos.includes(t.siklusNo)) pay.siklusNos.push(t.siklusNo);
        };
        let butuh = sisaOf(t);
        const urutLot = [...lots].sort((a, b) =>
          Number(b.c.pengirimId === t.pengirimId) - Number(a.c.pengirimId === t.pengirimId));
        for (const l of urutLot) {
          if (butuh <= 0) break;
          if (l.sisa <= 0 || lotTerkunci(l)) continue;
          const p = Math.min(l.sisa, butuh);
          l.sisa -= p; butuh -= p; t.alloc += p;
          t.rincianBayar.push({ payId: l.c.id, tgl: l.c.tgl, jumlah: p, jenis: l.c.niat });
          ikut(t, l.c);
          catatSiklus(l.c);
        }
        if (butuh > 0 && uang > 0) {
          const p = Math.min(butuh, uang);
          uang -= p; butuh -= p; t.alloc += p;
          t.rincianBayar.push({ payId: c.id, tgl: c.tgl, jumlah: p, jenis: 'Lunas' });
          ikut(t, c);
          catatSiklus(c);
        }
        if (butuh > 0 && potonganOk) { t.potongan = butuh; butuh = 0; }
        if (butuh <= 0) {
          t.lunas = true; t.lunasPay = c;
          ikut(t, c);
          catatSiklus(c);
        }
      }
      // Pool yang seluruhnya unit masa depan (pelunasan awal) tidak
      // menutup/memecah siklus yang sedang berjalan.
      if (pool.length && pool.every((t) => t.lunas) && pool.some((t) => dibuat.has(String(t.id)))) {
        const terdampak = new Set(pool.map((t) => t.siklusNo).filter((no) => no != null));
        siklus.forEach((sc) => { if (terdampak.has(sc.no)) sc.hasTU = false; });
        if (aktif) {
          const sisaIds: string[] = aktif.trxIds.filter((id: string) => !units.find((t) => String(t.id) === String(id))!.lunas);
          if (sisaIds.length) {
            const baru: Siklus = { no: siklus.length + 1, trxIds: sisaIds, hasTU: false };
            siklus.push(baru);
            sisaIds.forEach((id: string) => { const tr = units.find((t) => String(t.id) === String(id))!; tr.siklusNo = baru.no; });
            aktif.trxIds = aktif.trxIds.filter((id) => !sisaIds.includes(id));
            aktif = baru;
          } else {
            aktif = null;
          }
        }
      }
    }
    // Pembayaran yang menyentuh unit sebelum unitnya lahir
    // (pelunasan awal bertarget eksplisit) baru tahu nomor siklus
    // unit itu sekarang: lengkapi siklusNos dari unit yang disentuh.
    const unitById = new Map(units.map((t) => [String(t.id), t]));
    for (const c of pays) {
      for (const id of c.ids) {
        const no = unitById.get(String(id))?.siklusNo;
        if (no != null && !c.siklusNos.includes(no)) c.siklusNos.push(no);
      }
    }
    // Status TU unit mengikuti siklusnya (u.aktif web): satu TU
    // menandai seluruh unit di siklus itu, walau alokasinya Rp0.
    // Pengecualian dua surat hari sama: surat yang tidak tersentuh
    // KU sama sekali tidak ikut berstatus KU hanya karena kembarannya.
    for (const t of units) {
      const sc = siklus.find((x) => x.no === t.siklusNo);
      const adaKembaran = units.some((u) => u !== t && u.hari === t.hari);
      t.siklusTU = !!(sc && sc.hasTU) && !(adaKembaran && t.alloc <= 0 && !t.rincianBayar.length);
    }
  };

  for (const [k, perUnit] of unitByNama) {
    const units = [...perUnit.values()]
      .filter((u) => u.total > 0)
      .sort((a, b) => a.hari.localeCompare(b.hari) || a.urutan - b.urutan);
    alokasiInti(units, paysByNama.get(k) ?? []);
  }

  const outUnit = new Map<string, Map<string, UnitSetoranInti>>();
  for (const [k, perUnit] of unitByNama) {
    const m = new Map<string, UnitSetoranInti>();
    for (const u of perUnit.values()) {
      m.set(u.id, {
        id: u.id, pengirimId: u.pengirimId, urutan: u.urutan,
        hari: u.hari, total: u.total, alloc: u.alloc, potongan: u.potongan,
        lunas: u.lunas, lunasTgl: u.lunasPay ? u.lunasPay.tgl : null,
        lunasPayId: u.lunasPay ? u.lunasPay.id : null, siklusNo: u.siklusNo, aktif: u.siklusTU,
        rincian: u.rincianBayar.map((r) => ({ payId: r.payId, tgl: r.tgl, jumlah: r.jumlah, jenis: r.jenis })),
      });
    }
    outUnit.set(k, m);
  }
  const outPays = new Map<string, Array<{ id: string; tgl: string; jumlah: number; niat: 'TU' | 'Lunas'; siklusNos: number[] }>>();
  for (const [k, list] of paysByNama) {
    outPays.set(k, list.map((c) => ({ id: c.id, tgl: c.tgl, jumlah: c.jumlah, niat: c.niat, siklusNos: [...c.siklusNos] })));
  }
  return { unitByNama: outUnit, paysByNama: outPays };
}

// ============================================================================
// "Setoran Belum Lunas" di Dashboard web (setorBelumGrouped()): rekap nota /
// setoran yang belum lunas, dipisah per pengirim + satu kartu gabungan
// Centengan. Unit tampil selama BELUM lunas menurut alokasiInti (termasuk
// yang sudah tertutup saldo TU dengan sisa Rp0 — statusnya tetap TU);
// sisa baris = total − alloc − potongan, persis web.
// ============================================================================

export interface SetorBarisBelum {
  hari: string; nama: string; pId: string; ket: string;
  daftarBarang: string[]; // satu barang satu baris di Dashboard Centengan
  modalKosong?: boolean; // ada barang tapi modalnya kosong semua
  tagihan: number; alloc: number;
  tu: Array<{ tgl: string; jumlah: number; jenis: string }>;
  sisa: number;
}
export interface SetorBayarBelum { id: string; tanggal: string; jumlah: number; jenis: string; nama?: string; }
export interface SetorKartuPengirim {
  nama: string; warna: string;
  rows: SetorBarisBelum[]; payments: SetorBayarBelum[];
  totalTagihan: number; sisa: number;
}
export interface HasilSetorBelum {
  pengirimCards: SetorKartuPengirim[];
  centenganCard: { rows: SetorBarisBelum[]; payments: SetorBayarBelum[]; totalTagihan: number; sisa: number } | null;
}

export function hitungSetoranBelum(
  pengirimMentah: Pengirim[],
  barangMentah: BarangMasuk[],
  setoranMentah: SetoranPengirim[],
  pecahanMentah: PecahanNota[] = [],
): HasilSetorBelum {
  const pengirim = barisHidup(pengirimMentah);
  const barang = barisHidup(barangMentah);
  const setoran = barisHidup(setoranMentah);
  const pecahan = barisHidup(pecahanMentah);
  // Satu entri per nama+jenis: surat Centengan se-nama tidak lagi
  // menaikkan surat Pengirim-nya jadi Centengan (dua surat hari sama
  // bisa beda jenis). Dashboard memakai nama asli tanpa Romawi
  // (Jamalul 25 Des 01:48), tetapi surat kembar tetap terpisah.
  const infoByKey = new Map<string, { nama: string; jenis: string; kunci: string }>();
  for (const p of pengirim) {
    const nm = (p.nama || '').trim();
    if (!nm) continue;
    const jenis = p.jenis === 'Centengan' ? 'Centengan' : 'Pengirim';
    const kk = `${kunciNama(nm)}|${jenis}`;
    if (!infoByKey.has(kk)) infoByKey.set(kk, { nama: nm, jenis, kunci: kunciNama(nm) });
  }
  const pengirimById = new Map(pengirim.map((p) => [p.id, p]));
  const { unitByNama, paysByNama } = hitungUnitSetoran(pengirim, barang, setoran, pecahan);

  const pengirimCards: SetorKartuPengirim[] = [];
  const cenRows: SetorBarisBelum[] = [];
  const cenPayments: SetorBayarBelum[] = [];
  let cenTotal = 0;
  let cenSisa = 0;
  for (const info of infoByKey.values()) {
    const k = info.kunci;
    const perUnit = unitByNama.get(k);
    if (!perUnit) continue;
    const unitJenisIni = [...perUnit.values()]
      .filter((u) => (pengirimById.get(u.pengirimId)?.jenis === 'Centengan' ? 'Centengan' : 'Pengirim') === info.jenis);
    if (!unitJenisIni.length) continue;
    // Ada barang tetapi modalnya kosong SEMUA pada surat itu:
    // tagihannya Rp0 sehingga barisnya dulu hilang dari ringkasan —
    // kini tetap tampil berperingatan (Jamalul 12 Des 01:10). Barang
    // terpecah nota dihitung terisi bila ada pecahannya bermodal.
    const modalKosongSemua = (u: UnitSetoranInti) => {
      const bs = barang.filter((b) => b.hari === u.hari && b.pengirim_id === u.pengirimId && (Number(b.qty) || 0) > 0);
      return bs.length > 0 && bs.every((b) => (Number(b.modal) || 0) <= 0
        && !pecahan.some((pc) => pc.barang_masuk_id === b.id && (Number(pc.modal) || 0) > 0));
    };
    // Hanya unit yang belum lunas yang tampil, seperti web (!u.lunas),
    // ditambah unit modal kosong di atas.
    const buka = unitJenisIni
      .filter((u) => (u.total > 0 && !u.lunas) || modalKosongSemua(u))
      .sort((a, b) => a.hari.localeCompare(b.hari) || a.urutan - b.urutan);
    if (!buka.length) continue;
    const rows: SetorBarisBelum[] = buka.map((u) => ({
      hari: u.hari, nama: info.nama, modalKosong: modalKosongSemua(u),
      pId: u.pengirimId,
      ket: barang
        .filter((b) => b.hari === u.hari && b.pengirim_id === u.pengirimId)
        .map((b) => (b.nama || '-') + (b.qty ? ` ${formatAngka(b.qty)}kg` : '') + (b.modal != null ? ` × ${formatRupiah(b.modal)}` : ''))
        .join(', '),
      daftarBarang: barang
        .filter((b) => b.hari === u.hari && b.pengirim_id === u.pengirimId)
        .map((b) => (b.nama || '-') + (b.qty ? ` ${formatAngka(b.qty)}kg` : '') + (b.modal != null ? ` × ${formatRupiah(b.modal)}` : '')),
      tagihan: u.total, alloc: u.alloc,
      tu: u.rincian.map((r) => ({ tgl: r.tgl, jumlah: r.jumlah, jenis: r.jenis })),
      sisa: Math.max(0, u.total - u.alloc - u.potongan),
    }));
    const totalTagihan = rows.reduce((s, r) => s + r.tagihan, 0);
    const sisa = rows.reduce((s, r) => s + r.sisa, 0);
    // Baris KU di kaki kartu: hanya porsi setoran yang masuk unit
    // yang masih terbuka, satu baris per pembayaran/surat.
    const payments: SetorBayarBelum[] = [];
    for (const c of paysByNama.get(k) ?? []) {
      const jumlah = buka.reduce(
        (s, u) => s + u.rincian.filter((r) => r.payId === c.id).reduce((x, r) => x + r.jumlah, 0),
        0,
      );
      if (jumlah > 0) payments.push({ id: c.id, tanggal: c.tgl, jumlah, jenis: c.niat, nama: info.nama });
    }
    if (info.jenis === 'Centengan') {
      cenRows.push(...rows);
      cenPayments.push(...payments);
      cenTotal += totalTagihan;
      cenSisa += sisa;
    } else {
      // warnaNama() web: warna dari baris pengirim bernama itu (fallback navy).
      const pRow = pengirim.find((x) => kunciNama(x.nama) === k && x.jenis !== 'Centengan');
      const warna = pRow ? warnaPengirim(pRow, pengirim) : '#0b2f5b';
      // Dashboard satu kartu nama asli (Jamalul 25 Des 01:49):
      // dua surat hari sama tetap dua baris tagihan terpisah di
      // kartu yang sama; layar mengelompokkan tanggalnya sekali.
      pengirimCards.push({ nama: info.nama, warna, rows, payments, totalTagihan, sisa });
    }
  }
  pengirimCards.sort((a, b) => b.sisa - a.sisa);
  cenRows.sort((a, b) => a.hari.localeCompare(b.hari) || a.nama.localeCompare(b.nama, 'id'));
  // Kartu Centengan tampil selama ada baris belum lunas, walau
  // sisanya Rp0 karena tertutup KU penuh — sama seperti kartu
  // pengirim di atas yang tampil dari baris terbukanya, bukan sisa.
  const centenganCard = cenRows.length ? { rows: cenRows, payments: cenPayments, totalTagihan: cenTotal, sisa: cenSisa } : null;
  return { pengirimCards, centenganCard };
}
