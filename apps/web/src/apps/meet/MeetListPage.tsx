import { ActionIcon, Alert, Badge, Button, Card, Center, Group, Loader, Menu, Modal, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core';
import { IconCopy, IconDots, IconLink, IconLinkOff, IconPencil, IconPlus, IconTrash, IconVideo } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { MEET_LIMITS, type Meeting, type MeetingList } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { GridPage } from '../../components/GridPage';
import { HeaderTitle } from '../../components/HeaderTitle';
import { useOrg } from '../../orgs/OrgLayout';
import { AppIcon } from '../AppIcon';
import { copyText, meetingLink } from './link';
import classes from './meet.module.css';

const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/** App Reuniões (#/o/:orgKey/reunioes): salas fixas primeiro, depois as "Reunião agora" mais recentes. */
export function MeetListPage() {
  const { token } = useSession();
  const { org } = useOrg();
  const navigate = useNavigate();
  const [data, setData] = useState<MeetingList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [linkOf, setLinkOf] = useState<Meeting | null>(null);
  const [removing, setRemoving] = useState<Meeting | null>(null);

  useEffect(() => {
    api.listMeetings(token, org.id).then(setData, (err) => setError(errorMessage(err)));
  }, [token, org.id]);

  const upsert = (m: Meeting) =>
    setData((d) => (d ? { ...d, meetings: d.meetings.some((x) => x.id === m.id) ? d.meetings.map((x) => (x.id === m.id ? m : x)) : [m, ...d.meetings] } : d));

  async function startNow() {
    setStarting(true);
    try {
      const m = await api.createMeeting(token, org.id, { name: '', adhoc: true });
      navigate(`/o/${org.key}/reunioes/${m.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setStarting(false);
    }
  }

  const rooms = data?.meetings.filter((m) => !m.adhoc) ?? [];
  const adhoc = data?.meetings.filter((m) => m.adhoc) ?? [];

  return (
    <GridPage left={<HeaderTitle back={{ to: `/o/${org.key}`, label: org.name }} icon={<AppIcon app="reunioes" size={28} />} title="Reuniões" />}>
      <Stack gap="lg">
        <Group justify="space-between" gap="sm" align="flex-end">
          <div style={{ flex: '1 1 260px' }}>
            <Title order={2} size="h3">
              Salas
            </Title>
            <Text size="sm" c="dimmed">
              Chamadas de voz e vídeo da {org.name}, com fundo desfocado e link para quem é de fora.
            </Text>
          </div>
          {data?.canCreate && (
            <Group gap="sm">
              <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => setCreating(true)}>
                Nova sala
              </Button>
              <Button leftSection={<IconVideo size={18} />} loading={starting} onClick={() => void startNow()} disabled={!data.configured}>
                Reunião agora
              </Button>
            </Group>
          )}
        </Group>
        {data && !data.configured && (
          <Alert variant="light" color="yellow">
            As Reuniões ainda não estão configuradas no servidor. Fale com o administrador do Zunogrid.
          </Alert>
        )}
        {error && (
          <Alert color="red" variant="light" withCloseButton onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {data === null ? (
          !error && (
            <Center py="xl">
              <Loader />
            </Center>
          )
        ) : data.meetings.length === 0 ? (
          <Stack align="center" gap="xs" py="xl">
            <AppIcon app="reunioes" size={72} />
            <Text fw={600}>Nenhuma sala ainda</Text>
            <Text size="sm" c="dimmed" ta="center" maw={380}>
              {data.canCreate ? 'Crie uma sala fixa para as reuniões de sempre ou comece uma reunião agora.' : 'Quando alguém criar uma sala, ela aparece aqui.'}
            </Text>
          </Stack>
        ) : (
          <>
            {[
              { title: 'Salas fixas', list: rooms },
              { title: 'Reuniões avulsas', list: adhoc },
            ]
              .filter((g) => g.list.length)
              .map((group) => (
                <Stack key={group.title} gap="sm">
                  {rooms.length > 0 && adhoc.length > 0 && (
                    <Text fw={600} size="sm" c="dimmed">
                      {group.title}
                    </Text>
                  )}
                  <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 4 }}>
                    {group.list.map((m) => (
                      <RoomCard
                        key={m.id}
                        meeting={m}
                        live={data.live[m.id] ?? 0}
                        onOpen={() => navigate(`/o/${org.key}/reunioes/${m.id}`)}
                        onEdit={() => setEditing(m)}
                        onLink={() => setLinkOf(m)}
                        onDelete={() => setRemoving(m)}
                      />
                    ))}
                  </SimpleGrid>
                </Stack>
              ))}
          </>
        )}
      </Stack>

      <NameModal
        opened={creating || !!editing}
        initial={editing?.name ?? ''}
        title={editing ? 'Renomear sala' : 'Nova sala'}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSave={async (name) => {
          const m = editing ? await api.updateMeeting(token, editing.id, { name }) : await api.createMeeting(token, org.id, { name, adhoc: false });
          upsert(m);
        }}
      />
      {linkOf && <GuestLinkModal meeting={linkOf} onClose={() => setLinkOf(null)} onChange={(m) => (upsert(m), setLinkOf(m))} />}
      <Modal opened={!!removing} onClose={() => setRemoving(null)} title="Excluir sala" radius="sm" centered>
        <Stack>
          <Text>
            Excluir <b>{removing?.name}</b>? O link de convidados deixa de valer. Quem estiver na chamada agora continua até sair.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRemoving(null)}>
              Cancelar
            </Button>
            <Button
              color="red"
              onClick={async () => {
                const m = removing!;
                setRemoving(null);
                try {
                  await api.deleteMeeting(token, m.id);
                  setData((d) => (d ? { ...d, meetings: d.meetings.filter((x) => x.id !== m.id) } : d));
                } catch (err) {
                  setError(errorMessage(err));
                }
              }}
            >
              Excluir
            </Button>
          </Group>
        </Stack>
      </Modal>
    </GridPage>
  );
}

function RoomCard({ meeting, live, onOpen, onEdit, onLink, onDelete }: { meeting: Meeting; live: number; onOpen: () => void; onEdit: () => void; onLink: () => void; onDelete: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card withBorder radius="sm" className={classes.roomCard}>
      <Stack gap={6} style={{ flex: 1 }}>
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <Text fw={600} lineClamp={2}>
            {meeting.name}
          </Text>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" className="touch-target" aria-label={`Mais opções de ${meeting.name}`}>
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {meeting.code && (
                <Menu.Item
                  leftSection={<IconCopy size={16} />}
                  onClick={async () => {
                    setCopied(await copyText(meetingLink(meeting.code!)));
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  Copiar link de convidados
                </Menu.Item>
              )}
              {meeting.canManage && (
                <>
                  <Menu.Item leftSection={meeting.code ? <IconLink size={16} /> : <IconLinkOff size={16} />} onClick={onLink}>
                    Convidados de fora…
                  </Menu.Item>
                  <Menu.Item leftSection={<IconPencil size={16} />} onClick={onEdit}>
                    Renomear
                  </Menu.Item>
                  <Menu.Item leftSection={<IconTrash size={16} />} color="red" onClick={onDelete}>
                    Excluir
                  </Menu.Item>
                </>
              )}
              {!meeting.code && !meeting.canManage && <Menu.Label>Sem opções</Menu.Label>}
            </Menu.Dropdown>
          </Menu>
        </Group>
        <Group gap={6}>
          {live > 0 && (
            <Badge color="teal" variant="light">
              {live} na chamada
            </Badge>
          )}
          {meeting.code && (
            <Badge color="brand" variant="light">
              {copied ? 'Link copiado' : 'Link de convidados'}
            </Badge>
          )}
        </Group>
        <Text size="xs" c="dimmed" style={{ marginTop: 'auto' }}>
          {meeting.adhoc ? `Usada em ${when.format(new Date(meeting.lastUsedAt))}` : `Criada por ${meeting.createdByName}`}
        </Text>
      </Stack>
      <Button mt="sm" variant={live > 0 ? 'filled' : 'light'} leftSection={<IconVideo size={18} />} onClick={onOpen}>
        Entrar
      </Button>
    </Card>
  );
}

function NameModal({ opened, initial, title, onClose, onSave }: { opened: boolean; initial: string; title: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (opened) {
      setName(initial);
      setError(null);
    }
  }, [opened, initial]);
  return (
    <Modal opened={opened} onClose={onClose} title={title} radius="sm" centered>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await onSave(name);
            onClose();
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Stack>
          <TextInput label="Nome da sala" placeholder="Ex.: Daily do time" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={MEET_LIMITS.name} data-autofocus required error={error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={busy}>
              Salvar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/** Ligar/desligar o link de convidados e a sala de espera (quem gerencia a sala). */
export function GuestLinkModal({ meeting, onClose, onChange }: { meeting: Meeting; onClose: () => void; onChange: (m: Meeting) => void }) {
  const { token } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function run(fn: () => Promise<Meeting>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const link = meeting.code ? meetingLink(meeting.code) : null;
  return (
    <Modal opened onClose={onClose} title="Convidados de fora" radius="sm" centered>
      <Stack>
        <Switch
          size="md"
          label="Link de convidados"
          description="Quem tiver o link entra só com o nome, sem conta no Zunogrid."
          checked={!!meeting.code}
          disabled={busy}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            void run(() => api.setMeetingGuests(token, meeting.id, on));
          }}
        />
        {link && (
          <>
            <TextInput label="Link" value={link} readOnly onFocus={(e) => e.currentTarget.select()} />
            <Button
              variant="light"
              leftSection={<IconCopy size={18} />}
              onClick={async () => {
                setCopied(await copyText(link));
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? 'Copiado' : 'Copiar link'}
            </Button>
            <Switch
              size="md"
              label="Sala de espera"
              description="Alguém da reunião precisa aceitar cada convidado. Desligada, quem tem o link entra direto."
              checked={meeting.waitingRoom}
              disabled={busy}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                void run(() => api.updateMeeting(token, meeting.id, { waitingRoom: on }));
              }}
            />
            <Text size="xs" c="dimmed">
              Desligar o link tira os convidados da chamada; ligar de novo gera um link novo.
            </Text>
          </>
        )}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}
