import {
  POKER_DECKS,
  POKER_LIMITS,
  type AuthSession,
  type PokerDeckId,
  type PokerItem,
  type PokerPoll,
  type PokerRoom,
  type PokerRoomInput,
  type PokerRoomSummary,
  type PokerRound,
} from '@smarthub/shared';
import { pokerItems, pokerRooms, userNames, type PokerItemRow, type PokerRoomRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { liveChannel } from '../lib/live';
import { withScriptLock } from '../lib/lock';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

const NOT_FOUND = 'Sala não encontrada.';
const ITEM_NOT_FOUND = 'História não encontrada.';
const now = () => new Date().toISOString();
const live = liveChannel('poker');

type Access = AppAccess & { email: string };

async function access(session: AuthSession, orgId: string): Promise<Access> {
  return { ...await requireOrgApp(session, orgId, 'poker'), email: session.user.email.toLowerCase() };
}

function parseJson<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Conduz: Administrador do app, ou quem criou (sendo pelo menos Editor). */
const canFacilitate = (row: PokerRoomRow, who: Access) => who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && row.data.criado_por.toLowerCase() === who.email);
const deckOf = (row: PokerRoomRow): PokerDeckId => (POKER_DECKS.some((d) => d.id === row.data.baralho) ? (row.data.baralho as PokerDeckId) : 'fibonacci');
const cardsOf = (row: PokerRoomRow) => parseJson<string[]>(row.data.cartas, []);
const votesOf = (item: PokerItemRow) => parseJson<Record<string, string>>(item.data.votos, {});
const itemsOf = async (row: PokerRoomRow) =>
  (await pokerItems.listWhere(row.data.org_id, { sala_id: row.data.id })).sort((a, b) => Number(a.data.ordem) - Number(b.data.ordem) || a.data.criado_em.localeCompare(b.data.criado_em));

/** Cartas que valem para o baralho escolhido (no "livre", as que a pessoa mandou). */
const deckCards = (input: PokerRoomInput) => (input.deck === 'livre' ? input.cards : POKER_DECKS.find((d) => d.id === input.deck)!.cards);

