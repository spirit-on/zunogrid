/**
 * App CRM: oportunidades (deals) num funil de etapas por organização.
 * No código, "deal"; na tela, "oportunidade".
 */
import type { AttachmentInfo } from './attachments';
import type { DealFormLink } from './forms';
import type { TagColor } from './contacts';

/**
 * Tipo da etapa:
 * - SLEEPING: adormecidos — cadastrados, mas sem abordagem agora (fora do total do funil);
 * - OPEN: etapas de venda em andamento;
 * - WON / LOST: fim do funil (uma de cada, sempre no fim; dá para renomear, não para excluir).
 */
export type CrmStageKind = 'SLEEPING' | 'OPEN' | 'WON' | 'LOST';

export interface CrmStage {
  id: string;
  name: string;
  kind: CrmStageKind;
  /** Probabilidade padrão (0–100) das oportunidades nesta etapa. */
  probability: number;
  /** Roteiro: tarefas que a oportunidade ganha ao entrar na etapa. */
  tasks: StageTaskTemplate[];
}

/* ----------------------------------------------------------------- Tarefas */

export type DealTaskKind = 'TODO' | 'CALL' | 'WHATSAPP' | 'EMAIL' | 'MEETING';

export const DEAL_TASK_KINDS: readonly { value: DealTaskKind; label: string }[] = [
  { value: 'TODO', label: 'Tarefa' },
  { value: 'CALL', label: 'Ligação' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'MEETING', label: 'Reunião' },
];

/** Tarefa-modelo de uma etapa. `days`: prazo em dias a partir da entrada na etapa (0 = no mesmo dia). */
export interface StageTaskTemplate {
  title: string;
  kind: DealTaskKind;
  days: number;
}

export interface DealTaskInput {
  title: string;
  kind: DealTaskKind;
  /** E-mail do responsável; null = sem responsável. */
  assignee: string | null;
  /** AAAA-MM-DD ou ''. */
  due: string;
}

export interface DealTask extends DealTaskInput {
  id: string;
  dealId: string;
  assigneeName: string | null;
  /** Etapa cujo roteiro criou a tarefa (null = criada à mão). */
  stageId: string | null;
  /** ISO de quando foi concluída, ou ''. */
  doneAt: string;
  doneBy: string;
  createdAt: string;
  createdBy: string;
}

/** Tarefa na lista "Tarefas" do CRM (de todas as oportunidades). */
export interface CrmTaskItem extends DealTask {
  dealTitle: string;
  dealStageId: string;
}

/** Para salvar a configuração do funil (ordem = ordem do array). `id` null = etapa nova. */
export interface CrmStageInput {
  id: string | null;
  name: string;
  kind: CrmStageKind;
  probability: number;
  tasks: StageTaskTemplate[];
}

/** Funil que toda organização ganha ao abrir o CRM pela primeira vez. */
export const DEFAULT_CRM_STAGES: readonly Omit<CrmStageInput, 'id' | 'tasks'>[] = [
  { name: 'Adormecidos', kind: 'SLEEPING', probability: 0 },
  { name: 'Leads', kind: 'OPEN', probability: 5 },
  { name: 'Primeiro contato', kind: 'OPEN', probability: 10 },
  { name: 'Follow-up', kind: 'OPEN', probability: 20 },
  { name: 'Reunião marcada', kind: 'OPEN', probability: 40 },
  { name: 'Proposta enviada', kind: 'OPEN', probability: 60 },
  { name: 'Negociação', kind: 'OPEN', probability: 80 },
  { name: 'Ganho', kind: 'WON', probability: 100 },
  { name: 'Perdido', kind: 'LOST', probability: 0 },
];

export const LOST_REASONS = [
  'Preço',
  'Sem interesse',
  'Escolheu um concorrente',
  'Sem resposta',
  'Sem orçamento agora',
  'Momento errado',
  'Outro',
] as const;

/** Sugestões do campo "Meio" (a pessoa pode digitar outro). */
export const CRM_MEDIUMS = ['Instagram', 'WhatsApp', 'Indicação', 'Site', 'Google', 'Evento', 'Ligação', 'E-mail', 'LinkedIn'] as const;

