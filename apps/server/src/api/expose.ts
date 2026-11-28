import { PublicError } from '../lib/errors';

const GENERIC_ERROR = 'Algo deu errado no servidor. Tente novamente em instantes.';

/**
 * Embrulha uma função chamada pelo front:
 * - PublicError → a mensagem chega ao usuário;
 * - qualquer outro erro → vai para o log e o front recebe uma mensagem genérica.
 *
 * Lembrete: qualquer visitante pode chamar a Function `api` com qualquer nome. Nunca exponha uma função sem validar
 * as entradas e checar a sessão quando for o caso.
 */
export function expose<A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R> | R): (...args: A) => Promise<R> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (error instanceof PublicError) throw new PublicError(error.message);
      console.error(`[${name}]`, error);
      throw new PublicError(GENERIC_ERROR);
    }
  };
}
