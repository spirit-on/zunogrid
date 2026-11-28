import { defineTable, type TableRow } from './table';

/** Coleção "codigos_redefinicao" (id = e-mail; só o último código vale). Guarda o HMAC do código, nunca o código. */
const RESET_COLUMNS = ['email', 'codigo_hash', 'criado_em', 'expira_em', 'tentativas', 'usado_em'] as const;
export type ResetCodeColumn = (typeof RESET_COLUMNS)[number];
export type ResetCodeRow = TableRow<ResetCodeColumn>;

const resetTable = defineTable('codigos_redefinicao', RESET_COLUMNS, (d) => d.email);

/** Grava um novo código no lugar do anterior do mesmo e-mail. */
export async function replaceResetCode(data: Record<ResetCodeColumn, string>): Promise<void> {
  await resetTable().insert(data);
}

export async function findResetCode(email: string): Promise<ResetCodeRow | null> {
  return resetTable().byDocId(email);
}

export async function updateResetCode(row: ResetCodeRow, patch: Partial<Record<ResetCodeColumn, string>>): Promise<void> {
  await resetTable().update(row, patch);
}