/** Acha a sala e confere o acesso ("não é sua" = "não existe"). */
async function requireRoom(session: AuthSession, id: string): Promise<{ row: PokerRoomRow; who: Access }> {
  const row = await pokerRooms.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  try {
    return { row, who: await access(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
}

async function requireItem(session: AuthSession, itemId: string): Promise<{ item: PokerItemRow; row: PokerRoomRow; who: Access }> {
  const item = await pokerItems.byId(itemId);
  if (!item) throw new PublicError(ITEM_NOT_FOUND);
  const { row, who } = await requireRoom(session, item.data.sala_id);
  return { item, row, who };
}

function requireFacilitator(row: PokerRoomRow, who: Access) {
  if (!canFacilitate(row, who)) throw new PublicError('Só quem conduz a sala pode fazer isso.');
}

const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

/* ------------------------------------------------------------ Sala */

async function roomFor(row: PokerRoomRow, who: Access): Promise<PokerRoom> {
  const d = row.data;
  const names = await userNames();
  const rows = await itemsOf(row);
  const items = rows.map(
    (i): PokerItem => ({
      id: i.data.id,
      title: i.data.titulo,
      detail: i.data.detalhe,
      estimate: i.data.estimativa,
      revealed: i.data.revelado === 'SIM',
      voteCount: Object.keys(votesOf(i)).length,
    }),
  );
  const current = rows.find((i) => i.data.id === d.item_atual) ?? null;
  let round: PokerRound | null = null;
  if (current) {
    const revealed = current.data.revelado === 'SIM';
    const votes = votesOf(current);
    round = {
      itemId: current.data.id,
      revealed,
      myVote: votes[who.email] ?? null,
      // Antes de revelar, só quem votou (sem a carta): o segredo é do servidor, não da tela.
      votes: Object.entries(votes)
        .map(([email, value]) => ({ email, name: nameOf(names, email), value: revealed ? value : null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    };
  }
  const facilitates = canFacilitate(row, who);
  return {
    id: d.id,
    organizationId: d.org_id,
    title: d.titulo,
    deck: deckOf(row),
    cards: cardsOf(row),
    facilitatorName: nameOf(names, d.criado_por),
    canFacilitate: facilitates,
    canDelete: facilitates,
    items,
    currentItemId: current?.data.id ?? null,
    round,
    createdAt: d.criado_em,
    version: await live.version(d.id, d.org_id),
  };
}

/** Grava sob lock, troca a versão (os outros recebem na próxima consulta) e devolve a sala. */
async function mutate(row: PokerRoomRow, who: Access, fn: () => Promise<unknown> | unknown): Promise<PokerRoom> {
  await withScriptLock(fn, `poker.${row.data.id}`);
  await live.bump(row.data.id, row.data.org_id);
  return await roomFor((await pokerRooms.byId(row.data.id)) ?? row, who);
}

export async function listPokerRooms(session: AuthSession, orgId: string): Promise<PokerRoomSummary[]> {
  const who = await access(session, orgId);
  const names = await userNames();
  const counts = new Map<string, [number, number]>();
  for (const i of (await pokerItems.list(orgId))) {
    const [total, done] = counts.get(i.data.sala_id) ?? [0, 0];
    counts.set(i.data.sala_id, [total + 1, done + (i.data.estimativa ? 1 : 0)]);
  }
  return (await pokerRooms.list(orgId))
    .sort((a, b) => b.data.criado_em.localeCompare(a.data.criado_em))
    .map((row) => summaryOf(row, who, names, counts.get(row.data.id) ?? [0, 0]));
}

function summaryOf(row: PokerRoomRow, who: Access, names: Map<string, string>, [itemCount, estimatedCount]: [number, number]): PokerRoomSummary {
  return {
    id: row.data.id,
    title: row.data.titulo,
    deck: deckOf(row),
    itemCount,
    estimatedCount,
    facilitatorName: nameOf(names, row.data.criado_por),
    canDelete: canFacilitate(row, who),
    createdAt: row.data.criado_em,
  };
}

async function insertItems(row: PokerRoomRow, titles: string[], existing: PokerItemRow[]): Promise<string[]> {
  if (existing.length + titles.length > POKER_LIMITS.items) throw new PublicError(`No máximo ${POKER_LIMITS.items} histórias por sala.`);
  let order = existing.reduce((max, i) => Math.max(max, Number(i.data.ordem) || 0), 0);
  const ids: string[] = [];
  for (const titulo of titles) {
    const id = uuid();
    await pokerItems.insert({ id, org_id: row.data.org_id, sala_id: row.data.id, titulo, detalhe: '', ordem: String(++order), votos: '', revelado: '', estimativa: '', criado_em: now() });
    ids.push(id);
  }
  return ids;
}

export async function createPokerRoom(session: AuthSession, orgId: string, input: PokerRoomInput, titles: string[]): Promise<PokerRoomSummary> {
  const who = await access(session, orgId);
  requireAppRole(who, 'EDITOR');
  const id = uuid();
  await withScriptLock(async () => {
    await pokerRooms.insert({
      id,
      org_id: orgId,
      titulo: input.title,
      baralho: input.deck,
      cartas: JSON.stringify(deckCards(input)),
      item_atual: '',
      criado_em: now(),
      criado_por: session.user.email,
      atualizado_em: now(),
    });
    const row = (await pokerRooms.byId(id))!;
    const [first] = await insertItems(row, titles, []);
    if (first) (await pokerRooms.update(row, { item_atual: first }));
  });
  return summaryOf((await pokerRooms.byId(id))!, who, await userNames(), [titles.length, 0]);
}

export async function pollPokerRoom(session: AuthSession, id: string, version: string | null): Promise<PokerPoll> {
  const { row, who } = await requireRoom(session, id);
  const online = await live.touch(id, row.data.org_id, { email: who.email, name: session.user.name || who.email.split('@')[0]! });
  const current = await live.version(id, row.data.org_id);
  return { version: current, room: version === current ? null : await roomFor(row, who), online };
}

export async function updatePokerRoom(session: AuthSession, id: string, input: PokerRoomInput): Promise<PokerRoom> {
  const { row, who } = await requireRoom(session, id);
  requireFacilitator(row, who);
  return await mutate(row, who, async () =>
    await pokerRooms.update(row, { titulo: input.title, baralho: input.deck, cartas: JSON.stringify(deckCards(input)), atualizado_em: now() }),
  );
}

export async function deletePokerRoom(session: AuthSession, id: string): Promise<void> {
  const { row, who } = await requireRoom(session, id);
  if (!canFacilitate(row, who)) throw new PublicError('Só quem conduz a sala (ou administradores deste app) pode excluí-la.');
  await withScriptLock(async () => {
    const again = await pokerRooms.byId(id);
    if (!again) return;
    await pokerItems.remove(await itemsOf(again));
    await pokerRooms.remove([again]);
  });
  await live.bump(id, row.data.org_id);
}

/* -------------------------------------------------------- Histórias */

export async function addPokerItems(session: AuthSession, roomId: string, titles: string[]): Promise<PokerRoom> {
  const { row, who } = await requireRoom(session, roomId);
  requireFacilitator(row, who);
  return await mutate(row, who, async () => {
    const existing = await itemsOf(row);
    const [first] = await insertItems(row, titles, existing);
    const fresh = (await pokerRooms.byId(roomId)) ?? row;
    if (first && !existing.some((i) => i.data.id === fresh.data.item_atual)) (await pokerRooms.update(fresh, { item_atual: first }));
  });
}

export async function updatePokerItem(session: AuthSession, itemId: string, title: string, detail: string): Promise<PokerRoom> {
  const { item, row, who } = await requireItem(session, itemId);
  requireFacilitator(row, who);
  return await mutate(row, who, async () => await pokerItems.update((await pokerItems.byId(itemId)) ?? item, { titulo: title, detalhe: detail }));
}

export async function deletePokerItem(session: AuthSession, itemId: string): Promise<PokerRoom> {
  const { row, who } = await requireItem(session, itemId);
  requireFacilitator(row, who);
  return await mutate(row, who, async () => {
    const again = await pokerItems.byId(itemId);
    if (!again) return;
    const fresh = (await pokerRooms.byId(row.data.id)) ?? row;
    if (fresh.data.item_atual === itemId) {
      // A atual saiu: passa para a próxima sem estimativa (ou nenhuma).
      const items = await itemsOf(fresh);
      const after = items.slice(items.findIndex((i) => i.data.id === itemId) + 1);
      const next = [...after, ...items].find((i) => i.data.id !== itemId && !i.data.estimativa);
      await pokerRooms.update(fresh, { item_atual: next?.data.id ?? '' });
    }
    await pokerItems.remove([again]);
  });
}

export async function selectPokerItem(session: AuthSession, roomId: string, itemId: string): Promise<PokerRoom> {
  const { row, who } = await requireRoom(session, roomId);
  requireFacilitator(row, who);
  const item = await pokerItems.byId(itemId);
  if (!item || item.data.sala_id !== roomId) throw new PublicError(ITEM_NOT_FOUND);
  return await mutate(row, who, async () => await pokerRooms.update((await pokerRooms.byId(roomId)) ?? row, { item_atual: itemId }));
}

/* ------------------------------------------------------------ Votos */

export async function votePoker(session: AuthSession, itemId: string, value: string | null): Promise<PokerRoom> {
  const { row, who } = await requireItem(session, itemId);
  if (row.data.item_atual !== itemId) throw new PublicError('Esta história não está em votação.');
  if (value !== null && !cardsOf(row).includes(value)) throw new PublicError('Carta inválida.');
  return await mutate(row, who, async () => {
    // Relido sob o lock: dois votos ao mesmo tempo não se apagam.
    const fresh = await pokerItems.byId(itemId);
    if (!fresh) throw new PublicError(ITEM_NOT_FOUND);
    if (fresh.data.revelado === 'SIM') throw new PublicError('Os votos já foram revelados. Peça para quem conduz abrir outra rodada.');
    const votes = votesOf(fresh);
    if (value === null) delete votes[who.email];
    else votes[who.email] = value;
    await pokerItems.update(fresh, { votos: JSON.stringify(votes) });
  });
}

export async function revealPoker(session: AuthSession, itemId: string): Promise<PokerRoom> {
  const { item, row, who } = await requireItem(session, itemId);
  requireFacilitator(row, who);
  return await mutate(row, who, async () => await pokerItems.update((await pokerItems.byId(itemId)) ?? item, { revelado: 'SIM' }));
}

export async function resetPokerVotes(session: AuthSession, itemId: string): Promise<PokerRoom> {
  const { item, row, who } = await requireItem(session, itemId);
  requireFacilitator(row, who);
  return await mutate(row, who, async () => {
    const fresh = (await pokerItems.byId(itemId)) ?? item;
    await pokerItems.update(fresh, { votos: '', revelado: '' });
    const room = (await pokerRooms.byId(row.data.id)) ?? row;
    if (room.data.item_atual !== itemId) (await pokerRooms.update(room, { item_atual: itemId }));
  });
}

export async function setPokerEstimate(session: AuthSession, itemId: string, value: string, advance: boolean): Promise<PokerRoom> {
  const { item, row, who } = await requireItem(session, itemId);
  requireFacilitator(row, who);
  if (value && !cardsOf(row).includes(value)) throw new PublicError('A estimativa precisa ser uma carta do baralho.');
  return await mutate(row, who, async () => {
    await pokerItems.update((await pokerItems.byId(itemId)) ?? item, { estimativa: value });
    if (!advance) return;
    const room = (await pokerRooms.byId(row.data.id)) ?? row;
    const items = await itemsOf(room);
    const after = items.slice(items.findIndex((i) => i.data.id === itemId) + 1);
    const next = [...after, ...items].find((i) => i.data.id !== itemId && !i.data.estimativa);
    await pokerRooms.update(room, { item_atual: next?.data.id ?? itemId });
  });
}
