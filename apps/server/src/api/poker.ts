import { POKER_DECKS, POKER_LIMITS as L, type PokerRoomInput, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as poker from '../poker/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado(a).`, 100);

/** Texto de uma linha. */
const line = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function bounded(value: string, label: string, max: number): string {
  if (!value) throw new PublicError(`${label} não pode ficar vazio(a).`);
  if (value.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return value;
}

function parseInput(value: unknown): PokerRoomInput {
  const data = requireObject(value);
  const deck = POKER_DECKS.find((d) => d.id === data.deck);
  if (!deck) throw new PublicError('Baralho inválido.');
  let cards: string[] = [];
  if (deck.id === 'livre') {
    if (!Array.isArray(data.cards)) throw new PublicError('Cartas inválidas.');
    cards = [...new Set(data.cards.map(line).filter(Boolean))];
    if (cards.length < L.cardsMin || cards.length > L.cards) throw new PublicError(`O baralho precisa de ${L.cardsMin} a ${L.cards} cartas diferentes.`);
    if (cards.some((c) => c.length > L.cardLength)) throw new PublicError(`Cada carta pode ter até ${L.cardLength} caracteres.`);
  }
  return { title: bounded(line(data.title), 'O nome da sala', L.title), deck: deck.id, cards };
}

function parseTitles(value: unknown): string[] {
  if (!Array.isArray(value)) throw new PublicError('Histórias inválidas.');
  if (value.length > L.items) throw new PublicError(`No máximo ${L.items} histórias por sala.`);
  return value.map(line).filter(Boolean).map((t) => bounded(t, 'A história', L.itemTitle));
}

function detail(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim() : '';
  if (text.length > L.itemDetail) throw new PublicError(`A descrição pode ter no máximo ${L.itemDetail} caracteres.`);
  return text;
}

const card = (value: unknown) => {
  if (typeof value !== 'string' || value.length > L.cardLength) throw new PublicError('Carta inválida.');
  return value;
};

type PokerApi = Pick<
  ServerImpl,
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

export const pokerApi: PokerApi = {
  listPokerRooms: expose('listPokerRooms', async (token, orgId) => poker.listPokerRooms((await requireSession(token)), id(orgId, 'Organização'))),
  createPokerRoom: expose('createPokerRoom', async (token, orgId, input, items) => {
    const session = await requireSession(token);
    return poker.createPokerRoom(session, id(orgId, 'Organização'), parseInput(input), parseTitles(items ?? []));
  }),
  pollPokerRoom: expose('pollPokerRoom', async (token, roomId, version) => {
    const session = await requireSession(token);
    const known = typeof version === 'string' && version.length <= 64 ? version : null;
    return poker.pollPokerRoom(session, id(roomId, 'Sala'), known);
  }),
  updatePokerRoom: expose('updatePokerRoom', async (token, roomId, input) => {
    const session = await requireSession(token);
    return poker.updatePokerRoom(session, id(roomId, 'Sala'), parseInput(input));
  }),
  deletePokerRoom: expose('deletePokerRoom', async (token, roomId) => poker.deletePokerRoom((await requireSession(token)), id(roomId, 'Sala'))),
  addPokerItems: expose('addPokerItems', async (token, roomId, titles) => {
    const session = await requireSession(token);
    const list = parseTitles(titles);
    if (!list.length) throw new PublicError('Escreva pelo menos uma história.');
    return poker.addPokerItems(session, id(roomId, 'Sala'), list);
  }),
  updatePokerItem: expose('updatePokerItem', async (token, itemId, title, text) => {
    const session = await requireSession(token);
    return poker.updatePokerItem(session, id(itemId, 'História'), bounded(line(title), 'A história', L.itemTitle), detail(text));
  }),
  deletePokerItem: expose('deletePokerItem', async (token, itemId) => poker.deletePokerItem((await requireSession(token)), id(itemId, 'História'))),
  selectPokerItem: expose('selectPokerItem', async (token, roomId, itemId) => {
    const session = await requireSession(token);
    return poker.selectPokerItem(session, id(roomId, 'Sala'), id(itemId, 'História'));
  }),
  votePoker: expose('votePoker', async (token, itemId, value) => {
    const session = await requireSession(token);
    return poker.votePoker(session, id(itemId, 'História'), value === null ? null : card(value));
  }),
  revealPoker: expose('revealPoker', async (token, itemId) => poker.revealPoker((await requireSession(token)), id(itemId, 'História'))),
  resetPokerVotes: expose('resetPokerVotes', async (token, itemId) => poker.resetPokerVotes((await requireSession(token)), id(itemId, 'História'))),
  setPokerEstimate: expose('setPokerEstimate', async (token, itemId, value, advance) => {
    const session = await requireSession(token);
    return poker.setPokerEstimate(session, id(itemId, 'História'), value === '' ? '' : card(value), advance === true);
  }),
};
