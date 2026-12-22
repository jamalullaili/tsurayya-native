import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import {
  CLIENT_ID_ANDROID, CLIENT_ID_WEB, ENDPOINT_TOKEN, REDIRECT_WEB, SCOPE_DRIVE,
  UMUR_PENDING_MS, badanRefresh, badanTukarKode, bangunUrlOtorisasiPkce,
  base64KeBase64Url, base64UrlDariBytes, clientIdSah, keteranganJalurDrive,
  pendingSah, pilihJalurDrive, redirectBalikAndroid, refreshBolehDipakai,
  uraiResponsToken, uraiUrlBalikPkce,
  type PendingLogin, type TokenDrive,
} from './driveOAuth';

WebBrowser.maybeCompleteAuthSession();

// ============================================================================
// Google Drive — folder "ATS-TSURAYYA BACKUP", file cadangan JSON,
// maksimal 30 cadangan. Token disimpan di SecureStore (bukan AsyncStorage).
//
// Login dua jalur (konfigurasi + cara mengaktifkan: driveOAuth.ts):
// - PKCE native (authorization code + PKCE, client Android, tanpa
//   client_secret, refresh token bila Google memberi) untuk APK
//   terpasang begitu CLIENT_ID_ANDROID terkonfigurasi. Jalur ini tidak
//   bergantung halaman web, jadi web boleh mati untuk APK sesudahnya.
// - Fallback implicit lama lewat oauth.html di web, hanya untuk Expo Go
//   dan selama client Android belum terkonfigurasi. Selama fallback yang
//   dipakai, web TIDAK boleh dimatikan untuk login Drive.
// ============================================================================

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

