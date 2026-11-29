import type { HrAbsenceInput, HrCatalogInput, HrPersonInput, HrSelfInput, ServerImpl } from '@smarthub/shared';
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
    departmentId: nullable(d.departmentId, 100),
    branchId: nullable(d.branchId, 100),
    allocations: Array.isArray(d.allocations) ? d.allocations : [],
    // Conteúdo conferido em hr/clean.ts; aqui só o formato.
    personal: d.personal && typeof d.personal === 'object' ? (d.personal as HrPersonInput['personal']) : null,
    professional: d.professional && typeof d.professional === 'object' ? (d.professional as HrPersonInput['professional']) : null,
  };
}

function parseSelf(value: unknown): HrSelfInput {
  const d = requireObject(value);
  return { personal: requireObject(d.personal) as unknown as HrSelfInput['personal'], professional: requireObject(d.professional) as unknown as HrSelfInput['professional'] };
}

function parseCatalog(value: unknown): HrCatalogInput {
  const d = requireObject(value);
  return { id: nullable(d.id, 100), kind: text(d.kind, 20) as HrCatalogInput['kind'], name: text(d.name, 500), detail: text(d.detail, 500), parentId: nullable(d.parentId, 100), headId: nullable(d.headId, 100) };
}

function parseAbsence(value: unknown): HrAbsenceInput {
  const d = requireObject(value);
  return { personId: nullable(d.personId, 100), type: text(d.type, 20) as HrAbsenceInput['type'], start: text(d.start, 10), end: text(d.end, 10), note: text(d.note, 5000) };
}

type HrApi = Pick<ServerImpl, 'getHr' | 'saveHrPerson' | 'getHrPerson' | 'saveHrSelf' | 'saveHrCatalogItem' | 'deleteHrCatalogItem' | 'deleteHrPerson' | 'requestHrAbsence' | 'decideHrAbsence' | 'cancelHrAbsence'>;

/** App RH. */
export const hrApi: HrApi = {
  getHr: expose('getHr', async (token, org, year) => hr.getHr(await requireSession(token), orgId(org), typeof year === 'number' ? year : NaN)),
  saveHrPerson: expose('saveHrPerson', async (token, org, input) => hr.saveHrPerson(await requireSession(token), orgId(org), parsePerson(input))),
  getHrPerson: expose('getHrPerson', async (token, pid) => hr.getHrPerson(await requireSession(token), id(pid, 'Pessoa'))),
  saveHrSelf: expose('saveHrSelf', async (token, pid, input) => hr.saveHrSelf(await requireSession(token), id(pid, 'Pessoa'), parseSelf(input))),
  saveHrCatalogItem: expose('saveHrCatalogItem', async (token, org, input) => hr.saveHrCatalogItem(await requireSession(token), orgId(org), parseCatalog(input))),
  deleteHrCatalogItem: expose('deleteHrCatalogItem', async (token, iid) => hr.deleteHrCatalogItem(await requireSession(token), id(iid, 'Item'))),
  deleteHrPerson: expose('deleteHrPerson', async (token, pid) => hr.deleteHrPerson(await requireSession(token), id(pid, 'Pessoa'))),
  requestHrAbsence: expose('requestHrAbsence', async (token, org, input) => hr.requestHrAbsence(await requireSession(token), orgId(org), parseAbsence(input))),
  decideHrAbsence: expose('decideHrAbsence', async (token, aid, approve, note) => hr.decideHrAbsence(await requireSession(token), id(aid, 'Ausência'), approve === true, text(note, 5000))),
  cancelHrAbsence: expose('cancelHrAbsence', async (token, aid) => hr.cancelHrAbsence(await requireSession(token), id(aid, 'Ausência'))),
};
