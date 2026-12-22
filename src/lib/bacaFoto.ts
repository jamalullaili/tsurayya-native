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
// Urutan model yang dicoba: akun baru Google (Des 2026) tidak lagi
// diberi akses gemini-2.5-flash ("no longer available to new users,
// use models/gemini-3.5...") — jadi mulai dari yang terbaru. Model
// tidak tersedia (404) ATAU sedang sibuk/penuh (429/5xx, mis. 503
// "high demand" laporan Jamalul 15 Des 23:08) → lanjut ke model
// berikutnya, lalu ulangi satu putaran lagi sesudah jeda singkat.
// Dulu 503 langsung gagal padahal model cadangan belum dicoba.
const DAFTAR_MODEL = ['gemini-3.5-flash', 'gemini-3-flash', 'gemini-2.5-flash'];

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
2. Catatan terkelompok per PENGIRIM: nama pengirim digarisbawahi (contoh: "P. Imam Kbm", "P. Kayun Tmgg", "P. Karmidi Blt") dan di dekatnya ada "Oks: <angka>" = ongkos pengirim itu.
3. Di bawah pengirim ada kelompok per BARANG (contoh: Ori, Tv, Rm, Asm, Spa, Sp, Chk, Cenk, Tijo). Ringkasan barang kadang ditulis di margin: nama barang + jumlah dus + total qty dalam kurung, mis. "Ori 8d (320)" = barang Ori, 8 dus, total 320 kg.
4. Di bawah barang ada daftar PEMBELI, satu baris per pembeli: "Nama qty @harga", mis. "H. SK 80 °70" = pembeli H. SK membeli 80 kg @ Rp70.000/kg. Angka kecil terangkat SEBELUM qty (superscript, mis. ²80 atau ⁵150) = jumlah dus/coli pembeli itu → field "dus".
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

export async function bacaFotoCatatan(
  kunci: string,
  gambar: Array<GambarFoto | string>,
  onStatus?: (teks: string) => void,
): Promise<HasilBacaFoto> {
  if (!(await adminGemini())) throw new Error('Hanya admin yang bisa memakai Foto Catatan.');
  const parts: any[] = [{ text: PROMPT }];
  for (const g of gambar) {
    const uri = typeof g === 'string' ? '' : g.uri;
    const data = typeof g === 'string' ? g : g.base64;
    const mimePicker = typeof g === 'string' ? '' : String(g.mimeType || '');
    parts.push({ inlineData: { mimeType: mimePicker.startsWith('image/') ? mimePicker : mimeDariUri(uri), data } });
  }
  const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let json: any = null;
  let gagalModel = '';
  let gagalTerakhir = '';
  const modelMati = new Set<string>();
  // Dua putaran: putaran pertama mencoba semua model, putaran kedua
  // mengulang model yang masih hidup sesudah jeda (lonjakan permintaan
  // 503 biasanya lewat dalam hitungan detik-menit).
  for (let putaran = 0; putaran < 2 && !json; putaran++) {
    if (putaran > 0) {
      onStatus?.('Pembaca foto sedang penuh. Menunggu sebentar lalu mencoba lagi…');
      await tunggu(4000);
    }
    for (const model of DAFTAR_MODEL) {
      if (modelMati.has(model)) continue;
      if (putaran > 0 || model !== DAFTAR_MODEL[0]) {
        onStatus?.('Model pembaca sedang sibuk, mencoba model lain…');
      }
      let res: Response;
      // Batas waktu per percobaan: koneksi menggantung tidak boleh
      // membuat layar "Membaca…" selamanya; lewat batas dianggap
      // gagal koneksi dan model berikutnya/putaran berikutnya dicoba.
      const pembatal = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timerBatas = pembatal ? setTimeout(() => pembatal.abort(), 90_000) : null;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': kunci.trim() },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
          }),
          signal: pembatal?.signal,
        });
      } catch (e: any) {
        if (timerBatas) clearTimeout(timerBatas);
        gagalTerakhir = e?.name === 'AbortError' ? 'timeout' : 'koneksi';
        continue;
      }
      const isi = await res.json().catch(() => null);
      if (timerBatas) clearTimeout(timerBatas);
      if (res.ok) {
        const teks = String(isi?.candidates?.[0]?.content?.parts?.map((x: any) => x?.text || '').join('') || '');
        if (teks.trim()) { json = isi; break; }
        gagalTerakhir = 'kosong';
        continue;
      }
      const pesan = String(isi?.error?.message || '');
      if (res.status === 404) { gagalModel = pesan; modelMati.add(model); continue; }
      if (res.status === 400 && /API key/i.test(pesan)) throw new Error('Kunci API tidak dikenal. Periksa lagi kunci yang dimasukkan.');
      if (res.status === 403) throw new Error('Kunci API ditolak. Pastikan kunci dari Google AI Studio dan API Gemini aktif.');
      if ([429, 500, 502, 503, 504].includes(res.status)) { gagalTerakhir = String(res.status); continue; }
      throw new Error(`Pembaca foto gagal (${res.status}). ${pesan.slice(0, 160)}`);
    }
    if (modelMati.size >= DAFTAR_MODEL.length) break;
  }
  if (!json) {
    if (gagalTerakhir === 'timeout') throw new Error('Pembaca foto terlalu lama menjawab (lewat 90 detik). Periksa koneksi internet, lalu ketuk Baca Foto lagi — fotonya tetap terpilih.');
    if (gagalTerakhir === 'koneksi') throw new Error('Tidak bisa menghubungi layanan pembaca foto. Periksa koneksi internet, lalu ketuk Baca Foto lagi — fotonya tetap terpilih.');
    if (gagalTerakhir === '429') throw new Error('Kuota pembaca foto habis untuk saat ini. Coba lagi beberapa menit lagi — fotonya tetap terpilih.');
    if (gagalTerakhir) throw new Error('Semua model pembaca foto sedang penuh (permintaan sedang tinggi). Tunggu 1–2 menit lalu ketuk Baca Foto lagi — fotonya tetap terpilih, tidak perlu memilih ulang.');
    throw new Error(`Model AI tidak tersedia untuk akun ini. ${gagalModel.slice(0, 160)}`);
  }
  const teks = String(json?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('') || '');
  const bersih = teks.replace(/```json|```/g, '').trim();
  let data: any;
  try { data = JSON.parse(bersih); } catch { throw new Error('Hasil bacaan foto tidak bisa dipahami. Coba foto yang lebih jelas dan tegak.'); }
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
        dus: uang(b?.dus),
        qtyTotal: qtyDesimal(b?.qtyTotal),
        pembeli: (Array.isArray(b?.pembeli) ? b.pembeli.slice(0, 200) : []).map((x: any) => ({
          nama: String(x?.nama || '').trim(),
          lapak: !!x?.lapak || /^lp(\s*ii)?$/i.test(String(x?.nama || '').trim()),
          lapakJenis: (String(x?.lapakJenis || '').trim().toLowerCase() === 'lapak ii'
            || /^lp\s*ii$/i.test(String(x?.nama || '').trim())) ? 'Lapak II' : 'Lapak',
          dus: uang(x?.dus),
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
  if (!hasil.pengirim.length && !hasil.diluar.length) throw new Error('Tidak ada catatan penjualan yang terbaca dari foto ini. Coba foto lebih dekat dan tegak.');
  return hasil;
}

/** Buang kunci Gemini: dipanggil saat keluar, ganti akun, dan akun
 *  hanya-lihat masuk, sama seperti token Drive. */
export async function hapusKunciGemini(): Promise<void> {
  await SecureStore.deleteItemAsync(K_KUNCI).catch(() => {});
}
