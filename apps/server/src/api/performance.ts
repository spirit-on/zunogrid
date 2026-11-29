import type { PerfCycleInput, PerfCycleStatus, PerfEvaluation, PerfFeedbackInput, PerfGoal, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as perf from '../performance/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado.`, 200);
const str = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const strings = (value: unknown, maxItems: number, max: number) => {
  if (!Array.isArray(value) || value.length > maxItems) throw new PublicError('Requisição inválida.');
  return value.map((v) => str(v, max));
};

function parseCycle(value: unknown): PerfCycleInput {
  const d = requireObject(value);
  return { id: d.id ? str(d.id, 100) : null, name: str(d.name, 500), start: str(d.start, 10), end: str(d.end, 10), pillars: d.pillars === undefined ? [] : strings(d.pillars, 50, 500) };
}

function parseGoals(value: unknown): PerfGoal[] {
  if (!Array.isArray(value) || value.length > 50) throw new PublicError('Requisição inválida.');
  return value.map((g) => {
    const d = requireObject(g);
    return { id: str(d.id, 100), title: str(d.title, 1000), description: str(d.description, 10_000) };
  });
}

function parseEvaluation(value: unknown): PerfEvaluation {
  const d = requireObject(value);
  const map = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, never>) : {});
  return { pillars: map(d.pillars), goals: map(d.goals), strengths: str(d.strengths, 10_000), improvements: str(d.improvements, 10_000), overall: (d.overall ?? null) as PerfEvaluation['overall'], submitted: false, submittedAt: '' };
}

function parseFeedback(value: unknown): PerfFeedbackInput {
  const d = requireObject(value);
  return {
    personId: str(d.personId, 100),
    kind: str(d.kind, 20) as PerfFeedbackInput['kind'],
    text: str(d.text, 10_000),
    visibility: d.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    clientName: str(d.clientName, 500),
    clientCompany: str(d.clientCompany, 500),
    requestId: d.requestId ? str(d.requestId, 100) : null,
  };
}

/** App Desempenho. */
export const performanceApi: Pick<
  ServerImpl,
  | 'getPerformance'
  | 'savePerfCycle'
  | 'setPerfCycleStatus'
  | 'deletePerfCycle'
  | 'getPerfCycle'
  | 'getPerfReview'
  | 'savePerfGoals'
  | 'savePerfEvaluation'
  | 'getPerfPerson'
  | 'givePerfFeedback'
  | 'deletePerfFeedback'
  | 'requestPerfFeedback'
  | 'dismissPerfRequest'
> = {
  getPerformance: expose('getPerformance', async (token, org) => perf.getPerformance(await requireSession(token), orgId(org))),
  savePerfCycle: expose('savePerfCycle', async (token, org, input) => perf.savePerfCycle(await requireSession(token), orgId(org), parseCycle(input))),
  setPerfCycleStatus: expose('setPerfCycleStatus', async (token, cid, status) => perf.setPerfCycleStatus(await requireSession(token), id(cid, 'Ciclo'), str(status, 20) as PerfCycleStatus)),
  deletePerfCycle: expose('deletePerfCycle', async (token, cid) => perf.deletePerfCycle(await requireSession(token), id(cid, 'Ciclo'))),
  getPerfCycle: expose('getPerfCycle', async (token, cid) => perf.getPerfCycle(await requireSession(token), id(cid, 'Ciclo'))),
  getPerfReview: expose('getPerfReview', async (token, rid) => perf.getPerfReview(await requireSession(token), id(rid, 'Avaliação'))),
  savePerfGoals: expose('savePerfGoals', async (token, rid, goals) => perf.savePerfGoals(await requireSession(token), id(rid, 'Avaliação'), parseGoals(goals))),
  savePerfEvaluation: expose('savePerfEvaluation', async (token, rid, as, evaluation, submit) =>
    perf.savePerfEvaluation(await requireSession(token), id(rid, 'Avaliação'), as === 'MANAGER' ? 'MANAGER' : 'SELF', parseEvaluation(evaluation), submit === true),
  ),
  getPerfPerson: expose('getPerfPerson', async (token, pid) => perf.getPerfPerson(await requireSession(token), id(pid, 'Pessoa'))),
  givePerfFeedback: expose('givePerfFeedback', async (token, org, input) => perf.givePerfFeedback(await requireSession(token), orgId(org), parseFeedback(input))),
  deletePerfFeedback: expose('deletePerfFeedback', async (token, fid) => perf.deletePerfFeedback(await requireSession(token), id(fid, 'Feedback'))),
  requestPerfFeedback: expose('requestPerfFeedback', async (token, org, asked, question) => perf.requestPerfFeedback(await requireSession(token), orgId(org), strings(asked, 50, 100), str(question, 5000))),
  dismissPerfRequest: expose('dismissPerfRequest', async (token, rid) => perf.dismissPerfRequest(await requireSession(token), id(rid, 'Pedido'))),
};
