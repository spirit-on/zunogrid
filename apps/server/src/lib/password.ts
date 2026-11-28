import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

/**
 * Senhas (o login é nosso; o Firebase Auth só guarda a sessão): scrypt com sal, no formato
 * `scrypt$N$r$p$<sal b64>$<hash b64>`.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;

const scrypt = (password: string, salt: Buffer, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, KEY_LENGTH, options, (err, key) => (err ? reject(err) : resolve(key))));

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(plain, salt, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** Hash fixo para conferir quando não há senha (mesmo tempo de resposta: não revela quem tem conta). */
let dummy: Promise<string> | null = null;

/** Confere a senha. Sem hash gravado (`stored` null), gasta o mesmo tempo e devolve false. */
export async function verifyPassword(plain: string, stored: string | null): Promise<boolean> {
  const target = stored ?? (await (dummy ??= hashPassword(randomBytes(16).toString('hex'))));
  const [kind, n, r, p, salt, hash] = target.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(plain, Buffer.from(salt, 'base64'), { N: Number(n), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected) && stored !== null;
}
