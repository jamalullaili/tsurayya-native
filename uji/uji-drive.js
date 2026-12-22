// Harness login Drive: pemilihan jalur PKCE native vs fallback web,
// skema balik reversed-client-id, PKCE, pending state+verifier,
// tukar code/refresh tanpa client_secret, urai jawaban token.
// Jalankan sesudah compile driveOAuth.ts ke /tmp/ujibayar (lihat AGENTS.md):
//   npx tsc src/lib/driveOAuth.ts --outDir /tmp/ujibayar --module commonjs
//     --target es2020 --skipLibCheck --ignoreConfig
//   cp uji/uji-drive.js /tmp/ujibayar/uji-drive.js && node /tmp/ujibayar/uji-drive.js
// Client ID di bawah CONTOH SINTETIS untuk uji bentuk saja, bukan client
// Android sungguhan — jangan dipakai di konfigurasi.
const {
  CLIENT_ID_ANDROID, clientIdSah, skemaBalikAndroid, redirectBalikAndroid,
  pilihJalurDrive, keteranganJalurDrive, base64UrlDariBytes, verifierSah,
  base64KeBase64Url, bangunUrlOtorisasiPkce, uraiUrlBalikPkce, pendingSah,
  badanTukarKode, badanRefresh, uraiResponsToken, refreshBolehDipakai,
} = require('./driveOAuth.js');

let lulus = 0, gagal = 0;
const cek = (nama, fn) => { try { fn(); lulus++; } catch (e) { gagal++; console.log('GAGAL:', nama, '-', e.message); } };
const harus = (kondisi, pesan) => { if (!kondisi) throw new Error(pesan || 'tidak terpenuhi'); };

const CONTOH = '123456789012-abcdefghijklmnopqrstuvwx.apps.googleusercontent.com';
const REDIRECT = 'com.googleusercontent.apps.123456789012-abcdefghijklmnopqrstuvwx:/oauth2redirect';

cek('konfigurasi client Android terisi = PKCE native di APK, fallback di Expo Go', () => {
  harus(CLIENT_ID_ANDROID === '747476887362-st0k72k6suuprl34alh1v1j5up8hq5io.apps.googleusercontent.com');
  harus(skemaBalikAndroid(CLIENT_ID_ANDROID) === 'com.googleusercontent.apps.747476887362-st0k72k6suuprl34alh1v1j5up8hq5io');
  harus(pilihJalurDrive(false, CLIENT_ID_ANDROID) === 'pkce-native');
  harus(pilihJalurDrive(true, CLIENT_ID_ANDROID) === 'implicit-web');
});

cek('clientIdSah menerima bentuk Google, menolak kosong/placeholder/potong', () => {
  harus(clientIdSah(CONTOH) === CONTOH);
  harus(clientIdSah(`  ${CONTOH}  `) === CONTOH, 'spasi tempel harus dibersihkan');
  harus(clientIdSah('') === null);
  harus(clientIdSah('ISI_CLIENT_ID_ANDROID') === null);
  harus(clientIdSah('123456789012-abc') === null);
  harus(clientIdSah('abc.apps.googleusercontent.com') === null);
  harus(clientIdSah('123-ABC.apps.googleusercontent.com') === null, 'huruf besar bukan bentuk client ID Google');
});

cek('skema + redirect balik adalah client ID dibalik', () => {
  harus(skemaBalikAndroid(CONTOH) === 'com.googleusercontent.apps.123456789012-abcdefghijklmnopqrstuvwx');
  harus(redirectBalikAndroid(CONTOH) === REDIRECT);
  harus(skemaBalikAndroid('') === null && redirectBalikAndroid('ngawur') === null);
});

cek('pemilihan jalur: Expo Go selalu fallback, APK hanya PKCE bila terkonfigurasi', () => {
  harus(pilihJalurDrive(true, CONTOH) === 'implicit-web', 'Expo Go tidak bisa menerima skema native');
  harus(pilihJalurDrive(true, '') === 'implicit-web');
  harus(pilihJalurDrive(false, CONTOH) === 'pkce-native');
  harus(pilihJalurDrive(false, '') === 'implicit-web');
  harus(pilihJalurDrive(false, 'bukan-client-id') === 'implicit-web');
});