/** Buang token Drive (termasuk refresh token di catatan yang sama) +
 *  penanda login yang menggantung (state + verifier PKCE). Dipanggil
 *  saat keluar, ganti akun, dan akun hanya-lihat masuk: token milik
 *  admin tidak boleh diwarisi akun berikutnya di HP yang sama. */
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
  const tokenRef = useRef<string | null>(null);
  useEffect(() => { tokenRef.current = token; }, [token]);
  // Petunjuk ada refresh token tersimpan (jalur PKCE); kebenaran akhirnya
  // tetap catatan SecureStore yang diperiksa segarkanToken().
  const punyaRefreshRef = useRef(false);
  // Naik tiap sesi diputus: hasil tukar code/refresh yang tiba sesudah
  // keluar/ganti akun tidak boleh memasang token lagi.
  const generasiRef = useRef(0);
  const segarkanBerjalanRef = useRef<Promise<string | null> | null>(null);
  // State PKCE yang sudah dikonsumsi: balikan yang sama bisa tiba dua
  // kali (hasil sesi browser + tautan dalam), code hanya boleh ditukar
  // sekali.
  const stateTerpakaiRef = useRef<Set<string>>(new Set());

  // makeRedirectUri() MELEMPAR error di aplikasi terpasang (standalone)
  // bila skema tautan dalam belum terbaca — di Expo Go aman karena memakai
  // proksi Expo. Kegagalan di sini TIDAK boleh menjatuhkan Dashboard yang
  // memasang hook ini (kejadian 10 Des 2026: APK e1a4697 mati setiap
  // habis login karena lemparan ini saat Dashboard pertama kali tampil).
  const [diExpoGo] = useState(() => {
    try { return AuthSession.makeRedirectUri().startsWith('exp://'); } catch { return false; }
  });
  const jalur = pilihJalurDrive(diExpoGo, CLIENT_ID_ANDROID);
  const redirectPkce = jalur === 'pkce-native' ? redirectBalikAndroid(CLIENT_ID_ANDROID) : null;
  const keteranganJalur = keteranganJalurDrive(jalur, diExpoGo);

  /** Putuskan sesi Drive di layar. `hapusTersimpan` false hanya untuk
   *  kegagalan refresh sementara (jaringan): refresh token tetap
   *  disimpan agar percobaan berikutnya/aplikasi dibuka lagi bisa
   *  memperpanjang sesi tanpa login ulang. */
  const putuskan = useCallback(async (pesan?: string, hapusTersimpan = true) => {
    generasiRef.current += 1;
    if (pesan) setGalatAuth(pesan);
    setToken(null);
    setKedaluwarsa(0);
    folderRef.current = null;
    if (hapusTersimpan) {
      punyaRefreshRef.current = false;
      await hapusTokenDrive();
    }
  }, []);

  const simpanToken = useCallback(async (t: TokenDrive) => {
    punyaRefreshRef.current = refreshBolehDipakai(t, CLIENT_ID_ANDROID);
    await SecureStore.setItemAsync(KUNCI_TOKEN, JSON.stringify(t), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }).catch(() => {});
    setGalatAuth(null);
    setKedaluwarsa(t.kedaluwarsa);
    setToken(t.token);
  }, []);

  const bacaTokenTersimpan = useCallback(async (): Promise<TokenDrive | null> => {
    try {
      const mentah = await SecureStore.getItemAsync(KUNCI_TOKEN);
      if (!mentah) return null;
      const t = JSON.parse(mentah) as TokenDrive;
      return t && typeof t.token === 'string' ? t : null;
    } catch { return null; }
  }, []);

  /** Perpanjang sesi memakai refresh token (jalur PKCE saja, tanpa
   *  client_secret). Satu penerbangan untuk semua pemanggil. Mengembalikan
   *  token akses baru, atau null: refresh ditolak Google (invalid_grant)
   *  berarti sesi benar-benar berakhir dan catatan dibuang; kegagalan
   *  jaringan mempertahankan refresh token untuk dicoba lagi. */
  const segarkanToken = useCallback((): Promise<string | null> => {
    if (segarkanBerjalanRef.current) return segarkanBerjalanRef.current;
    const jalan = (async (): Promise<string | null> => {
      if (!aktifRef.current) return null;
      const generasi = generasiRef.current;
      const tersimpan = await bacaTokenTersimpan();
      if (!refreshBolehDipakai(tersimpan, CLIENT_ID_ANDROID) || !tersimpan?.refreshToken) return null;
      const clientId = clientIdSah(CLIENT_ID_ANDROID)!;
      let data: any = null;
      try {
        const pembatal = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = pembatal ? setTimeout(() => pembatal.abort(), 30_000) : null;
        try {
          const res = await fetch(ENDPOINT_TOKEN, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: badanRefresh({ refreshToken: tersimpan.refreshToken, clientId }),
            signal: pembatal?.signal,
          });
          data = await res.json().catch(() => null);
        } finally { if (timer) clearTimeout(timer); }
      } catch {
        if (generasiRef.current === generasi && aktifRef.current) {
          await putuskan('Sesi Google Drive gagal diperpanjang. Periksa koneksi, lalu hubungkan lagi.', false);
        }
        return null;
      }
      // Keluar/ganti akun selagi menunggu Google, atau catatan token
      // sudah dibuang/diganti: hasil ini tidak boleh dipasang lagi.
      if (generasiRef.current !== generasi || !aktifRef.current) return null;
      const kini = await bacaTokenTersimpan();
      if (!kini || kini.refreshToken !== tersimpan.refreshToken) return null;
      const hasil = uraiResponsToken(data, Date.now(), clientId, tersimpan.refreshToken);
      if (!hasil.ok) {
        if (hasil.invalidGrant) {
          await putuskan('Sesi Google Drive berakhir. Hubungkan lagi.');
        } else {
          await putuskan(`Sesi Google Drive gagal diperpanjang: ${hasil.error}`, false);
        }
        return null;
      }
      await simpanToken(hasil.token);
      return hasil.token.token;
    })();
    segarkanBerjalanRef.current = jalan;
    void jalan.finally(() => { if (segarkanBerjalanRef.current === jalan) segarkanBerjalanRef.current = null; });
    return jalan;
  }, [bacaTokenTersimpan, putuskan, simpanToken]);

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

  // Token kedaluwarsa selagi aplikasi terbuka: perpanjang lewat refresh
  // token bila ada, selain itu putuskan tepat waktu — jangan menunggu
  // 401 pada operasi berikutnya.
  useEffect(() => {
    if (!token || !kedaluwarsa) return;
    const sisa = kedaluwarsa - Date.now();
    const tangani = () => {
      if (punyaRefreshRef.current) { void segarkanToken(); }
      else void putuskan('Sesi Google Drive kedaluwarsa. Hubungkan lagi.');
    };
    if (sisa <= 0) { tangani(); return; }
    const timer = setTimeout(tangani, Math.min(sisa, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [token, kedaluwarsa, putuskan, segarkanToken]);

  // --- Jalur fallback lama (implicit lewat oauth.html) ---
  // Google menolak alamat balik skema aplikasi (exp:// / ats-tsurayya://)
  // untuk Client ID web — Error 400 di HP Jamalul 12 Des 01:48. Alamat
  // baliknya halaman perantara https di web ATS-TSURAYYA yang meneruskan
  // token masuk ke aplikasi; alamat ini harus didaftarkan di Google
  // Cloud Console pada Authorized redirect URIs Client ID web.
  // State OAuth kriptografis (bukan Math.random). State yang sama
  // dipakai request AuthSession dan penanda pending di SecureStore;
  // penanda pending dibuang begitu token diterima, jadi token balik
  // yang sama tidak bisa diputar ulang.
  const [stateLogin] = useState(() => `ats-${diExpoGo ? 'expo' : 'app'}-${Crypto.randomUUID()}`);

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: CLIENT_ID_WEB,
      scopes: [SCOPE_DRIVE],
      responseType: AuthSession.ResponseType.Token,
      // PKCE hanya untuk alur code; Google menolak code_challenge_method
      // pada alur token (error 400 di HP Jamalul 12 Des 01:41).
      usePKCE: false,
      state: stateLogin,
      redirectUri: REDIRECT_WEB,
      extraParams: { include_granted_scopes: 'true', prompt: 'select_account consent' },
    },
    { authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth' },
  );

  // Pulihkan token tersimpan (admin saja): yang belum kedaluwarsa
  // langsung dipakai; yang kedaluwarsa tapi punya refresh token sah
  // diperpanjang diam-diam; sisanya dibuang.
  useEffect(() => {
    if (!aktif) return;
    (async () => {
      const t = await bacaTokenTersimpan();
      if (!t || !aktifRef.current) return;
      punyaRefreshRef.current = refreshBolehDipakai(t, CLIENT_ID_ANDROID);
      if (t.token && t.kedaluwarsa > Date.now() + 30_000) {
        setKedaluwarsa(t.kedaluwarsa);
        setToken(t.token);
      } else if (punyaRefreshRef.current) {
        await segarkanToken();
      } else {
        punyaRefreshRef.current = false;
        await SecureStore.deleteItemAsync(KUNCI_TOKEN).catch(() => {});
      }
    })();
  }, [aktif, bacaTokenTersimpan, segarkanToken]);

  const bacaPending = useCallback(async (): Promise<PendingLogin | null> => {
    try {
      const mentah = await SecureStore.getItemAsync(KUNCI_STATE);
      return mentah ? (JSON.parse(mentah) as PendingLogin) : null;
    } catch { return null; }
  }, []);

  /** Balikan jalur PKCE: cocokkan state+verifier pending yang belum
   *  kedaluwarsa, konsumsi pending SEBELUM menukar code (code sekali
   *  pakai; balikan dobel dari sesi browser + tautan dalam tidak boleh
   *  menukar dua kali), lalu tukar code tanpa client_secret. */
  const tanganiBalikPkce = useCallback(async (url: string) => {
    if (!redirectPkce) return;
    const hasil = uraiUrlBalikPkce(url, redirectPkce);
    if (!hasil) return;
    if (!aktifRef.current) { await hapusTokenDrive(); return; }
    if (stateTerpakaiRef.current.has(hasil.state)) return;
    stateTerpakaiRef.current.add(hasil.state);
    const generasi = generasiRef.current;
    const pending = await bacaPending();
    if (!pendingSah(pending, hasil.state, 'pkce-native', Date.now()) || !pending?.verifier) {
      // Balikan milik percobaan ini tapi sudah lewat 10 menit: beri
      // tahu, jangan diam. State yang tidak dikenal tetap diabaikan.
      if (pending?.state === hasil.state) {
        await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
        setGalatAuth('Login Google kedaluwarsa sebelum selesai. Hubungkan lagi.');
      }
      return;
    }
    await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
    if (hasil.error) { setGalatAuth(hasil.error); return; }
    const clientId = clientIdSah(CLIENT_ID_ANDROID)!;
    let data: any = null;
    try {
      const pembatal = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = pembatal ? setTimeout(() => pembatal.abort(), 30_000) : null;
      try {
        const res = await fetch(ENDPOINT_TOKEN, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: badanTukarKode({
            code: hasil.code, clientId, redirectUri: redirectPkce, codeVerifier: pending.verifier,
          }),
          signal: pembatal?.signal,
        });
        data = await res.json().catch(() => null);
      } finally { if (timer) clearTimeout(timer); }
    } catch {
      setGalatAuth('Login Google gagal: penukaran kode tidak sampai ke Google. Periksa koneksi, lalu hubungkan lagi.');
      return;
    }
    if (generasiRef.current !== generasi || !aktifRef.current) return;
    // Refresh token lama client yang sama dipertahankan bila Google
    // tidak memberi yang baru pada login ulang ini.
    const lama = await bacaTokenTersimpan();
    const refreshLama = lama && lama.clientId === clientId ? lama.refreshToken : undefined;
    const tokenHasil = uraiResponsToken(data, Date.now(), clientId, refreshLama);
    if (!tokenHasil.ok) {
      setGalatAuth(`Login Google gagal: ${tokenHasil.error} Hubungkan lagi.`);
      return;
    }
    await simpanToken(tokenHasil.token);
  }, [redirectPkce, bacaPending, bacaTokenTersimpan, simpanToken]);

  // Balikan login tiba sebagai tautan dalam: jalur PKCE lewat skema
  // reversed-client-id, fallback lewat oauth.html yang meneruskan ke
  // ats-tsurayya://oauth (atau exp://.../--/oauth di Expo Go). State
  // dicocokkan dengan login yang dimulai dari aplikasi ini agar
  // balikan yang nyasar ke aplikasi sebelah tidak diterima di sini.
  // Jalur PKCE juga menangkap di sini selain hasil sesi browser, untuk
  // keadaan aplikasi dimulai ulang oleh tautan baliknya.
  useEffect(() => {
    const tangani = async (url: string | null | undefined) => {
      if (!url) return;
      if (redirectPkce && url.startsWith(redirectPkce)) { await tanganiBalikPkce(url); return; }
      const hasil = uraiUrlOAuth(url);
      if (!hasil) return;
      // Token balik yang tiba saat bukan admin dibuang, tidak disimpan.
      if (!aktifRef.current) { await hapusTokenDrive(); return; }
      const pending = await bacaPending();
      if (!pendingSah(pending, hasil.state, 'implicit-web', Date.now())) return;
      await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
      if (hasil.token) {
        await simpanToken({ token: hasil.token, kedaluwarsa: Date.now() + hasil.detik * 1000 });
      } else if (hasil.error) {
        setGalatAuth(hasil.error);
      }
    };
    Linking.getInitialURL().then(tangani).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => { tangani(e.url); });
    return () => sub.remove();
  }, [redirectPkce, tanganiBalikPkce, bacaPending, simpanToken]);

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
      SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
      void simpanToken({ token: t, kedaluwarsa: Date.now() + detik * 1000 });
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
  }, [response, stateLogin, simpanToken]);

  const simpanPending = useCallback(async (pending: PendingLogin): Promise<boolean> => {
    try {
      await SecureStore.setItemAsync(KUNCI_STATE, JSON.stringify(pending), {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      return true;
    } catch {
      setGalatAuth('Login Google dibatalkan: penanda keamanan gagal disimpan.');
      return false;
    }
  }, []);

  const hubungkan = useCallback(async () => {
    if (!aktifRef.current) { setGalatAuth('Hanya admin yang bisa menghubungkan Google Drive.'); return; }
    setGalatAuth(null);
    if (jalur === 'pkce-native' && redirectPkce) {
      // State + verifier BARU tiap percobaan; keduanya disimpan di
      // SecureStore dengan kedaluwarsa 10 menit sebelum browser dibuka,
      // agar balikan sesudah aplikasi dimulai ulang tetap bisa dicocokkan.
      const state = `ats-pkce-${Crypto.randomUUID()}`;
      const verifier = base64UrlDariBytes(Crypto.getRandomBytes(32));
      const challenge = base64KeBase64Url(await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 },
      ));
      const tersimpan = await simpanPending({
        state, verifier, jalur: 'pkce-native', kedaluwarsa: Date.now() + UMUR_PENDING_MS,
      });
      if (!tersimpan) return;
      const url = bangunUrlOtorisasiPkce({
        clientId: clientIdSah(CLIENT_ID_ANDROID)!, redirectUri: redirectPkce, state, codeChallenge: challenge,
      });
      let hasil: WebBrowser.WebBrowserAuthSessionResult;
      try {
        hasil = await WebBrowser.openAuthSessionAsync(url, redirectPkce);
      } catch {
        await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
        setGalatAuth('Login Google gagal: browser tidak bisa dibuka. Coba lagi.');
        return;
      }
      if (hasil.type === 'success' && hasil.url) {
        await tanganiBalikPkce(hasil.url);
        return;
      }
      // Sesi browser tertutup bisa berarti balikan sedang dalam
      // perjalanan lewat tautan dalam — beri waktu sebentar sebelum
      // menyatakan dibatalkan, dan hanya buang pending percobaan ini.
      setTimeout(async () => {
        if (tokenRef.current) return;
        const pending = await bacaPending();
        if (!pending || pending.state !== state) return;
        await SecureStore.deleteItemAsync(KUNCI_STATE).catch(() => {});
        setGalatAuth('Login Google dibatalkan.');
      }, 2500);
      return;
    }
    // Fallback lama: Expo Go / client Android belum terkonfigurasi.
    if (!request) { setGalatAuth('Permintaan login belum siap, coba lagi sebentar.'); return; }
    const tersimpan = await simpanPending({
      state: stateLogin, jalur: 'implicit-web', kedaluwarsa: Date.now() + UMUR_PENDING_MS,
    });
    if (!tersimpan) return;
    await promptAsync();
  }, [jalur, redirectPkce, request, promptAsync, stateLogin, simpanPending, tanganiBalikPkce, bacaPending]);

  const driveRequest = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    if (!aktifRef.current) throw new Error('Hanya admin yang bisa memakai backup Google Drive.');
    if (!token) throw new Error('Belum terhubung ke Google Drive.');
    const kirim = async (tokenDipakai: string): Promise<Response> => {
      const pembatal = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = pembatal ? setTimeout(() => pembatal.abort(), 120_000) : null;
      try {
        return await fetch(url, { ...options, signal: pembatal?.signal, headers: { ...(options.headers || {}), Authorization: `Bearer ${tokenDipakai}` } });
      } catch (e: any) {
        if (e?.name === 'AbortError') throw new Error('Google Drive terlalu lama menjawab. Periksa koneksi lalu coba lagi.');
        throw e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };
    let tokenDipakai = token;
    let res = await kirim(tokenDipakai);
    // 401 sekali dengan refresh token yang sah: perpanjang sesi lalu
    // ulangi request yang sama sekali, bukan langsung memutus.
    if (res.status === 401 && punyaRefreshRef.current && tokenRef.current === tokenDipakai) {
      const baru = await segarkanToken();
      if (baru && baru !== tokenDipakai) {
        tokenDipakai = baru;
        res = await kirim(tokenDipakai);
      }
    }
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.clone().json())?.error?.message || ''; } catch { /* abaikan */ }
      // 401 dari request token lama tidak boleh membuang token baru.
      if (res.status === 401 && tokenRef.current === tokenDipakai) await putuskan();
      throw new Error(`Drive ${res.status}${detail ? ': ' + detail : '. Tekan Hubungkan Google Drive lagi.'}`);
    }
    return res;
  }, [token, putuskan, segarkanToken]);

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
    // Jalur login yang sedang dipakai + penjelasan jujurnya untuk
    // ditampilkan di kartu Drive (fallback = masih bergantung web).
    jalur,
    keteranganJalur,
    hubungkan,
    listBackups,
    uploadJson,
    pruneBackups,
    downloadText,
  };
}
