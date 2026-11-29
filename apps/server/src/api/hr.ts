import type { HrAbsenceInput, HrPersonInput, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as hr from '../hr/service';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const id = (value: unknown, what: string) => requireString(value, `${what} não encontrada.`, 100);
const text = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const nullable = (value: unknown, max: number) => (value === undefined || value === null || value === '' ? null : text(value, max));

function parsePerson(value: unknown): HrPersonInput {
  const d = requireObject(value);
  return {
    id: nullable(d.id, 100),
    name: text(d.name, 500),
    email: nullable(d.email, 254),
    jobTitle: text(d.jobTitle, 500),
    department: text(d.department, 500),
    managerId: nullable(d.managerId, 100),
    startDate: nullable(d.startDate, 10),
    birthday: nullable(d.birthday, 5),
    phone: text(d.phone, 100),
    location: text(d.location, 500),
    contract: text(d.contract, 20) as HrPersonInput['contract'],
    active: d.active !== false,
    endDate: nullable(d.endDate, 10),
  };
}

function parseAbsence(value: unknown): HrAbsenceInput {
  const d = requireObject(value);
  return { personId: nullable(d.personId, 100), type: text(d.type, 20) as HrAbsenceInput['type'], start: text(d.start, 10), end: text(d.end, 10), note: text(d.note, 5000) };
}

type HrApi = Pick<ServerImpl, 'getHr' | 'saveHrPerson' | 'deleteHrPerson' | 'requestHrAbsence' | 'decideHrAbsence' | 'cancelHrAbsence'>;

/** App RH. */
export const hrApi: HrApi = {
  getHr: expose('getHr', async (token, org, year) => hr.getHr(await requireSession(token), orgId(org), typeof year === 'number' ? year : NaN)),
  saveHrPerson: expose('saveHrPerson', async (token, org, input) => hr.saveHrPerson(await requireSession(token), orgId(org), parsePerson(input))),
  deleteHrPerson: expose('deleteHrPerson', async (token, pid) => hr.deleteHrPerson(await requireSession(token), id(pid, 'Pessoa'))),
  requestHrAbsence: expose('requestHrAbsence', async (token, org, input) => hr.requestHrAbsence(await requireSession(token), orgId(org), parseAbsence(input))),
  decideHrAbsence: expose('decideHrAbsence', async (token, aid, approve, note) => hr.decideHrAbsence(await requireSession(token), id(aid, 'Ausência'), approve === true, text(note, 5000))),
  cancelHrAbsence: expose('cancelHrAbsence', async (token, aid) => hr.cancelHrAbsence(await requireSession(token), id(aid, 'Ausência'))),
};
