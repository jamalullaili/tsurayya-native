import { useSyncExternalStore } from 'react';
import { hariIniISO } from './format';

/**
 * Tanggal terpilih BERSAMA untuk Penjualan & Nota (permintaan Jamalul
 * 9 Des 02:17): membuka Nota harus menampilkan tanggal yang sama
 * dengan yang sedang dipilih di Penjualan, bukan kembali ke hari ini.
 * State modul sederhana + useSyncExternalStore agar kedua layar selalu
 * sinkron selama aplikasi hidup.
 */
let tanggal = hariIniISO();
const pendengar = new Set<() => void>();

export function setTanggalBersama(v: string) {
  if (!v || v === tanggal) return;
  tanggal = v;
  pendengar.forEach((f) => f());
}

export function pakaiTanggalBersama(): [string, (v: string) => void] {
  const t = useSyncExternalStore(
    (cb) => { pendengar.add(cb); return () => { pendengar.delete(cb); }; },
    () => tanggal,
  );
  return [t, setTanggalBersama];
}
