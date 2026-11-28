import { randomUUID } from 'node:crypto';
import { clearCache, heldLocks, lockScope, platform } from '../platform/context';
import { PublicError } from './errors';

const TTL_MS = 30_000;
const WAIT_MS = 20_000;

/**
 * Executa fn com uma trava (aluguel num documento, adquirido por transação): gravações concorrentes não se apagam.
 * Dentro da trava, as leituras são frescas (o cache da chamada é limpo). `key` separa travas independentes.
 *
 * Sem `key`, a trava é a da organização da chamada (`org.<id>`, marcada ao conferir o acesso: orgs/access e o
 * formulário público), já que os dados de uma org não se misturam com os de outra. Sem org conhecida (ou com mais de
 * uma), é a global. Por isso a trava padrão só serve para dados *da* org; o que é de todas (usuários, chaves de
 * organização) usa uma chave explícita.
 */
export async function withScriptLock<T>(fn: () => Promise<T> | T, key?: string): Promise<T> {
  const scope = lockScope();
  key ??= scope ? `org.${scope}` : 'global';
  const held = heldLocks();
  if (held.has(key)) return await fn(); // a chamada já tem esta trava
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
  held.add(key);
  try {
    return await fn();
  } finally {
    held.delete(key);
    clearCache();
    await store.unlock(key, holder);
  }
}
