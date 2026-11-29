import { orgRepository } from './repository';

/**
 * App Desempenho (pessoas do RH).
 * - `desempenho_ciclos`: `status` DRAFT | GOALS | REVIEW | CLOSED, `pilares` (JSON de nomes).
 * - `desempenho_avaliacoes`: uma por pessoa por ciclo (id = `<ciclo>_<pessoa>`), `metas` (JSON `PerfGoal[]`),
 *   `auto` e `gestor` (JSON `PerfEvaluation`), `gestor_por` (e-mail de quem avaliou).
 * - `desempenho_feedbacks`: `pessoa_id`, `tipo` PRAISE | IMPROVE | CLIENT, `visibilidade` PRIVATE | PUBLIC,
 *   `cliente_nome`/`cliente_empresa` (Client input), `pedido_id`.
 * - `desempenho_pedidos`: `pessoa_id` (quem pede), `convidados` (JSON de ids de ficha), `respondidos` (JSON de ids).
 */
export const perfCycles = orgRepository('desempenho_ciclos', ['id', 'org_id', 'nome', 'inicio', 'fim', 'status', 'pilares', 'criado_por', 'criado_em'] as const);
export type PerfCycleRow = NonNullable<Awaited<ReturnType<typeof perfCycles.byId>>>;

export const perfReviews = orgRepository(
  'desempenho_avaliacoes',
  ['id', 'org_id', 'ciclo_id', 'pessoa_id', 'metas', 'auto', 'gestor', 'gestor_por', 'criado_em', 'atualizado_em'] as const,
);
export type PerfReviewRow = NonNullable<Awaited<ReturnType<typeof perfReviews.byId>>>;

export const perfFeedbacks = orgRepository(
  'desempenho_feedbacks',
  ['id', 'org_id', 'pessoa_id', 'tipo', 'texto', 'autor', 'cliente_nome', 'cliente_empresa', 'visibilidade', 'pedido_id', 'criado_em'] as const,
);
export type PerfFeedbackRow = NonNullable<Awaited<ReturnType<typeof perfFeedbacks.byId>>>;

export const perfRequests = orgRepository('desempenho_pedidos', ['id', 'org_id', 'pessoa_id', 'pedido_por', 'pergunta', 'convidados', 'respondidos', 'criado_em'] as const);
export type PerfRequestRow = NonNullable<Awaited<ReturnType<typeof perfRequests.byId>>>;
