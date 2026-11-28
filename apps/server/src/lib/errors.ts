/**
 * Erro cuja mensagem pode ser mostrada ao usuário. Qualquer outro erro que escape de uma função exposta
 * vira uma mensagem genérica (ver expose() em api/expose.ts) — detalhes internos não vazam para o front.
 */
export class PublicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublicError';
  }
}
