import { useAvatar } from '../../lib/avatars';
import { ActionIcon, Avatar, Badge, Button, Group, Menu, Modal, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import {
  IconArrowsMove,
  IconBookmark,
  IconBug,
  IconCheckbox,
  IconChevronDown,
  IconChevronsDown,
  IconChevronsUp,
  IconChevronUp,
  IconDots,
  IconEqual,
  IconListCheck,
  IconSubtask,
  IconBolt,
} from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { KANBAN_PRIORITIES, type KanbanConfig, type KanbanItemSummary, type KanbanPriority, type KanbanType } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useKanban } from './KanbanLayout';
import classes from './kanban.module.css';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** Ícone do tipo pelo nível e pelo nome (Bug ganha o inseto); a cor é a do tipo. */
export function TypeIcon({ type, size = 16 }: { type: KanbanType | undefined; size?: number }) {
  const color = `var(--mantine-color-${type?.color ?? 'gray'}-6)`;
  let icon: ReactNode;
  if (!type) icon = <IconCheckbox size={size} />;
  else if (type.level === 'EPIC') icon = <IconBolt size={size} />;
  else if (type.level === 'SUBTASK') icon = <IconSubtask size={size} />;
  else if (/bug|defeito|erro/i.test(type.name)) icon = <IconBug size={size} />;
  else if (/hist|story/i.test(type.name)) icon = <IconBookmark size={size} />;
  else icon = <IconCheckbox size={size} />;
  return (
    <Tooltip label={type?.name ?? 'Tipo'}>
      <span className={classes.typeIcon} style={{ color }} role="img" aria-label={type?.name ?? 'Tipo'}>
        {icon}
      </span>
    </Tooltip>
  );
}

const PRIORITY_ICON: Record<KanbanPriority, ReactNode> = {
  HIGHEST: <IconChevronsUp size={16} />,
  HIGH: <IconChevronUp size={16} />,
  MEDIUM: <IconEqual size={16} />,
  LOW: <IconChevronDown size={16} />,
  LOWEST: <IconChevronsDown size={16} />,
};

export function PriorityIcon({ priority }: { priority: KanbanPriority }) {
  const p = KANBAN_PRIORITIES.find((x) => x.value === priority)!;
  return (
    <Tooltip label={`Prioridade ${p.label.toLowerCase()}`}>
      <span className={classes.typeIcon} style={{ color: `var(--mantine-color-${p.color}-6)` }} role="img" aria-label={`Prioridade ${p.label}`}>
        {PRIORITY_ICON[priority]}
      </span>
    </Tooltip>
  );
}

export function PersonAvatar({ email, size = 24 }: { email: string | null; size?: number }) {
  const { nameOf } = useKanban();
  const name = nameOf(email);
  const photo = useAvatar(email);
  return (
    <Tooltip label={email ? name : 'Sem responsável'}>
      <Avatar src={photo} size={size} radius="xl" color={email ? 'brand' : 'gray'} aria-label={email ? `Responsável: ${name}` : 'Sem responsável'}>
        {email ? initials(name) : '?'}
      </Avatar>
    </Tooltip>
  );
}

export const typeById = (config: KanbanConfig, id: string) => config.types.find((t) => t.id === id);

export function LabelBadges({ ids }: { ids: string[] }) {
  const { board } = useKanban();
  const labels = ids.map((id) => board.config.labels.find((l) => l.id === id)).filter(Boolean);
  if (!labels.length) return null;
  return (
    <Group gap={4}>
      {labels.map((l) => (
        <Badge key={l!.id} size="xs" variant="light" color={l!.color} radius="xs">
          {l!.name}
        </Badge>
      ))}
    </Group>
  );
}

