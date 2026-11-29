import { Alert, Button, Card, Center, Group, Loader, Progress, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { PERF_RATINGS, PERF_STATUS, type PerfCycleDetail, type PerfCycleStatus } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { br, usePerf } from './bits';
import { CycleModal } from './PerfCyclesPage';
import { ReviewRow } from './PerfHomePage';
import classes from './performance.module.css';

/** #/o/:org/desempenho/ciclos/:cycleId: etapas, andamento e as avaliações que vejo. */
export function PerfCyclePage() {
  const { cycleId = '' } = useParams();
  const { token } = useSession();
  const { home, base, reload } = usePerf();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<PerfCycleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const load = useCallback(() => api.getPerfCycle(token, cycleId).then(setDetail, (e) => setError(errorMessage(e))), [token, cycleId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error && !detail) return <Alert color="red">{error}</Alert>;
  if (!detail)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  const { cycle, reviews } = detail;
  const idx = PERF_STATUS.findIndex((s) => s.value === cycle.status);
  const move = async (status: PerfCycleStatus) => {
    const label = PERF_STATUS.find((s) => s.value === status)!.label;
    if (!window.confirm(`Passar o ciclo para "${label}"? Todos com ficha no RH recebem um aviso.`)) return;
    setBusy(true);
    setError(null);
    try {
      setDetail(await api.setPerfCycleStatus(token, cycle.id, status));
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm(`Apagar o ciclo "${cycle.name}" e todas as avaliações dele?`)) return;
    try {
      await api.deletePerfCycle(token, cycle.id);
      await reload();
      navigate(`${base}/ciclos`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const total = reviews.length || 1;
  const withGoals = reviews.filter((r) => r.goals > 0).length;
  const selfDone = reviews.filter((r) => r.selfSubmitted).length;
  const managerDone = reviews.filter((r) => r.managerSubmitted).length;
  const results = PERF_RATINGS.map((r) => ({ ...r, n: reviews.filter((x) => x.result === r.value).length }));
  const q = query.trim().toLowerCase();
  const roleOf = (r: (typeof reviews)[number]) =>
    r.personId === home.meId ? 'self' : (home.meId && r.managerId === home.meId) || (detail.canManage && !r.managerId) ? 'manager' : 'viewer';

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2} size="h3">
            {cycle.name}
          </Title>
          <Text size="sm" c="dimmed">
            Período de {br(cycle.start)} a {br(cycle.end)} · pilares: {cycle.pillars.join(', ')}
          </Text>
        </div>
        {detail.canManage && (
          <Group gap="xs">
            <Button variant="default" onClick={() => setEditing(true)}>
              Editar
            </Button>
            <Button variant="subtle" color="red" onClick={() => void remove()}>
              Apagar
            </Button>
          </Group>
        )}
      </Group>
      <div className={classes.steps}>
        {PERF_STATUS.map((s, i) => (
          <div key={s.value} className={classes.step} data-done={i < idx || undefined} data-current={i === idx || undefined}>
            <Text size="sm" fw={700}>
              {i + 1}. {s.label}
            </Text>
            <Text size="xs" c="dimmed">
              {s.description}
            </Text>
          </div>
        ))}
      </div>
      {detail.canManage && (
        <Group gap="xs">
          {idx > 0 && cycle.status !== 'GOALS' && (
            <Button variant="default" loading={busy} onClick={() => void move(PERF_STATUS[idx - 1]!.value)}>
              Voltar para {PERF_STATUS[idx - 1]!.label}
            </Button>
          )}
          {idx < PERF_STATUS.length - 1 && (
            <Button loading={busy} onClick={() => void move(PERF_STATUS[idx + 1]!.value)}>
              {cycle.status === 'DRAFT' ? 'Abrir: etapa de metas' : cycle.status === 'GOALS' ? 'Começar a avaliação' : 'Encerrar e liberar resultados'}
            </Button>
          )}
        </Group>
      )}
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {cycle.status !== 'DRAFT' && reviews.length > 1 && (
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
          {[
            ['Com metas', withGoals],
            ['Autoavaliações', selfDone],
            ['Avaliações do gestor', managerDone],
          ].map(([label, n]) => (
            <Card key={label as string} withBorder radius="sm" padding="sm">
              <Text size="xs" c="dimmed">
                {label}
              </Text>
              <Text fw={700}>
                {n} de {reviews.length}
              </Text>
              <Progress value={((n as number) / total) * 100} size="sm" mt={4} />
            </Card>
          ))}
        </SimpleGrid>
      )}
      {results.some((r) => r.n) && (
        <Card withBorder radius="sm" padding="sm">
          <Text size="xs" c="dimmed" mb={6}>
            Distribuição dos conceitos finais (que você pode ver)
          </Text>
          <Progress.Root size={22}>
            {results
              .filter((r) => r.n)
              .map((r) => (
                <Progress.Section key={r.value} value={(r.n / total) * 100} color={r.color}>
                  <Progress.Label>
                    {r.label} ({r.n})
                  </Progress.Label>
                </Progress.Section>
              ))}
          </Progress.Root>
        </Card>
      )}
      {cycle.status === 'DRAFT' ? (
        <Text size="sm" c="dimmed">
          Em rascunho: ninguém além do Administrador vê. Ao abrir, cada pessoa ativa do RH ganha a sua avaliação.
        </Text>
      ) : (
        <Card withBorder radius="sm" padding="md">
          <Group justify="space-between" mb="sm">
            <Title order={3} size="h5">
              Avaliações ({reviews.length})
            </Title>
            {reviews.length > 8 && <TextInput placeholder="Buscar pessoa" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar pessoa" />}
          </Group>
          <Stack gap={4}>
            {reviews
              .filter((r) => !q || r.personName.toLowerCase().includes(q))
              .map((r) => (
                <ReviewRow key={r.id} r={r} role={roleOf(r)} />
              ))}
          </Stack>
        </Card>
      )}
      {editing && (
        <CycleModal
          input={{ id: cycle.id, name: cycle.name, start: cycle.start, end: cycle.end, pillars: cycle.pillars }}
          locked={cycle.status === 'REVIEW' || cycle.status === 'CLOSED'}
          onClose={() => {
            setEditing(false);
            void load();
          }}
        />
      )}
    </Stack>
  );
}
