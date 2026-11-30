import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Chip,
  Drawer,
  Group,
  Loader,
  MultiSelect,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Textarea,
  Timeline,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPlayerPause, IconPlayerPlay, IconPlus, IconRefresh, IconSend, IconTrash, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  FLOW_LEAD_STATES,
  FLOW_LIMITS,
  FLOW_PLACEHOLDERS,
  FLOW_RESULT_TAGS,
  flowContactTag,
  FLOW_STATUS,
  FLOW_WA_LABELS,
  formatPhone,
  renderFlowText,
  type FlowAudience,
  type FlowFinishAction,
  type FlowChannel,
  type FlowDefinition,
  type FlowInput,
  type FlowLead,
  type FlowLeadState,
  type FlowSources,
  type FlowStep,
} from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { channelIcon } from './FlowHomePage';

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const EXAMPLE = { name: 'Maria Souza', company: 'Clínica Bem Estar' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

/** Um fluxo do Flow (#/o/:orgKey/flow/:flowId): jornada, ritmo e público. `?pessoa=<id>` abre a pessoa. */
export function FlowPage() {
  return (
    <AppGate app="flow">
      <FlowArea />
    </AppGate>
  );
}

const inputOf = (f: FlowDefinition): FlowInput => ({ id: f.id, name: f.name, channelId: f.channelId, steps: f.stepsList, schedule: f.schedule, notify: f.notify, crm: f.crm });

function FlowArea() {
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const { flowId = '' } = useParams();
  const [flow, setFlow] = useState<FlowDefinition | null>(null);
  const [draft, setDraft] = useState<FlowInput | null>(null);
  const [channels, setChannels] = useState<FlowChannel[]>([]);
  const [people, setPeople] = useState<{ email: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>('journey');

  const flowRef = useRef<FlowDefinition | null>(null);
  flowRef.current = flow;
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const load = useCallback(async () => {
    try {
      const [f, home] = await Promise.all([api.getFlow(token, flowId), api.getFlowHome(token, org.id)]);
      // Edição ainda não salva fica (atualizar só traz os números e o estado).
      setDraft((prev) => (prev && flowRef.current && JSON.stringify(inputOf(flowRef.current)) !== JSON.stringify(prev) ? prev : inputOf(f)));
      setFlow(f);
      setChannels(home.channels);
      setPeople(home.people);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [token, flowId, org.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };
  // Rodando: atualiza sozinho a cada 30 s com a aba visível (as mensagens saem aos poucos).
  const isRunning = flow?.status === 'RUNNING';
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    return () => window.clearInterval(id);
  }, [isRunning, load]);

  const dirty = useMemo(() => !!flow && !!draft && JSON.stringify(inputOf(flow)) !== JSON.stringify(draft), [flow, draft]);
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    run('save', async () => {
      const f = await api.saveFlow(token, org.id, draft!);
      setFlow(f);
      setDraft(inputOf(f));
    });
  const setStatus = (status: 'RUNNING' | 'PAUSED') =>
    run(status, async () => {
      if (dirty) {
        const saved = await api.saveFlow(token, org.id, draft!);
        setDraft(inputOf(saved));
      }
      setFlow(await api.setFlowStatus(token, flowId, status));
    });

  if (!flow || !draft)
    return (
      <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}/flow`, label: 'Flow' }} icon={<AppIcon app="flow" size={28} />} title="Fluxo" />}>
        {error ? <Alert color="red">{error}</Alert> : <Center py="xl"><Loader /></Center>}
      </GridPage>
    );

  const channel = channels.find((c) => c.id === draft.channelId) ?? null;
  const email = channel?.kind === 'EMAIL';
  const running = flow.status === 'RUNNING';

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}/flow`, label: 'Flow' }} icon={<AppIcon app="flow" size={28} />} title={flow.name} />}>
      <Stack gap="md">
        <Group justify="space-between" gap="sm">
          <Group gap="xs">
            <Badge size="lg" color={FLOW_STATUS[flow.status].color} variant="light">
              {FLOW_STATUS[flow.status].label}
            </Badge>
            <Group gap={4} c="dimmed">
              {channelIcon(channel?.kind ?? null, 16)}
              <Text size="sm">{channel?.name ?? 'sem canal'}</Text>
            </Group>
            <Tooltip label={running ? 'Atualizar (rodando: atualiza sozinho a cada 30 s)' : 'Atualizar'}>
              <ActionIcon variant="subtle" className="touch-target" aria-label="Atualizar" loading={refreshing} onClick={() => void refresh()}>
                <IconRefresh size={18} />
              </ActionIcon>
            </Tooltip>
          </Group>
          {flow.canEdit && (
            <Group gap="xs">
              {dirty && (
                <Button variant="light" loading={busy === 'save'} onClick={() => void save()}>
                  Salvar
                </Button>
              )}
              {running ? (
                <Button color="yellow" leftSection={<IconPlayerPause size={18} />} loading={busy === 'PAUSED'} onClick={() => void setStatus('PAUSED')}>
                  Pausar
                </Button>
              ) : (
                <Button color="green" leftSection={<IconPlayerPlay size={18} />} loading={busy === 'RUNNING'} onClick={() => void setStatus('RUNNING')}>
                  {flow.status === 'DRAFT' ? 'Iniciar' : 'Continuar'}
                </Button>
              )}
              <ActionIcon
                variant="subtle"
                color="red"
                size={42}
                aria-label="Excluir fluxo"
                onClick={() =>
                  window.confirm(`Excluir o fluxo "${flow.name}" e a lista de pessoas dele? Não tem volta.`) &&
                  void run('delete', async () => {
                    await api.deleteFlow(token, flowId);
                    navigate(`/o/${org.key}/flow`);
                  })
                }
              >
                <IconTrash size={18} />
              </ActionIcon>
            </Group>
          )}
        </Group>
        {flow.notice && (
          <Alert color="orange" variant="light">
            {flow.notice}
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        <SimpleGrid cols={{ base: 3, sm: 6 }} spacing="xs">
          {(['QUEUED', 'ACTIVE', 'REPLIED', 'FINISHED', 'OPTED_OUT', 'FAILED'] as const).map((s) => (
            <Paper key={s} withBorder radius="sm" p="xs">
              <Text fw={700} size="lg">
                {flow.stats[s]}
              </Text>
              <Text size="xs" c="dimmed">
                {FLOW_LEAD_STATES[s].label}
              </Text>
            </Paper>
          ))}
        </SimpleGrid>
        <Tabs value={tab} onChange={setTab} keepMounted={false}>
          <Tabs.List mb="md">
            <Tabs.Tab value="journey">Jornada</Tabs.Tab>
            <Tabs.Tab value="schedule">Ritmo</Tabs.Tab>
            <Tabs.Tab value="crm">CRM e Contatos</Tabs.Tab>
            <Tabs.Tab value="people">Público</Tabs.Tab>
          </Tabs.List>
          <fieldset disabled={!flow.canEdit} className={flow.canEdit ? undefined : 'read-only-set'} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <Tabs.Panel value="journey">
              <Journey steps={draft.steps} email={email} onChange={(steps) => setDraft({ ...draft, steps })} finishAfterDays={draft.schedule.finishAfterDays} />
            </Tabs.Panel>
            <Tabs.Panel value="schedule">
              <Schedule draft={draft} channels={channels} people={people} onChange={setDraft} flowId={flowId} dirty={dirty} />
            </Tabs.Panel>
            <Tabs.Panel value="crm">
              <CrmSettings draft={draft} onChange={setDraft} />
            </Tabs.Panel>
          </fieldset>
          <Tabs.Panel value="people">
            <People flow={flow} email={email} onChange={load} refreshKey={refreshKey} />
          </Tabs.Panel>
        </Tabs>
        {flow.canEdit && dirty && tab !== 'people' && (
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDraft(inputOf(flow))}>
              Descartar
            </Button>
            <Button loading={busy === 'save'} onClick={() => void save()}>
              Salvar alterações
            </Button>
          </Group>
        )}
      </Stack>
    </GridPage>
  );
}

