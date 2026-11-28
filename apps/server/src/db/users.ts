import type { UserRole } from '@smarthub/shared';
import { defineTable, type TableRow } from './table';

/**
 * Coleção "usuarios" (id do documento = e-mail em minúsculas). Quem pode entrar no Zunogrid: OWNER/ADMIN global
 * cadastra pela tela Usuários (ou o e-mail está em OWNER_EMAILS). A senha fica no Firebase Auth, criada pela
 * própria pessoa no "primeiro acesso". `papel`: OWNER, ADMIN ou vazio (membro). `ativo`: SIM ou NAO.
 */
const USER_COLUMNS = ['email', 'nome', 'ativo', 'papel', 'criado_em', 'criado_por', 'atualizado_em', 'ultimo_login_em', 'senha_definida', 'sessoes_validas_apos'] as const;
export type UserColumn = (typeof USER_COLUMNS)[number];
export type UserRow = TableRow<UserColumn>;

const usersTable = defineTable('usuarios', USER_COLUMNS, (d) => d.email.toLowerCase());

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  return email ? usersTable().byDocId(email.toLowerCase()) : null;
}

export async function insertUser(data: Partial<Record<UserColumn, string>>): Promise<UserRow> {
  return usersTable().insert({ ...data, email: (data.email ?? '').toLowerCase() });
}

export async function updateUser(row: UserRow, patch: Partial<Record<UserColumn, string>>): Promise<void> {
  await usersTable().update(row, { ...patch, atualizado_em: new Date().toISOString() });
}

/** "SIM", "S", "TRUE", "1", "X", "VERDADEIRO" (qualquer caixa) contam como ativo. */
export function isUserActive(row: UserRow): boolean {
  return ['SIM', 'S', 'TRUE', '1', 'X', 'VERDADEIRO'].includes(row.data.ativo.toUpperCase());
}

/** Papel global. Qualquer valor diferente de OWNER/ADMIN (inclusive vazio) é MEMBER. */
export function userRole(row: UserRow): UserRole {
  const value = row.data.papel.trim().toUpperCase();
  return value === 'OWNER' || value === 'ADMIN' ? value : 'MEMBER';
}

export async function listUserRows(): Promise<UserRow[]> {
  return usersTable().all();
}

/** E-mail → nome (para mostrar autores). */
export async function userNames(): Promise<Map<string, string>> {
  return new Map((await listUserRows()).map((u) => [u.data.email.toLowerCase(), u.data.nome] as const));
}
