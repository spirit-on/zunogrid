import { platform } from '../platform/context';

/**
 * Contadores e marcadores temporários (limites de envio) numa coleção do Firestore. Não é atômico: chame dentro de
 * withScriptLock se importar.
 */
const COLLECTION = '_temporarios';
const docId = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 300);

export async function cacheGet(key: string): Promise<string | null> {
  const doc = await platform().store.get(COLLECTION, docId(key));
  if (!doc || Number(doc.data.expira) < Date.now()) return null;
  return doc.data.valor ?? null;
}

export async function cachePut(key: string, value: string, ttlSeconds: number): Promise<void> {
  await platform().store.set(COLLECTION, docId(key), { valor: value, expira: String(Date.now() + ttlSeconds * 1000) });
}

export async function cacheRemove(key: string): Promise<void> {
  await platform().store.remove(COLLECTION, [docId(key)]);
}

/** Soma `delta` (padrão 1) e devolve o novo valor (o prazo conta do primeiro incremento). */
export async function cacheIncrement(key: string, ttlSeconds: number, delta = 1): Promise<number> {
  const doc = await platform().store.get(COLLECTION, docId(key));
  const alive = doc && Number(doc.data.expira) >= Date.now();
  // Devolver (delta < 0) numa janela vencida não abre janela nova, e o contador nunca fica negativo.
  if (delta < 0 && !alive) return 0;
  const next = Math.max(0, (alive ? Number(doc.data.valor) || 0 : 0) + delta);
  await platform().store.set(COLLECTION, docId(key), { valor: String(next), expira: alive ? doc.data.expira! : String(Date.now() + ttlSeconds * 1000) });
  return next;
}
