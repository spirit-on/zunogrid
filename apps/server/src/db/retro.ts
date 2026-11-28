import { orgRepository } from './repository';

/**
 * Retrospectivas (app Retrospectiva). `colunas`: JSON (RetroColumn[]). `fase`: ESCREVER, VOTAR, DISCUTIR ou
 * CONCLUIDA. `opcoes`: JSON `{votesPerPerson, hidden, anonymous}`. `cronometro_fim`: ISO ou vazio.
 */
export const retros = orgRepository('retros', [
  'id',
  'org_id',
  'titulo',
  'colunas',
  'fase',
  'opcoes',
  'cronometro_fim',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);

/** Cartões. `grupo`: id do cartão que encabeça o grupo (mesma coluna) ou vazio. `autor`: e-mail (guardado mesmo se a retro for anônima: é o que dá direito a editar). `votos`: JSON `{email: n}`. */
export const retroCards = orgRepository('retro_cartoes', ['id', 'org_id', 'retro_id', 'coluna_id', 'texto', 'autor', 'votos', 'criado_em', 'grupo'] as const);

/** Ações combinadas. `feita`: SIM ou vazio; `feita_em`: ISO de quando foi marcada. `prazo`: AAAA-MM-DD ou vazio. */
export const retroActions = orgRepository('retro_acoes', [
  'id',
  'org_id',
  'retro_id',
  'cartao_id',
  'texto',
  'responsavel',
  'prazo',
  'feita',
  'criado_em',
  'criado_por',
  'feita_em',
] as const);

export type RetroRow = NonNullable<Awaited<ReturnType<typeof retros.byId>>>;
export type RetroCardRow = NonNullable<Awaited<ReturnType<typeof retroCards.byId>>>;
export type RetroActionRow = NonNullable<Awaited<ReturnType<typeof retroActions.byId>>>;
