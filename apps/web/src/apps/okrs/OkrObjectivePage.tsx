import { ActionIcon, Alert, Anchor, Button, Card, Center, Checkbox, Group, Loader, Modal, NumberInput, SegmentedControl, Select, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  OKR_CONFIDENCE,
  OKR_LIMITS,
  OKR_METRICS,
  cycleElapsed,
  formatOkrValue,
  krProgress,
  objectiveProgress,
  type OkrConfidence,
  type OkrKeyResult,
  type OkrKeyResultInput,
  type OkrObjectiveDetail,
  type OkrOverview,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { useAppRole } from '../../orgs/useAppRole';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { ConfidenceBadge, levelLabel, ObjectiveModal, ProgressLine, todayIso } from './bits';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Objetivo (#/o/:orgKey/okrs/:objectiveId). */
export function OkrObjectivePage() {
  return (
    <AppGate app="okrs">
      <ObjectiveArea />
    </AppGate>
  );
}

function ObjectiveArea() {
  const { objectiveId = '' } = useParams();
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const canCheckIn = useAppRole('okrs').can('EDITOR');
  const [detail, setDetail] = useState<OkrObjectiveDetail | null>(null);
  const [overview, setOverview] = useState<OkrOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [krEdit, setKrEdit] = useState<{ id: string | null; input: OkrKeyResultInput } | null>(null);
  const [checkIn, setCheckIn] = useState<OkrKeyResult | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const back = `/o/${org.key}/okrs`;

  const load = useCallback(async () => {
    try {
      const [d, o] = await Promise.all([api.getOkrObjective(token, objectiveId), api.getOkrs(token, org.id)]);
      setDetail(d);
      setOverview(o);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, objectiveId, org.id]);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const header = <HeaderTitle back={{ to: back, label: 'OKRs' }} icon={<AppIcon app="okrs" size={28} />} title={detail?.objective.title ?? 'Objetivo'} />;
  if (error) {
    return (
      <GridPage left={header}>
        <Alert color="red" variant="light">
          {error}
        </Alert>
      </GridPage>
    );
  }
  if (!detail || !overview) {
    return (
      <GridPage left={header}>
        <Center py="xl">
          <Loader />
        </Center>
      </GridPage>
    );
  }

  const o = detail.objective;
  const cycle = overview.cycles.find((c) => c.id === o.cycleId);
  const expected = cycle ? cycleElapsed(cycle, todayIso()) : null;
  const parent = o.parentId ? overview.objectives.find((x) => x.id === o.parentId) : null;
  const children = overview.objectives.filter((x) => x.parentId === o.id);
  const nameOf = (email: string | null) => (email ? (overview.people.find((p) => p.email === email)?.name ?? email.split('@')[0]) : 'Sem dono');

  return (
    <GridPage left={header}>
      <Stack gap="lg">
        {actionError && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setActionError(null)}>
            {actionError}
          </Alert>
        )}
        <Stack gap={4}>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            {levelLabel(o.level)}
            {o.team ? ` · ${o.team}` : ''} · {cycle?.name} · {nameOf(o.owner)}
          </Text>
          <Group align="flex-start" wrap="nowrap" gap="xs">
            <Title order={2} size="h3" style={{ flex: 1 }}>
              {o.title}
            </Title>
            {o.canEdit && (
              <>
                <ActionIcon variant="subtle" color="gray" className="touch-target" onClick={() => setEditing(true)} aria-label="Editar objetivo">
                  <IconPencil size={18} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="red" className="touch-target" onClick={() => setConfirmDelete(true)} aria-label="Excluir objetivo">
                  <IconTrash size={18} />
                </ActionIcon>
              </>
            )}
          </Group>
          {o.description && (
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {o.description}
            </Text>
          )}
          <ProgressLine value={objectiveProgress(o)} expected={expected} />
          {(parent || children.length > 0) && (
            <Text size="sm" c="dimmed">
              {parent && (
                <>
                  Alinhado a{' '}
                  <Anchor component={Link} to={`${back}/${parent.id}`}>
                    {parent.title}
                  </Anchor>
                  {children.length ? '. ' : ''}
                </>
              )}
              {children.length > 0 && (
                <>
                  Ajudam a atingi-lo:{' '}
                  {children.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && ', '}
                      <Anchor component={Link} to={`${back}/${c.id}`}>
                        {c.title}
                      </Anchor>
                    </span>
                  ))}
                </>
              )}
            </Text>
          )}
        </Stack>

        <Stack gap="sm">
          <Group justify="space-between">
            <Title order={3} size="h5">
              Resultados-chave
            </Title>
            {o.canEdit && o.keyResults.length < OKR_LIMITS.keyResults && (
              <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setKrEdit({ id: null, input: { title: '', metric: 'NUMBER', startValue: 0, target: 100, unit: '', owner: null } })}>
                Resultado-chave
              </Button>
            )}
          </Group>
          {o.keyResults.length === 0 && (
            <Text size="sm" c="dimmed">
              Como saber que o objetivo foi atingido? Cada resultado-chave é uma medida com meta (ex.: "Ir de 10 para 30 clientes ativos").
            </Text>
          )}
          {o.keyResults.map((kr) => {
            const history = detail.checkIns.filter((c) => c.keyResultId === kr.id);
            return (
              <Card key={kr.id} withBorder radius="sm" padding="sm">
                <Stack gap={6}>
                  <Group gap="xs" wrap="nowrap" align="flex-start">
                    <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                      <Text fw={600}>{kr.title}</Text>
                      <Text size="xs" c="dimmed">
                        {formatOkrValue(kr.startValue, kr.metric, kr.unit)} → {formatOkrValue(kr.target, kr.metric, kr.unit)} · atual {formatOkrValue(kr.current, kr.metric, kr.unit)} · {nameOf(kr.owner)}
                      </Text>
                    </Stack>
                    <ConfidenceBadge value={kr.confidence} />
                  </Group>
                  <ProgressLine value={krProgress(kr)} expected={expected} />
                  <Group gap="xs">
                    {canCheckIn && (
                      <Button size="sm" onClick={() => setCheckIn(kr)}>
                        Check-in
                      </Button>
                    )}
                    {o.canEdit && (
                      <>
                        <Button size="sm" variant="default" onClick={() => setKrEdit({ id: kr.id, input: { title: kr.title, metric: kr.metric, startValue: kr.startValue, target: kr.target, unit: kr.unit, owner: kr.owner } })}>
                          Editar
                        </Button>
                        <Button size="sm" variant="subtle" color="red" onClick={() => void run(async () => (await api.deleteOkrKeyResult(token, kr.id), await load()))}>
                          Excluir
                        </Button>
                      </>
                    )}
                  </Group>
                  {history.length > 0 && (
                    <Stack gap={4} mt={4}>
                      {history.slice(0, 5).map((c) => (
                        <Text key={c.id} size="xs">
                          <Text span c="dimmed">
                            {when(c.createdAt)}
                          </Text>{' '}
                          <Text span fw={600}>
                            {c.authorName}
                          </Text>
                          : {formatOkrValue(c.value, kr.metric, kr.unit)} · {OKR_CONFIDENCE.find((x) => x.value === c.confidence)?.label}
                          {c.note ? ` — ${c.note}` : ''}
                        </Text>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Card>
            );
          })}
        </Stack>

        {o.initiatives.length > 0 && (
          <Stack gap={6}>
            <Title order={3} size="h5">
              Iniciativas
            </Title>
            {o.initiatives.map((i) => (
              <Checkbox
                key={i.id}
                label={i.title}
                checked={i.done}
                disabled={!o.canEdit}
                onChange={() =>
                  void run(async () => {
                    await api.updateOkrObjective(token, o.id, { ...o, initiatives: o.initiatives.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)) });
                    await load();
                  })
                }
              />
            ))}
          </Stack>
        )}
      </Stack>

      {editing && (
        <ObjectiveModal
          opened
          onClose={() => setEditing(false)}
          title="Editar objetivo"
          initial={{ cycleId: o.cycleId, title: o.title, description: o.description, level: o.level, team: o.team, owner: o.owner, parentId: o.parentId, initiatives: o.initiatives }}
          cycles={overview.cycles}
          objectives={overview.objectives.filter((x) => x.id !== o.id)}
          people={overview.people}
          onSave={async (input) => {
            try {
              await api.updateOkrObjective(token, o.id, input);
            } catch (err) {
              throw new Error(errorMessage(err));
            }
            await load();
          }}
        />
      )}
      {krEdit && <KeyResultModal value={krEdit} people={overview.people} onClose={() => setKrEdit(null)} onSave={async (id, input) => (await api.saveOkrKeyResult(token, o.id, id, input), await load())} />}
      {checkIn && <CheckInModal kr={checkIn} onClose={() => setCheckIn(null)} onSave={async (input) => setDetail(await api.checkInOkr(token, checkIn.id, input))} />}
      <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title="Excluir objetivo?" radius="sm" centered>
        <Text size="sm" mb="md">
          O objetivo, os resultados-chave e os check-ins somem de vez. Os objetivos alinhados a ele ficam, sem objetivo de cima.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setConfirmDelete(false)}>
            Cancelar
          </Button>
          <Button color="red" onClick={() => void run(async () => (await api.deleteOkrObjective(token, o.id), navigate(back)))}>
            Excluir
          </Button>
        </Group>
      </Modal>
    </GridPage>
  );
}

