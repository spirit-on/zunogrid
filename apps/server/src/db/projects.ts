import { defineTable, type TableRow } from './table';

/**
 * Coleção "projetos". `org_id` liga o projeto à organização; a chave é única dentro dela.
 * `logo` guarda um data URL pequeno (o front reduz a imagem antes de enviar).
 */
const PROJECT_COLUMNS = [
  'id',
  'org_id',
  'chave',
  'nome',
  'logo',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
  // Kanban: configuração do quadro (JSON) e o último número de item.
  'kanban_colunas',
  'kanban_tipos',
  'kanban_marcadores',
  'kanban_seq',
] as const;
export type ProjectColumn = (typeof PROJECT_COLUMNS)[number];
export type ProjectRow = TableRow<ProjectColumn>;

const projectsTable = defineTable('projetos', PROJECT_COLUMNS);

export async function listProjectRows(orgId: string): Promise<ProjectRow[]> {
  return projectsTable().where('org_id', orgId);
}

export async function findProjectById(id: string): Promise<ProjectRow | null> {
  return id ? projectsTable().byDocId(id) : null;
}

export async function findProjectByKey(orgId: string, key: string): Promise<ProjectRow | null> {
  return (await listProjectRows(orgId)).find((p) => p.data.chave.toUpperCase() === key.toUpperCase()) ?? null;
}

export async function insertProject(data: Record<ProjectColumn, string>): Promise<void> {
  await projectsTable().insert(data);
}

export async function updateProjectRow(row: ProjectRow, patch: Partial<Record<ProjectColumn, string>>): Promise<void> {
  await projectsTable().update(row, patch);
}
