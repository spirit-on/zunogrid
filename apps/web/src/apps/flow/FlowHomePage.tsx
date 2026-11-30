import { ActionIcon, Alert, Badge, Button, Card, Center, Group, Loader, Menu, Modal, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconBrandWhatsapp, IconDots, IconMail, IconPlus, IconRefresh } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FLOW_DEFAULT_SCHEDULE, FLOW_STATUS, formatPhone, type FlowBlock, type FlowChannel, type FlowSummary, type ServerApi } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppGate } from '../AppGate';
import { AppIcon } from '../AppIcon';
import { ChannelModal } from './ChannelModal';

type Home = ReturnType<ServerApi['getFlowHome']>;

/** App Flow (#/o/:orgKey/flow): fluxos, canais conectados e a lista "Não contatar". */
export function FlowHomePage() {
  return (
    <AppGate app="flow">
      <FlowHome />
    </AppGate>
  );
}

export const channelIcon = (kind: FlowChannel['kind'] | null, size = 18) => (kind === 'EMAIL' ? <IconMail size={size} /> : <IconBrandWhatsapp size={size} />);

function FlowHome() {
  const { org } = useOrg();
  const { token } = useSession();
  const navigate = useNavigate();
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<string | null>('flows');
  const [channelModal, setChannelModal] = useState<FlowChannel | 'new' | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setHome(await api.getFlowHome(token, org.id));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [token, org.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="flow" size={28} />} title="Flow" />}>
      {error && (
        <Alert color="red" variant="light" mb="md">
          {error}
        </Alert>
      )}
      {!home ? (
        <Center py="xl">
          <Loader />
        </Center>
      ) : (
        <Tabs value={tab} onChange={setTab} keepMounted={false}>
          <Tabs.List mb="md">
            <Tabs.Tab value="flows">Fluxos</Tabs.Tab>
            <Tabs.Tab value="channels">Canais</Tabs.Tab>
            <Tabs.Tab value="blocks">Não contatar</Tabs.Tab>
            <ActionIcon variant="subtle" className="touch-target" ml="auto" style={{ alignSelf: 'center' }} aria-label="Atualizar" title="Atualizar" loading={refreshing} onClick={() => void refresh()}>
              <IconRefresh size={18} />
            </ActionIcon>
          </Tabs.List>
          <Tabs.Panel value="flows">
            <Stack gap="md">
              {home.channels.length === 0 && (
                <Alert variant="light" color="blue" title="Comece conectando um canal">
                  {home.canManageChannels ? (
                    <>
                      O Flow manda as mensagens por um canal: o seu WhatsApp (pela uazapi) ou e-mail.{' '}
                      <Button size="compact-sm" variant="light" onClick={() => setTab('channels')}>
                        Conectar canal
                      </Button>
                    </>
                  ) : (
                    'Peça ao Administrador do Flow para conectar o WhatsApp ou o e-mail.'
                  )}
                </Alert>
              )}
              {home.canCreate && home.channels.length > 0 && (
                <Group>
                  <Button leftSection={<IconPlus size={18} />} onClick={() => setCreating(true)}>
                    Novo fluxo
                  </Button>
                </Group>
              )}
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }}>
                {home.flows.map((f) => (
                  <FlowCard key={f.id} flow={f} to={`/o/${org.key}/flow/${f.id}`} />
                ))}
              </SimpleGrid>
              {!home.flows.length && home.channels.length > 0 && (
                <Text c="dimmed" ta="center" py="xl">
                  Nenhum fluxo ainda. Crie o primeiro: público, jornada de mensagens e o ritmo de envio.
                </Text>
              )}
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="channels">
            <Channels home={home} onEdit={setChannelModal} onChange={load} />
          </Tabs.Panel>
          <Tabs.Panel value="blocks">
            <Blocks canRemove={home.canManageChannels} />
          </Tabs.Panel>
        </Tabs>
      )}
      {channelModal && (
        <ChannelModal
          channel={channelModal === 'new' ? null : channelModal}
          onClose={() => setChannelModal(null)}
          onSaved={() => {
            setChannelModal(null);
            void load();
          }}
        />
      )}
      {creating && home && <NewFlowModal channels={home.channels} onClose={() => setCreating(false)} onCreated={(id) => navigate(`/o/${org.key}/flow/${id}`)} />}
    </GridPage>
  );
}

