import { orgRepository } from './repository';

/**
 * App RH.
 * - `rh_pessoas`: `email` (login no Zunogrid, opcional; liga "eu" e o gestor que aprova), `gestor_id` (outra pessoa),
 *   `admissao` (AAAA-MM-DD), `aniversario` (MM-DD, sem ano), `contrato` (CLT | PJ | ESTAGIO | TEMPORARIO | OUTRO), `ativo`
 *   SIM/NAO, `desligamento` (AAAA-MM-DD), `departamento_id`/`filial_id` (itens de `rh_catalogo`), `perfil` (JSON
 *   `HrProfessional`: a pessoa edita), `pessoal` (JSON `HrPersonal`: só a pessoa e o Administrador veem), `alocacoes`
 *   (JSON `HrAllocation[]`, projetos do Kanban).
 * - `rh_catalogo`: `tipo` DEPARTMENT | BRANCH | SKILL, `nome`, `detalhe`, `pai_id` (departamento), `lider_id` (ficha).
 * - `rh_ausencias`: `pessoa_id`, `tipo` (FERIAS | FOLGA | ATESTADO | LICENCA | OUTRO), `inicio`/`fim` (inclusive),
 *   `ano_inicio`/`ano_fim` (a busca é por ano, e o Firestore só filtra por igualdade: busca as que começam e as que
 *   terminam no ano), `status` PENDENTE | APROVADA | RECUSADA | CANCELADA.
 */
export const hrPeople = orgRepository('rh_pessoas', [
  'id',
  'org_id',
  'nome',
  'email',
  'cargo',
  'area',
  'departamento_id',
  'filial_id',
  'gestor_id',
  'admissao',
  'aniversario',
  'telefone',
  'local',
  'contrato',
  'ativo',
  'desligamento',
  'perfil',
  'pessoal',
  'alocacoes',
  'criado_em',
  'atualizado_em',
] as const);
export type HrPersonRow = NonNullable<Awaited<ReturnType<typeof hrPeople.byId>>>;

export const hrAbsences = orgRepository('rh_ausencias', [
  'id',
  'org_id',
  'pessoa_id',
  'tipo',
  'inicio',
  'fim',
  'ano_inicio',
  'ano_fim',
  'status',
  'nota',
  'nota_decisao',
  'pedido_por',
  'decidido_por',
  'criado_em',
  'decidido_em',
] as const);
export type HrAbsenceRow = NonNullable<Awaited<ReturnType<typeof hrAbsences.byId>>>;

export const hrCatalog = orgRepository('rh_catalogo', ['id', 'org_id', 'tipo', 'nome', 'detalhe', 'pai_id', 'lider_id', 'criado_em'] as const);
export type HrCatalogRow = NonNullable<Awaited<ReturnType<typeof hrCatalog.byId>>>;