/** Cartão do quadro (e da lista no celular). O menu "Mover" serve no toque e no teclado. */
export function ItemCard({ item, onOpen, onMove, dragProps }: { item: KanbanItemSummary; onOpen(): void; onMove?(statusId: string, top: boolean): void; dragProps?: Record<string, unknown> }) {
  const { board, canEdit } = useKanban();
  const type = typeById(board.config, item.typeId);
  const epic = item.epicId ? board.items.find((i) => i.id === item.epicId) : null;
  const epicType = epic ? typeById(board.config, epic.typeId) : undefined;
  const overdue = item.dueDate && !item.doneAt && item.dueDate < new Date().toISOString().slice(0, 10);
  return (
    <div className={classes.card} {...dragProps}>
      <button type="button" className={classes.cardMain} onClick={onOpen} data-drag-handle>
        <Text size="sm" fw={500} lineClamp={3} ta="left">
          {item.title}
        </Text>
      </button>
      {(epic || item.labels.length > 0) && (
        <Group gap={4} mt={6}>
          {epic && (
            <Badge size="xs" radius="xs" variant="light" color={epicType?.color ?? 'grape'} maw={180}>
              {epic.title}
            </Badge>
          )}
          <LabelBadges ids={item.labels} />
        </Group>
      )}
      <Group gap={6} mt={8} wrap="nowrap">
        <TypeIcon type={type} />
        <Text size="xs" c="dimmed" fw={600} style={{ whiteSpace: 'nowrap' }} td={item.doneAt ? 'line-through' : undefined}>
          {item.key}
        </Text>
        {item.subtasks.total > 0 && (
          <Tooltip label={`${item.subtasks.done} de ${item.subtasks.total} subtarefas concluídas`}>
            <Group gap={2} wrap="nowrap" c="dimmed">
              <IconListCheck size={14} />
              <Text size="xs">
                {item.subtasks.done}/{item.subtasks.total}
              </Text>
            </Group>
          </Tooltip>
        )}
        {item.dueDate && (
          <Text size="xs" c={overdue ? 'red' : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>
            {item.dueDate.slice(8, 10)}/{item.dueDate.slice(5, 7)}
          </Text>
        )}
        <div style={{ flex: 1 }} />
        {item.points !== null && (
          <Badge size="sm" variant="default" radius="xl" aria-label={`${item.points} pontos`}>
            {item.points}
          </Badge>
        )}
        <PriorityIcon priority={item.priority} />
        <PersonAvatar email={item.assignee} size={22} />
        {canEdit && onMove && (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" className="touch-target" aria-label={`Mover ${item.key}`} data-no-drag>
                <IconDots size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Mover para</Menu.Label>
              {board.config.statuses.map((s) => (
                <Menu.Item key={s.id} leftSection={<IconArrowsMove size={14} />} disabled={s.id === item.statusId} onClick={() => onMove(s.id, false)}>
                  {s.name}
                </Menu.Item>
              ))}
              <Menu.Divider />
              <Menu.Item onClick={() => onMove(item.statusId, true)}>Para o topo da coluna</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
    </div>
  );
}

/** Criar item: título, tipo (e coluna/épico/pai já definidos por quem chama). */
export function CreateItemModal({
  opened,
  onClose,
  levels = ['STANDARD'],
  statusId,
  epicId,
  parentId,
  onCreated,
}: {
  opened: boolean;
  onClose(): void;
  levels?: KanbanType['level'][];
  statusId?: string;
  epicId?: string | null;
  parentId?: string | null;
  onCreated(item: KanbanItemSummary): void;
}) {
  const { board, upsert } = useKanban();
  const { token } = useSession();
  const types = board.config.types.filter((t) => levels.includes(t.level));
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const item = await api.createKanbanItem(token, board.projectId, { typeId, title, statusId, epicId: epicId ?? null, parentId: parentId ?? null });
      upsert(item);
      onCreated(item);
      setTitle('');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal opened={opened} onClose={onClose} title="Criar item" radius="sm" centered>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Stack>
          {types.length > 1 && <Select label="Tipo" data={types.map((t) => ({ value: t.id, label: t.name }))} value={typeId} onChange={(v) => v && setTypeId(v)} allowDeselect={false} />}
          <TextInput label="Título" value={title} onChange={(e) => setTitle(e.currentTarget.value)} required data-autofocus maxLength={255} />
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={!title.trim() || !typeId}>
              Criar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/** Filtros do quadro e da lista. */
export interface ItemFilters {
  text: string;
  mine: boolean;
  typeId: string | null;
  assignee: string | null;
  epicId: string | null;
  labelId: string | null;
}

export const EMPTY_FILTERS: ItemFilters = { text: '', mine: false, typeId: null, assignee: null, epicId: null, labelId: null };

export function applyFilters(items: KanbanItemSummary[], f: ItemFilters, me: string): KanbanItemSummary[] {
  const text = f.text.trim().toLowerCase();
  return items.filter(
    (i) =>
      (!text || i.title.toLowerCase().includes(text) || i.key.toLowerCase().includes(text)) &&
      (!f.mine || i.assignee === me) &&
      (!f.typeId || i.typeId === f.typeId) &&
      (!f.assignee || (f.assignee === '__none' ? !i.assignee : i.assignee === f.assignee)) &&
      (!f.epicId || i.epicId === f.epicId) &&
      (!f.labelId || i.labels.includes(f.labelId)),
  );
}

export function FilterBar({ value, onChange, extra }: { value: ItemFilters; onChange(f: ItemFilters): void; extra?: ReactNode }) {
  const { board, people } = useKanban();
  const epics = board.items.filter((i) => typeById(board.config, i.typeId)?.level === 'EPIC');
  const set = (patch: Partial<ItemFilters>) => onChange({ ...value, ...patch });
  return (
    <div className={classes.filters}>
      <TextInput placeholder="Buscar por título ou chave" value={value.text} onChange={(e) => set({ text: e.currentTarget.value })} aria-label="Buscar" />
      <Select
        placeholder="Responsável"
        clearable
        data={[{ value: '__none', label: 'Sem responsável' }, ...[...people.values()].map((p) => ({ value: p.email, label: p.name }))]}
        value={value.assignee}
        onChange={(v) => set({ assignee: v })}
        aria-label="Responsável"
      />
      <Select placeholder="Tipo" clearable data={board.config.types.filter((t) => t.level === 'STANDARD').map((t) => ({ value: t.id, label: t.name }))} value={value.typeId} onChange={(v) => set({ typeId: v })} aria-label="Tipo" />
      {epics.length > 0 && <Select placeholder="Épico" clearable data={epics.map((e) => ({ value: e.id, label: `${e.key} ${e.title}` }))} value={value.epicId} onChange={(v) => set({ epicId: v })} aria-label="Épico" />}
      {board.config.labels.length > 0 && (
        <Select placeholder="Marcador" clearable data={board.config.labels.map((l) => ({ value: l.id, label: l.name }))} value={value.labelId} onChange={(v) => set({ labelId: v })} aria-label="Marcador" />
      )}
      <Button variant={value.mine ? 'filled' : 'default'} onClick={() => set({ mine: !value.mine })} aria-pressed={value.mine}>
        Só os meus
      </Button>
      {extra}
    </div>
  );
}
