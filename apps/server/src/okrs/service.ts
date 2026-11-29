import {
  OKR_CONFIDENCE,
  OKR_LEVELS,
  OKR_LIMITS,
  OKR_METRICS,
  type AppRole,
  type AuthSession,
  type OkrCheckIn,
  type OkrCheckInInput,
  type OkrConfidence,
  type OkrCycle,
  type OkrInitiative,
  type OkrKeyResult,
  type OkrKeyResultInput,
  type OkrLevel,
  type OkrMetric,
  type OkrObjective,
  type OkrObjectiveDetail,
  type OkrObjectiveInput,
  type OkrOverview,
  type OkrPerson,
} from '@smarthub/shared';
import { listOrgMembers, okrCheckIns, okrCycles, okrKeyResults, okrObjectives, userNames, type OkrKeyResultRow, type OkrObjectiveRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { notify } from '../notifications/service';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/** App OKRs. Ver docs/superpowers/specs/2026-11-29-okrs-design.md. */

const APP = 'okrs';
const OBJECTIVE_NOT_FOUND = 'Objetivo não encontrado.';
const now = () => new Date().toISOString();
const num = (value: string) => Number(value) || 0;

function parse<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

async function access(session: AuthSession, orgId: string, min: AppRole = 'VIEWER'): Promise<AppAccess & { email: string }> {
  const a = await requireOrgApp(session, orgId, APP);
  requireAppRole(a, min);
  return { ...a, email: session.user.email.toLowerCase() };
}

/** Acha o registro e confere o acesso à org dele ("não é sua" = "não existe"). */
async function guarded<T extends { data: { org_id: string } }>(row: T | null, session: AuthSession, notFound: string, min: AppRole = 'VIEWER') {
  if (!row) throw new PublicError(notFound);
  try {
    return { row, who: await access(session, row.data.org_id, min) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(notFound);
    throw error;
  }
}

async function people(orgId: string, extra: string[] = []): Promise<OkrPerson[]> {
  const [names, members] = await Promise.all([userNames(), listOrgMembers(orgId)]);
  const emails = new Set([...members.map((m) => m.data.email.toLowerCase()), ...extra.filter(Boolean)]);
  return [...emails].map((email) => ({ email, name: names.get(email) || email.split('@')[0]! })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/* ------------------------------------------------------------------------------------------- conversão */

const isConfidence = (v: unknown): v is OkrConfidence => OKR_CONFIDENCE.some((c) => c.value === v);
const isMetric = (v: unknown): v is OkrMetric => OKR_METRICS.some((m) => m.value === v);
const isLevel = (v: unknown): v is OkrLevel => OKR_LEVELS.some((l) => l.value === v);

function toKeyResult(row: OkrKeyResultRow): OkrKeyResult {
  const d = row.data;
  return {
    id: d.id,
    objectiveId: d.objetivo_id,
    title: d.titulo,
    metric: isMetric(d.tipo) ? d.tipo : 'NUMBER',
    startValue: num(d.inicial),
    target: num(d.meta),
    current: num(d.atual),
    unit: d.unidade,
    owner: d.dono || null,
    confidence: isConfidence(d.confianca) ? d.confianca : 'ON_TRACK',
    updatedAt: d.atualizado_em || d.criado_em,
  };
}

const canEditObjective = (row: OkrObjectiveRow, who: AppAccess & { email: string }) =>
  who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && (row.data.criado_por === who.email || row.data.dono === who.email));

function toObjective(row: OkrObjectiveRow, krs: OkrKeyResultRow[], who: AppAccess & { email: string }): OkrObjective {
  const d = row.data;
  return {
    id: d.id,
    cycleId: d.ciclo_id,
    title: d.titulo,
    description: d.descricao,
    level: isLevel(d.nivel) ? d.nivel : 'COMPANY',
    team: d.time,
    owner: d.dono || null,
    parentId: d.pai_id || null,
    initiatives: parse<OkrInitiative[]>(d.iniciativas, []),
    keyResults: krs
      .filter((k) => k.data.objetivo_id === d.id)
      .sort((a, b) => num(a.data.ordem) - num(b.data.ordem))
      .map(toKeyResult),
    createdBy: d.criado_por,
    createdAt: d.criado_em,
    canEdit: canEditObjective(row, who),
  };
}

async function objectiveOf(row: OkrObjectiveRow, who: AppAccess & { email: string }): Promise<OkrObjective> {
  return toObjective(row, await okrKeyResults.listWhere(row.data.org_id, { objetivo_id: row.data.id }), who);
}

/* --------------------------------------------------------------------------------------------- leitura */

export async function getOkrs(session: AuthSession, orgId: string): Promise<OkrOverview> {
  const who = await access(session, orgId);
  const [cycles, objectives, krs] = await Promise.all([okrCycles.list(orgId), okrObjectives.list(orgId), okrKeyResults.list(orgId)]);
  const list = objectives.map((o) => toObjective(o, krs, who));
  return {
    cycles: cycles.map((c) => ({ id: c.data.id, name: c.data.nome, start: c.data.inicio, end: c.data.fim })).sort((a, b) => a.start.localeCompare(b.start)),
    objectives: list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    people: await people(orgId, [who.email, ...list.flatMap((o) => [o.owner ?? '', ...o.keyResults.map((k) => k.owner ?? '')])]),
  };
}

export async function getOkrObjective(session: AuthSession, objectiveId: string): Promise<OkrObjectiveDetail> {
  const { row, who } = await guarded(await okrObjectives.byId(objectiveId), session, OBJECTIVE_NOT_FOUND);
  const [objective, checks, names] = await Promise.all([objectiveOf(row, who), okrCheckIns.listWhere(row.data.org_id, { objetivo_id: objectiveId }), userNames()]);
  return {
    objective,
    checkIns: checks
      .map(
        (c): OkrCheckIn => ({
          id: c.data.id,
          keyResultId: c.data.kr_id,
          value: num(c.data.valor),
          confidence: isConfidence(c.data.confianca) ? c.data.confianca : 'ON_TRACK',
          note: c.data.nota,
          author: c.data.autor,
          authorName: names.get(c.data.autor) || c.data.autor.split('@')[0] || '',
          createdAt: c.data.criado_em,
        }),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

/* ----------------------------------------------------------------------------------------------- ciclos */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function saveOkrCycle(session: AuthSession, orgId: string, input: OkrCycle): Promise<OkrCycle> {
  await access(session, orgId, 'ADMIN');
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > OKR_LIMITS.cycleName) throw new PublicError(`Dê um nome ao ciclo (até ${OKR_LIMITS.cycleName} caracteres).`);
  if (!DATE.test(String(input.start)) || !DATE.test(String(input.end))) throw new PublicError('Datas do ciclo inválidas.');
  if (input.end < input.start) throw new PublicError('O ciclo termina antes de começar.');
  if (input.id) {
    const row = await okrCycles.byId(input.id);
    if (!row || row.data.org_id !== orgId) throw new PublicError('Ciclo não encontrado.');
    await okrCycles.update(row, { nome: name, inicio: input.start, fim: input.end });
    return { id: row.data.id, name, start: input.start, end: input.end };
  }
  const id = uuid();
  await okrCycles.insert({ id, org_id: orgId, nome: name, inicio: input.start, fim: input.end, criado_em: now(), criado_por: session.user.email.toLowerCase() });
  return { id, name, start: input.start, end: input.end };
}

export async function deleteOkrCycle(session: AuthSession, cycleId: string): Promise<void> {
  const { row } = await guarded(await okrCycles.byId(cycleId), session, 'Ciclo não encontrado.', 'ADMIN');
  if (await okrObjectives.countWhere(row.data.org_id, { ciclo_id: cycleId })) throw new PublicError('O ciclo tem objetivos: mova ou exclua os objetivos antes.');
  await okrCycles.remove([row]);
}

/* -------------------------------------------------------------------------------------------- objetivos */

function cleanText(value: unknown, max: number, what: string, required = true): string {
  const text = String(value ?? '').trim();
  if (required && !text) throw new PublicError(`Preencha ${what}.`);
  if (text.length > max) throw new PublicError(`${what[0]!.toUpperCase()}${what.slice(1)} com no máximo ${max} caracteres.`);
  return text;
}

async function cleanOwner(orgId: string, value: unknown, current = ''): Promise<string> {
  if (!value) return '';
  const email = String(value).toLowerCase();
  if (email === current) return email;
  if (!(await people(orgId)).some((p) => p.email === email)) throw new PublicError(`${email} não é membro da organização.`);
  return email;
}

async function objectiveColumns(orgId: string, input: OkrObjectiveInput, selfId: string | null, current?: OkrObjectiveRow) {
  const cycle = await okrCycles.byId(String(input?.cycleId ?? ''));
  if (!cycle || cycle.data.org_id !== orgId) throw new PublicError('Ciclo não encontrado.');
  if (!isLevel(input.level)) throw new PublicError('Nível inválido.');
  let parentId = '';
  if (input.parentId) {
    const parent = await okrObjectives.byId(String(input.parentId));
    if (!parent || parent.data.org_id !== orgId) throw new PublicError('Objetivo de cima não encontrado.');
    // Sem ciclos: subir a partir do pai não pode chegar neste objetivo.
    for (let p: OkrObjectiveRow | null = parent, hops = 0; p && hops < 50; hops++) {
      if (p.data.id === selfId) throw new PublicError('Um objetivo não pode se alinhar a ele mesmo nem a um que está abaixo dele.');
      p = p.data.pai_id ? await okrObjectives.byId(p.data.pai_id) : null;
    }
    parentId = parent.data.id;
  }
  const initiatives = Array.isArray(input.initiatives) ? input.initiatives : [];
  if (initiatives.length > OKR_LIMITS.initiatives) throw new PublicError(`No máximo ${OKR_LIMITS.initiatives} iniciativas.`);
  return {
    ciclo_id: cycle.data.id,
    titulo: cleanText(input.title, OKR_LIMITS.title, 'o objetivo'),
    descricao: cleanText(input.description, OKR_LIMITS.description, 'a descrição', false),
    nivel: input.level,
    time: input.level === 'TEAM' ? cleanText(input.team, OKR_LIMITS.team, 'o time', false) : '',
    dono: await cleanOwner(orgId, input.owner, current?.data.dono),
    pai_id: parentId,
    iniciativas: JSON.stringify(
      initiatives.map((i) => ({ id: typeof i?.id === 'string' && i.id ? i.id.slice(0, 40) : uuid().slice(0, 8), title: cleanText(i?.title, OKR_LIMITS.title, 'a iniciativa'), done: i?.done === true })),
    ),
  };
}

export async function createOkrObjective(session: AuthSession, orgId: string, input: OkrObjectiveInput): Promise<OkrObjective> {
  const who = await access(session, orgId, 'EDITOR');
  const id = uuid();
  const at = now();
  await okrObjectives.insert({ id, org_id: orgId, ...(await objectiveColumns(orgId, input, id)), criado_em: at, criado_por: who.email, atualizado_em: at });
  return objectiveOf((await okrObjectives.byId(id))!, who);
}

async function requireEditable(session: AuthSession, objectiveId: string) {
  const { row, who } = await guarded(await okrObjectives.byId(objectiveId), session, OBJECTIVE_NOT_FOUND, 'EDITOR');
  if (!canEditObjective(row, who)) throw new PublicError('Só quem criou, o dono do objetivo ou o Administrador do app pode mudá-lo.');
  return { row, who };
}

export async function updateOkrObjective(session: AuthSession, objectiveId: string, input: OkrObjectiveInput): Promise<OkrObjective> {
  const { row, who } = await requireEditable(session, objectiveId);
  await okrObjectives.update(row, { ...(await objectiveColumns(row.data.org_id, input, objectiveId, row)), atualizado_em: now() });
  return objectiveOf((await okrObjectives.byId(objectiveId))!, who);
}

export async function deleteOkrObjective(session: AuthSession, objectiveId: string): Promise<void> {
  const { row } = await requireEditable(session, objectiveId);
  const orgId = row.data.org_id;
  await withScriptLock(async () => {
    // Os alinhados a ele ficam, sem objetivo de cima.
    for (const child of await okrObjectives.listWhere(orgId, { pai_id: objectiveId })) await okrObjectives.update(child, { pai_id: '' });
    await okrCheckIns.remove(await okrCheckIns.listWhere(orgId, { objetivo_id: objectiveId }));
    await okrKeyResults.remove(await okrKeyResults.listWhere(orgId, { objetivo_id: objectiveId }));
    const again = await okrObjectives.byId(objectiveId);
    if (again) await okrObjectives.remove([again]);
  });
}

/* --------------------------------------------------------------------------------------- resultados-chave */

function cleanNumber(value: unknown, what: string): string {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new PublicError(`${what} inválido.`);
  return String(n);
}

export async function saveOkrKeyResult(session: AuthSession, objectiveId: string, keyResultId: string | null, input: OkrKeyResultInput): Promise<OkrObjective> {
  const { row, who } = await requireEditable(session, objectiveId);
  const orgId = row.data.org_id;
  if (!isMetric(input?.metric)) throw new PublicError('Tipo de medida inválido.');
  const milestone = input.metric === 'MILESTONE';
  const columns = {
    titulo: cleanText(input.title, OKR_LIMITS.title, 'o resultado-chave'),
    tipo: input.metric,
    inicial: milestone ? '0' : cleanNumber(input.startValue, 'Valor inicial'),
    meta: milestone ? '1' : cleanNumber(input.target, 'Meta'),
    unidade: milestone ? '' : cleanText(input.unit, 20, 'a unidade', false),
    dono: await cleanOwner(orgId, input.owner),
  };
  if (!milestone && columns.inicial === columns.meta) throw new PublicError('A meta precisa ser diferente do valor inicial.');
  await withScriptLock(async () => {
    const existing = await okrKeyResults.listWhere(orgId, { objetivo_id: objectiveId });
    if (keyResultId) {
      const kr = existing.find((k) => k.data.id === keyResultId);
      if (!kr) throw new PublicError('Resultado-chave não encontrado.');
      await okrKeyResults.update(kr, { ...columns, atualizado_em: now() });
      return;
    }
    if (existing.length >= OKR_LIMITS.keyResults) throw new PublicError(`No máximo ${OKR_LIMITS.keyResults} resultados-chave por objetivo.`);
    const at = now();
    await okrKeyResults.insert({
      id: uuid(),
      org_id: orgId,
      objetivo_id: objectiveId,
      ...columns,
      atual: columns.inicial,
      confianca: 'ON_TRACK',
      ordem: String(existing.length),
      criado_em: at,
      criado_por: who.email,
      atualizado_em: at,
    });
  }, `okr.${objectiveId}`);
  return objectiveOf(row, who);
}

async function requireKeyResult(session: AuthSession, keyResultId: string, min: AppRole) {
  const kr = await okrKeyResults.byId(keyResultId);
  const { row: objective, who } = await guarded(kr && (await okrObjectives.byId(kr.data.objetivo_id)), session, 'Resultado-chave não encontrado.', min);
  return { kr: kr!, objective, who };
}

export async function deleteOkrKeyResult(session: AuthSession, keyResultId: string): Promise<OkrObjective> {
  const { kr, objective, who } = await requireKeyResult(session, keyResultId, 'EDITOR');
  if (!canEditObjective(objective, who)) throw new PublicError('Só quem criou, o dono do objetivo ou o Administrador do app pode mudá-lo.');
  await okrCheckIns.remove(await okrCheckIns.listWhere(objective.data.org_id, { kr_id: keyResultId }));
  await okrKeyResults.remove([kr]);
  return objectiveOf(objective, who);
}

/** Check-in: qualquer Editor da org atualiza o valor e a confiança (o time inteiro acompanha). */
export async function checkInOkr(session: AuthSession, keyResultId: string, input: OkrCheckInInput): Promise<OkrObjectiveDetail> {
  const { kr, objective, who } = await requireKeyResult(session, keyResultId, 'EDITOR');
  if (!isConfidence(input?.confidence)) throw new PublicError('Confiança inválida.');
  const value = kr.data.tipo === 'MILESTONE' ? (Number(input.value) >= 1 ? '1' : '0') : cleanNumber(input.value, 'Valor');
  const note = cleanText(input.note, OKR_LIMITS.note, 'a nota', false);
  const at = now();
  await okrKeyResults.update(kr, { atual: value, confianca: input.confidence, atualizado_em: at });
  await okrCheckIns.insert({ id: uuid(), org_id: objective.data.org_id, kr_id: keyResultId, objetivo_id: objective.data.id, valor: value, confianca: input.confidence, nota: note, autor: who.email, criado_em: at });
  const risk = input.confidence === 'OFF_TRACK' ? ' (fora do rumo)' : input.confidence === 'AT_RISK' ? ' (em risco)' : '';
  await notify(
    objective.data.org_id,
    [objective.data.dono, kr.data.dono],
    { kind: 'okrs', title: `${session.user.name} fez check-in${risk}`, body: `${kr.data.titulo}${note ? ` · ${note}` : ''}`, path: `/o/${who.org.data.chave}/okrs/${objective.data.id}`, tag: `okr.${kr.data.id}` },
    who.email,
  );
  return getOkrObjective(session, objective.data.id);
}
