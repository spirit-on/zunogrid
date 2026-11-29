import { Anchor, Button, Group, Progress, Select, Stack, Table, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPlus } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { KANBAN_PRIORITIES, type KanbanItemSummary } from '@smarthub/shared';
import { applyFilters, CreateItemModal, EMPTY_FILTERS, FilterBar, ItemCard, PersonAvatar, PriorityIcon, TypeIcon, typeById, type ItemFilters } from './bits';
import { useKanban } from './KanbanLayout';

type Sort = 'recent' | 'key' | 'priority' | 'due' | 'status';
const PRIORITY_RANK = new Map(KANBAN_PRIORITIES.map((p, i) => [p.value, i] as const));

/** Lista / backlog (#/o/:org/projetos/:KEY/lista): todos os itens do quadro, inclusive os concluídos há tempo. */
export function KanbanListPage() {
  const { board, base, canEdit, me, nameOf } = useKanban();
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 48em)');
  const [filters, setFilters] = useState<ItemFilters>(EMPTY_FILTERS);
  const [status, setStatus] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('recent');
  const [creating, setCreating] = useState(false);
  const statusIndex = new Map(board.config.statuses.map((s, i) => [s.id, i] as const));

  const items = useMemo(() => {
    const list = applyFilters(
      board.items.filter((i) => typeById(board.config, i.typeId)?.level === 'STANDARD' && (!status || i.statusId === status)),
      filters,
      me,
    );
    const by: Record<Sort, (a: KanbanItemSummary, b: KanbanItemSummary) => number> = {
      recent: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      key: (a, b) => b.number - a.number,
      priority: (a, b) => PRIORITY_RANK.get(a.priority)! - PRIORITY_RANK.get(b.priority)!,
      due: (a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'),
      status: (a, b) => statusIndex.get(a.statusId)! - statusIndex.get(b.statusId)!,
    };
    return list.sort(by[sort]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, filters, me, status, sort]);

  const statusName = (id: string) => board.config.statuses.find((s) => s.id === id)?.name ?? '';

  return (
    <Stack gap="md">
      <FilterBar
        value={filters}
        onChange={setFilters}
        extra={
          <>
            <Select placeholder="Status" clearable data={board.config.statuses.map((s) => ({ value: s.id, label: s.name }))} value={status} onChange={setStatus} aria-label="Status" />
            <Select
              data={[
                { value: 'recent', label: 'Mais recentes' },
                { value: 'key', label: 'Chave' },
                { value: 'priority', label: 'Prioridade' },
                { value: 'due', label: 'Prazo' },
                { value: 'status', label: 'Status' },
              ]}
              value={sort}
              onChange={(v) => v && setSort(v as Sort)}
              allowDeselect={false}
              aria-label="Ordenar por"
            />
            {canEdit && (
              <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
                Criar
              </Button>
            )}
          </>
        }
      />
      <Text size="sm" c="dimmed">
        {items.length} {items.length === 1 ? 'item' : 'itens'}
      </Text>
      {wide ? (
        <Table.ScrollContainer minWidth={760}>
          <Table highlightOnHover verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Chave</Table.Th>
                <Table.Th>Título</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Responsável</Table.Th>
                <Table.Th>Prioridade</Table.Th>
                <Table.Th>Pontos</Table.Th>
                <Table.Th>Prazo</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((i) => (
                <Table.Tr key={i.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`${base}/itens/${i.key}`)}>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <TypeIcon type={typeById(board.config, i.typeId)} />
                      <Anchor component={Link} to={`${base}/itens/${i.key}`} size="sm" fw={600} onClick={(e) => e.stopPropagation()}>
                        {i.key}
                      </Anchor>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" lineClamp={1}>
                      {i.title}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{statusName(i.statusId)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <PersonAvatar email={i.assignee} size={22} />
                      <Text size="sm">{i.assignee ? nameOf(i.assignee) : '—'}</Text>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <PriorityIcon priority={i.priority} />
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{i.points ?? '—'}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{i.dueDate ? `${i.dueDate.slice(8, 10)}/${i.dueDate.slice(5, 7)}/${i.dueDate.slice(0, 4)}` : '—'}</Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : (
        <Stack gap="xs">
          {items.map((i) => (
            <ItemCard key={i.id} item={i} onOpen={() => navigate(`${base}/itens/${i.key}`)} />
          ))}
        </Stack>
      )}
      {creating && <CreateItemModal opened onClose={() => setCreating(false)} epicId={filters.epicId} onCreated={(item) => navigate(`${base}/itens/${item.key}`)} />}
    </Stack>
  );
}

/** Épicos (#/o/:org/projetos/:KEY/epicos): cada um com o progresso dos itens dele. */
export function KanbanEpicsPage() {
  const { board, base, canEdit } = useKanban();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const epics = board.items.filter((i) => typeById(board.config, i.typeId)?.level === 'EPIC').sort((a, b) => a.number - b.number);
  return (
    <Stack gap="md">
      {canEdit && (
        <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} w="fit-content">
          Criar épico
        </Button>
      )}
      {epics.length === 0 && (
        <Text size="sm" c="dimmed">
          Nenhum épico ainda. Épicos agrupam histórias e tarefas de uma mesma entrega.
        </Text>
      )}
      {epics.map((epic) => {
        const children = board.items.filter((i) => i.epicId === epic.id);
        const done = children.filter((i) => i.doneAt).length;
        const points = children.reduce((sum, i) => sum + (i.points ?? 0), 0);
        const pct = children.length ? Math.round((done / children.length) * 100) : 0;
        return (
          <Stack key={epic.id} gap={6} p="sm" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-sm)' }}>
            <Group gap="xs" wrap="nowrap">
              <TypeIcon type={typeById(board.config, epic.typeId)} />
              <Anchor component={Link} to={`${base}/itens/${epic.key}`} fw={600}>
                {epic.key}
              </Anchor>
              <Text fw={600} style={{ flex: 1 }} truncate>
                {epic.title}
              </Text>
              <PersonAvatar email={epic.assignee} size={22} />
            </Group>
            <Progress value={pct} size="md" radius="xs" aria-label={`${pct}% concluído`} />
            <Group justify="space-between">
              <Text size="xs" c="dimmed">
                {done} de {children.length} itens concluídos{points ? ` · ${points} pontos` : ''}
              </Text>
              <Button size="compact-sm" variant="subtle" onClick={() => navigate(`${base}/itens/${epic.key}`)}>
                Abrir
              </Button>
            </Group>
          </Stack>
        );
      })}
      {creating && <CreateItemModal opened onClose={() => setCreating(false)} levels={['EPIC']} onCreated={() => undefined} />}
    </Stack>
  );
}
