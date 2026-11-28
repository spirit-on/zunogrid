import { Alert, Anchor, Button, Center, Loader, Paper, Stack, Text, TextInput, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { guestArg, LIVE_LIMITS, nicknameError, type GuestCredential, type LiveInvite } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { AppIcon } from '../../apps/AppIcon';
import { forgetGuest, readGuest, saveGuest } from '../../apps/live/guest';
import { QuizPlay } from '../../apps/quiz/QuizPlay';
import { LiveShell } from './LiveShell';

const KIND_LABEL = { quiz: 'Quiz', poker: 'Planning Poker', retro: 'Retrospectiva' } as const;

/**
 * Convite de uma sessão ao vivo (#/ao-vivo/:invite), sem conta: mostra o que é, pede um apelido e abre a sessão como
 * convidado. A credencial fica no navegador (voltar ao link mantém a pessoa dentro).
 */
export function LiveGuestPage() {
  const { invite = '' } = useParams();
  const [info, setInfo] = useState<LiveInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [credential, setCredential] = useState<GuestCredential | null>(() => readGuest(invite));

  useEffect(() => {
    setInfo(null);
    setError(null);
    setCredential(readGuest(invite));
    api.getLiveInvite(invite).then(setInfo, (err) => setError(errorMessage(err)));
  }, [invite]);

  const org = info ? { name: info.orgName, logo: info.orgLogo } : null;

  if (error) {
    return (
      <LiveShell narrow>
        <Paper withBorder radius="sm" p={{ base: 'md', sm: 'xl' }} mt={{ base: 'md', sm: 60 }}>
          <Stack gap="md">
            <Title order={1} size="h3">
              Convite indisponível
            </Title>
            <Text size="sm">{error}</Text>
            <Button component={Link} to="/entrar" variant="default">
              Entrar com um PIN
            </Button>
          </Stack>
        </Paper>
      </LiveShell>
    );
  }
  if (!info) {
    return (
      <LiveShell narrow>
        <Center py={80}>
          <Loader />
        </Center>
      </LiveShell>
    );
  }
  if (!credential) {
    return (
      <LiveShell narrow org={org}>
        <NicknameForm
          invite={invite}
          info={info}
          onJoined={(c) => {
            saveGuest(c);
            setCredential(c);
          }}
        />
      </LiveShell>
    );
  }

  const leave = () => {
    forgetGuest(invite);
    setCredential(null);
  };
  if (info.kind === 'quiz') {
    return (
      <QuizPlay
        token={guestArg(credential)}
        gameId={info.id}
        backPath={null}
        shell={(title, body) => (
          <LiveShell org={org}>
            {body}
            {!title && (
              <Center mt="md">
                <Anchor component="button" type="button" onClick={leave} size="sm" className="touch-target">
                  Entrar de novo com outro apelido
                </Anchor>
              </Center>
            )}
          </LiveShell>
        )}
      />
    );
  }
  return (
    <LiveShell narrow org={org}>
      <Alert color="gray" variant="light">
        Este tipo de sessão ainda não aceita convidados.
      </Alert>
    </LiveShell>
  );
}

function NicknameForm({ invite, info, onJoined }: { invite: string; info: LiveInvite; onJoined(c: GuestCredential): void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const problem = nicknameError(name);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const { credential } = await api.joinAsGuest(invite, name);
      // Já entra na sessão (no Quiz, como jogador); se não der (partida no fim), só assiste.
      if (info.kind === 'quiz') await api.joinQuizGame(guestArg(credential), info.id).catch(() => undefined);
      onJoined(credential);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Paper withBorder radius="sm" p={{ base: 'md', sm: 'xl' }} mt={{ base: 'md', sm: 60 }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Stack gap="md">
          <Stack gap={4} align="center">
            <AppIcon app={info.kind} size={56} />
            <Text size="sm" c="dimmed">
              {KIND_LABEL[info.kind]}
            </Text>
            <Title order={1} size="h3" ta="center" style={{ overflowWrap: 'anywhere' }}>
              {info.title}
            </Title>
          </Stack>
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
          <TextInput
            label="Seu apelido"
            description="É como os outros vão ver você. Não precisa de conta."
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            maxLength={LIVE_LIMITS.nickname}
            autoComplete="nickname"
            autoFocus
          />
          <Button type="submit" fullWidth loading={busy}>
            Entrar
          </Button>
        </Stack>
      </form>
    </Paper>
  );
}
