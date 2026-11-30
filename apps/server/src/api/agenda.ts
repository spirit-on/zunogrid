import type { AgendaEventInput, AgendaResponse, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as agenda from '../agenda/service';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const id = (value: unknown) => requireString(value, 'Evento não encontrado.', 100);
const str = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};

function parseEvent(value: unknown): AgendaEventInput {
  const d = requireObject(value);
  if (d.attendees !== undefined && !Array.isArray(d.attendees)) throw new PublicError('Requisição inválida.');
  const attendees = ((d.attendees as unknown[]) ?? []).slice(0, 200).map((a) => {
    const o = requireObject(a);
    return { email: str(o.email, 254), required: o.required !== false };
  });
  const reminder = d.reminderMinutes === null || d.reminderMinutes === undefined || d.reminderMinutes === '' ? null : Number(d.reminderMinutes);
  return {
    id: d.id ? str(d.id, 100) : null,
    title: str(d.title, 1000),
    description: str(d.description, 20_000),
    location: str(d.location, 1000),
    start: str(d.start, 40),
    end: str(d.end, 40),
    allDay: d.allDay === true,
    attendees,
    private: d.private === true,
    reminderMinutes: Number.isFinite(reminder) ? reminder : null,
    withMeeting: d.withMeeting === true,
  };
}

/** App Agenda. */
export const agendaApi: Pick<ServerImpl, 'getAgenda' | 'getAgendaEvent' | 'checkAgendaConflicts' | 'saveAgendaEvent' | 'cancelAgendaEvent' | 'respondAgendaEvent' | 'proposeAgendaTime'> = {
  getAgenda: expose('getAgenda', async (token, org, from, to, person) =>
    agenda.getAgenda(await requireSession(token), orgId(org), str(from, 7), str(to, 7), person ? str(person, 254) : null),
  ),
  getAgendaEvent: expose('getAgendaEvent', async (token, eid) => agenda.getAgendaEvent(await requireSession(token), id(eid))),
  checkAgendaConflicts: expose('checkAgendaConflicts', async (token, org, input) => agenda.checkAgendaConflicts(await requireSession(token), orgId(org), parseEvent(input))),
  saveAgendaEvent: expose('saveAgendaEvent', async (token, org, input) => agenda.saveAgendaEvent(await requireSession(token), orgId(org), parseEvent(input))),
  cancelAgendaEvent: expose('cancelAgendaEvent', async (token, eid) => agenda.cancelAgendaEvent(await requireSession(token), id(eid))),
  respondAgendaEvent: expose('respondAgendaEvent', async (token, eid, response, note) =>
    agenda.respondAgendaEvent(await requireSession(token), id(eid), str(response, 20) as AgendaResponse, str(note, 2000)),
  ),
  proposeAgendaTime: expose('proposeAgendaTime', async (token, eid, start, end, note) =>
    agenda.proposeAgendaTime(await requireSession(token), id(eid), str(start, 40), str(end, 40), str(note, 2000)),
  ),
};
