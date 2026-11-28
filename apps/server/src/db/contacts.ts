import { defineTable, type TableRow } from './table';

/**
 * Aba "contatos" (app Contatos). `tipo`: PESSOA ou EMPRESA. `marcadores`: ids da aba marcadores_contato,
 * separados por vírgula. `empresa_id`: id de outro contato (EMPRESA) da mesma organização. `telefones`: JSON
 * [{label, number}] dos telefones além do principal.
 */
const CONTACT_COLUMNS = [
  'id',
  'org_id',
  'tipo',
  'nome',
  'email',
  'telefone',
  'telefones',
  'instagram',
  'seguidores',
  'empresa_id',
  'cargo',
  'documento',
  'ie',
  'im',
  'site',
  'cep',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cidade',
  'uf',
  'pais',
  'marcadores',
  'notas',
  'foto',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
] as const;
export type ContactColumn = (typeof CONTACT_COLUMNS)[number];
export type ContactRow = TableRow<ContactColumn>;

const TAG_COLUMNS = ['id', 'org_id', 'nome', 'cor'] as const;
export type ContactTagColumn = (typeof TAG_COLUMNS)[number];
export type ContactTagRow = TableRow<ContactTagColumn>;

const contactsTable = defineTable('contatos', CONTACT_COLUMNS);
const tagsTable = defineTable('marcadores_contato', TAG_COLUMNS);

export async function listContactRows(orgId: string): Promise<ContactRow[]> {
  return (await contactsTable().where('org_id', orgId)).filter((row) => row.data.id);
}

export async function findContactById(id: string): Promise<ContactRow | null> {
  return id ? contactsTable().byDocId(id) : null;
}

export async function insertContact(data: Record<ContactColumn, string>): Promise<void> {
  await contactsTable().insert(data);
}

export async function updateContactRow(row: ContactRow, patch: Partial<Record<ContactColumn, string>>): Promise<void> {
  await contactsTable().update(row, patch);
}

export async function deleteContactRows(rows: ContactRow[]): Promise<void> {
  await contactsTable().deleteRows(rows);
}

export async function listContactTagRows(orgId: string): Promise<ContactTagRow[]> {
  return (await tagsTable().where('org_id', orgId)).filter((row) => row.data.id);
}

export async function findContactTagById(id: string): Promise<ContactTagRow | null> {
  return id ? tagsTable().byDocId(id) : null;
}

export async function insertContactTag(data: Record<ContactTagColumn, string>): Promise<void> {
  await tagsTable().insert(data);
}

export async function updateContactTagRow(row: ContactTagRow, patch: Partial<Record<ContactTagColumn, string>>): Promise<void> {
  await tagsTable().update(row, patch);
}

export async function deleteContactTagRows(rows: ContactTagRow[]): Promise<void> {
  await tagsTable().deleteRows(rows);
}
