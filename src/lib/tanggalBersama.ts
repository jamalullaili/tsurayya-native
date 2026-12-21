import { useSyncExternalStore } from 'react';
import { hariIniISO } from './format';

/**
 * Tanggal terpilih BERSAMA untuk Penjualan & Nota (permintaan Jamalul
 * 9 Des 02:17): membuka Nota harus menampilkan tanggal yang sama
 * dengan yang sedang dipilih di Penjualan, bukan kembali ke hari ini.
 * State modul sederhana + useSyncExternalStore agar kedua layar selalu
 * sinkron selama aplikasi hidup.
 *
 * Lewat tengah malam: bila tanggal yang tampil adalah "hari ini" kemarin,
 * ia ikut pindah ke hari baru. Tanggal pilihan manual lain tidak diganggu.
 */
let tanggal = hariIniISO();
let hariTerakhir = tanggal;
const pendengar = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function kabari() { pendengar.forEach((f) => f()); }

function cekTengahMalam() {
  const kini = hariIniISO();
  if (kini === hariTerakhir) return;
  const ikutHari = tanggal === hariTerakhir;
  hariTerakhir = kini;
  if (ikutHari) { tanggal = kini; kabari(); }
}

export function setTanggalBersama(v: string) {
  if (!v) return;
  hariTerakhir = hariIniISO();
  if (v === tanggal) return;
  tanggal = v;
  kabari();
}

export function pakaiTanggalBersama(): [string, (v: string) => void] {
  const t = useSyncExternalStore(
    (cb) => {
      pendengar.add(cb);
      cekTengahMalam();
      if (!timer) timer = setInterval(cekTengahMalam, 60000);
      return () => {
        pendengar.delete(cb);
        if (!pendengar.size && timer) { clearInterval(timer); timer = null; }
      };
    },
    () => tanggal,
  );
  return [t, setTanggalBersama];
}
