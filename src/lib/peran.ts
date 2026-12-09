// Peran akun (permintaan Jamalul 9 Des 21:43): akun ADMIN bisa
// mengendalikan semuanya (tambah/edit/hapus/bayar), akun lain hanya
// bisa MELIHAT tanpa bisa mengubah apa pun.
//
// Daftar email admin ada di sini — tambah email ke daftar ini untuk
// memberi hak admin ke akun lain. Akun masuk (login) dibuat di
// Supabase Dashboard (Authentication → Users); akun yang emailnya
// tidak ada di daftar ini otomatis berperan 'lihat'.
//
// Catatan keamanan: pembagian peran ini menegakkan aturan di sisi
// aplikasi. Penegakan di sisi basis data (RLS per email) disiapkan
// terpisah sebagai berkas SQL untuk ditempel di Supabase SQL Editor.
export const EMAIL_ADMIN: string[] = [
  'jamalullaily@gmail.com',
];

export type Peran = 'admin' | 'lihat';

export function peranDariEmail(email?: string | null): Peran {
  if (!email) return 'lihat';
  return EMAIL_ADMIN.includes(email.trim().toLowerCase()) ? 'admin' : 'lihat';
}
