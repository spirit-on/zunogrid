/**
 * Bloqueio de login no servidor falso do `pnpm dev`, com a mesma escala do servidor (auth/login.ts): 5 erros → 1 min,
 * depois 3, 6, 9, 12 min e total. Estado no localStorage.
 */
const KEY = 'smarthub.mock.login-locks';
const STEPS_MIN = [1, 3, 6, 9, 12];
type Lock = { errors: number; step: number; until: number; total: boolean; last: number };
export type MockLock = { until: string | null; total: boolean } | null;

const load = (): Record<string, Lock> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Lock>;
  } catch {
    return {};
  }
};
const store = (locks: Record<string, Lock>) => localStorage.setItem(KEY, JSON.stringify(locks));

function active(l: Lock | undefined): MockLock {
  if (!l) return null;
  if (l.total) return { until: null, total: true };
  return l.until > Date.now() ? { until: new Date(l.until).toISOString(), total: false } : null;
}
const message = (l: NonNullable<MockLock>) =>
  l.total ? 'Conta bloqueada. Redefina sua senha pelo "Esqueci a senha".' : `Conta bloqueada. Tente de novo em ${Math.max(1, Math.ceil((Date.parse(l.until!) - Date.now()) / 60_000))} min.`;

export const mockLockOf = (email: string): MockLock => active(load()[email.trim().toLowerCase()]);

export function mockUnlock(email: string) {
  const locks = load();
  delete locks[email.trim().toLowerCase()];
  store(locks);
}

/** Confere a senha com a escala; lança a mensagem do servidor. */
export function mockCheckPassword(rawEmail: string, ok: boolean) {
  const email = rawEmail.trim().toLowerCase();
  const locks = load();
  const current = active(locks[email]);
  if (current) throw new Error(message(current));
  if (ok) return mockUnlock(email);
  let l = locks[email] ?? { errors: 0, step: -1, until: 0, total: false, last: 0 };
  if (Date.now() - l.last > 24 * 3_600_000) l = { errors: 0, step: -1, until: 0, total: false, last: 0 };
  l.errors += 1;
  l.last = Date.now();
  if (l.step === -1 && l.errors >= 5) l.step = 0;
  else if (l.step >= 0) l.step += 1;
  if (l.step >= STEPS_MIN.length) l.total = true;
  else if (l.step >= 0) l.until = Date.now() + STEPS_MIN[l.step]! * 60_000;
  locks[email] = l;
  store(locks);
  const started = active(l);
  throw new Error(started ? message(started) : 'E-mail ou senha incorretos.');
}
