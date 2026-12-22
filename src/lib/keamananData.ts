// Fungsi keamanan murni (tanpa React Native) agar bisa diuji harness:
// validasi struktur cadangan, sel CSV anti-formula, string kanonis untuk
// checksum, dan pemecahan nilai besar untuk SecureStore.

export const TABEL_CADANGAN = [
  'pengirim', 'barang_masuk', 'transaksi_pengecer', 'diluar',
  'pembayaran', 'pembayaran_rincian', 'setoran_pengirim', 'pecahan_nota',
  'uang_makan_anak', 'uang_makan_bayar', 'uang_makan_absen', 'riwayat',
] as const;

// Kolom yang dikenal per tabel. Cadangan berisi kolom asing ditolak
// sebelum restore menulis apa pun: file yang diubah tangan tidak bisa
// menyusupkan kolom di luar skema aplikasi.
const KOLOM: Record<string, Record<string, string>> = {
  pengirim: { id: 'id', id_lama: 'idLama', hari: 'tanggal', nama: 'teks', jenis: 'teks', ongkos: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  barang_masuk: { id: 'id', id_lama: 'idLama', pengirim_id: 'idRef', hari: 'tanggal', nama: 'teks', dus: 'angka', qty: 'angka', modal: 'angka', modal_awal: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  transaksi_pengecer: { id: 'id', id_lama: 'idLama', barang_masuk_id: 'idRef', hari: 'tanggal', jenis: 'teks', pengecer: 'teks', qty: 'angka', harga: 'angka', total: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  diluar: { id: 'id', id_lama: 'idLama', hari: 'tanggal', nama: 'teks', mode: 'teks', nominal: 'angka', items: 'items', dihapus: 'bool', dibuat_pada: 'waktu' },
  pembayaran: { id: 'id', id_lama: 'idLama', grup_id: 'teks', kind: 'teks', nama: 'teks', tgl: 'tanggal', jumlah: 'angka', metode: 'teks', niat: 'teks', potongan: 'bool', target_ids: 'daftarId', dihapus: 'bool', dibuat_pada: 'waktu' },
  pembayaran_rincian: { id: 'id', id_lama: 'idLama', pembayaran_id: 'idRef', transaksi_id: 'idRef', jenis_transaksi: 'teks', jumlah: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  setoran_pengirim: { id: 'id', id_lama: 'idLama', pengirim_id: 'idRef', hari: 'tanggal', tanggal: 'tanggal', jumlah: 'angka', metode: 'teks', niat: 'teks', potongan: 'bool', tanggal_tagihan: 'daftarTanggal', dihapus: 'bool', dibuat_pada: 'waktu' },
  pecahan_nota: { id: 'id', id_lama: 'idLama', barang_masuk_id: 'idRef', urutan: 'angka', qty: 'angka', modal: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  uang_makan_anak: { id: 'id', id_lama: 'idLama', nama: 'teks', dihapus: 'bool', dibuat_pada: 'waktu' },
  uang_makan_bayar: { id: 'id', id_lama: 'idLama', anak_id: 'idRef', tanggal: 'tanggal', jumlah: 'angka', dihapus: 'bool', dibuat_pada: 'waktu' },
  uang_makan_absen: { id: 'id', id_lama: 'idLama', anak_id: 'idRef', hari: 'tanggal', tidak_hadir: 'bool', dihapus: 'bool', dibuat_pada: 'waktu' },
  // Isi riwayat tidak dibaca aplikasi; kolomnya dibatasi longgar tapi
  // tetap primitif agar tidak bisa membawa objek bersarang asing.
  riwayat: { id: 'id', id_lama: 'idLama', waktu: 'waktu', nama: 'teks', teks: 'teks', dihapus: 'bool', dibuat_pada: 'waktu' },
};

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const tanggalKalenderSah = (v: string) => {
  if (!TANGGAL.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

function nilaiSah(jenis: string, v: unknown): boolean {
  if (v === null || v === undefined) return true;
  switch (jenis) {
    case 'id': return typeof v === 'string' && v.trim().length > 0 && v.length <= 128;
    case 'idRef': return typeof v === 'string' && v.length <= 128;
    case 'idLama': return (typeof v === 'string' && v.length <= 128) || (typeof v === 'number' && Number.isFinite(v));
    case 'teks': return typeof v === 'string' && v.length <= 10000;
    case 'angka': return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15;
    case 'bool': return typeof v === 'boolean';
    case 'tanggal': return typeof v === 'string' && (v === '' || tanggalKalenderSah(v));
    case 'waktu': return typeof v === 'string' && v.length <= 64 && !Number.isNaN(Date.parse(v));
    case 'daftarId': return Array.isArray(v) && v.length <= 10000 && v.every((x) => typeof x === 'string' && x.length <= 128);
    case 'daftarTanggal': return Array.isArray(v) && v.length <= 10000 && v.every((x) => typeof x === 'string' && tanggalKalenderSah(x));
    case 'items': return Array.isArray(v) && v.length <= 1000 && v.every((it) => {
      if (!it || typeof it !== 'object' || Array.isArray(it)) return false;
      return Object.entries(it as Record<string, unknown>).every(([k, x]) => {
        if (k === 'nama') return x === null || x === undefined || (typeof x === 'string' && x.length <= 10000);
        if (['berat', 'qty', 'harga', 'total'].includes(k)) return x === null || x === undefined || (typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 1e15);
        return false;
      });
    });
    default: return false;
  }
}

/** Lempar Error bila struktur cadangan tidak ketat-sah. Dipanggil
 *  sebelum restore menulis satu baris pun. */
export function periksaStrukturCadangan(d: any, format: string): void {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('File bukan objek cadangan yang valid.');
  const kunciAtas = Object.keys(d);
  const dikenal = ['app', 'format', 'versi', 'exportedAt', 'tabel', 'checksum'];
  const asing = kunciAtas.filter((k) => !dikenal.includes(k));
  if (asing.length) throw new Error(`Cadangan berisi bagian asing (${asing.join(', ')}). Pemulihan dibatalkan.`);
  if (d.app !== 'ATS-TSURAYYA' || d.format !== format || d.versi !== 1
    || !d.tabel || typeof d.tabel !== 'object' || Array.isArray(d.tabel)) {
    throw new Error('Format cadangan tidak dikenali. Hanya file hasil "Simpan JSON" aplikasi ini yang bisa dipulihkan.');
  }
  if (d.exportedAt !== undefined && d.exportedAt !== null
    && (typeof d.exportedAt !== 'string' || Number.isNaN(Date.parse(d.exportedAt))
      || Date.parse(d.exportedAt) > Date.now() + 24 * 60 * 60 * 1000)) {
    throw new Error('Tanggal pembuatan cadangan tidak valid.');
  }
  if (d.checksum !== undefined && d.checksum !== null
    && (typeof d.checksum !== 'string' || !/^[0-9a-f]{64}$/i.test(d.checksum))) {
    throw new Error('Checksum cadangan tidak valid. Pemulihan dibatalkan.');
  }
  const tabelAsing = Object.keys(d.tabel).filter((t) => !(TABEL_CADANGAN as readonly string[]).includes(t));
  if (tabelAsing.length) throw new Error(`Cadangan berisi tabel asing (${tabelAsing.join(', ')}). Pemulihan dibatalkan.`);
  let total = 0;
  for (const t of TABEL_CADANGAN) {
    const rows = d.tabel[t];
    if (rows === undefined) throw new Error(`Cadangan tidak utuh: bagian "${t}" tidak ada. Pemulihan dibatalkan untuk melindungi data.`);
    if (!Array.isArray(rows)) throw new Error(`Bagian "${t}" pada cadangan tidak valid.`);
    total += rows.length;
    if (total > 200000) throw new Error('Cadangan terlalu besar. Pemulihan dibatalkan untuk melindungi data.');
    const idTerlihat = new Set<string>();
    for (const r of rows) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error(`Ada baris "${t}" pada cadangan yang tidak valid.`);
      for (const [kolom, nilai] of Object.entries(r)) {
        const jenis = KOLOM[t][kolom];
        if (!jenis) throw new Error(`Cadangan berisi kolom asing "${t}.${kolom}". Pemulihan dibatalkan.`);
        if (!nilaiSah(jenis, nilai)) throw new Error(`Nilai "${t}.${kolom}" pada cadangan tidak valid. Pemulihan dibatalkan.`);
      }
      if (typeof r.id !== 'string' || !r.id.trim()) throw new Error(`Ada baris "${t}" pada cadangan tanpa id yang valid.`);
      if (idTerlihat.has(r.id)) throw new Error(`Ada id dobel "${r.id}" pada bagian "${t}" cadangan.`);
      idTerlihat.add(r.id);
    }
  }
  if (total === 0) throw new Error('Cadangan tampak kosong. Pemulihan dibatalkan untuk melindungi data.');
}

// Tabel yang di server tidak punya kolom id_lama: kunci itu (cadangan
// lama bisa memuatnya) dibuang dari payload, RPC menolak kolom asing.
const TANPA_ID_LAMA = new Set(['pembayaran_rincian', 'pecahan_nota']);

/**
 * Payload RPC ats_pulihkan_cadangan: hanya 12 tabel dikenal, hanya
 * kolom allowlist per tabel (sama dengan KOLOM di atas), nilai null
 * dipertahankan agar kolom yang dikosongkan di cadangan ikut kosong.
 * Pemulihan atomik di server; tidak ada jalur tulis per tabel lagi.
 */
export function buatPayloadPulihkan(
  tabel: Record<string, Array<Record<string, unknown>>>,
): Record<string, Array<Record<string, unknown>>> {
  const hasil: Record<string, Array<Record<string, unknown>>> = {};
  for (const t of TABEL_CADANGAN) {
    const kolom = Object.keys(KOLOM[t]).filter((k) => !(k === 'id_lama' && TANPA_ID_LAMA.has(t)));
    hasil[t] = (tabel[t] ?? []).map((r) => {
      const baris: Record<string, unknown> = {};
      for (const k of kolom) if (r[k] !== undefined) baris[k] = r[k];
      return baris;
    });
  }
  return hasil;
}

/**
 * Pesan error pemulihan atomik. RPC belum terpasang TIDAK jatuh
 * diam-diam ke restore lama yang tidak atomik: ditolak jelas, data
 * tidak diubah. Error berkode dari server berarti transaksi server
 * batal seluruhnya (data lama utuh); error tanpa kode (jaringan
 * putus) hasilnya tidak diketahui, tetapi mengulang cadangan yang
 * sama aman karena restore idempoten.
 */
export function pesanErrorPulihkan(error: { code?: string; message?: string } | null | undefined): string {
  const pesan = String(error?.message ?? '').trim();
  const kode = String(error?.code ?? '').trim();
  if (kode === 'PGRST202' || kode === '42883'
    || /could not find the function.*ats_pulihkan_cadangan|function .*ats_pulihkan_cadangan.* does not exist/i.test(pesan)) {
    return 'Pemulihan atomik belum terpasang di server (fungsi ats_pulihkan_cadangan belum ada). '
      + 'Pemulihan dibatalkan dan data tidak diubah. Pasang supabase/rpc-restore-atomik.sql di Supabase dulu, lalu ulangi.';
  }
  if (kode === '42501' || /hanya admin/i.test(pesan)) {
    return 'Hanya admin yang boleh memulihkan cadangan. Data tidak diubah.';
  }
  if (kode) {
    return `Pemulihan gagal di server dan dibatalkan seluruhnya, data tidak diubah.${pesan ? ` (${pesan})` : ''}`;
  }
  return 'Pemulihan terputus sebelum ada jawaban server, jadi hasilnya tidak diketahui. '
    + 'Periksa data; bila belum berubah, ulangi pemulihan dari cadangan yang sama (aman diulang).'
    + (pesan ? ` (${pesan})` : '');
}

/** String kanonis (kunci terurut) untuk checksum: urutan kunci JSON
 *  tidak mengubah hasil, isi yang diubah mengubah checksum. */
export function stringKanonis(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(stringKanonis).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stringKanonis(o[k])).join(',') + '}';
}

/** Sel CSV: kutip ganda dilipat, dan awalan formula spreadsheet
 *  (= + - @ tab CR) dinetralkan dengan apostrof agar nama seperti
 *  "=cmd" tidak dieksekusi Excel/Sheets saat file dibuka. */
export function selCsv(v: unknown): string {
  // Angka asli (termasuk negatif sah) tetap angka di spreadsheet;
  // hanya teks berawalan formula yang dinetralkan.
  if (typeof v === 'number' && Number.isFinite(v)) return '"' + String(v) + '"';
  let s = String(v ?? '');
  if (/^[\t\r ]*[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

/** Pecah nilai panjang jadi potongan <= ukuran (SecureStore menolak
 *  nilai besar). Gabungannya harus persis nilai asal. */
export function pecahNilai(nilai: string, ukuran = 1500): string[] {
  if (!nilai) return [''];
  const hasil: string[] = [];
  for (let i = 0; i < nilai.length;) {
    let akhir = Math.min(i + ukuran, nilai.length);
    // Jangan belah pasangan surrogate di batas potongan.
    if (akhir < nilai.length) {
      const c = nilai.charCodeAt(akhir - 1);
      if (c >= 0xd800 && c <= 0xdbff) akhir -= 1;
    }
    hasil.push(nilai.slice(i, akhir));
    i = akhir;
  }
  return hasil;
}

export interface PenyimpananKunciNilai {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Adapter sesi Supabase di SecureStore (terenkripsi keystore), bukan
 * AsyncStorage plaintext. Nilai sesi lebih besar dari batas satu item
 * SecureStore, jadi dipecah; metadata ditulis terakhir sebagai penanda
 * utuh. Sesi lama di AsyncStorage dimigrasi sekali lalu dibuang dari
 * sana, jadi pengguna tidak dipaksa login ulang dan tidak ada batas
 * sesi baru yang ditambahkan.
 */
export function buatPenyimpananSesiAman(
  aman: PenyimpananKunciNilai,
  lama: PenyimpananKunciNilai,
): PenyimpananKunciNilai {
  const kunciMeta = (k: string) => `${k}__meta`;
  const kunciPotong = (k: string, gen: string, i: number) => `${k}__${gen}__${i}`;
  // Antrean per kunci: refresh/login/logout bersamaan tidak mencampur
  // potongan sesi lama dan baru.
  const antrean = new Map<string, Promise<unknown>>();
  const antre = <T,>(k: string, fn: () => Promise<T>): Promise<T> => {
    const sebelum = antrean.get(k) ?? Promise.resolve();
    const jalan = sebelum.catch(() => {}).then(fn);
    antrean.set(k, jalan);
    jalan.catch(() => {}).finally(() => { if (antrean.get(k) === jalan) antrean.delete(k); });
    return jalan;
  };
  let genCounter = 0;
  async function bacaMeta(k: string): Promise<{ jumlah: number; panjang: number; gen: string } | null> {
    try {
      const mentah = await aman.getItem(kunciMeta(k));
      if (!mentah) return null;
      const m = JSON.parse(mentah);
      if (!Number.isInteger(m?.jumlah) || m.jumlah < 1 || m.jumlah > 100
        || !Number.isInteger(m?.panjang) || m.panjang < 0
        || typeof m?.gen !== 'string' || !/^[a-z0-9]+$/.test(m.gen)) return null;
      return m;
    } catch { return null; }
  }
  async function hapusPotongan(k: string, gen: string, jumlah: number) {
    for (let i = 0; i < jumlah; i++) await aman.removeItem(kunciPotong(k, gen, i)).catch(() => {});
  }
  async function tulis(k: string, nilai: string): Promise<void> {
    const metaLama = await bacaMeta(k);
    // Generasi baru: potongan ditulis di kunci baru, metadata sebagai
    // penunjuk terakhir. Mati di tengah = sesi lama tetap utuh.
    const gen = `${Date.now().toString(36)}${(genCounter++).toString(36)}`;
    const potongan = pecahNilai(nilai);
    for (let i = 0; i < potongan.length; i++) await aman.setItem(kunciPotong(k, gen, i), potongan[i]);
    await aman.setItem(kunciMeta(k), JSON.stringify({ jumlah: potongan.length, panjang: nilai.length, gen }));
    if (metaLama) await hapusPotongan(k, metaLama.gen, metaLama.jumlah);
    await lama.removeItem(k).catch(() => {});
  }
  return {
    getItem: (k) => antre(k, async () => {
      const meta = await bacaMeta(k);
      if (meta) {
        const bagian: string[] = [];
        for (let i = 0; i < meta.jumlah; i++) {
          const potong = await aman.getItem(kunciPotong(k, meta.gen, i));
          if (potong === null) return null;
          bagian.push(potong);
        }
        const nilai = bagian.join('');
        return nilai.length === meta.panjang ? nilai : null;
      }
      const nilaiLama = await lama.getItem(k).catch(() => null);
      if (nilaiLama) {
        try { await tulis(k, nilaiLama); } catch { return nilaiLama; }
      }
      return nilaiLama;
    }),
    setItem: (k, nilai) => antre(k, () => tulis(k, nilai)),
    removeItem: (k) => antre(k, async () => {
      const meta = await bacaMeta(k);
      await aman.removeItem(kunciMeta(k)).catch(() => {});
      if (meta) await hapusPotongan(k, meta.gen, meta.jumlah);
      await lama.removeItem(k).catch(() => {});
    }),
  };
}
