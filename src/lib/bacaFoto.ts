import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabase';
import { peranDariEmail } from './peran';

// Pembaca foto buku catatan harian Jamalul memakai AI gambar Gemini
// (kunci API milik pengguna sendiri, disimpan HANYA di SecureStore
// perangkat ini — tidak pernah dikirim ke server ATS-TSURAYYA).
// Aturan baca mengikuti pola buku yang dijelaskan Jamalul 9 Des 2026:
// - Per hari per pengirim: kepala nama digarisbawahi + "Oks" = ongkos.
// - Per barang: ringkasan dus + total qty, lalu daftar pembeli
//   "nama qty @harga"; angka kecil di depan qty = jumlah dus/coli.
// - "Lp" = Lapak; "Du" = UANG LAPAK: total uangnya yang berlaku,
//   harga menyesuaikan total (bukan qty x harga).
// - "Ss" bertanggal lain = sisa yang terjual belakangan di tanggal itu.
// - Selisih total tertulis pembeli dari qty x harga = potongan bayar.
// - Kelompok tanpa pengirim = Diluar.
// - Catatan pembayaran (Bon, Jumlah akhir) dilewati.

const K_KUNCI = 'ats_gemini_api_key';
// Model stabil Des 2026, urut kualitas. Dulu berurutan penuh
// (3.5-flash deprecated/routed, 3-flash, 2.5-flash routed) dengan
// batas 90 detik per model: satu model sibuk/lambat membuat layar
// menunggu sangat lama lalu tetap gagal (laporan Jamalul 24 Des).
// Sekarang hedged: utama jalan duluan sendirian; cadangan kuat
// berikutnya mulai paralel bila utama gagal sibuk ATAU belum
// menjawab sesudah jeda hedge; hasil valid pertama menang dan
// sisanya dibatalkan. Model lite paling akhir dan hasilnya ditahan
// sebentar bila model kuat masih berjalan, supaya yang lebih lemah
// tidak menang hanya karena lebih cepat.
const DAFTAR_MODEL = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
const JEDA_HEDGE_MS = 12_000;      // utama belum menjawab → cadangan paralel
const JEDA_HEDGE_LITE_MS = 10_000; // cadangan kuat belum menjawab → lite ikut
const TAHAN_LITE_MS = 8_000;       // beri model kuat kesempatan menang duluan
const BATAS_PERCOBAAN_MS = 45_000;
const JEDA_PUTARAN_MS = 3_000;

// Skema JSON terstruktur: bentuk keluaran dikunci server, jauh lebih
// jarang JSON rusak/kosong. Bila model menolak skema (400), percobaan
// yang sama diulang sekali tanpa skema — bukan gagal total.
const SKEMA_HASIL: any = {
  type: 'OBJECT',
  properties: {
    tanggal: { type: 'STRING' },
    pengirim: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nama: { type: 'STRING' },
          ongkos: { type: 'NUMBER' },
          barang: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                nama: { type: 'STRING' },
                dus: { type: 'NUMBER' },
                qtyTotal: { type: 'NUMBER' },
                pembeli: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      nama: { type: 'STRING' },
                      lapak: { type: 'BOOLEAN' },
                      lapakJenis: { type: 'STRING' },
                      dus: { type: 'NUMBER' },
                      qty: { type: 'NUMBER' },
                      harga: { type: 'NUMBER' },
                      totalTertulis: { type: 'NUMBER', nullable: true },
                      tanggalLain: { type: 'STRING', nullable: true },
                    },
                    required: ['nama', 'lapak', 'dus', 'qty', 'harga'],
                  },
                },
              },
              required: ['nama', 'dus', 'qtyTotal', 'pembeli'],
            },
          },
        },
        required: ['nama', 'ongkos', 'barang'],
      },
    },
    diluar: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nama: { type: 'STRING' },
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                nama: { type: 'STRING' },
                qty: { type: 'NUMBER' },
                harga: { type: 'NUMBER' },
              },
              required: ['nama', 'qty', 'harga'],
            },
          },
        },
        required: ['nama', 'items'],
      },
    },
    dilewati: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['tanggal', 'pengirim', 'diluar', 'dilewati'],
};

