import type { AuthSession, CurrentUser } from '@smarthub/shared';
import { findUserByEmail, insertUser, isUserActive, userRole, type UserRow } from '../db';
import { callerAuthTime, callerEmail, platform } from '../platform/context';

/**
 * Sessão = quem chamou (e-mail verificado pelo Firebase Auth no token da chamada) + cadastro ativo em `usuarios`.
 * Relido a cada chamada: desativar alguém ou trocar o papel vale na hora.
 */
export function toCurrentUser(user: UserRow): CurrentUser {
  const email = user.data.email.toLowerCase();
  return { email, name: user.data.nome || email.split('@')[0]!, role: userRole(user) };
}

/** E-mails de OWNER_EMAILS entram como OWNER na primeira vez (o banco começa vazio). */
export async function ensureBootstrapOwner(email: string): Promise<void> {
  const owners = (platform().config('OWNER_EMAILS') ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!owners.includes(email) || (await findUserByEmail(email))) return;
  const now = new Date().toISOString();
  await insertUser({ email, nome: email.split('@')[0]!, ativo: 'SIM', papel: 'OWNER', criado_em: now, criado_por: 'OWNER_EMAILS', atualizado_em: now });
}

export async function currentSession(): Promise<AuthSession | null> {
  const email = callerEmail();
  if (!email) return null;
  await ensureBootstrapOwner(email);
  const user = await findUserByEmail(email);
  if (!user || !isUserActive(user)) return null;
  // Revogar no Auth só impede a renovação: o token já emitido vale até 1 h. Login anterior à última troca de senha
  // não vale mais.
  const validAfter = Date.parse(user.data.sessoes_validas_apos || '');
  const authTime = callerAuthTime();
  if (authTime !== undefined && Number.isFinite(validAfter) && authTime < Math.floor(validAfter / 1000)) return null;
  // O token de verdade é o do Firebase Auth (vai em cada chamada); este campo fica por compatibilidade do contrato.
  return { token: 'firebase', user: toCurrentUser(user), expiresAt: '' };
}
