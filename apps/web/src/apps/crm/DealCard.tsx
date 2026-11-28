import { ActionIcon, Avatar, Group, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle, IconCalendar, IconChecklist, IconChevronDown, IconClockPause, IconDotsVertical } from '@tabler/icons-react';
import type { PointerEvent, ReactNode } from 'react';
import { formatMoney, type CrmPerson, type CrmStage, type CrmTag, type DealSummary } from '@smarthub/shared';
import { colorFor } from '../../components/EntityAvatar';
import { TagBadges } from '../../components/tags/TagBadges';
import { STALE_DAYS, daysSince, dueLabel, dueState, formatDay, initialsOf, isOverdue } from './crm-utils';
import { OwnerAvatars } from './OwnerAvatars';
import { PriorityStars } from './PriorityStars';
import classes from './crm.module.css';

interface DealCardProps {
  deal: DealSummary;
  stages: CrmStage[];
  tags: CrmTag[];
  people: CrmPerson[];
  onOpen(): void;
  /** Sem `onMove`/`onPriority` (Leitor): sem menu de mover e estrelas só para ver. */
  onMove?(stage: CrmStage): void;
  onPriority?(priority: number): void;
  /** Desktop: começa o arrasto (ver useBoardDrag). Sem ele, o cartão não arrasta. */
  onDragPointerDown?(event: PointerEvent<HTMLDivElement>): void;
  /** Tarefas abertas dentro do cartão: `onToggleTasks` torna o contador de tarefas um botão; `tasks` é a lista. */
  tasksOpen?: boolean;
  onToggleTasks?(): void;
  tasks?: ReactNode;
}

/** Card da oportunidade no quadro. Mover: arrastar (desktop) ou pelo menu ⋮ (toque e teclado). */
export function DealCard({ deal, stages, tags, people, onOpen, onMove, onPriority, onDragPointerDown, tasksOpen, onToggleTasks, tasks }: DealCardProps) {
  const stage = stages.find((s) => s.id === deal.stageId);
  const overdue = isOverdue(deal, stage);
  const stale = stage?.kind === 'OPEN' && daysSince(deal.stageSince) > STALE_DAYS;

  return (
    <div
      className={classes.card}
      data-grab={onDragPointerDown ? true : undefined}
      onPointerDown={onDragPointerDown}
      data-deal={deal.title}
    >
      <UnstyledButton className={classes.cardMain} onClick={onOpen} aria-label={`Abrir ${deal.title}`} data-drag-handle>
        <Text fw={600} size="sm" lineClamp={2} pr={26}>
          {deal.title}
        </Text>
        {/* Receita e probabilidade sempre à vista (a probabilidade é a da etapa, se não foi ajustada à mão). */}
        <Group gap={6} mt={2} wrap="nowrap">
          <Text size="sm" fw={500} c={deal.expectedRevenue === null ? 'dimmed' : undefined}>
            {deal.expectedRevenue === null ? 'Sem receita' : formatMoney(deal.expectedRevenue)}
          </Text>
          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }} title="Probabilidade de fechar">
            · {deal.probability}%
          </Text>
        </Group>
        {deal.contactName && (
          <Group gap={6} wrap="nowrap" mt={4}>
            <Avatar size={20} radius={4} color={colorFor(deal.contactId ?? deal.contactName)} variant="filled">
              {initialsOf(deal.contactName).slice(0, 1)}
            </Avatar>
            <Text size="sm" truncate>
              {deal.contactName}
            </Text>
          </Group>
        )}
        {stage?.kind === 'LOST' && deal.lostReason && (
          <Text size="xs" c="red.7" lineClamp={2} mt={4}>
            {deal.lostReason}
          </Text>
        )}
        {deal.tagIds.length > 0 && (
          <div style={{ marginTop: 6 }}>
            <TagBadges ids={deal.tagIds} tags={tags} max={3} />
          </div>
        )}
      </UnstyledButton>

      <Group justify="space-between" gap={6} wrap="nowrap" className={classes.cardFooter}>
        <Group gap={8} wrap="wrap" style={{ minWidth: 0, rowGap: 4 }}>
          <PriorityStars value={deal.priority} onChange={onPriority} size={16} />
          {deal.expectedClose && (
            <Tooltip label={overdue ? 'Fechamento esperado já passou' : 'Fechamento esperado'} withArrow>
              <Group gap={3} wrap="nowrap" c={overdue ? 'red.7' : 'dimmed'}>
                {overdue ? <IconAlertTriangle size={14} /> : <IconCalendar size={14} />}
                <Text size="xs" c="inherit" style={{ whiteSpace: 'nowrap' }}>
                  {formatDay(deal.expectedClose)}
                </Text>
              </Group>
            </Tooltip>
          )}
          {deal.openTasks + deal.doneTasks > 0 && <TaskChip deal={deal} open={tasksOpen} onToggle={onToggleTasks} />}
          {stale && (
            <Tooltip label={`Na mesma etapa há ${daysSince(deal.stageSince)} dias`} withArrow>
              <Group gap={3} wrap="nowrap" c="orange.8">
                <IconClockPause size={14} />
                <Text size="xs" c="inherit" style={{ whiteSpace: 'nowrap' }}>
                  {daysSince(deal.stageSince)}d
                </Text>
              </Group>
            </Tooltip>
          )}
        </Group>
        <OwnerAvatars emails={deal.owners} people={people} size={22} />
      </Group>

      {tasksOpen && tasks}

      {onMove && (
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" className={`${classes.cardMove} touch-target`} aria-label={`Mover ${deal.title}`}>
            <IconDotsVertical size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>Mover para</Menu.Label>
          {stages
            .filter((s) => s.id !== deal.stageId)
            .map((s) => (
              <Menu.Item key={s.id} onClick={() => onMove(s)} c={s.kind === 'WON' ? 'teal.7' : s.kind === 'LOST' ? 'red.7' : undefined}>
                {s.name}
              </Menu.Item>
            ))}
        </Menu.Dropdown>
      </Menu>
      )}
    </div>
  );
}

