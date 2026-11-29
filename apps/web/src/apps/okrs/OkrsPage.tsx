import { ActionIcon, Alert, Anchor, Button, Card, Center, Group, Loader, Modal, Select, Stack, Tabs, Text, TextInput, Title } from '@mantine/core';
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { cycleElapsed, krProgress, objectiveConfidence, objectiveProgress, formatOkrValue, type OkrCycle, type OkrObjective, type OkrOverview } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { ConfidenceBadge, levelLabel, ObjectiveModal, ProgressLine, todayIso } from './bits';
import classes from './okrs.module.css';

/** App OKRs (#/o/:orgKey/okrs). */
export function OkrsPage() {
  return (
    <AppGate app="okrs">
      <OkrsArea />
    </AppGate>
  );
}

const CYCLE_KEY = 'smarthub.okrs.cycle';

function currentCycle(cycles: OkrCycle[], today: string): OkrCycle | undefined {
  return cycles.find((c) => c.start <= today && today <= c.end) ?? [...cycles].reverse().find((c) => c.start <= today) ?? cycles[0];
}

function OkrsArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const role = useAppRole('okrs');
  const canEdit = role.can('EDITOR');
  const canAdmin = role.can('ADMIN');
  const [data, setData] = useState<OkrOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cycleId, setCycleId] = useState<string | null>(() => localStorage.getItem(`${CYCLE_KEY}.${org.id}`));
  const [creating, setCreating] = useState(false);
  const [cycleEdit, setCycleEdit] = useState<OkrCycle | null>(null);
  const today = todayIso();

  const load = useCallback(async () => {
    try {
      setData(await api.getOkrs(token, org.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, org.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const cycle = data ? (data.cycles.find((c) => c.id === cycleId) ?? currentCycle(data.cycles, today)) : undefined;
  const chooseCycle = (id: string) => {
    setCycleId(id);
    localStorage.setItem(`${CYCLE_KEY}.${org.id}`, id);
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }} icon={<AppIcon app="okrs" size={28} />} title="OKRs" />}>
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !data ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : data.cycles.length === 0 ? (
        <Card withBorder radius="sm" padding="lg" maw={560}>
          <Stack>
            <Title order={2} size="h4">
              Comece por um ciclo
            </Title>
            <Text size="sm">Os OKRs são definidos por ciclo (um trimestre, por exemplo): os objetivos do período e os resultados-chave que dizem se cada um foi atingido.</Text>
            {canAdmin ? (
              <Button w="fit-content" onClick={() => setCycleEdit({ id: '', name: '', start: today, end: today })}>
                Criar o primeiro ciclo
              </Button>
            ) : (
              <Text size="sm" c="dimmed">
                O Administrador do app cria os ciclos.
              </Text>
            )}
          </Stack>
        </Card>
      ) : (
        <Stack gap="md">
          <div className={classes.toolbar}>
            <Select
              aria-label="Ciclo"
              data={data.cycles.map((c) => ({ value: c.id, label: c.name }))}
              value={cycle?.id ?? null}
              onChange={(v) => v && chooseCycle(v)}
              allowDeselect={false}
            />
            {canAdmin && cycle && (
              <Group gap={4} wrap="nowrap">
                <ActionIcon variant="subtle" color="gray" className="touch-target" onClick={() => setCycleEdit(cycle)} aria-label="Editar ciclo">
                  <IconPencil size={18} />
                </ActionIcon>
                <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setCycleEdit({ id: '', name: '', start: today, end: today })}>
                  Ciclo
                </Button>
              </Group>
            )}
            {canEdit && (
              <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
                Objetivo
              </Button>
            )}
          </div>
          {cycle && (
            <Text size="sm" c="dimmed">
              {cycle.start.split('-').reverse().join('/')} a {cycle.end.split('-').reverse().join('/')} · {Math.round(cycleElapsed(cycle, today) * 100)}% do ciclo já passou
            </Text>
          )}
          <Tabs defaultValue="objetivos">
            <Tabs.List>
              <Tabs.Tab value="objetivos">Objetivos</Tabs.Tab>
              <Tabs.Tab value="roadmap">Roadmap</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="objetivos" pt="md">
              {cycle && <ObjectiveTree data={data} cycle={cycle} today={today} />}
            </Tabs.Panel>
            <Tabs.Panel value="roadmap" pt="md">
              <Roadmap data={data} today={today} />
            </Tabs.Panel>
          </Tabs>
        </Stack>
      )}

      {creating && data && cycle && (
        <ObjectiveModal
          opened
          onClose={() => setCreating(false)}
          title="Novo objetivo"
          initial={{ cycleId: cycle.id, title: '', description: '', level: 'COMPANY', team: '', owner: null, parentId: null, initiatives: [] }}
          cycles={data.cycles}
          objectives={data.objectives}
          people={data.people}
          onSave={async (input) => {
            try {
              await api.createOkrObjective(token, org.id, input);
            } catch (err) {
              throw new Error(errorMessage(err));
            }
            await load();
          }}
        />
      )}
      {cycleEdit && <CycleModal cycle={cycleEdit} onClose={() => setCycleEdit(null)} onSaved={(c) => (chooseCycle(c.id), void load())} onDeleted={() => (setCycleId(null), void load())} />}
    </GridPage>
  );
}

