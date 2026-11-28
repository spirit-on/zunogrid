import { ActionIcon, Button, Group, Modal, NumberInput, Select, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { CRM_LIMITS, DEAL_TASK_KINDS, type DealTaskKind, type StageTaskTemplate } from '@smarthub/shared';
import classes from './crm.module.css';

/** Edita o roteiro de uma etapa: tarefas que a oportunidade ganha ao entrar nela. */
export function StageTasksModal({
  stage,
  onClose,
  onSave,
}: {
  stage: { name: string; tasks: StageTaskTemplate[] } | null;
  onClose(): void;
  onSave(tasks: StageTaskTemplate[]): void;
}) {
  const isMobile = useMediaQuery('(max-width: 36em)');
  const [rows, setRows] = useState<(StageTaskTemplate & { key: string })[]>([]);
  useEffect(() => {
    if (stage) setRows(stage.tasks.map((t) => ({ ...t, key: crypto.randomUUID() })));
  }, [stage]);
  const patch = (key: string, change: Partial<StageTaskTemplate>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));

  return (
    <Modal
      opened={!!stage}
      onClose={onClose}
      title={`Roteiro: ${stage?.name ?? ''}`}
      fullScreen={isMobile}
      size="lg"
      radius="sm"
      centered
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Toda oportunidade que entrar em {stage?.name} ganha estas tarefas, com o primeiro responsável dela. O prazo conta a partir do dia
          da entrada (0 = no mesmo dia).
        </Text>
        {rows.map((row, index) => (
          <div key={row.key} className={classes.templateRow}>
            <TextInput
              aria-label={`Tarefa ${index + 1} do roteiro`}
              placeholder="Ex.: Confirmar a reunião um dia antes"
              value={row.title}
              maxLength={CRM_LIMITS.taskTitle}
              onChange={(e) => patch(row.key, { title: e.currentTarget.value })}
            />
            <Group gap={4} wrap="nowrap">
              <Select
                aria-label={`Tipo da tarefa ${index + 1}`}
                data={DEAL_TASK_KINDS.map((k) => ({ value: k.value, label: k.label }))}
                value={row.kind}
                allowDeselect={false}
                onChange={(kind) => kind && patch(row.key, { kind: kind as DealTaskKind })}
                w={128}
              />
              <NumberInput
                aria-label={`Prazo em dias da tarefa ${index + 1}`}
                value={row.days}
                onChange={(v) => patch(row.key, { days: typeof v === 'number' ? v : 0 })}
                min={0}
                max={CRM_LIMITS.taskDays}
                prefix="+"
                suffix={row.days === 1 ? ' dia' : ' dias'}
                allowDecimal={false}
                allowNegative={false}
                clampBehavior="strict"
                w={116}
              />
              <ActionIcon
                variant="subtle"
                color="red"
                size={42}
                aria-label={`Tirar ${row.title || 'tarefa'} do roteiro`}
                onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}
              >
                <IconTrash size={18} />
              </ActionIcon>
            </Group>
          </div>
        ))}
        <Button
          variant="subtle"
          leftSection={<IconPlus size={16} />}
          style={{ alignSelf: 'flex-start' }}
          disabled={rows.length >= CRM_LIMITS.stageTasks}
          onClick={() => setRows((list) => [...list, { key: crypto.randomUUID(), title: '', kind: 'TODO', days: 0 }])}
        >
          Adicionar tarefa ao roteiro
        </Button>
        <Group justify="flex-end" gap="sm" mt="sm">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={rows.some((r) => !r.title.trim())}
            onClick={() => onSave(rows.map(({ title, kind, days }) => ({ title: title.trim(), kind, days })))}
          >
            Aplicar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
