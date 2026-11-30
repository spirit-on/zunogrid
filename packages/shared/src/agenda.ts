/**
 * App Agenda: eventos da org com participantes (da org e externos, obrigatórios ou opcionais), resposta ao convite
 * (aceitar, talvez, recusar, sugerir outro horário), conflito de agenda (avisa e deixa marcar), lembrete por push,
 * sala de reunião do Zunogrid opcional e o arquivo .ics (abrir em outros calendários; externos recebem por e-mail).
 * Datas em ISO (UTC); dia inteiro: `start`/`end` com a data (AAAA-MM-DD, fim exclusivo no .ics).
 */

export type AgendaResponse = 'PENDING' | 'ACCEPTED' | 'TENTATIVE' | 'DECLINED';
export const AGENDA_RESPONSES: Record<AgendaResponse, { label: string; color: string }> = {
  PENDING: { label: 'Sem resposta', color: 'gray' },
  ACCEPTED: { label: 'Vai', color: 'teal' },
  TENTATIVE: { label: 'Talvez', color: 'yellow' },
  DECLINED: { label: 'Não vai', color: 'red' },
};

export const AGENDA_REMINDERS = [
  { value: 0, label: 'Na hora' },
  { value: 5, label: '5 min antes' },
  { value: 10, label: '10 min antes' },
  { value: 15, label: '15 min antes' },
  { value: 30, label: '30 min antes' },
  { value: 60, label: '1 hora antes' },
  { value: 1440, label: '1 dia antes' },
] as const;

export const AGENDA_LIMITS = { title: 120, description: 4000, location: 200, attendees: 50, note: 300, maxDays: 31 } as const;

export interface AgendaAttendee {
  email: string;
  name: string;
  /** De fora da org (recebe o convite por e-mail, com o .ics). */
  external: boolean;
  required: boolean;
  response: AgendaResponse;
  /** Outro horário sugerido pela pessoa. */
  proposal: { start: string; end: string } | null;
  note: string;
}

export interface AgendaEvent {
  id: string;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  organizer: string;
  organizerName: string;
  attendees: AgendaAttendee[];
  /** Sala das Reuniões ligada ao evento. */
  meetingId: string | null;
  /** Privado: quem não participa vê só "Ocupado". */
  private: boolean;
  /** Visto por quem não participa de um evento privado: sem título nem detalhes. */
  busyOnly: boolean;
  reminderMinutes: number | null;
  canceled: boolean;
  /** Quem organizou ou o Administrador do app. */
  canEdit: boolean;
  /** Minha resposta (null = não sou convidado). */
  myResponse: AgendaResponse | null;
  /** Muda a cada alteração (SEQUENCE do .ics). */
  sequence: number;
}

export interface AgendaEventInput {
  id: string | null;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  /** E-mails (da org ou externos) e se é obrigatório. */
  attendees: { email: string; required: boolean }[];
  private: boolean;
  reminderMinutes: number | null;
  /** Cria (ou mantém) uma sala de reunião para o evento. */
  withMeeting: boolean;
}

export interface AgendaConflict {
  email: string;
  name: string;
  /** "Ocupado" se o outro evento é privado. */
  title: string;
  start: string;
  end: string;
}

export interface AgendaView {
  events: AgendaEvent[];
  /** Pessoas da org (convites e "ver agenda de"). */
  people: { email: string; name: string }[];
  /** Pode criar eventos (a partir de Editor). */
  canCreate: boolean;
  /** Reuniões instaladas (oferece criar a sala junto). */
  meetAvailable: boolean;
}

/* ------------------------------------------------------------------------------------------------ .ics */

const pad = (n: number) => String(n).padStart(2, '0');
const icsDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const icsDay = (day: string) => day.slice(0, 10).replace(/-/g, '');
const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Dobra as linhas em 74 caracteres (RFC 5545: continuação começa com espaço). */
function fold(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
}

/** Dia seguinte (AAAA-MM-DD), para o fim exclusivo de evento de dia inteiro. */
function nextDay(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * O arquivo .ics do evento. `method`: PUBLISH (baixar/abrir), REQUEST (convite por e-mail) ou CANCEL. `url`: link do
 * evento no Zunogrid (vai na descrição).
 */
export function buildIcs(event: AgendaEvent, opts: { method: 'PUBLISH' | 'REQUEST' | 'CANCEL'; url?: string; now?: Date }): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Spiriton//Zunogrid Agenda//PT', 'CALSCALE:GREGORIAN', `METHOD:${opts.method}`, 'BEGIN:VEVENT'];
  lines.push(`UID:${event.id}@zunogrid`);
  lines.push(`DTSTAMP:${icsDate((opts.now ?? new Date()).toISOString())}`);
  lines.push(`SEQUENCE:${event.sequence}`);
  if (event.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${icsDay(event.start)}`);
    lines.push(`DTEND;VALUE=DATE:${icsDay(nextDay(event.end))}`);
  } else {
    lines.push(`DTSTART:${icsDate(event.start)}`);
    lines.push(`DTEND:${icsDate(event.end)}`);
  }
  lines.push(`SUMMARY:${escape(event.title)}`);
  const description = [event.description, opts.url ? `No Zunogrid: ${opts.url}` : ''].filter(Boolean).join('\n\n');
  if (description) lines.push(`DESCRIPTION:${escape(description)}`);
  if (event.location) lines.push(`LOCATION:${escape(event.location)}`);
  if (opts.url) lines.push(`URL:${opts.url}`);
  lines.push(`ORGANIZER;CN=${escape(event.organizerName)}:mailto:${event.organizer}`);
  for (const a of event.attendees) {
    const partstat = a.response === 'ACCEPTED' ? 'ACCEPTED' : a.response === 'DECLINED' ? 'DECLINED' : a.response === 'TENTATIVE' ? 'TENTATIVE' : 'NEEDS-ACTION';
    lines.push(`ATTENDEE;CN=${escape(a.name || a.email)};ROLE=${a.required ? 'REQ-PARTICIPANT' : 'OPT-PARTICIPANT'};PARTSTAT=${partstat};RSVP=TRUE:mailto:${a.email}`);
  }
  lines.push(`STATUS:${event.canceled || opts.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`);
  if (event.reminderMinutes !== null && !event.canceled) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(event.title)}`, `TRIGGER:-PT${event.reminderMinutes}M`, 'END:VALARM');
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Link "adicionar ao Google Agenda". */
export function googleCalendarUrl(event: AgendaEvent, url?: string): string {
  const dates = event.allDay ? `${icsDay(event.start)}/${icsDay(nextDay(event.end))}` : `${icsDate(event.start)}/${icsDate(event.end)}`;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: event.title, dates, details: [event.description, url].filter(Boolean).join('\n\n'), location: event.location });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** Os dois intervalos se sobrepõem (fim exclusivo). */
export const agendaOverlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;

/** Meses (AAAA-MM) que o intervalo toca (para indexar e buscar). */
export function agendaMonths(start: string, end: string): string[] {
  const out: string[] = [];
  let y = Number(start.slice(0, 4));
  let m = Number(start.slice(5, 7));
  const last = end.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const key = `${y}-${pad(m)}`;
    out.push(key);
    if (key >= last) break;
    m++;
    if (m > 12) (m = 1), y++;
  }
  return out;
}
