export function formatRupiah(value: number | null | undefined): string {
  const n = Number(value) || 0;
  return 'Rp ' + n.toLocaleString('id-ID');
}
export function formatAngka(value: number | null | undefined): string {
  return (Number(value) || 0).toLocaleString('id-ID');
}
/** '2024-01-05' -> '5 Jan 2024' (id-ID). String lain dikembalikan apa adanya. */
export function formatTanggal(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function hariIniISO(): string {
  // sv-SE menghasilkan format YYYY-MM-DD lokal, sama seperti web (currentDay).
  return new Date().toLocaleDateString('sv-SE');
}
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
