// ============================================================================
// KONFIGURASI LOGIN GOOGLE DRIVE — SATU-SATUNYA TEMPAT MENGUBAHNYA.
//
// Ada dua jalur login:
//
// 1. PKCE NATIVE (tujuan akhir, untuk APK terpasang): authorization code +
//    PKCE memakai OAuth client tipe "Android". Jalur ini TIDAK memakai
//    halaman perantara web (oauth.html), jadi web ATS-TSURAYYA boleh
//    dinonaktifkan untuk APK begitu jalur ini aktif dan teruji di HP.
//    Aktif hanya bila CLIENT_ID_ANDROID di bawah terisi client ID Android
//    yang sah. Selama kosong, aplikasi terpasang memakai jalur 2.
//
// 2. FALLBACK LAMA (implicit lewat oauth.html di GitHub Pages): hanya untuk
//    Expo Go (skema balik native tidak terdaftar di biner Expo Go dan
//    package/SHA-1-nya milik Expo, bukan aplikasi ini) dan selama client
//    Android belum dikonfigurasi. Jalur ini MATI bila web dimatikan.
//
// CARA MENGAKTIFKAN JALUR 1 (langkah a-c sudah dikerjakan 2026-12-23;
// client Android package com.jamalullaili.atstsurayya, SHA-1 APK release
// B8:3B:E7:E8:28:94:D2:B1:7E:6E:73:DD:C8:0F:B9:3B:09:AD:8D:49):
//   a. Di Google Cloud Console, project yang sama dengan client web
//      (nomor project 747476887362), buat OAuth client tipe "Android"
//      dengan package name: com.jamalullaili.atstsurayya
//      dan SHA-1 sidik jari sertifikat penandatangan APK yang benar-benar
//      dipasang Jamalul. SHA-1 debug dan release yang berbeda berarti
//      client Android yang berbeda (satu client per pasangan
//      package + SHA-1), jadi buat satu client per SHA-1 yang dipakai.
//   b. Isi CLIENT_ID_ANDROID di bawah dengan client ID Android itu
//      (bentuknya <angka>-<acak>.apps.googleusercontent.com).
//   c. Tambahkan skema baliknya ke "scheme" di app.json, yaitu
//      com.googleusercontent.apps.<angka>-<acak> (client ID dibalik,
//      tanpa .apps.googleusercontent.com), di samping "ats-tsurayya".
//      Skema ini tertanam di AndroidManifest saat build, jadi APK WAJIB
//      dibangun ulang sesudahnya — Reload/Expo Go tidak cukup.
//   d. Pasang APK baru, tekan Hubungkan Google Drive, pastikan login
//      selesai tanpa membuka halaman web dan daftar cadangan terbaca.
//      Catatan jujur: scope drive.file mengikat berkas ke client yang
//      membuatnya; cadangan lama buatan client web mungkin tidak muncul
//      di daftar client Android (berkasnya tetap ada di Drive, tidak
//      terhapus; folder bernama sama bisa terbentuk lagi). Periksa ini
//      pada login PKCE pertama sebelum web dimatikan.
//   e. Sesudah (d) terbukti di HP, web boleh mati untuk APK. Expo Go
//      tetap butuh oauth.html selama masih dipakai untuk mencoba.
//
// Client ID bukan rahasia (memang tertanam di aplikasi) dan jalur PKCE
// tidak memakai client_secret sama sekali — jangan pernah menaruh
// client_secret client web di aplikasi.
// ============================================================================

/** OAuth client tipe Web yang sekarang dipakai jalur fallback + web. */
export const CLIENT_ID_WEB = '747476887362-4mpjr3jdfi81e4lldspn5murtdnoj1st.apps.googleusercontent.com';
/** OAuth client tipe Android untuk jalur PKCE native (package
 *  com.jamalullaili.atstsurayya, SHA-1 APK release di kepala berkas).
 *  Aktif di APK berikutnya yang dibangun ulang dengan skema balik
 *  app.json; Expo Go tetap fallback web. */
export const CLIENT_ID_ANDROID = '747476887362-st0k72k6suuprl34alh1v1j5up8hq5io.apps.googleusercontent.com';
export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.file';
/** Alamat balik fallback: halaman perantara di web yang meneruskan
 *  token ke aplikasi. Harus terdaftar di Authorized redirect URIs
 *  client web. */
export const REDIRECT_WEB = 'https://jamalullaili.github.io/ATS-TSURAYYA/oauth.html';
export const ENDPOINT_OTORISASI = 'https://accounts.google.com/o/oauth2/v2/auth';
export const ENDPOINT_TOKEN = 'https://oauth2.googleapis.com/token';
/** Penanda login yang menggantung (state + verifier) kedaluwarsa
 *  sesudah ini; login yang lebih lama dari ini ditolak. */
export const UMUR_PENDING_MS = 10 * 60 * 1000;

