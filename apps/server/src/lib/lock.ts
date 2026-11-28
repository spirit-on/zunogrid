import { randomUUID } from 'node:crypto';
import { clearCache, platform } from '../platform/context';
import { PublicError } from './errors';

const TTL_MS = 30_000;
const WAIT_MS = 20_000;

/**
 * Executa fn com uma trava (aluguel num documento, adquirido por transação): gravações concorrentes não se apagam.
 * Dentro da trava, as leituras são frescas (o cache da chamada é limpo). `key` separa travas independentes; o
 * padrão é uma trava só (como o LockService do Apps Script).
 */
export async function withScriptLock<T>(fn: () => Promise<T> | T, key = 'global'): Promise<T> {
  const { store } = platform();
  const holder = randomUUID();
  const deadline = Date.now() + WAIT_MS;
  let delay = 40;
  while (!(await store.tryLock(key, holder, TTL_MS))) {
    if (Date.now() > deadline) throw new PublicError('O servidor está ocupado. Tente de novo em instantes.');
    await new Promise((r) => setTimeout(r, delay + Math.random() * delay));
    delay = Math.min(delay * 2, 500);
  }
  clearCache();
  try {
    return await fn();
  } finally {
    clearCache();
    await store.unlock(key, holder);
  }
}
