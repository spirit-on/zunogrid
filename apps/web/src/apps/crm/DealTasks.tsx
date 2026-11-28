import { ActionIcon, Alert, Button, Checkbox, Collapse, Group, Menu, Select, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconDotsVertical, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { CRM_LIMITS, DEAL_TASK_KINDS, type Deal, type DealTask, type DealTaskInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useAppRole } from '../../orgs/useAppRole';
import { useCrm } from './CrmLayout';
import { dueLabel, dueState } from './crm-utils';
import { TaskKindIcon } from './TaskKindIcon';
import classes from './crm.module.css';

const BLANK: DealTaskInput = { title: '', kind: 'TODO', assignee: null, due: '' };
const DUE_COLOR = { overdue: 'red.7', today: 'orange.8', later: 'dimmed', none: 'dimmed' } as const;

/** Tarefas da oportunidade: em aberto por prazo; as concluídas ficam recolhidas. */
export function DealTasks({ deal, onChange }: { deal: Deal; onChange(deal: Deal): void }) {
  const { token, user } = useSession();
  const crm = useAppRole('crm');
  const canEdit = crm.can('EDITOR');
  const { board } = useCrm();
  const [editing, setEditing] = useState<{ id: string | null; values: DealTaskInput } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  // Marca na hora; o servidor confirma depois (leva um instante).
  const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});

  const open = deal.tasks.filter((t) => !t.doneAt);
  const done = deal.tasks.filter((t) => t.doneAt);
  const people = [...board.people];
  for (const email of deal.owners) if (!people.some((p) => p.email === email)) people.push({ email, name: email.split('@')[0]! });

  const run = async (key: string, action: () => Promise<Deal>) => {
    setBusy(key);
    setError(null);
    try {
      onChange(await action());
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!editing) return;
    const { id, values } = editing;
    const input = { ...values, title: values.title.trim() };
    const ok = await run('form', () => (id ? api.updateDealTask(token, id, input) : api.addDealTask(token, deal.id, input)));
    if (ok) setEditing(null);
  };

  const startNew = () => setEditing({ id: null, values: { ...BLANK, assignee: deal.owners.includes(user.email) ? user.email : (deal.owners[0] ?? user.email) } });

  const row = (task: DealTask) => {
    const state = task.doneAt ? 'none' : dueState(task.due);
    const mayDelete = crm.can('ADMIN') || (canEdit && task.createdBy === user.email);
    return (
      <div key={task.id} className={classes.task} data-done={!!task.doneAt || undefined} data-task={task.title}>
        <Checkbox
          className={classes.taskCheck}
          aria-label={task.doneAt ? `Reabrir ${task.title}` : `Concluir ${task.title}`}
          checked={optimistic[task.id] ?? !!task.doneAt}
          disabled={busy === task.id || !canEdit}
          onChange={(e) => {
            const done = e.currentTarget.checked;
            setOptimistic((o) => ({ ...o, [task.id]: done }));
            void run(task.id, () => api.setDealTaskDone(token, task.id, done)).finally(() =>
              setOptimistic(({ [task.id]: _, ...rest }) => (void _, rest)),
            );
          }}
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
          <Text size="xs" c={DUE_COLOR[state]}>
            {[task.due && !task.doneAt ? `${state === 'overdue' ? 'Atrasada · ' : ''}${dueLabel(task.due)}` : '', task.assigneeName ?? '']
              .filter(Boolean)
              .join(' · ') || 'Sem prazo'}
          </Text>
        </Stack>
        {canEdit && (
        <Menu position="bottom-end">
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" size={32} className="touch-target" aria-label={`Ações de ${task.title}`}>
              <IconDotsVertical size={16} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconPencil size={16} />}
              onClick={() => setEditing({ id: task.id, values: { title: task.title, kind: task.kind, assignee: task.assignee, due: task.due } })}
            >
              Editar
            </Menu.Item>
            {mayDelete && (
              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={() => void run(task.id, () => api.deleteDealTask(token, task.id))}>
                Excluir
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
        )}
      </div>
    );
  };

  const form = editing && (
    <Stack gap="xs" className={classes.taskForm}>
      <TextInput
        aria-label="Tarefa"
        placeholder="O que precisa ser feito?"
        value={editing.values.title}
        maxLength={CRM_LIMITS.taskTitle}
        data-autofocus
        autoFocus
        onChange={(e) => {
          const title = e.currentTarget.value;
          setEditing((s) => s && { ...s, values: { ...s.values, title } });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (editing.values.title.trim()) void save();
          }
          if (e.key === 'Escape') setEditing(null);
        }}
      />
      <div className={classes.taskFields}>
        <Select
          aria-label="Tipo"
          data={DEAL_TASK_KINDS.map((k) => ({ value: k.value, label: k.label }))}
          value={editing.values.kind}
          allowDeselect={false}
          onChange={(kind) => kind && setEditing((s) => s && { ...s, values: { ...s.values, kind: kind as DealTaskInput['kind'] } })}
        />
        <TextInput
          aria-label="Prazo"
          type="date"
          value={editing.values.due}
          onChange={(e) => {
            const due = e.currentTarget.value;
            setEditing((s) => s && { ...s, values: { ...s.values, due } });
          }}
        />
        <Select
          aria-label="Responsável pela tarefa"
          placeholder="Responsável"
          data={people.map((p) => ({ value: p.email, label: p.email === user.email ? `${p.name} (você)` : p.name }))}
          value={editing.values.assignee}
          clearable
          searchable
          onChange={(assignee) => setEditing((s) => s && { ...s, values: { ...s.values, assignee } })}
        />
      </div>
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={() => setEditing(null)} disabled={busy === 'form'}>
          Cancelar
        </Button>
        <Button onClick={save} loading={busy === 'form'} disabled={!editing.values.title.trim()}>
          {editing.id ? 'Salvar tarefa' : 'Adicionar tarefa'}
        </Button>
      </Group>
    </Stack>
  );

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600}>
          Tarefas{' '}
          {deal.tasks.length > 0 && (
            <Text span c="dimmed" fw={400} size="sm">
              {done.length}/{deal.tasks.length}
            </Text>
          )}
        </Text>
        {!editing && canEdit && (
          <Button variant="light" leftSection={<IconPlus size={16} />} onClick={startNew}>
            Tarefa
          </Button>
        )}
      </Group>
      {error && (
        <Alert color="red" variant="light" p="xs" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {editing && !editing.id && form}
      {open.length === 0 && !editing && (
        <Text size="sm" c="dimmed">
          Nenhuma tarefa em aberto.
        </Text>
      )}
      <div className={classes.taskList}>
        {open.map((task) => (editing?.id === task.id ? <div key={task.id}>{form}</div> : row(task)))}
      </div>
      {done.length > 0 && (
        <>
          <UnstyledButton className={`${classes.doneToggle} touch-target`} onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            <IconChevronDown size={14} style={{ transform: showDone ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
            {showDone ? 'Esconder' : 'Mostrar'} concluídas ({done.length})
          </UnstyledButton>
          <Collapse expanded={showDone}>
            <div className={classes.taskList}>{done.map((task) => (editing?.id === task.id ? <div key={task.id}>{form}</div> : row(task)))}</div>
          </Collapse>
        </>
      )}
    </Stack>
  );
}
