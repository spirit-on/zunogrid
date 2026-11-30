/** Datas da Agenda no fuso do aparelho. Eventos guardam ISO (UTC); dia inteiro guarda AAAA-MM-DD. */
const pad = (n: number) => String(n).padStart(2, '0');

export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Segunda-feira da semana. */
export const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

/** Valor do campo datetime-local (horário local). */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value: string) => new Date(value).toISOString();

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
const LONG = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
export const timeLabel = (iso: string) => TIME.format(new Date(iso));
export const dayLabel = (d: Date) => DAY.format(d);
export const longDayLabel = (d: Date) => LONG.format(d);
/** Dia (local) de um início de evento. */
export const eventDay = (start: string, allDay: boolean) => (allDay ? start.slice(0, 10) : dayKey(new Date(start)));

export function whenLabel(e: { start: string; end: string; allDay: boolean }): string {
  if (e.allDay) {
    const s = new Date(`${e.start.slice(0, 10)}T12:00:00`);
    const end = new Date(`${e.end.slice(0, 10)}T12:00:00`);
    return e.start.slice(0, 10) === e.end.slice(0, 10) ? `${longDayLabel(s)} · dia inteiro` : `${dayLabel(s)} a ${dayLabel(end)} · dia inteiro`;
  }
  const s = new Date(e.start);
  const end = new Date(e.end);
  return dayKey(s) === dayKey(end) ? `${longDayLabel(s)} · ${timeLabel(e.start)}–${timeLabel(e.end)}` : `${dayLabel(s)} ${timeLabel(e.start)} a ${dayLabel(end)} ${timeLabel(e.end)}`;
}