function FlowCard({ flow, to }: { flow: FlowSummary; to: string }) {
  const s = flow.stats;
  const total = s.QUEUED + s.ACTIVE + s.REPLIED + s.FINISHED + s.FAILED + s.OPTED_OUT;
  const reached = s.ACTIVE + s.REPLIED + s.FINISHED + s.OPTED_OUT;
  return (
    <Card withBorder radius="sm" padding="md" component={Link} to={to} style={{ color: 'inherit' }}>
      <Group justify="space-between" wrap="nowrap" mb={6}>
        <Text fw={700} truncate>
          {flow.name}
        </Text>
        <Badge color={FLOW_STATUS[flow.status].color} variant="light" style={{ flex: 'none' }}>
          {FLOW_STATUS[flow.status].label}
        </Badge>
      </Group>
      <Group gap={6} c="dimmed" mb="sm">
        {channelIcon(flow.channelKind, 16)}
        <Text size="xs">
          {flow.channelName || 'sem canal'} · {flow.steps} {flow.steps === 1 ? 'mensagem' : 'mensagens'} · {flow.ownerName}
        </Text>
      </Group>
      <SimpleGrid cols={4} spacing={4}>
        {[
          ['Na fila', s.QUEUED],
          ['Contatados', reached],
          ['Responderam', s.REPLIED],
          ['Hoje', s.sentToday],
        ].map(([label, n]) => (
          <div key={label as string}>
            <Text fw={700}>{n}</Text>
            <Text size="10px" c="dimmed">
              {label}
            </Text>
          </div>
        ))}
      </SimpleGrid>
      {reached > 0 && (
        <Text size="xs" c="dimmed" mt={6}>
          {Math.round((s.REPLIED / reached) * 100)}% de resposta · {total} pessoas
        </Text>
      )}
      {flow.notice && (
        <Text size="xs" c="orange" mt={6}>
          {flow.notice}
        </Text>
      )}
    </Card>
  );
}

