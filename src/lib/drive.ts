import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';

WebBrowser.maybeCompleteAuthSession();

// ============================================================================
// Google Drive — mengikuti implementasi web (index.html):
// OAuth implicit (response_type=token) dengan client ID & scope yang sama,
// folder "ATS-TSURAYYA BACKUP", file cadangan JSON, maksimal 30 cadangan.
// Token disimpan di SecureStore (bukan AsyncStorage) dan dibuang saat 401,
// persis perilaku web yang mengosongkan token saat Drive menjawab 401.
// ============================================================================

const CLIENT_ID = '747476887362-4mpjr3jdfi81e4lldspn5murtdnoj1st.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const NAMA_FOLDER = 'ATS-TSURAYYA BACKUP';
// Cadangan dari aplikasi diberi penanda nama sendiri agar pemangkasan 30
// berkas tidak menghapus cadangan milik web di folder yang sama.
export const PREFIX_FILE_APP = 'ATS-BACKUP-APP-';
const KUNCI_TOKEN = 'ats_drive_token';
const KUNCI_STATE = 'ats_drive_state_login';

/** Urai token/error dari URL balik halaman perantara oauth.html:
 *  ats-tsurayya://oauth#access_token=... (aplikasi terpasang) atau
 *  exp://.../--/oauth#access_token=... (Expo Go). */
export function uraiUrlOAuth(url: string): { token: string; detik: number; state: string; error: string } | null {
  // Hanya skema/path balik yang persis dikenal, bukan URL apa pun
  // yang mengandung kata oauth.
  if (!url || !(/^(ats-tsurayya:\/\/oauth|exp:\/\/[^#?]+\/--\/oauth)([?#]|$)/.test(url))) return null;
  const potong = url.includes('#') ? url.split('#').slice(1).join('#')
    : url.includes('?') ? url.split('?').slice(1).join('?') : '';
  if (!potong) return null;
  const params = new URLSearchParams(potong);
  const token = params.get('access_token') || '';
  const error = params.get('error_description') || params.get('error') || '';
  if (!token && !error) return null;
  const detikMentah = Number(params.get('expires_in')) || 3600;
  return { token, detik: Math.min(7200, Math.max(60, detikMentah)), state: params.get('state') || '', error };
}

export interface DriveFile { id: string; name: string; createdTime?: string; }

interface TokenTersimpan { token: string; kedaluwarsa: number; }

/** Buang token Drive + state login yang menggantung. Dipanggil saat
 *  keluar, ganti akun, dan akun hanya-lihat masuk: token milik admin
 *  tidak boleh diwarisi akun berikutnya di HP yang sama. */
export async function hapusTokenDrive(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KUNCI_TOKEN).catch(() => {}),
    SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {}),
  ]);
}

/** `aktif` hanya true untuk admin (keputusan Jamalul 22 Des 2026):
 *  akun hanya-lihat tidak memulihkan token tersimpan, tidak menerima
 *  token balik OAuth, dan semua operasi Drive-nya ditolak di sini —
 *  termasuk menghapus cadangan lama lewat pruneBackups. */
