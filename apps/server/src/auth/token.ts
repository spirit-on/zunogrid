/** O que interessa do token do Firebase Auth que chega na Function. */
export interface IdTokenClaims {
  email?: string;
  email_verified?: boolean;
  firebase?: { sign_in_provider?: string };
}

/**
 * E-mail de quem chama, ou null. Só vale e-mail verificado vindo do **nosso** login (custom token de
 * `signInWithPassword`): um login feito direto no Firebase (senha antiga, conta criada por fora) não identifica.
 */
export function identityOf(token: IdTokenClaims | undefined): string | null {
  if (!token?.email || token.email_verified !== true) return null;
  return token.firebase?.sign_in_provider === 'custom' ? token.email : null;
}
