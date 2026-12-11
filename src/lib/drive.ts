import { useCallback, useEffect, useRef, useState } from 'react';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import * as SecureStore from 'expo-secure-store';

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

export interface DriveFile { id: string; name: string; createdTime?: string; }

interface TokenTersimpan { token: string; kedaluwarsa: number; }

export function useGoogleDrive() {
  const [token, setToken] = useState<string | null>(null);
  const [galatAuth, setGalatAuth] = useState<string | null>(null);
  const folderRef = useRef<string | null>(null);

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

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: CLIENT_ID,
      scopes: [SCOPE],
      responseType: AuthSession.ResponseType.Token,
      // PKCE hanya untuk alur code; Google menolak code_challenge_method
      // pada alur token (error 400 di HP Jamalul 12 Des 01:41).
      usePKCE: false,
      redirectUri,
      extraParams: { include_granted_scopes: 'true', prompt: 'select_account consent' },
    },
    { authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth' },
  );

  // Pulihkan token tersimpan yang belum kedaluwarsa.
  useEffect(() => {
    (async () => {
      try {
        const mentah = await SecureStore.getItemAsync(KUNCI_TOKEN);
        if (!mentah) return;
        const t = JSON.parse(mentah) as TokenTersimpan;
        if (t.token && t.kedaluwarsa > Date.now() + 30_000) setToken(t.token);
        else await SecureStore.deleteItemAsync(KUNCI_TOKEN);
      } catch { /* token tidak bisa dibaca: anggap belum terhubung */ }
    })();
  }, []);

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success' && response.params?.access_token) {
      const t = response.params.access_token;
      const detik = Number(response.params.expires_in) || 3600;
      SecureStore.setItemAsync(KUNCI_TOKEN, JSON.stringify({ token: t, kedaluwarsa: Date.now() + detik * 1000 })).catch(() => {});
      setGalatAuth(null);
      setToken(t);
    } else if (response.type === 'error') {
      setGalatAuth(response.error?.message || response.params?.error_description || response.params?.error || 'Login Google gagal.');
    } else if (response.type === 'dismiss' || response.type === 'cancel') {
      setGalatAuth('Login Google dibatalkan.');
    }
  }, [response]);

  const putuskan = useCallback(async () => {
    setToken(null);
    folderRef.current = null;
    await SecureStore.deleteItemAsync(KUNCI_TOKEN).catch(() => {});
  }, []);

  const hubungkan = useCallback(async () => {
    setGalatAuth(null);
    if (!request) { setGalatAuth('Permintaan login belum siap, coba lagi sebentar.'); return; }
    await promptAsync();
  }, [request, promptAsync]);

  const driveRequest = useCallback(async (url: string, options: RequestInit = {}): Promise<Response> => {
    if (!token) throw new Error('Belum terhubung ke Google Drive.');
    const res = await fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.clone().json())?.error?.message || ''; } catch { /* abaikan */ }
      if (res.status === 401) await putuskan();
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
    const data = await (await driveRequest(`https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=100&orderBy=createdTime desc&fields=files(id,name,createdTime)`)).json();
    return (data.files || []) as DriveFile[];
  }, [driveRequest, ensureFolder]);

  const uploadJson = useCallback(async (json: string, name: string): Promise<DriveFile> => {
    const folderId = await ensureFolder();
    const boundary = 'atsbackup' + Date.now();
    const meta = JSON.stringify({ name, parents: [folderId], mimeType: 'application/json' });
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${json}\r\n--${boundary}--`;
    const res = await driveRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body,
    });
    const file = await res.json();
    if (!file.id) throw new Error('Drive tidak mengembalikan ID file.');
    // Verifikasi seperti web: isi di Drive harus sama dengan yang dikirim.
    const verifikasi = await (await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`)).text();
    if (verifikasi !== json) throw new Error('Verifikasi isi backup tidak cocok.');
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
    return (await driveRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
  }, [driveRequest]);

  return {
    terhubung: !!token,
    galatAuth,
    hubungkan,
    putuskan,
    listBackups,
    uploadJson,
    pruneBackups,
    downloadText,
    redirectUri: AuthSession.makeRedirectUri(),
  };
}
