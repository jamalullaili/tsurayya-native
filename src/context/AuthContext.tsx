import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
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

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => { setSession(data.session); setSesiAwal(!!data.session); })
      .finally(() => setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    // Sama seperti loginEmail() di supabase-data.js web.
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  };
  const signOut = async () => { await supabase.auth.signOut(); };

  const email = session?.user?.email ?? null;
  const peran = peranDariEmail(email);
  return (
    <Ctx.Provider value={{ session, loading, email, peran, bacaSaja: peran !== 'admin', sesiAwal, signIn, signOut }}>
      {children}
    </Ctx.Provider>
  );
}
