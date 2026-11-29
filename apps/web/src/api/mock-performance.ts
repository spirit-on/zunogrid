import {
  PERF_DEFAULT_PILLARS,
  type PerfCycle,
  type PerfEvaluation,
  type PerfFeedback,
  type PerfGoal,
  type PerfRequest,
  type PerfReview,
  type PerfReviewSummary,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Desempenho no servidor falso (localStorage); as pessoas vêm do mock do RH. Mesmas regras, simplificadas. */
const KEY = 'smarthub.mock.performance';

interface StoredPerson {
  id: string;
  orgId: string;
  name: string;
  email: string | null;
  managerId: string | null;
  jobTitle: string;
  active: boolean;
}
type StoredCycle = PerfCycle & { orgId: string };
interface StoredReview {
  id: string;
  orgId: string;
  cycleId: string;
  personId: string;
  goals: PerfGoal[];
  self: PerfEvaluation | null;
  manager: PerfEvaluation | null;
}
type StoredFeedback = Omit<PerfFeedback, 'personName' | 'authorName' | 'canDelete'> & { orgId: string };
interface StoredRequest {
  id: string;
  orgId: string;
  personId: string;
  by: string;
  question: string;
  asked: string[];
  answered: string[];
  createdAt: string;
}
interface State {
  cycles: StoredCycle[];
  reviews: StoredReview[];
  feedbacks: StoredFeedback[];
  requests: StoredRequest[];
}

type PerfMock = Pick<
  ServerApi,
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
>;

export function createPerformanceMock(ctx: MockContext): PerfMock {
  const load = () => ctx.load<State>(KEY, { cycles: [], reviews: [], feedbacks: [], requests: [] });
  const save = (s: State) => ctx.save(KEY, s);
  const now = () => new Date().toISOString();

  function access(token: string, orgId: string) {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('desempenho')) throw new Error('Organização não encontrada.');
    const hasHr = org.apps.includes('rh');
    const email = session.user.email.toLowerCase();
    const people = ctx.load<{ people: StoredPerson[] }>('smarthub.mock.hr', { people: [] }).people.filter((p) => p.orgId === orgId);
    const byId = new Map(people.map((p) => [p.id, p] as const));
    const me = people.find((p) => p.email === email) ?? null;
    const admin = org.appRoles.desempenho === 'ADMIN';
    const above = (pid: string) => {
      for (let m = byId.get(pid)?.managerId ?? null, h = 0; me && m && h < 50; h++) {
        if (m === me.id) return true;
        m = byId.get(m)?.managerId ?? null;
      }
      return false;
    };
    const self = (pid: string) => me?.id === pid;
    const evaluator = (pid: string) => (!!me && byId.get(pid)?.managerId === me.id) || (admin && !byId.get(pid)?.managerId);
    const sees = (pid: string) => admin || self(pid) || above(pid);
    return { org, email, people, byId, me, admin, above, self, evaluator, sees, hasHr, role: org.appRoles.desempenho, name: session.user.name };
  }
  type A = ReturnType<typeof access>;
  const nameOf = (a: A, pid: string) => a.byId.get(pid)?.name ?? 'Pessoa';

  const summary = (a: A, r: StoredReview, c: StoredCycle): PerfReviewSummary => {
    const seesResult = !!r.manager?.submitted && (a.evaluator(r.personId) || a.admin || a.above(r.personId) || (a.self(r.personId) && c.status === 'CLOSED'));
    return {
      id: r.id,
      cycleId: c.id,
      cycleName: c.name,
      cycleStatus: c.status,
      personId: r.personId,
      personName: nameOf(a, r.personId),
      personEmail: a.byId.get(r.personId)?.email ?? null,
      managerId: a.byId.get(r.personId)?.managerId ?? null,
      goals: r.goals.length,
      selfSubmitted: !!r.self?.submitted,
      managerSubmitted: !!r.manager?.submitted,
      result: seesResult ? r.manager!.overall : null,
    };
  };
  const review = (a: A, r: StoredReview, c: StoredCycle): PerfReview => {
    const mine = a.self(r.personId);
    const ev = a.evaluator(r.personId);
    return {
      ...summary(a, r, c),
      pillars: c.pillars,
      goalList: r.goals,
      self: mine || r.self?.submitted ? r.self : null,
      manager: ev ? r.manager : mine ? (c.status === 'CLOSED' && r.manager?.submitted ? r.manager : null) : r.manager?.submitted ? r.manager : null,
      isSelf: mine,
      isManager: ev,
      canEditGoals: c.status !== 'CLOSED' && c.status !== 'DRAFT' && ((c.status === 'GOALS' && (mine || ev)) || a.admin),
    };
  };
  const feedback = (a: A, f: StoredFeedback): PerfFeedback => {
    const { orgId: _o, ...rest } = f;
    return { ...rest, personName: nameOf(a, f.personId), authorName: ctx.nameFromEmail(f.author), canDelete: f.author === a.email || a.admin };
  };
  const request = (a: A, r: StoredRequest): PerfRequest => ({
    id: r.id,
    personId: r.personId,
    personName: nameOf(a, r.personId),
    question: r.question,
    asked: r.asked.map((id) => ({ personId: id, name: nameOf(a, id), answered: r.answered.includes(id) })),
    createdAt: r.createdAt,
  });
  const seesFeedback = (a: A, f: StoredFeedback) => f.visibility === 'PUBLIC' || f.author === a.email || a.sees(f.personId);
  function reviewOf(token: string, id: string) {
    const s = load();
    const r = s.reviews.find((x) => x.id === id);
    if (!r) throw new Error('Avaliação não encontrada.');
    const a = access(token, r.orgId);
    if (!a.sees(r.personId)) throw new Error('Avaliação não encontrada.');
    return { s, r, a, c: s.cycles.find((c) => c.id === r.cycleId)! };
  }
  function cycleOf(token: string, id: string) {
    const s = load();
    const c = s.cycles.find((x) => x.id === id);
    if (!c) throw new Error('Ciclo não encontrado.');
    const a = access(token, c.orgId);
    if (c.status === 'DRAFT' && !a.admin) throw new Error('Ciclo não encontrado.');
    return { s, c, a };
  }
  const detail = (s: State, a: A, c: StoredCycle) => ({
    cycle: (({ orgId: _o, ...x }) => x)(c),
    reviews: s.reviews.filter((r) => r.cycleId === c.id && a.sees(r.personId)).map((r) => summary(a, r, c)).sort((x, y) => x.personName.localeCompare(y.personName, 'pt-BR')),
    canManage: a.admin,
  });
  const strip = (c: StoredCycle): PerfCycle => (({ orgId: _o, ...x }) => x)(c);

  return {
    getPerformance(token, orgId) {
      const a = access(token, orgId);
      const s = load();
      const cycles = s.cycles.filter((c) => c.orgId === orgId && (a.admin || c.status !== 'DRAFT')).sort((x, y) => y.start.localeCompare(x.start));
      const meId = a.me?.id ?? null;
      const teamIds = a.people.filter((p) => meId && p.managerId === meId).map((p) => p.id);
      const rows = s.reviews.filter((r) => cycles.some((c) => c.id === r.cycleId) && (r.personId === meId || teamIds.includes(r.personId)));
      const sums = rows.map((r) => summary(a, r, cycles.find((c) => c.id === r.cycleId)!));
      const fbs = s.feedbacks.filter((f) => f.orgId === orgId).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      const reqs = s.requests.filter((r) => r.orgId === orgId);
      return {
        cycles: cycles.map(strip),
        mine: sums.filter((x) => x.personId === meId),
        team: sums.filter((x) => x.personId !== meId),
        requestsToMe: reqs.filter((r) => meId && r.asked.includes(meId) && !r.answered.includes(meId)).map((r) => request(a, r)),
        myRequests: reqs.filter((r) => r.by === a.email).map((r) => request(a, r)),
        received: fbs.filter((f) => f.personId === meId).map((f) => feedback(a, f)),
        given: fbs.filter((f) => f.author === a.email).map((f) => feedback(a, f)),
        people: a.people.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, email: p.email, managerId: p.managerId, jobTitle: p.jobTitle })),
        meId,
        canManage: a.admin,
        hasHr: a.hasHr,
      };
    },
    savePerfCycle(token, orgId, input) {
      const a = access(token, orgId);
      if (!a.admin) throw new Error('Você não tem permissão para fazer isso.');
      if (!input.name.trim() || !input.start || !input.end) throw new Error('Informe nome, início e fim.');
      const s = load();
      const old = s.cycles.find((c) => c.id === input.id);
      const pillars = input.pillars.map((p) => p.trim()).filter(Boolean);
      const c: StoredCycle = { id: input.id || crypto.randomUUID(), orgId, name: input.name.trim(), start: input.start, end: input.end, status: old?.status ?? 'DRAFT', pillars: pillars.length ? pillars : PERF_DEFAULT_PILLARS };
      s.cycles = [...s.cycles.filter((x) => x.id !== c.id), c];
      save(s);
      return strip(c);
    },
    setPerfCycleStatus(token, cycleId, status) {
      const { s, c, a } = cycleOf(token, cycleId);
      if (!a.admin) throw new Error('Você não tem permissão para fazer isso.');
      if (status !== 'DRAFT')
        for (const p of a.people.filter((x) => x.active)) {
          const id = `${c.id}_${p.id}`;
          if (!s.reviews.some((r) => r.id === id)) s.reviews.push({ id, orgId: c.orgId, cycleId: c.id, personId: p.id, goals: [], self: null, manager: null });
        }
      c.status = status;
      save(s);
      return detail(s, a, c);
    },
    deletePerfCycle(token, cycleId) {
      const { s, c, a } = cycleOf(token, cycleId);
      if (!a.admin) throw new Error('Você não tem permissão para fazer isso.');
      s.cycles = s.cycles.filter((x) => x.id !== c.id);
      s.reviews = s.reviews.filter((r) => r.cycleId !== c.id);
      save(s);
    },
    getPerfCycle(token, cycleId) {
      const { s, c, a } = cycleOf(token, cycleId);
      return detail(s, a, c);
    },
    getPerfReview(token, reviewId) {
      const { r, a, c } = reviewOf(token, reviewId);
      return review(a, r, c);
    },
    savePerfGoals(token, reviewId, goals) {
      const { s, r, a, c } = reviewOf(token, reviewId);
      if (!review(a, r, c).canEditGoals) throw new Error('As metas se definem na etapa de metas.');
      r.goals = goals.filter((g) => g.title.trim()).map((g) => ({ ...g, id: g.id || crypto.randomUUID() }));
      save(s);
      return review(a, r, c);
    },
    savePerfEvaluation(token, reviewId, as, evaluation, submit) {
      const { s, r, a, c } = reviewOf(token, reviewId);
      if (c.status !== 'REVIEW') throw new Error('A avaliação está fechada nesta etapa do ciclo.');
      if (as === 'SELF' ? !a.self(r.personId) : !a.evaluator(r.personId)) throw new Error('Você não faz esta avaliação.');
      const key = as === 'SELF' ? 'self' : 'manager';
      if (r[key]?.submitted) throw new Error('Essa avaliação já foi enviada.');
      if (submit && (Object.keys(evaluation.pillars).length < c.pillars.length || Object.keys(evaluation.goals).length < r.goals.length || !evaluation.overall)) {
        throw new Error('Dê um conceito para cada pilar, cada meta e o geral antes de enviar.');
      }
      r[key] = { ...evaluation, submitted: submit, submittedAt: submit ? now() : '' };
      save(s);
      return review(a, r, c);
    },
    getPerfPerson(token, personId) {
      const people = ctx.load<{ people: StoredPerson[] }>('smarthub.mock.hr', { people: [] }).people;
      const p = people.find((x) => x.id === personId);
      if (!p) throw new Error('Pessoa não encontrada.');
      const a = access(token, p.orgId);
      const s = load();
      return {
        feedbacks: s.feedbacks.filter((f) => f.personId === personId && seesFeedback(a, f)).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map((f) => feedback(a, f)),
        reviews: a.sees(personId) ? s.reviews.filter((r) => r.personId === personId).flatMap((r) => {
          const c = s.cycles.find((x) => x.id === r.cycleId);
          return c && (a.admin || c.status !== 'DRAFT') ? [summary(a, r, c)] : [];
        }) : [],
        requests: a.self(personId) || a.admin ? s.requests.filter((r) => r.personId === personId).map((r) => request(a, r)) : [],
      };
    },
    givePerfFeedback(token, orgId, input) {
      const a = access(token, orgId);
      if (!a.byId.has(input.personId)) throw new Error('Pessoa não encontrada.');
      if (a.self(input.personId)) throw new Error('Feedback é para outra pessoa.');
      if (input.kind === 'CLIENT' && a.role === 'VIEWER') throw new Error('Você não tem permissão para fazer isso.');
      if (input.kind === 'CLIENT' && !input.clientName.trim()) throw new Error('Informe quem é o cliente.');
      if (!input.text.trim()) throw new Error('Escreva o feedback.');
      const s = load();
      if (input.requestId) {
        const req = s.requests.find((r) => r.id === input.requestId);
        if (!req || !a.me || !req.asked.includes(a.me.id)) throw new Error('Pedido não encontrado.');
        if (req.answered.includes(a.me.id)) throw new Error('Você já respondeu este pedido.');
        req.answered.push(a.me.id);
      }
      const f: StoredFeedback = {
        id: crypto.randomUUID(),
        orgId,
        personId: input.personId,
        kind: input.kind,
        text: input.text.trim(),
        author: a.email,
        clientName: input.kind === 'CLIENT' ? input.clientName.trim() : '',
        clientCompany: input.kind === 'CLIENT' ? input.clientCompany.trim() : '',
        visibility: input.kind !== 'IMPROVE' && input.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
        requestId: input.requestId,
        createdAt: now(),
      };
      s.feedbacks.push(f);
      save(s);
      return feedback(a, f);
    },
    deletePerfFeedback(token, feedbackId) {
      const s = load();
      const f = s.feedbacks.find((x) => x.id === feedbackId);
      if (!f) throw new Error('Feedback não encontrado.');
      const a = access(token, f.orgId);
      if (f.author !== a.email && !a.admin) throw new Error('Só quem escreveu ou o Administrador do app apaga.');
      s.feedbacks = s.feedbacks.filter((x) => x.id !== feedbackId);
      save(s);
    },
    requestPerfFeedback(token, orgId, asked, question) {
      const a = access(token, orgId);
      if (!a.me) throw new Error('Você ainda não tem ficha no RH.');
      const list = [...new Set(asked)].filter((id) => id !== a.me!.id && a.byId.has(id));
      if (!list.length) throw new Error('Escolha para quem pedir.');
      const s = load();
      const r: StoredRequest = { id: crypto.randomUUID(), orgId, personId: a.me.id, by: a.email, question: question.trim(), asked: list, answered: [], createdAt: now() };
      s.requests.push(r);
      save(s);
      return request(a, r);
    },
    dismissPerfRequest(token, requestId) {
      const s = load();
      const r = s.requests.find((x) => x.id === requestId);
      if (!r) throw new Error('Pedido não encontrado.');
      const a = access(token, r.orgId);
      if (r.by === a.email || a.admin) s.requests = s.requests.filter((x) => x.id !== requestId);
      else if (a.me) r.asked = r.asked.filter((id) => id !== a.me!.id);
      save(s);
    },
  };
}
