import { ActionIcon, Badge, Button, Group, Menu, Paper, Stack, Text, Textarea } from '@mantine/core';
import { IconArrowsJoin2, IconArrowsSplit2, IconDots, IconListCheck, IconMinus, IconPencil, IconPlus, IconThumbUp, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { RETRO_LIMITS, type RetroCard, type RetroPhase } from '@smarthub/shared';
import classes from './retro.module.css';

interface Props {
  /** O cartão (ou o que encabeça o grupo). */
  card: RetroCard;
  /** Os outros cartões do grupo (vazio se não há grupo). */
  members: RetroCard[];
  phase: RetroPhase;
  canFacilitate: boolean;
  /** Etapa permite agrupar (cartões à mostra e retro aberta). */
  canGroup: boolean;
  /** Há outro cartão na coluna para agrupar com este. */
  hasGroupTargets: boolean;
  votesLeft: number;
  /** Ações que saíram deste cartão. */
  actionCount: number;
  onVote(delta: 1 | -1): void;
  onEdit(card: RetroCard, text: string): Promise<unknown>;
  onDelete(card: RetroCard): void;
  onAction(): void;
  /** Abre a escolha do cartão com quem agrupar. */
  onGroup(): void;
  /** Tira o cartão do grupo (no que encabeça: desfaz o grupo). */
  onUngroup(card: RetroCard): void;
}

const sum = (cards: RetroCard[], pick: (c: RetroCard) => number) => cards.reduce((total, c) => total + pick(c), 0);

/**
 * Um cartão da retrospectiva: texto (ou escondido), autor, votos e o menu de quem pode mexer. Em grupo, os outros
 * cartões aparecem dentro dele e os votos são do grupo todo.
 */
export function RetroCardView({ card, members, phase, canFacilitate, canGroup, hasGroupTargets, votesLeft, actionCount, onVote, onEdit, onDelete, onAction, onGroup, onUngroup }: Props) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const open = phase !== 'done';
  const grouped = members.length > 0;
  const all = [card, ...members];
  const myVotes = sum(all, (c) => c.myVotes);
  const votes = sum(all, (c) => c.votes ?? 0);

  if (card.hidden && !grouped) {
    return (
      <Paper withBorder radius="sm" p="sm" className={classes.card} aria-label="Cartão de outra pessoa, escondido até a votação">
        <HiddenText />
      </Paper>
    );
  }

  const editor = (target: RetroCard) => {
    const save = async () => {
      if (!editing) return;
      setSaving(true);
      try {
        await onEdit(target, editing.text);
        setEditing(null);
      } finally {
        setSaving(false);
      }
    };
    return (
      <Stack gap="xs">
        <Textarea
          autosize
          minRows={2}
          maxRows={8}
          maxLength={RETRO_LIMITS.card}
          value={editing?.text ?? ''}
          aria-label="Texto do cartão"
          onChange={(e) => {
            const text = e.currentTarget.value;
            setEditing((ed) => (ed ? { ...ed, text } : ed));
          }}
          autoFocus
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={() => setEditing(null)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={!editing?.text.trim()}>
            Salvar
          </Button>
        </Group>
      </Stack>
    );
  };

  /** Menu ⋯ de um cartão (o de cima ou um do grupo). */
  const menu = (target: RetroCard, head: boolean) => {
    const canEdit = target.mine && open && !target.hidden;
    const canDelete = canFacilitate || (target.mine && open);
    const canJoin = head && canGroup && hasGroupTargets;
    const canSplit = canGroup && (head ? grouped : true);
    if (!canEdit && !canDelete && !canJoin && !canSplit) return null;
    return (
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label="Mais opções do cartão">
            <IconDots size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {canEdit && (
            <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => setEditing({ id: target.id, text: target.text })}>
              Editar
            </Menu.Item>
          )}
          {canJoin && (
            <Menu.Item leftSection={<IconArrowsJoin2 size={16} />} onClick={onGroup}>
              Agrupar com…
            </Menu.Item>
          )}
          {canSplit && (
            <Menu.Item leftSection={<IconArrowsSplit2 size={16} />} onClick={() => onUngroup(target)}>
              {head ? 'Desfazer o grupo' : 'Tirar do grupo'}
            </Menu.Item>
          )}
          {canDelete && (
            <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => onDelete(target)}>
              Excluir
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    );
  };

  const author = (c: RetroCard) => (c.mine ? 'Você' : c.authorName);

  return (
    <Paper withBorder radius="sm" p="sm" className={`${classes.card} ${grouped ? classes.group : ''}`}>
      {grouped && (
        <Text size="xs" fw={600} c="dimmed" mb={6}>
          Grupo · {all.length} cartões
        </Text>
      )}
      {editing?.id === card.id ? (
        editor(card)
      ) : (
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <div style={{ flex: 1, minWidth: 0 }}>
            {card.hidden ? (
              <HiddenText />
            ) : (
              <Text size="sm" fw={grouped ? 500 : undefined}>
                {card.text}
              </Text>
            )}
            {grouped && author(card) && (
              <Text size="xs" c="dimmed" mt={2}>
                {author(card)}
              </Text>
            )}
          </div>
          {menu(card, true)}
        </Group>
      )}

      {members.map((m) => (
        <div key={m.id} className={classes.member}>
          {editing?.id === m.id ? (
            editor(m)
          ) : (
            <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
              <div style={{ flex: 1, minWidth: 0 }}>
                {m.hidden ? <HiddenText /> : <Text size="sm">{m.text}</Text>}
                {author(m) && (
                  <Text size="xs" c="dimmed" mt={2}>
                    {author(m)}
                  </Text>
                )}
              </div>
              {menu(m, false)}
            </Group>
          )}
        </div>
      ))}

      <Group justify="space-between" align="center" mt="xs" gap="xs" wrap="wrap">
        <Text size="xs" c="dimmed">
          {grouped ? '' : author(card)}
        </Text>
        {phase === 'vote' && (
          <Group gap={6} wrap="nowrap">
            {myVotes > 0 && (
              <span className={classes.voteDots} aria-hidden="true">
                {Array.from({ length: Math.min(myVotes, 5) }, (_, i) => (
                  <span key={i} />
                ))}
              </span>
            )}
            <ActionIcon variant="default" className="touch-target" aria-label={grouped ? 'Tirar um voto do grupo' : 'Tirar um voto'} disabled={myVotes === 0} onClick={() => onVote(-1)}>
              <IconMinus size={14} />
            </ActionIcon>
            <Text size="sm" fw={600} w={18} ta="center" aria-label={`Seus votos ${grouped ? 'neste grupo' : 'neste cartão'}: ${myVotes}`}>
              {myVotes}
            </Text>
            <ActionIcon variant="filled" className="touch-target" aria-label={grouped ? 'Votar neste grupo' : 'Votar neste cartão'} disabled={votesLeft === 0} onClick={() => onVote(1)}>
              <IconPlus size={14} />
            </ActionIcon>
          </Group>
        )}
        {(phase === 'discuss' || phase === 'done') && (
          <Group gap={6}>
            {actionCount > 0 && (
              <Badge variant="light" color="teal" leftSection={<IconListCheck size={12} />}>
                {actionCount}
              </Badge>
            )}
            <Badge variant={votes ? 'filled' : 'light'} color={votes ? 'brand' : 'gray'} leftSection={<IconThumbUp size={12} />}>
              {votes}
            </Badge>
            {phase === 'discuss' && (
              <Button variant="subtle" size="compact-sm" leftSection={<IconListCheck size={14} />} onClick={onAction} className="touch-target">
                Ação
              </Button>
            )}
          </Group>
        )}
      </Group>
    </Paper>
  );
}

function HiddenText() {
  return (
    <>
      <div className={classes.hiddenLines} aria-hidden="true">
        <span />
        <span />
      </div>
      <Text size="xs" c="dimmed" mt={8}>
        Escondido até a votação
      </Text>
    </>
  );
}
