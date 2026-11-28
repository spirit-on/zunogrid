import { findCredential, findUserByEmail, isUserActive, loginLocksTable, type LoginLockRow } from '../db';
import { cacheGet, cacheIncrement } from '../lib/cache';
import { PublicError } from '../lib/errors';
import { networkOf } from '../lib/ip';
import { withScriptLock } from '../lib/lock';
import { verifyPassword } from '../lib/password';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { callerIp, platform } from '../platform/context';

/**
 * Login por e-mail e senha (a senha é nossa, em `credenciais`; o Firebase Auth só recebe um custom token). Bloqueio
 * escalonado por conta e limite por rede:
 *
 * - 5º erro seguido → 1 min; cada erro depois que um bloqueio vence sobe um degrau (3, 6, 9, 12 min); o erro seguinte
 *   ao de 12 min → **total** (só sai redefinindo a senha ou por quem administra, em Usuários).
 * - Durante o bloqueio a senha não é conferida e a tentativa não conta.
 * - Zera com login certo, redefinição, "Destravar" ou 24 h sem erro (as 24 h não tiram o total).
 * - Rede (/24, /48 no IPv6): 30 erros em 10 min → 10 min sem login daquela rede.
 * - E-mail sem conta, inativo ou sem senha segue o mesmo caminho (mesma resposta e mesmo tempo).
 */
const STEPS_MIN = [1, 3, 6, 9, 12];
const ERRORS_BEFORE_LOCK = 5;
const RESET_AFTER_MS = 24 * 3_600_000;
const NETWORK_ERRORS = 30;
const NETWORK_WINDOW_S = 600;

export const WRONG_LOGIN = 'E-mail ou senha incorretos.';
const TOTAL_LOCK = 'Conta bloqueada. Redefina sua senha pelo "Esqueci a senha".';
const NETWORK_LOCK = 'Muitas tentativas desta rede. Tente de novo em alguns minutos.';
const lockedFor = (until: number) => `Conta bloqueada. Tente de novo em ${Math.max(1, Math.ceil((until - Date.now()) / 60_000))} min.`;

export interface LoginLock {
  /** ISO do fim do bloqueio com prazo; null no total. */
  until: string | null;
  total: boolean;
}

/** Bloqueio vigente da linha (null = pode tentar). */
function activeLock(row: LoginLockRow | null): LoginLock | null {
  if (!row) return null;
  if (row.data.total === 'SIM') return { until: null, total: true };
  return row.data.ate && Date.parse(row.data.ate) > Date.now() ? { until: row.data.ate, total: false } : null;
}

const lockMessage = (lock: LoginLock) => (lock.total ? TOTAL_LOCK : lockedFor(Date.parse(lock.until!)));
const lockKey = (email: string) => `login.${email}`;

export async function lockOf(email: string): Promise<LoginLock | null> {
  return activeLock(await loginLocksTable().byDocId(email.toLowerCase()));
}

/** Bloqueios vigentes de todos (para a tela Usuários, numa consulta só). */
export async function activeLocks(): Promise<Map<string, LoginLock>> {
  const out = new Map<string, LoginLock>();
  for (const row of await loginLocksTable().all()) {
    const lock = activeLock(row);
    if (lock) out.set(row.data.email, lock);
  }
  return out;
}

/** Zera a escala (login certo, redefinição, "Destravar"). */
export async function clearLock(email: string): Promise<void> {
  const id = email.toLowerCase();
  await withScriptLock(async () => {
    const row = await loginLocksTable().byDocId(id);
    if (row) await loginLocksTable().deleteRows([row]);
  }, lockKey(id));
}

/** Registra um erro. Devolve o bloqueio que começou agora (se começou) e se virou total agora. */
async function recordFailure(email: string): Promise<{ lock: LoginLock | null; becameTotal: boolean }> {
  return await withScriptLock(async () => {
    const table = loginLocksTable();
    const row = await table.byDocId(email);
    const current = activeLock(row);
    if (current) return { lock: current, becameTotal: false }; // chegou junto com outra tentativa: não conta
    let errors = row ? Number(row.data.erros) || 0 : 0;
    let step = row && row.data.degrau !== '' ? Number(row.data.degrau) : -1;
    if (row && Date.now() - Date.parse(row.data.ultimo_erro) > RESET_AFTER_MS) {
      errors = 0;
      step = -1;
    }
    errors += 1;
    let until = '';
    let total = '';
    if (step === -1 && errors >= ERRORS_BEFORE_LOCK) step = 0;
    else if (step >= 0) step += 1;
    if (step >= STEPS_MIN.length) total = 'SIM';
    else if (step >= 0) until = new Date(Date.now() + STEPS_MIN[step]! * 60_000).toISOString();
    const data = { email, erros: String(errors), degrau: String(step), ate: until, total, ultimo_erro: new Date().toISOString() };
    if (row) await table.update(row, data);
    else await table.insert(data);
    const lock = total ? { until: null, total: true } : until ? { until, total: false } : null;
    return { lock, becameTotal: !!total };
  }, lockKey(email));
}

async function sendTotalLockEmail(email: string): Promise<void> {
  const user = await findUserByEmail(email);
  if (!user || !isUserActive(user)) return;
  const url = `${appUrl()}/#/esqueci-senha`;
  const greeting = user.data.nome ? `Olá, ${user.data.nome.split(' ')[0]}!` : 'Olá!';
  const body = 'Por causa de muitas tentativas de login com senha errada, sua conta do Zunogrid foi bloqueada.';
  const next = 'Para voltar a entrar, redefina sua senha. Se não foi você, redefinir a senha também protege a conta.';
  try {
    await sendEmail({
      to: email,
      subject: 'Sua conta do Zunogrid foi bloqueada',
      text: [greeting, '', body, '', next, '', url].join('\n'),
      html: emailHtml({ title: 'Conta bloqueada', paragraphs: [greeting, body, next], action: { label: 'Redefinir senha', url } }),
    });
  } catch (error) {
    console.error('[signInWithPassword] falha ao avisar o bloqueio total', error);
  }
}

/** Confere e-mail e senha e devolve o custom token do Firebase Auth. */
export async function signInWithPassword(rawEmail: string, password: string): Promise<{ customToken: string }> {
  const email = rawEmail.trim().toLowerCase();
  const network = `login-rede:${networkOf(callerIp())}`;
  if (Number(await cacheGet(network)) >= NETWORK_ERRORS) throw new PublicError(NETWORK_LOCK);

  const [lockRow, user, credential] = await Promise.all([loginLocksTable().byDocId(email), findUserByEmail(email), findCredential(email)]);
  const lock = activeLock(lockRow);
  if (lock) throw new PublicError(lockMessage(lock));

  const usable = user && isUserActive(user) ? (credential?.data.hash ?? null) : null;
  if (!(await verifyPassword(password, usable))) {
    await withScriptLock(async () => await cacheIncrement(network, NETWORK_WINDOW_S), 'login-rede');
    const { lock: started, becameTotal } = await recordFailure(email);
    if (becameTotal) await sendTotalLockEmail(email);
    throw new PublicError(started ? lockMessage(started) : WRONG_LOGIN);
  }

  if (lockRow) await clearLock(email);
  const { auth } = platform();
  const account = (await auth.getUserByEmail(email)) ?? (await auth.createUser(email, user!.data.nome));
  return { customToken: await auth.createCustomToken(account.uid) };
}