export type JalurDrive = 'pkce-native' | 'implicit-web';

const POLA_CLIENT_ID = /^(\d+-[a-z0-9]+)\.apps\.googleusercontent\.com$/;

/** Client ID Google yang bentuknya sah, atau null. String kosong,
 *  placeholder, dan client ID yang tertempel tidak utuh ditolak agar
 *  aplikasi jatuh ke fallback dengan pesan jujur, bukan gagal di
 *  halaman Google dengan error yang membingungkan. */
export function clientIdSah(clientId: string): string | null {
  const bersih = (clientId || '').trim();
  return POLA_CLIENT_ID.test(bersih) ? bersih : null;
}

/** Skema balik native dari client ID Android: client ID dibalik,
 *  mis. 123-abc.apps.googleusercontent.com ->
 *  com.googleusercontent.apps.123-abc. Skema inilah yang harus
 *  ditambahkan ke "scheme" app.json sebelum build APK. */
export function skemaBalikAndroid(clientId: string): string | null {
  const sah = clientIdSah(clientId);
  if (!sah) return null;
  return `com.googleusercontent.apps.${POLA_CLIENT_ID.exec(sah)![1]}`;
}

/** Alamat balik persis yang dikirim ke Google pada jalur PKCE dan
 *  yang harus cocok saat menukar code. */
export function redirectBalikAndroid(clientId: string): string | null {
  const skema = skemaBalikAndroid(clientId);
  return skema ? `${skema}:/oauth2redirect` : null;
}

/** Jalur login yang dipakai runtime ini. Expo Go selalu fallback:
 *  binernya milik Expo (package + SHA-1 bukan aplikasi ini) dan skema
 *  balik native tidak terdaftar di dalamnya, jadi client Android tidak
 *  akan pernah menerima balikannya di sana. */
export function pilihJalurDrive(diExpoGo: boolean, clientIdAndroid: string): JalurDrive {
  if (diExpoGo) return 'implicit-web';
  return clientIdSah(clientIdAndroid) ? 'pkce-native' : 'implicit-web';
}

/** Penjelasan jujur jalur yang sedang dipakai, ditampilkan di kartu
 *  Drive agar tidak ada kesan web sudah boleh dimatikan padahal
 *  login masih bergantung padanya. */
export function keteranganJalurDrive(jalur: JalurDrive, diExpoGo: boolean): string {
  if (jalur === 'pkce-native') {
    return 'Login Drive langsung dari aplikasi (tanpa halaman web).';
  }
  if (diExpoGo) {
    return 'Di Expo Go login Drive masih lewat halaman web perantara; jalur langsung hanya untuk APK terpasang.';
  }
  return 'Login Drive masih lewat halaman web perantara (client Android belum dikonfigurasi); web belum boleh dimatikan untuk login Drive.';
}

// --- PKCE (RFC 7636) --------------------------------------------------------

const ABJAD_BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Byte acak kriptografis -> base64url tanpa padding. 32 byte menjadi
 *  verifier 43 karakter, batas bawah RFC 7636. */
export function base64UrlDariBytes(bytes: Uint8Array): string {
  let hasil = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    hasil += ABJAD_BASE64URL[a >> 2];
    hasil += ABJAD_BASE64URL[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) hasil += ABJAD_BASE64URL[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < bytes.length) hasil += ABJAD_BASE64URL[c & 63];
  }
  return hasil;
}

/** Verifier PKCE sah: 43-128 karakter dari himpunan unreserved. */
export function verifierSah(verifier: string): boolean {
  return /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier || '');
}

/** Base64 biasa (hasil digest expo-crypto) -> base64url tanpa padding,
 *  bentuk code_challenge S256 yang diminta Google. */
export function base64KeBase64Url(base64: string): string {
  return (base64 || '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// --- URL otorisasi & balikan ------------------------------------------------

export function bangunUrlOtorisasiPkce(p: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: SCOPE_DRIVE,
    state: p.state,
    code_challenge: p.codeChallenge,
    code_challenge_method: 'S256',
    // offline agar Google memberi refresh token: sesi Drive bisa
    // diperpanjang tanpa login ulang tiap token akses kedaluwarsa.
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'select_account consent',
  });
  return `${ENDPOINT_OTORISASI}?${q.toString()}`;
}

export interface BalikPkce { code: string; state: string; error: string; }

/** Urai URL balik jalur PKCE. Hanya alamat balik persis client ini
 *  yang diterima; skema aplikasi lain, oauth.html lama, dan URL yang
 *  sekadar mengandung kata oauth2redirect ditolak. */