export function useGoogleDrive(aktif: boolean) {
  const aktifRef = useRef(aktif);
  aktifRef.current = aktif;
  const [token, setToken] = useState<string | null>(null);
  const [kedaluwarsa, setKedaluwarsa] = useState(0);
  const [galatAuth, setGalatAuth] = useState<string | null>(null);
  // Naik tiap token berubah/mati: layar memakai ini untuk membuang
  // daftar & pilihan cadangan milik sesi/akun Google sebelumnya.
  const [versiToken, setVersiToken] = useState(0);
  const folderRef = useRef<string | null>(null);
  const tokenSebelumnyaRef = useRef<string | null>(null);

  const putuskan = useCallback(async (pesan?: string) => {
    if (pesan) setGalatAuth(pesan);
    setToken(null);
    setKedaluwarsa(0);
    folderRef.current = null;
    await hapusTokenDrive();
  }, []);

  // Bukan admin (atau baru berganti jadi hanya-lihat selagi layar
  // terbuka): token yang sedang terpasang dibuang seketika.
  useEffect(() => {
    if (!aktif) void putuskan();
  }, [aktif, putuskan]);

  // Token berganti (akun lain / login ulang) atau mati: folder Drive
  // milik token lama tidak boleh dipakai lagi.
  useEffect(() => {
    if (tokenSebelumnyaRef.current === token) return;
    tokenSebelumnyaRef.current = token;
    folderRef.current = null;
    setVersiToken((v) => v + 1);
  }, [token]);

  // Token kedaluwarsa selagi aplikasi terbuka: putuskan tepat waktu,
  // jangan menunggu 401 pada operasi berikutnya.
  useEffect(() => {
    if (!token || !kedaluwarsa) return;
    const sisa = kedaluwarsa - Date.now();
    if (sisa <= 0) { void putuskan('Sesi Google Drive kedaluwarsa. Hubungkan lagi.'); return; }
    const timer = setTimeout(() => { void putuskan('Sesi Google Drive kedaluwarsa. Hubungkan lagi.'); }, Math.min(sisa, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [token, kedaluwarsa, putuskan]);

  // makeRedirectUri() MELEMPAR error di aplikasi terpasang (standalone)
  // bila skema tautan dalam belum terbaca — di Expo Go aman karena memakai
  // proksi Expo. Kegagalan di sini TIDAK boleh menjatuhkan Dashboard yang
  // memasang hook ini: tangkap dan pakai URI cadangan; login Drive akan
  // gagal dengan pesan, bukan aplikasi mati (kejadian 10 Des 2026: APK
  // e1a4697 mati setiap habis login karena lemparan ini saat Dashboard
  // pertama kali tampil).
  // Google menolak alamat balik skema aplikasi (exp:// / ats-tsurayya://)
  // untuk Client ID web — Error 400 di HP Jamalul 12 Des 01:48. Alamat
  // baliknya halaman perantara https di web ATS-TSURAYYA yang meneruskan
  // token masuk ke aplikasi; alamat ini harus didaftarkan di Google
  // Cloud Console pada Authorized redirect URIs Client ID web.
  const redirectUri = 'https://jamalullaili.github.io/ATS-TSURAYYA/oauth.html';
  // State OAuth kriptografis (bukan Math.random). State yang sama
  // dipakai request AuthSession dan penanda pending di SecureStore;
  // penanda pending dibuang begitu token diterima, jadi token balik
  // yang sama tidak bisa diputar ulang.
  const [stateLogin] = useState(() => {
    let diExpoGo = false;
    try { diExpoGo = AuthSession.makeRedirectUri().startsWith('exp://'); } catch { /* aplikasi terpasang */ }
    return `ats-${diExpoGo ? 'expo' : 'app'}-${Crypto.randomUUID()}`;
  });
  const tokenRef = useRef<string | null>(null);
  useEffect(() => { tokenRef.current = token; }, [token]);

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: CLIENT_ID,
      scopes: [SCOPE],
      responseType: AuthSession.ResponseType.Token,
      // PKCE hanya untuk alur code; Google menolak code_challenge_method
      // pada alur token (error 400 di HP Jamalul 12 Des 01:41).
      usePKCE: false,
      state: stateLogin,
      redirectUri,
      extraParams: { include_granted_scopes: 'true', prompt: 'select_account consent' },
    },
    { authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth' },
  );

  // Pulihkan token tersimpan yang belum kedaluwarsa (admin saja).
  useEffect(() => {
    if (!aktif) return;
    (async () => {
      try {
        const mentah = await SecureStore.getItemAsync(KUNCI_TOKEN);
        if (!mentah) return;
        const t = JSON.parse(mentah) as TokenTersimpan;
        if (t.token && t.kedaluwarsa > Date.now() + 30_000) { setKedaluwarsa(t.kedaluwarsa); setToken(t.token); }
        else await SecureStore.deleteItemAsync(KUNCI_TOKEN);
      } catch { /* token tidak bisa dibaca: anggap belum terhubung */ }
    })();
  }, [aktif]);

  // Token balik dari oauth.html tiba sebagai tautan dalam, BUKAN lewat
  // sesi browser AuthSession (alamat baliknya https, jadi browser tidak
  // mengenalinya sebagai akhir sesi). Tangkap di sini; state dicocokkan
  // dengan login yang dimulai dari aplikasi/Expo Go ini agar token yang
  // nyasar ke aplikasi sebelah tidak diterima di sini.
  useEffect(() => {
    const tangani = async (url: string | null | undefined) => {
      if (!url) return;
      const hasil = uraiUrlOAuth(url);
      if (!hasil) return;
      // Token balik yang tiba saat bukan admin dibuang, tidak disimpan.
      if (!aktifRef.current) { await hapusTokenDrive(); return; }
      const pendingMentah = await SecureStore.getItemAsync(KUNCI_STATE).catch(() => null);
      let pending: { state?: string; kedaluwarsa?: number } | null = null;
      try { pending = pendingMentah ? JSON.parse(pendingMentah) : null; } catch { pending = null; }
      if (!pending?.state || hasil.state !== pending.state || (pending.kedaluwarsa ?? 0) < Date.now()) return;
      await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
      if (hasil.token) {
        await SecureStore.setItemAsync(KUNCI_TOKEN, JSON.stringify({
          token: hasil.token, kedaluwarsa: Date.now() + hasil.detik * 1000,
        }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }).catch(() => {});
        setGalatAuth(null);
        setKedaluwarsa(Date.now() + hasil.detik * 1000);
        setToken(hasil.token);
      } else if (hasil.error) {
        setGalatAuth(hasil.error);
      }
    };
    Linking.getInitialURL().then(tangani).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => { tangani(e.url); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!response || !aktifRef.current) return;
    if (response.type === 'success' && response.params?.access_token) {
      // Jalur AuthSession pun wajib state cocok dengan login yang
      // dimulai dari sini; token tanpa state yang benar dibuang.
      if (response.params.state !== stateLogin) {
        setGalatAuth('Login Google ditolak: state tidak cocok. Hubungkan lagi.');
        return;
      }
      const t = response.params.access_token;
      const detik = Math.min(7200, Math.max(60, Number(response.params.expires_in) || 3600));
      SecureStore.setItemAsync(KUNCI_TOKEN, JSON.stringify({ token: t, kedaluwarsa: Date.now() + detik * 1000 }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }).catch(() => {});
      SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
      setGalatAuth(null);
      setKedaluwarsa(Date.now() + detik * 1000);
      setToken(t);
    } else if (response.type === 'error') {
      setGalatAuth(response.error?.description || response.params?.error_description || response.params?.error || 'Login Google gagal.');
    } else if (response.type === 'dismiss' || response.type === 'cancel') {
      // Sesi browser tertutup bisa berarti token sedang dalam perjalanan
      // lewat tautan dalam dari oauth.html — beri waktu sebentar sebelum
      // menyatakan dibatalkan (dulu langsung "Login Google dibatalkan"
      // padahal loginnya berhasil, laporan 15 Des 23:10).
      const timer = setTimeout(async () => {
        if (tokenRef.current) return;
        const pending = await SecureStore.getItemAsync(KUNCI_STATE).catch(() => null);
        if (!pending) return;
        await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
        setGalatAuth('Login Google dibatalkan.');
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [response, stateLogin]);

  const hubungkan = useCallback(async () => {
    if (!aktifRef.current) { setGalatAuth('Hanya admin yang bisa menghubungkan Google Drive.'); return; }
    setGalatAuth(null);
    if (!request) { setGalatAuth('Permintaan login belum siap, coba lagi sebentar.'); return; }
    try {
      await SecureStore.setItemAsync(
        KUNCI_STATE,
        JSON.stringify({ state: stateLogin, kedaluwarsa: Date.now() + 10 * 60 * 1000 }),
        { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
      );
    } catch {
      setGalatAuth('Login Google dibatalkan: penanda keamanan gagal disimpan.');
      return;
    }
    await promptAsync();
  }, [request, promptAsync, stateLogin]);

  const driveRequest = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    if (!aktifRef.current) throw new Error('Hanya admin yang bisa memakai backup Google Drive.');
    if (!token) throw new Error('Belum terhubung ke Google Drive.');
    const tokenDipakai = token;
    const pembatal = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = pembatal ? setTimeout(() => pembatal.abort(), 120_000) : null;
    let res: Response;
    try {
      res = await fetch(url, { ...options, signal: pembatal?.signal, headers: { ...(options.headers || {}), Authorization: `Bearer ${tokenDipakai}` } });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw new Error('Google Drive terlalu lama menjawab. Periksa koneksi lalu coba lagi.');
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.clone().json())?.error?.message || ''; } catch { /* abaikan */ }
      // 401 dari request token lama tidak boleh membuang token baru.
      if (res.status === 401 && tokenRef.current === tokenDipakai) await putuskan();
      throw new Error(`Drive ${res.status}${detail ? ': ' + detail : '. Tekan Hubungkan Google Drive lagi.'}`);
    }
    return res;
  }, [token, putuskan]);

  const ensureFolder = useCallback(async (): Promise<string> => {
    if (folderRef.current) return folderRef.current;
    const q = encodeURIComponent(`name='${NAMA_FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const list = await (await driveRequest(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`)).json();
    let folder = (list.files || [])[0];
    if (!folder) {
      folder = await (await driveRequest('https://www.googleapis.com/drive/v3/files?fields=id', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: NAMA_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
      })).json();
    }
    if (!folder?.id) throw new Error('Folder backup gagal dibuat.');
    folderRef.current = folder.id as string;
    return folderRef.current;
  }, [driveRequest]);

  const listBackups = useCallback(async (): Promise<DriveFile[]> => {
    const folderId = await ensureFolder();
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    const semua: DriveFile[] = [];
    let pageToken = '';
    for (let halaman = 0; halaman < 20; halaman++) {
      const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const data = await (await driveRequest(`https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=100&orderBy=createdTime desc&fields=nextPageToken,files(id,name,createdTime)${pt}`)).json();
      semua.push(...((data.files || []) as DriveFile[]));
      pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : '';
      if (!pageToken) break;
    }
    return semua.filter(
      (f) => f && typeof f.id === 'string' && f.id && typeof f.name === 'string',
    );
  }, [driveRequest, ensureFolder]);

  const uploadJson = useCallback(async (json: string, name: string): Promise<DriveFile> => {
    const folderId = await ensureFolder();
    const boundary = 'atsbackup' + Crypto.randomUUID();
    const meta = JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
    const res = await driveRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
    });
    const file = await res.json();
    if (!file.id) throw new Error('Drive tidak mengembalikan ID file.');
    // Verifikasi seperti web: isi di Drive harus sama dengan yang dikirim.
    const verifikasi = await (await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`)).text();
    if (verifikasi !== json) {
      // File rusak tidak ditinggalkan sebagai calon restore.
      await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' }).catch(() => {});
      throw new Error('Verifikasi isi backup tidak cocok.');
    }
    return file as DriveFile;
  }, [driveRequest, ensureFolder]);

  /** Pangkas cadangan MILIK APLIKASI saja menjadi maksimal 30 terbaru. */
  const pruneBackups = useCallback(async () => {
    const files = (await listBackups()).filter((f) => f.name.startsWith(PREFIX_FILE_APP));
    for (const old of files.slice(30)) {
      await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(old.id)}`, { method: 'DELETE' });
    }
  }, [driveRequest, listBackups]);

  const downloadText = useCallback(async (id: string): Promise<string> => {
    if (!id || !id.trim()) throw new Error('Pilihan cadangan tidak valid.');
    return (await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
  }, [driveRequest]);

  return {
    terhubung: aktif && !!token,
    versiToken,
    galatAuth,
    hubungkan,
    listBackups,
    uploadJson,
    pruneBackups,
    downloadText,
  };
}
