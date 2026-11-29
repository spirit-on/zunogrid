import { ActionIcon, Alert, Badge, Group, SegmentedControl, Stack, Text, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPlus } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { KANBAN_LIMITS, type KanbanItemSummary, type KanbanStatus } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { BoardViewport } from '../crm/BoardViewport';
import { overlayTransform, useBoardDrag } from '../crm/useBoardDrag';
import crm from '../crm/crm.module.css';
import { applyFilters, CreateItemModal, EMPTY_FILTERS, FilterBar, ItemCard, typeById, type ItemFilters } from './bits';
import { useKanban } from './KanbanLayout';
import classes from './kanban.module.css';

const DAY = 86_400_000;

/** Quadro (#/o/:org/projetos/:KEY): colunas por status, só itens de nível "item" (épicos e subtarefas ficam fora). */
export function KanbanBoardPage() {
  const { board, base, canEdit, me, upsert } = useKanban();
  const { token } = useSession();
  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 62em)');
  const [filters, setFilters] = useState<ItemFilters>(EMPTY_FILTERS);
  const [mobileStatus, setMobileStatus] = useState<string>(board.config.statuses[0]!.id);
  const [creating, setCreating] = useState<KanbanStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cutoff = Date.now() - KANBAN_LIMITS.boardDoneDays * DAY;
  const items = useMemo(() => {
    const standard = board.items.filter((i) => typeById(board.config, i.typeId)?.level === 'STANDARD' && (!i.doneAt || Date.parse(i.doneAt) > cutoff));
    return applyFilters(standard, filters, me);
  }, [board, filters, me, cutoff]);
  const byStatus = useMemo(() => {
    const map = new Map<string, KanbanItemSummary[]>(board.config.statuses.map((s) => [s.id, []]));
    for (const item of [...items].sort((a, b) => a.order - b.order)) map.get(item.statusId)?.push(item);
    return map;
  }, [items, board.config.statuses]);

  async function move(item: KanbanItemSummary, statusId: string, top = false) {
    setError(null);
    const column = byStatus.get(statusId) ?? [];
    const beforeId = top ? (column.find((i) => i.id !== item.id)?.id ?? null) : null;
    // Na tela já: o cartão vai para o lugar antes de o servidor responder.
    upsert({ ...item, statusId, order: top ? (column[0]?.order ?? Date.now()) - 1 : Date.now() });
    try {
      upsert(await api.moveKanbanItem(token, item.id, { statusId, beforeId }));
    } catch (err) {
      upsert(item);
      setError(errorMessage(err));
    }
  }

  const { drag, start, overlayRef } = useBoardDrag((itemId, statusId) => {
    const item = board.items.find((i) => i.id === itemId);
    if (item && item.statusId !== statusId) void move(item, statusId);
  });
  const dragged = drag ? board.items.find((i) => i.id === drag.dealId) : undefined;
  const open = (item: KanbanItemSummary) => navigate(`${base}/itens/${item.key}`);

  const card = (item: KanbanItemSummary) => (
    <ItemCard
      key={item.id}
      item={item}
      onOpen={() => open(item)}
      onMove={(statusId, top) => void move(item, statusId, top)}
      dragProps={canEdit && isDesktop ? { onPointerDown: (e: React.PointerEvent<HTMLElement>) => start(e, item.id, item.statusId), 'data-dragging': drag?.dealId === item.id || undefined } : undefined}
    />
  );

  const columnCards = (status: KanbanStatus, list: KanbanItemSummary[]) => {
    if (!drag) return list.map(card);
    const nodes = list.filter((i) => i.id !== drag.dealId).map(card);
    if (drag.over === status.id && drag.from !== status.id) nodes.push(<div key="__drop" className={crm.dropSlot} style={{ height: drag.height }} aria-hidden />);
    return nodes;
  };

  const header = (status: KanbanStatus, list: KanbanItemSummary[]) => (
    <Group justify="space-between" wrap="nowrap" className={crm.columnHeader}>
      <Group gap={6} wrap="nowrap">
        <Text size="sm" fw={700} tt="uppercase" c="dimmed">
          {status.name}
        </Text>
        <Badge size="sm" variant="default" radius="xl">
          {list.length}
        </Badge>
      </Group>
      {canEdit && (
        <Tooltip label={`Criar em ${status.name}`}>
          <ActionIcon variant="subtle" color="gray" onClick={() => setCreating(status)} aria-label={`Criar item em ${status.name}`} className="touch-target">
            <IconPlus size={18} />
          </ActionIcon>
        </Tooltip>
      )}
    </Group>
  );

  const statuses = board.config.statuses;
  const current = statuses.find((s) => s.id === mobileStatus) ?? statuses[0]!;

  return (
    <Stack gap="md">
      <FilterBar value={filters} onChange={setFilters} />
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {board.items.length === 0 && (
        <Text size="sm" c="dimmed" ta="center">
          Nenhum item ainda. {canEdit ? 'Crie o primeiro com o + de uma coluna.' : ''}
        </Text>
      )}

      {isDesktop ? (
        <BoardViewport columns={statuses.length}>
          {statuses.map((status) => {
            const list = byStatus.get(status.id) ?? [];
            return (
              <section key={status.id} className={`${crm.column} ${classes.column}`} data-stage={status.id} data-over={drag?.over === status.id || undefined} data-category={status.category} aria-label={`Coluna ${status.name}`}>
                {header(status, list)}
                <div className={`${crm.columnCards} soft-scroll`} data-cards>
                  {columnCards(status, list)}
                </div>
              </section>
            );
          })}
        </BoardViewport>
      ) : (
        <Stack gap="sm">
          <SegmentedControl fullWidth data={statuses.map((s) => ({ value: s.id, label: `${s.name} (${byStatus.get(s.id)?.length ?? 0})` }))} value={current.id} onChange={setMobileStatus} orientation={statuses.length > 3 ? 'vertical' : 'horizontal'} />
          {header(current, byStatus.get(current.id) ?? [])}
          <div className={crm.mobileCards}>{(byStatus.get(current.id) ?? []).map(card)}</div>
          {(byStatus.get(current.id) ?? []).length === 0 && (
            <Text size="sm" c="dimmed" ta="center" py="lg">
              Nada em {current.name}.
            </Text>
          )}
        </Stack>
      )}

      {drag &&
        dragged &&
        createPortal(
          <div ref={overlayRef} className={crm.dragOverlay} style={{ width: drag.width, transform: overlayTransform(drag.x, drag.y) }} aria-hidden>
            <ItemCard item={dragged} onOpen={() => undefined} />
          </div>,
          document.body,
        )}

      {creating && <CreateItemModal opened onClose={() => setCreating(null)} statusId={creating.id} epicId={filters.epicId} onCreated={() => undefined} />}
    </Stack>
  );
}
