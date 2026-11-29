import {
  ActionIcon,
  Alert,
  Anchor,
  Avatar,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import { IconCake, IconCheck, IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  HR_ABSENCE_STATUS,
  HR_ABSENCE_TYPES,
  HR_CONTRACTS,
  HR_LIMITS,
  hrAbsenceLabel,
  hrDays,
  hrYearsOfService,
  type HrAbsence,
  type HrAbsenceInput,
  type HrOverview,
  type HrPerson,
  type HrPersonInput,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import classes from './hr.module.css';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const br = (iso: string) => iso.split('-').reverse().join('/');
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** App RH (#/o/:orgKey/rh). */
export function HrPage() {
  return (
    <AppGate app="rh">
      <HrArea />
    </AppGate>
  );
}

function HrArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const today = todayIso();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [data, setData] = useState<HrOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getHr(token, org.id, year));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [token, org.id, year]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: `Apps de ${org.name}` }} icon={<AppIcon app="rh" size={28} />} title="RH" />}>
      {error ? (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      ) : !data ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : (
        <Tabs defaultValue="pessoas">
          <Tabs.List mb="md">
            <Tabs.Tab value="pessoas">Pessoas</Tabs.Tab>
            <Tabs.Tab value="organograma">Organograma</Tabs.Tab>
            <Tabs.Tab value="ausencias">
              Ausências
              {data.absences.some((a) => a.canDecide) && (
                <Badge size="xs" color="red" ml={6} circle>
                  {data.absences.filter((a) => a.canDecide).length}
                </Badge>
              )}
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="pessoas">
            <People data={data} today={today} reload={load} />
          </Tabs.Panel>
          <Tabs.Panel value="organograma">
            <OrgChart data={data} />
          </Tabs.Panel>
          <Tabs.Panel value="ausencias">
            <Absences data={data} today={today} year={year} setYear={setYear} reload={load} />
          </Tabs.Panel>
        </Tabs>
      )}
    </GridPage>
  );
}

/* ------------------------------------------------------------------------------------------------ pessoas */

