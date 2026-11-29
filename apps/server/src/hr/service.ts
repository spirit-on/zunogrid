import {
  HR_ABSENCE_TYPES,
  HR_CONTRACTS,
  HR_LIMITS,
  type AuthSession,
  type HrAbsence,
  type HrAbsenceInput,
  type HrAbsenceStatus,
  type HrAbsenceType,
  type HrContract,
  type HrOverview,
  type HrPerson,
  type HrPersonInput,
} from '@smarthub/shared';
import { hrAbsences, hrPeople, type HrAbsenceRow, type HrPersonRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/** App RH. Ver packages/shared/src/hr.ts. */

const APP = 'rh';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const now = () => new Date().toISOString();
const STATUS_OF: Record<string, HrAbsenceStatus> = { PENDENTE: 'PENDING', APROVADA: 'APPROVED', RECUSADA: 'DENIED', CANCELADA: 'CANCELED' };

type Who = AppAccess & { email: string };

async function access(session: AuthSession, orgId: string): Promise<Who> {
  return { ...(await requireOrgApp(session, orgId, APP)), email: session.user.email.toLowerCase() };
}

async function guarded<T extends { data: { org_id: string } }>(row: T | null, session: AuthSession, notFound: string): Promise<{ row: T; who: Who }> {
  if (!row) throw new PublicError(notFound);
  try {
    return { row, who: await access(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(notFound);
    throw error;
  }
}

const isManager = (who: Who) => who.appRole === 'ADMIN';

function toPerson(row: HrPersonRow, who: Who): HrPerson {
  const d = row.data;
  return {
    id: d.id,
    name: d.nome,
    email: d.email || null,
    jobTitle: d.cargo,
    department: d.area,
    managerId: d.gestor_id || null,
    startDate: d.admissao || null,
    birthday: d.aniversario || null,
    phone: d.telefone,
    location: d.local,
    contract: isManager(who) ? ((d.contrato || 'CLT') as HrContract) : null,
    active: d.ativo !== 'NAO',
    endDate: d.desligamento || null,
  };
}

/** Minha ficha (pelo e-mail de login). */
const meOf = (people: HrPersonRow[], who: Who) => people.find((p) => p.data.email && p.data.email === who.email) ?? null;

/** Pode decidir a ausência de `personId`: Administrador, ou o gestor dela (pela ficha, ligado ao meu e-mail). */
function canDecideFor(personId: string, people: HrPersonRow[], who: Who): boolean {
  if (isManager(who)) return true;
  const me = meOf(people, who);
  const person = people.find((p) => p.data.id === personId);
  return !!me && !!person && person.data.gestor_id === me.data.id && person.data.id !== me.data.id;
}

/** Vê o motivo (tipo sensível, nota) e as pendentes: a própria pessoa, quem pode decidir, quem pediu. */
function seesDetails(row: HrAbsenceRow, people: HrPersonRow[], who: Who): boolean {
  const me = meOf(people, who);
  return (!!me && me.data.id === row.data.pessoa_id) || row.data.pedido_por === who.email || canDecideFor(row.data.pessoa_id, people, who);
}

function toAbsence(row: HrAbsenceRow, people: HrPersonRow[], who: Who, today: string): HrAbsence {
  const d = row.data;
  const details = seesDetails(row, people, who);
  const sensitive = HR_ABSENCE_TYPES.find((t) => t.value === d.tipo)?.sensitive ?? false;
  const status = STATUS_OF[d.status] ?? 'PENDING';
  return {
    id: d.id,
    personId: d.pessoa_id,
    type: (details || !sensitive ? d.tipo : 'AUSENTE') as HrAbsenceType,
    start: d.inicio,
    end: d.fim,
    status,
    note: details ? d.nota : '',
    decisionNote: details ? d.nota_decisao : '',
    requestedBy: d.pedido_por,
    decidedBy: d.decidido_por,
    createdAt: d.criado_em,
    canDecide: status === 'PENDING' && canDecideFor(d.pessoa_id, people, who),
    canCancel: (status === 'PENDING' || status === 'APPROVED') && d.fim >= today && (d.pedido_por === who.email || isManager(who)),
  };
}

const todayBr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export async function getHr(session: AuthSession, orgId: string, year: number): Promise<HrOverview> {
  const who = await access(session, orgId);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new PublicError('Ano inválido.');
  const [people, starting, ending] = await Promise.all([
    hrPeople.list(orgId),
    hrAbsences.listWhere(orgId, { ano_inicio: String(year) }),
    hrAbsences.listWhere(orgId, { ano_fim: String(year) }),
  ]);
  const today = todayBr();
  const rows = [...new Map([...starting, ...ending].map((r) => [r.data.id, r] as const)).values()];
  // Aprovadas: todo mundo vê (é a agenda). Pendentes, recusadas e canceladas: só quem vê os detalhes.
  const visible = rows.filter((r) => r.data.status === 'APROVADA' || seesDetails(r, people, who));
  return {
    people: people.map((p) => toPerson(p, who)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    absences: visible.map((r) => toAbsence(r, people, who, today)).sort((a, b) => a.start.localeCompare(b.start)),
    year,
    meId: meOf(people, who)?.data.id ?? null,
    canManage: isManager(who),
  };
}

/* ---------------------------------------------------------------------------------------------- pessoas */

function text(value: unknown, max: number, what: string, required = false): string {
  const t = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (required && !t) throw new PublicError(`Preencha ${what}.`);
  if (t.length > max) throw new PublicError(`${what[0]!.toUpperCase()}${what.slice(1)} com no máximo ${max} caracteres.`);
  return t;
}

function date(value: unknown, what: string): string {
  if (value === null || value === undefined || value === '') return '';
  const t = String(value);
  if (!DATE.test(t) || Number.isNaN(Date.parse(`${t}T12:00:00Z`))) throw new PublicError(`${what} inválida.`);
  return t;
}

export async function saveHrPerson(session: AuthSession, orgId: string, input: HrPersonInput): Promise<HrPerson> {
  const who = await access(session, orgId);
  requireAppRole(who, 'ADMIN');
  const email = input.email ? String(input.email).trim().toLowerCase() : '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PublicError('E-mail inválido.');
  if (input.birthday && !DAY.test(String(input.birthday))) throw new PublicError('Aniversário inválido (dia e mês).');
  const columns = {
    nome: text(input.name, HR_LIMITS.name, 'o nome', true),
    email,
    cargo: text(input.jobTitle, HR_LIMITS.text, 'o cargo'),
    area: text(input.department, HR_LIMITS.text, 'a área'),
    admissao: date(input.startDate, 'Data de admissão'),
    aniversario: input.birthday ? String(input.birthday) : '',
    telefone: text(input.phone, HR_LIMITS.phone, 'o telefone'),
    local: text(input.location, HR_LIMITS.text, 'o local'),
    contrato: HR_CONTRACTS.some((c) => c.value === input.contract) ? input.contract : 'CLT',
    ativo: input.active === false ? 'NAO' : 'SIM',
    desligamento: input.active === false ? date(input.endDate, 'Data de desligamento') : '',
  };
  const id = await withScriptLock(async () => {
    const people = await hrPeople.list(orgId);
    const current = input.id ? people.find((p) => p.data.id === input.id) : null;
    if (input.id && !current) throw new PublicError('Pessoa não encontrada.');
    if (email && people.some((p) => p.data.email === email && p.data.id !== input.id)) throw new PublicError('Já existe uma ficha com esse e-mail.');
    // Gestor: outra ficha da org, sem fechar um ciclo (a pessoa não pode estar acima do próprio gestor).
    let managerId = '';
    if (input.managerId) {
      const byId = new Map(people.map((p) => [p.data.id, p] as const));
      if (!byId.has(input.managerId)) throw new PublicError('Gestor não encontrado.');
      for (let m: string | undefined = input.managerId, hops = 0; m && hops < 100; hops++) {
        if (m === input.id) throw new PublicError('A pessoa não pode ser gestora de quem está acima dela.');
        m = byId.get(m)?.data.gestor_id || undefined;
      }
      managerId = input.managerId;
    }
    const at = now();
    if (current) {
      await hrPeople.update(current, { ...columns, gestor_id: managerId, atualizado_em: at });
      return current.data.id;
    }
    const newId = uuid();
    await hrPeople.insert({ id: newId, org_id: orgId, ...columns, gestor_id: managerId, criado_em: at, atualizado_em: at });
    return newId;
  }, `rh.${orgId}`);
  return toPerson((await hrPeople.byId(id))!, who);
}

export async function deleteHrPerson(session: AuthSession, personId: string): Promise<void> {
  const { row, who } = await guarded(await hrPeople.byId(personId), session, 'Pessoa não encontrada.');
  requireAppRole(who, 'ADMIN');
  const orgId = row.data.org_id;
  await withScriptLock(async () => {
    // Quem tinha essa pessoa como gestora fica sem gestor; as ausências dela saem.
    for (const p of await hrPeople.listWhere(orgId, { gestor_id: personId })) await hrPeople.update(p, { gestor_id: '' });
    await hrAbsences.remove(await hrAbsences.listWhere(orgId, { pessoa_id: personId }));
    await hrPeople.remove([row]);
  }, `rh.${orgId}`);
}

/* --------------------------------------------------------------------------------------------- ausências */

export async function requestHrAbsence(session: AuthSession, orgId: string, input: HrAbsenceInput): Promise<HrAbsence> {
  const who = await access(session, orgId);
  const people = await hrPeople.list(orgId);
  const me = meOf(people, who);
  const personId = input.personId || me?.data.id;
  if (!personId) throw new PublicError('Você ainda não tem ficha no RH. Peça ao Administrador do app para cadastrar o seu e-mail.');
  const person = people.find((p) => p.data.id === personId);
  if (!person) throw new PublicError('Pessoa não encontrada.');
  const forOther = !me || me.data.id !== personId;
  if (forOther && !isManager(who)) throw new PublicError('Só o Administrador do app lança ausência para outra pessoa.');
  if (!HR_ABSENCE_TYPES.some((t) => t.value === input.type)) throw new PublicError('Tipo de ausência inválido.');
  const start = date(input.start, 'Data de início');
  const end = date(input.end, 'Data de fim');
  if (!start || !end) throw new PublicError('Informe o início e o fim.');
  if (end < start) throw new PublicError('A ausência termina antes de começar.');
  if (Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 1) throw new PublicError('Ausência longa demais: divida por ano.');
  const note = text(input.note, HR_LIMITS.note, 'a observação');
  // Lançada pelo Administrador para alguém já entra aprovada; o pedido próprio de um Administrador também.
  const approved = isManager(who);
  const at = now();
  const id = uuid();
  await hrAbsences.insert({
    id,
    org_id: orgId,
    pessoa_id: personId,
    tipo: input.type,
    inicio: start,
    fim: end,
    ano_inicio: start.slice(0, 4),
    ano_fim: end.slice(0, 4),
    status: approved ? 'APROVADA' : 'PENDENTE',
    nota: note,
    nota_decisao: '',
    pedido_por: who.email,
    decidido_por: approved ? who.email : '',
    criado_em: at,
    decidido_em: approved ? at : '',
  });
  return toAbsence((await hrAbsences.byId(id))!, people, who, todayBr());
}

export async function decideHrAbsence(session: AuthSession, absenceId: string, approve: boolean, note: string): Promise<HrAbsence> {
  const { row, who } = await guarded(await hrAbsences.byId(absenceId), session, 'Ausência não encontrada.');
  const people = await hrPeople.list(row.data.org_id);
  if (!canDecideFor(row.data.pessoa_id, people, who)) throw new PublicError('Só o gestor da pessoa ou o Administrador do app decide.');
  if (row.data.status !== 'PENDENTE') throw new PublicError('Essa ausência já foi decidida.');
  await hrAbsences.update(row, { status: approve ? 'APROVADA' : 'RECUSADA', nota_decisao: text(note, HR_LIMITS.note, 'a observação'), decidido_por: who.email, decidido_em: now() });
  return toAbsence((await hrAbsences.byId(absenceId))!, people, who, todayBr());
}

export async function cancelHrAbsence(session: AuthSession, absenceId: string): Promise<HrAbsence> {
  const { row, who } = await guarded(await hrAbsences.byId(absenceId), session, 'Ausência não encontrada.');
  const people = await hrPeople.list(row.data.org_id);
  const current = toAbsence(row, people, who, todayBr());
  if (!current.canCancel) throw new PublicError('Essa ausência não pode mais ser cancelada.');
  await hrAbsences.update(row, { status: 'CANCELADA', decidido_por: who.email, decidido_em: now() });
  return toAbsence((await hrAbsences.byId(absenceId))!, people, who, todayBr());
}
