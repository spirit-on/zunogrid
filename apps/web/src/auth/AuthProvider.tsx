import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthSession } from '@smarthub/shared';
import { SESSION_EXPIRED_MESSAGE } from '@smarthub/shared';
import { auth, onSessionExpired } from '../api';
import { clearSnapshots, readSnapshot, setSnapshotOwner, writeSnapshot } from '../lib/snapshot';

const TOKEN_KEY = 'smarthub.token';

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; session: AuthSession };

export interface AuthContextValue {
  state: AuthState;
  /** Aviso para a tela de login mostrar (ex.: sessão expirada). */
  bootError: string | null;
  clearBootError(): void;
  signIn(session: AuthSession): void;
  signOut(): void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

/** Esquece as respostas guardadas (lib/snapshot): ao sair ou quando a sessão cai. */
function forget() {
  clearSnapshots();
  setSnapshotOwner(null);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [bootError, setBootError] = useState<string | null>(null);
  const clearBootError = useCallback(() => setBootError(null), []);

  const signIn = useCallback((session: AuthSession) => {
    localStorage.setItem(TOKEN_KEY, session.token);
    setSnapshotOwner(session.user.email);
    writeSnapshot('session', session);
    setState({ status: 'authenticated', session });
  }, []);

  const signOut = useCallback(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    forget();
    setState({ status: 'anonymous' });
    auth.logout(token ?? '').catch(() => {});
  }, []);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);

    let active = true;
    let quick = false;
    void (async () => {
      // Atalho: logado neste navegador e com a última sessão guardada → entra na hora (sem esperar o servidor, que
      // pode estar "acordando"). A conferência abaixo corrige papel/nome ou desloga, se o cadastro mudou.
      const email = await auth.localUserEmail().catch(() => null);
      if (!active) return;
      if (email) {
        setSnapshotOwner(email);
        const cached = readSnapshot<AuthSession>('session');
        if (cached?.user.email === email) {
          quick = true;
          setState({ status: 'authenticated', session: cached });
        }
      }
      try {
        const session = await auth.restoreSession(token);
        if (!active) return;
        if (session) signIn(session);
        else {
          localStorage.removeItem(TOKEN_KEY);
          forget();
          setState({ status: 'anonymous' });
        }
      } catch {
        // Sem resposta do servidor: com o atalho, segue na sessão guardada (a próxima chamada confere de novo).
        if (active && !quick) setState({ status: 'anonymous' });
      }
    })();
    return () => {
      active = false;
    };
  }, [signIn]);

  // Qualquer chamada protegida que voltar "sessão expirada" desloga e mostra o aviso no login.
  useEffect(
    () =>
      onSessionExpired(() => {
        localStorage.removeItem(TOKEN_KEY);
        forget();
        setState({ status: 'anonymous' });
        setBootError(SESSION_EXPIRED_MESSAGE);
        auth.logout('').catch(() => {});
      }),
    [],
  );

  const value = useMemo(
    () => ({ state, signIn, signOut, bootError, clearBootError }),
    [state, signIn, signOut, bootError, clearBootError],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
