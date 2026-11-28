import {
  RETRO_LIMITS as L,
  RETRO_PHASES,
  type RetroActionInput,
  type RetroInput,
  type RetroPhase,
  type RetroSettings,
  type ServerImpl,
} from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as retro from '../retro/service';
import { expose } from './expose';
import { requireEmail, requireObject, requireString } from './validate';

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado(a).`, 100);

/** Texto de uma linha (títulos, colunas). */
const line = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function bounded(value: string, label: string, max: number): string {
  if (!value) throw new PublicError(`${label} não pode ficar vazio(a).`);
  if (value.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return value;
}

/** Texto de cartão: pode ter quebras de linha; sem linhas em branco sobrando. */
function cardText(value: unknown): string {
  const text = typeof value === 'string' ? value.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim() : '';
  return bounded(text, 'O cartão', L.card);
}

function parseSettings(data: Record<string, unknown>): RetroSettings {
  const votes = data.votesPerPerson;
  if (typeof votes !== 'number' || !Number.isInteger(votes) || votes < L.votesMin || votes > L.votesMax) {
    throw new PublicError(`Votos por pessoa: de ${L.votesMin} a ${L.votesMax}.`);
  }
  return { title: bounded(line(data.title), 'O título', L.title), votesPerPerson: votes, hidden: data.hidden === true, anonymous: data.anonymous === true };
}

function parseInput(value: unknown): RetroInput {
  const data = requireObject(value);
  if (!Array.isArray(data.columns)) throw new PublicError('Colunas inválidas.');
  const columns = data.columns.map((c) => bounded(line(c), 'O nome da coluna', L.columnName));
  if (columns.length < 1 || columns.length > L.columns) throw new PublicError(`De 1 a ${L.columns} colunas.`);
  return { ...parseSettings(data), columns };
}

function parsePhase(value: unknown): RetroPhase {
  if (!RETRO_PHASES.some((p) => p.value === value)) throw new PublicError('Etapa inválida.');
  return value as RetroPhase;
}

function parseAction(value: unknown): RetroActionInput {
  const data = requireObject(value);
  const due = typeof data.due === 'string' ? data.due : '';
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)))) throw new PublicError('Prazo inválido.');
  return {
    text: bounded(line(data.text), 'A ação', L.action),
    assignee: data.assignee === null || data.assignee === undefined || data.assignee === '' ? null : requireEmail(data.assignee),
    due,
    done: data.done === true,
    cardId: data.cardId === null || data.cardId === undefined || data.cardId === '' ? null : id(data.cardId, 'Cartão'),
  };
}

type RetroApi = Pick<
  ServerImpl,
  | 'listRetros'
  | 'createRetro'
  | 'pollRetro'
  | 'updateRetro'
  | 'setRetroPhase'
  | 'setRetroTimer'
  | 'deleteRetro'
  | 'addRetroCard'
  | 'updateRetroCard'
  | 'deleteRetroCard'
  | 'voteRetroCard'
  | 'saveRetroAction'
  | 'deleteRetroAction'
  | 'groupRetroCard'
  | 'listRetroActions'
  | 'setRetroActionDone'
>;

export const retroApi: RetroApi = {
  listRetros: expose('listRetros', async (token, orgId) => retro.listRetros((await requireSession(token)), id(orgId, 'Organização'))),
  createRetro: expose('createRetro', async (token, orgId, input) => {
    const session = await requireSession(token);
    return retro.createRetro(session, id(orgId, 'Organização'), parseInput(input));
  }),
  pollRetro: expose('pollRetro', async (token, retroId, version) => {
    const session = await requireSession(token);
    const known = typeof version === 'string' && version.length <= 64 ? version : null;
    return retro.pollRetro(session, id(retroId, 'Retrospectiva'), known);
  }),
  updateRetro: expose('updateRetro', async (token, retroId, settings) => {
    const session = await requireSession(token);
    return retro.updateRetro(session, id(retroId, 'Retrospectiva'), parseSettings(requireObject(settings)));
  }),
  setRetroPhase: expose('setRetroPhase', async (token, retroId, phase) => {
    const session = await requireSession(token);
    return retro.setRetroPhase(session, id(retroId, 'Retrospectiva'), parsePhase(phase));
  }),
  setRetroTimer: expose('setRetroTimer', async (token, retroId, minutes) => {
    const session = await requireSession(token);
    if (minutes !== null && (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > L.timerMaxMinutes)) {
      throw new PublicError(`O cronômetro vai de 1 a ${L.timerMaxMinutes} minutos.`);
    }
    return retro.setRetroTimer(session, id(retroId, 'Retrospectiva'), minutes);
  }),
  deleteRetro: expose('deleteRetro', async (token, retroId) => retro.deleteRetro((await requireSession(token)), id(retroId, 'Retrospectiva'))),
  addRetroCard: expose('addRetroCard', async (token, retroId, columnId, text) => {
    const session = await requireSession(token);
    return retro.addRetroCard(session, id(retroId, 'Retrospectiva'), id(columnId, 'Coluna'), cardText(text));
  }),
  updateRetroCard: expose('updateRetroCard', async (token, cardId, text) => {
    const session = await requireSession(token);
    return retro.updateRetroCard(session, id(cardId, 'Cartão'), cardText(text));
  }),
  deleteRetroCard: expose('deleteRetroCard', async (token, cardId) => retro.deleteRetroCard((await requireSession(token)), id(cardId, 'Cartão'))),
  voteRetroCard: expose('voteRetroCard', async (token, cardId, delta) => {
    const session = await requireSession(token);
    if (delta !== 1 && delta !== -1) throw new PublicError('Voto inválido.');
    return retro.voteRetroCard(session, id(cardId, 'Cartão'), delta);
  }),
  saveRetroAction: expose('saveRetroAction', async (token, retroId, actionId, input) => {
    const session = await requireSession(token);
    const action = actionId === null || actionId === undefined || actionId === '' ? null : id(actionId, 'Ação');
    return retro.saveRetroAction(session, id(retroId, 'Retrospectiva'), action, parseAction(input));
  }),
  deleteRetroAction: expose('deleteRetroAction', async (token, actionId) => retro.deleteRetroAction((await requireSession(token)), id(actionId, 'Ação'))),
  groupRetroCard: expose('groupRetroCard', async (token, cardId, targetId) => {
    const session = await requireSession(token);
    const target = targetId === null || targetId === undefined || targetId === '' ? null : id(targetId, 'Cartão');
    return retro.groupRetroCard(session, id(cardId, 'Cartão'), target);
  }),
  listRetroActions: expose('listRetroActions', async (token, orgId) => retro.listRetroActions((await requireSession(token)), id(orgId, 'Organização'))),
  setRetroActionDone: expose('setRetroActionDone', async (token, actionId, done) => {
    const session = await requireSession(token);
    if (typeof done !== 'boolean') throw new PublicError('Valor inválido.');
    return retro.setRetroActionDone(session, id(actionId, 'Ação'), done);
  }),
};
