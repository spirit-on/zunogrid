import {
  RETRO_LIMITS,
  type AuthSession,
  type RetroAction,
  type RetroActionInput,
  type RetroActionItem,
  type RetroBoard,
  type RetroCard,
  type RetroColumn,
  type RetroInput,
  type RetroPerson,
  type RetroPhase,
  type RetroPoll,
  type RetroSettings,
  type RetroSummary,
} from '@smarthub/shared';
import {
  retroActions,
  retroCards,
  retros,
  type RetroActionRow,
  type RetroCardRow,
  type RetroRow,
  userNames,
} from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { liveChannel } from '../lib/live';
import { withScriptLock } from '../lib/lock';
import { activeMemberNames, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

const NOT_FOUND = 'Retrospectiva não encontrada.';
const CLOSED = 'Esta retrospectiva já foi concluída.';
const now = () => new Date().toISOString();

const PHASE_TO_SHEET: Record<RetroPhase, string> = { write: 'ESCREVER', vote: 'VOTAR', discuss: 'DISCUTIR', done: 'CONCLUIDA' };
const phaseOf = (value: string): RetroPhase =>
  (Object.entries(PHASE_TO_SHEET).find(([, sheet]) => sheet === value)?.[0] as RetroPhase | undefined) ?? 'write';

function parseJson<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

type Access = AppAccess & { email: string };
type Settings = Omit<RetroSettings, 'title'>;

async function access(session: AuthSession, orgId: string): Promise<Access> {
  return { ...await requireOrgApp(session, orgId, 'retro'), email: session.user.email.toLowerCase() };
}

const settingsOf = (row: RetroRow): Settings => {
  const o = parseJson<Partial<Settings>>(row.data.opcoes, {});
  return { votesPerPerson: typeof o.votesPerPerson === 'number' ? o.votesPerPerson : 5, hidden: o.hidden !== false, anonymous: o.anonymous === true };
};
/** Conduz: Administrador do app, ou quem criou (sendo pelo menos Editor). */
const canFacilitate = (row: RetroRow, who: Access) => who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && row.data.criado_por.toLowerCase() === who.email);