function CycleModal({ cycle, onClose, onSaved, onDeleted }: { cycle: OkrCycle; onClose(): void; onSaved(c: OkrCycle): void; onDeleted(): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [draft, setDraft] = useState(cycle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title={cycle.id ? 'Editar ciclo' : 'Novo ciclo'} radius="sm" centered>
      <Stack>
        <TextInput label="Nome" placeholder="Ex.: 2027 · 1º trimestre" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} maxLength={60} data-autofocus />
        <Group grow>
          <TextInput label="Início" type="date" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.currentTarget.value })} />
          <TextInput label="Fim" type="date" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.currentTarget.value })} />
        </Group>
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="space-between">
          {cycle.id ? (
            <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} loading={busy} onClick={() => void run(async () => (await api.deleteOkrCycle(token, cycle.id), onDeleted()))}>
              Excluir
            </Button>
          ) : (
            <span />
          )}
          <Button loading={busy} disabled={!draft.name.trim()} onClick={() => void run(async () => onSaved(await api.saveOkrCycle(token, org.id, draft)))}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Objetivos do ciclo em árvore: cada um com os alinhados a ele logo abaixo (recuados). */
function ObjectiveTree({ data, cycle, today }: { data: OkrOverview; cycle: OkrCycle; today: string }) {
  const expected = cycleElapsed(cycle, today);
  const inCycle = data.objectives.filter((o) => o.cycleId === cycle.id);
  const ids = new Set(inCycle.map((o) => o.id));
  // Raiz: sem pai, ou com pai fora deste ciclo.
  const roots = inCycle.filter((o) => !o.parentId || !ids.has(o.parentId));
  const order: Record<OkrObjective['level'], number> = { COMPANY: 0, TEAM: 1, PERSONAL: 2 };
  roots.sort((a, b) => order[a.level] - order[b.level]);
  const childrenOf = (id: string) => inCycle.filter((o) => o.parentId === id);
  const nameOf = (email: string | null) => (email ? (data.people.find((p) => p.email === email)?.name ?? email.split('@')[0]) : null);
  const parentOutside = (o: OkrObjective) => (o.parentId && !ids.has(o.parentId) ? data.objectives.find((x) => x.id === o.parentId) : null);

  const render = (o: OkrObjective, depth: number): React.ReactNode => {
    const outside = parentOutside(o);
    return (
      <div key={o.id} style={{ marginLeft: `min(${depth * 24}px, ${depth * 6}vw)` }}>
        <Card withBorder radius="sm" padding="sm" className={classes.objective} data-level={o.level}>
          <Stack gap={6}>
            <Group gap="xs" wrap="nowrap" align="flex-start">
              <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                  {levelLabel(o.level)}
                  {o.team ? ` · ${o.team}` : ''}
                  {nameOf(o.owner) ? ` · ${nameOf(o.owner)}` : ''}
                </Text>
                <Anchor component={Link} to={o.id} fw={600} c="var(--mantine-color-text)">
                  {o.title}
                </Anchor>
                {outside && (
                  <Text size="xs" c="dimmed">
                    Alinhado a: {outside.title}
                  </Text>
                )}
              </Stack>
              {o.keyResults.length > 0 && <ConfidenceBadge value={objectiveConfidence(o)} />}
            </Group>
            <ProgressLine value={objectiveProgress(o)} expected={expected} />
            {o.keyResults.length === 0 ? (
              <Text size="xs" c="dimmed">
                Sem resultados-chave ainda: abra o objetivo para definir como medir.
              </Text>
            ) : (
              <Stack gap={4}>
                {o.keyResults.map((kr) => (
                  <Group key={kr.id} gap="xs" wrap="nowrap" className={classes.krLine}>
                    <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>
                      {kr.title}
                    </Text>
                    <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                      {formatOkrValue(kr.current, kr.metric, kr.unit)} / {formatOkrValue(kr.target, kr.metric, kr.unit)}
                    </Text>
                    <Text size="xs" fw={600} w={36} ta="right">
                      {Math.round(krProgress(kr) * 100)}%
                    </Text>
                  </Group>
                ))}
              </Stack>
            )}
          </Stack>
        </Card>
        <Stack gap="sm" mt="sm">
          {childrenOf(o.id).map((c) => render(c, depth + 1))}
        </Stack>
      </div>
    );
  };

  if (!inCycle.length) {
    return (
      <Text size="sm" c="dimmed">
        Nenhum objetivo neste ciclo ainda.
      </Text>
    );
  }
  return <Stack gap="sm">{roots.map((o) => render(o, 0))}</Stack>;
}