function People({ data, today, reload }: { data: HrOverview; today: string; reload(): Promise<void> }) {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [open, setOpen] = useState<HrPerson | 'new' | null>(null);
  const departments = [...new Set(data.people.map((p) => p.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const byId = new Map(data.people.map((p) => [p.id, p] as const));
  const q = query.trim().toLowerCase();
  const list = data.people.filter(
    (p) =>
      (showInactive || p.active) &&
      (!department || p.department === department) &&
      (!q || `${p.name} ${p.jobTitle} ${p.department} ${p.email ?? ''}`.toLowerCase().includes(q)),
  );
  const month = today.slice(5, 7);
  const active = data.people.filter((p) => p.active);
  const birthdays = active.filter((p) => p.birthday?.startsWith(month)).sort((a, b) => a.birthday!.localeCompare(b.birthday!));
  // Faz aniversário de casa neste mês (e já tem pelo menos um ano).
  const anniversaries = active.filter((p) => p.startDate && p.startDate.slice(5, 7) === month && Number(today.slice(0, 4)) > Number(p.startDate.slice(0, 4)));

  return (
    <Stack gap="md">
      {(birthdays.length > 0 || anniversaries.length > 0) && (
        <Card withBorder radius="sm" padding="sm">
          <Stack gap="xs">
            <Group gap={6}>
              <IconCake size={18} />
              <Text fw={600}>Em {MONTHS[Number(month) - 1]}</Text>
            </Group>
            {birthdays.length > 0 && (
              <Text size="sm">
                <b>Aniversários:</b> {birthdays.map((p) => `${p.name} (${p.birthday!.slice(3)}/${p.birthday!.slice(0, 2)})`).join(', ')}
              </Text>
            )}
            {anniversaries.length > 0 && (
              <Text size="sm">
                <b>Tempo de casa:</b>{' '}
                {anniversaries
                  .map((p) => {
                    const years = Number(today.slice(0, 4)) - Number(p.startDate!.slice(0, 4));
                    return `${p.name} (${years} ${years === 1 ? 'ano' : 'anos'})`;
                  })
                  .join(', ')}
              </Text>
            )}
          </Stack>
        </Card>
      )}
      <div className={classes.toolbar}>
        <TextInput placeholder="Buscar por nome, cargo ou área" value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar pessoas" />
        {departments.length > 0 && <Select placeholder="Área" clearable data={departments} value={department} onChange={setDepartment} aria-label="Área" />}
        {data.canManage && <Switch label="Mostrar desligados" checked={showInactive} onChange={(e) => setShowInactive(e.currentTarget.checked)} />}
        {data.canManage && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setOpen('new')}>
            Pessoa
          </Button>
        )}
      </div>
      {data.people.length === 0 && (
        <Text size="sm" c="dimmed">
          {data.canManage ? 'Nenhuma pessoa cadastrada ainda. Comece pela liderança e use o campo "Gestor" para montar o organograma.' : 'O Administrador do app ainda não cadastrou as pessoas.'}
        </Text>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }} spacing="sm">
        {list.map((p) => (
          <Card key={p.id} withBorder radius="sm" padding="sm" component="button" type="button" className={classes.personCard} onClick={() => setOpen(p)} data-inactive={!p.active || undefined}>
            <Group gap="sm" wrap="nowrap" align="flex-start">
              <Avatar radius="xl" color="brand">
                {initials(p.name)}
              </Avatar>
              <div style={{ minWidth: 0, textAlign: 'left' }}>
                <Text fw={600} truncate>
                  {p.name}
                  {p.id === data.meId ? ' (você)' : ''}
                </Text>
                <Text size="sm" c="dimmed" truncate>
                  {[p.jobTitle, p.department].filter(Boolean).join(' · ') || '—'}
                </Text>
                {p.managerId && byId.get(p.managerId) && (
                  <Text size="xs" c="dimmed" truncate>
                    Gestor: {byId.get(p.managerId)!.name}
                  </Text>
                )}
                {!p.active && (
                  <Badge size="xs" color="gray" mt={4}>
                    Desligado
                  </Badge>
                )}
              </div>
            </Group>
          </Card>
        ))}
      </SimpleGrid>
      {open && <PersonModal person={open === 'new' ? null : open} data={data} onClose={() => setOpen(null)} reload={reload} />}
    </Stack>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm">{children || '—'}</Text>
    </div>
  );
}

const emptyPerson = (): HrPersonInput => ({ id: null, name: '', email: null, jobTitle: '', department: '', managerId: null, startDate: null, birthday: null, phone: '', location: '', contract: 'CLT', active: true, endDate: null });

function PersonModal({ person, data, onClose, reload }: { person: HrPerson | null; data: HrOverview; onClose(): void; reload(): Promise<void> }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [editing, setEditing] = useState(person === null);
  const [draft, setDraft] = useState<HrPersonInput>(person ? { ...person, contract: person.contract ?? 'CLT' } : emptyPerson());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<HrPersonInput>) => setDraft((d) => ({ ...d, ...patch }));
  const byId = new Map(data.people.map((p) => [p.id, p] as const));
  const team = person ? data.people.filter((p) => p.managerId === person.id && p.active) : [];
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened onClose={onClose} title={person ? person.name : 'Nova pessoa'} radius="sm" size="lg" centered>
      {!editing && person ? (
        <Stack gap="sm">
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
            <Field label="Cargo">{person.jobTitle}</Field>
            <Field label="Área">{person.department}</Field>
            <Field label="Gestor">{person.managerId ? byId.get(person.managerId)?.name : ''}</Field>
            <Field label="E-mail">{person.email ? <Anchor href={`mailto:${person.email}`}>{person.email}</Anchor> : ''}</Field>
            <Field label="Telefone">{person.phone ? <Anchor href={`tel:${person.phone.replace(/[^\d+]/g, '')}`}>{person.phone}</Anchor> : ''}</Field>
            <Field label="Local">{person.location}</Field>
            <Field label="Admissão">{person.startDate ? `${br(person.startDate)} (${hrYearsOfService(person.startDate, todayIso())} anos de casa)` : ''}</Field>
            <Field label="Aniversário">{person.birthday ? `${person.birthday.slice(3)}/${person.birthday.slice(0, 2)}` : ''}</Field>
            {person.contract && <Field label="Contrato">{HR_CONTRACTS.find((c) => c.value === person.contract)?.label}</Field>}
            {!person.active && <Field label="Desligamento">{person.endDate ? br(person.endDate) : 'Desligado'}</Field>}
          </SimpleGrid>
          {team.length > 0 && <Field label={`Equipe (${team.length})`}>{team.map((p) => p.name).join(', ')}</Field>}
          {data.canManage && (
            <Group justify="space-between">
              <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} loading={busy} onClick={() => void run(async () => api.deleteHrPerson(token, person.id))}>
                Excluir ficha
              </Button>
              <Button leftSection={<IconPencil size={16} />} onClick={() => setEditing(true)}>
                Editar
              </Button>
            </Group>
          )}
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
        </Stack>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => void (await api.saveHrPerson(token, org.id, draft)));
          }}
        >
          <Stack gap="sm">
            <TextInput label="Nome" value={draft.name} onChange={(e) => set({ name: e.currentTarget.value })} maxLength={HR_LIMITS.name} required data-autofocus />
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
              <TextInput label="Cargo" value={draft.jobTitle} onChange={(e) => set({ jobTitle: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="Área" value={draft.department} onChange={(e) => set({ department: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <Select
                label="Gestor"
                clearable
                searchable
                data={data.people.filter((p) => p.id !== draft.id && p.active).map((p) => ({ value: p.id, label: p.name }))}
                value={draft.managerId}
                onChange={(v) => set({ managerId: v })}
              />
              <TextInput label="E-mail de login" description="Liga a ficha à conta no Zunogrid (pedir ausências, aprovar a equipe)." type="email" value={draft.email ?? ''} onChange={(e) => set({ email: e.currentTarget.value || null })} />
              <TextInput label="Telefone" value={draft.phone} onChange={(e) => set({ phone: e.currentTarget.value })} maxLength={HR_LIMITS.phone} />
              <TextInput label="Local" placeholder="Cidade ou remoto" value={draft.location} onChange={(e) => set({ location: e.currentTarget.value })} maxLength={HR_LIMITS.text} />
              <TextInput label="Admissão" type="date" value={draft.startDate ?? ''} onChange={(e) => set({ startDate: e.currentTarget.value || null })} />
              <Group grow gap="xs" align="flex-end">
                <Select
                  label="Aniversário (dia)"
                  clearable
                  data={Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'))}
                  value={draft.birthday?.slice(3) ?? null}
                  onChange={(d) => set({ birthday: d ? `${draft.birthday?.slice(0, 2) ?? '01'}-${d}` : null })}
                />
                <Select
                  label="Mês"
                  clearable
                  data={MONTHS.map((m, i) => ({ value: String(i + 1).padStart(2, '0'), label: m }))}
                  value={draft.birthday?.slice(0, 2) ?? null}
                  onChange={(m) => set({ birthday: m ? `${m}-${draft.birthday?.slice(3) ?? '01'}` : null })}
                />
              </Group>
              <Select label="Contrato" data={HR_CONTRACTS} value={draft.contract} onChange={(v) => v && set({ contract: v as HrPersonInput['contract'] })} allowDeselect={false} />
            </SimpleGrid>
            <Switch label="Ativo" checked={draft.active} onChange={(e) => set({ active: e.currentTarget.checked })} />
            {!draft.active && <TextInput label="Desligamento" type="date" value={draft.endDate ?? ''} onChange={(e) => set({ endDate: e.currentTarget.value || null })} />}
            {error && (
              <Text size="sm" c="red">
                {error}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => (person ? setEditing(false) : onClose())}>
                Cancelar
              </Button>
              <Button type="submit" loading={busy} disabled={!draft.name.trim()}>
                Salvar
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}

/* --------------------------------------------------------------------------------------------- organograma */

function OrgChart({ data }: { data: HrOverview }) {
  const active = data.people.filter((p) => p.active);
  const ids = new Set(active.map((p) => p.id));
  const roots = active.filter((p) => !p.managerId || !ids.has(p.managerId));
  const childrenOf = (id: string) => active.filter((p) => p.managerId === id);
  const node = (p: HrPerson, depth: number): ReactNode => {
    const kids = childrenOf(p.id);
    return (
      <li key={p.id}>
        <div className={classes.node}>
          <Avatar size="sm" radius="xl" color="brand">
            {initials(p.name)}
          </Avatar>
          <div style={{ minWidth: 0 }}>
            <Text size="sm" fw={600} truncate>
              {p.name}
            </Text>
            <Text size="xs" c="dimmed" truncate>
              {[p.jobTitle, p.department].filter(Boolean).join(' · ')}
              {kids.length ? ` · ${kids.length} na equipe` : ''}
            </Text>
          </div>
        </div>
        {kids.length > 0 && depth < 30 && <ul className={classes.tree}>{kids.map((k) => node(k, depth + 1))}</ul>}
      </li>
    );
  };
  if (!active.length) {
    return (
      <Text size="sm" c="dimmed">
        Sem pessoas ainda.
      </Text>
    );
  }
  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">
        Montado pelo campo "Gestor" de cada ficha.
      </Text>
      <ul className={`${classes.tree} ${classes.treeRoot}`}>{roots.map((r) => node(r, 0))}</ul>
    </Stack>
  );
}

/* ---------------------------------------------------------------------------------------------- ausências */

function Absences({ data, today, year, setYear, reload }: { data: HrOverview; today: string; year: number; setYear(y: number): void; reload(): Promise<void> }) {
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
