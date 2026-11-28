import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthSession } from '@smarthub/shared';
import { SESSION_EXPIRED_MESSAGE } from '@smarthub/shared';
import { auth, onSessionExpired } from '../api';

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [bootError, setBootError] = useState<string | null>(null);
  const clearBootError = useCallback(() => setBootError(null), []);

  const signIn = useCallback((session: AuthSession) => {
    localStorage.setItem(TOKEN_KEY, session.token);
    setState({ status: 'authenticated', session });
  }, []);

  const signOut = useCallback(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    setState({ status: 'anonymous' });
    auth.logout(token ?? '').catch(() => {});
  }, []);

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);

    let active = true;
    auth
      .restoreSession(token)
      .then((session) => {
        if (!active) return;
        if (session) signIn(session);
        else {
          localStorage.removeItem(TOKEN_KEY);
          setState({ status: 'anonymous' });
        }
      })
      .catch(() => active && setState({ status: 'anonymous' }));
    return () => {
      active = false;
    };
  }, [signIn]);

  // Qualquer chamada protegida que voltar "sessão expirada" desloga e mostra o aviso no login.
  useEffect(
    () =>
      onSessionExpired(() => {
        localStorage.removeItem(TOKEN_KEY);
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
