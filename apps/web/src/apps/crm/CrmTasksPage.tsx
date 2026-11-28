import { Alert, Anchor, Center, Checkbox, Group, Loader, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { addDays, todayInBrazil, type CrmTaskItem } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { EntityAvatar } from '../../components/EntityAvatar';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { useCrm } from './CrmLayout';
import { dueLabel, toSummary } from './crm-utils';
import { TaskKindIcon } from './TaskKindIcon';
import classes from './crm.module.css';

type TaskGroup = { key: string; title: string; color?: string; items: CrmTaskItem[] };

/** Tarefas em aberto de todas as oportunidades (#/o/:orgKey/crm/tarefas): o "o que tenho para hoje". */
export function CrmTasksPage() {
  const { token, user } = useSession();
  const { org } = useOrg();
  const canEdit = useAppRole('crm').can('EDITOR');
  const { board, upsertDeal } = useCrm();
  const [scope, setScope] = useLocalStorage<'mine' | 'all'>({ key: 'smarthub.crm.tasks-scope', defaultValue: 'mine' });
  const [tasks, setTasks] = useState<CrmTaskItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.listCrmTasks(token, org.id).then(setTasks, (err) => setError(errorMessage(err)));
  }, [token, org.id]);
  useEffect(load, [load]);

  const groups = useMemo<TaskGroup[]>(() => {
    const list = (tasks ?? []).filter((t) => scope === 'all' || t.assignee === user.email);
    const today = todayInBrazil();
    const week = addDays(today, 7);
    const all: TaskGroup[] = [
      { key: 'late', title: 'Atrasadas', color: 'red.7', items: list.filter((t) => t.due && t.due < today) },
      { key: 'today', title: 'Hoje', color: 'orange.8', items: list.filter((t) => t.due === today) },
      { key: 'week', title: 'Próximos 7 dias', items: list.filter((t) => t.due > today && t.due <= week) },
      { key: 'later', title: 'Depois', items: list.filter((t) => t.due > week) },
      { key: 'none', title: 'Sem prazo', items: list.filter((t) => !t.due) },
    ];
    return all.filter((g) => g.items.length);
  }, [tasks, scope, user.email]);

  const complete = async (task: CrmTaskItem) => {
    setBusy(task.id);
    setError(null);
    try {
      const deal = await api.setDealTaskDone(token, task.id, true);
      upsertDeal(toSummary(deal));
      setTasks((list) => list && list.filter((t) => t.id !== task.id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const stageName = (id: string) => board.stages.find((s) => s.id === id)?.name ?? '';

  return (
    <GridPage
      left={<HeaderTitle back={{ to: `/o/${org.key}/crm`, label: 'CRM' }} icon={<EntityAvatar entity={org} size={28} />} title={org.name} />}
    >
      <Stack gap="lg">
        <Group justify="space-between" gap="sm">
          <Title order={2} size="h3">
            Tarefas
          </Title>
          <SegmentedControl
            value={scope}
            onChange={(v) => setScope(v as 'mine' | 'all')}
            aria-label="Quais tarefas"
            data={[
              { value: 'mine', label: 'Minhas' },
              { value: 'all', label: 'Todas' },
            ]}
          />
        </Group>

        {error && (
          <Alert color="red" variant="light" role="alert" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {tasks === null ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : groups.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            {scope === 'mine' ? 'Nenhuma tarefa em aberto com você. 🎉' : 'Nenhuma tarefa em aberto.'}
          </Text>
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-label={group.title}>
              <Text fw={700} size="sm" c={group.color} mb={6}>
                {group.title} <Text span c="dimmed" fw={400}>({group.items.length})</Text>
              </Text>
              <div className={classes.tasksCard}>
                {group.items.map((task) => (
                  <div key={task.id} className={classes.task} data-task={task.title}>
                    <Checkbox
                      className={classes.taskCheck}
                      aria-label={`Concluir ${task.title}`}
                      checked={busy === task.id}
                      disabled={busy === task.id || !canEdit}
                      onChange={() => void complete(task)}
                    />
                    <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                      <Group gap={6} wrap="nowrap" align="flex-start">
                        <Text c="dimmed" lh={1} mt={2} component="span">
                          <TaskKindIcon kind={task.kind} size={15} />
                        </Text>
                        <Text size="sm" className={classes.taskTitle}>
                          {task.title}
                        </Text>
                      </Group>
                      <Anchor
                        component={Link}
                        to={`/o/${org.key}/crm/${task.dealId}`}
                        size="xs"
                        className={`${classes.taskTitle} ${classes.taskDeal}`}
                      >
                        {task.dealTitle}
                      </Anchor>
                      <Text size="xs" c="dimmed">
                        {[stageName(task.dealStageId), task.due ? dueLabel(task.due) : '', scope === 'all' ? (task.assigneeName ?? 'sem responsável') : '']
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </Stack>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}
      </Stack>
    </GridPage>
  );
}
