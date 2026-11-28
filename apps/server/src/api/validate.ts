import { PublicError } from '../lib/errors';

/** Entradas vindas do front são `unknown` até prova em contrário. */
export function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PublicError('Requisição inválida.');
  return value as Record<string, unknown>;
}

export function requireEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new PublicError('Informe um e-mail válido.');
  }
  return email;
}

export function requireString(value: unknown, message: string, maxLength: number): string {
  if (typeof value !== 'string' || !value || value.length > maxLength) throw new PublicError(message);
  return value;
}
