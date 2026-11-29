import { ActionIcon, Badge, Button, Card, Drawer, Group, Indicator, Loader, Stack, Text, Tooltip } from '@mantine/core';
import {
  IconCameraRotate,
  IconMicrophone,
  IconMicrophoneOff,
  IconPhone,
  IconPhoto,
  IconScreenShare,
  IconScreenShareOff,
  IconUserMinus,
  IconUsers,
  IconVideo,
  IconVideoOff,
  IconVolume,
} from '@tabler/icons-react';
import { ConnectionState } from 'livekit-client';
import { useEffect, useMemo, useState } from 'react';
import { MEET_LIMITS, type MeetingJoin, type MeetingWaiting } from '@smarthub/shared';
import { errorMessage, watchMeet } from '../../api';
import { BackgroundPicker } from './BackgroundPicker';
import { saveChoice } from './background';
import { useCall, type CallEnd, type CallPerson, type LocalMedia } from './useCall';
import { VideoTile } from './VideoTile';
import classes from './meet.module.css';

/** Ações que dependem do servidor (só membros da org têm). */
export interface CallActions {
  admit(key: string, accept: boolean): Promise<void>;
  remove(identity: string): Promise<void>;
}

const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

/** Colunas da grade pelo nº de pessoas (celular, tela larga). */
function columns(n: number): { base: number; sm: number } {
  if (n <= 1) return { base: 1, sm: 1 };
  if (n === 2) return { base: 1, sm: 2 };
  if (n <= 4) return { base: 2, sm: 2 };
  if (n <= 9) return { base: 2, sm: 3 };
  return { base: 3, sm: 4 };
}

function useWaiting(liveKey: string | null) {
  const [waiting, setWaiting] = useState<{ key: string; name: string }[]>([]);
  useEffect(() => {
    if (!liveKey) return;
    return watchMeet(
      liveKey,
      (data) => {
        const espera = ((data?.espera ?? {}) as Record<string, MeetingWaiting | null>) || {};
        const limit = Date.now() - MEET_LIMITS.waitingMinutes * 60_000;
        setWaiting(
          Object.entries(espera)
            .filter(([, w]) => w && typeof w.n === 'string' && w.t > limit)
            .sort(([, a], [, b]) => a!.t - b!.t)
            .map(([key, w]) => ({ key, name: w!.n })),
        );
      },
      () => setWaiting([]),
    );
  }, [liveKey]);
  return waiting;
}

