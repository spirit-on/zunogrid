import { WHEEL_ENTRY_ID_PATTERN, WHEEL_LIMITS as L, type ServerImpl, type WheelEntry, type WheelInput, type WheelResult } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as wheels from '../wheels/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrada.`, 100);
const optionalId = (value: unknown) => (value === null || value === undefined || value === '' ? null : id(value, 'Roleta'));

/** Texto de uma linha: sem quebras, aparado e cortado no limite (nomes colados de planilhas vêm de todo jeito). */
const line = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function parseEntries(value: unknown): WheelEntry[] {
  if (!Array.isArray(value)) throw new PublicError('Lista de nomes inválida.');
  if (value.length > L.entries) throw new PublicError(`A roleta pode ter no máximo ${L.entries} nomes.`);
  const seen = new Set<string>();
  const entries: WheelEntry[] = [];
  for (const item of value) {
    const data = requireObject(item);
    if (typeof data.id !== 'string' || !WHEEL_ENTRY_ID_PATTERN.test(data.id) || seen.has(data.id)) throw new PublicError('Lista de nomes inválida.');
    const label = line(data.label, L.label);
    if (!label) continue;
    seen.add(data.id);
    entries.push({ id: data.id, label, out: data.out === true });
  }
  return entries;
}

function parseHistory(value: unknown): WheelResult[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new PublicError('Resultados inválidos.');
  return value.slice(0, L.history).flatMap((item) => {
    const data = requireObject(item);
    const label = line(data.label, L.label);
    const at = typeof data.at === 'string' && !Number.isNaN(Date.parse(data.at)) ? new Date(data.at).toISOString() : '';
    return label && at ? [{ label, at }] : [];
  });
}

function parseWheel(value: unknown): WheelInput {
  const data = requireObject(value);
  const name = line(data.name, L.name + 1);
  if (!name) throw new PublicError('Dê um nome à roleta.');
  if (name.length > L.name) throw new PublicError(`O nome pode ter no máximo ${L.name} caracteres.`);
  const duration = data.duration;
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < L.durationMin || duration > L.durationMax) {
    throw new PublicError(`O giro dura de ${L.durationMin} a ${L.durationMax} segundos.`);
  }
  return { name, entries: parseEntries(data.entries), removeWinner: data.removeWinner === true, duration, history: parseHistory(data.history) };
}

type WheelsApi = Pick<ServerImpl, 'listWheels' | 'saveWheel' | 'deleteWheel'>;

export const wheelsApi: WheelsApi = {
  listWheels: expose('listWheels', async (token, orgId) => wheels.listWheels((await requireSession(token)), id(orgId, 'Organização'))),
  saveWheel: expose('saveWheel', async (token, orgId, wheelId, input) => {
    const session = await requireSession(token);
    return wheels.saveWheel(session, id(orgId, 'Organização'), optionalId(wheelId), parseWheel(input));
  }),
  deleteWheel: expose('deleteWheel', async (token, wheelId) => wheels.deleteWheel((await requireSession(token)), id(wheelId, 'Roleta'))),
};