function Journey({ steps, email, finishAfterDays, onChange }: { steps: FlowStep[]; email: boolean; finishAfterDays: number; onChange(s: FlowStep[]): void }) {
  const setStep = (i: number, patch: Partial<FlowStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  let day = 0;
  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        A 1ª mensagem sai quando a pessoa entra na vez dela; cada follow-up, alguns dias depois do anterior se ela não respondeu. Respondeu, sai da jornada na hora. Use{' '}
        {FLOW_PLACEHOLDERS.map((p) => p.key).join(', ')} e opções como {'{Oi|Olá}'} (uma sorteada por envio). Variações do texto também são sorteadas: ajudam a não parecer
        robô.
      </Text>
      {email && (
        <Text size="sm" c="dimmed">
          No e-mail: <b>**negrito**</b>, <b>[texto](https://link)</b> para link e <b>[botão: Texto](https://link)</b> numa linha sozinha para um
          botão. O visual (simples ou com logo e cor da marca) é configurado no canal, em Canais.
        </Text>
      )}
      {steps.map((step, i) => {
        day += i ? step.waitDays : 0;
        return (
          <Card key={step.id || i} withBorder radius="sm" padding="md">
            <Group justify="space-between" mb="xs" wrap="nowrap">
              <Text fw={700}>{i === 0 ? '1ª mensagem' : `Follow-up ${i}`}</Text>
              <Group gap="xs" wrap="nowrap">
                {i > 0 && (
                  <NumberInput
                    aria-label="Dias depois"
                    min={1}
                    max={FLOW_LIMITS.maxWaitDays}
                    w={90}
                    value={step.waitDays}
                    onChange={(v) => setStep(i, { waitDays: Number(v) || 1 })}
                    suffix={step.waitDays === 1 ? ' dia' : ' dias'}
                  />
                )}
                {steps.length > 1 && (
                  <ActionIcon variant="subtle" color="red" aria-label="Tirar mensagem" className="touch-target" onClick={() => onChange(steps.filter((_, j) => j !== i))}>
                    <IconTrash size={16} />
                  </ActionIcon>
                )}
              </Group>
            </Group>
            <Text size="xs" c="dimmed" mb="xs">
              {i === 0 ? 'Dia 0' : `Dia ${day} (${step.waitDays} ${step.waitDays === 1 ? 'dia' : 'dias'} depois da anterior, sem resposta)`}
            </Text>
            {email && <TextInput label="Assunto" placeholder={i ? 'Vazio = o mesmo do 1º e-mail' : ''} value={step.subject} onChange={(e) => setStep(i, { subject: e.currentTarget.value })} maxLength={FLOW_LIMITS.subject} mb="xs" />}
            <Stack gap="xs">
              {step.variants.map((v, k) => (
                <div key={k}>
                  <Textarea
                    label={step.variants.length > 1 ? `Variação ${k + 1}` : 'Texto'}
                    autosize
                    minRows={2}
                    maxRows={10}
                    value={v}
                    maxLength={FLOW_LIMITS.text}
                    onChange={(e) => setStep(i, { variants: step.variants.map((x, y) => (y === k ? e.currentTarget.value : x)) })}
                    rightSection={
                      step.variants.length > 1 ? (
                        <ActionIcon variant="subtle" size="sm" aria-label="Tirar variação" onClick={() => setStep(i, { variants: step.variants.filter((_, y) => y !== k) })}>
                          <IconX size={14} />
                        </ActionIcon>
                      ) : null
                    }
                  />
                  {v.trim() && (
                    <Text size="xs" c="dimmed" mt={4} style={{ whiteSpace: 'pre-wrap' }}>
                      Prévia: {renderFlowText(v, EXAMPLE)}
                    </Text>
                  )}
                </div>
              ))}
              {step.variants.length < FLOW_LIMITS.variants && (
                <Button size="compact-sm" variant="subtle" w="fit-content" leftSection={<IconPlus size={14} />} onClick={() => setStep(i, { variants: [...step.variants, ''] })}>
                  Variação do texto
                </Button>
              )}
            </Stack>
          </Card>
        );
      })}
      {steps.length < FLOW_LIMITS.steps && (
        <Button variant="light" w="fit-content" leftSection={<IconPlus size={18} />} onClick={() => onChange([...steps, { id: crypto.randomUUID(), waitDays: 3, variants: [''], subject: '' }])}>
          Adicionar follow-up
        </Button>
      )}
      <Text size="sm" c="dimmed">
        Encerramento: {finishAfterDays} {finishAfterDays === 1 ? 'dia' : 'dias'} depois da última mensagem sem resposta, a pessoa sai como “Sem resposta” (ajuste em Ritmo). Para
        uma mensagem de despedida, deixe-a como o último follow-up.
      </Text>
    </Stack>
  );
}

function Schedule({
  draft,
  channels,
  people,
  onChange,
  flowId,
  dirty,
}: {
  draft: FlowInput;
  channels: FlowChannel[];
  people: { email: string; name: string }[];
  onChange(d: FlowInput): void;
  flowId: string;
  dirty: boolean;
}) {
  const { token } = useSession();
  const s = draft.schedule;
  const set = (patch: Partial<FlowInput['schedule']>) => onChange({ ...draft, schedule: { ...s, ...patch } });
  const [testTo, setTestTo] = useState('');
  const [testState, setTestState] = useState<{ busy: boolean; message: string | null; ok: boolean }>({ busy: false, message: null, ok: false });
  const email = channels.find((c) => c.id === draft.channelId)?.kind === 'EMAIL';
  const perDayMinutes = (s.endHour - s.startHour) * 60;
  const hours = Array.from({ length: 25 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }));
  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        <TextInput label="Nome do fluxo" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.currentTarget.value })} />
        <Select label="Canal" data={channels.map((c) => ({ value: c.id, label: c.name }))} value={draft.channelId} onChange={(v) => v && onChange({ ...draft, channelId: v })} allowDeselect={false} />
        <NumberInput label="Pessoas novas por dia" description="1ª mensagem. Follow-ups não contam." min={1} max={FLOW_LIMITS.maxNewPerDay} value={s.newPerDay} onChange={(v) => set({ newPerDay: Number(v) || 1 })} />
        <NumberInput label="Intervalo entre envios (minutos)" description="Varia ±20% sozinho, para não parecer robô." min={1} max={240} value={s.intervalMinutes} onChange={(v) => set({ intervalMinutes: Number(v) || 1 })} />
        <Select label="Começa às" data={hours.slice(0, 24)} value={String(s.startHour)} onChange={(v) => v && set({ startHour: Number(v) })} allowDeselect={false} description="Horário de Brasília." />
        <Select label="Para às" data={hours.slice(1)} value={String(s.endHour)} onChange={(v) => v && set({ endHour: Number(v) })} allowDeselect={false} />
        <NumberInput
          label="Encerrar sem resposta depois de (dias)"
          description="Contados da última mensagem da jornada."
          min={0}
          max={30}
          value={s.finishAfterDays}
          onChange={(v) => set({ finishAfterDays: Number(v) || 0 })}
        />
        <MultiSelect
          label="Avisar no Zunogrid quando alguém responder"
          description="Pessoas da org que recebem o aviso no sino e por push (celular/computador), com a resposta. Quem criou o fluxo sempre recebe."
          data={people.map((p) => ({ value: p.email, label: p.name }))}
          value={draft.notify}
          onChange={(notify) => onChange({ ...draft, notify })}
          searchable
          maxValues={FLOW_LIMITS.notify}
        />
      </SimpleGrid>
      <div>
        <Text size="sm" fw={500} mb={6}>
          Dias de envio
        </Text>
        <Chip.Group multiple value={s.days.map(String)} onChange={(v) => set({ days: v.map(Number).sort() })}>
          <Group gap={6}>
            {DAYS.map((d, i) => (
              <Chip key={i} value={String(i)}>
                {d}
              </Chip>
            ))}
          </Group>
        </Chip.Group>
      </div>
      {!email && (
        <Card withBorder radius="sm" padding="md">
          <Text fw={600} mb={4}>
            Parecer gente
          </Text>
          <Text size="sm" c="dimmed" mb="sm">
            Antes de cada mensagem aparece “digitando…” pelo tempo que alguém levaria para escrever o texto (de 4 a 15 s).
          </Text>
          <Stack gap="sm">
            <Switch
              checked={s.saveToPhone}
              onChange={(e) => set({ saveToPhone: e.currentTarget.checked })}
              label="Salvar o contato na agenda antes da 1ª mensagem"
              description="Como “Maria · Clínica Bem Estar”. Fica na agenda do celular do número."
            />
            <Switch
              checked={s.waLabels}
              onChange={(e) => set({ waLabels: e.currentTarget.checked })}
              label={`Etiquetas do WhatsApp Business: “${FLOW_WA_LABELS.sent}” ao enviar e “${FLOW_WA_LABELS.replied}” quando responder`}
              description="Criadas no número se não existirem. Em WhatsApp comum (sem etiquetas), o envio segue sem elas."
            />
            <Switch
              checked={s.humanRoutine}
              onChange={(e) => set({ humanRoutine: e.currentTarget.checked })}
              label="Rotina de gente"
              description="Cada dia começa até 45 min depois e para até 30 min antes do horário, pausa 1h–1h30 para o almoço (perto do meio-dia) e, de vez em quando, espera 2 a 3 vezes o intervalo. A mesma rotina vale para todos os fluxos do número."
            />
          </Stack>
        </Card>
      )}
      <Alert variant="light" color={s.intervalMinutes * s.newPerDay > perDayMinutes ? 'orange' : 'blue'}>
        {s.newPerDay} {s.newPerDay === 1 ? 'pessoa nova' : 'pessoas novas'} por dia, uma mensagem a cada ~{s.intervalMinutes} min, das {s.startHour}h às {s.endHour}h ({DAYS.filter((_, i) => s.days.includes(i)).join(', ') || 'nenhum dia'}).
        {s.intervalMinutes * s.newPerDay > perDayMinutes && ' Com esse intervalo não cabe todo mundo no horário: as que sobrarem ficam para o dia seguinte.'}
        {!email && ' No WhatsApp não oficial, comece devagar (10–20 por dia) e aumente aos poucos: muito volume num número novo pode levar a bloqueio.'}
      </Alert>
      <Card withBorder radius="sm" padding="md">
        <Text fw={600} mb={4}>
          Testar
        </Text>
        <Text size="sm" c="dimmed" mb="sm">
          Manda a 1ª mensagem (com o seu nome nos campos) para {email ? 'um e-mail' : 'um número'} seu, sem mexer no fluxo.
          {dirty && ' Salve antes para testar o texto novo.'}
        </Text>
        <Group gap="xs" align="flex-end">
          <TextInput style={{ flex: 1, minWidth: 180 }} placeholder={email ? 'voce@empresa.com' : '(11) 99999-9999'} value={testTo} onChange={(e) => setTestTo(e.currentTarget.value)} aria-label="Enviar teste para" />
          <Button
            leftSection={<IconSend size={16} />}
            loading={testState.busy}
            disabled={!testTo.trim()}
            onClick={async () => {
              setTestState({ busy: true, message: null, ok: false });
              try {
                await api.sendFlowTest(token, flowId, testTo);
                setTestState({ busy: false, message: 'Enviado. Confira aí.', ok: true });
              } catch (e) {
                setTestState({ busy: false, message: errorMessage(e), ok: false });
              }
            }}
          >
            Enviar teste
          </Button>
        </Group>
        {testState.message && (
          <Text size="sm" c={testState.ok ? 'green' : 'red'} mt={6}>
            {testState.message}
          </Text>
        )}
      </Card>
    </Stack>
  );
}

