import { defineTable, type TableRow } from './table';

/**
 * Senhas (id = e-mail em minúsculas; `hash` no formato de lib/password). Separada de `usuarios` para a listagem de
 * usuários nunca carregar hash.
 */
const CREDENTIAL_COLUMNS = ['email', 'hash', 'atualizado_em'] as const;
export type CredentialColumn = (typeof CREDENTIAL_COLUMNS)[number];
export type CredentialRow = TableRow<CredentialColumn>;
export const credentialsTable = defineTable('credenciais', CREDENTIAL_COLUMNS, (d) => d.email);

export const findCredential = async (email: string) => await credentialsTable().byDocId(email.toLowerCase());

export async function saveCredential(email: string, hash: string): Promise<void> {
  const id = email.toLowerCase();
  const data = { email: id, hash, atualizado_em: new Date().toISOString() };
  const existing = await credentialsTable().byDocId(id);
  if (existing) await credentialsTable().update(existing, data);
  else await credentialsTable().insert(data);
}
