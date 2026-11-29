import { Alert, Button, Card, Center, Loader, Stack, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { guestArg, type MeetingGuestEntry, type MeetingGuestStatus, type MeetingInvite } from '@smarthub/shared';
import { api, errorMessage, watchPublic } from '../../api';
import { MeetingSession } from '../../apps/meet/MeetingSession';
import { useAuth } from '../../auth/useAuth';
import { LiveShell } from '../live/LiveShell';

/** Entrada de convidado guardada no navegador, por link: recarregar a página mantém a pessoa na fila. */
const KEY = 'smarthub.meet.guest.';
type Stored = Pick<MeetingGuestEntry, 'credential' | 'statusId'>;
const readStored = (code: string): Stored | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY + code) ?? 'null') as Stored | null;
  } catch {
    return null;
  }
};
const saveStored = (code: string, entry: Stored | null) => {
  try {
    if (entry) localStorage.setItem(KEY + code, JSON.stringify({ credential: entry.credential, statusId: entry.statusId }));
    else localStorage.removeItem(KEY + code);
  } catch {
    // segue sem guardar
  }
};

type Status = MeetingGuestStatus | 'gone' | null;

/** Link da reunião (#/r/:code), fora dos guardas de login. Quem é da org vai para a sala; os outros, como convidados. */
export function MeetGuestPage() {
  const { code = '' } = useParams();
  const { state } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<MeetingInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState(true);
  const [entry, setEntry] = useState<Stored | null>(() => readStored(code));
  const [status, setStatus] = useState<Status>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    api.getMeetingInvite(code).then(setInvite, (err) => setError(errorMessage(err)));
  }, [code]);

  // Com conta: membro da org entra pela sala; quem não é segue como convidado (passa pela espera).
  useEffect(() => {
    if (state.status === 'loading') return;
    if (state.status !== 'authenticated') {
      setResolving(false);
      return;
    }
    setName((n) => n || state.session.user.name);
    api.resolveMeetingCode(state.session.token, code).then(
      ({ orgKey, meetingId }) => navigate(`/o/${orgKey}/reunioes/${meetingId}`, { replace: true }),
      () => setResolving(false),
    );
  }, [state, code, navigate]);

  useEffect(() => {
    if (!entry) return;
    return watchPublic(
      entry.statusId,
      (data) => {
        if (!data || data.gone) setStatus('gone');
        else if (typeof data.status === 'string') setStatus(data.status as MeetingGuestStatus);
      },
      () => undefined,
    );
  }, [entry]);

  useEffect(() => {
    if (status === 'gone' || status === 'denied') {
      saveStored(code, null);
      setEntry(null);
      if (status === 'gone') setFormError('Seu pedido para entrar não vale mais. Peça de novo.');
    }
  }, [status, code]);

  async function ask() {
    setBusy(true);
    setFormError(null);
    try {
      const result = await api.joinMeetingAsGuest(code, name);
      saveStored(code, result);
      setEntry(result);
      setStatus(result.status);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function giveUp() {
    if (entry) await api.leaveMeetingQueue(guestArg(entry.credential)).catch(() => undefined);
    saveStored(code, null);
    setEntry(null);
    setStatus(null);
  }

  const org = invite ? { name: invite.orgName, logo: invite.orgLogo } : null;
  const narrow = !(entry && status === 'admitted');

  let body;
  if (error) {
    body = (
      <Alert color="red" variant="light" mt="xl">
        {error}
      </Alert>
    );
  } else if (!invite || resolving) {
    body = (
      <Center py="xl">
        <Loader />
      </Center>
    );
  } else if (entry && status === 'admitted') {
    body = (
      <MeetingSession
        title={invite.meetingName}
        subtitle={`Você entra como ${entry.credential.name}, convidado da ${invite.orgName}.`}
        name={entry.credential.name}
        getJoin={() => api.getGuestMeetingToken(guestArg(entry.credential))}
        actions={null}
        onExit={() => {
          saveStored(code, null);
          setEntry(null);
          setStatus(null);
        }}
        exitLabel="Fechar"
      />
    );
  } else if (entry && status === 'removed') {
    body = (
      <Alert variant="light" color="gray" mt="xl">
        Você foi tirado desta reunião.
      </Alert>
    );
  } else if (entry) {
    body = (
      <Card withBorder radius="sm" padding="lg" mt="xl">
        <Stack align="center" gap="sm">
          <Loader />
          <Title order={2} size="h4" ta="center">
            Esperando alguém aceitar
          </Title>
          <Text size="sm" c="dimmed" ta="center">
            Avisamos quem está em <b>{invite.meetingName}</b> que você, {entry.credential.name}, quer entrar. Deixe esta página aberta.
          </Text>
          <Button variant="default" onClick={() => void giveUp()}>
            Desistir
          </Button>
        </Stack>
      </Card>
    );
  } else {
    body = (
      <Card withBorder radius="sm" padding="lg" mt="xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <Stack gap="md">
            <div>
              <Text size="sm" c="dimmed">
                Reunião da {invite.orgName}
              </Text>
              <Title order={1} size="h3">
                {invite.meetingName}
              </Title>
            </div>
            {status === 'denied' && (
              <Alert variant="light" color="gray">
                Sua entrada não foi aceita.
              </Alert>
            )}
            <TextInput label="Seu nome" description="É assim que as pessoas da reunião vão ver você." value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={40} required autoComplete="name" error={formError} />
            <Button type="submit" loading={busy}>
              {invite.waitingRoom ? 'Pedir para entrar' : 'Continuar'}
            </Button>
            <Text size="xs" c="dimmed">
              Você vai poder ver sua câmera e escolher o fundo antes de entrar. Áudio e vídeo não são gravados.
            </Text>
          </Stack>
        </form>
      </Card>
    );
  }

  return (
    <LiveShell org={org} narrow={narrow}>
      {body}
    </LiveShell>
  );
}
