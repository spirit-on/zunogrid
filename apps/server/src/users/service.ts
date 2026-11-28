import { isGlobalManager, type AuthSession, type ManagedUser, type UserInput } from '@smarthub/shared';
import { findUserByEmail, insertUser, isUserActive, listUserRows, updateUser, userRole, type UserRow } from '../db';
import { activeLocks, clearLock, lockOf, type LoginLock } from '../auth/login';
import { PublicError } from '../lib/errors';
import { withScriptLock } from '../lib/lock';
import { platform } from '../platform/context';

/** Tela Usuários: quem pode entrar no Zunogrid. Só OWNER/ADMIN global; só OWNER mexe em OWNER. */
const FORBIDDEN = 'Você não tem permissão para fazer isso.';
/** Mesma trava do cadastro feito por uma org (orgs/service.ts): os dois caminhos criam linhas em `usuarios`. */
const USERS_LOCK = 'usuarios';

function toManaged(row: UserRow, lock: LoginLock | null): ManagedUser {
  return {
    email: row.data.email,
    name: row.data.nome,
    role: userRole(row),
    active: isUserActive(row),
    passwordSet: row.data.senha_definida === 'SIM',
    createdAt: row.data.criado_em,
    lastLoginAt: row.data.ultimo_login_em,
    lock,
  };
}

function requireManager(session: AuthSession) {
  if (!isGlobalManager(session.user.role)) throw new PublicError(FORBIDDEN);
}

export async function listUsers(session: AuthSession): Promise<ManagedUser[]> {
  requireManager(session);
  const rows = await listUserRows();
  const locks = await activeLocks(rows.map((row) => row.data.email));
  return rows.map((row) => toManaged(row, locks.get(row.data.email.toLowerCase()) ?? null)).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR'));
}

export async function saveUser(session: AuthSession, input: UserInput): Promise<ManagedUser> {
  requireManager(session);
  const me = session.user;
  const isOwner = me.role === 'OWNER';
  return withScriptLock(async () => {
    const row = await findUserByEmail(input.email);
    const now = new Date().toISOString();
    if (row) {
      const current = userRole(row);
      if ((current === 'OWNER' || input.role === 'OWNER') && current !== input.role && !isOwner) throw new PublicError('Só um OWNER pode dar ou tirar o papel de OWNER.');
      if (current === 'OWNER' && !isOwner) throw new PublicError('Só um OWNER pode alterar outro OWNER.');
      if (row.data.email === me.email && (!input.active || input.role !== current)) throw new PublicError('Você não pode desativar nem trocar o próprio papel.');
      const wasActive = isUserActive(row);
      const oldName = row.data.nome;
      await updateUser(row, { nome: input.name, papel: input.role === 'MEMBER' ? '' : input.role, ativo: input.active ? 'SIM' : 'NAO' });
      if (wasActive !== input.active) {
        const { auth } = platform();
        const account = await auth.getUserByEmail(row.data.email);
        if (account) {
          await auth.setDisabled(account.uid, !input.active);
          if (!input.active) await auth.revokeSessions(account.uid);
        }
      }
      if (input.name !== oldName) {
        const account = await platform().auth.getUserByEmail(row.data.email);
        if (account) await platform().auth.setDisplayName(account.uid, input.name);
      }
      return toManaged((await findUserByEmail(input.email))!, await lockOf(input.email));
    }
    if (input.role === 'OWNER' && !isOwner) throw new PublicError('Só um OWNER pode dar o papel de OWNER.');
    const created = await insertUser({
      email: input.email,
      nome: input.name,
      papel: input.role === 'MEMBER' ? '' : input.role,
      ativo: input.active ? 'SIM' : 'NAO',
      criado_em: now,
      criado_por: me.email,
      atualizado_em: now,
    });
    return toManaged(created, await lockOf(input.email));
  }, USERS_LOCK);
}

export async function unlockUser(session: AuthSession, email: string): Promise<ManagedUser> {
  requireManager(session);
  const row = await findUserByEmail(email);
  if (!row) throw new PublicError('Usuário não encontrado.');
  if (userRole(row) === 'OWNER' && session.user.role !== 'OWNER') throw new PublicError('Só um OWNER pode alterar outro OWNER.');
  await clearLock(email);
  return toManaged(row, null);
}