/** Acha a retro e confere o acesso ("não é sua" = "não existe"). */
async function requireRetro(session: AuthSession, id: string): Promise<{ row: RetroRow; who: Access }> {
  const row = await retros.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  try {
    return { row, who: await access(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
}

function requireFacilitator(row: RetroRow, who: Access) {
  if (!canFacilitate(row, who)) throw new PublicError('Só quem conduz a retrospectiva pode fazer isso.');
}

/* ------------------------------------------------- Versão e presença */

const live = liveChannel('retro');
const currentVersion = (id: string, orgId: string) => live.version(id, orgId);
const bump = (id: string, orgId: string) => live.bump(id, orgId);

/* ------------------------------------------------------------ Quadro */

const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

async function membersOf(orgId: string): Promise<RetroPerson[]> {
  return [...(await activeMemberNames(orgId))].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const votesOf = (row: RetroCardRow) => parseJson<Record<string, number>>(row.data.votos, {});
const cardsOf = (row: RetroRow) => retroCards.listWhere(row.data.org_id, { retro_id: row.data.id });
const actionsOf = (row: RetroRow) => retroActions.listWhere(row.data.org_id, { retro_id: row.data.id });
const byCreation = (a: { data: { criado_em: string } }, b: { data: { criado_em: string } }) => a.data.criado_em.localeCompare(b.data.criado_em);

function actionOf(a: RetroActionRow, names: Map<string, string>): RetroAction {
  return {
    id: a.data.id,
    text: a.data.texto,
    assignee: a.data.responsavel || null,
    assigneeName: a.data.responsavel ? nameOf(names, a.data.responsavel) : '',
    due: a.data.prazo,
    done: a.data.feita === 'SIM',
    cardId: a.data.cartao_id || null,
    doneAt: a.data.feita === 'SIM' ? a.data.feita_em : '',
  };
}

const itemOf = (a: RetroActionRow, retro: RetroRow | undefined, names: Map<string, string>): RetroActionItem => ({
  ...actionOf(a, names),
  retroId: a.data.retro_id,
  retroTitle: retro?.data.titulo ?? '',
  retroCreatedAt: retro?.data.criado_em ?? '',
});

/** Em aberto primeiro; depois por prazo (sem prazo no fim) e pela ordem de criação. */
const actionOrder = (a: RetroActionItem, b: RetroActionItem) =>
  Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999') || a.retroCreatedAt.localeCompare(b.retroCreatedAt);

async function boardFor(row: RetroRow, who: Access): Promise<RetroBoard> {
  const d = row.data;
  const phase = phaseOf(d.fase);
  const settings = settingsOf(row);
  const names = await userNames();
  let myTotal = 0;
  const cardRows = (await cardsOf(row)).sort(byCreation);
  const ids = new Set(cardRows.map((c) => c.data.id));
  const cards = cardRows.map((c): RetroCard => {
      const mine = c.data.autor.toLowerCase() === who.email;
      const hidden = phase === 'write' && settings.hidden && !mine;
      const votes = votesOf(c);
      const myVotes = votes[who.email] ?? 0;
      myTotal += myVotes;
      return {
        id: c.data.id,
        columnId: c.data.coluna_id,
        text: hidden ? '' : c.data.texto,
        hidden,
        mine,
        authorName: hidden || settings.anonymous ? '' : nameOf(names, c.data.autor),
        votes: phase === 'vote' ? null : Object.values(votes).reduce((sum, n) => sum + n, 0),
        myVotes,
        groupId: c.data.grupo && c.data.grupo !== c.data.id && ids.has(c.data.grupo) ? c.data.grupo : null,
        createdAt: c.data.criado_em,
      };
    });
  // Uma leitura de ações da org: as desta retro e as das anteriores (para revisar).
  const orgActions = (await retroActions.list(d.org_id)).sort(byCreation);
  const actions = orgActions.filter((a) => a.data.retro_id === d.id).map((a) => actionOf(a, names));
  const older = new Map((await retros.list(d.org_id, (r) => r.criado_em < d.criado_em)).map((r) => [r.data.id, r] as const));
  const previousActions = orgActions
    .filter((a) => older.has(a.data.retro_id) && (a.data.feita !== 'SIM' || a.data.feita_em >= d.criado_em))
    .map((a) => itemOf(a, older.get(a.data.retro_id), names))
    .sort(actionOrder)
    .slice(0, RETRO_LIMITS.previousActions);
  const facilitates = canFacilitate(row, who);
  return {
    id: d.id,
    organizationId: d.org_id,
    title: d.titulo,
    phase,
    columns: parseJson<RetroColumn[]>(d.colunas, []),
    ...settings,
    timerEndsAt: d.cronometro_fim && Date.parse(d.cronometro_fim) > Date.now() ? d.cronometro_fim : null,
    facilitatorName: nameOf(names, d.criado_por),
    canFacilitate: facilitates,
    canDelete: facilitates,
    cards,
    actions,
    previousActions,
    members: await membersOf(d.org_id),
    myVotesLeft: Math.max(0, settings.votesPerPerson - myTotal),
    createdAt: d.criado_em,
    version: await currentVersion(d.id, d.org_id),
  };
}

/** Grava sob lock, troca a versão (os outros recebem na próxima consulta) e devolve o quadro. */
async function mutate(row: RetroRow, who: Access, fn: () => Promise<unknown>): Promise<RetroBoard> {
  await withScriptLock(fn, `retro.${row.data.id}`);
  await bump(row.data.id, row.data.org_id);
  return await boardFor(await retros.byId(row.data.id) ?? row, who);
}

/* ----------------------------------------------------------- Retros */

export async function listRetros(session: AuthSession, orgId: string): Promise<RetroSummary[]> {
  const who = await access(session, orgId);
  const names = await userNames();
  const cards = new Map<string, number>();
  for (const c of (await retroCards.list(orgId))) cards.set(c.data.retro_id, (cards.get(c.data.retro_id) ?? 0) + 1);
  const open = new Map<string, number>();
  for (const a of (await retroActions.list(orgId, (a) => a.feita !== 'SIM'))) open.set(a.data.retro_id, (open.get(a.data.retro_id) ?? 0) + 1);
  return (await retros.list(orgId))
    .sort((a, b) => b.data.criado_em.localeCompare(a.data.criado_em))
    .map((row) => summaryOf(row, who, names, cards.get(row.data.id) ?? 0, open.get(row.data.id) ?? 0));
}

function summaryOf(row: RetroRow, who: Access, names: Map<string, string>, cardCount: number, openActions: number): RetroSummary {
  return {
    id: row.data.id,
    title: row.data.titulo,
    phase: phaseOf(row.data.fase),
    columns: parseJson<RetroColumn[]>(row.data.colunas, []).map((c) => c.name),
    cardCount,
    openActions,
    facilitatorName: nameOf(names, row.data.criado_por),
    canDelete: canFacilitate(row, who),
    createdAt: row.data.criado_em,
  };
}

export async function createRetro(session: AuthSession, orgId: string, input: RetroInput): Promise<RetroSummary> {
  const who = await access(session, orgId);
  requireAppRole(who, 'EDITOR');
  const id = uuid();
  const columns: RetroColumn[] = input.columns.map((name, i) => ({ id: `c${i + 1}`, name }));
  await withScriptLock(async () =>
    await retros.insert({
      id,
      org_id: orgId,
      titulo: input.title,
      colunas: JSON.stringify(columns),
      fase: PHASE_TO_SHEET.write,
      opcoes: JSON.stringify({ votesPerPerson: input.votesPerPerson, hidden: input.hidden, anonymous: input.anonymous }),
      cronometro_fim: '',
      criado_em: now(),
      criado_por: session.user.email,
      atualizado_em: now(),
    }),
  );
  return summaryOf((await retros.byId(id))!, who, await userNames(), 0, 0);
}

export async function pollRetro(session: AuthSession, id: string, version: string | null): Promise<RetroPoll> {
  const { row, who } = await requireRetro(session, id);
  const online = (await live.touch(id, row.data.org_id, { email: who.email, name: session.user.name || who.email.split('@')[0]! })).map((p) => p.name);
  const current = await currentVersion(id, row.data.org_id);
  return { version: current, board: version === current ? null : await boardFor(row, who), online };
}

export async function updateRetro(session: AuthSession, id: string, settings: RetroSettings): Promise<RetroBoard> {
  const { row, who } = await requireRetro(session, id);
  requireFacilitator(row, who);
  return await mutate(row, who, async () =>
    await retros.update(row, {
      titulo: settings.title,
      opcoes: JSON.stringify({ votesPerPerson: settings.votesPerPerson, hidden: settings.hidden, anonymous: settings.anonymous }),
      atualizado_em: now(),
    }),
  );
}

export async function setRetroPhase(session: AuthSession, id: string, phase: RetroPhase): Promise<RetroBoard> {
  const { row, who } = await requireRetro(session, id);
  requireFacilitator(row, who);
  return await mutate(row, who, async () =>
    await retros.update(row, { fase: PHASE_TO_SHEET[phase], atualizado_em: now(), ...(phase === 'done' ? { cronometro_fim: '' } : {}) }),
  );
}

export async function setRetroTimer(session: AuthSession, id: string, minutes: number | null): Promise<RetroBoard> {
  const { row, who } = await requireRetro(session, id);
  requireFacilitator(row, who);
  const end = minutes ? new Date(Date.now() + minutes * 60_000).toISOString() : '';
  return await mutate(row, who, async () => await retros.update(row, { cronometro_fim: end }));
}

export async function deleteRetro(session: AuthSession, id: string): Promise<void> {
  const { row, who } = await requireRetro(session, id);
  if (!canFacilitate(row, who)) throw new PublicError('Só quem conduz a retrospectiva (ou administradores deste app) pode excluí-la.');
  await withScriptLock(async () => {
    const again = await retros.byId(id);
    if (!again) return;
    await retroActions.remove(await actionsOf(again));
    await retroCards.remove(await cardsOf(again));
    await retros.remove([again]);
  });
  await bump(id, row.data.org_id);
  await bumpNewer(row);
}

/* ---------------------------------------------------------- Cartões */

async function requireCard(session: AuthSession, cardId: string): Promise<{ card: RetroCardRow; row: RetroRow; who: Access }> {
  const card = await retroCards.byId(cardId);
  if (!card) throw new PublicError('Cartão não encontrado.');
  const { row, who } = await requireRetro(session, card.data.retro_id);
  return { card, row, who };
}

const isOpen = (row: RetroRow) => phaseOf(row.data.fase) !== 'done';

export async function addRetroCard(session: AuthSession, retroId: string, columnId: string, text: string): Promise<RetroBoard> {
  const { row, who } = await requireRetro(session, retroId);
  if (!isOpen(row)) throw new PublicError(CLOSED);
  if (!parseJson<RetroColumn[]>(row.data.colunas, []).some((c) => c.id === columnId)) throw new PublicError('Coluna não encontrada.');
  return await mutate(row, who, async () => {
    if ((await cardsOf(row)).length >= RETRO_LIMITS.cardsPerRetro) throw new PublicError(`Esta retrospectiva já tem ${RETRO_LIMITS.cardsPerRetro} cartões.`);
    await retroCards.insert({
      id: uuid(),
      org_id: row.data.org_id,
      retro_id: retroId,
      coluna_id: columnId,
      texto: text,
      autor: who.email,
      votos: '',
      criado_em: now(),
      grupo: '',
    });
  });
}

export async function updateRetroCard(session: AuthSession, cardId: string, text: string): Promise<RetroBoard> {
  const { card, row, who } = await requireCard(session, cardId);
  if (card.data.autor.toLowerCase() !== who.email) throw new PublicError('Só quem escreveu pode editar o cartão.');
  if (!isOpen(row)) throw new PublicError(CLOSED);
  return await mutate(row, who, async () => await retroCards.update(card, { texto: text }));
}

export async function deleteRetroCard(session: AuthSession, cardId: string): Promise<RetroBoard> {
  const { card, row, who } = await requireCard(session, cardId);
  const mine = card.data.autor.toLowerCase() === who.email;
  if (!canFacilitate(row, who) && !(mine && isOpen(row))) throw new PublicError('Só quem escreveu (ou quem conduz) pode excluir o cartão.');
  return await mutate(row, who, async () => {
    const again = await retroCards.byId(cardId);
    if (!again) return;
    // Se encabeçava um grupo, o cartão mais antigo do grupo passa a encabeçar.
    const [head, ...rest] = (await cardsOf(row))
      .filter((c) => c.data.grupo === cardId && c.data.id !== cardId)
      .sort(byCreation);
    if (head) {
      await retroCards.update(head, { grupo: '' });
      for (const c of rest) (await retroCards.update(c, { grupo: head.data.id }));
    }
    await retroCards.remove([await retroCards.byId(cardId) ?? again]);
  });
}

export async function groupRetroCard(session: AuthSession, cardId: string, targetId: string | null): Promise<RetroBoard> {
  const { card, row, who } = await requireCard(session, cardId);
  if (!isOpen(row)) throw new PublicError(CLOSED);
  if (phaseOf(row.data.fase) === 'write' && settingsOf(row).hidden) throw new PublicError('Dá para agrupar depois que os cartões aparecerem (na votação).');
  return await mutate(row, who, async () => {
    const all = await cardsOf(row);
    const fresh = all.find((c) => c.data.id === cardId) ?? card;
    const members = all.filter((c) => c.data.grupo === cardId && c.data.id !== cardId);
    if (targetId === null) {
      // Membro sai do grupo; quem encabeça desfaz o grupo inteiro.
      if (fresh.data.grupo) (await retroCards.update(fresh, { grupo: '' }));
      for (const c of members) (await retroCards.update(c, { grupo: '' }));
      return;
    }
    const target = all.find((c) => c.data.id === targetId);
    if (!target) throw new PublicError('Cartão não encontrado.');
    if (target.data.coluna_id !== fresh.data.coluna_id) throw new PublicError('Só dá para agrupar cartões da mesma coluna.');
    const head = target.data.grupo && all.some((c) => c.data.id === target.data.grupo) ? target.data.grupo : target.data.id;
    if (head === cardId) return;
    await retroCards.update(fresh, { grupo: head });
    for (const c of members) (await retroCards.update(c, { grupo: head }));
  });
}

export async function voteRetroCard(session: AuthSession, cardId: string, delta: 1 | -1): Promise<RetroBoard> {
  const { card, row, who } = await requireCard(session, cardId);
  if (phaseOf(row.data.fase) !== 'vote') throw new PublicError('A votação não está aberta.');
  const { votesPerPerson } = settingsOf(row);
  return await mutate(row, who, async () => {
    // Relido sob o lock: dois votos ao mesmo tempo não se apagam.
    const all = await cardsOf(row);
    const fresh = all.find((c) => c.data.id === cardId) ?? card;
    // Grupo vota como um só: o voto vai para o cartão de cima; tirar tira de onde houver voto seu (o de cima primeiro).
    const headId = fresh.data.grupo && all.some((c) => c.data.id === fresh.data.grupo) ? fresh.data.grupo : fresh.data.id;
    const group = all.filter((c) => c.data.id === headId || c.data.grupo === headId).sort((a, b) => Number(b.data.id === headId) - Number(a.data.id === headId));
    const target = delta > 0 ? group[0]! : group.find((c) => (votesOf(c)[who.email] ?? 0) > 0);
    if (!target) return;
    const votes = votesOf(target);
    const mine = (votes[who.email] ?? 0) + delta;
    if (mine < 0) return;
    const used = all.reduce((sum, c) => sum + (c.data.id === target.data.id ? 0 : (votesOf(c)[who.email] ?? 0)), 0);
    if (used + mine > votesPerPerson) throw new PublicError(`Você já usou seus ${votesPerPerson} votos.`);
    if (mine) votes[who.email] = mine;
    else delete votes[who.email];
    await retroCards.update(target, { votos: JSON.stringify(votes) });
  });
}

/* ------------------------------------------------------------ Ações */

export async function saveRetroAction(session: AuthSession, retroId: string, actionId: string | null, input: RetroActionInput): Promise<RetroBoard> {
  const { row, who } = await requireRetro(session, retroId);
  const phase = phaseOf(row.data.fase);
  if (phase === 'write' || phase === 'vote') throw new PublicError('As ações entram na etapa "Discutir".');
  if (input.assignee && !(await membersOf(row.data.org_id)).some((m) => m.email === input.assignee)) throw new PublicError('Responsável não é membro da organização.');
  if (input.cardId && !(await cardsOf(row)).some((c) => c.data.id === input.cardId)) throw new PublicError('Cartão não encontrado.');
  const columns = { texto: input.text, responsavel: input.assignee ?? '', prazo: input.due, feita: input.done ? 'SIM' : '', cartao_id: input.cardId ?? '' };
  const changed = await mutate(row, who, async () => {
    if (actionId) {
      const action = await retroActions.byId(actionId);
      if (!action || action.data.retro_id !== retroId) throw new PublicError('Ação não encontrada.');
      await retroActions.update(action, { ...columns, feita_em: doneAt(action, input.done) });
      return;
    }
    if ((await actionsOf(row)).length >= RETRO_LIMITS.actionsPerRetro) throw new PublicError(`No máximo ${RETRO_LIMITS.actionsPerRetro} ações por retrospectiva.`);
    await retroActions.insert({ id: uuid(), org_id: row.data.org_id, retro_id: retroId, criado_em: now(), criado_por: who.email, feita_em: input.done ? now() : '', ...columns });
  });
  await bumpNewer(row);
  return changed;
}

/** Mantém a data de quando foi feita; zera ao reabrir. */
const doneAt = (action: RetroActionRow, done: boolean) => (!done ? '' : action.data.feita === 'SIM' && action.data.feita_em ? action.data.feita_em : now());

/** As retros mais novas mostram as ações desta para revisão: avisa quem está nelas. */
async function bumpNewer(row: RetroRow) {
  for (const r of (await retros.list(row.data.org_id, (r) => r.criado_em > row.data.criado_em))) (await bump(r.data.id, r.data.org_id));
}

export async function listRetroActions(session: AuthSession, orgId: string): Promise<RetroActionItem[]> {
  await access(session, orgId);
  const names = await userNames();
  const byId = new Map((await retros.list(orgId)).map((r) => [r.data.id, r] as const));
  return (await retroActions.list(orgId, (a) => byId.has(a.retro_id)))
    .map((a) => itemOf(a, byId.get(a.data.retro_id), names))
    .sort(actionOrder);
}

export async function setRetroActionDone(session: AuthSession, actionId: string, done: boolean): Promise<RetroActionItem> {
  const found = await retroActions.byId(actionId);
  if (!found) throw new PublicError('Ação não encontrada.');
  const { row } = await requireRetro(session, found.data.retro_id);
  await withScriptLock(async () => {
    const again = await retroActions.byId(actionId);
    if (!again) throw new PublicError('Ação não encontrada.');
    await retroActions.update(again, { feita: done ? 'SIM' : '', feita_em: doneAt(again, done) });
  });
  await bump(row.data.id, row.data.org_id);
  await bumpNewer(row);
  return itemOf(await retroActions.byId(actionId) ?? found, row, await userNames());
}

export async function deleteRetroAction(session: AuthSession, actionId: string): Promise<RetroBoard> {
  const action: RetroActionRow | null = await retroActions.byId(actionId);
  if (!action) throw new PublicError('Ação não encontrada.');
  const { row, who } = await requireRetro(session, action.data.retro_id);
  if (!canFacilitate(row, who) && action.data.criado_por.toLowerCase() !== who.email) {
    throw new PublicError('Só quem criou a ação (ou quem conduz) pode excluí-la.');
  }
  const changed = await mutate(row, who, async () => {
    const again = await retroActions.byId(actionId);
    if (again) (await retroActions.remove([again]));
  });
  await bumpNewer(row);
  return changed;
}