function CrmSettings({ draft, onChange }: { draft: FlowInput; onChange(d: FlowInput): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [sources, setSources] = useState<FlowSources | null>(null);
  useEffect(() => {
    api.getFlowSources(token, org.id).then(setSources, () => setSources({ contactTags: null, crmStages: null, crmTags: null }));
  }, [token, org.id]);
  const set = (patch: Partial<FlowInput['crm']>) => onChange({ ...draft, crm: { ...draft.crm, ...patch } });
  if (!sources) return <Loader />;
  const hasContacts = !!sources.contactTags;
  const hasCrm = !!sources.crmStages;
  const openStages = (sources.crmStages ?? []).filter((s) => s.kind !== 'WON' && s.kind !== 'LOST');
  return (
    <Stack gap="md">
      <Card withBorder radius="sm" padding="md">
        <Text fw={700} mb={4}>
          Contatos
        </Text>
        {hasContacts ? (
          <Stack gap="xs">
            <Switch
              label="Salvar as pessoas nos Contatos"
              description={`Ao entrar no fluxo, cada pessoa é ligada ao contato com o mesmo telefone/e-mail (ou vira contato novo, com a empresa) e ganha o marcador “${flowContactTag(draft.name)}”.`}
              checked={draft.crm.saveContacts}
              onChange={(e) => set({ saveContacts: e.currentTarget.checked })}
            />
            <Text size="sm" c="dimmed">
              No resultado, o contato ganha também “{FLOW_RESULT_TAGS.replied}”, “{FLOW_RESULT_TAGS.noReply}” ou “{FLOW_RESULT_TAGS.optOut}”, para filtrar nos Contatos e usar como
              público de outros fluxos.
            </Text>
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            Instale o app Contatos para guardar as pessoas do fluxo como contatos.
          </Text>
        )}
      </Card>
      <Card withBorder radius="sm" padding="md">
        <Text fw={700} mb={4}>
          CRM
        </Text>
        {hasCrm ? (
          <Stack gap="sm">
            <Select
              label="Quando alguém responder"
              description="Quem não tem oportunidade ganha uma nessa etapa (ligada ao contato, com quem criou o fluxo de responsável e origem “Flow”). Quem já tem (veio do CRM) anda para ela. A resposta entra como nota."
              data={[{ value: '', label: 'Não mexer no CRM (só a nota, se já tiver oportunidade)' }, ...openStages.map((s) => ({ value: s.id, label: `Criar/mover para: ${s.name}` }))]}
              value={draft.crm.replyStageId ?? ''}
              onChange={(v) => set({ replyStageId: v || null })}
              allowDeselect={false}
            />
            <Select
              label="Sem resposta no fim da jornada"
              description="Vale para quem tem oportunidade (veio do CRM). Adormecidos: ninguém disse não, dá para tentar de novo mais tarde, fora do total do funil. Perdida: motivo “Sem resposta na prospecção”."
              data={[
                { value: 'SLEEPING', label: 'Mover a oportunidade para Adormecidos' },
                { value: 'LOST', label: 'Marcar a oportunidade como perdida' },
                { value: 'NONE', label: 'Deixar a oportunidade onde está' },
              ]}
              value={draft.crm.finishAction}
              onChange={(v) => set({ finishAction: (v as FlowFinishAction) ?? 'SLEEPING' })}
              allowDeselect={false}
            />
            {draft.crm.replyStageId && !hasContacts && (
              <Text size="xs" c="orange">
                Sem o app Contatos, a oportunidade nasce sem contato ligado.
              </Text>
            )}
          </Stack>
        ) : (
          <Text size="sm" c="dimmed">
            Instale o app CRM para criar oportunidades quando as pessoas responderem.
          </Text>
        )}
      </Card>
    </Stack>
  );
}

function People({ flow, email, onChange, refreshKey }: { flow: FlowDefinition; email: boolean; onChange(): Promise<void>; refreshKey: number }) {
  const { token } = useSession();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<FlowLeadState | 'ALL'>('ALL');
  const [leads, setLeads] = useState<FlowLead[] | null>(null);
  const [open, setOpen] = useState<FlowLead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      api.listFlowLeads(token, flow.id, state === 'ALL' ? null : state).then(
        (list) => {
          setLeads(list);
          const wanted = params.get('pessoa');
          if (wanted) setOpen(list.find((l) => l.id === wanted) ?? null);
        },
        (e) => setError(errorMessage(e)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token, flow.id, state],
  );
  // Recarrega quando o fluxo muda (iniciar, pausar, gente nova): os números do topo mudam junto.
  // `refreshKey`: o botão Atualizar (e o automático) também trazem a lista de novo.
  const changed = `${flow.status}.${JSON.stringify(flow.stats)}.${refreshKey}`;
  useEffect(() => {
    void load();
  }, [load, changed]);
  const closeLead = () => {
    setOpen(null);
    if (params.get('pessoa')) setParams({}, { replace: true });
  };

  return (
    <Stack gap="md">
      {flow.canEdit && <Importer flowId={flow.id} email={email} onDone={async () => (await onChange(), await load())} />}
      <Group justify="space-between" gap="xs">
        <Text fw={700}>Pessoas</Text>
        <Select
          w={220}
          aria-label="Filtrar por situação"
          value={state}
          onChange={(v) => setState((v ?? 'ALL') as FlowLeadState | 'ALL')}
          allowDeselect={false}
          data={[{ value: 'ALL', label: 'Todas' }, ...(Object.keys(FLOW_LEAD_STATES) as FlowLeadState[]).map((s) => ({ value: s, label: `${FLOW_LEAD_STATES[s].label} (${flow.stats[s]})` }))]}
        />
      </Group>
      {error && <Alert color="red">{error}</Alert>}
      {!leads ? (
        <Loader />
      ) : !leads.length ? (
        <Text c="dimmed" ta="center" py="lg">
          Ninguém aqui.
        </Text>
      ) : (
        <Stack gap={6}>
          {leads.map((l) => (
            <UnstyledButton key={l.id} onClick={() => setOpen(l)}>
              <Paper withBorder radius="sm" p="sm">
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <div style={{ minWidth: 0 }}>
                    <Text fw={600} truncate>
                      {l.name || (email ? l.email : formatPhone(l.phone))}
                    </Text>
                    <Text size="xs" c="dimmed" truncate>
                      {[email ? l.email : formatPhone(l.phone), l.company].filter(Boolean).join(' · ')}
                      {l.sent ? ` · ${l.sent} enviada${l.sent > 1 ? 's' : ''}` : ''}
                      {l.state === 'ACTIVE' && l.nextAt ? ` · próxima ${when(l.nextAt)}` : ''}
                    </Text>
                    {l.reply && (
                      <Text size="sm" mt={2} lineClamp={2}>
                        💬 {l.reply}
                      </Text>
                    )}
                    {l.error && (
                      <Text size="xs" c="red">
                        {l.error}
                      </Text>
                    )}
                  </div>
                  <Badge color={FLOW_LEAD_STATES[l.state].color} variant="light" style={{ flex: 'none' }}>
                    {FLOW_LEAD_STATES[l.state].label}
                  </Badge>
                </Group>
              </Paper>
            </UnstyledButton>
          ))}
        </Stack>
      )}
      {open && <LeadDrawer lead={open} email={email} canEdit={flow.canEdit} onClose={closeLead} onRemoved={async () => (closeLead(), await onChange(), await load())} />}
    </Stack>
  );
}

function LeadDrawer({ lead, email, canEdit, onClose, onRemoved }: { lead: FlowLead; email: boolean; canEdit: boolean; onClose(): void; onRemoved(): Promise<void> }) {
  const { token } = useSession();
  const isMobile = useMediaQuery('(max-width: 48em)');
  const [busy, setBusy] = useState(false);
  const contact = email ? lead.email : formatPhone(lead.phone);
  return (
    <Drawer opened onClose={onClose} position="right" size={isMobile ? '100%' : 'md'} title={lead.name || contact} radius={0}>
      <Stack gap="md">
        <Group gap="xs">
          <Badge color={FLOW_LEAD_STATES[lead.state].color} variant="light">
            {FLOW_LEAD_STATES[lead.state].label}
          </Badge>
          <Text size="sm" c="dimmed">
            {lead.source === 'CRM' ? 'Veio do CRM' : lead.source === 'CONTACT' ? 'Veio dos Contatos' : 'Lista colada'}
          </Text>
        </Group>
        <div>
          <Text size="sm">{contact}</Text>
          {lead.company && (
            <Text size="sm" c="dimmed">
              {lead.company}
            </Text>
          )}
          {!email && (
            <Button component="a" href={`https://wa.me/${lead.phone}`} target="_blank" rel="noopener noreferrer" variant="light" color="green" size="sm" mt="xs">
              Abrir no WhatsApp
            </Button>
          )}
        </div>
        {lead.history.length ? (
          <Timeline bulletSize={14} lineWidth={2}>
            {lead.history.map((h, i) => (
              <Timeline.Item key={i} color={h.kind === 'REPLY' ? 'green' : h.kind === 'ERROR' ? 'red' : h.kind === 'SENT' ? 'brand' : 'gray'} title={h.kind === 'REPLY' ? 'Respondeu' : h.kind === 'SENT' ? 'Enviada' : h.kind === 'ERROR' ? 'Erro' : 'Aviso'}>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {h.text}
                </Text>
                <Text size="xs" c="dimmed">
                  {when(h.at)}
                </Text>
              </Timeline.Item>
            ))}
          </Timeline>
        ) : (
          <Text size="sm" c="dimmed">
            Nada enviado ainda.
          </Text>
        )}
        {lead.state === 'ACTIVE' && lead.nextAt && (
          <Text size="sm" c="dimmed">
            Próximo passo: {when(lead.nextAt)} (no horário de envio do fluxo).
          </Text>
        )}
        {canEdit && ['QUEUED', 'ACTIVE'].includes(lead.state) && (
          <Button
            variant="subtle"
            color="red"
            w="fit-content"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.removeFlowLead(token, lead.id);
                await onRemoved();
              } finally {
                setBusy(false);
              }
            }}
          >
            Tirar do fluxo
          </Button>
        )}
      </Stack>
    </Drawer>
  );
}

