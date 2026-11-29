import type { OkrCheckIn, OkrCycle, OkrKeyResult, OkrObjective, ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App OKRs no servidor falso do `pnpm dev` (localStorage). Mesmas regras do servidor, simplificadas. */
const KEY = 'smarthub.mock.okrs';

type StoredObjective = Omit<OkrObjective, 'keyResults' | 'canEdit'> & { orgId: string };
interface State {
  cycles: (OkrCycle & { orgId: string })[];
  objectives: StoredObjective[];
  krs: (OkrKeyResult & { createdBy: string })[];
  checkIns: (OkrCheckIn & { objectiveId: string })[];
}

type OkrsMock = Pick<
  ServerApi,
  'getOkrs' | 'getOkrObjective' | 'saveOkrCycle' | 'deleteOkrCycle' | 'createOkrObjective' | 'updateOkrObjective' | 'deleteOkrObjective' | 'saveOkrKeyResult' | 'deleteOkrKeyResult' | 'checkInOkr'
>;

export function createOkrsMock(ctx: MockContext): OkrsMock {
  const load = () => ctx.load<State>(KEY, { cycles: [], objectives: [], krs: [], checkIns: [] });
  const save = (s: State) => ctx.save(KEY, s);
  const now = () => new Date().toISOString();
  const rank = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };

  function access(token: string, orgId: string, min: keyof typeof rank = 'VIEWER') {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('okrs')) throw new Error('Organização não encontrada.');
    const role = org.appRoles.okrs;
    if (rank[role] < rank[min]) throw new Error('Você não tem permissão para fazer isso.');
    return { role, me: session.user.email.toLowerCase() };
  }

  const view = (s: State, o: StoredObjective, role: string, me: string): OkrObjective => ({
    ...o,
    keyResults: s.krs.filter((k) => k.objectiveId === o.id),
    canEdit: role === 'ADMIN' || (role === 'EDITOR' && (o.createdBy === me || o.owner === me)),
  });

  function editable(token: string, objectiveId: string) {
    const s = load();
    const o = s.objectives.find((x) => x.id === objectiveId);
    if (!o) throw new Error('Objetivo não encontrado.');
    const { role, me } = access(token, o.orgId, 'EDITOR');
    if (!view(s, o, role, me).canEdit) throw new Error('Só quem criou, o dono do objetivo ou o Administrador do app pode mudá-lo.');
    return { s, o, role, me };
  }

  const detail = (token: string, objectiveId: string) => {
    const s = load();
    const o = s.objectives.find((x) => x.id === objectiveId);
    if (!o) throw new Error('Objetivo não encontrado.');
    const { role, me } = access(token, o.orgId);
    return { objective: view(s, o, role, me), checkIns: s.checkIns.filter((c) => c.objectiveId === o.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) };
  };

  return {
    getOkrs(token, orgId) {
      const { role, me } = access(token, orgId);
      const s = load();
      const emails = new Set([...ctx.memberEmails(orgId), me]);
      return {
        cycles: s.cycles.filter((c) => c.orgId === orgId).sort((a, b) => a.start.localeCompare(b.start)),
        objectives: s.objectives.filter((o) => o.orgId === orgId).map((o) => view(s, o, role, me)),
        people: [...emails].map((email) => ({ email, name: ctx.nameFromEmail(email) })),
      };
    },
    getOkrObjective: (token, id) => detail(token, id),
    saveOkrCycle(token, orgId, cycle) {
      access(token, orgId, 'ADMIN');
      if (!cycle.name.trim()) throw new Error('Dê um nome ao ciclo.');
      if (cycle.end < cycle.start) throw new Error('O ciclo termina antes de começar.');
      const s = load();
      const saved = { ...cycle, id: cycle.id || crypto.randomUUID(), orgId };
      s.cycles = [...s.cycles.filter((c) => c.id !== saved.id), saved];
      save(s);
      return { id: saved.id, name: saved.name, start: saved.start, end: saved.end };
    },
    deleteOkrCycle(token, cycleId) {
      const s = load();
      const c = s.cycles.find((x) => x.id === cycleId);
      if (!c) throw new Error('Ciclo não encontrado.');
      access(token, c.orgId, 'ADMIN');
      if (s.objectives.some((o) => o.cycleId === cycleId)) throw new Error('O ciclo tem objetivos: mova ou exclua os objetivos antes.');
      s.cycles = s.cycles.filter((x) => x.id !== cycleId);
      save(s);
    },
    createOkrObjective(token, orgId, input) {
      const { role, me } = access(token, orgId, 'EDITOR');
      if (!input.title.trim()) throw new Error('Preencha o objetivo.');
      const s = load();
      const o: StoredObjective = { ...input, id: crypto.randomUUID(), orgId, createdBy: me, createdAt: now(), initiatives: input.initiatives.map((i) => ({ ...i, id: i.id || crypto.randomUUID().slice(0, 8) })) };
      s.objectives.push(o);
      save(s);
      return view(s, o, role, me);
    },
    updateOkrObjective(token, id, input) {
      const { s, o, role, me } = editable(token, id);
      if (input.parentId === id) throw new Error('Um objetivo não pode se alinhar a ele mesmo nem a um que está abaixo dele.');
      Object.assign(o, input, { initiatives: input.initiatives.map((i) => ({ ...i, id: i.id || crypto.randomUUID().slice(0, 8) })) });
      save(s);
      return view(s, o, role, me);
    },
    deleteOkrObjective(token, id) {
      const { s } = editable(token, id);
      s.objectives = s.objectives.filter((o) => o.id !== id).map((o) => (o.parentId === id ? { ...o, parentId: null } : o));
      s.krs = s.krs.filter((k) => k.objectiveId !== id);
      s.checkIns = s.checkIns.filter((c) => c.objectiveId !== id);
      save(s);
    },
    saveOkrKeyResult(token, objectiveId, krId, input) {
      const { s, o, role, me } = editable(token, objectiveId);
      const milestone = input.metric === 'MILESTONE';
      const base = { ...input, startValue: milestone ? 0 : input.startValue, target: milestone ? 1 : input.target };
      if (!milestone && base.startValue === base.target) throw new Error('A meta precisa ser diferente do valor inicial.');
      if (krId) Object.assign(s.krs.find((k) => k.id === krId)!, base, { updatedAt: now() });
      else s.krs.push({ ...base, id: crypto.randomUUID(), objectiveId, current: base.startValue, confidence: 'ON_TRACK', updatedAt: now(), createdBy: me });
      save(s);
      return view(s, o, role, me);
    },
    deleteOkrKeyResult(token, krId) {
      const kr = load().krs.find((k) => k.id === krId);
      if (!kr) throw new Error('Resultado-chave não encontrado.');
      const { s, o, role, me } = editable(token, kr.objectiveId);
      s.krs = s.krs.filter((k) => k.id !== krId);
      s.checkIns = s.checkIns.filter((c) => c.keyResultId !== krId);
      save(s);
      return view(s, o, role, me);
    },
    checkInOkr(token, krId, input) {
      const s = load();
      const kr = s.krs.find((k) => k.id === krId);
      if (!kr) throw new Error('Resultado-chave não encontrado.');
      const o = s.objectives.find((x) => x.id === kr.objectiveId)!;
      const { me } = access(token, o.orgId, 'EDITOR');
      const value = kr.metric === 'MILESTONE' ? (input.value >= 1 ? 1 : 0) : input.value;
      Object.assign(kr, { current: value, confidence: input.confidence, updatedAt: now() });
      s.checkIns.push({ id: crypto.randomUUID(), keyResultId: krId, objectiveId: o.id, value, confidence: input.confidence, note: input.note.trim(), author: me, authorName: ctx.nameFromEmail(me), createdAt: now() });
      save(s);
      return detail(token, o.id);
    },
  };
}
