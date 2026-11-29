import { orgRepository } from './repository';

/**
 * App OKRs. Números em texto decimal (`inicial`, `meta`, `atual`, `valor`).
 * - `okr_ciclos`: `inicio`/`fim` AAAA-MM-DD.
 * - `okr_objetivos`: `nivel` COMPANY | TEAM | PERSONAL, `time` (texto), `dono` (e-mail), `pai_id` (objetivo ao qual se
 *   alinha), `iniciativas` (JSON `[{id, title, done}]`).
 * - `okr_krs`: `tipo` NUMBER | PERCENT | CURRENCY | MILESTONE, `confianca` ON_TRACK | AT_RISK | OFF_TRACK, `ordem`.
 * - `okr_checkins`: um por atualização de KR (o KR guarda o último valor e a última confiança).
 */
export const okrCycles = orgRepository('okr_ciclos', ['id', 'org_id', 'nome', 'inicio', 'fim', 'criado_em', 'criado_por'] as const);

export const okrObjectives = orgRepository('okr_objetivos', [
  'id',
  'org_id',
  'ciclo_id',
  'titulo',
  'descricao',
  'nivel',
  'time',
  'dono',
  'pai_id',
  'iniciativas',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);
export type OkrObjectiveRow = NonNullable<Awaited<ReturnType<typeof okrObjectives.byId>>>;

export const okrKeyResults = orgRepository('okr_krs', [
  'id',
  'org_id',
  'objetivo_id',
  'titulo',
  'tipo',
  'inicial',
  'meta',
  'atual',
  'unidade',
  'dono',
  'confianca',
  'ordem',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);
export type OkrKeyResultRow = NonNullable<Awaited<ReturnType<typeof okrKeyResults.byId>>>;

export const okrCheckIns = orgRepository('okr_checkins', ['id', 'org_id', 'kr_id', 'objetivo_id', 'valor', 'confianca', 'nota', 'autor', 'criado_em'] as const);
