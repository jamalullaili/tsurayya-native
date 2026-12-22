import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, tetapkanPemilikCache } from '../lib/supabase';
import { peranDariEmail, type Peran } from '../lib/peran';
import { hapusTokenDrive } from '../lib/drive';
import { hapusKunciGemini } from '../lib/bacaFoto';

interface AuthCtx {
  session: Session | null;
  loading: boolean;
  email: string | null;
  peran: Peran;
  bacaSaja: boolean; // true bila peran 'lihat' — semua tulisan dikunci
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx>({
  session: null, loading: true, email: null, peran: 'lihat', bacaSaja: true,
  signIn: async () => {}, signOut: async () => {},
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const userIdRef = useRef<string | null | undefined>(undefined);
  const urutanSesiRef = useRef(0);

  useEffect(() => {
    let hidup = true;
    // Cache lokal data bisnis hanya untuk akun yang sama: sebelum sesi
    // baru dipasang (layar data tampil), cache akun lain dibuang dulu.
    const terapkanSesi = async (s: Session | null) => {
      const urutan = ++urutanSesiRef.current;
      const idBaru = s?.user?.id ?? null;
      // Token Drive milik admin dibuang SEBELUM sesi baru dipasang
      // bila akun berganti atau akun yang masuk hanya-lihat, agar
      // tidak diwarisi akun berikutnya di HP yang sama (keputusan
      // Jamalul 22 Des 2026). Sesi admin yang sama (termasuk pulih
      // saat aplikasi dibuka lagi) tokennya tetap.
      const gantiAkun = userIdRef.current !== undefined && userIdRef.current !== idBaru;
      if (gantiAkun || (s && peranDariEmail(s.user.email) !== 'admin')) {
        await Promise.all([hapusTokenDrive(), hapusKunciGemini()]);
      }
      if (userIdRef.current !== idBaru) {
        await tetapkanPemilikCache(idBaru);
        if (urutan !== urutanSesiRef.current) return;
        userIdRef.current = idBaru;
      }
      if (hidup) { setSession(s); setLoading(false); }
    };
    supabase.auth.getSession()
      .then(({ data }) => terapkanSesi(data.session))
      .catch(() => terapkanSesi(null))
      .finally(() => { if (hidup) setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { void terapkanSesi(s); });
    return () => { hidup = false; sub.subscription.unsubscribe(); };
  }, []);

  const signIn = async (email: string, password: string) => {
    // Sama seperti loginEmail() di supabase-data.js web.
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  };
  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw new Error(error.message);
    } finally {
      // Apa pun hasil keluarnya, cache akun ini tidak boleh tampil ke
      // akun berikutnya di perangkat yang sama.
      userIdRef.current = null;
      await Promise.all([hapusTokenDrive(), hapusKunciGemini()]);
      await tetapkanPemilikCache(null);
    }
  };

  const email = session?.user?.email ?? null;
  const peran = peranDariEmail(email);
  return (
    <Ctx.Provider value={{ session, loading, email, peran, bacaSaja: peran !== 'admin', signIn, signOut }}>
      {children}
    </Ctx.Provider>
  );
}