export function uraiUrlBalikPkce(url: string, redirectUri: string): BalikPkce | null {
  if (!url || !redirectUri) return null;
  if (!url.startsWith(redirectUri)) return null;
  const sisa = url.slice(redirectUri.length);
  if (sisa && !sisa.startsWith('?') && !sisa.startsWith('#') && !sisa.startsWith('/?') && !sisa.startsWith('/#')) return null;
  const potong = sisa.includes('?') ? sisa.split('?').slice(1).join('?')
    : sisa.includes('#') ? sisa.split('#').slice(1).join('#') : '';
  if (!potong) return null;
  const params = new URLSearchParams(potong.split('#')[0]);
  const code = params.get('code') || '';
  const error = params.get('error_description') || params.get('error') || '';
  if (!code && !error) return null;
  return { code, state: params.get('state') || '', error };
}

// --- Penanda pending (state + verifier) -------------------------------------

export interface PendingLogin {
  state: string;
  /** Hanya jalur PKCE; fallback lama tidak punya verifier. */
  verifier?: string;
  jalur?: JalurDrive;
  kedaluwarsa: number;
}

/** Pending hanya sah bila state cocok persis dan belum kedaluwarsa.
 *  Pending jalur PKCE juga wajib membawa verifier yang sah; tanpa itu
 *  code tidak bisa ditukar dan balikan ditolak, bukan dicoba-coba. */
export function pendingSah(pending: PendingLogin | null, stateBalik: string, jalur: JalurDrive, sekarang: number): boolean {
  if (!pending || !pending.state || !stateBalik) return false;
  if (pending.state !== stateBalik) return false;
  if (!(pending.kedaluwarsa > sekarang)) return false;
  // Pending lama (sebelum ada kolom jalur) adalah milik fallback.
  const jalurPending = pending.jalur ?? 'implicit-web';
  if (jalurPending !== jalur) return false;
  if (jalur === 'pkce-native' && !verifierSah(pending.verifier || '')) return false;
  return true;
}

// --- Tukar code / refresh token ---------------------------------------------
// Keduanya TANPA client_secret: client Android adalah public client,
// buktinya PKCE verifier (tukar code) dan refresh token itu sendiri.

export function badanTukarKode(p: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): string {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    code: p.code,
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    code_verifier: p.codeVerifier,
  }).toString();
}

export function badanRefresh(p: { refreshToken: string; clientId: string }): string {
  return new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: p.refreshToken,
    client_id: p.clientId,
  }).toString();
}

export interface TokenDrive {
  token: string;
  kedaluwarsa: number;
  /** Hanya jalur PKCE dan hanya bila Google memberikannya. Refresh
   *  token terikat client yang menerbitkannya, jadi clientId ikut
   *  disimpan: konfigurasi client berganti = refresh lama tidak
   *  boleh dipakai lagi. */
  refreshToken?: string;
  clientId?: string;
}

export type HasilToken =
  | { ok: true; token: TokenDrive }
  | { ok: false; error: string; invalidGrant: boolean };

/** Urai jawaban endpoint token Google. `refreshLama` dipertahankan
 *  bila jawaban tidak membawa refresh token baru (Google hanya
 *  memberikannya pada persetujuan pertama); refresh baru menggantikan. */
export function uraiResponsToken(data: any, sekarang: number, clientId: string, refreshLama?: string): HasilToken {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Jawaban Google tidak bisa dibaca. Hubungkan lagi.', invalidGrant: false };
  }
  if (typeof data.error === 'string' && data.error) {
    const pesan = typeof data.error_description === 'string' && data.error_description
      ? data.error_description : data.error;
    return { ok: false, error: pesan, invalidGrant: data.error === 'invalid_grant' };
  }
  if (typeof data.access_token !== 'string' || !data.access_token) {
    return { ok: false, error: 'Google tidak memberi token Drive. Hubungkan lagi.', invalidGrant: false };
  }
  if (data.token_type && String(data.token_type).toLowerCase() !== 'bearer') {
    return { ok: false, error: 'Jenis token Google tidak dikenal. Hubungkan lagi.', invalidGrant: false };
  }
  const detikMentah = Number(data.expires_in) || 3600;
  const detik = Math.min(7200, Math.max(60, detikMentah));
  const refreshBaru = typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : '';
  const refreshToken = refreshBaru || refreshLama || '';
  return {
    ok: true,
    token: {
      token: data.access_token,
      kedaluwarsa: sekarang + detik * 1000,
      ...(refreshToken ? { refreshToken, clientId } : {}),
    },
  };
}

/** Refresh token tersimpan boleh dipakai hanya untuk client Android
 *  yang sama dengan yang menerbitkannya dan yang sekarang
 *  terkonfigurasi. Token fallback lama tidak punya refresh token. */
export function refreshBolehDipakai(tersimpan: TokenDrive | null, clientIdAndroid: string): boolean {
  if (!tersimpan?.refreshToken || !tersimpan.clientId) return false;
  const sah = clientIdSah(clientIdAndroid);
  return !!sah && tersimpan.clientId === sah;
}
