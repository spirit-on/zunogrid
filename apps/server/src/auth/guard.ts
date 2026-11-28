import { SESSION_EXPIRED_MESSAGE, type AuthSession, type UserRole } from '@smarthub/shared';
import { PublicError } from '../lib/errors';
import { currentSession } from './session';

/**
 * Exige um usuário logado e ativo. O 1º argumento das funções protegidas (o "token" da época do Apps Script) não é
 * mais usado: a identidade vem do token do Firebase Auth que acompanha a chamada (ver functions.ts).
 */
export async function requireSession(_token?: unknown): Promise<AuthSession> {
  const session = await currentSession();
  if (!session) throw new PublicError(SESSION_EXPIRED_MESSAGE);
  return session;
}

export function requireRole(session: AuthSession, allowed: readonly UserRole[]): void {
  if (!allowed.includes(session.user.role)) {
    throw new PublicError('Você não tem permissão para fazer isso.');
  }
}
