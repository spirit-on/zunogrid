import { orgRepository } from './repository';

/**
 * Anexos. O arquivo fica no Cloud Storage (`arquivo` = caminho, ver storage/); aqui fica o registro. `dono` + `registro_id` dizem
 * a que o anexo pertence (ex.: crm + id da oportunidade).
 */
export const attachmentsTable = orgRepository('anexos', [
  'id',
  'org_id',
  'dono',
  'registro_id',
  'nome',
  'tipo_mime',
  'tamanho',
  'arquivo',
  'enviado_por',
  'enviado_em',
] as const);

export type AttachmentRow = NonNullable<Awaited<ReturnType<typeof attachmentsTable.byId>>>;