function KeyResultModal({
  value,
  people,
  onClose,
  onSave,
}: {
  value: { id: string | null; input: OkrKeyResultInput };
  people: OkrOverview['people'];
  onClose(): void;
  onSave(id: string | null, input: OkrKeyResultInput): Promise<void>;
}) {
  const [draft, setDraft] = useState(value.input);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const milestone = draft.metric === 'MILESTONE';
  const set = (patch: Partial<OkrKeyResultInput>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <Modal opened onClose={onClose} title={value.id ? 'Editar resultado-chave' : 'Novo resultado-chave'} radius="sm" centered>
      <Stack>
        <TextInput label="Resultado-chave" description="Mensurável: o que muda e quanto." value={draft.title} onChange={(e) => set({ title: e.currentTarget.value })} maxLength={OKR_LIMITS.title} data-autofocus />
        <Select label="Medida" data={OKR_METRICS} value={draft.metric} onChange={(v) => v && set({ metric: v as OkrKeyResultInput['metric'] })} allowDeselect={false} />
        {!milestone && (
          <Group grow>
            <NumberInput label="Valor inicial" value={draft.startValue} onChange={(v) => set({ startValue: Number(v) || 0 })} decimalSeparator="," thousandSeparator="." />
            <NumberInput label="Meta" value={draft.target} onChange={(v) => set({ target: Number(v) || 0 })} decimalSeparator="," thousandSeparator="." />
          </Group>
        )}
        {draft.metric === 'NUMBER' && <TextInput label="Unidade" placeholder="Ex.: clientes, horas" value={draft.unit} onChange={(e) => set({ unit: e.currentTarget.value })} maxLength={20} />}
        <Select label="Dono" clearable searchable data={people.map((p) => ({ value: p.email, label: p.name }))} value={draft.owner} onChange={(v) => set({ owner: v })} />
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            disabled={!draft.title.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSave(value.id, draft);
                onClose();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function CheckInModal({ kr, onClose, onSave }: { kr: OkrKeyResult; onClose(): void; onSave(input: { value: number; confidence: OkrConfidence; note: string }): Promise<void> }) {
  const [value, setValue] = useState<number>(kr.current);
  const [confidence, setConfidence] = useState<OkrConfidence>(kr.confidence);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal opened onClose={onClose} title={`Check-in: ${kr.title}`} radius="sm" centered>
      <Stack>
        {kr.metric === 'MILESTONE' ? (
          <Checkbox label="Feito" checked={value >= 1} onChange={(e) => setValue(e.currentTarget.checked ? 1 : 0)} />
        ) : (
          <NumberInput label={`Valor atual (meta: ${formatOkrValue(kr.target, kr.metric, kr.unit)})`} value={value} onChange={(v) => setValue(Number(v) || 0)} decimalSeparator="," thousandSeparator="." data-autofocus />
        )}
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Confiança de atingir a meta
          </Text>
          <SegmentedControl fullWidth data={OKR_CONFIDENCE.map((c) => ({ value: c.value, label: c.label }))} value={confidence} onChange={(v) => setConfidence(v as OkrConfidence)} />
        </Stack>
        <Textarea label="Nota" placeholder="O que mudou, o que trava, o que vem a seguir." autosize minRows={2} value={note} onChange={(e) => setNote(e.currentTarget.value)} maxLength={OKR_LIMITS.note} />
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSave({ value, confidence, note });
                onClose();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            Registrar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
