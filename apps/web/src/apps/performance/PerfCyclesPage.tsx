import { Badge, Button, Card, Group, Modal, SimpleGrid, Stack, TagsInput, Text, TextInput } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PERF_DEFAULT_PILLARS, PERF_LIMITS, PERF_STATUS, type PerfCycleInput } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { br, usePerf } from './bits';

const STATUS_COLOR = { DRAFT: 'gray', GOALS: 'blue', REVIEW: 'orange', CLOSED: 'teal' } as const;

/** #/o/:org/desempenho/ciclos. */
export function PerfCyclesPage() {
  const { home, base } = usePerf();
  const [editing, setEditing] = useState<PerfCycleInput | null>(null);
  return (
    <Stack gap="md">
      {home.canManage && (
        <Button
          w="fit-content"
          leftSection={<IconPlus size={16} />}
          onClick={() => {
            const y = new Date().getFullYear();
            setEditing({ id: null, name: `Avaliação ${y}`, start: `${y}-01-01`, end: `${y}-12-31`, pillars: [...PERF_DEFAULT_PILLARS] });
          }}
        >
          Novo ciclo
        </Button>
      )}
      {home.cycles.length === 0 && (
        <Text size="sm" c="dimmed">
          {home.canManage ? 'Nenhum ciclo ainda. Crie um: ele nasce em rascunho e só aparece para todos quando você abrir a etapa de metas.' : 'Nenhum ciclo de avaliação aberto.'}
        </Text>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, xl: 3 }} spacing="sm">
        {home.cycles.map((c) => (
          <Card key={c.id} withBorder radius="sm" padding="md" component={Link} to={`${base}/ciclos/${c.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <Group justify="space-between" wrap="nowrap" mb={4}>
              <Text fw={700} truncate>
                {c.name}
              </Text>
              <Badge color={STATUS_COLOR[c.status]} variant="light">
                {PERF_STATUS.find((s) => s.value === c.status)?.label}
              </Badge>
            </Group>
            <Text size="sm" c="dimmed">
              {br(c.start)} a {br(c.end)} · {c.pillars.length} pilares
            </Text>
          </Card>
        ))}
      </SimpleGrid>
      {editing && <CycleModal input={editing} onClose={() => setEditing(null)} />}
    </Stack>
  );
}

export function CycleModal({ input, onClose, locked }: { input: PerfCycleInput; onClose(): void; locked?: boolean }) {
  const { org } = useOrg();
  const { token } = useSession();
  const { base, reload } = usePerf();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(input);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await api.savePerfCycle(token, org.id, draft);
      await reload();
      onClose();
      if (!input.id) navigate(`${base}/ciclos/${c.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title={input.id ? 'Editar ciclo' : 'Novo ciclo'} radius="sm" centered size="lg">
      <Stack gap="sm">
        <TextInput label="Nome" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} maxLength={PERF_LIMITS.name} />
        <Group grow>
          <TextInput label="Início do período" type="date" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.currentTarget.value })} />
          <TextInput label="Fim" type="date" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.currentTarget.value })} />
        </Group>
        <TagsInput
          label="Pilares avaliados"
          description={locked ? 'Não mudam depois que a avaliação começou.' : 'Digite e tecle Enter. Além deles, cada pessoa é avaliada nas metas que ela mesma definir.'}
          value={draft.pillars}
          onChange={(pillars) => setDraft({ ...draft, pillars })}
          maxTags={PERF_LIMITS.pillars}
          disabled={locked}
          clearable
        />
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!draft.name.trim() || !draft.pillars.length}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
