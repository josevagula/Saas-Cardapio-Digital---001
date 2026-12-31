import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { signOutThisDevice, supabase } from '../lib/supabase';
import { setAccountExpected } from '../lib/accountRequests';
import { getSyncPendingCount, waitForPendingSaves } from '../lib/retry';
import { flushPendingTermsAcceptance, sendTermsCopy } from '../lib/terms';

interface SessionEnded {
  userId: string;
  unsaved: boolean; // something was still waiting to be saved
}

// The public menu is read and ordered from as a visitor, even by a signed-in owner.
const isPublicMenu = new URLSearchParams(window.location.search).has('menu');

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  // Ends the session on this device only. Resolves false when the user chose to
  // stay because something wasn't saved yet.
  logout: () => Promise<boolean>;
  // Set when the session ended without the user leaving (signed out in another
  // tab, revoked, or rejected on renewal). A connection failure is never this:
  // supabase-js keeps the session and keeps trying.
  sessionEnded: SessionEnded | null;
  dismissSessionEnded: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEnded, setSessionEnded] = useState<SessionEnded | null>(null);
  // Same as `session`, readable from callbacks that outlive a render.
  const sessionRef = useRef<Session | null>(null);
  const applySession = (next: Session | null) => {
    sessionRef.current = next;
    setAccountExpected(next !== null && !isPublicMenu);
    setSession(next);
    // Back in: the notice only stays if that same account may have lost something.
    if (next) setSessionEnded(prev => (prev?.unsaved && prev.userId === next.user.id ? prev : null));
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      applySession(data.session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      // Counted here, before React stops the pending saves of that account.
      if (event === 'SIGNED_OUT' && sessionRef.current) {
        setSessionEnded({ userId: sessionRef.current.user.id, unsaved: getSyncPendingCount() > 0 });
      }
      applySession(newSession);
      // Grava o aceite dos Termos que ficou pendente no cadastro (e-mail por
      // confirmar ou insert que falhou). setTimeout evita chamar o Supabase
      // de dentro do callback de auth, o que pode travar o cliente.
      // No login, também pede o reenvio da cópia dos Termos por e-mail, caso o
      // envio do cadastro tenha falhado (a função não duplica e-mails).
      if (newSession && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        const userId = newSession.user.id;
        setTimeout(async () => {
          await flushPendingTermsAcceptance(userId);
          if (event === 'SIGNED_IN') await sendTermsCopy();
        }, 0);
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  const logout = async () => {
    const current = sessionRef.current;
    if (current && !(await waitForPendingSaves(4000))) {
      const leave = window.confirm('Ainda há alterações que não foram salvas. Se você sair agora, elas serão perdidas. Sair mesmo assim?');
      if (!leave) return false;
    }
    setSessionEnded(null);
    applySession(null);
    await signOutThisDevice(current?.access_token);
    return true;
  };

  return (
    <AuthContext.Provider value={{ user: session?.user ?? null, session, loading, logout, sessionEnded, dismissSessionEnded: () => setSessionEnded(null) }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
