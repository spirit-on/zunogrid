import { AsyncLocalStorage } from 'node:async_hooks';
import type { Platform, StoredDoc } from './types';

/**
 * Contexto de uma chamada: a plataforma, quem chamou (do token do Firebase Auth, já verificado) e um cache de
 * leituras que vale só durante a chamada (os serviços releem as mesmas coleções várias vezes; no Firestore cada
 * leitura custa). Gravar numa coleção limpa o cache dela; entrar numa trava limpa tudo (dentro dela, lê fresco).
 */
export interface CallContext {
  platform: Platform;
  /** E-mail verificado de quem chamou, ou null (chamada anônima: formulário público). */
  email: string | null;
  /** `auth_time` do token (segundos), quando a chamada veio do Firebase Auth. */
  authTime?: number;
  cache: Map<string, Promise<StoredDoc[]>>;
}

const storage = new AsyncLocalStorage<CallContext>();

let fallback: Platform | null = null;

/** Plataforma padrão (fora de uma chamada: scripts e testes que não passam por `runCall`). */
export function setPlatform(platform: Platform) {
  fallback = platform;
}

export function runCall<T>(platform: Platform, email: string | null, fn: () => Promise<T>, authTime?: number): Promise<T> {
  return storage.run({ platform, email: email ? email.toLowerCase() : null, authTime, cache: new Map() }, fn);
}

export function context(): CallContext {
  const ctx = storage.getStore();
  if (ctx) return ctx;
  if (!fallback) throw new Error('Plataforma não configurada.');
  return { platform: fallback, email: null, cache: new Map() };
}

export const platform = () => context().platform;
export const callerEmail = () => context().email;
export const callerAuthTime = () => context().authTime;

export function clearCache(collection?: string) {
  const { cache } = context();
  if (!collection) return cache.clear();
  for (const key of [...cache.keys()]) if (key === collection || key.startsWith(`${collection}|`)) cache.delete(key);
}
