import { defineTable, type TableRow } from './table';

/** Coleção "organizacoes". Mesmo formato de projetos: chave única no Zunogrid e logo como data URL. */
const ORG_COLUMNS = [
  'id',
  'chave',
  'nome',
  'logo',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
  // Modelo antigo (sem `apps_modelo`): ids de apps desligados, separados por vírgula (vazio = todos ligados).
  'apps_desligados',
  // '2' = modelo novo: a org guarda os instalados (`apps_instalados`) e app novo nasce desinstalado.
  'apps_modelo',
  'apps_instalados',
  // Remoções pendentes: JSON { app: ISO de quando os dados serão apagados }.
  'apps_remocao',
  // Excluída (ISO): some para todos na hora; a limpeza (orgs/purge.ts) apaga tudo dela e, por fim, o próprio documento.
  'excluida_em',
  'excluida_por',
] as const;
export type OrgColumn = (typeof ORG_COLUMNS)[number];
export type OrgRow = TableRow<OrgColumn>;

/**
 * Coleção "membros_organizacao": uma linha por pessoa por organização. `papel` (padrão): ADMIN, EDITOR ou LEITOR
 * (vazio = EDITOR, vínculos antigos). `apps`: JSON com as exceções por app (`{"crm":"LEITOR"}`). E-mail em minúsculas.
 */
const MEMBER_COLUMNS = ['org_id', 'email', 'papel', 'apps', 'perfil_id', 'adicionado_em', 'adicionado_por'] as const;
export type MemberColumn = (typeof MEMBER_COLUMNS)[number];
export type MemberRow = TableRow<MemberColumn>;

const orgsTable = defineTable('organizacoes', ORG_COLUMNS);
// Id do documento: org + e-mail (uma pessoa por organização).
const membersTable = defineTable('membros_organizacao', MEMBER_COLUMNS, (d) => `${d.org_id}_${d.email.toLowerCase()}`);

export async function listOrgRows(): Promise<OrgRow[]> {
  return orgsTable().all();
}

export async function findOrgById(id: string): Promise<OrgRow | null> {
  return id ? orgsTable().byDocId(id) : null;
}

export async function findOrgByKey(key: string): Promise<OrgRow | null> {
  return orgsTable().find((o) => o.chave.toUpperCase() === key.toUpperCase());
}

export async function insertOrg(data: Record<OrgColumn, string>): Promise<void> {
  await orgsTable().insert(data);
}

export async function updateOrgRow(row: OrgRow, patch: Partial<Record<OrgColumn, string>>): Promise<void> {
  await orgsTable().update(row, patch);
}

/** Membros de uma organização. */
export async function listOrgMembers(orgId: string): Promise<MemberRow[]> {
  return (await membersTable().where('org_id', orgId)).filter((row) => row.data.email);
}

/** Organizações de que a pessoa é membro. */
export async function listMembershipsOf(email: string): Promise<MemberRow[]> {
  return membersTable().where('email', email.toLowerCase());
}

export async function findMember(orgId: string, email: string): Promise<MemberRow | null> {
  return orgId && email ? membersTable().byDocId(`${orgId}_${email.toLowerCase()}`) : null;
}

export async function insertMember(data: Record<MemberColumn, string>): Promise<void> {
  await membersTable().insert({ ...data, email: data.email.toLowerCase() });
}

export async function updateMemberRow(row: MemberRow, patch: Partial<Record<MemberColumn, string>>): Promise<void> {
  await membersTable().update(row, patch);
}

export async function deleteMemberRows(rows: MemberRow[]): Promise<void> {
  await membersTable().deleteRows(rows);
}
