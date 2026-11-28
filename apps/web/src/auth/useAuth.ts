import { useContext } from 'react';
import { AuthContext, type AuthContextValue } from './AuthProvider';

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>.');
  return ctx;
}

/** Sessão garantida: use só em telas atrás de <RequireAuth>. */
export function useSession() {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useSession fora de uma rota autenticada.');
  return state.session;
}