/**
 * Tarefas concluídas/total; vermelho se alguma está atrasada, laranja se vence hoje. Com `onToggle`, vira o botão
 * que abre/fecha as tarefas dentro do cartão.
 */
function TaskChip({ deal, open, onToggle }: { deal: DealSummary; open?: boolean; onToggle?(): void }) {
  const state = deal.openTasks ? dueState(deal.nextTaskDue) : 'none';
  const color = state === 'overdue' ? 'red.7' : state === 'today' ? 'orange.8' : 'dimmed';
  const total = deal.openTasks + deal.doneTasks;
  const label = deal.openTasks
    ? `${deal.openTasks} tarefa(s) em aberto${deal.nextTaskDue ? `, próxima ${state === 'overdue' ? 'atrasada' : 'para'} ${dueLabel(deal.nextTaskDue)}` : ''}`
    : 'Todas as tarefas concluídas';
  const content = (
    <>
      <IconChecklist size={14} />
      <Text size="xs" c="inherit" style={{ whiteSpace: 'nowrap' }}>
        {deal.doneTasks}/{total}
      </Text>
    </>
  );
  if (onToggle) {
    return (
      <Tooltip label={label} withArrow>
        <UnstyledButton
          className={`${classes.taskToggle} touch-target`}
          c={color}
          onClick={onToggle}
          aria-expanded={!!open}
          aria-label={`${open ? 'Esconder' : 'Ver'} tarefas (${label})`}
          data-open={open || undefined}
        >
          {content}
          <IconChevronDown size={12} className={classes.taskToggleIcon} />
        </UnstyledButton>
      </Tooltip>
    );
  }
  return (
    <Tooltip label={label} withArrow>
      <Group gap={3} wrap="nowrap" c={color} aria-label={label} role="img">
        {content}
      </Group>
    </Tooltip>
  );
}
