import { Combobox, Textarea, useCombobox, type TextareaProps } from '@mantine/core';
import { Fragment, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { CrmPerson } from '@smarthub/shared';
import { normalize } from './crm-utils';
import classes from './crm.module.css';

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex que acha "@Nome" de qualquer pessoa da lista (nomes mais longos primeiro, para "Ana Paula" vencer "Ana"). */
function mentionPattern(people: CrmPerson[]): RegExp | null {
  const names = [...new Set(people.map((p) => p.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  return names.length ? new RegExp(`@(${names.map(escapeRegex).join('|')})(?![\\p{L}\\d])`, 'gu') : null;
}

/** E-mails das pessoas citadas com @ no texto. */
export function mentionedEmails(text: string, people: CrmPerson[]): string[] {
  const pattern = mentionPattern(people);
  if (!pattern) return [];
  const emails = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    const person = people.find((p) => p.name === match[1]);
    if (person) emails.add(person.email);
  }
  return [...emails];
}

/** Texto da nota com as menções destacadas. */
export function renderMentions(text: string, people: CrmPerson[]): ReactNode {
  const pattern = mentionPattern(people);
  if (!pattern) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(<Fragment key={`t${last}`}>{text.slice(last, match.index)}</Fragment>);
    parts.push(
      <span key={`m${match.index}`} className={classes.mention}>
        {match[0]}
      </span>,
    );
    last = match.index! + match[0].length;
  }
  parts.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return parts;
}

/** "@abc" logo antes do cursor (começo do texto ou depois de espaço). */
function queryAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(?:^|\s)@([\p{L}\d._-]*)$/u.exec(text.slice(0, caret));
  return match ? { start: caret - match[1]!.length - 1, query: match[1]! } : null;
}

/** Textarea que sugere pessoas ao digitar "@". */
export function MentionTextarea({
  value,
  onChange,
  people,
  ref: outer,
  ...props
}: Omit<TextareaProps, 'value' | 'onChange'> & { value: string; onChange(value: string): void; people: CrmPerson[]; ref?: RefObject<HTMLTextAreaElement | null> }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Quem usa também pode focar o campo (ex.: "Comentar" no Feed).
  const setRef = (el: HTMLTextAreaElement | null) => {
    ref.current = el;
    if (outer) outer.current = el;
  };
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });

  const options = useMemo(() => {
    if (!mention) return [];
    const q = normalize(mention.query);
    return people.filter((p) => normalize(`${p.name} ${p.email}`).includes(q)).slice(0, 6);
  }, [mention, people]);

  const sync = (text: string, caret: number) => {
    const found = queryAt(text, caret);
    setMention(found);
    if (found) {
      combobox.openDropdown();
      requestAnimationFrame(() => combobox.selectFirstOption());
    } else combobox.closeDropdown();
  };

  const pick = (email: string) => {
    const person = people.find((p) => p.email === email);
    const el = ref.current;
    if (!person || !mention || !el) return;
    const caret = mention.start + 1 + mention.query.length;
    const next = `${value.slice(0, mention.start)}@${person.name} ${value.slice(caret)}`;
    onChange(next);
    setMention(null);
    combobox.closeDropdown();
    const at = mention.start + person.name.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at, at);
    });
  };

  return (
    <Combobox store={combobox} onOptionSubmit={pick} position="bottom-start" withinPortal={false} width={260}>
      <Combobox.Target targetType="input">
        <Textarea
          {...props}
          ref={setRef}
          value={value}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            sync(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onClick={(e) => sync(e.currentTarget.value, e.currentTarget.selectionStart)}
          onBlur={() => combobox.closeDropdown()}
          onKeyDown={(e) => {
            if (combobox.dropdownOpened && options.length && (e.key === 'Enter' || e.key === 'Tab')) return; // o Combobox escolhe
            props.onKeyDown?.(e);
          }}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={!mention || !options.length}>
        <Combobox.Options aria-label="Mencionar">
          {options.map((p) => (
            <Combobox.Option key={p.email} value={p.email}>
              {p.name}
              <span className={classes.mentionEmail}>{p.email}</span>
            </Combobox.Option>
          ))}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