function NewFlowModal({ channels, onClose, onCreated }: { channels: FlowChannel[]; onClose(): void; onCreated(id: string): void }) {
  const { org } = useOrg();
  const { token } = useSession();
  const [name, setName] = useState('');
  const [channelId, setChannelId] = useState<string | null>(channels[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const email = channels.find((c) => c.id === channelId)?.kind === 'EMAIL';
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      // Com o CRM, quem responder já vira oportunidade na 1ª etapa em andamento (troca na aba "CRM e Contatos").
      const sources = await api.getFlowSources(token, org.id).catch(() => null);
      const replyStageId = sources?.crmStages?.find((s) => s.kind === 'OPEN')?.id ?? null;
      const flow = await api.saveFlow(token, org.id, {
        id: null,
        name,
        channelId: channelId ?? '',
        steps: [
          {
            id: '',
            waitDays: 0,
            subject: email ? 'Uma ideia para a {{empresa}}' : '',
            variants: ['Oi {{primeiro_nome}}, tudo bem? Aqui é da ' + org.name + '. Posso te mostrar em 2 minutos como ajudamos empresas como a {{empresa}}?'],
          },
          { id: '', waitDays: 2, subject: '', variants: ['{{primeiro_nome}}, conseguiu ver minha mensagem? Se fizer sentido, te mando os detalhes.'] },
          { id: '', waitDays: 4, subject: '', variants: ['Vou encerrar por aqui para não incomodar, {{primeiro_nome}}. Se quiser conversar depois, é só responder. 🙂'] },
        ],
        schedule: { ...FLOW_DEFAULT_SCHEDULE },
        notify: [],
        crm: { saveContacts: true, replyStageId, finishAction: 'SLEEPING' },
      });
      onCreated(flow.id);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Modal opened onClose={onClose} title="Novo fluxo" radius="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Stack gap="sm">
          <TextInput label="Nome" placeholder="Prospecção clínicas SP" value={name} onChange={(e) => setName(e.currentTarget.value)} required data-autofocus />
          <Select label="Canal" data={channels.map((c) => ({ value: c.id, label: c.name }))} value={channelId} onChange={setChannelId} allowDeselect={false} />
          <Text size="xs" c="dimmed">
            Já vem com uma jornada de exemplo (1ª mensagem e dois follow-ups), o ritmo de 10 pessoas novas por dia, uma a cada 2 minutos, em horário comercial, e, com o CRM,
            quem responder vira oportunidade. Ajuste tudo na próxima tela.
          </Text>
          {error && (
            <Text size="sm" c="red">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy} disabled={!name.trim() || !channelId}>
              Criar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function Channels({ home, onEdit, onChange }: { home: Home; onEdit(c: FlowChannel | 'new'): void; onChange(): Promise<void> }) {
  const { token } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      await onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const STATUS = { CONNECTED: ['Conectado', 'green'], DISCONNECTED: ['Desconectado', 'red'], UNKNOWN: ['Não conferido', 'gray'] } as const;
  return (
    <Stack gap="md">
      {home.canManageChannels && (
        <Group>
          <Button leftSection={<IconPlus size={18} />} onClick={() => onEdit('new')}>
            Conectar canal
          </Button>
        </Group>
      )}
      {error && (
        <Alert color="red" variant="light">
          {error}
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
        {home.channels.map((c) => (
          <Card key={c.id} withBorder radius="sm" padding="md">
            <Group justify="space-between" wrap="nowrap">
              <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                {channelIcon(c.kind, 22)}
                <Text fw={700} truncate>
                  {c.name}
                </Text>
              </Group>
              {home.canManageChannels && (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon variant="subtle" className="touch-target" aria-label="Ações do canal">
                      <IconDots size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item onClick={() => onEdit(c)}>Editar</Menu.Item>
                    <Menu.Item color="red" onClick={() => window.confirm(`Excluir o canal "${c.name}"?`) && void run(`del.${c.id}`, () => api.deleteFlowChannel(token, c.id))}>
                      Excluir
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>
            <Group gap={6} mt="xs">
              <Badge color={STATUS[c.status][1]} variant="light">
                {STATUS[c.status][0]}
              </Badge>
              {c.kind !== 'EMAIL' && (
                <Badge color={c.webhook ? 'green' : 'orange'} variant="outline">
                  {c.webhook ? 'Recebe respostas' : 'Webhook pendente'}
                </Badge>
              )}
            </Group>
            {c.kind !== 'EMAIL' && (
              <Text size="sm" c="dimmed" mt="xs">
                {c.phone ? formatPhone(c.phone) : 'Número não informado'}
                {c.profileName ? ` · ${c.profileName}` : ''}
                {` · hoje ${c.sentToday ?? 0} de ${c.dailyLimit ?? 25} mensagens`}
              </Text>
            )}
            {c.kind !== 'EMAIL' && (
              <Text size="xs" c="dimmed" truncate>
                {c.serverUrl} · token {c.tokenHint}
              </Text>
            )}
            {home.canManageChannels && c.kind !== 'EMAIL' && (
              <Button mt="sm" variant="light" size="sm" leftSection={<IconRefresh size={16} />} loading={busy === c.id} onClick={() => void run(c.id, () => api.checkFlowChannel(token, c.id))}>
                Conferir conexão
              </Button>
            )}
          </Card>
        ))}
      </SimpleGrid>
      {!home.channels.length && (
        <Text c="dimmed" ta="center" py="xl">
          Nenhum canal conectado.
        </Text>
      )}
    </Stack>
  );
}

function Blocks({ canRemove }: { canRemove: boolean }) {
  const { org } = useOrg();
  const { token } = useSession();
  const desktop = useMediaQuery('(min-width: 48em)');
  const [list, setList] = useState<FlowBlock[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.listFlowBlocks(token, org.id).then(setList, (e) => setError(errorMessage(e))), [token, org.id]);
  useEffect(() => {
    void load();
  }, [load]);
  const remove = async (b: FlowBlock) => {
    if (!window.confirm(`Tirar ${b.contact} do "Não contatar"? Os fluxos voltam a poder mandar mensagem.`)) return;
    try {
      await api.removeFlowBlock(token, org.id, b.id);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  if (!list) return error ? <Alert color="red">{error}</Alert> : <Loader />;
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        Quem respondeu “sair”/“parar” no WhatsApp ou se descadastrou do e-mail. Nenhum fluxo da organização manda mensagem para estes contatos.
      </Text>
      {error && <Alert color="red">{error}</Alert>}
      {!list.length ? (
        <Text c="dimmed" ta="center" py="lg">
          Ninguém na lista.
        </Text>
      ) : desktop ? (
        <Table.ScrollContainer minWidth={500}>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Contato</Table.Th>
                <Table.Th>Motivo</Table.Th>
                <Table.Th>Desde</Table.Th>
                {canRemove && <Table.Th />}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {list.map((b) => (
                <Table.Tr key={b.id}>
                  <Table.Td>{/^\d+$/.test(b.contact) ? formatPhone(b.contact) : b.contact}</Table.Td>
                  <Table.Td>{b.reason}</Table.Td>
                  <Table.Td>{new Date(b.createdAt).toLocaleDateString('pt-BR')}</Table.Td>
                  {canRemove && (
                    <Table.Td>
                      <Button size="compact-sm" variant="subtle" color="red" onClick={() => void remove(b)}>
                        Tirar
                      </Button>
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : (
        list.map((b) => (
          <Card key={b.id} withBorder radius="sm" padding="sm">
            <Text fw={600}>{/^\d+$/.test(b.contact) ? formatPhone(b.contact) : b.contact}</Text>
            <Text size="sm" c="dimmed">
              {b.reason} · {new Date(b.createdAt).toLocaleDateString('pt-BR')}
            </Text>
            {canRemove && (
              <Button size="compact-sm" variant="subtle" color="red" mt={4} w="fit-content" onClick={() => void remove(b)}>
                Tirar da lista
              </Button>
            )}
          </Card>
        ))
      )}
    </Stack>
  );
}
