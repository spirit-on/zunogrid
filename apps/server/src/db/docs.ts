import { orgRepository } from './repository';

/**
 * App Documentos. `docs_itens`: a árvore (`tipo` DOC; `pai_id` vazio = raiz; `privado` SIM = só quem criou vê).
 * `docs_conteudo` (id = id do item): `estado` = Yjs compactado em base64, `seq` = última atualização incluída nele,
 * `ultimo` = último número dado. `docs_atualizacoes` (id `<item>_<seq com 9 dígitos>`): atualizações soltas.
 */
export const docItems = orgRepository('docs_itens', [
  'id',
  'org_id',
  'tipo',
  'pai_id',
  'ordem',
  'titulo',
  'icone',
  'privado',
  'criado_por',
  'criado_em',
  'editado_por',
  'editado_em',
] as const);

export const docContents = orgRepository('docs_conteudo', ['id', 'org_id', 'estado', 'seq', 'ultimo'] as const);

export const docUpdates = orgRepository('docs_atualizacoes', ['id', 'org_id', 'item_id', 'seq', 'dados', 'autor', 'criado_em'] as const);

export type DocItemRow = NonNullable<Awaited<ReturnType<typeof docItems.byId>>>;
export type DocContentRow = NonNullable<Awaited<ReturnType<typeof docContents.byId>>>;
export type DocUpdateRow = NonNullable<Awaited<ReturnType<typeof docUpdates.byId>>>;
