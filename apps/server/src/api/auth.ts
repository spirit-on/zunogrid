import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, RESET_CODE_LENGTH, USER_LIMITS, type ServerImpl, type UserRole } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { signInWithPassword } from '../auth/login';
import { INVALID_CODE, requestReset, resetWithCode } from '../auth/password-reset';
import { currentSession } from '../auth/session';
import { findUserByEmail, updateUser } from '../db';
import { PublicError } from '../lib/errors';
import * as users from '../users/service';
import { expose } from './expose';
import { requireEmail, requireObject, requireString } from './validate';

const ROLES: readonly UserRole[] = ['OWNER', 'ADMIN', 'MEMBER'];

/**
 * Autenticação: login (e-mail e senha conferidos aqui, com bloqueio escalonado; o navegador recebe um custom token
 * do Firebase Auth), "primeiro acesso" / "esqueci a senha" (código de 6 dígitos por e-mail) e a sessão (cadastro em
 * `usuarios`).
 */
export const authApi: Pick<ServerImpl, 'signInWithPassword' | 'requestPasswordReset' | 'resetPassword' | 'getSession' | 'logout' | 'listUsers' | 'saveUser' | 'unlockUser'> = {
  signInWithPassword: expose('signInWithPassword', async (input) => {
    const data = requireObject(input);
    const email = typeof data.email === 'string' ? data.email.slice(0, 254) : '';
    const password = typeof data.password === 'string' ? data.password.slice(0, PASSWORD_MAX_LENGTH + 1) : '';
    return signInWithPassword(email, password);
  }),

  requestPasswordReset: expose('requestPasswordReset', async (input) => {
    await requestReset(requireEmail(requireObject(input).email));
  }),

  resetPassword: expose('resetPassword', async (input) => {
    const data = requireObject(input);
    const email = requireEmail(data.email);
    const code = requireString(data.code, INVALID_CODE, RESET_CODE_LENGTH);
    if (!new RegExp(`^\\d{${RESET_CODE_LENGTH}}$`).test(code)) throw new PublicError(INVALID_CODE);
    const password = data.newPassword;
    if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new PublicError(`A senha precisa ter entre ${PASSWORD_MIN_LENGTH} e ${PASSWORD_MAX_LENGTH} caracteres.`);
    }
    await resetWithCode(email, code, password);
  }),

  /** Chamado logo depois do login no Firebase Auth: null = sem cadastro ativo (o front desloga). */
  getSession: expose('getSession', async () => {
    const session = await currentSession();
    if (session) {
      const row = await findUserByEmail(session.user.email);
      const today = new Date().toISOString().slice(0, 10);
      if (row && !row.data.ultimo_login_em.startsWith(today)) await updateUser(row, { ultimo_login_em: new Date().toISOString() });
    }
    return session;
  }),

  // O front sai do Firebase Auth; nada a fazer no servidor.
  logout: expose('logout', async () => {}),

  listUsers: expose('listUsers', async (token) => users.listUsers(await requireSession(token))),

  unlockUser: expose('unlockUser', async (token, email) => users.unlockUser(await requireSession(token), requireEmail(email))),

  saveUser: expose('saveUser', async (token, input) => {
    const session = await (await requireSession(token));
    const data = requireObject(input);
    const name = typeof data.name === 'string' ? data.name.replace(/\s+/g, ' ').trim() : '';
    if (name.length < 2 || name.length > USER_LIMITS.name) throw new PublicError(`O nome precisa ter de 2 a ${USER_LIMITS.name} caracteres.`);
    const role = ROLES.find((r) => r === data.role);
    if (!role) throw new PublicError('Papel inválido.');
    return users.saveUser(session, { email: requireEmail(data.email), name, role, active: data.active !== false });
  }),
};
