import { Checkbox, Collapse, Group, Paper, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconHistory } from '@tabler/icons-react';
import { useState } from 'react';
import { todayInBrazil, type RetroActionItem } from '@smarthub/shared';
import classes from './retro.module.css';

const dueFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });
export const dueText = (due: string) => (due ? dueFormat.format(new Date(`${due}T00:00:00Z`)) : '');

/** Linha de uma ação vista fora do quadro dela (revisão e tela de ações). */
export function ActionItemRow({ action, onToggle, showRetro = true }: { action: RetroActionItem; onToggle(done: boolean): void; showRetro?: boolean }) {
  const late = !action.done && !!action.due && action.due < todayInBrazil();
  return (
    <Group className={classes.actionRow} wrap="nowrap" align="flex-start" gap="sm">
      <Checkbox
        checked={action.done}
        onChange={(e) => onToggle(e.currentTarget.checked)}
        aria-label={action.done ? `Reabrir: ${action.text}` : `Concluir: ${action.text}`}
        mt={2}
      />
      <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
        <Text size="sm" td={action.done ? 'line-through' : undefined} c={action.done ? 'dimmed' : undefined} style={{ overflowWrap: 'anywhere' }}>
          {action.text}
        </Text>
        <Text size="xs" c="dimmed">
          {action.assigneeName || 'Sem responsável'}
          {action.due && (
            <Text span inherit c={late ? 'red' : undefined} fw={late ? 600 : undefined}>
              {' · '}
              {late ? 'atrasada, era até ' : 'até '}
              {dueText(action.due)}
            </Text>
          )}
          {showRetro && action.retroTitle && ` · ${action.retroTitle} (${dayFormat.format(new Date(action.retroCreatedAt))})`}
        </Text>
      </Stack>
    </Group>
  );
}

/**
 * Revisão das ações das retrospectivas anteriores, no topo do quadro: as em aberto e as feitas desde que esta
 * começou. Aberta por padrão na etapa "escrever" (é por onde a conversa costuma começar).
 */
export function PreviousActions({ actions, defaultOpen, onToggle }: { actions: RetroActionItem[]; defaultOpen: boolean; onToggle(action: RetroActionItem, done: boolean): void }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!actions.length) return null;
  const pending = actions.filter((a) => !a.done).length;
  return (
    <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
      <UnstyledButton onClick={() => setOpen((o) => !o)} aria-expanded={open} w="100%" mih={44}>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <IconHistory size={18} style={{ flex: 'none' }} />
            <div style={{ minWidth: 0 }}>
              <Text fw={600} size="sm">
                Ações das retrospectivas anteriores
              </Text>
              <Text size="xs" c="dimmed">
                {pending ? `${pending} em aberto` : 'Todas feitas'}
                {actions.length - pending > 0 && ` · ${actions.length - pending} ${actions.length - pending === 1 ? 'feita' : 'feitas'}`}
              </Text>
            </div>
          </Group>
          <IconChevronDown size={18} style={{ flex: 'none', transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 150ms ease' }} />
        </Group>
      </UnstyledButton>
      <Collapse expanded={open}>
        <Stack gap={0} mt="xs">
          {actions.map((action) => (
            <ActionItemRow key={action.id} action={action} onToggle={(done) => onToggle(action, done)} />
          ))}
        </Stack>
      </Collapse>
    </Paper>
  );
}