export function CallView({ join, media, actions, onEnd }: { join: MeetingJoin; media: LocalMedia; actions: CallActions | null; onEnd: (reason: CallEnd) => void }) {
  const call = useCall(join, media);
  const waiting = useWaiting(join.member ? join.liveKey : null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (call.ended) onEnd(call.ended);
  }, [call.ended, onEnd]);

  const screenOwner = useMemo(() => call.people.find((p) => p.screen && !p.local) ?? call.people.find((p) => p.screen), [call.people]);
  const cols = columns(call.people.length);

  async function act(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  const canRemove = (p: CallPerson) => !!actions && !p.local && (p.guest || join.canManage);

  return (
    <div className={classes.call} role="dialog" aria-label={`Chamada: ${join.meetingName}`}>
      <div className={classes.top}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <Text fw={600} truncate>
            {join.meetingName}
          </Text>
          <Text size="xs" c="gray.5" truncate>
            {join.orgName}
            {call.state === ConnectionState.Reconnecting || call.state === ConnectionState.SignalReconnecting ? ' · reconectando…' : ''}
          </Text>
        </div>
        {call.audioBlocked && (
          <Button size="sm" variant="white" color="dark" leftSection={<IconVolume size={16} />} onClick={() => void call.startAudio()}>
            Ativar som
          </Button>
        )}
      </div>

      {waiting.length > 0 && (
        <div className={classes.waiting} aria-live="polite">
          {waiting.slice(0, 3).map((w) => (
            <Card key={w.key} radius="sm" padding="sm" shadow="md">
              <Text size="sm" fw={600} mb={6}>
                {w.name} quer entrar
              </Text>
              <Group gap="xs" grow>
                <Button size="sm" loading={busyKey === w.key} onClick={() => void act(w.key, () => actions!.admit(w.key, true))}>
                  Aceitar
                </Button>
                <Button size="sm" variant="default" disabled={busyKey === w.key} onClick={() => void act(w.key, () => actions!.admit(w.key, false))}>
                  Recusar
                </Button>
              </Group>
            </Card>
          ))}
          {waiting.length > 3 && (
            <Button size="sm" variant="white" color="dark" onClick={() => setPeopleOpen(true)}>
              Mais {waiting.length - 3} esperando
            </Button>
          )}
          {actionError && (
            <Card radius="sm" padding="xs">
              <Text size="sm" c="red">
                {actionError}
              </Text>
            </Card>
          )}
        </div>
      )}

      <div className={classes.stage}>
        {call.state === ConnectionState.Connecting && call.people.length === 0 ? (
          <Stack align="center" justify="center" style={{ flex: 1 }}>
            <Loader color="gray" />
            <Text c="gray.4">Entrando…</Text>
          </Stack>
        ) : screenOwner ? (
          <div className={classes.screenStage}>
            <div className={classes.screenMain}>
              <VideoTile person={screenOwner} screen />
            </div>
            <div className={classes.strip}>
              {call.people.map((p) => (
                <VideoTile key={p.identity} person={p} />
              ))}
            </div>
          </div>
        ) : (
          <div className={classes.grid} style={{ ['--cols-base' as string]: cols.base, ['--cols-sm' as string]: cols.sm }}>
            {call.people.map((p) => (
              <VideoTile key={p.identity} person={p} />
            ))}
          </div>
        )}
        {call.people.length === 1 && call.state === ConnectionState.Connected && (
          <Text ta="center" size="sm" c="gray.4">
            Só você por aqui. Quem entrar aparece na tela.
          </Text>
        )}
      </div>

      <div className={classes.controls}>
        <Tooltip label={call.micOn ? 'Desligar microfone' : 'Ligar microfone'}>
          <ActionIcon className={classes.ctl} radius="xl" size={48} variant={call.micOn ? 'default' : 'filled'} color={call.micOn ? undefined : 'red'} onClick={() => void call.toggleMic()} disabled={!media.audio} aria-label={call.micOn ? 'Desligar microfone' : 'Ligar microfone'}>
            {call.micOn ? <IconMicrophone size={22} /> : <IconMicrophoneOff size={22} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label={call.camOn ? 'Desligar câmera' : 'Ligar câmera'}>
          <ActionIcon className={classes.ctl} radius="xl" size={48} variant={call.camOn ? 'default' : 'filled'} color={call.camOn ? undefined : 'red'} onClick={() => void call.toggleCam()} disabled={!media.video} aria-label={call.camOn ? 'Desligar câmera' : 'Ligar câmera'}>
            {call.camOn ? <IconVideo size={22} /> : <IconVideoOff size={22} />}
          </ActionIcon>
        </Tooltip>
        {isTouch && media.video && (
          <Tooltip label="Virar câmera">
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" onClick={() => void call.flipCamera()} disabled={!call.camOn} aria-label="Virar câmera">
              <IconCameraRotate size={22} />
            </ActionIcon>
          </Tooltip>
        )}
        {canShareScreen && (
          <Tooltip label={call.sharing ? 'Parar de compartilhar' : 'Compartilhar tela'}>
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant={call.sharing ? 'filled' : 'default'} onClick={() => void call.toggleScreen()} aria-label={call.sharing ? 'Parar de compartilhar' : 'Compartilhar tela'}>
              {call.sharing ? <IconScreenShareOff size={22} /> : <IconScreenShare size={22} />}
            </ActionIcon>
          </Tooltip>
        )}
        {media.video && (
          <Tooltip label="Fundo">
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" onClick={() => setBgOpen(true)} aria-label="Fundo">
              <IconPhoto size={22} />
            </ActionIcon>
          </Tooltip>
        )}
        <Tooltip label="Pessoas">
          <Indicator label={waiting.length || call.people.length} size={18} color={waiting.length ? 'red' : 'gray'} offset={6}>
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" onClick={() => setPeopleOpen(true)} aria-label={`Pessoas (${call.people.length})`}>
              <IconUsers size={22} />
            </ActionIcon>
          </Indicator>
        </Tooltip>
        <Tooltip label="Sair">
          <ActionIcon className={classes.ctl} radius="xl" size={48} variant="filled" color="red" onClick={() => void call.leave()} aria-label="Sair da chamada">
            <IconPhone size={22} style={{ transform: 'rotate(135deg)' }} />
          </ActionIcon>
        </Tooltip>
      </div>

      <Drawer opened={peopleOpen} onClose={() => setPeopleOpen(false)} position="right" title={`Pessoas (${call.people.length})`} zIndex={300} size="sm">
        <Stack gap="md">
          {waiting.length > 0 && (
            <Stack gap="xs">
              <Text fw={600} size="sm">
                Esperando para entrar
              </Text>
              {waiting.map((w) => (
                <Group key={w.key} justify="space-between" wrap="nowrap" gap="xs">
                  <Text size="sm" truncate>
                    {w.name}
                  </Text>
                  <Group gap={6} wrap="nowrap">
                    <Button size="xs" h={36} loading={busyKey === w.key} onClick={() => void act(w.key, () => actions!.admit(w.key, true))}>
                      Aceitar
                    </Button>
                    <Button size="xs" h={36} variant="default" disabled={busyKey === w.key} onClick={() => void act(w.key, () => actions!.admit(w.key, false))}>
                      Recusar
                    </Button>
                  </Group>
                </Group>
              ))}
            </Stack>
          )}
          <Stack gap="xs">
            {call.people.map((p) => (
              <Group key={p.identity} justify="space-between" wrap="nowrap" gap="xs">
                <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                  {p.micOn ? <IconMicrophone size={16} /> : <IconMicrophoneOff size={16} color="var(--mantine-color-red-6)" />}
                  <Text size="sm" truncate>
                    {p.name}
                    {p.local ? ' (você)' : ''}
                  </Text>
                  {p.guest && (
                    <Badge size="xs" variant="light" color="gray">
                      convidado
                    </Badge>
                  )}
                </Group>
                {canRemove(p) && (
                  <Tooltip label="Tirar da chamada">
                    <ActionIcon variant="subtle" color="red" className="touch-target" loading={busyKey === p.identity} onClick={() => void act(p.identity, () => actions!.remove(p.identity))} aria-label={`Tirar ${p.name} da chamada`}>
                      <IconUserMinus size={18} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </Group>
            ))}
          </Stack>
          {actionError && (
            <Text size="sm" c="red">
              {actionError}
            </Text>
          )}
        </Stack>
      </Drawer>

      <Drawer opened={bgOpen} onClose={() => setBgOpen(false)} position="bottom" title="Fundo" zIndex={300} size="auto">
        <BackgroundPicker
          value={call.background}
          busy={bgBusy}
          onChange={async (choice) => {
            setBgBusy(true);
            try {
              await call.setBackground(choice);
              saveChoice(choice);
            } catch (err) {
              console.error('[reunioes] fundo', err);
            } finally {
              setBgBusy(false);
            }
          }}
        />
      </Drawer>
    </div>
  );
}

/** Tela depois da chamada (saiu, removido, sala cheia…). */
export const END_MESSAGES: Record<CallEnd, string> = {
  left: 'Você saiu da reunião.',
  removed: 'Você foi tirado da reunião.',
  ended: 'A reunião terminou.',
  full: 'A sala está cheia (até 16 pessoas). Tente de novo daqui a pouco.',
  failed: 'A conexão com a chamada caiu.',
};
