import { ActionIcon, Alert, Badge, Button, Group, Indicator, Modal, NumberInput, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowDown, IconArrowUp, IconListCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { StageTasksModal } from './StageTasksModal';
import { useEffect, useState } from 'react';
import { CRM_LIMITS, type CrmStageInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { useCrm } from './CrmLayout';
import classes from './crm.module.css';

type Row = CrmStageInput & { key: string };

const KIND_LABEL = { SLEEPING: 'Adormecidos', WON: 'Ganho', LOST: 'Perdido' } as const;

/**
 * Configura o funil: renomear, probabilidade padrão, reordenar, criar e excluir etapas.
 * Adormecidos fica no começo; Ganho e Perdido, no fim e fixos (dá para renomear).
 */
export function StagesModal({ opened, onClose }: { opened: boolean; onClose(): void }) {
  const { token } = useSession();
  const { org } = useOrg();
  const { board, setBoard } = useCrm();
  const isMobile = useMediaQuery('(max-width: 36em)');
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scripting, setScripting] = useState<Row | null>(null);

  useEffect(() => {
    if (!opened) return;
    setRows(board.stages.map((s) => ({ ...s, key: s.id })));
    setError(null);
  }, [opened, board.stages]);

  const count = (id: string | null) => (id ? board.deals.filter((d) => d.stageId === id).length : 0);
  const patch = (key: string, change: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const movable = (r: Row) => r.kind === 'OPEN';
  const move = (index: number, delta: number) =>
    setRows((list) => {
      const target = index + delta;
      if (!movable(list[index]!) || !list[target] || !movable(list[target]!)) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  const add = () =>
    setRows((list) => {
      const at = list.findIndex((r) => r.kind === 'WON');
      const next = [...list];
      next.splice(at, 0, { id: null, key: crypto.randomUUID(), name: '', kind: 'OPEN', probability: 50, tasks: [] });
      return next;
    });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const stages = await api.saveCrmStages(
        token,
        org.id,
        rows.map(({ id, name, kind, probability, tasks }) => ({ id, name: name.trim(), kind, probability, tasks })),
      );
      setBoard((b) => ({ ...b, stages }));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Etapas do funil"
      fullScreen={isMobile}
      size="lg"
      radius="sm"
      centered
      closeButtonProps={{ className: 'touch-target', 'aria-label': 'Fechar' }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          A probabilidade é a padrão das oportunidades na etapa (dá para mudar em cada uma). No roteiro (ícone de lista) ficam as
          tarefas que a oportunidade ganha ao entrar na etapa. Etapa com oportunidades não pode ser excluída.
        </Text>
        {error && (
          <Alert color="red" variant="light" role="alert">
            {error}
          </Alert>
        )}
        {rows.map((row, index) => (
          <div key={row.key} className={classes.stageRow}>
            <TextInput
              aria-label={`Nome da etapa ${index + 1}`}
              value={row.name}
              onChange={(e) => patch(row.key, { name: e.currentTarget.value })}
              maxLength={CRM_LIMITS.stageName}
              placeholder="Nome da etapa"
              rightSectionWidth={row.kind === 'OPEN' ? undefined : 104}
              rightSection={
                row.kind === 'OPEN' ? undefined : (
                  <Badge size="xs" variant="light" color={row.kind === 'WON' ? 'teal' : row.kind === 'LOST' ? 'red' : 'gray'}>
                    {KIND_LABEL[row.kind]}
                  </Badge>
                )
              }
            />
            <Group gap={4} wrap="nowrap" justify="flex-end">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={42}
                aria-label={`Subir ${row.name || 'etapa'}`}
                disabled={!movable(row) || !rows[index - 1] || !movable(rows[index - 1]!)}
                onClick={() => move(index, -1)}
              >
                <IconArrowUp size={18} />
              </ActionIcon>
              <ActionIcon
                variant="subtle"
                color="gray"
                size={42}
                aria-label={`Descer ${row.name || 'etapa'}`}
                disabled={!movable(row) || !rows[index + 1] || !movable(rows[index + 1]!)}
                onClick={() => move(index, 1)}
              >
                <IconArrowDown size={18} />
              </ActionIcon>
              <NumberInput
                aria-label={`Probabilidade de ${row.name || 'etapa'}`}
                value={row.probability}
                onChange={(v) => patch(row.key, { probability: typeof v === 'number' ? v : 0 })}
                min={0}
                max={100}
                suffix="%"
                allowDecimal={false}
                allowNegative={false}
                clampBehavior="strict"
                w={88}
                disabled={row.kind === 'WON' || row.kind === 'LOST'}
              />
              <Tooltip label="Roteiro: tarefas ao entrar na etapa" withArrow disabled={row.kind === 'WON' || row.kind === 'LOST'}>
                <Indicator label={row.tasks.length} size={16} disabled={!row.tasks.length} offset={6}>
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size={42}
                    aria-label={`Roteiro de ${row.name || 'etapa'}`}
                    disabled={row.kind === 'WON' || row.kind === 'LOST'}
                    onClick={() => setScripting(row)}
                  >
                    <IconListCheck size={18} />
                  </ActionIcon>
                </Indicator>
              </Tooltip>
              <ActionIcon
                variant="subtle"
                color="red"
                size={42}
                aria-label={`Excluir ${row.name || 'etapa'}`}
                disabled={row.kind === 'WON' || row.kind === 'LOST' || count(row.id) > 0}
                title={count(row.id) ? `Tem ${count(row.id)} oportunidade(s)` : undefined}
                onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}
              >
                <IconTrash size={18} />
              </ActionIcon>
            </Group>
          </div>
        ))}
        <StageTasksModal
          stage={scripting}
          onClose={() => setScripting(null)}
          onSave={(tasks) => {
            patch(scripting!.key, { tasks });
            setScripting(null);
          }}
        />
        <Button
          variant="subtle"
          leftSection={<IconPlus size={16} />}
          onClick={add}
          disabled={rows.length >= CRM_LIMITS.stages}
          style={{ alignSelf: 'flex-start' }}
        >
          Adicionar etapa
        </Button>
        <Group justify="flex-end" gap="sm" mt="sm">
          <Button variant="default" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} loading={saving} disabled={rows.some((r) => !r.name.trim())}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
