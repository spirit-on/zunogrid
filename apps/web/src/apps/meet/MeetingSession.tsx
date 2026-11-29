import { Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { useCallback, useState, type ReactNode } from 'react';
import type { MeetingJoin } from '@smarthub/shared';
import { errorMessage } from '../../api';
import { CallView, END_MESSAGES, type CallActions } from './CallView';
import { PreJoin } from './PreJoin';
import type { CallEnd, LocalMedia } from './useCall';

type Phase = { step: 'prejoin' } | { step: 'call'; join: MeetingJoin; media: LocalMedia } | { step: 'ended'; reason: CallEnd };

/**
 * Prévia → chamada → fim. `getJoin` pede o token ao servidor na hora de entrar (vale 60 s, só para conectar); "Entrar de novo" volta
 * para a prévia e pede outro.
 */
export function MeetingSession({
  title,
  subtitle,
  name,
  extra,
  getJoin,
  actions,
  onExit,
  exitLabel = 'Voltar',
  initialCam,
}: {
  title: string;
  subtitle?: ReactNode;
  name: string;
  extra?: ReactNode;
  getJoin: () => Promise<MeetingJoin>;
  actions: ((join: MeetingJoin) => CallActions) | null;
  onExit: () => void;
  exitLabel?: string;
  initialCam?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>({ step: 'prejoin' });
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const stopMedia = (media: LocalMedia) => {
    media.audio?.stop();
    media.video?.stop();
  };

  async function enter(media: LocalMedia) {
    setJoining(true);
    setError(null);
    try {
      const join = await getJoin();
      setPhase({ step: 'call', join, media });
    } catch (err) {
      stopMedia(media);
      setError(errorMessage(err));
      // A prévia abre de novo, com câmera nova (as faixas acima foram soltas).
      setAttempt((n) => n + 1);
    } finally {
      setJoining(false);
    }
  }

  const onEnd = useCallback(
    (reason: CallEnd) => {
      setPhase((current) => {
        if (current.step === 'call') stopMedia(current.media);
        return { step: 'ended', reason };
      });
    },
    [],
  );

  if (phase.step === 'call') {
    return <CallView join={phase.join} media={phase.media} actions={actions ? actions(phase.join) : null} onEnd={onEnd} />;
  }
  if (phase.step === 'ended') {
    return (
      <Card withBorder radius="sm" padding="lg" maw={480} mx="auto" mt="xl">
        <Stack gap="md">
          <Title order={2} size="h3">
            {title}
          </Title>
          <Text>{END_MESSAGES[phase.reason]}</Text>
          <Group gap="sm">
            {phase.reason !== 'removed' && <Button onClick={() => setPhase({ step: 'prejoin' })}>Entrar de novo</Button>}
            <Button variant="default" onClick={onExit}>
              {exitLabel}
            </Button>
          </Group>
        </Stack>
      </Card>
    );
  }
  return <PreJoin key={attempt} title={title} subtitle={subtitle} name={name} extra={extra} initialCam={initialCam} joining={joining} error={error} onJoin={(media) => void enter(media)} />;
}
