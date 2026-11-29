import { Fragment, type ReactNode } from 'react';
import type { ChatPerson } from '@smarthub/shared';
import classes from './chat.module.css';

/**
 * Formatação leve das mensagens, sem HTML: `*negrito*`, `_itálico_`, `` `código` ``, links http(s) clicáveis e
 * "@Nome" das pessoas citadas destacado. Tudo vira elementos React (texto escapado pelo próprio React).
 */

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function mentionPattern(people: ChatPerson[]): string | null {
  const names = [...new Set(people.map((p) => p.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  return names.length ? `@(?:${names.map(escapeRegex).join('|')})(?![\\p{L}\\d])` : null;
}

/** E-mails das pessoas citadas com @ no texto. */
export function mentionedEmails(text: string, people: ChatPerson[]): string[] {
  const pattern = mentionPattern(people);
  if (!pattern) return [];
  const out = new Set<string>();
  for (const match of text.matchAll(new RegExp(pattern, 'gu'))) {
    const person = people.find((p) => `@${p.name}` === match[0]);
    if (person) out.add(person.email);
  }
  return [...out];
}

const URL_RE = String.raw`https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]`;

export function formatMessage(text: string, people: ChatPerson[], mentions: string[], me: string): ReactNode {
  const mentioned = people.filter((p) => mentions.includes(p.email));
  const mention = mentionPattern(mentioned);
  const token = new RegExp(
    [`(?<code>\`[^\`\\n]+\`)`, `(?<url>${URL_RE})`, mention ? `(?<mention>${mention})` : null, String.raw`(?<bold>\*[^*\n]+\*)`, String.raw`(?<italic>(?<![\p{L}\d])_[^_\n]+_(?![\p{L}\d]))`]
      .filter(Boolean)
      .join('|'),
    'gu',
  );
  const parts: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(token)) {
    const start = match.index!;
    if (start > last) parts.push(<Fragment key={key++}>{text.slice(last, start)}</Fragment>);
    const g = match.groups!;
    if (g.code) parts.push(<code key={key++} className={classes.code}>{g.code.slice(1, -1)}</code>);
    else if (g.url)
      parts.push(
        <a key={key++} href={g.url} target="_blank" rel="noopener noreferrer" className={classes.link}>
          {g.url}
        </a>,
      );
    else if (g.mention) {
      const self = people.find((p) => `@${p.name}` === g.mention)?.email === me;
      parts.push(
        <span key={key++} className={self ? `${classes.mention} ${classes.mentionMe}` : classes.mention}>
          {g.mention}
        </span>,
      );
    } else if (g.bold) parts.push(<strong key={key++}>{g.bold.slice(1, -1)}</strong>);
    else if (g.italic) parts.push(<em key={key++}>{g.italic.slice(1, -1)}</em>);
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  return parts;
}

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const SHORT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

export const timeOf = (iso: string) => (iso ? TIME.format(new Date(iso)) : '');

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
export const sameDay = (a: string, b: string) => !!a && !!b && dayKey(new Date(a)) === dayKey(new Date(b));

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (dayKey(d) === dayKey(today)) return 'Hoje';
  if (dayKey(d) === dayKey(yesterday)) return 'Ontem';
  const label = DAY.format(d);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Hora (hoje) ou data curta, para a lista de conversas. */
export function listTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return dayKey(d) === dayKey(new Date()) ? TIME.format(d) : SHORT.format(d);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

const COLORS = ['violet', 'blue', 'teal', 'orange', 'pink', 'grape', 'cyan', 'indigo', 'green', 'red'];
export function colorOf(key: string): string {
  let hash = 0;
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length]!;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
