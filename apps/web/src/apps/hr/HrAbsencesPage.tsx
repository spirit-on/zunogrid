import { ActionIcon, Alert, Badge, Button, Card, Group, Modal, Select, Stack, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconCheck, IconPlus, IconX } from '@tabler/icons-react';
import { useMemo, useState, type ReactNode } from 'react';
import { HR_ABSENCE_STATUS, HR_ABSENCE_TYPES, HR_LIMITS, hrAbsenceLabel, hrDays, type HrAbsence, type HrAbsenceInput, type HrOverview } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';
import { MONTHS, br, todayIso, useHr } from './bits';
import classes from './hr.module.css';

/* ---------------------------------------------------------------------------------------------- ausências */

/** #/o/:org/rh/ausencias: fora hoje, para aprovar, quem está fora no mês e as minhas. */
export function HrAbsencesPage() {
  const { data, today, year, setYear, reload } = useHr();
  const { token } = useSession();
  const [requesting, setRequesting] = useState(false);
  const [month, setMonth] = useState(year === Number(today.slice(0, 4)) ? today.slice(5, 7) : '01');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name ?? 'Pessoa';
  const toDecide = data.absences.filter((a) => a.canDecide);
  const mine = data.absences.filter((a) => a.personId === data.meId).sort((a, b) => b.start.localeCompare(a.start));
  const approved = data.absences.filter((a) => a.status === 'APPROVED');
  const outToday = approved.filter((a) => a.start <= today && today <= a.end);
  const monthStart = `${year}-${month}-01`;
  const monthEnd = `${year}-${month}-31`;
  const inMonth = approved.filter((a) => a.start <= monthEnd && a.end >= monthStart);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const row = (a: HrAbsence, actions?: ReactNode, who = true) => (
    <Card key={a.id} withBorder radius="sm" padding="sm">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600}>
            {who ? `${nameOf(a.personId)} · ` : ''}
            {hrAbsenceLabel(a.type)}
          </Text>
          <Text size="xs" c="dimmed">
            {br(a.start)} a {br(a.end)} · {hrDays(a.start, a.end)} {hrDays(a.start, a.end) === 1 ? 'dia' : 'dias'}
            {a.note ? ` · ${a.note}` : ''}
          </Text>
          {a.decisionNote && (
            <Text size="xs" c="dimmed">
              Resposta: {a.decisionNote}
            </Text>
          )}
        </div>
        <Group gap="xs">
          <Badge size="sm" variant="light" color={HR_ABSENCE_STATUS[a.status].color}>
            {HR_ABSENCE_STATUS[a.status].label}
          </Badge>
          {actions}
        </Group>
      </Group>
    </Card>
  );

  return (
    <Stack gap="lg">
      <div className={classes.toolbar}>
        <Select
          aria-label="Ano"
          data={[year - 1, year, year + 1].map((y) => ({ value: String(y), label: String(y) }))}
          value={String(year)}
          onChange={(v) => v && setYear(Number(v))}
          allowDeselect={false}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={() => setRequesting(true)}>
          {data.canManage ? 'Lançar ausência' : 'Pedir ausência'}
        </Button>
      </div>
      {error && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {year === Number(today.slice(0, 4)) && (
        <Text size="sm">
          <b>Fora hoje:</b> {outToday.length ? outToday.map((a) => `${nameOf(a.personId)} (${hrAbsenceLabel(a.type).toLowerCase()})`).join(', ') : 'ninguém'}
        </Text>
      )}

      {toDecide.length > 0 && (
        <Stack gap="xs">
          <Title order={3} size="h5">
            Para aprovar
          </Title>
          {toDecide.map((a) =>
            row(
              a,
              <>
                <ActionIcon color="green" variant="light" className="touch-target" loading={busy === a.id} onClick={() => void act(a.id, () => api.decideHrAbsence(token, a.id, true, ''))} aria-label="Aprovar">
                  <IconCheck size={18} />
                </ActionIcon>
                <ActionIcon color="red" variant="light" className="touch-target" loading={busy === a.id} onClick={() => void act(a.id, () => api.decideHrAbsence(token, a.id, false, ''))} aria-label="Recusar">
                  <IconX size={18} />
                </ActionIcon>
              </>,
            ),
          )}
        </Stack>
      )}

      <Stack gap="xs">
        <Group justify="space-between">
          <Title order={3} size="h5">
            Quem está fora em
          </Title>
          <Select aria-label="Mês" data={MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }))} value={month} onChange={(v) => v && setMonth(v)} allowDeselect={false} w={160} />
        </Group>
        {inMonth.length === 0 ? (
          <Text size="sm" c="dimmed">
            Ninguém fora neste mês.
          </Text>
        ) : (
          inMonth.map((a) => row(a))
        )}
      </Stack>

      {data.meId ? (
        <Stack gap="xs">
          <Title order={3} size="h5">
            Minhas ausências
          </Title>
          {mine.length === 0 ? (
            <Text size="sm" c="dimmed">
              Nenhuma em {year}.
            </Text>
          ) : (
            mine.map((a) =>
              row(
                a,
                a.canCancel ? (
                  <Button size="compact-sm" variant="subtle" color="red" loading={busy === a.id} onClick={() => void act(a.id, () => api.cancelHrAbsence(token, a.id))}>
                    Cancelar
                  </Button>
                ) : null,
                false,
              ),
            )
          )}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          Você ainda não tem ficha no RH: o Administrador do app precisa cadastrar o seu e-mail para você pedir ausências.
        </Text>
      )}
      {requesting && <AbsenceModal data={data} onClose={() => setRequesting(false)} reload={reload} />}
    </Stack>
  );
}

