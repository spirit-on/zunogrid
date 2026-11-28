import { Group, UnstyledButton } from '@mantine/core';
import { IconStar, IconStarFilled } from '@tabler/icons-react';
import { DEAL_MAX_PRIORITY } from '@smarthub/shared';
import classes from './crm.module.css';

const LABELS = ['Sem prioridade', 'Prioridade normal', 'Prioridade alta', 'Prioridade muito alta'];

/** Prioridade em estrelas (0–3). Tocar na estrela atual zera. Sem `onChange`, só mostra. */
export function PriorityStars({ value, onChange, size = 18 }: { value: number; onChange?(value: number): void; size?: number }) {
  const stars = Array.from({ length: DEAL_MAX_PRIORITY }, (_, i) => i + 1);
  if (!onChange) {
    if (!value) return null;
    return (
      <Group gap={0} aria-label={LABELS[value]} role="img">
        {stars.map((n) => (n <= value ? <IconStarFilled key={n} size={size} className={classes.starOn} /> : <IconStar key={n} size={size} className={classes.starOff} />))}
      </Group>
    );
  }
  return (
    <Group gap={0} role="radiogroup" aria-label="Prioridade" wrap="nowrap">
      {stars.map((n) => (
        <UnstyledButton
          key={n}
          className={`${classes.star} touch-target`}
          role="radio"
          aria-checked={value === n}
          aria-label={LABELS[n]}
          title={LABELS[n]}
          onClick={(e) => {
            e.stopPropagation();
            onChange(value === n ? 0 : n);
          }}
        >
          {n <= value ? <IconStarFilled size={size} className={classes.starOn} /> : <IconStar size={size} className={classes.starOff} />}
        </UnstyledButton>
      ))}
    </Group>
  );
}
