// 📁 safesight/src/hooks/useAuth.tsx

import { useState, useEffect, createContext, useContext } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { clearCachedState } from '@/hooks/useCachedState';
import { clearSavedLogin } from '@/lib/cookieStorage';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string, fullName?: string) => Promise<{ error: any }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Supabase sends a new "signed in" event (with a new user object) every time the browser tab
    // is opened again. Keep the same object while it's the same person, so pages don't reload.
    const apply = (next: Session | null) => {
      setSession((prev) => (prev?.access_token === next?.access_token ? prev : next));
      setUser((prev) => {
        const u = next?.user ?? null;
        return prev && u && prev.id === u.id && prev.updated_at === u.updated_at ? prev : u;
      });
      setLoading(false);
    };

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'SIGNED_OUT') clearCachedState();
        apply(session);
      }
    );

    // THEN check for existing session
    supabase.auth.getSession()
      .then(({ data: { session } }) => apply(session))
      .catch(() => setLoading(false)); // never leave the app on the loading screen

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, fullName?: string) => {
    const redirectUrl = `${window.location.origin}/`;
    
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName
        }
      }
    });
    return { error };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password
    });
    return { error };
  };

  // Always signs out on this device, even if the server can't end the session
  // (e.g. it already expired → 403), and clears what was cached for that account.
  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut();             // ends the session on the server too
      if (error) await supabase.auth.signOut({ scope: "local" });  // server said no → still sign out here
    } catch {
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    }
    clearSavedLogin();
    clearCachedState();
    setSession(null);
    setUser(null);
  };

  const value = {
    user,
    session,
    loading,
    signUp,
    signIn,
    signOut
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};