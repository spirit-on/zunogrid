import { ActionIcon, Alert, Button, Checkbox, CloseButton, Group, Paper, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconCornerDownRight, IconTrash } from '@tabler/icons-react';
import { forwardRef, useState } from 'react';
import { RETRO_LIMITS, type RetroAction, type RetroActionInput, type RetroBoard } from '@smarthub/shared';
import { errorMessage } from '../../api';
import classes from './retro.module.css';

const dueFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const dueText = (due: string) => (due ? dueFormat.format(new Date(`${due}T00:00:00Z`)) : '');
const snippet = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);

interface Props {
  board: RetroBoard;
  /** Cartão de onde a próxima ação vai sair (botão "Ação" do cartão). */
  fromCard: string | null;
  onClearCard(): void;
  save(actionId: string | null, input: RetroActionInput): Promise<unknown>;
  remove(actionId: string): Promise<unknown>;
}

/** Ações combinadas na retrospectiva, com responsável e prazo. */
export const ActionsPanel = forwardRef<HTMLInputElement, Props>(function ActionsPanel({ board, fromCard, onClearCard, save, remove }, inputRef) {
  const [text, setText] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canAdd = board.phase === 'discuss' || board.phase === 'done';
  const cards = new Map(board.cards.map((c) => [c.id, c.text] as const));
  const people = board.members.map((m) => ({ value: m.email, label: m.name }));

  const add = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await save(null, { text, assignee, due, done: false, cardId: fromCard });
      setText('');
      setAssignee(null);
      setDue('');
      onClearCard();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (action: RetroAction) =>
    save(action.id, { text: action.text, assignee: action.assignee, due: action.due, done: !action.done, cardId: action.cardId }).catch((err) =>
      setError(errorMessage(err)),
    );

  return (
    <Paper withBorder radius="sm" p={{ base: 'sm', sm: 'md' }}>
      <Stack gap="sm">
        <Group justify="space-between">
          <Title order={3} size="h4">
            Ações
          </Title>
          <Text size="sm" c="dimmed">
            {board.actions.filter((a) => !a.done).length} em aberto
          </Text>
        </Group>

        {board.actions.length === 0 && (
          <Text size="sm" c="dimmed">
            {canAdd ? 'O que o time vai fazer de diferente? Use "Ação" num cartão ou escreva abaixo.' : 'As ações entram na etapa "Discutir".'}
          </Text>
        )}

        {board.actions.length > 0 && (
          <Stack gap={0}>
            {board.actions.map((action) => (
              <Group key={action.id} className={classes.actionRow} wrap="nowrap" align="flex-start" gap="sm">
                <Checkbox
                  checked={action.done}
                  onChange={() => void toggle(action)}
                  aria-label={action.done ? `Reabrir: ${action.text}` : `Concluir: ${action.text}`}
                  mt={2}
                  disabled={!canAdd}
                />
                <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                  <Text size="sm" td={action.done ? 'line-through' : undefined} c={action.done ? 'dimmed' : undefined} style={{ overflowWrap: 'anywhere' }}>
                    {action.text}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {[action.assigneeName || 'Sem responsável', dueText(action.due) && `até ${dueText(action.due)}`].filter(Boolean).join(' · ')}
                  </Text>
                  {action.cardId && cards.get(action.cardId) && (
                    <Text size="xs" c="dimmed" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <IconCornerDownRight size={12} /> {snippet(cards.get(action.cardId)!)}
                    </Text>
                  )}
                </Stack>
                {canAdd && (
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    className="touch-target"
                    aria-label={`Excluir ação: ${action.text}`}
                    onClick={() => void remove(action.id).catch((err) => setError(errorMessage(err)))}
                  >
                    <IconTrash size={16} />
                  </ActionIcon>
                )}
              </Group>
            ))}
          </Stack>
        )}

        {canAdd && (
          <Stack gap="xs" mt="xs">
            {fromCard && cards.get(fromCard) && (
              <Group gap={6} wrap="nowrap">
                <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 0 }} truncate>
                  A partir de: "{snippet(cards.get(fromCard)!)}"
                </Text>
                <CloseButton size="sm" aria-label="Não ligar a ação ao cartão" onClick={onClearCard} />
              </Group>
            )}
            <TextInput
              ref={inputRef}
              aria-label="Nova ação"
              placeholder="Nova ação"
              value={text}
              maxLength={RETRO_LIMITS.action}
              onChange={(e) => setText(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && void add()}
            />
            <Group gap="xs" grow preventGrowOverflow={false} wrap="wrap">
              <Select
                aria-label="Responsável"
                placeholder="Responsável"
                data={people}
                value={assignee}
                onChange={setAssignee}
                clearable
                searchable
                style={{ flex: '1 1 160px' }}
              />
              <TextInput type="date" aria-label="Prazo" value={due} onChange={(e) => setDue(e.currentTarget.value)} style={{ flex: '1 1 140px' }} />
              <Button onClick={() => void add()} loading={busy} disabled={!text.trim()} style={{ flex: '0 0 auto' }}>
                Adicionar
              </Button>
            </Group>
          </Stack>
        )}

        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
      </Stack>
    </Paper>
  );
});