async function adminGemini(): Promise<boolean> {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } } as any));
  return peranDariEmail(data.session?.user?.email) === 'admin';
}
export async function ambilKunciGemini(): Promise<string> {
  if (!(await adminGemini())) return '';
  try { return (await SecureStore.getItemAsync(K_KUNCI)) || ''; } catch { return ''; }
}
export async function simpanKunciGemini(k: string): Promise<void> {
  if (!(await adminGemini())) throw new Error('Hanya admin yang bisa menyimpan kunci Gemini.');
  const v = k.trim();
  if (v) await SecureStore.setItemAsync(K_KUNCI, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  else await SecureStore.deleteItemAsync(K_KUNCI);
}

export interface PembeliFoto {
  nama: string;          // '' bila Lapak
  lapak: boolean;
  lapakJenis?: 'Lapak' | 'Lapak II';
  dus: number;           // angka kecil di depan qty (0 bila tidak ada)
  qty: number;
  harga: number;         // rupiah penuh per kg
  totalTertulis: number | null; // total yang tertulis di buku (rupiah penuh)
  tanggalLain: string | null;   // ISO yyyy-mm-dd untuk baris "Ss" bertanggal lain
}
export interface BarangFoto {
  nama: string;
  dus: number;
  qtyTotal: number;      // total qty barang menurut buku (0 bila tidak tertulis)
  pembeli: PembeliFoto[];
}
export interface PengirimFoto {
  nama: string;
  ongkos: number;        // rupiah penuh
  barang: BarangFoto[];
}
export interface DiluarFoto {
  nama: string;
  items: Array<{ nama: string; qty: number; harga: number }>;
}
export interface HasilBacaFoto {
  tanggal: string;       // ISO yyyy-mm-dd
  pengirim: PengirimFoto[];
  diluar: DiluarFoto[];
  dilewati: string[];    // catatan yang sengaja dilewati (pembayaran dsb)
}

const PROMPT = `Kamu membaca foto buku catatan penjualan harian tulisan tangan (bahasa Indonesia, usaha sayur/buah grosir). Ekstrak SEMUA isinya menjadi JSON. Aturan pola buku ini:

1. Kepala halaman biasanya berisi hari & tanggal (mis. "Senin 7 Des 26") → keluarkan sebagai "tanggal" format yyyy-mm-dd.
2. Catatan terkelompok per PENGIRIM: nama pengirim digarisbawahi (contoh: "P. Imam Kbm", "P. Kayun Tmgg", "P. Karmidi Blt") dan di dekatnya ada "Oks: <angka>" = ongkos pengirim itu. Bila kepala nama yang sama muncul dua kali dalam satu hari, itu DUA surat terpisah: keluarkan dua entri pengirim se-nama, masing-masing dengan ongkos dan barangnya sendiri, JANGAN digabung.
3. Di bawah pengirim ada kelompok per BARANG (contoh: Ori, Tv, Rm, Asm, Spa, Sp, Chk, Cenk, Tijo). Ringkasan barang kadang ditulis di margin: nama barang + jumlah dus + total qty dalam kurung, mis. "Ori 8d (320)" = barang Ori, 8 dus, total 320 kg. Dus/coli boleh desimal: tulisan "2,5d" berarti dus 2.5, JANGAN dibulatkan dan jangan dibaca 25.
4. Di bawah barang ada daftar PEMBELI, satu baris per pembeli: "Nama qty @harga", mis. "H. SK 80 °70" = pembeli H. SK membeli 80 kg @ Rp70.000/kg. Angka kecil terangkat SEBELUM qty (superscript, mis. ²80 atau ⁵150) = jumlah dus/coli pembeli itu → field "dus"; dus/coli pembeli juga boleh desimal (mis. 1,5 → 1.5).
5. Baris "Lp = ..." adalah penjualan LAPAK: "lapak": true, "lapakJenis": "Lapak", "nama": "". Baris "Lp II" sama, tetapi "lapakJenis": "Lapak II". Di dekatnya "Du: <angka>" = total uang lapak (yang berlaku). Untuk Lapak, "totalTertulis" = nilai Du dalam rupiah penuh, dan "harga" = harga per kg yang tertulis bila ada. WAJIB: SETIAP baris Lp pada foto HARUS muncul sebagai pembeli lapak pada barangnya — jangan pernah melewatkan baris Lp, termasuk Lp yang qty-nya ditulis sebagai pecahan/pembagi di bawah nama barang.
6. Baris bertanda "Ss" dengan tanggal lain (mis. "8/12 Ss: 87 °68") = sisa barang yang terjual pada tanggal lain itu → pembeli dengan "tanggalLain" format yyyy-mm-dd (tahun mengikuti tanggal halaman). WAJIB: bila baris Ss tidak ada nama pembelinya, isi "nama" dengan "Ss" — JANGAN dikosongkan.
7. UANG: buku memakai singkatan ribuan. Harga seperti "68" berarti Rp68.000; total seperti "7.684" berarti Rp7.684.000; tetapi "66.250" sebagai harga berarti Rp66.250 (bukan ribuan). Gunakan cek silang qty x harga ≈ total untuk memutuskan skala. KELUARKAN SEMUA UANG DALAM RUPIAH PENUH (bilangan bulat, tanpa titik).
8. Bila total tertulis pembeli berbeda dari qty x harga, isi "totalTertulis" dengan total tertulisnya (rupiah penuh); bila sama atau tidak tertulis, isi null.
9. Kelompok yang TIDAK berada di bawah pengirim mana pun (tidak ada kepala nama pengirim di atasnya) adalah DILUAR — contohnya kelompok di bagian bawah halaman yang berisi beberapa nama orang dengan rincian qty@harga masing-masing dan total kelompok di bawahnya, tanpa kepala pengirim. WAJIB keluarkan sebagai entri diluar {nama: nama pembeli, items: [{nama: nama barang/kelompoknya (boleh string kosong bila tidak jelas), qty, harga}]} — jangan menempelkan kelompok ini ke pengirim terakhir dan jangan membuangnya.
10. Catatan pembayaran & total akhir halaman (mis. "Bon Hls ...", "Jumlah = ...", angka yang dilingkari) JANGAN dimasukkan sebagai penjualan; sebutkan ringkas di array "dilewati".
11. Nama barang pakai ejaan persis seperti tertulis (Ori, Tv, Rm, Rm.P, Rp, Cmk, Tm, Spa, Sp, Chk, Chb, Asm, Cenk, Tijo, dst). Nama orang pakai ejaan persis seperti tertulis.
12. Bila ragu membaca angka, pilih angka yang membuat qty x harga paling dekat dengan total tertulis.
13. SEBELUM menjawab, telusuri ulang foto dari atas ke bawah dan periksa: (a) setiap baris "Lp" sudah menjadi pembeli lapak; (b) setiap baris "Ss" sudah menjadi pembeli (nama "Ss" bila tanpa nama); (c) kelompok tanpa kepala pengirim sudah masuk "diluar"; (d) jumlah qty pembeli tiap barang sama dengan total qty barang di margin bila tertulis. Perbaiki dulu bila ada yang kurang, baru keluarkan JSON.

Keluarkan HANYA JSON valid dengan bentuk persis:
{"tanggal":"yyyy-mm-dd","pengirim":[{"nama":"...","ongkos":0,"barang":[{"nama":"...","dus":0,"qtyTotal":0,"pembeli":[{"nama":"...","lapak":false,"lapakJenis":"Lapak","dus":0,"qty":0,"harga":0,"totalTertulis":null,"tanggalLain":null}]}]}],"diluar":[{"nama":"...","items":[{"nama":"...","qty":0,"harga":0}]}],"dilewati":["..."]}`;

export interface GambarFoto { uri?: string; base64: string; mimeType?: string }

/** Mime gambar dari ekstensi uri foto (galeri bisa PNG/WEBP/HEIC,
 *  bukan selalu JPEG kamera). Tanpa ekstensi dikenal -> JPEG. */
export function mimeDariUri(uri: string | null | undefined): string {
  const bersih = String(uri || '').split(/[?#]/)[0].toLowerCase();
  if (bersih.endsWith('.png')) return 'image/png';
  if (bersih.endsWith('.webp')) return 'image/webp';
  if (bersih.endsWith('.heic')) return 'image/heic';
  if (bersih.endsWith('.heif')) return 'image/heif';
  if (bersih.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

// Opsi waktu hanya untuk harness simulasi; pemakaian nyata memakai
// nilai bawaan di atas.
export interface OpsiWaktuBaca {
  jedaHedgeMs?: number;
  jedaHedgeLiteMs?: number;
  tahanLiteMs?: number;
  batasPercobaanMs?: number;
  jedaPutaranMs?: number;
}

type JenisGagal = 'sibuk' | 'kuota' | 'timeout' | 'koneksi' | 'kosong' | 'tidakValid' | 'modelMati' | 'ditolak';
interface GagalBaca { jenis: JenisGagal; model: string; pesan: string }
interface MenangBaca { hasil: HasilBacaFoto; model: string }

/** Ubah JSON mentah model jadi hasil ternormalisasi, atau null bila
 *  kosong/tidak valid — hasil seperti itu TIDAK boleh menang atas
 *  percobaan lain yang masih berjalan. */
function normalisasiHasil(data: any): HasilBacaFoto | null {
  if (!data || typeof data !== 'object') return null;
  if (!Array.isArray(data.pengirim) && !Array.isArray(data.diluar)) return null;
  // Qty boleh desimal (16,5 kg) dan TIDAK dibulatkan; uang selalu
  // rupiah bulat. Angka string cara Indonesia ("16,5", "7.684.000")
  // ikut dipahami: koma = desimal, titik = pemisah ribuan.
  const angkaMentah = (v: any) => {
    if (typeof v === 'string') {
      let s = v.trim().replace(/[^0-9.,-]/g, '');
      if (s.includes(',')) {
        const a = s.split(',');
        s = a.slice(0, -1).join('').replace(/[.,]/g, '') + '.' + a[a.length - 1].replace(/\./g, '');
      } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
      const n = Number(s);
      return Number.isFinite(n) ? n : 0;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const uang = (v: any) => { const n = angkaMentah(v); return n > 0 ? Math.round(n) : 0; };
  const qtyDesimal = (v: any) => { const n = angkaMentah(v); return n > 0 ? Math.round(n * 1000) / 1000 : 0; };
  const hasil: HasilBacaFoto = {
    tanggal: /^\d{4}-\d{2}-\d{2}$/.test(String(data?.tanggal || '')) ? String(data.tanggal) : '',
    pengirim: (Array.isArray(data?.pengirim) ? data.pengirim.slice(0, 50) : []).map((p: any) => ({
      nama: String(p?.nama || '').trim(),
      ongkos: uang(p?.ongkos),
      barang: (Array.isArray(p?.barang) ? p.barang.slice(0, 50) : []).map((b: any) => ({
        nama: String(b?.nama || '').trim(),
        dus: qtyDesimal(b?.dus),
        qtyTotal: qtyDesimal(b?.qtyTotal),
        pembeli: (Array.isArray(b?.pembeli) ? b.pembeli.slice(0, 200) : []).map((x: any) => ({
          nama: String(x?.nama || '').trim(),
          lapak: !!x?.lapak || /^lp(\s*ii)?$/i.test(String(x?.nama || '').trim()),
          lapakJenis: (String(x?.lapakJenis || '').trim().toLowerCase() === 'lapak ii'
            || /^lp\s*ii$/i.test(String(x?.nama || '').trim())) ? 'Lapak II' : 'Lapak',
          dus: qtyDesimal(x?.dus),
          qty: qtyDesimal(x?.qty),
          harga: uang(x?.harga),
          totalTertulis: x?.totalTertulis == null ? null : uang(x.totalTertulis) || null,
          tanggalLain: /^\d{4}-\d{2}-\d{2}$/.test(String(x?.tanggalLain || '')) ? String(x.tanggalLain) : null,
        })),
      })),
    })),
    diluar: (Array.isArray(data?.diluar) ? data.diluar.slice(0, 100) : []).map((d: any) => ({
      nama: String(d?.nama || '').trim(),
      items: (Array.isArray(d?.items) ? d.items.slice(0, 50) : []).map((it: any) => ({
        nama: String(it?.nama || '').trim(),
        qty: qtyDesimal(it?.qty),
        harga: uang(it?.harga),
      })),
    })),
    dilewati: (Array.isArray(data?.dilewati) ? data.dilewati : []).map((s: any) => String(s)).filter(Boolean),
  };
  if (!hasil.pengirim.length && !hasil.diluar.length) return null;
  return hasil;
}

export async function bacaFotoCatatan(
  kunci: string,
  gambar: Array<GambarFoto | string>,
  onStatus?: (teks: string) => void,
  opsi?: OpsiWaktuBaca,
): Promise<HasilBacaFoto> {
  if (!(await adminGemini())) throw new Error('Hanya admin yang bisa memakai Foto Catatan.');
  const jedaHedge = opsi?.jedaHedgeMs ?? JEDA_HEDGE_MS;
  const jedaHedgeLite = opsi?.jedaHedgeLiteMs ?? JEDA_HEDGE_LITE_MS;
  const tahanLite = opsi?.tahanLiteMs ?? TAHAN_LITE_MS;
  const batasPercobaan = opsi?.batasPercobaanMs ?? BATAS_PERCOBAAN_MS;
  const jedaPutaran = opsi?.jedaPutaranMs ?? JEDA_PUTARAN_MS;
  const parts: any[] = [{ text: PROMPT }];
  for (const g of gambar) {
    const uri = typeof g === 'string' ? '' : g.uri;
    const data = typeof g === 'string' ? g : g.base64;
    const mimePicker = typeof g === 'string' ? '' : String(g.mimeType || '');
    parts.push({ inlineData: { mimeType: mimePicker.startsWith('image/') ? mimePicker : mimeDariUri(uri), data } });
  }
  const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const modelMati = new Set<string>();
  const semuaGagal: GagalBaca[] = [];

  // Satu percobaan satu model. Melempar Error hanya untuk kunci
  // salah/ditolak (fatal, tidak ada gunanya mencoba model lain);
  // kegagalan lain dikembalikan sebagai GagalBaca.
  const cobaModel = async (model: string, pembatal: AbortController): Promise<MenangBaca | GagalBaca> => {
    let pakaiSkema = true;
    for (;;) {
      let res: Response;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': kunci.trim() },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: pakaiSkema
              ? { temperature: 0.1, responseMimeType: 'application/json', responseSchema: SKEMA_HASIL }
              : { temperature: 0.1, responseMimeType: 'application/json' },
          }),
          signal: pembatal.signal,
        });
      } catch (e: any) {
        // Dibatalkan karena percobaan lain menang / batas waktu:
        // dibedakan lewat sinyal + penanda timeout di pembatal.
        if ((pembatal as any).__timeout) return { jenis: 'timeout', model, pesan: '' };
        if (pembatal.signal.aborted) return { jenis: 'koneksi', model, pesan: 'dibatalkan' };
        return { jenis: 'koneksi', model, pesan: String(e?.message || '') };
      }
      const isi = await res.json().catch(() => null);
      if (res.ok) {
        const teks = String(isi?.candidates?.[0]?.content?.parts?.map((x: any) => x?.text || '').join('') || '');
        if (!teks.trim()) return { jenis: 'kosong', model, pesan: '' };
        let data: any = null;
        try { data = JSON.parse(teks.replace(/```json|```/g, '').trim()); } catch { /* tidak valid */ }
        const hasil = data ? normalisasiHasil(data) : null;
        if (!hasil) return { jenis: 'tidakValid', model, pesan: '' };
        return { hasil, model };
      }
      const pesan = String(isi?.error?.message || '');
      if (res.status === 400 && /API key/i.test(pesan)) throw new Error('Kunci API tidak dikenal. Periksa lagi kunci yang dimasukkan.');
      if (res.status === 403) throw new Error('Kunci API ditolak. Pastikan kunci dari Google AI Studio dan API Gemini aktif.');
      if (res.status === 404) return { jenis: 'modelMati', model, pesan };
      if (res.status === 400 && pakaiSkema) {
        // Skema/konfigurasi ditolak model ini: ulangi sekali polos.
        pakaiSkema = false;
        continue;
      }
      if (res.status === 429) return { jenis: 'kuota', model, pesan };
      if ([500, 502, 503, 504].includes(res.status)) return { jenis: 'sibuk', model, pesan };
      // 400 lain sesudah polos / status tak dikenal: model ini
      // dilewati, model lain masih boleh menang.
      return { jenis: 'ditolak', model, pesan: `${res.status} ${pesan}`.trim() };
    }
  };

  // Satu putaran hedged atas daftar model: mulai pertama, berikutnya
  // mulai saat sebelumnya gagal atau jeda hedge lewat. Hasil valid
  // pertama menang (lite ditahan sebentar), sisanya dibatalkan.
  const putaran = async (daftar: string[]): Promise<MenangBaca | null> => {
    const model = daftar.filter((m) => !modelMati.has(m));
    if (!model.length) return null;
    const pembatal = new Map<string, AbortController>();
    const berjalan = new Set<string>();
    const antre: Array<MenangBaca | GagalBaca> = [];
    let bangun: (() => void) | null = null;
    const kabari = () => { const b = bangun; bangun = null; b?.(); };
    let berikutnya = 0;
    let timerHedge: any = null;
    let liteDitahan: MenangBaca | null = null;
    let timerLite: any = null;
    let liteBolehMenang = false;

    const mulai = () => {
      if (berikutnya >= model.length) return;
      const m = model[berikutnya++];
      const ac = new AbortController();
      pembatal.set(m, ac);
      berjalan.add(m);
      const timerBatas = setTimeout(() => { (ac as any).__timeout = true; ac.abort(); }, batasPercobaan);
      cobaModel(m, ac)
        .then((r) => antre.push(r))
        .catch((e) => antre.push({ jenis: 'ditolak', model: m, pesan: `__fatal__${e?.message || e}` } as GagalBaca))
        .finally(() => { clearTimeout(timerBatas); berjalan.delete(m); kabari(); });
      // Jadwalkan hedge berikutnya dari awal percobaan ini.
      if (berikutnya < model.length) {
        if (timerHedge) clearTimeout(timerHedge);
        const jeda = model[berikutnya].includes('lite') ? jedaHedgeLite : jedaHedge;
        timerHedge = setTimeout(() => {
          onStatus?.('Pembaca foto lambat, mencoba pembaca lain…');
          mulai();
          kabari();
        }, jeda);
      }
    };

    const selesai = (menang: MenangBaca | null) => {
      if (timerHedge) clearTimeout(timerHedge);
      if (timerLite) clearTimeout(timerLite);
      for (const ac of pembatal.values()) ac.abort();
      return menang;
    };

    mulai();
    for (;;) {
      while (antre.length) {
        const r = antre.shift()!;
        if ('hasil' in r) {
          const kuatBerjalan = [...berjalan].some((m) => !m.includes('lite'));
          if (r.model.includes('lite') && kuatBerjalan && !liteBolehMenang) {
            liteDitahan = r;
            onStatus?.('Hampir selesai, menunggu pembaca utama…');
            timerLite = setTimeout(() => { liteBolehMenang = true; kabari(); }, tahanLite);
            continue;
          }
          return selesai(r);
        }
        if (r.pesan.startsWith('__fatal__')) {
          selesai(null);
          throw new Error(r.pesan.slice('__fatal__'.length));
        }
        semuaGagal.push(r);
        if (r.jenis === 'modelMati') modelMati.add(r.model);
        if (r.pesan !== 'dibatalkan' && berikutnya < model.length) {
          onStatus?.('Pembaca foto sibuk, mencoba pembaca lain…');
          if (timerHedge) clearTimeout(timerHedge);
          mulai();
        }
      }
      if (liteDitahan && (liteBolehMenang || ![...berjalan].some((m) => !m.includes('lite')))) {
        return selesai(liteDitahan);
      }
      if (!berjalan.size && berikutnya >= model.length) return selesai(liteDitahan);
      await new Promise<void>((r) => { bangun = r; });
    }
  };

  let menang = await putaran(DAFTAR_MODEL);
  if (!menang) {
    // Putaran kedua hanya bila ada kegagalan sibuk/timeout/koneksi
    // (lonjakan sesaat) — bukan bila semua kuota habis (mengulang
    // hanya membakar kuota) atau semua hasil tidak terbaca.
    const layakUlang = semuaGagal.some((g) => ['sibuk', 'timeout', 'koneksi'].includes(g.jenis) && g.pesan !== 'dibatalkan');
    const kuat = DAFTAR_MODEL.filter((m) => !m.includes('lite') && !modelMati.has(m));
    if (layakUlang && kuat.length) {
      onStatus?.('Semua pembaca sibuk, mencoba sekali lagi…');
      await tunggu(jedaPutaran);
      menang = await putaran(kuat);
    }
  }
  if (menang) return menang.hasil;

  const jenis = new Set(semuaGagal.map((g) => g.jenis));
  if (jenis.size === 1 && jenis.has('modelMati')) {
    throw new Error(`Model AI tidak tersedia untuk akun ini. ${semuaGagal[0].pesan.slice(0, 160)}`);
  }
  if ([...jenis].every((j) => j === 'kosong' || j === 'tidakValid')) {
    throw new Error('Tidak ada catatan penjualan yang terbaca dari foto ini. Coba foto lebih dekat dan tegak.');
  }
  if (jenis.has('kuota') && ![...jenis].some((j) => j === 'sibuk')) {
    throw new Error('Kuota pembaca foto habis untuk saat ini. Coba lagi beberapa menit lagi — fotonya tetap terpilih.');
  }
  if ([...jenis].every((j) => j === 'timeout' || j === 'koneksi')) {
    throw new Error('Tidak bisa menghubungi layanan pembaca foto. Periksa koneksi internet, lalu ketuk Baca Foto lagi — fotonya tetap terpilih.');
  }
  throw new Error('Semua model pembaca foto sedang penuh (permintaan sedang tinggi). Tunggu 1–2 menit lalu ketuk Baca Foto lagi — fotonya tetap terpilih, tidak perlu memilih ulang.');
}

/** Buang kunci Gemini: dipanggil saat keluar, ganti akun, dan akun
 *  hanya-lihat masuk, sama seperti token Drive. */
export async function hapusKunciGemini(): Promise<void> {
  await SecureStore.deleteItemAsync(K_KUNCI).catch(() => {});
}
