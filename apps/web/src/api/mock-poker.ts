import { POKER_DECKS, POKER_LIMITS, type PokerDeckId, type PokerRoom, type PokerRoomInput, type PokerRoomSummary, type ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Planning Poker no servidor falso do `pnpm dev` (presença = só quem está usando). */
const KEYS = { rooms: 'smarthub.mock.poker-rooms', items: 'smarthub.mock.poker-items' };

type StoredRoom = { id: string; orgId: string; title: string; deck: PokerDeckId; cards: string[]; currentItemId: string | null; createdAt: string; createdBy: string; version: number };
type StoredItem = { id: string; roomId: string; title: string; detail: string; order: number; votes: Record<string, string>; revealed: boolean; estimate: string; createdAt: string };

type PokerMock = Pick<
  ServerApi,
  | 'listPokerRooms'
  | 'createPokerRoom'
  | 'pollPokerRoom'
  | 'updatePokerRoom'
  | 'deletePokerRoom'
  | 'addPokerItems'
  | 'updatePokerItem'
  | 'deletePokerItem'
  | 'selectPokerItem'
  | 'votePoker'
  | 'revealPoker'
  | 'resetPokerVotes'
  | 'setPokerEstimate'
>;

export function createPokerMock(ctx: MockContext): PokerMock {
  const { load, save } = ctx;
  const rooms = () => load<StoredRoom[]>(KEYS.rooms, []);
  const items = () => load<StoredItem[]>(KEYS.items, []);
  const now = () => new Date().toISOString();
  const cardsFor = (input: PokerRoomInput) => (input.deck === 'livre' ? [...new Set(input.cards.map((c) => c.trim()).filter(Boolean))] : POKER_DECKS.find((d) => d.id === input.deck)!.cards);

  function requireApp(token: string, orgId: string) {
    const access = ctx.requireOrg(token, orgId);
    if (!access.org.apps.includes('poker')) throw new Error('O app Planning Poker não está instalado nesta organização.');
    return access;
  }

  function find(token: string, id: string) {
    const room = rooms().find((r) => r.id === id);
    if (!room) throw new Error('Sala não encontrada.');
    const { session, org } = requireApp(token, room.orgId);
    return { room, email: session.user.email, name: session.user.name, facilitates: org.canManage || room.createdBy === session.user.email };
  }
  function facilitator(token: string, id: string) {
    const found = find(token, id);
    if (!found.facilitates) throw new Error('Só quem conduz a sala pode fazer isso.');
    return found;
  }
  function itemOf(token: string, itemId: string) {
    const item = items().find((i) => i.id === itemId);
    if (!item) throw new Error('História não encontrada.');
    return { item, ...find(token, item.roomId) };
  }

  const roomItems = (id: string) => items().filter((i) => i.roomId === id).sort((a, b) => a.order - b.order);
  const saveRoom = (id: string, patch: Partial<StoredRoom>) => save(KEYS.rooms, rooms().map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const saveItem = (id: string, patch: Partial<StoredItem>) => save(KEYS.items, items().map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const nextOpen = (roomId: string, fromId: string) => {
    const list = roomItems(roomId);
    const after = list.slice(list.findIndex((i) => i.id === fromId) + 1);
    return [...after, ...list].find((i) => i.id !== fromId && !i.estimate) ?? null;
  };

  function roomFor(token: string, id: string): PokerRoom {
    const { room, email, facilitates } = find(token, id);
    const list = roomItems(id);
    const current = list.find((i) => i.id === room.currentItemId) ?? null;
    return {
      id: room.id,
      organizationId: room.orgId,
      title: room.title,
      deck: room.deck,
      cards: room.cards,
      facilitatorName: ctx.nameFromEmail(room.createdBy),
      canFacilitate: facilitates,
      canDelete: facilitates,
      items: list.map((i) => ({ id: i.id, title: i.title, detail: i.detail, estimate: i.estimate, revealed: i.revealed, voteCount: Object.keys(i.votes).length })),
      currentItemId: current?.id ?? null,
      round: current
        ? {
            itemId: current.id,
            revealed: current.revealed,
            myVote: current.votes[email] ?? null,
            votes: Object.entries(current.votes)
              .map(([e, v]) => ({ email: e, name: ctx.nameFromEmail(e), value: current.revealed ? v : null }))
              .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
          }
        : null,
      createdAt: room.createdAt,
      version: String(room.version),
    };
  }

  const mutate = (token: string, id: string, fn: () => void) => {
    fn();
    const room = rooms().find((r) => r.id === id);
    if (room) saveRoom(id, { version: room.version + 1 });
    return roomFor(token, id);
  };

  function addItems(roomId: string, titles: string[]) {
    const existing = roomItems(roomId);
    if (existing.length + titles.length > POKER_LIMITS.items) throw new Error(`No máximo ${POKER_LIMITS.items} histórias por sala.`);
    let order = existing.reduce((max, i) => Math.max(max, i.order), 0);
    const created = titles.map((title) => ({ id: crypto.randomUUID(), roomId, title, detail: '', order: ++order, votes: {}, revealed: false, estimate: '', createdAt: now() }));
    save(KEYS.items, [...items(), ...created]);
    return created;
  }

  const summary = (r: StoredRoom, canDelete: boolean): PokerRoomSummary => {
    const list = roomItems(r.id);
    return { id: r.id, title: r.title, deck: r.deck, itemCount: list.length, estimatedCount: list.filter((i) => i.estimate).length, facilitatorName: ctx.nameFromEmail(r.createdBy), canDelete, createdAt: r.createdAt };
  };

  return {
    listPokerRooms(token, orgId) {
      const { session, org } = requireApp(token, orgId);
      return rooms()
        .filter((r) => r.orgId === orgId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((r) => summary(r, org.canManage || r.createdBy === session.user.email));
    },
    createPokerRoom(token, orgId, input, titles) {
      const { session } = requireApp(token, orgId);
      if (!input.title.trim()) throw new Error('O nome da sala não pode ficar vazio(a).');
      const cards = cardsFor(input);
      if (cards.length < POKER_LIMITS.cardsMin) throw new Error(`O baralho precisa de ${POKER_LIMITS.cardsMin} a ${POKER_LIMITS.cards} cartas diferentes.`);
      const room: StoredRoom = { id: crypto.randomUUID(), orgId, title: input.title.trim(), deck: input.deck, cards, currentItemId: null, createdAt: now(), createdBy: session.user.email, version: 1 };
      save(KEYS.rooms, [...rooms(), room]);
      const [first] = addItems(room.id, titles.map((t) => t.trim()).filter(Boolean));
      if (first) saveRoom(room.id, { currentItemId: first.id });
      return summary(rooms().find((r) => r.id === room.id)!, true);
    },
    pollPokerRoom(token, roomId, version) {
      const { room, email, name } = find(token, roomId);
      const current = String(room.version);
      return { version: current, room: version === current ? null : roomFor(token, roomId), online: [{ email, name }] };
    },
    updatePokerRoom(token, roomId, input) {
      facilitator(token, roomId);
      const cards = cardsFor(input);
      if (cards.length < POKER_LIMITS.cardsMin) throw new Error(`O baralho precisa de ${POKER_LIMITS.cardsMin} a ${POKER_LIMITS.cards} cartas diferentes.`);
      return mutate(token, roomId, () => saveRoom(roomId, { title: input.title.trim(), deck: input.deck, cards }));
    },
    deletePokerRoom(token, roomId) {
      facilitator(token, roomId);
      save(KEYS.rooms, rooms().filter((r) => r.id !== roomId));
      save(KEYS.items, items().filter((i) => i.roomId !== roomId));
    },
    addPokerItems(token, roomId, titles) {
      const { room } = facilitator(token, roomId);
      const list = titles.map((t) => t.trim()).filter(Boolean);
      if (!list.length) throw new Error('Escreva pelo menos uma história.');
      return mutate(token, roomId, () => {
        const had = roomItems(roomId).some((i) => i.id === room.currentItemId);
        const [first] = addItems(roomId, list);
        if (first && !had) saveRoom(roomId, { currentItemId: first.id });
      });
    },
    updatePokerItem(token, itemId, title, detail) {
      const { room } = itemOf(token, itemId);
      facilitator(token, room.id);
      if (!title.trim()) throw new Error('A história não pode ficar vazio(a).');
      return mutate(token, room.id, () => saveItem(itemId, { title: title.trim(), detail: detail.trim() }));
    },
    deletePokerItem(token, itemId) {
      const { room } = itemOf(token, itemId);
      facilitator(token, room.id);
      return mutate(token, room.id, () => {
        if (room.currentItemId === itemId) saveRoom(room.id, { currentItemId: nextOpen(room.id, itemId)?.id ?? null });
        save(KEYS.items, items().filter((i) => i.id !== itemId));
      });
    },
    selectPokerItem(token, roomId, itemId) {
      facilitator(token, roomId);
      if (!roomItems(roomId).some((i) => i.id === itemId)) throw new Error('História não encontrada.');
      return mutate(token, roomId, () => saveRoom(roomId, { currentItemId: itemId }));
    },
    votePoker(token, itemId, value) {
      const { item, room, email } = itemOf(token, itemId);
      if (room.currentItemId !== itemId) throw new Error('Esta história não está em votação.');
      if (value !== null && !room.cards.includes(value)) throw new Error('Carta inválida.');
      if (item.revealed) throw new Error('Os votos já foram revelados. Peça para quem conduz abrir outra rodada.');
      const votes = { ...item.votes };
      if (value === null) delete votes[email];
      else votes[email] = value;
      return mutate(token, room.id, () => saveItem(itemId, { votes }));
    },
    revealPoker(token, itemId) {
      const { room } = itemOf(token, itemId);
      facilitator(token, room.id);
      return mutate(token, room.id, () => saveItem(itemId, { revealed: true }));
    },
    resetPokerVotes(token, itemId) {
      const { room } = itemOf(token, itemId);
      facilitator(token, room.id);
      return mutate(token, room.id, () => {
        saveItem(itemId, { votes: {}, revealed: false });
        saveRoom(room.id, { currentItemId: itemId });
      });
    },
    setPokerEstimate(token, itemId, value, advance) {
      const { room } = itemOf(token, itemId);
      facilitator(token, room.id);
      if (value && !room.cards.includes(value)) throw new Error('A estimativa precisa ser uma carta do baralho.');
      return mutate(token, room.id, () => {
        saveItem(itemId, { estimate: value });
        if (advance) saveRoom(room.id, { currentItemId: nextOpen(room.id, itemId)?.id ?? itemId });
      });
    },
  };
}
