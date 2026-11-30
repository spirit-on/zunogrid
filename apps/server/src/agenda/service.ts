import {
  AGENDA_LIMITS,
  AGENDA_REMINDERS,
  agendaMonths,
  agendaOverlaps,
  buildIcs,
  type AgendaConflict,
  type AgendaEvent,
  type AgendaEventInput,
  type AgendaResponse,
  type AgendaView,
  type AuthSession,
} from '@smarthub/shared';
import { chatPersonKey } from '@smarthub/shared';
import { agendaEvents, agendaInvites, type AgendaEventRow, type AgendaInviteRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { wantsAgendaEmail } from '../notifications/prefs';
import { createMeeting } from '../meet/service';
import { notify } from '../notifications/service';
import { activeMemberNames, enabledApps, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/** App Agenda. Ver packages/shared/src/agenda.ts. */

const APP = 'agenda';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOT_FOUND = 'Evento não encontrado.';
const now = () => new Date().toISOString();

interface Ctx extends AppAccess {
  email: string;
  orgId: string;
  names: Map<string, string>;
}

async function context(session: AuthSession, orgId: string): Promise<Ctx> {
  const access = await requireOrgApp(session, orgId, APP);
  return { ...access, email: session.user.email.toLowerCase(), orgId, names: await activeMemberNames(orgId) };
}

interface StoredAttendee {
  email: string;
  external: boolean;
  required: boolean;
  response: AgendaResponse;
  proposal: { start: string; end: string } | null;
  note: string;
}

const attendeesOf = (row: AgendaEventRow): StoredAttendee[] => {
  try {
    return JSON.parse(row.data.participantes || '[]');
  } catch {
    return [];
  }
};

const isOrganizer = (row: AgendaEventRow, email: string) => row.data.organizador === email;
const attendeeOf = (row: AgendaEventRow, email: string) => attendeesOf(row).find((a) => !a.external && a.email === email) ?? null;
const takesPart = (row: AgendaEventRow, email: string) => isOrganizer(row, email) || !!attendeeOf(row, email);

function toEvent(row: AgendaEventRow, ctx: Ctx): AgendaEvent {
  const d = row.data;
  const mine = takesPart(row, ctx.email);
  const busyOnly = d.privado === 'SIM' && !mine && ctx.appRole !== 'ADMIN';
  const nameOf = (email: string) => ctx.names.get(email) || email.split('@')[0]!;
  return {
    id: d.id,
    title: busyOnly ? 'Ocupado' : d.titulo,
    description: busyOnly ? '' : d.descricao,
    location: busyOnly ? '' : d.local,
    start: d.inicio,
    end: d.fim,
    allDay: d.dia_todo === 'SIM',
    organizer: d.organizador,
    organizerName: nameOf(d.organizador),
    attendees: busyOnly ? [] : attendeesOf(row).map((a) => ({ ...a, name: a.external ? a.email : nameOf(a.email) })),
    meetingId: busyOnly ? null : d.reuniao_id || null,
    private: d.privado === 'SIM',
    busyOnly,
    reminderMinutes: d.lembrete_min === '' ? null : Number(d.lembrete_min),
    canceled: d.cancelado === 'SIM',
    canEdit: isOrganizer(row, ctx.email) || ctx.appRole === 'ADMIN',
    myResponse: isOrganizer(row, ctx.email) ? 'ACCEPTED' : (attendeeOf(row, ctx.email)?.response ?? null),
    sequence: Number(d.sequencia) || 0,
  };
}

async function requireEvent(session: AuthSession, eventId: string): Promise<{ row: AgendaEventRow; ctx: Ctx }> {
  const row = await agendaEvents.byId(eventId);
  if (!row) throw new PublicError(NOT_FOUND);
  try {
    return { row, ctx: await context(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad|não tem acesso|não está instalado/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
}

/* --------------------------------------------------------------------------------------- índice e lembrete */

/** Janela de 10 min (UTC) de um horário: `AAAA-MM-DDTHH:M`. */
export const reminderSlot = (iso: string) => {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 14)}${Math.floor(d.getUTCMinutes() / 10)}`;
};

/** Início real (dia inteiro: 8h de Brasília do dia) para o lembrete. */
const startInstant = (row: AgendaEventRow) => (row.data.dia_todo === 'SIM' ? `${row.data.inicio.slice(0, 10)}T11:00:00.000Z` : row.data.inicio);

/** Refaz o índice do evento: quem organiza e quem foi convidado (da org), por mês; lembrete de quem não recusou. */
async function reindex(row: AgendaEventRow): Promise<void> {
  const table = agendaInvites();
  const old = await table.where('evento_id', row.data.id);
  if (old.length) await table.deleteRows(old);
  const people = new Map<string, StoredAttendee | null>([[row.data.organizador, null]]);
  for (const a of attendeesOf(row)) if (!a.external) people.set(a.email, a);
  const months = agendaMonths(row.data.inicio, row.data.fim);
  const minutes = row.data.lembrete_min === '' ? null : Number(row.data.lembrete_min);
  const remindAt = minutes === null || row.data.cancelado === 'SIM' ? null : new Date(Date.parse(startInstant(row)) - minutes * 60_000).toISOString();
  const rows: Promise<unknown>[] = [];
  for (const [email, attendee] of people) {
    const remind = remindAt && attendee?.response !== 'DECLINED' && remindAt > now() ? reminderSlot(remindAt) : '';
    months.forEach((mes, i) =>
      rows.push(
        table.insert({
          id: `${row.data.id}_${chatPersonKey(email)}_${mes}`,
          org_id: row.data.org_id,
          evento_id: row.data.id,
          email,
          mes,
          // Lembrete só numa linha por pessoa (a do 1º mês).
          lembrete: i === 0 ? remind : '',
          lembrado: '',
        }),
      ),
    );
  }
  await Promise.all(rows);
}

/** Lembretes (Function agendada `chatTasks`, a cada 10 min): os da janela atual e da anterior que ainda não saíram. */
export async function runAgendaReminders(): Promise<void> {
  const table = agendaInvites();
  const slots = [reminderSlot(new Date(Date.now() - 10 * 60_000).toISOString()), reminderSlot(now())];
  for (const slot of slots) {
    for (const invite of await table.whereAll({ lembrete: slot, lembrado: '' })) {
      await table.update(invite, { lembrado: 'SIM' });
      const row = await agendaEvents.byId(invite.data.evento_id);
      if (!row || row.data.cancelado === 'SIM') continue;
      const minutes = Number(row.data.lembrete_min);
      const when = minutes === 0 ? 'Agora' : AGENDA_REMINDERS.find((r) => r.value === minutes)?.label.replace(' antes', '') ?? '';
      await notify(row.data.org_id, [invite.data.email], {
        kind: 'agenda',
        title: `${when ? `${minutes === 0 ? 'Agora' : `Em ${when}`}: ` : ''}${row.data.titulo}`,
        body: [whenLabel(row), row.data.local].filter(Boolean).join(' · '),
        path: await eventPath(row),
        tag: `agenda.${row.data.id}`,
      });
    }
  }
}

const orgKeys = new Map<string, string>();
async function eventPath(row: AgendaEventRow): Promise<string> {
  if (!orgKeys.has(row.data.org_id)) {
    const { findOrgById } = await import('../db');
    const org = await findOrgById(row.data.org_id);
    orgKeys.set(row.data.org_id, org?.data.chave ?? '');
  }
  return `/o/${orgKeys.get(row.data.org_id)}/agenda?evento=${row.data.id}`;
}

const DATE_FMT = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const DAY_FMT = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short' });
function whenLabel(row: AgendaEventRow): string {
  return row.data.dia_todo === 'SIM' ? `${DAY_FMT.format(new Date(`${row.data.inicio.slice(0, 10)}T12:00:00Z`))} (dia inteiro)` : DATE_FMT.format(new Date(row.data.inicio));
}

/* --------------------------------------------------------------------------------------------- leitura */

export async function getAgenda(session: AuthSession, orgId: string, from: string, to: string, person: string | null): Promise<AgendaView> {
  const ctx = await context(session, orgId);
  if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to) || to < from) throw new PublicError('Período inválido.');
  const months = agendaMonths(`${from}-01`, `${to}-01`);
  if (months.length > 3) throw new PublicError('Até 3 meses por vez.');
  const target = (person ?? ctx.email).toLowerCase();
  if (target !== ctx.email && !ctx.names.has(target)) throw new PublicError('Pessoa não encontrada.');
  const invites = (await Promise.all(months.map((mes) => agendaInvites().whereAll({ org_id: orgId, email: target, mes })))).flat();
  const ids = [...new Set(invites.map((i) => i.data.evento_id))];
  const rows = (await Promise.all(ids.map((id) => agendaEvents.byId(id)))).filter((r): r is AgendaEventRow => !!r);
  // Cancelado: só quem participa vê (riscado); na agenda de outra pessoa, some.
  const visible = rows.filter((r) => r.data.cancelado !== 'SIM' || takesPart(r, ctx.email));
  return {
    events: visible.map((r) => toEvent(r, ctx)).sort((a, b) => a.start.localeCompare(b.start)),
    people: [...ctx.names].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    canCreate: ctx.appRole !== 'VIEWER',
    meetAvailable: enabledApps(ctx.org).includes('reunioes') && !ctx.blockedApps.includes('reunioes'),
  };
}

export async function getAgendaEvent(session: AuthSession, eventId: string): Promise<AgendaEvent> {
  const { row, ctx } = await requireEvent(session, eventId);
  return toEvent(row, ctx);
}

/* ------------------------------------------------------------------------------------------- conferência */

function cleanTimes(input: { start: string; end: string; allDay: boolean }): { start: string; end: string } {
  if (input.allDay) {
    const start = String(input.start).slice(0, 10);
    const end = String(input.end || input.start).slice(0, 10);
    if (!DAY.test(start) || !DAY.test(end)) throw new PublicError('Datas inválidas.');
    if (end < start) throw new PublicError('O evento termina antes de começar.');
    if ((Date.parse(end) - Date.parse(start)) / 86_400_000 > AGENDA_LIMITS.maxDays) throw new PublicError(`Evento de até ${AGENDA_LIMITS.maxDays} dias.`);
    return { start, end };
  }
  const s = Date.parse(input.start);
  const e = Date.parse(input.end);
  if (Number.isNaN(s) || Number.isNaN(e)) throw new PublicError('Horários inválidos.');
  if (e <= s) throw new PublicError('O evento termina antes de começar.');
  if ((e - s) / 86_400_000 > AGENDA_LIMITS.maxDays) throw new PublicError(`Evento de até ${AGENDA_LIMITS.maxDays} dias.`);
  return { start: new Date(s).toISOString(), end: new Date(e).toISOString() };
}

/** Intervalo comparável (dia inteiro vira o dia todo em UTC). */
const span = (start: string, end: string, allDay: boolean) => (allDay ? { start: `${start.slice(0, 10)}T00:00:00.000Z`, end: `${end.slice(0, 10)}T23:59:59.999Z` } : { start, end });

export async function checkAgendaConflicts(session: AuthSession, orgId: string, input: AgendaEventInput): Promise<AgendaConflict[]> {
  const ctx = await context(session, orgId);
  const times = cleanTimes(input);
  const mine = span(times.start, times.end, input.allDay);
  const people = [...new Set([ctx.email, ...input.attendees.map((a) => String(a.email).toLowerCase()).filter((e) => ctx.names.has(e))])];
  const months = agendaMonths(mine.start, mine.end);
  const out: AgendaConflict[] = [];
  await Promise.all(
    people.map(async (email) => {
      const invites = (await Promise.all(months.map((mes) => agendaInvites().whereAll({ org_id: orgId, email, mes })))).flat();
      const ids = [...new Set(invites.map((i) => i.data.evento_id))].filter((id) => id !== input.id);
      for (const row of (await Promise.all(ids.map((id) => agendaEvents.byId(id)))).filter((r): r is AgendaEventRow => !!r)) {
        if (row.data.cancelado === 'SIM') continue;
        if (!isOrganizer(row, email) && attendeeOf(row, email)?.response === 'DECLINED') continue;
        const other = span(row.data.inicio, row.data.fim, row.data.dia_todo === 'SIM');
        if (!agendaOverlaps(mine.start, mine.end, other.start, other.end)) continue;
        const seen = row.data.privado === 'SIM' && !takesPart(row, ctx.email);
        out.push({ email, name: ctx.names.get(email) || email, title: seen ? 'Ocupado' : row.data.titulo, start: row.data.inicio, end: row.data.fim });
      }
    }),
  );
  return out.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.start.localeCompare(b.start));
}

/* --------------------------------------------------------------------------------------------- gravação */

/**
 * Convite por e-mail com o .ics: externos sempre; quem é da org, se não desligou em Notificações
 * (`agendaEmail`), e com o botão para abrir no Zunogrid. Falha no envio vai para o log.
 */
async function emailInvites(row: AgendaEventRow, ctx: Ctx, emails: string[], method: 'REQUEST' | 'CANCEL', organizerName: string) {
  if (!emails.length) return;
  const event = toEvent(row, { ...ctx, appRole: 'ADMIN' });
  const link = `${appUrl()}/#${await eventPath(row)}`;
  const when = whenLabel(row);
  await Promise.all(
    emails.map(async (to) => {
      try {
        const member = ctx.names.has(to);
        if (member && !(await wantsAgendaEmail(to))) return;
        const content = Buffer.from(buildIcs(event, { method, url: member ? link : undefined })).toString('base64');
        await sendEmail({
          to,
          subject: method === 'CANCEL' ? `Cancelado: ${row.data.titulo}` : `Convite: ${row.data.titulo} (${when})`,
          text: `${organizerName} ${method === 'CANCEL' ? 'cancelou' : 'convidou você para'} "${row.data.titulo}"\n${when}${row.data.local ? `\n${row.data.local}` : ''}\n\n${row.data.descricao}\n\nO convite está anexado (arquivo .ics): abra para pôr no seu calendário.`,
          html: emailHtml({
            title: method === 'CANCEL' ? `Evento cancelado: ${row.data.titulo}` : `Convite: ${row.data.titulo}`,
            paragraphs: [`${organizerName} (${ctx.org.data.nome}) ${method === 'CANCEL' ? 'cancelou este evento.' : 'convidou você.'}`, `${when}${row.data.local ? ` · ${row.data.local}` : ''}`, row.data.descricao].filter(Boolean),
            action: member && method === 'REQUEST' ? { label: 'Responder no Zunogrid', url: link } : undefined,
            footer: member
              ? 'O convite está anexado (arquivo .ics) para o seu calendário. Para não receber estes e-mails, desligue em Notificações no Zunogrid.'
              : 'O convite está anexado (arquivo .ics): abra para pôr no seu calendário (Google, Outlook, Apple).',
          }),
          attachments: [{ filename: method === 'CANCEL' ? 'cancelamento.ics' : 'convite.ics', content, contentType: `text/calendar; method=${method}` }],
        });
      } catch (error) {
        console.error('[agenda] convite por e-mail falhou', error);
      }
    }),
  );
}

export async function saveAgendaEvent(session: AuthSession, orgId: string, input: AgendaEventInput): Promise<AgendaEvent> {
  const ctx = await context(session, orgId);
  requireAppRole(ctx, 'EDITOR');
  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim();
  if (!title) throw new PublicError('Dê um título ao evento.');
  if (title.length > AGENDA_LIMITS.title) throw new PublicError(`Título com no máximo ${AGENDA_LIMITS.title} caracteres.`);
  const description = String(input.description ?? '').trim().slice(0, AGENDA_LIMITS.description);
  const location = String(input.location ?? '').trim().slice(0, AGENDA_LIMITS.location);
  const times = cleanTimes(input);
  const reminder = input.reminderMinutes === null || input.reminderMinutes === undefined ? '' : String(AGENDA_REMINDERS.find((r) => r.value === Number(input.reminderMinutes))?.value ?? 10);
  if (!Array.isArray(input.attendees) || input.attendees.length > AGENDA_LIMITS.attendees) throw new PublicError(`Até ${AGENDA_LIMITS.attendees} participantes.`);

  const current = input.id ? await agendaEvents.byId(input.id) : null;
  if (input.id && (!current || current.data.org_id !== orgId)) throw new PublicError(NOT_FOUND);
  if (current && !isOrganizer(current, ctx.email) && ctx.appRole !== 'ADMIN') throw new PublicError('Só quem organizou (ou o Administrador do app) muda o evento.');
  if (current?.data.cancelado === 'SIM') throw new PublicError('Evento cancelado.');
  const organizer = current?.data.organizador ?? ctx.email;
  const timeChanged = !current || current.data.inicio !== times.start || current.data.fim !== times.end || (current.data.dia_todo === 'SIM') !== !!input.allDay;

  // Participantes: da org (pelo cadastro) ou de fora (e-mail válido). Mantém a resposta de quem já estava, salvo se o horário mudou.
  const before = new Map(current ? attendeesOf(current).map((a) => [a.email, a] as const) : []);
  const seen = new Set<string>();
  const attendees: StoredAttendee[] = [];
  for (const a of input.attendees) {
    const email = String(a?.email ?? '').trim().toLowerCase();
    if (!email || email === organizer || seen.has(email)) continue;
    if (!EMAIL.test(email)) throw new PublicError(`E-mail inválido: ${email}`);
    seen.add(email);
    const external = !ctx.names.has(email);
    const old = before.get(email);
    attendees.push({ email, external, required: a.required !== false, response: old && !timeChanged ? old.response : 'PENDING', proposal: timeChanged ? null : (old?.proposal ?? null), note: timeChanged ? '' : (old?.note ?? '') });
  }

  let meetingId = current?.data.reuniao_id ?? '';
  if (input.withMeeting && !meetingId) {
    if (!enabledApps(ctx.org).includes('reunioes')) throw new PublicError('Para criar a sala junto, instale o app Reuniões.');
    meetingId = (await createMeeting(session, orgId, { name: title, adhoc: true })).id;
  }

  const at = now();
  const id = current?.data.id ?? uuid();
  const cols = {
    titulo: title,
    descricao: description,
    local: location,
    inicio: times.start,
    fim: times.end,
    dia_todo: input.allDay ? 'SIM' : '',
    participantes: JSON.stringify(attendees),
    reuniao_id: meetingId,
    privado: input.private ? 'SIM' : '',
    lembrete_min: reminder,
    atualizado_em: at,
  };
  await withScriptLock(async () => {
    if (current) await agendaEvents.update(current, { ...cols, sequencia: String((Number(current.data.sequencia) || 0) + 1) });
    else await agendaEvents.insert({ id, org_id: orgId, ...cols, organizador: organizer, cancelado: '', sequencia: '0', criado_em: at });
  }, `agenda.${id}`);
  const row = (await agendaEvents.byId(id))!;
  await reindex(row);

  // Avisos: quem é novo recebe o convite; quem já estava, a mudança de horário. Externos: e-mail com o .ics.
  const author = session.user.name || ctx.email;
  const path = await eventPath(row);
  const fresh = attendees.filter((a) => !before.has(a.email));
  const kept = attendees.filter((a) => before.has(a.email));
  await Promise.all([
    notify(orgId, fresh.filter((a) => !a.external).map((a) => a.email), { kind: 'agenda', title: `${author} convidou você: ${title}`, body: whenLabel(row), path, tag: `agenda.${id}` }, ctx.email),
    timeChanged && current
      ? notify(orgId, kept.filter((a) => !a.external).map((a) => a.email), { kind: 'agenda', title: `Mudou o horário: ${title}`, body: `${whenLabel(row)} · confirme de novo`, path, tag: `agenda.${id}` }, ctx.email)
      : Promise.resolve(),
    emailInvites(row, ctx, attendees.filter((a) => !before.has(a.email) || timeChanged).map((a) => a.email), 'REQUEST', author),
  ]);
  return toEvent(row, ctx);
}

export async function cancelAgendaEvent(session: AuthSession, eventId: string): Promise<void> {
  const { row, ctx } = await requireEvent(session, eventId);
  if (!isOrganizer(row, ctx.email) && ctx.appRole !== 'ADMIN') throw new PublicError('Só quem organizou (ou o Administrador do app) cancela o evento.');
  if (row.data.cancelado === 'SIM') return;
  await agendaEvents.update(row, { cancelado: 'SIM', sequencia: String((Number(row.data.sequencia) || 0) + 1), atualizado_em: now() });
  const fresh = (await agendaEvents.byId(eventId))!;
  await reindex(fresh);
  const attendees = attendeesOf(fresh);
  await Promise.all([
    notify(row.data.org_id, attendees.filter((a) => !a.external).map((a) => a.email), { kind: 'agenda', title: `Cancelado: ${row.data.titulo}`, body: whenLabel(row), path: await eventPath(row), tag: `agenda.${eventId}` }, ctx.email),
    emailInvites(fresh, ctx, attendees.map((a) => a.email), 'CANCEL', session.user.name || ctx.email),
  ]);
}

const RESPONSE_LABEL: Record<AgendaResponse, string> = { PENDING: 'ainda não respondeu', ACCEPTED: 'vai', TENTATIVE: 'talvez vá', DECLINED: 'não vai' };

async function changeMine(session: AuthSession, eventId: string, change: (a: StoredAttendee) => void): Promise<{ row: AgendaEventRow; ctx: Ctx; me: StoredAttendee }> {
  const { row, ctx } = await requireEvent(session, eventId);
  if (row.data.cancelado === 'SIM') throw new PublicError('Evento cancelado.');
  let me: StoredAttendee | null = null;
  await withScriptLock(async () => {
    const fresh = (await agendaEvents.byId(eventId))!;
    const list = attendeesOf(fresh);
    me = list.find((a) => !a.external && a.email === ctx.email) ?? null;
    if (!me) throw new PublicError('Você não foi convidado para este evento.');
    change(me);
    await agendaEvents.update(fresh, { participantes: JSON.stringify(list), atualizado_em: now() });
  }, `agenda.${eventId}`);
  const fresh = (await agendaEvents.byId(eventId))!;
  await reindex(fresh);
  return { row: fresh, ctx, me: me! };
}

export async function respondAgendaEvent(session: AuthSession, eventId: string, response: AgendaResponse, note: string): Promise<AgendaEvent> {
  if (!['ACCEPTED', 'TENTATIVE', 'DECLINED'].includes(response)) throw new PublicError('Resposta inválida.');
  const { row, ctx } = await changeMine(session, eventId, (a) => {
    a.response = response;
    a.note = String(note ?? '').trim().slice(0, AGENDA_LIMITS.note);
  });
  await notify(row.data.org_id, [row.data.organizador], { kind: 'agenda', title: `${session.user.name} ${RESPONSE_LABEL[response]}: ${row.data.titulo}`, body: note || whenLabel(row), path: await eventPath(row), tag: `agenda.${eventId}` }, ctx.email);
  return toEvent(row, ctx);
}

export async function proposeAgendaTime(session: AuthSession, eventId: string, start: string, end: string, note: string): Promise<AgendaEvent> {
  const { row: current } = await requireEvent(session, eventId);
  const times = cleanTimes({ start, end, allDay: current.data.dia_todo === 'SIM' });
  const { row, ctx } = await changeMine(session, eventId, (a) => {
    a.proposal = times;
    a.note = String(note ?? '').trim().slice(0, AGENDA_LIMITS.note);
    if (a.response === 'ACCEPTED') a.response = 'TENTATIVE';
  });
  await notify(row.data.org_id, [row.data.organizador], { kind: 'agenda', title: `${session.user.name} sugeriu outro horário: ${row.data.titulo}`, body: note || 'Veja na Agenda', path: await eventPath(row), tag: `agenda.${eventId}` }, ctx.email);
  return toEvent(row, ctx);
}

export type { AgendaInviteRow };
