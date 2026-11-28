import { randomBytes } from 'node:crypto';
import { platform } from '../platform/context';

/**
 * Segredo do servidor (HMAC dos códigos de redefinição). Gerado na primeira vez e guardado em `_config/auth`
 * (coleção que as regras do Firestore não deixam ninguém ler). Trocá-lo invalida códigos pendentes.
 */
export async function getAuthSecret(): Promise<string> {
  const { store } = platform();
  const doc = await store.get('_config', 'auth');
  if (doc?.data.segredo) return doc.data.segredo;
  const secret = randomBytes(32).toString('hex');
  await store.set('_config', 'auth', { segredo: secret });
  return secret;
}