/** Roadmap: os ciclos lado a lado (no celular, um depois do outro), objetivos por nível com o progresso. */
function Roadmap({ data, today }: { data: OkrOverview; today: string }) {
  const byCycle = useMemo(() => new Map(data.cycles.map((c) => [c.id, data.objectives.filter((o) => o.cycleId === c.id)] as const)), [data]);
  return (
    <div className={`${classes.roadmap} soft-scroll`}>
      {data.cycles.map((cycle) => {
        const list = byCycle.get(cycle.id) ?? [];
        const active = cycle.start <= today && today <= cycle.end;
        const avg = list.length ? list.reduce((s, o) => s + objectiveProgress(o), 0) / list.length : 0;
        return (
          <section key={cycle.id} className={classes.roadmapColumn} data-active={active || undefined} aria-label={`Ciclo ${cycle.name}`}>
            <Stack gap={2} mb="sm">
              <Text fw={700}>{cycle.name}</Text>
              <Text size="xs" c="dimmed">
                {cycle.start.split('-').reverse().join('/')} a {cycle.end.split('-').reverse().join('/')}
                {active ? ' · atual' : ''}
              </Text>
              {list.length > 0 && <ProgressLine value={avg} />}
            </Stack>
            <Stack gap="xs">
              {(['COMPANY', 'TEAM', 'PERSONAL'] as const).map((level) => {
                const items = list.filter((o) => o.level === level);
                if (!items.length) return null;
                return (
                  <Stack key={level} gap={6}>
                    <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
                      {levelLabel(level)}
                    </Text>
                    {items.map((o) => (
                      <Card key={o.id} withBorder radius="sm" padding="xs" className={classes.objective} data-level={o.level}>
                        <Anchor component={Link} to={o.id} size="sm" fw={600} c="var(--mantine-color-text)" lineClamp={2}>
                          {o.title}
                        </Anchor>
                        <ProgressLine value={objectiveProgress(o)} />
                      </Card>
                    ))}
                  </Stack>
                );
              })}
              {list.length === 0 && (
                <Text size="sm" c="dimmed">
                  Sem objetivos.
                </Text>
              )}
            </Stack>
          </section>
        );
      })}
    </div>
  );
}
