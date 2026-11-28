import { Checkbox, Group, Loader, Text } from '@mantine/core';
import type { CrmPerson, CrmTaskItem } from '@smarthub/shared';
import { dueLabel, dueState } from './crm-utils';
import { OwnerAvatars } from './OwnerAvatars';
import { TaskKindIcon } from './TaskKindIcon';
import classes from './crm.module.css';

const DUE_COLOR = { overdue: 'red.7', today: 'orange.8', later: 'dimmed', none: 'dimmed' } as const;

/** Prazo mais próximo primeiro; sem prazo no fim. */
const byDue = (a: CrmTaskItem, b: CrmTaskItem) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title, 'pt-BR');

/**
 * Tarefas em aberto da oportunidade, abertas dentro do cartão do quadro (sub-cartões). Concluir direto daqui.
 * `tasks` null = ainda carregando. Fica fora do arrasto (`data-no-drag`): mexer aqui não move o cartão.
 */
export function CardTasks({
  tasks,
  people,
  busyId,
  onComplete,
}: {
  tasks: CrmTaskItem[] | null;
  people: CrmPerson[];
  busyId: string | null;
  /** Sem isso (Leitor), só mostra. */
  onComplete?(task: CrmTaskItem): void;
}) {
  return (
    <div className={classes.cardTasks} data-no-drag>
      {tasks === null ? (
        <Group gap={6} p={8} c="dimmed">
          <Loader size={12} />
          <Text size="xs">Carregando tarefas…</Text>
        </Group>
      ) : tasks.length === 0 ? (
        <Text size="xs" c="dimmed" p={8}>
          Nenhuma tarefa em aberto.
        </Text>
      ) : (
        [...tasks].sort(byDue).map((task) => {
          const state = dueState(task.due);
          return (
            <div key={task.id} className={classes.cardTask} data-task={task.title}>
              {onComplete && (
                <Checkbox
                  size="xs"
                  className={classes.taskCheck}
                  aria-label={`Concluir ${task.title}`}
                  checked={busyId === task.id}
                  disabled={busyId === task.id}
                  onChange={() => onComplete(task)}
                />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <Group gap={5} wrap="nowrap" align="flex-start">
                  <Text c="dimmed" lh={1} mt={2} component="span">
                    <TaskKindIcon kind={task.kind} size={13} />
                  </Text>
                  <Text size="xs" fw={500} lineClamp={2} className={classes.taskTitle}>
                    {task.title}
                  </Text>
                </Group>
                {task.due && (
                  <Text size="xs" c={DUE_COLOR[state]} fw={state === 'overdue' ? 600 : undefined} mt={2}>
                    {state === 'overdue' ? `Atrasada · ${dueLabel(task.due)}` : dueLabel(task.due)}
                  </Text>
                )}
              </div>
              {task.assignee && <OwnerAvatars emails={[task.assignee]} people={people} size={18} />}
            </div>
          );
        })
      )}
    </div>
  );
}