function AbsenceModal({ data, onClose, reload }: { data: HrOverview; onClose(): void; reload(): Promise<void> }) {
  const { org } = useOrg();
  const { token } = useSession();
  const today = todayIso();
  const [draft, setDraft] = useState<HrAbsenceInput>({ personId: data.canManage ? null : data.meId, type: 'FERIAS', start: today, end: today, note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<HrAbsenceInput>) => setDraft((d) => ({ ...d, ...patch }));
  const days = draft.start && draft.end && draft.end >= draft.start ? hrDays(draft.start, draft.end) : 0;
  const options = useMemo(() => data.people.filter((p) => p.active).map((p) => ({ value: p.id, label: p.name })), [data.people]);
  return (
    <Modal opened onClose={onClose} title={data.canManage ? 'Lançar ausência' : 'Pedir ausência'} radius="sm" centered>
      <Stack gap="sm">
        {data.canManage && (
          <Select label="Pessoa" searchable data={options} value={draft.personId ?? data.meId} onChange={(v) => set({ personId: v })} placeholder="Escolha" />
        )}
        <Select label="Tipo" data={HR_ABSENCE_TYPES.map((t) => ({ value: t.value, label: t.label }))} value={draft.type} onChange={(v) => v && set({ type: v as HrAbsenceInput['type'] })} allowDeselect={false} />
        {HR_ABSENCE_TYPES.find((t) => t.value === draft.type)?.sensitive && (
          <Text size="xs" c="dimmed">
            Para os colegas, aparece só como "Ausente". O motivo fica entre você, o seu gestor e o Administrador do app.
          </Text>
        )}
        <Group grow>
          <TextInput label="Início" type="date" value={draft.start} onChange={(e) => set({ start: e.currentTarget.value })} />
          <TextInput label="Fim" type="date" value={draft.end} onChange={(e) => set({ end: e.currentTarget.value })} />
        </Group>
        {days > 0 && (
          <Text size="sm" c="dimmed">
            {days} {days === 1 ? 'dia' : 'dias'} corridos
          </Text>
        )}
        <Textarea label="Observação" autosize minRows={2} value={draft.note} onChange={(e) => set({ note: e.currentTarget.value })} maxLength={HR_LIMITS.note} />
        {data.canManage && (
          <Text size="xs" c="dimmed">
            Lançada pelo Administrador do app, já entra aprovada.
          </Text>
        )}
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
            disabled={!days}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api.requestHrAbsence(token, org.id, draft);
                await reload();
                onClose();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {data.canManage ? 'Lançar' : 'Pedir'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
