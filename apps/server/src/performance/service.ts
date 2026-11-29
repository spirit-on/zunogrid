import {
  PERF_DEFAULT_PILLARS,
  PERF_FEEDBACK_KINDS,
  PERF_LIMITS,
  PERF_RATINGS,
  PERF_STATUS,
  type AuthSession,
  type PerfCycle,
  type PerfCycleDetail,
  type PerfCycleInput,
  type PerfCycleStatus,
  type PerfEvaluation,
  type PerfFeedback,
  type PerfFeedbackInput,
  type PerfGoal,
  type PerfHome,
  type PerfPersonView,
  type PerfRating,
  type PerfRequest,
  type PerfReview,
  type PerfReviewSummary,
} from '@smarthub/shared';
import { notify } from '../notifications/service';
import { hrPeople, perfCycles, perfFeedbacks, perfRequests, perfReviews, userNames, type HrPersonRow, type PerfCycleRow, type PerfFeedbackRow, type PerfRequestRow, type PerfReviewRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { enabledApps, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/** App Desempenho. Ver packages/shared/src/performance.ts. */

const APP = 'desempenho';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const now = () => new Date().toISOString();
const RATINGS = new Set<string>(PERF_RATINGS.map((r) => r.value));

function parse<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

interface Ctx extends AppAccess {
  email: string;
  orgId: string;
  people: HrPersonRow[];
  byId: Map<string, HrPersonRow>;
  me: HrPersonRow | null;
  admin: boolean;
}

async function context(session: AuthSession, orgId: string): Promise<Ctx> {
  const access = await requireOrgApp(session, orgId, APP);
  if (!enabledApps(access.org).includes('rh')) throw new PublicError('O Desempenho usa as pessoas do app RH: instale o RH.');
  const email = session.user.email.toLowerCase();
  const people = await hrPeople.list(orgId);
  return {
    ...access,
    email,
    orgId,
    people,
    byId: new Map(people.map((p) => [p.data.id, p] as const)),
    me: people.find((p) => p.data.email && p.data.email === email) ?? null,
    admin: access.appRole === 'ADMIN',
  };
}

/** "Não é seu" = "não existe". */
async function guarded<T extends { data: { org_id: string } }>(row: T | null, session: AuthSession, notFound: string): Promise<{ row: T; ctx: Ctx }> {
  if (!row) throw new PublicError(notFound);
  try {
    return { row, ctx: await context(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(notFound);
    throw error;
  }
}

/** Estou acima de `personId` no organograma (gestor direto ou de mais acima). */
function isAbove(ctx: Ctx, personId: string): boolean {
  if (!ctx.me) return false;
  for (let m = ctx.byId.get(personId)?.data.gestor_id ?? '', hops = 0; m && hops < 100; hops++) {
    if (m === ctx.me.data.id) return true;
    m = ctx.byId.get(m)?.data.gestor_id ?? '';
  }
  return false;
}
const isSelf = (ctx: Ctx, personId: string) => !!ctx.me && ctx.me.data.id === personId;
const isDirectManager = (ctx: Ctx, personId: string) => !!ctx.me && ctx.byId.get(personId)?.data.gestor_id === ctx.me.data.id;
/** Quem faz a avaliação de gestor: o gestor direto; sem gestor na ficha, o Administrador. */
const evaluatesAsManager = (ctx: Ctx, personId: string) => isDirectManager(ctx, personId) || (ctx.admin && !ctx.byId.get(personId)?.data.gestor_id);
const seesPerson = (ctx: Ctx, personId: string) => ctx.admin || isSelf(ctx, personId) || isAbove(ctx, personId);
const nameOf = (ctx: Ctx, personId: string) => ctx.byId.get(personId)?.data.nome ?? 'Pessoa';
const emailOf = (ctx: Ctx, personId: string) => ctx.byId.get(personId)?.data.email || null;

/* ------------------------------------------------------------------------------------------------- ciclos */

const toCycle = (row: PerfCycleRow): PerfCycle => ({
  id: row.data.id,
  name: row.data.nome,
  start: row.data.inicio,
  end: row.data.fim,
  status: (row.data.status || 'DRAFT') as PerfCycleStatus,
  pillars: parse<string[]>(row.data.pilares, []),
});

async function visibleCycles(ctx: Ctx): Promise<PerfCycleRow[]> {
  const rows = await perfCycles.list(ctx.orgId);
  return rows.filter((c) => ctx.admin || c.data.status !== 'DRAFT').sort((a, b) => b.data.inicio.localeCompare(a.data.inicio));
}

function cleanCycle(input: PerfCycleInput) {
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > PERF_LIMITS.name) throw new PublicError(`Nome do ciclo de 1 a ${PERF_LIMITS.name} caracteres.`);
  if (!DATE.test(input.start) || !DATE.test(input.end)) throw new PublicError('Informe o início e o fim do período.');
  if (input.end < input.start) throw new PublicError('O período termina antes de começar.');
  const seen = new Set<string>();
  const pillars = (Array.isArray(input.pillars) ? input.pillars : [])
    .map((p) => String(p).replace(/\s+/g, ' ').trim())
    .filter((p) => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
  if (!pillars.length) throw new PublicError('O ciclo precisa de pelo menos um pilar.');
  if (pillars.length > PERF_LIMITS.pillars) throw new PublicError(`No máximo ${PERF_LIMITS.pillars} pilares.`);
  if (pillars.some((p) => p.length > PERF_LIMITS.pillar)) throw new PublicError(`Pilar com no máximo ${PERF_LIMITS.pillar} caracteres.`);
  return { nome: name, inicio: input.start, fim: input.end, pilares: JSON.stringify(pillars) };
}

export async function savePerfCycle(session: AuthSession, orgId: string, input: PerfCycleInput): Promise<PerfCycle> {
  const ctx = await context(session, orgId);
  requireAppRole(ctx, 'ADMIN');
  const cols = cleanCycle({ ...input, pillars: input.pillars?.length ? input.pillars : PERF_DEFAULT_PILLARS });
  if (input.id) {
    const row = await perfCycles.byId(input.id);
    if (!row || row.data.org_id !== orgId) throw new PublicError('Ciclo não encontrado.');
    // Pilares mudam só antes da avaliação (senão as notas dadas perderiam o sentido).
    const locked = row.data.status === 'REVIEW' || row.data.status === 'CLOSED';
    if (locked && cols.pilares !== row.data.pilares) throw new PublicError('Os pilares não mudam depois que a avaliação começou.');
    await perfCycles.update(row, cols);
    return toCycle((await perfCycles.byId(input.id))!);
  }
  const id = uuid();
  await perfCycles.insert({ id, org_id: orgId, ...cols, status: 'DRAFT', criado_por: ctx.email, criado_em: now() });
  return toCycle((await perfCycles.byId(id))!);
}

/** Uma avaliação por pessoa ativa do RH (id fixo: criar de novo não duplica). */
async function ensureReviews(ctx: Ctx, cycleId: string): Promise<void> {
  const at = now();
  await Promise.all(
    ctx.people
      .filter((p) => p.data.ativo !== 'NAO')
      .map((p) => perfReviews.create({ id: `${cycleId}_${p.data.id}`, org_id: ctx.orgId, ciclo_id: cycleId, pessoa_id: p.data.id, metas: '[]', auto: '', gestor: '', gestor_por: '', criado_em: at, atualizado_em: at })),
  );
}

export async function setPerfCycleStatus(session: AuthSession, cycleId: string, status: PerfCycleStatus): Promise<PerfCycleDetail> {
  const { row, ctx } = await guarded(await perfCycles.byId(cycleId), session, 'Ciclo não encontrado.');
  requireAppRole(ctx, 'ADMIN');
  if (!PERF_STATUS.some((s) => s.value === status)) throw new PublicError('Etapa inválida.');
  if (status !== 'DRAFT') await ensureReviews(ctx, cycleId);
  else if ((await perfReviews.countWhere(ctx.orgId, { ciclo_id: cycleId })) > 0) throw new PublicError('O ciclo já começou: não volta para rascunho.');
  await perfCycles.update(row, { status });
  if (status !== row.data.status && status !== 'DRAFT') {
    const msg = status === 'GOALS' ? 'Defina as suas metas' : status === 'REVIEW' ? 'Hora da avaliação: faça a sua autoavaliação' : 'O resultado da sua avaliação foi liberado';
    const emails = ctx.people.filter((p) => p.data.ativo !== 'NAO' && p.data.email).map((p) => p.data.email);
    await notify(ctx.orgId, emails, { kind: 'desempenho', title: `${row.data.nome}: ${msg}`, body: 'Desempenho', path: `/o/${ctx.org.data.chave}/desempenho/ciclos/${cycleId}`, tag: `perf.${cycleId}` }, ctx.email);
  }
  return cycleDetail(ctx, (await perfCycles.byId(cycleId))!);
}

export async function deletePerfCycle(session: AuthSession, cycleId: string): Promise<void> {
  const { row, ctx } = await guarded(await perfCycles.byId(cycleId), session, 'Ciclo não encontrado.');
  requireAppRole(ctx, 'ADMIN');
  await perfReviews.remove(await perfReviews.listWhere(ctx.orgId, { ciclo_id: cycleId }));
  await perfCycles.remove([row]);
}

/* ------------------------------------------------------------------------------------------- avaliações */

const evalOf = (json: string): PerfEvaluation | null => (json ? parse<PerfEvaluation | null>(json, null) : null);

function summary(ctx: Ctx, row: PerfReviewRow, cycle: PerfCycleRow): PerfReviewSummary {
  const d = row.data;
  const self = evalOf(d.auto);
  const manager = evalOf(d.gestor);
  const closed = cycle.data.status === 'CLOSED';
  // Resultado: quem avalia vê sempre; a pessoa só com o ciclo encerrado; acima e Administrador, depois de enviado.
  const seesResult = !!manager?.submitted && (evaluatesAsManager(ctx, d.pessoa_id) || ctx.admin || isAbove(ctx, d.pessoa_id) || (isSelf(ctx, d.pessoa_id) && closed));
  return {
    id: d.id,
    cycleId: cycle.data.id,
    cycleName: cycle.data.nome,
    cycleStatus: cycle.data.status as PerfCycleStatus,
    personId: d.pessoa_id,
    personName: nameOf(ctx, d.pessoa_id),
    personEmail: emailOf(ctx, d.pessoa_id),
    managerId: ctx.byId.get(d.pessoa_id)?.data.gestor_id || null,
    goals: parse<PerfGoal[]>(d.metas, []).length,
    selfSubmitted: !!self?.submitted,
    managerSubmitted: !!manager?.submitted,
    result: seesResult ? manager!.overall : null,
  };
}

function toReview(ctx: Ctx, row: PerfReviewRow, cycle: PerfCycleRow): PerfReview {
  const d = row.data;
  const self = evalOf(d.auto);
  const manager = evalOf(d.gestor);
  const mine = isSelf(ctx, d.pessoa_id);
  const evaluator = evaluatesAsManager(ctx, d.pessoa_id);
  const status = cycle.data.status;
  return {
    ...summary(ctx, row, cycle),
    pillars: parse<string[]>(cycle.data.pilares, []),
    goalList: parse<PerfGoal[]>(d.metas, []),
    // A autoavaliação: a pessoa sempre; os outros depois de enviada.
    self: mine || self?.submitted ? self : null,
    // A do gestor: quem avalia sempre; a pessoa quando o ciclo encerra; acima/Administrador depois de enviada.
    manager: evaluator ? manager : mine ? (status === 'CLOSED' && manager?.submitted ? manager : null) : manager?.submitted ? manager : null,
    isSelf: mine,
    isManager: evaluator,
    canEditGoals: status !== 'CLOSED' && status !== 'DRAFT' && ((status === 'GOALS' && (mine || evaluator)) || ctx.admin),
  };
}

async function requireReview(session: AuthSession, reviewId: string) {
  const { row, ctx } = await guarded(await perfReviews.byId(reviewId), session, 'Avaliação não encontrada.');
  if (!seesPerson(ctx, row.data.pessoa_id)) throw new PublicError('Avaliação não encontrada.');
  const cycle = (await perfCycles.byId(row.data.ciclo_id))!;
  return { row, ctx, cycle };
}

export async function getPerfReview(session: AuthSession, reviewId: string): Promise<PerfReview> {
  const { row, ctx, cycle } = await requireReview(session, reviewId);
  return toReview(ctx, row, cycle);
}

export async function savePerfGoals(session: AuthSession, reviewId: string, goals: PerfGoal[]): Promise<PerfReview> {
  const { row, ctx, cycle } = await requireReview(session, reviewId);
  if (!toReview(ctx, row, cycle).canEditGoals) throw new PublicError(cycle.data.status === 'GOALS' ? 'Só a pessoa ou o gestor dela define as metas.' : 'As metas se definem na etapa de metas.');
  if (!Array.isArray(goals) || goals.length > PERF_LIMITS.goals) throw new PublicError(`No máximo ${PERF_LIMITS.goals} metas.`);
  const clean = goals
    .map((g) => ({
      id: typeof g?.id === 'string' && /^[\w-]{1,40}$/.test(g.id) ? g.id : uuid(),
      title: String(g?.title ?? '').replace(/\s+/g, ' ').trim(),
      description: String(g?.description ?? '').trim(),
    }))
    .filter((g) => g.title);
  if (clean.some((g) => g.title.length > PERF_LIMITS.goalTitle || g.description.length > PERF_LIMITS.text)) throw new PublicError('Meta longa demais.');
  await withScriptLock(async () => {
    const fresh = (await perfReviews.byId(reviewId))!;
    await perfReviews.update(fresh, { metas: JSON.stringify(clean), atualizado_em: now() });
  }, `perf.${reviewId}`);
  return toReview(ctx, (await perfReviews.byId(reviewId))!, cycle);
}

function cleanEvaluation(input: PerfEvaluation, pillars: string[], goals: PerfGoal[], submit: boolean): PerfEvaluation {
  const rating = (v: unknown): PerfRating | null => (typeof v === 'string' && RATINGS.has(v) ? (v as PerfRating) : null);
  const pick = (source: unknown, keys: string[]) => {
    const out: Record<string, PerfRating> = {};
    const obj = source && typeof source === 'object' ? (source as Record<string, unknown>) : {};
    for (const k of keys) {
      const r = rating(obj[k]);
      if (r) out[k] = r;
    }
    return out;
  };
  const text = (v: unknown) => {
    const t = String(v ?? '').trim();
    if (t.length > PERF_LIMITS.text) throw new PublicError(`Texto com no máximo ${PERF_LIMITS.text} caracteres.`);
    return t;
  };
  const out: PerfEvaluation = {
    pillars: pick(input?.pillars, pillars),
    goals: pick(input?.goals, goals.map((g) => g.id)),
    strengths: text(input?.strengths),
    improvements: text(input?.improvements),
    overall: rating(input?.overall),
    submitted: submit,
    submittedAt: submit ? now() : '',
  };
  if (submit) {
    if (Object.keys(out.pillars).length < pillars.length) throw new PublicError('Dê um conceito para cada pilar antes de enviar.');
    if (Object.keys(out.goals).length < goals.length) throw new PublicError('Dê um conceito para cada meta antes de enviar.');
    if (!out.overall) throw new PublicError('Escolha o conceito geral antes de enviar.');
  }
  return out;
}

export async function savePerfEvaluation(session: AuthSession, reviewId: string, as: 'SELF' | 'MANAGER', evaluation: PerfEvaluation, submit: boolean): Promise<PerfReview> {
  const { row, ctx, cycle } = await requireReview(session, reviewId);
  if (cycle.data.status !== 'REVIEW') throw new PublicError('A avaliação está fechada nesta etapa do ciclo.');
  if (as === 'SELF' ? !isSelf(ctx, row.data.pessoa_id) : !evaluatesAsManager(ctx, row.data.pessoa_id)) {
    throw new PublicError(as === 'SELF' ? 'Só a própria pessoa faz a autoavaliação.' : 'Só o gestor da pessoa (pela ficha do RH) faz esta avaliação.');
  }
  const column = as === 'SELF' ? 'auto' : 'gestor';
  await withScriptLock(async () => {
    const fresh = (await perfReviews.byId(reviewId))!;
    if (evalOf(fresh.data[column])?.submitted) throw new PublicError('Essa avaliação já foi enviada.');
    const clean = cleanEvaluation(evaluation, parse<string[]>(cycle.data.pilares, []), parse<PerfGoal[]>(fresh.data.metas, []), submit);
    await perfReviews.update(fresh, { [column]: JSON.stringify(clean), ...(as === 'MANAGER' ? { gestor_por: ctx.email } : {}), atualizado_em: now() });
  }, `perf.${reviewId}`);
  if (submit && as === 'SELF') {
    const manager = ctx.byId.get(ctx.byId.get(row.data.pessoa_id)?.data.gestor_id ?? '')?.data.email;
    if (manager) await notify(ctx.orgId, [manager], { kind: 'desempenho', title: `${nameOf(ctx, row.data.pessoa_id)} enviou a autoavaliação`, body: cycle.data.nome, path: `/o/${ctx.org.data.chave}/desempenho/avaliacoes/${reviewId}`, tag: `perf.${reviewId}` });
  }
  return toReview(ctx, (await perfReviews.byId(reviewId))!, cycle);
}

async function cycleDetail(ctx: Ctx, cycle: PerfCycleRow): Promise<PerfCycleDetail> {
  const rows = await perfReviews.listWhere(ctx.orgId, { ciclo_id: cycle.data.id });
  return {
    cycle: toCycle(cycle),
    reviews: rows
      .filter((r) => seesPerson(ctx, r.data.pessoa_id))
      .map((r) => summary(ctx, r, cycle))
      .sort((a, b) => a.personName.localeCompare(b.personName, 'pt-BR')),
    canManage: ctx.admin,
  };
}

export async function getPerfCycle(session: AuthSession, cycleId: string): Promise<PerfCycleDetail> {
  const { row, ctx } = await guarded(await perfCycles.byId(cycleId), session, 'Ciclo não encontrado.');
  if (row.data.status === 'DRAFT' && !ctx.admin) throw new PublicError('Ciclo não encontrado.');
  return cycleDetail(ctx, row);
}

/* --------------------------------------------------------------------------------------------- feedbacks */

function seesFeedback(ctx: Ctx, row: PerfFeedbackRow): boolean {
  return row.data.visibilidade === 'PUBLIC' || row.data.autor === ctx.email || seesPerson(ctx, row.data.pessoa_id);
}

function toFeedback(ctx: Ctx, row: PerfFeedbackRow, names: Map<string, string>): PerfFeedback {
  const d = row.data;
  return {
    id: d.id,
    personId: d.pessoa_id,
    personName: nameOf(ctx, d.pessoa_id),
    kind: d.tipo as PerfFeedback['kind'],
    text: d.texto,
    author: d.autor,
    authorName: names.get(d.autor) || d.autor.split('@')[0]!,
    clientName: d.cliente_nome,
    clientCompany: d.cliente_empresa,
    visibility: d.visibilidade === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    requestId: d.pedido_id || null,
    createdAt: d.criado_em,
    canDelete: d.autor === ctx.email || ctx.admin,
  };
}

function toRequest(ctx: Ctx, row: PerfRequestRow): PerfRequest {
  const answered = new Set(parse<string[]>(row.data.respondidos, []));
  return {
    id: row.data.id,
    personId: row.data.pessoa_id,
    personName: nameOf(ctx, row.data.pessoa_id),
    question: row.data.pergunta,
    asked: parse<string[]>(row.data.convidados, []).map((id) => ({ personId: id, name: nameOf(ctx, id), answered: answered.has(id) })),
    createdAt: row.data.criado_em,
  };
}

export async function givePerfFeedback(session: AuthSession, orgId: string, input: PerfFeedbackInput): Promise<PerfFeedback> {
  const ctx = await context(session, orgId);
  const target = ctx.byId.get(input.personId);
  if (!target) throw new PublicError('Pessoa não encontrada.');
  if (isSelf(ctx, input.personId)) throw new PublicError('Feedback é para outra pessoa.');
  const kind = PERF_FEEDBACK_KINDS.find((k) => k.value === input.kind)?.value;
  if (!kind) throw new PublicError('Tipo de feedback inválido.');
  if (kind === 'CLIENT') requireAppRole(ctx, 'EDITOR');
  const text = String(input.text ?? '').trim();
  if (!text) throw new PublicError('Escreva o feedback.');
  if (text.length > PERF_LIMITS.feedback) throw new PublicError(`Feedback com no máximo ${PERF_LIMITS.feedback} caracteres.`);
  const clientName = kind === 'CLIENT' ? String(input.clientName ?? '').trim().slice(0, 80) : '';
  if (kind === 'CLIENT' && !clientName) throw new PublicError('Informe quem é o cliente.');
  // Ponto de melhoria nunca é público.
  const visibility = kind !== 'IMPROVE' && input.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE';
  let requestId = '';
  if (input.requestId) {
    await withScriptLock(async () => {
      const req = await perfRequests.byId(input.requestId!);
      const asked = req ? parse<string[]>(req.data.convidados, []) : [];
      const answered = req ? parse<string[]>(req.data.respondidos, []) : [];
      if (!req || req.data.org_id !== orgId || !ctx.me || !asked.includes(ctx.me.data.id) || req.data.pessoa_id !== input.personId) throw new PublicError('Pedido não encontrado.');
      if (answered.includes(ctx.me.data.id)) throw new PublicError('Você já respondeu este pedido.');
      await perfRequests.update(req, { respondidos: JSON.stringify([...answered, ctx.me.data.id]) });
      requestId = req.data.id;
    }, `perf.req.${input.requestId}`);
  }
  const id = uuid();
  await perfFeedbacks.insert({
    id,
    org_id: orgId,
    pessoa_id: input.personId,
    tipo: kind,
    texto: text,
    autor: ctx.email,
    cliente_nome: clientName,
    cliente_empresa: kind === 'CLIENT' ? String(input.clientCompany ?? '').trim().slice(0, 80) : '',
    visibilidade: visibility,
    pedido_id: requestId,
    criado_em: now(),
  });
  if (target.data.email) {
    const label = PERF_FEEDBACK_KINDS.find((k) => k.value === kind)!.label;
    await notify(orgId, [target.data.email], { kind: 'desempenho', title: `Novo feedback: ${label.toLowerCase()}`, body: kind === 'CLIENT' ? `Client input de ${clientName}` : `De ${session.user.name}`, path: `/o/${ctx.org.data.chave}/desempenho/feedbacks`, tag: `perf.fb.${id}` }, ctx.email);
  }
  return toFeedback(ctx, (await perfFeedbacks.byId(id))!, await userNames());
}

export async function deletePerfFeedback(session: AuthSession, feedbackId: string): Promise<void> {
  const { row, ctx } = await guarded(await perfFeedbacks.byId(feedbackId), session, 'Feedback não encontrado.');
  if (!seesFeedback(ctx, row)) throw new PublicError('Feedback não encontrado.');
  if (row.data.autor !== ctx.email && !ctx.admin) throw new PublicError('Só quem escreveu ou o Administrador do app apaga.');
  await perfFeedbacks.remove([row]);
}

export async function requestPerfFeedback(session: AuthSession, orgId: string, askedPersonIds: string[], question: string): Promise<PerfRequest> {
  const ctx = await context(session, orgId);
  if (!ctx.me) throw new PublicError('Você ainda não tem ficha no RH: peça ao Administrador do RH para cadastrar o seu e-mail.');
  const asked = [...new Set(askedPersonIds)].filter((id) => id !== ctx.me!.data.id);
  if (!asked.length) throw new PublicError('Escolha para quem pedir.');
  if (asked.length > PERF_LIMITS.asked) throw new PublicError(`Peça para no máximo ${PERF_LIMITS.asked} pessoas por vez.`);
  if (asked.some((id) => !ctx.byId.get(id)?.data.email)) throw new PublicError('Só dá para pedir a quem tem ficha ligada a um login.');
  const text = String(question ?? '').trim();
  if (text.length > PERF_LIMITS.question) throw new PublicError(`Pergunta com no máximo ${PERF_LIMITS.question} caracteres.`);
  const id = uuid();
  await perfRequests.insert({ id, org_id: orgId, pessoa_id: ctx.me.data.id, pedido_por: ctx.email, pergunta: text, convidados: JSON.stringify(asked), respondidos: '[]', criado_em: now() });
  await notify(orgId, asked.map((a) => ctx.byId.get(a)!.data.email), { kind: 'desempenho', title: `${ctx.me.data.nome} pediu o seu feedback`, body: text || 'Responda pelo Desempenho', path: `/o/${ctx.org.data.chave}/desempenho`, tag: `perf.req.${id}` }, ctx.email);
  return toRequest(ctx, (await perfRequests.byId(id))!);
}

export async function dismissPerfRequest(session: AuthSession, requestId: string): Promise<void> {
  const { row, ctx } = await guarded(await perfRequests.byId(requestId), session, 'Pedido não encontrado.');
  if (row.data.pedido_por === ctx.email || ctx.admin) {
    await perfRequests.remove([row]);
    return;
  }
  const asked = parse<string[]>(row.data.convidados, []);
  if (!ctx.me || !asked.includes(ctx.me.data.id)) throw new PublicError('Pedido não encontrado.');
  await withScriptLock(async () => {
    const fresh = await perfRequests.byId(requestId);
    if (fresh) await perfRequests.update(fresh, { convidados: JSON.stringify(parse<string[]>(fresh.data.convidados, []).filter((id) => id !== ctx.me!.data.id)) });
  }, `perf.req.${requestId}`);
}

/* ------------------------------------------------------------------------------------------- telas */

export async function getPerformance(session: AuthSession, orgId: string): Promise<PerfHome> {
  const access = await requireOrgApp(session, orgId, APP);
  const hasHr = enabledApps(access.org).includes('rh');
  if (!hasHr) {
    return { cycles: [], mine: [], team: [], requestsToMe: [], myRequests: [], received: [], given: [], people: [], meId: null, canManage: access.appRole === 'ADMIN', hasHr };
  }
  const ctx = await context(session, orgId);
  const [cycles, requests, names] = await Promise.all([visibleCycles(ctx), perfRequests.list(orgId), userNames()]);
  const cycleById = new Map(cycles.map((c) => [c.data.id, c] as const));
  const meId = ctx.me?.data.id ?? null;
  const teamIds = ctx.people.filter((p) => meId && p.data.gestor_id === meId).map((p) => p.data.id);
  const reviewRows = (await Promise.all([meId, ...teamIds].filter(Boolean).map((pid) => perfReviews.listWhere(orgId, { pessoa_id: pid! })))).flat();
  const summaries = reviewRows.filter((r) => cycleById.has(r.data.ciclo_id)).map((r) => summary(ctx, r, cycleById.get(r.data.ciclo_id)!));
  const [received, given] = await Promise.all([meId ? perfFeedbacks.listWhere(orgId, { pessoa_id: meId }) : Promise.resolve([]), perfFeedbacks.listWhere(orgId, { autor: ctx.email })]);
  const newest = (a: PerfFeedbackRow, b: PerfFeedbackRow) => b.data.criado_em.localeCompare(a.data.criado_em);
  return {
    cycles: cycles.map(toCycle),
    mine: summaries.filter((s) => s.personId === meId),
    team: summaries.filter((s) => s.personId !== meId).sort((a, b) => a.personName.localeCompare(b.personName, 'pt-BR')),
    requestsToMe: requests
      .filter((r) => meId && parse<string[]>(r.data.convidados, []).includes(meId) && !parse<string[]>(r.data.respondidos, []).includes(meId))
      .map((r) => toRequest(ctx, r)),
    myRequests: requests.filter((r) => r.data.pedido_por === ctx.email).map((r) => toRequest(ctx, r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    received: received.sort(newest).slice(0, 50).map((r) => toFeedback(ctx, r, names)),
    given: given.sort(newest).slice(0, 50).map((r) => toFeedback(ctx, r, names)),
    people: ctx.people
      .filter((p) => p.data.ativo !== 'NAO')
      .map((p) => ({ id: p.data.id, name: p.data.nome, email: p.data.email || null, managerId: p.data.gestor_id || null, jobTitle: p.data.cargo }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    meId,
    canManage: ctx.admin,
    hasHr,
  };
}

/** Aba Desempenho da ficha do RH: feedbacks que posso ver, avaliações e pedidos da pessoa. */
export async function getPerfPerson(session: AuthSession, personId: string): Promise<PerfPersonView> {
  const person = await hrPeople.byId(personId);
  const { ctx } = await guarded(person, session, 'Pessoa não encontrada.');
  const [feedbacks, reviews, requests, cycles, names] = await Promise.all([
    perfFeedbacks.listWhere(ctx.orgId, { pessoa_id: personId }),
    seesPerson(ctx, personId) ? perfReviews.listWhere(ctx.orgId, { pessoa_id: personId }) : Promise.resolve([]),
    isSelf(ctx, personId) || ctx.admin ? perfRequests.listWhere(ctx.orgId, { pessoa_id: personId }) : Promise.resolve([]),
    visibleCycles(ctx),
    userNames(),
  ]);
  const cycleById = new Map(cycles.map((c) => [c.data.id, c] as const));
  return {
    feedbacks: feedbacks
      .filter((f) => seesFeedback(ctx, f))
      .sort((a, b) => b.data.criado_em.localeCompare(a.data.criado_em))
      .map((f) => toFeedback(ctx, f, names)),
    reviews: reviews
      .filter((r) => cycleById.has(r.data.ciclo_id))
      .map((r) => summary(ctx, r, cycleById.get(r.data.ciclo_id)!))
      .sort((a, b) => (cycleById.get(b.cycleId)!.data.inicio ?? '').localeCompare(cycleById.get(a.cycleId)!.data.inicio ?? '')),
    requests: requests.map((r) => toRequest(ctx, r)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}
