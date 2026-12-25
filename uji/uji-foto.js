// Harness simulasi Foto Catatan: fetch dipalsukan, tidak ada
// panggilan jaringan/kunci asli. Compile dulu:
//   npx tsc src/lib/bacaFoto.ts --outDir /tmp/ujifoto --module commonjs
//     --target es2020 --skipLibCheck --ignoreConfig
// lalu salin berkas ini ke /tmp/ujifoto/uji-foto.js dan jalankan node.
const Module = require('module');
const muatAsli = Module._load;
Module._load = function (req, ...sisa) {
  if (req === 'expo-secure-store') return { getItemAsync: async () => '', setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1 };
  if (req === './supabase') return { supabase: { auth: { getSession: async () => ({ data: { session: { user: { email: 'admin@uji' } } } }) } } };
  if (req === './peran') return { peranDariEmail: () => 'admin' };
  return muatAsli.call(this, req, ...sisa);
};
const { bacaFotoCatatan } = require('./bacaFoto');

let lulus = 0, gagal = 0;
const cek = (nama, ok, info = '') => {
  if (ok) { lulus++; console.log('LULUS', nama); }
  else { gagal++; console.log('GAGAL', nama, info); }
};
const hasilValid = (nama) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify({
    tanggal: '2026-12-22',
    pengirim: [{ nama, ongkos: 1000, barang: [{ nama: 'Ori', dus: 1, qtyTotal: 80, pembeli: [{ nama: 'H. SK', lapak: false, lapakJenis: 'Lapak', dus: 0, qty: 80, harga: 70000, totalTertulis: null, tanggalLain: null }] }] }],
    diluar: [], dilewati: [],
  }) }] } }],
});
const respons = (status, isi) => ({ ok: status >= 200 && status < 300, status, json: async () => isi });
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
// Fetch palsu: peta model -> antrean perilaku {tunda, status, isi}
// atau fungsi(body, signal). Menghormati AbortSignal.
function pasangFetch(peta, catatan) {
  global.fetch = async (url, opt) => {
    const model = /models\/([^:]+):/.exec(url)[1];
    const body = JSON.parse(opt.body);
    catatan.push({ model, skema: !!body.generationConfig.responseSchema, signal: opt.signal, waktu: Date.now() });
    const antre = peta[model];
    const perilaku = Array.isArray(antre) ? antre.shift() : antre;
    if (!perilaku) throw new Error('model tak terduga ' + model);
    const p = typeof perilaku === 'function' ? perilaku(body, opt.signal) : perilaku;
    if (p.tunda) {
      await new Promise((selesai, tolak) => {
        const t = setTimeout(selesai, p.tunda);
        opt.signal.addEventListener('abort', () => { clearTimeout(t); const e = new Error('aborted'); e.name = 'AbortError'; tolak(e); });
      });
    }
    return respons(p.status ?? 200, p.isi ?? hasilValid(model));
  };
}
const OPSI = { jedaHedgeMs: 40, jedaHedgeLiteMs: 40, tahanLiteMs: 60, batasPercobaanMs: 400, jedaPutaranMs: 10 };
const GAMBAR = [{ base64: 'AAAA', mimeType: 'image/jpeg' }];

(async () => {
  // 1. Utama 503 → cadangan langsung mulai dan sukses.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': { status: 503, isi: { error: { message: 'high demand' } } }, 'gemini-3.6-flash': {} }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    cek('utama 503 cadangan sukses', h.pengirim[0].nama === 'gemini-3.6-flash' && c.length === 2, JSON.stringify(c.map(x => x.model)));
  }
  // 2. Utama lambat → hedge paralel, cadangan menang, utama dibatalkan.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': { tunda: 300 }, 'gemini-3.6-flash': { tunda: 10 } }, c);
    const mulai = Date.now();
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    await tidur(20);
    cek('utama lambat cadangan menang + utama dibatalkan',
      h.pengirim[0].nama === 'gemini-3.6-flash' && c[0].signal.aborted && Date.now() - mulai < 200,
      `${Date.now() - mulai}ms aborted=${c[0].signal.aborted}`);
  }
  // 3. Semua sibuk → putaran kedua model kuat saja, lalu gagal jujur.
  {
    const c = [];
    const sibuk = () => ({ status: 503, isi: { error: { message: 'high demand' } } });
    pasangFetch({ 'gemini-3.8-flash': [sibuk(), sibuk()], 'gemini-3.6-flash': [sibuk(), sibuk()], 'gemini-3.5-flash-lite': sibuk() }, c);
    let pesan = '';
    try { await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI); } catch (e) { pesan = e.message; }
    cek('semua sibuk: 3+2 percobaan lalu pesan penuh',
      /sedang penuh/.test(pesan) && c.length === 5 && c.filter(x => x.model.includes('lite')).length === 1,
      `${pesan} panggilan=${c.map(x => x.model).join(',')}`);
  }
  // 4. Model 404 → ditandai mati, cadangan sukses, tidak dicoba lagi.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': { status: 404, isi: { error: { message: 'not found' } } }, 'gemini-3.6-flash': {} }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    cek('model 404 dilewati', h.pengirim[0].nama === 'gemini-3.6-flash' && c.length === 2);
  }
  // 5. Skema ditolak 400 → ulangi model sama tanpa skema, sukses.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': [
      { status: 400, isi: { error: { message: 'responseSchema not supported' } } }, {},
    ] }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    cek('skema ditolak fallback polos', h.pengirim[0].nama === 'gemini-3.8-flash' && c.length === 2 && c[0].skema && !c[1].skema);
  }
  // 6. Hasil kosong/tidak valid tidak menang atas hasil valid.
  {
    const c = [];
    pasangFetch({
      'gemini-3.8-flash': { isi: { candidates: [{ content: { parts: [{ text: '{"tanggal":"","pengirim":[],"diluar":[],"dilewati":[]}' }] } }] } },
      'gemini-3.6-flash': { tunda: 30 },
    }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    cek('hasil kosong tidak menang', h.pengirim[0].nama === 'gemini-3.6-flash');
  }
  // 7. Lite cepat tapi model kuat masih jalan → kuat yang menang.
  {
    const c = [];
    pasangFetch({
      'gemini-3.8-flash': { tunda: 130 },
      'gemini-3.6-flash': { status: 503, isi: { error: { message: 'sibuk' } } },
      'gemini-3.5-flash-lite': { tunda: 5 },
    }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, { ...OPSI, tahanLiteMs: 250 });
    cek('lite ditahan, model kuat menang', h.pengirim[0].nama === 'gemini-3.8-flash', h.pengirim[0].nama);
  }
  // 8. Kunci salah fatal: tidak mencoba model lain.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': { status: 400, isi: { error: { message: 'API key not valid' } } } }, c);
    let pesan = '';
    try { await bacaFotoCatatan('kunci-salah', GAMBAR, null, OPSI); } catch (e) { pesan = e.message; }
    cek('kunci salah pesan jelas tanpa fallback', /Kunci API tidak dikenal/.test(pesan) && c.length === 1, pesan);
  }
  // 9. Utama cepat sukses → hemat: hanya 1 panggilan.
  {
    const c = [];
    pasangFetch({ 'gemini-3.8-flash': { tunda: 10 } }, c);
    const h = await bacaFotoCatatan('kunci-uji', GAMBAR, null, OPSI);
    cek('utama cepat hanya 1 panggilan', h.pengirim[0].nama === 'gemini-3.8-flash' && c.length === 1);
  }
  console.log(`\n${lulus} lulus, ${gagal} gagal`);
  process.exit(gagal ? 1 : 0);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(1); });
