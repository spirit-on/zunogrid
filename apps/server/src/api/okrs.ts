import type { OkrCheckInInput, OkrCycle, OkrKeyResultInput, OkrObjectiveInput, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as okrs from '../okrs/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado.`, 100);
const text = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const optId = (value: unknown) => (value === null || value === undefined || value === '' ? null : text(value, 100));
const number = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new PublicError('Requisição inválida.');
  return value;
};

function parseObjective(value: unknown): OkrObjectiveInput {
  const d = requireObject(value);
  const initiatives = d.initiatives === undefined ? [] : d.initiatives;
  if (!Array.isArray(initiatives) || initiatives.length > 100) throw new PublicError('Requisição inválida.');
  return {
    cycleId: text(d.cycleId, 100),
    title: text(d.title, 1000),
    description: text(d.description, 20_000),
    level: text(d.level, 20) as OkrObjectiveInput['level'],
    team: text(d.team, 200),
    owner: optId(d.owner),
    parentId: optId(d.parentId),
    initiatives: initiatives.map((i) => {
      const x = requireObject(i);
      return { id: text(x.id, 40), title: text(x.title, 1000), done: x.done === true };
    }),
  };
}

function parseKeyResult(value: unknown): OkrKeyResultInput {
  const d = requireObject(value);
  return {
    title: text(d.title, 1000),
    metric: text(d.metric, 20) as OkrKeyResultInput['metric'],
    startValue: d.metric === 'MILESTONE' ? 0 : number(d.startValue),
    target: d.metric === 'MILESTONE' ? 1 : number(d.target),
    unit: text(d.unit, 100),
    owner: optId(d.owner),
  };
}

function parseCycle(value: unknown): OkrCycle {
  const d = requireObject(value);
  return { id: text(d.id, 100), name: text(d.name, 200), start: text(d.start, 10), end: text(d.end, 10) };
}

function parseCheckIn(value: unknown): OkrCheckInInput {
  const d = requireObject(value);
  return { value: number(d.value), confidence: text(d.confidence, 20) as OkrCheckInInput['confidence'], note: text(d.note, 5000) };
}

type OkrsApi = Pick<
  ServerImpl,
  | 'getOkrs'
  | 'getOkrObjective'
  | 'saveOkrCycle'
  | 'deleteOkrCycle'
  | 'createOkrObjective'
  | 'updateOkrObjective'
  | 'deleteOkrObjective'
  | 'saveOkrKeyResult'
  | 'deleteOkrKeyResult'
  | 'checkInOkr'
>;

/** App OKRs. */
export const okrsApi: OkrsApi = {
  getOkrs: expose('getOkrs', async (token, org) => okrs.getOkrs(await requireSession(token), orgId(org))),
  getOkrObjective: expose('getOkrObjective', async (token, oid) => okrs.getOkrObjective(await requireSession(token), id(oid, 'Objetivo'))),
  saveOkrCycle: expose('saveOkrCycle', async (token, org, cycle) => okrs.saveOkrCycle(await requireSession(token), orgId(org), parseCycle(cycle))),
  deleteOkrCycle: expose('deleteOkrCycle', async (token, cid) => okrs.deleteOkrCycle(await requireSession(token), id(cid, 'Ciclo'))),
  createOkrObjective: expose('createOkrObjective', async (token, org, input) => okrs.createOkrObjective(await requireSession(token), orgId(org), parseObjective(input))),
  updateOkrObjective: expose('updateOkrObjective', async (token, oid, input) => okrs.updateOkrObjective(await requireSession(token), id(oid, 'Objetivo'), parseObjective(input))),
  deleteOkrObjective: expose('deleteOkrObjective', async (token, oid) => okrs.deleteOkrObjective(await requireSession(token), id(oid, 'Objetivo'))),
  saveOkrKeyResult: expose('saveOkrKeyResult', async (token, oid, krId, input) =>
    okrs.saveOkrKeyResult(await requireSession(token), id(oid, 'Objetivo'), optId(krId), parseKeyResult(input)),
  ),
  deleteOkrKeyResult: expose('deleteOkrKeyResult', async (token, krId) => okrs.deleteOkrKeyResult(await requireSession(token), id(krId, 'Resultado-chave'))),
  checkInOkr: expose('checkInOkr', async (token, krId, input) => okrs.checkInOkr(await requireSession(token), id(krId, 'Resultado-chave'), parseCheckIn(input))),
};
