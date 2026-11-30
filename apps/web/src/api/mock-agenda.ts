import { agendaOverlaps, type AgendaAttendee, type AgendaEvent, type AgendaEventInput, type ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** Agenda no servidor falso (localStorage): mesmas regras do servidor, sem lembrete nem e-mail. */
const KEY = 'smarthub.mock.agenda';
type Stored = Omit<AgendaEvent, 'canEdit' | 'myResponse' | 'busyOnly' | 'organizerName'> & { orgId: string };

type AgendaMock = Pick<ServerApi, 'getAgenda' | 'getAgendaEvent' | 'checkAgendaConflicts' | 'saveAgendaEvent' | 'cancelAgendaEvent' | 'respondAgendaEvent' | 'proposeAgendaTime'>;

export function createAgendaMock(ctx: MockContext): AgendaMock {
  const load = () => ctx.load<Stored[]>(KEY, []);
  const save = (list: Stored[]) => ctx.save(KEY, list);
  function access(token: string, orgId: string) {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('agenda')) throw new Error('Organização não encontrada.');
    const people = [...new Set([session.user.email, ...ctx.memberEmails(orgId)])];
    return { me: session.user.email.toLowerCase(), role: org.appRoles.agenda, org, people };
  }
  const takesPart = (e: Stored, me: string) => e.organizer === me || e.attendees.some((a) => a.email === me);
  const view = (e: Stored, me: string, role: string): AgendaEvent => {
    const busyOnly = e.private && !takesPart(e, me) && role !== 'ADMIN';
    const { orgId: _o, ...rest } = e;
    return {
      ...rest,
      title: busyOnly ? 'Ocupado' : e.title,
      description: busyOnly ? '' : e.description,
      location: busyOnly ? '' : e.location,
      attendees: busyOnly ? [] : e.attendees.map((a) => ({ ...a, name: a.external ? a.email : ctx.nameFromEmail(a.email) })),
      organizerName: ctx.nameFromEmail(e.organizer),
      busyOnly,
      canEdit: e.organizer === me || role === 'ADMIN',
      myResponse: e.organizer === me ? 'ACCEPTED' : (e.attendees.find((a) => a.email === me)?.response ?? null),
    };
  };
  const find = (token: string, id: string) => {
    const list = load();
    const e = list.find((x) => x.id === id);
    if (!e) throw new Error('Evento não encontrado.');
    return { list, e, ...access(token, e.orgId) };
  };
  const span = (e: { start: string; end: string; allDay: boolean }) => (e.allDay ? { s: `${e.start.slice(0, 10)}T00:00`, e: `${e.end.slice(0, 10)}T23:59` } : { s: e.start, e: e.end });
  return {
    getAgenda(token, orgId, from, to, person) {
      const { me, role, people, org } = access(token, orgId);
      const target = (person ?? me).toLowerCase();
      const events = load()
        .filter((e) => e.orgId === orgId && takesPart(e, target) && e.start.slice(0, 7) <= to && e.end.slice(0, 7) >= from && (!e.canceled || takesPart(e, me)))
        .map((e) => view(e, me, role))
        .sort((a, b) => a.start.localeCompare(b.start));
      return { events, people: people.map((email) => ({ email, name: ctx.nameFromEmail(email) })), canCreate: role !== 'VIEWER', meetAvailable: org.apps.includes('reunioes') };
    },
    getAgendaEvent(token, id) {
      const { e, me, role } = find(token, id);
      return view(e, me, role);
    },
    checkAgendaConflicts(token, orgId, input) {
      const { me, people } = access(token, orgId);
      const who = [me, ...input.attendees.map((a) => a.email.toLowerCase()).filter((x) => people.includes(x))];
      const mine = span(input);
      return load()
        .filter((e) => e.orgId === orgId && e.id !== input.id && !e.canceled)
        .flatMap((e) => who.filter((p) => takesPart(e, p) && agendaOverlaps(mine.s, mine.e, span(e).s, span(e).e)).map((p) => ({ email: p, name: ctx.nameFromEmail(p), title: e.private && !takesPart(e, me) ? 'Ocupado' : e.title, start: e.start, end: e.end })));
    },
    saveAgendaEvent(token, orgId, input: AgendaEventInput) {
      const { me, role, people } = access(token, orgId);
      if (role === 'VIEWER') throw new Error('Você não tem permissão para fazer isso.');
      if (!input.title.trim()) throw new Error('Dê um título ao evento.');
      if (input.end < input.start || (!input.allDay && input.end === input.start)) throw new Error('O evento termina antes de começar.');
      const list = load();
      const current = input.id ? list.find((e) => e.id === input.id) : undefined;
      if (current && current.organizer !== me && role !== 'ADMIN') throw new Error('Só quem organizou (ou o Administrador do app) muda o evento.');
      const changed = !current || current.start !== input.start || current.end !== input.end;
      const organizer = current?.organizer ?? me;
      const attendees: AgendaAttendee[] = input.attendees
        .filter((a) => a.email && a.email.toLowerCase() !== organizer)
        .map((a) => {
          const email = a.email.toLowerCase();
          const old = current?.attendees.find((x) => x.email === email);
          return { email, name: '', external: !people.includes(email), required: a.required, response: old && !changed ? old.response : 'PENDING', proposal: changed ? null : (old?.proposal ?? null), note: changed ? '' : (old?.note ?? '') };
        });
      const e: Stored = {
        id: current?.id ?? crypto.randomUUID(),
        orgId,
        title: input.title.trim(),
        description: input.description,
        location: input.location,
        start: input.start,
        end: input.end,
        allDay: input.allDay,
        organizer,
        attendees,
        meetingId: current?.meetingId ?? null,
        private: input.private,
        reminderMinutes: input.reminderMinutes,
        canceled: false,
        sequence: current ? current.sequence + 1 : 0,
      };
      save([...list.filter((x) => x.id !== e.id), e]);
      return view(e, me, role);
    },
    cancelAgendaEvent(token, id) {
      const { list, e, me, role } = find(token, id);
      if (e.organizer !== me && role !== 'ADMIN') throw new Error('Só quem organizou (ou o Administrador do app) cancela o evento.');
      e.canceled = true;
      save(list);
    },
    respondAgendaEvent(token, id, response, note) {
      const { list, e, me, role } = find(token, id);
      const a = e.attendees.find((x) => x.email === me);
      if (!a) throw new Error('Você não foi convidado para este evento.');
      a.response = response;
      a.note = note;
      save(list);
      return view(e, me, role);
    },
    proposeAgendaTime(token, id, start, end, note) {
      const { list, e, me, role } = find(token, id);
      const a = e.attendees.find((x) => x.email === me);
      if (!a) throw new Error('Você não foi convidado para este evento.');
      a.proposal = { start, end };
      a.note = note;
      if (a.response === 'ACCEPTED') a.response = 'TENTATIVE';
      save(list);
      return view(e, me, role);
    },
  };
}