function Importer({ flowId, email, onDone }: { flowId: string; email: boolean; onDone(): Promise<void> }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [kind, setKind] = useState<FlowAudience['kind']>('LIST');
  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [stages, setStages] = useState<string[]>([]);
  const [dealTags, setDealTags] = useState<string[]>([]);
  const [sources, setSources] = useState<FlowSources | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    api.getFlowSources(token, org.id).then(setSources, () => setSources({ contactTags: null, crmStages: null, crmTags: null }));
  }, [token, org.id]);

  const add = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const audience: FlowAudience = kind === 'LIST' ? { kind, text } : kind === 'CONTACT' ? { kind, tagIds: tags } : { kind, stageIds: stages, tagIds: dealTags };
      const r = await api.addFlowLeads(token, flowId, audience);
      const parts = [`${r.added} ${r.added === 1 ? 'pessoa entrou' : 'pessoas entraram'} na fila`];
      if (r.duplicated) parts.push(`${r.duplicated} já estava${r.duplicated > 1 ? 'm' : ''} no fluxo`);
      if (r.invalid) parts.push(`${r.invalid} sem ${email ? 'e-mail' : 'telefone'} válido`);
      if (r.blocked) parts.push(`${r.blocked} no “Não contatar”`);
      setMessage({ text: `${parts.join(' · ')}.`, ok: true });
      if (kind === 'LIST') setText('');
      await onDone();
    } catch (e) {
      setMessage({ text: errorMessage(e), ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card withBorder radius="sm" padding="md">
      <Text fw={700} mb="xs">
        Adicionar pessoas
      </Text>
      <SegmentedControl
        fullWidth
        mb="sm"
        value={kind}
        onChange={(v) => setKind(v as FlowAudience['kind'])}
        data={[
          { value: 'LIST', label: 'Colar lista' },
          { value: 'CONTACT', label: 'Contatos', disabled: !sources?.contactTags },
          { value: 'CRM', label: 'CRM', disabled: !sources?.crmStages },
        ]}
      />
      {sources && (!sources.contactTags || !sources.crmStages) && (
        <Text size="xs" c="dimmed" mb="xs">
          {[!sources.contactTags && 'Contatos', !sources.crmStages && 'CRM'].filter(Boolean).join(' e ')}: instale o app na loja (ou peça acesso a ele) para puxar o público de lá.
        </Text>
      )}
      {kind === 'LIST' && (
        <Textarea
          label="Uma pessoa por linha"
          description={email ? 'Nome; e-mail; empresa (separados por ; , ou tab — dá para colar da planilha).' : 'Nome; telefone; empresa (separados por ; , ou tab — dá para colar da planilha). Sem DDI, vale +55.'}
          placeholder={email ? 'Maria Souza; maria@clinica.com; Clínica Bem Estar' : 'Maria Souza; (11) 99999-9999; Clínica Bem Estar'}
          autosize
          minRows={4}
          maxRows={12}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
        />
      )}
      {kind === 'CONTACT' && (
        <MultiSelect
          label="Contatos com os marcadores"
          description={sources?.contactTags?.length ? 'Entram os contatos com qualquer um dos marcadores escolhidos.' : 'Nenhum marcador ainda: crie no app Contatos (na ficha do contato).'}
          data={(sources?.contactTags ?? []).map((t) => ({ value: t.id, label: t.name }))}
          value={tags}
          onChange={setTags}
          searchable
        />
      )}
      {kind === 'CRM' && (
        <Stack gap="xs">
          <MultiSelect label="Oportunidades nas etapas" data={(sources?.crmStages ?? []).map((t) => ({ value: t.id, label: t.name }))} value={stages} onChange={setStages} searchable />
          <MultiSelect label="E/ou com os marcadores" data={(sources?.crmTags ?? []).map((t) => ({ value: t.id, label: t.name }))} value={dealTags} onChange={setDealTags} searchable />
          <Text size="xs" c="dimmed">
            Usa o contato de cada oportunidade. Quando a pessoa responde, a resposta vira nota na oportunidade.
          </Text>
        </Stack>
      )}
      <Group mt="sm" gap="sm">
        <Button loading={busy} onClick={() => void add()} disabled={kind === 'LIST' ? !text.trim() : kind === 'CONTACT' ? !tags.length : !stages.length && !dealTags.length}>
          Adicionar à fila
        </Button>
        {message && (
          <Text size="sm" c={message.ok ? 'green' : 'red'}>
            {message.text}
          </Text>
        )}
      </Group>
    </Card>
  );
}
