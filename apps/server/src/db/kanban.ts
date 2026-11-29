import { orgRepository } from './repository';
import type { TableRow } from './table';

/**
 * App Kanban (id `projetos`). A configuração do quadro (colunas, tipos, marcadores e o último número) fica no próprio
 * projeto (`projetos.kanban_*`, JSON). Aqui ficam:
 * - `kanban_itens`: `numero` (chave `<PROJ>-<n>`), `tipo_id`/`status_id` (ids da configuração), `prioridade`
 *   (HIGHEST..LOWEST), `responsavel`/`relator` (e-mails), `marcadores` (JSON de ids), `epico_id` (item de nível EPIC),
 *   `pai_id` (só subtarefas), `pontos`, `prazo` (AAAA-MM-DD), `ordem` (número; mover = média dos vizinhos),
 *   `concluido_em` (entrou numa coluna DONE).
 * - `kanban_comentarios`: `mencoes` (JSON de e-mails), `editado_em`.
 * - `kanban_historico`: `tipo` CREATED | STATUS | ASSIGNEE | FIELD | COMMENT_DELETED, `texto` já pronto para mostrar.
 */
export const kanbanItems = orgRepository('kanban_itens', [
  'id',
  'org_id',
  'projeto_id',
  'numero',
  'tipo_id',
  'status_id',
  'titulo',
  'descricao',
  'prioridade',
  'responsavel',
  'relator',
  'marcadores',
  'epico_id',
  'pai_id',
  'pontos',
  'prazo',
  'ordem',
  'concluido_em',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
] as const);
export type KanbanItemRow = NonNullable<Awaited<ReturnType<typeof kanbanItems.byId>>>;

export const kanbanComments = orgRepository('kanban_comentarios', ['id', 'org_id', 'projeto_id', 'item_id', 'autor', 'texto', 'mencoes', 'criado_em', 'editado_em'] as const);
export type KanbanCommentRow = NonNullable<Awaited<ReturnType<typeof kanbanComments.byId>>>;

export const kanbanHistory = orgRepository('kanban_historico', ['id', 'org_id', 'projeto_id', 'item_id', 'tipo', 'texto', 'autor', 'criado_em'] as const);
export type KanbanHistoryRow = TableRow<'id' | 'org_id' | 'projeto_id' | 'item_id' | 'tipo' | 'texto' | 'autor' | 'criado_em'>;
