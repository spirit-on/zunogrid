import { MultiSelect, SimpleGrid, Stack, Text, UnstyledButton } from '@mantine/core';
import type { CSSProperties } from 'react';
import { FEED_KUDOS, type ChatPerson, type FeedKudos, type FeedKudosType } from '@smarthub/shared';
import classes from './kudos.module.css';

const CONFETTI = ['#ffc21a', '#ffffff', '#1ec8a5', '#ff6b57', '#3b9bff', '#e0539b'];

/** O cartão animado do kudos no post: gradiente do tipo, emoji pulando e confete (sem animação se "reduzir movimento"). */
export function KudosCard({ kudos, nameOf }: { kudos: FeedKudos; nameOf(email: string): string }) {
  const type = FEED_KUDOS.find((k) => k.value === kudos.type) ?? FEED_KUDOS[0]!;
  const names = kudos.to.map(nameOf);
  return (
    <div className={classes.card} style={{ '--from': type.from, '--to': type.to } as CSSProperties} role="img" aria-label={`Kudos ${type.label} para ${names.join(', ')}`}>
      {Array.from({ length: 18 }, (_, i) => (
        <span
          key={i}
          className={classes.confetti}
          style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 6) * 0.12}s`, '--drift': `${((i * 53) % 60) - 30}px` } as CSSProperties}
          aria-hidden
        />
      ))}
      <span className={classes.emoji} aria-hidden>
        {type.emoji}
      </span>
      <Text className={classes.label}>{type.label}</Text>
      <Text className={classes.to}>para {names.join(', ')}</Text>
    </div>
  );
}

/** Escolha do tipo e de quem recebe (no editor do Feed). */
export function KudosPicker({ value, onChange, people }: { value: FeedKudos; onChange(v: FeedKudos): void; people: ChatPerson[] }) {
  return (
    <Stack gap="xs">
      <SimpleGrid cols={{ base: 2, xs: 4 }} spacing={6}>
        {FEED_KUDOS.map((k) => (
          <UnstyledButton
            key={k.value}
            className={classes.option}
            data-active={value.type === k.value || undefined}
            style={{ '--from': k.from, '--to': k.to } as CSSProperties}
            onClick={() => onChange({ ...value, type: k.value as FeedKudosType })}
            aria-pressed={value.type === k.value}
          >
            <span aria-hidden style={{ fontSize: 22 }}>
              {k.emoji}
            </span>
            <span>{k.label}</span>
          </UnstyledButton>
        ))}
      </SimpleGrid>
      <MultiSelect
        aria-label="Quem recebe o kudos"
        placeholder={value.to.length ? '' : 'Para quem?'}
        searchable
        maxValues={10}
        data={people.map((p) => ({ value: p.email, label: p.name }))}
        value={value.to}
        onChange={(to) => onChange({ ...value, to })}
      />
    </Stack>
  );
}
