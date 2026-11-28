import { orgRepository } from './repository';
import type { TableRow } from './table';

/**
 * Etapas do funil de cada organização. `tipo`: ADORMECIDO, ABERTA, GANHO ou PERDIDO. `tarefas`: roteiro da etapa em
 * JSON (`[{title, kind, days}]`).
 */
export const crmStages = orgRepository('crm_etapas', ['id', 'org_id', 'nome', 'tipo', 'probabilidade', 'ordem', 'tarefas'] as const);

/**
 * Oportunidades. `receita_centavos`: inteiro. `probabilidade` vazia = a da etapa. `responsaveis` e `marcadores`:
 * listas separadas por vírgula (e-mails; ids de crm_marcadores). `contato_id`/`indicado_por`: ids de contatos.
 */
export const crmDeals = orgRepository('crm_oportunidades', [
  'id',
  'org_id',
  'titulo',
  'prioridade',
  'etapa_id',
  'contato_id',
  'receita_centavos',
  'probabilidade',
  'responsaveis',
  'fechamento_previsto',
  'marcadores',
  'descricao',
  'campanha',
  'meio',
  'origem',
  'indicado_por',
  'motivo_perda',
  'etapa_desde',
  'ganho_em',
  'perdido_em',
  'criado_em',
  'criado_por',
  'atualizado_em',
  'atualizado_por',
] as const);

/** Histórico de cada oportunidade: notas e eventos (mudança de etapa, anexos...). */
export const crmHistory = orgRepository('crm_historico', ['id', 'org_id', 'oportunidade_id', 'tipo', 'texto', 'autor', 'criado_em'] as const);

/**
 * Tarefas das oportunidades. `prazo`: AAAA-MM-DD ou vazio. `etapa_id`: etapa cujo roteiro criou a tarefa (vazio = à
 * mão). `feita_em` vazio = em aberto.
 */
export const crmTasks = orgRepository('crm_tarefas', [
  'id',
  'org_id',
  'oportunidade_id',
  'titulo',
  'tipo',
  'responsavel',
  'prazo',
  'etapa_id',
  'feita_em',
  'feita_por',
  'criado_em',
  'criado_por',
] as const);

export const crmTags = orgRepository('crm_marcadores', ['id', 'org_id', 'nome', 'cor'] as const);

export type CrmStageRow = NonNullable<Awaited<ReturnType<typeof crmStages.byId>>>;
export type CrmDealRow = NonNullable<Awaited<ReturnType<typeof crmDeals.byId>>>;
export type CrmHistoryRow = NonNullable<Awaited<ReturnType<typeof crmHistory.byId>>>;
export type CrmTagRow = NonNullable<Awaited<ReturnType<typeof crmTags.byId>>>;
export type CrmTaskRow = NonNullable<Awaited<ReturnType<typeof crmTasks.byId>>>;
export type { TableRow };