/** Prioridade em estrelas: 0 (nenhuma) a 3. */
export const DEAL_MAX_PRIORITY = 3;

export interface DealInput {
  title: string;
  /** 0 a DEAL_MAX_PRIORITY. */
  priority: number;
  stageId: string;
  /** Contato (pessoa ou empresa) do app Contatos; null = ainda sem contato. */
  contactId: string | null;
  /** Receita esperada em centavos (inteiro), para não perder precisão. null = não informada. */
  expectedRevenue: number | null;
  /** 0–100; null = automática (a da etapa). */
  probability: number | null;
  /** E-mails de membros da organização. */
  owners: string[];
  /** AAAA-MM-DD ou ''. */
  expectedClose: string;
  /** Nomes dos marcadores; o servidor reaproveita ou cria. */
  tags: string[];
  description: string;
  /* Marketing */
  campaign: string;
  medium: string;
  source: string;
  /** Contato que indicou. */
  referredById: string | null;
}

export interface DealSummary {
  id: string;
  organizationId: string;
  title: string;
  priority: number;
  stageId: string;
  contactId: string | null;
  /** Nome do contato (para o card), ou null. */
  contactName: string | null;
  expectedRevenue: number | null;
  /** Probabilidade efetiva (a manual ou a da etapa). */
  probability: number;
  probabilityIsManual: boolean;
  owners: string[];
  expectedClose: string;
  tagIds: string[];
  lostReason: string;
  /** ISO: desde quando está na etapa atual (para "parado há X dias"). */
  stageSince: string;
  /** Tarefas em aberto e concluídas. */
  openTasks: number;
  doneTasks: number;
  /** Prazo mais próximo entre as tarefas em aberto (AAAA-MM-DD) ou ''. */
  nextTaskDue: string;
  createdAt: string;
  updatedAt: string;
}

export interface Deal extends DealSummary {
  description: string;
  campaign: string;
  medium: string;
  source: string;
  referredById: string | null;
  referredByName: string | null;
  history: DealHistoryEntry[];
  attachments: AttachmentInfo[];
  tasks: DealTask[];
  forms: DealFormLink[];
}

export type DealHistoryKind = 'CREATED' | 'NOTE' | 'STAGE' | 'WON' | 'LOST' | 'REOPENED' | 'ATTACHMENT' | 'TASK' | 'FORM';

export interface DealHistoryEntry {
  id: string;
  kind: DealHistoryKind;
  /** Nota (NOTE) ou descrição pronta do evento. */
  text: string;
  authorEmail: string;
  authorName: string;
  createdAt: string;
}

export interface CrmPerson {
  email: string;
  name: string;
}

export interface CrmTag {
  id: string;
  organizationId: string;
  name: string;
  color: TagColor;
}

/** Tudo que o quadro precisa, numa chamada só (cada leitura no Firestore custa). */
export interface CrmBoard {
  stages: CrmStage[];
  deals: DealSummary[];
  tags: CrmTag[];
  /** Quem pode ser responsável: membros da organização. */
  people: CrmPerson[];
  /** Valores já usados (sugestões dos campos de marketing). */
  campaigns: string[];
  sources: string[];
}

export interface DealMoveInput {
  stageId: string;
  /** Obrigatório ao mover para uma etapa LOST. */
  lostReason?: string;
}

export const CRM_LIMITS = {
  title: 120,
  description: 10_000,
  note: 5_000,
  short: 120,
  stageName: 40,
  stages: 20,
  taskTitle: 120,
  stageTasks: 15,
  taskDays: 365,
  dealTasks: 100,
  mentions: 10,
  owners: 10,
  tags: 20,
  /** R$ 1 bilhão, em centavos. */
  maxRevenue: 100_000_000_000,
} as const;

/** Hoje (AAAA-MM-DD) no fuso do Brasil, o mesmo do servidor. */
export function todayInBrazil(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

/** Soma dias a uma data AAAA-MM-DD. */
export function addDays(yyyyMmDd: string, days: number): string {
  const date = new Date(`${yyyyMmDd}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** "R$ 12.345,67" a partir de centavos. */
export function formatMoney(cents: number | null | undefined, { compact = false } = {}): string {
  if (cents === null || cents === undefined) return '';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 2,
  }).format(cents / 100);
}