cek('keterangan jalur jujur soal ketergantungan web', () => {
  harus(keteranganJalurDrive('pkce-native', false).includes('tanpa halaman web'));
  harus(keteranganJalurDrive('implicit-web', true).includes('Expo Go'));
  harus(keteranganJalurDrive('implicit-web', false).includes('belum boleh dimatikan'));
});

cek('verifier dari 32 byte: 43 karakter base64url sah', () => {
  const v = base64UrlDariBytes(new Uint8Array(32).map((_, i) => i * 7 % 256));
  harus(v.length === 43, `panjang ${v.length}`);
  harus(verifierSah(v));
  harus(!/[+/=]/.test(v), 'tidak boleh ada karakter base64 biasa/padding');
  harus(base64UrlDariBytes(new Uint8Array([255, 255, 255])) === '____');
  harus(!verifierSah('pendek') && !verifierSah('a'.repeat(42)) && verifierSah('a'.repeat(128)) && !verifierSah('a'.repeat(129)));
});

cek('challenge base64 -> base64url tanpa padding', () => {
  harus(base64KeBase64Url('ab+cd/ef==') === 'ab-cd_ef');
  harus(base64KeBase64Url('') === '');
});

cek('URL otorisasi PKCE lengkap, tanpa secret', () => {
  const url = bangunUrlOtorisasiPkce({ clientId: CONTOH, redirectUri: REDIRECT, state: 'ats-pkce-1', codeChallenge: 'tantangan' });
  const q = new URL(url).searchParams;
  harus(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  harus(q.get('client_id') === CONTOH && q.get('redirect_uri') === REDIRECT);
  harus(q.get('response_type') === 'code', 'harus code, bukan token implicit');
  harus(q.get('code_challenge') === 'tantangan' && q.get('code_challenge_method') === 'S256');
  harus(q.get('access_type') === 'offline', 'perlu agar refresh token diberikan');
  harus(q.get('scope') === 'https://www.googleapis.com/auth/drive.file');
  harus(q.get('state') === 'ats-pkce-1');
  harus(!url.includes('client_secret'));
});

cek('urai balikan PKCE: code+state diterima, skema asing ditolak', () => {
  const h = uraiUrlBalikPkce(`${REDIRECT}?code=4/0abc&scope=drive&state=ats-pkce-1`, REDIRECT);
  harus(h && h.code === '4/0abc' && h.state === 'ats-pkce-1' && h.error === '');
  harus(uraiUrlBalikPkce('ats-tsurayya://oauth#access_token=x&state=y', REDIRECT) === null, 'balikan fallback bukan balikan PKCE');
  harus(uraiUrlBalikPkce('com.googleusercontent.apps.lain:/oauth2redirect?code=x&state=y', REDIRECT) === null, 'client lain ditolak');
  harus(uraiUrlBalikPkce(`${REDIRECT}jahat?code=x&state=y`, REDIRECT) === null, 'awalan mirip tapi path beda ditolak');
  harus(uraiUrlBalikPkce(`${REDIRECT}?state=y`, REDIRECT) === null, 'tanpa code/error bukan balikan');
  const e = uraiUrlBalikPkce(`${REDIRECT}?error=access_denied&state=ats-pkce-1`, REDIRECT);
  harus(e && e.error === 'access_denied' && e.code === '');
});

cek('pending: state cocok + belum kedaluwarsa + verifier wajib di PKCE', () => {
  const sekarang = 1_000_000;
  const verifier = 'a'.repeat(43);
  const p = { state: 's1', verifier, jalur: 'pkce-native', kedaluwarsa: sekarang + 600_000 };
  harus(pendingSah(p, 's1', 'pkce-native', sekarang));
  harus(!pendingSah(p, 's2', 'pkce-native', sekarang), 'state beda ditolak');
  harus(!pendingSah(p, 's1', 'pkce-native', sekarang + 600_001), 'kedaluwarsa ditolak');
  harus(!pendingSah({ ...p, verifier: '' }, 's1', 'pkce-native', sekarang), 'tanpa verifier ditolak');
  harus(!pendingSah(p, 's1', 'implicit-web', sekarang), 'pending PKCE tidak sah untuk fallback');
  harus(pendingSah({ state: 's1', kedaluwarsa: sekarang + 1000 }, 's1', 'implicit-web', sekarang), 'pending lama tanpa kolom jalur = fallback');
  harus(!pendingSah(null, 's1', 'pkce-native', sekarang) && !pendingSah(p, '', 'pkce-native', sekarang));
});

cek('badan tukar code + refresh tanpa client_secret', () => {
  const tukar = new URLSearchParams(badanTukarKode({ code: '4/0abc', clientId: CONTOH, redirectUri: REDIRECT, codeVerifier: 'v'.repeat(43) }));
  harus(tukar.get('grant_type') === 'authorization_code');
  harus(tukar.get('code') === '4/0abc' && tukar.get('client_id') === CONTOH);
  harus(tukar.get('redirect_uri') === REDIRECT && tukar.get('code_verifier') === 'v'.repeat(43));
  harus(!tukar.has('client_secret'));
  const segar = new URLSearchParams(badanRefresh({ refreshToken: 'rt-1', clientId: CONTOH }));
  harus(segar.get('grant_type') === 'refresh_token' && segar.get('refresh_token') === 'rt-1' && segar.get('client_id') === CONTOH);
  harus(!segar.has('client_secret'));
});

cek('urai jawaban token: refresh disimpan, lama dipertahankan, error jelas', () => {
  const sekarang = 2_000_000;
  const a = uraiResponsToken({ access_token: 'at-1', expires_in: 3599, token_type: 'Bearer', refresh_token: 'rt-1' }, sekarang, CONTOH);
  harus(a.ok && a.token.token === 'at-1' && a.token.refreshToken === 'rt-1' && a.token.clientId === CONTOH);
  harus(a.ok && a.token.kedaluwarsa === sekarang + 3599 * 1000);
  const b = uraiResponsToken({ access_token: 'at-2', expires_in: 3600 }, sekarang, CONTOH, 'rt-1');
  harus(b.ok && b.token.refreshToken === 'rt-1', 'refresh lama dipertahankan bila Google tidak memberi baru');
  const c = uraiResponsToken({ access_token: 'at-3', expires_in: 3600 }, sekarang, CONTOH);
  harus(c.ok && !c.token.refreshToken && !c.token.clientId, 'tanpa refresh tidak mengarang refresh');
  const d = uraiResponsToken({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, sekarang, CONTOH);
  harus(!d.ok && d.invalidGrant && d.error.includes('expired'));
  harus(!uraiResponsToken({}, sekarang, CONTOH).ok);
  harus(!uraiResponsToken(null, sekarang, CONTOH).ok);
  const e = uraiResponsToken({ access_token: 'at', expires_in: 99999 }, sekarang, CONTOH);
  harus(e.ok && e.token.kedaluwarsa === sekarang + 7200 * 1000, 'expires_in dibatasi wajar');
});

cek('refresh hanya untuk client penerbit yang masih terkonfigurasi', () => {
  const t = { token: 'at', kedaluwarsa: 1, refreshToken: 'rt-1', clientId: CONTOH };
  harus(refreshBolehDipakai(t, CONTOH));
  harus(!refreshBolehDipakai(t, '999999999999-lain.apps.googleusercontent.com'), 'client berganti = refresh lama mati');
  harus(!refreshBolehDipakai(t, ''), 'konfigurasi dicabut = refresh tidak dipakai');
  harus(!refreshBolehDipakai({ token: 'at', kedaluwarsa: 1 }, CONTOH), 'token fallback lama tidak punya refresh');
  harus(!refreshBolehDipakai(null, CONTOH));
});

console.log(`\nUji Drive OAuth: ${lulus} lulus, ${gagal} gagal`);
process.exit(gagal ? 1 : 0);
