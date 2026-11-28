import { addDays, todayInBrazil, type CrmPerson, type CrmStage, type Deal, type DealSummary } from '@smarthub/shared';

export const isClosed = (stage?: CrmStage) => stage?.kind === 'WON' || stage?.kind === 'LOST';

/** Dias inteiros desde a data ISO. */
export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

/** Oportunidade em andamento parada na mesma etapa há mais de uma semana. */
export const STALE_DAYS = 7;

/** Fechamento esperado já passou (e a oportunidade não foi fechada). */
export function isOverdue(deal: DealSummary, stage?: CrmStage): boolean {
  if (!deal.expectedClose || isClosed(stage)) return false;
  return deal.expectedClose < new Date().toISOString().slice(0, 10);
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
export const formatDay = (yyyyMmDd: string) => (yyyyMmDd ? dateFormat.format(new Date(`${yyyyMmDd}T12:00:00`)) : '');

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export const personName = (people: CrmPerson[], email: string) => people.find((p) => p.email === email)?.name ?? email.split('@')[0]!;

export const toSummary = ({
  description: _d,
  campaign: _c,
  medium: _m,
  source: _s,
  referredById: _r,
  referredByName: _n,
  history: _h,
  attachments: _a,
  tasks: _t,
  forms: _f,
  ...rest
}: Deal): DealSummary => (void [_d, _c, _m, _s, _r, _n, _h, _a, _t, _f], rest);

/** Situação do prazo de uma tarefa em aberto. */
export function dueState(due: string, today = todayInBrazil()): 'overdue' | 'today' | 'later' | 'none' {
  if (!due) return 'none';
  return due < today ? 'overdue' : due === today ? 'today' : 'later';
}

/** "hoje", "amanhã", "ontem" ou a data curta. */
export function dueLabel(due: string, today = todayInBrazil()): string {
  if (!due) return '';
  if (due === today) return 'hoje';
  if (due === addDays(today, 1)) return 'amanhã';
  if (due === addDays(today, -1)) return 'ontem';
  return formatDay(due);
}

/** Busca sem acento e sem maiúsculas. */
export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
