/**
 * App OKRs: ciclos, objetivos (empresa → times → pessoas, alinhados por `parentId`), resultados-chave e check-ins.
 * Ver docs/superpowers/specs/2026-11-29-okrs-design.md. As contas de progresso ficam aqui (front e servidor iguais).
 */

export type OkrLevel = 'COMPANY' | 'TEAM' | 'PERSONAL';
export const OKR_LEVELS: { value: OkrLevel; label: string }[] = [
  { value: 'COMPANY', label: 'Empresa' },
  { value: 'TEAM', label: 'Time' },
  { value: 'PERSONAL', label: 'Pessoal' },
];

export type OkrMetric = 'NUMBER' | 'PERCENT' | 'CURRENCY' | 'MILESTONE';
export const OKR_METRICS: { value: OkrMetric; label: string }[] = [
  { value: 'NUMBER', label: 'Número' },
  { value: 'PERCENT', label: 'Porcentagem' },
  { value: 'CURRENCY', label: 'Valor (R$)' },
  { value: 'MILESTONE', label: 'Marco (feito ou não)' },
];

export type OkrConfidence = 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK';
export const OKR_CONFIDENCE: { value: OkrConfidence; label: string; color: string }[] = [
  { value: 'ON_TRACK', label: 'No caminho', color: 'green' },
  { value: 'AT_RISK', label: 'Em risco', color: 'yellow' },
  { value: 'OFF_TRACK', label: 'Fora do caminho', color: 'red' },
];

export const OKR_LIMITS = {
  title: 200,
  description: 5000,
  note: 2000,
  team: 60,
  cycleName: 60,
  keyResults: 10,
  initiatives: 30,
} as const;

export interface OkrCycle {
  id: string;
  name: string;
  /** AAAA-MM-DD. */
  start: string;
  end: string;
}

export interface OkrInitiative {
  id: string;
  title: string;
  done: boolean;
}

export interface OkrKeyResult {
  id: string;
  objectiveId: string;
  title: string;
  metric: OkrMetric;
  startValue: number;
  target: number;
  current: number;
  unit: string;
  owner: string | null;
  confidence: OkrConfidence;
  updatedAt: string;
}

export interface OkrObjective {
  id: string;
  cycleId: string;
  title: string;
  description: string;
  level: OkrLevel;
  team: string;
  owner: string | null;
  parentId: string | null;
  initiatives: OkrInitiative[];
  keyResults: OkrKeyResult[];
  createdBy: string;
  createdAt: string;
  /** Quem criou, o dono ou o Administrador do app. */
  canEdit: boolean;
}

export interface OkrCheckIn {
  id: string;
  keyResultId: string;
  value: number;
  confidence: OkrConfidence;
  note: string;
  author: string;
  authorName: string;
  createdAt: string;
}

export interface OkrPerson {
  email: string;
  name: string;
}

export interface OkrOverview {
  cycles: OkrCycle[];
  objectives: OkrObjective[];
  people: OkrPerson[];
}

export interface OkrObjectiveDetail {
  objective: OkrObjective;
  checkIns: OkrCheckIn[];
}

export interface OkrObjectiveInput {
  cycleId: string;
  title: string;
  description: string;
  level: OkrLevel;
  team: string;
  owner: string | null;
  parentId: string | null;
  initiatives: OkrInitiative[];
}

export interface OkrKeyResultInput {
  title: string;
  metric: OkrMetric;
  startValue: number;
  target: number;
  unit: string;
  owner: string | null;
}

export interface OkrCheckInInput {
  value: number;
  confidence: OkrConfidence;
  note: string;
}

/** 0–1: quanto do caminho entre o inicial e a meta já foi feito (meta abaixo do inicial = reduzir). */
export function krProgress(kr: Pick<OkrKeyResult, 'metric' | 'startValue' | 'target' | 'current'>): number {
  if (kr.metric === 'MILESTONE') return kr.current >= 1 ? 1 : 0;
  const span = kr.target - kr.startValue;
  if (span === 0) return kr.current === kr.target ? 1 : 0;
  return Math.max(0, Math.min(1, (kr.current - kr.startValue) / span));
}

/** Média dos KRs (sem KR: 0). */
export function objectiveProgress(objective: Pick<OkrObjective, 'keyResults'>): number {
  const krs = objective.keyResults;
  return krs.length ? krs.reduce((sum, kr) => sum + krProgress(kr), 0) / krs.length : 0;
}

/** Fração do ciclo já passada em `today` (AAAA-MM-DD), entre 0 e 1. */
export function cycleElapsed(cycle: Pick<OkrCycle, 'start' | 'end'>, today: string): number {
  const start = Date.parse(`${cycle.start}T00:00:00Z`);
  const end = Date.parse(`${cycle.end}T23:59:59Z`);
  const now = Date.parse(`${today}T12:00:00Z`);
  if (!(end > start)) return 0;
  return Math.max(0, Math.min(1, (now - start) / (end - start)));
}

/** Pior confiança entre os KRs (para o objetivo). */
export function objectiveConfidence(objective: Pick<OkrObjective, 'keyResults'>): OkrConfidence {
  const order: OkrConfidence[] = ['OFF_TRACK', 'AT_RISK', 'ON_TRACK'];
  return order.find((c) => objective.keyResults.some((kr) => kr.confidence === c)) ?? 'ON_TRACK';
}

export function formatOkrValue(value: number, metric: OkrMetric, unit = ''): string {
  if (metric === 'MILESTONE') return value >= 1 ? 'Feito' : 'Pendente';
  if (metric === 'PERCENT') return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  if (metric === 'CURRENCY') return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`;
}
