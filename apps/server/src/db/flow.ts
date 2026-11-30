import { defineTable, type TableRow } from './table';
import { orgRepository } from './repository';

/**
 * App Flow (ver packages/shared/src/flow.ts).
 * - `flow_canais`: conexões. `tipo` WHATSAPP_UAZAPI | EMAIL; `servidor` e `token` da uazapi (o token só no
 *   servidor; as regras do Firestore negam tudo ao navegador); `segredo` vai no endereço do webhook. `proximo_envio`
 *   (WhatsApp): o número não manda nada antes disso, somando todos os fluxos dele; `limite_dia` (vazio = o padrão de
 *   `FLOW_CHANNEL_DAILY`), `dia`/`enviados_dia`: quantas mensagens o número mandou hoje (Brasília).
 * - `flow_fluxos`: `etapas` e `ritmo` em JSON; `estado` DRAFT | RUNNING | PAUSED | FINISHED. A fila anda por número:
 *   `fila_pos` é o próximo `ordem` a tentar e `fila_total` quantos já entraram (o id da pessoa é
 *   `<fluxo>_<ordem com 6 dígitos>`, então pegar a próxima é uma leitura só). `proximo_envio`: não envia antes disso
 *   (intervalo). `proximo_seguimento`: o follow-up mais cedo pendente (vazio = nenhum), para não ler as pessoas à toa.
 *   `dia`/`novos_dia`: quantas pessoas novas hoje (Brasília). `falhas`: JSON `[{id, passo}]` dos envios seguidos que
 *   falharam; em `FLOW_LIMITS.failPause` o fluxo pausa e essas pessoas voltam (conta restrita por spam, por exemplo).
 * - `flow_leads`: cada pessoa num fluxo. `estado` QUEUED | ACTIVE | REPLIED | FINISHED | FAILED | OPTED_OUT | REMOVED;
 *   `passo` = mensagens enviadas; `proximo_em` = quando sai a próxima (ou o fim); `wa` = o número como o WhatsApp
 *   devolveu na conferência (casa a resposta do webhook); `historico` JSON (últimos 30); `contato_id` e
 *   `oportunidade_id`: a ligação com Contatos e CRM (`crm` do fluxo, JSON `FlowCrmSettings`).
 * - `flow_bloqueios` (id `<org>_<contato>`): "Não contatar" da org (telefone só dígitos ou e-mail).
 */
export const flowChannels = orgRepository('flow_canais', [
  'id',
  'org_id',
  'tipo',
  'nome',
  'servidor',
  'token',
  'segredo',
  'status',
  'telefone',
  'perfil',
  'verificado_em',
  'webhook',
  'remetente',
  'responder_para',
  'assinatura',
  'layout',
  'cor',
  'logo',
  'rodape',
  'assinatura_img',
  'proximo_envio',
  'limite_dia',
  'dia',
  'enviados_dia',
  'criado_em',
  'criado_por',
] as const);

const FLOW_COLUMNS = [
  'id',
  'org_id',
  'nome',
  'canal_id',
  'estado',
  'aviso',
  'etapas',
  'ritmo',
  'avisar',
  'crm',
  'dono',
  'proximo_envio',
  'proximo_seguimento',
  'fila_pos',
  'fila_total',
  'dia',
  'novos_dia',
  'enviados_dia',
  'falhas',
  'criado_em',
  'atualizado_em',
] as const;
export const flows = orgRepository('flow_fluxos', FLOW_COLUMNS);
const flowsTable = defineTable('flow_fluxos', FLOW_COLUMNS);
/** Fluxos rodando (de todas as orgs), para a Function agendada. */
export const listRunningFlows = async () => (await flowsTable().where('estado', 'RUNNING')).filter((r) => r.data.id);

export const flowLeads = orgRepository('flow_leads', [
  'id',
  'org_id',
  'fluxo_id',
  'canal_id',
  'ordem',
  'nome',
  'telefone',
  'wa',
  'email',
  'empresa',
  'estado',
  'passo',
  'proximo_em',
  'ultimo_envio',
  'respondeu_em',
  'resposta',
  'erro',
  'origem',
  'origem_id',
  'contato_id',
  'oportunidade_id',
  'historico',
  'criado_em',
] as const);

const BLOCK_COLUMNS = ['id', 'org_id', 'contato', 'motivo', 'criado_em'] as const;
export const flowBlocks = defineTable('flow_bloqueios', BLOCK_COLUMNS);

export type FlowChannelRow = NonNullable<Awaited<ReturnType<typeof flowChannels.byId>>>;
export type FlowRow = NonNullable<Awaited<ReturnType<typeof flows.byId>>>;
export type FlowLeadRow = NonNullable<Awaited<ReturnType<typeof flowLeads.byId>>>;
export type FlowBlockRow = TableRow<(typeof BLOCK_COLUMNS)[number]>;
