import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from './supabase';

const AuthCtx = createContext({ user: null, error: null });

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) {
        if (mounted) setUser(data.session.user);
        return;
      }
      const { data: d, error: e } = await supabase.auth.signInAnonymously();
      if (!mounted) return;
      if (e) setError(e.message);
      else setUser(d.user);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) setUser(session.user);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return <AuthCtx.Provider value={{ user, error }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
