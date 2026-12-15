export function formatRupiah(value: number | null | undefined): string {
  const n = Number(value) || 0;
  return 'Rp ' + n.toLocaleString('id-ID');
}
export function formatAngka(value: number | null | undefined): string {
  return (Number(value) || 0).toLocaleString('id-ID');
}
/** Modal awal ringkas ribuan (Jamalul 15 Des 23:53): 60000 -> "60",
 *  66250 -> "66,25". Ditulis kecil "awal 60" di bawah modal sekarang. */
export function formatModalSingkat(value: number | null | undefined): string {
  const n = Number(value) || 0;
  return n >= 1000 ? formatAngka(Math.round(n / 10) / 100) : formatAngka(n);
}
/** Format tanggal web: tgl()/tglDMY() = DD/MM/YY (mis. '07/12/26').
 *  String non-ISO dikembalikan apa adanya. */
export function formatTanggal(value: string | null | undefined): string {
  if (!value) return '-';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return `${m[3]}/${m[2]}/${m[1].slice(-2)}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${String(d.getFullYear()).slice(-2)}`;
}
export function hariIniISO(): string {
  // sv-SE menghasilkan format YYYY-MM-DD lokal, sama seperti web (currentDay).
  return new Date().toLocaleDateString('sv-SE');
}
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

