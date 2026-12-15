import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { hapusSemuaCacheData, supabase } from '../lib/supabase';
import { peranDariEmail, type Peran } from '../lib/peran';

interface AuthCtx {
  session: Session | null;
  loading: boolean;
  email: string | null;
  peran: Peran;
  bacaSaja: boolean; // true bila peran 'lihat' — semua tulisan dikunci
  sesiAwal: boolean; // true bila sesi dipulihkan saat aplikasi dibuka (bukan login segar)
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx>({
  session: null, loading: true, email: null, peran: 'lihat', bacaSaja: true, sesiAwal: false,
  signIn: async () => {}, signOut: async () => {},
});
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [sesiAwal, setSesiAwal] = useState(false);
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => {
        userIdRef.current = data.session?.user?.id ?? null;
        setSession(data.session); setSesiAwal(!!data.session);
      })
      .finally(() => setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      const idBaru = s?.user?.id ?? null;
      // Cache lokal data bisnis hanya untuk akun yang sama: keluar atau
      // ganti akun membuangnya agar tidak tampil ke akun berikutnya.
      if (userIdRef.current && idBaru !== userIdRef.current) hapusSemuaCacheData();
      userIdRef.current = idBaru;
      setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    // Sama seperti loginEmail() di supabase-data.js web.
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  };
  const signOut = async () => { hapusSemuaCacheData(); await supabase.auth.signOut(); };

  const email = session?.user?.email ?? null;
  const peran = peranDariEmail(email);
  return (
    <Ctx.Provider value={{ session, loading, email, peran, bacaSaja: peran !== 'admin', sesiAwal, signIn, signOut }}>
      {children}
    </Ctx.Provider>
  );
}
