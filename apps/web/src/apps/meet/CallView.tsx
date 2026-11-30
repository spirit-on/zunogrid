import { ActionIcon, Badge, Button, Card, Drawer, Group, Indicator, Loader, Menu, Popover, Stack, Switch, Text, Textarea, Tooltip } from '@mantine/core';
import {
  IconCameraRotate,
  IconCheck,
  IconClock,
  IconDots,
  IconEyeOff,
  IconHandStop,
  IconLayoutGrid,
  IconMessageCircle,
  IconMicrophone,
  IconMicrophoneOff,
  IconMoodSmile,
  IconPhone,
  IconPhoneOff,
  IconPhoto,
  IconPin,
  IconScreenShare,
  IconScreenShareOff,
  IconSend,
  IconUserMinus,
  IconUsers,
  IconUserSquare,
  IconVideo,
  IconVideoOff,
  IconMinimize,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react';
import { ConnectionState } from 'livekit-client';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { MEET_CHAT_MAX, MEET_LIMITS, MEET_REACTIONS, type MeetingJoin, type MeetingWaiting } from '@smarthub/shared';
import { errorMessage, watchMeet } from '../../api';
import { useActiveCall } from '../chat/activeCall';
import { BackgroundPicker } from './BackgroundPicker';
import { CallElapsed, TimerModal, TimerPill } from './CallTimer';
import { saveChoice } from './background';
import { HORN, reactSilent, setReactSilent, setSoundsOn, soundsOn } from './sounds';
import { useCall, type CallControls, type CallEnd, type CallPerson, type ChatLine, type LocalMedia } from './useCall';
import { VideoTile } from './VideoTile';
import classes from './meet.module.css';

/** Ações que dependem do servidor (só membros da org têm). */
export interface CallActions {
  admit(key: string, accept: boolean): Promise<void>;
  remove(identity: string): Promise<void>;
}

const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

type Layout = 'grid' | 'speaker';
const LAYOUT_KEY = 'smarthub.meet.layout';
const HIDE_KEY = 'smarthub.meet.hide-no-video';
const readPref = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};
const savePref = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // vale só nesta sessão
  }
};

/** Colunas da grade pelo nº de quadros (celular, tela larga). */
function columns(n: number): { base: number; sm: number } {
  if (n <= 1) return { base: 1, sm: 1 };
  if (n === 2) return { base: 1, sm: 2 };
  if (n <= 4) return { base: 2, sm: 2 };
  if (n <= 9) return { base: 2, sm: 3 };
  return { base: 3, sm: 4 };
}

/** Quadro em destaque: `identity` + se é a tela compartilhada. */
interface Spot {
  identity: string;
  screen: boolean;
}
const spotKey = (s: Spot) => `${s.identity}:${s.screen ? 's' : 'c'}`;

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

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

function ChatText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

function ChatPanel({ lines, onSend }: { lines: ChatLine[]; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lines.length]);
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      await onSend(text);
      setText('');
    } finally {
      setSending(false);
    }
  };
  return (
    <div className={classes.chatPanel}>
      <div className={`${classes.chatList} soft-scroll`} ref={list} role="log" aria-label="Mensagens da chamada">
        {lines.length === 0 ? (
          <Text size="sm" c="dimmed">
            As mensagens daqui valem só durante a chamada: quem entrar depois não vê, e nada fica guardado.
          </Text>
        ) : (
          lines.map((line) => (
            <div key={line.id}>
              <Text size="xs" c="dimmed">
                <b>{line.mine ? 'Você' : line.name}</b> · {time.format(line.at)}
              </Text>
              <Text size="sm" className={classes.chatLine}>
                <ChatText text={line.text} />
              </Text>
            </div>
          ))
        )}
      </div>
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <Textarea
          style={{ flex: 1 }}
          autosize
          minRows={1}
          maxRows={5}
          maxLength={MEET_CHAT_MAX}
          placeholder="Mensagem para todos"
          aria-label="Mensagem para todos"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <ActionIcon size={42} onClick={() => void send()} loading={sending} disabled={!text.trim()} aria-label="Enviar">
          <IconSend size={20} />
        </ActionIcon>
      </Group>
    </div>
  );
}

/** Sorteio estável por reação (o mesmo id dá o mesmo caminho em cada render). */
function seeded(id: number, salt: number): number {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Caminho de cada reação que sobe: onde nasce, quanto balança, quanto tempo leva. */
function floatStyle(id: number): CSSProperties {
  return {
    '--x': `${Math.round(seeded(id, 1) * 72)}px`,
    '--sway': `${Math.round(10 + seeded(id, 2) * 18) * (seeded(id, 3) < 0.5 ? -1 : 1)}px`,
    '--dur': `${(3.4 + seeded(id, 4) * 1).toFixed(2)}s`,
    '--sway-dur': `${(1.1 + seeded(id, 5) * 0.6).toFixed(2)}s`,
    '--tilt': `${Math.round(-12 + seeded(id, 6) * 24)}deg`,
  } as CSSProperties;
}

export function CallView({ join, media, actions, onEnd }: { join: MeetingJoin; media: LocalMedia; actions: CallActions | null; onEnd: (reason: CallEnd) => void }) {
  const call = useCall(join, media);
  return <CallScreen call={call} join={join} media={media} actions={actions} onEnd={onEnd} />;
}

/**
 * A tela da chamada sobre uma conexão já aberta (`useCall`). Nas Conversas a conexão fica acima das telas
 * (`apps/chat/activeCall`): sair desta tela não derruba a chamada, como no Discord.
 */
export function CallScreen({
  call,
  join,
  media,
  actions,
  onEnd,
  onMinimize,
  hideChat = false,
}: {
  call: CallControls;
  join: MeetingJoin;
  media: LocalMedia;
  actions: CallActions | null;
  onEnd: (reason: CallEnd) => void;
  /** Sair da tela sem sair da chamada (Conversas: a voz continua no painel). */
  onMinimize?: () => void;
  /** Sem o chat próprio da chamada (Conversas: a conversa já é o chat, e o da chamada não fica guardado). */
  hideChat?: boolean;
}) {
  const queue = useWaiting(join.member ? join.liveKey : null);
  // Respondido some na hora (o servidor confirma por trás; se der erro, volta).
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const waiting = useMemo(() => queue.filter((w) => !answered.has(w.key)), [queue, answered]);
  const [panel, setPanel] = useState<'people' | 'chat' | 'background' | null>(null);
  const [bgBusy, setBgBusy] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>(() => (readPref(LAYOUT_KEY, 'grid') === 'speaker' ? 'speaker' : 'grid'));
  const [hideNoVideo, setHideNoVideo] = useState(() => readPref(HIDE_KEY, '0') === '1');
  const [sounds, setSounds] = useState(soundsOn);
  const [silent, setSilent] = useState(reactSilent);
  const [pinned, setPinned] = useState<Spot | null>(null);
  const [reactOpen, setReactOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [seenChat, setSeenChat] = useState(0);
  const active = useActiveCall();
  const canEndAll = !!join.canEnd && !!active?.current;
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  async function endForAll() {
    setEnding(true);
    setEndError(null);
    try {
      await active!.endForAll();
    } catch (err) {
      setEndError(errorMessage(err));
      setEnding(false);
    }
  }

  useEffect(() => {
    if (call.ended) onEnd(call.ended);
  }, [call.ended, onEnd]);

  // Chat aberto: tudo lido.
  useEffect(() => {
    if (panel === 'chat') setSeenChat(call.chat.length);
  }, [panel, call.chat.length]);
  const unread = call.chat.filter((l, i) => i >= seenChat && !l.mine).length;

  const me = call.people.find((p) => p.local);
  const hands = useMemo(() => call.people.filter((p) => p.hand).sort((a, b) => a.hand! - b.hand!), [call.people]);

  /** O que vai para a tela grande: o fixado; senão uma tela compartilhada; senão, no modo "quem fala", quem falou por último. */
  const featured: Spot | null = useMemo(() => {
    const exists = (s: Spot) => call.people.some((p) => p.identity === s.identity && (s.screen ? !!p.screen : true));
    if (pinned && exists(pinned)) return pinned;
    const sharer = call.people.find((p) => p.screen && !p.local) ?? call.people.find((p) => p.screen);
    if (sharer) return { identity: sharer.identity, screen: true };
    if (layout === 'speaker' && call.people.length > 1) {
      const speaker = call.people.find((p) => p.identity === call.lastSpeaker) ?? call.people.find((p) => !p.local);
      if (speaker) return { identity: speaker.identity, screen: false };
    }
    return null;
  }, [pinned, call.people, call.lastSpeaker, layout]);

  const isPinned = (s: Spot) => !!pinned && spotKey(pinned) === spotKey(s);
  const togglePin = (s: Spot) => setPinned((cur) => (cur && spotKey(cur) === spotKey(s) ? null : s));

  // Sem câmera fora da grade (opcional): eu sempre fico; se ninguém tem câmera, mostra todos.
  const shown = useMemo(() => {
    if (!hideNoVideo) return call.people;
    const list = call.people.filter((p) => p.camera || p.local || p.speaking);
    return list.length ? list : call.people;
  }, [call.people, hideNoVideo]);
  const hiddenCount = call.people.length - shown.length;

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

  async function answer(key: string, accept: boolean) {
    setActionError(null);
    setAnswered((set) => new Set(set).add(key));
    try {
      await actions!.admit(key, accept);
    } catch (err) {
      setAnswered((set) => {
        const next = new Set(set);
        next.delete(key);
        return next;
      });
      setActionError(errorMessage(err));
    }
  }

  const canRemove = (p: CallPerson) => !!actions && !p.local && (p.guest || join.canManage);
  const featuredPerson = featured && call.people.find((p) => p.identity === featured.identity);
  const strip = featured ? shown.filter((p) => featured.screen || p.identity !== featured.identity) : [];
  const cols = columns(shown.length);
  const joinTimes = call.people.map((p) => p.joinedAt).filter((t): t is number => t !== null);
  const earliestJoin = joinTimes.length ? Math.min(...joinTimes) : null;

  return (
    <div className={classes.call} role="dialog" aria-label={`Chamada: ${join.meetingName}`}>
      <div className={classes.top}>
        <CallElapsed join={join} earliestJoin={earliestJoin} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <Text fw={600} truncate>
            {join.meetingName}
          </Text>
          <Text size="xs" c="gray.5" truncate className={classes.topSub}>
            {join.orgName}
            {call.state === ConnectionState.Reconnecting || call.state === ConnectionState.SignalReconnecting ? ' · reconectando…' : ''}
            {hiddenCount > 0 ? ` · ${hiddenCount} sem câmera fora da tela` : ''}
          </Text>
        </div>
        {call.timer && <TimerPill timer={call.timer} onOpen={join.member ? () => setTimerOpen(true) : undefined} />}
        {hands.length > 0 && (
          <Button size="sm" variant="white" color="dark" onClick={() => setPanel('people')} leftSection={<span aria-hidden>✋</span>}>
            {hands.length}
          </Button>
        )}
        {call.audioBlocked && (
          <Button size="sm" variant="white" color="dark" leftSection={<IconVolume size={16} />} onClick={() => void call.startAudio()}>
            Ativar som
          </Button>
        )}
        {onMinimize && (
          <Tooltip label="Voltar ao Zunogrid (a chamada continua)">
            <Button size="sm" variant="white" color="dark" leftSection={<IconMinimize size={16} />} onClick={onMinimize}>
              Minimizar
            </Button>
          </Tooltip>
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
                <Button size="sm" loading={busyKey === w.key} onClick={() => void answer(w.key, true)}>
                  Aceitar
                </Button>
                <Button size="sm" variant="default" disabled={busyKey === w.key} onClick={() => void answer(w.key, false)}>
                  Recusar
                </Button>
              </Group>
            </Card>
          ))}
          {waiting.length > 3 && (
            <Button size="sm" variant="white" color="dark" onClick={() => setPanel('people')}>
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

      <div className={classes.reactions} aria-live="polite">
        {call.reactions.map((r) => (
          <div key={r.id} className={classes.reaction} style={floatStyle(r.id)}>
            <div className={classes.reactionSway}>
              <b role="img" aria-label={`${r.name} reagiu ${r.emoji}`}>
                {r.emoji}
              </b>
              <span aria-hidden>{r.name}</span>
            </div>
          </div>
        ))}
      </div>

      <div className={classes.stage}>
        {call.state === ConnectionState.Connecting && call.people.length === 0 ? (
          <Stack align="center" justify="center" style={{ flex: 1 }}>
            <Loader color="gray" />
            <Text c="gray.4">Entrando…</Text>
          </Stack>
        ) : featured && featuredPerson ? (
          <div className={classes.screenStage}>
            <div className={classes.screenMain}>
              <VideoTile person={featuredPerson} screen={featured.screen} pinned={isPinned(featured)} onPin={() => togglePin(featured)} />
            </div>
            {strip.length > 0 && (
              <div className={`${classes.strip} soft-scroll`}>
                {strip.map((p) => (
                  <VideoTile key={p.identity} person={p} pinned={isPinned({ identity: p.identity, screen: false })} onPin={() => togglePin({ identity: p.identity, screen: false })} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className={classes.grid} style={{ ['--cols-base' as string]: cols.base, ['--cols-sm' as string]: cols.sm }}>
            {shown.map((p) => (
              <VideoTile key={p.identity} person={p} onPin={call.people.length > 1 ? () => togglePin({ identity: p.identity, screen: false }) : undefined} />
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
          <ActionIcon className={classes.ctl} radius="xl" size={48} variant={call.camOn ? 'default' : 'filled'} color={call.camOn ? undefined : 'red'} onClick={() => void call.toggleCam()} aria-label={call.camOn ? 'Desligar câmera' : 'Ligar câmera'}>
            {call.camOn ? <IconVideo size={22} /> : <IconVideoOff size={22} />}
          </ActionIcon>
        </Tooltip>
        {canShareScreen && (
          <Tooltip label={call.sharing ? 'Parar de compartilhar' : 'Compartilhar tela (com o som)'}>
            <ActionIcon visibleFrom="sm" className={classes.ctl} radius="xl" size={48} variant={call.sharing ? 'filled' : 'default'} onClick={() => void call.toggleScreen()} aria-label={call.sharing ? 'Parar de compartilhar' : 'Compartilhar tela'}>
              {call.sharing ? <IconScreenShareOff size={22} /> : <IconScreenShare size={22} />}
            </ActionIcon>
          </Tooltip>
        )}
        <Popover opened={reactOpen} onChange={setReactOpen} position="top" withArrow radius="sm" shadow="md" zIndex={300}>
          <Popover.Target>
            <Indicator disabled={!me?.hand} label="✋" size={18} color="yellow" offset={6}>
              <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" onClick={() => setReactOpen((o) => !o)} aria-label="Reagir ou levantar a mão" aria-expanded={reactOpen}>
                <IconMoodSmile size={22} />
              </ActionIcon>
            </Indicator>
          </Popover.Target>
          <Popover.Dropdown p="xs">
            <Stack gap="xs">
              <div className={classes.emojiRow}>
                {MEET_REACTIONS.map((emoji) => (
                  <button key={emoji} type="button" className={classes.emojiBtn} aria-label={emoji === HORN ? 'Alerta: chamar a atenção de todos' : `Reagir com ${emoji}`} title={emoji === HORN ? 'Alerta (chamar atenção)' : undefined} onClick={() => void call.react(emoji, silent)}>
                    {emoji}
                  </button>
                ))}
              </div>
              <Switch
                size="md"
                label="Reagir sem som"
                description="Ninguém ouve as suas reações"
                checked={silent}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setReactSilent(on);
                  setSilent(on);
                }}
              />
              <Button
                variant={me?.hand ? 'filled' : 'light'}
                color="yellow"
                leftSection={<IconHandStop size={18} />}
                onClick={() => {
                  void call.toggleHand();
                  setReactOpen(false);
                }}
              >
                {me?.hand ? 'Abaixar a mão' : 'Levantar a mão'}
              </Button>
            </Stack>
          </Popover.Dropdown>
        </Popover>
        {!hideChat && (
        <Tooltip label="Chat">
          <Indicator disabled={!unread} label={unread > 9 ? '9+' : unread} size={18} color="red" offset={6}>
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant={panel === 'chat' ? 'filled' : 'default'} onClick={() => setPanel(panel === 'chat' ? null : 'chat')} aria-label={unread ? `Chat (${unread} novas)` : 'Chat'}>
              <IconMessageCircle size={22} />
            </ActionIcon>
          </Indicator>
        </Tooltip>
        )}
        <Tooltip label="Pessoas">
          <Indicator label={waiting.length || call.people.length} size={18} color={waiting.length ? 'red' : 'gray'} offset={6}>
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" onClick={() => setPanel('people')} aria-label={`Pessoas (${call.people.length})`}>
              <IconUsers size={22} />
            </ActionIcon>
          </Indicator>
        </Tooltip>
        <Menu position="top" withinPortal zIndex={300} closeOnItemClick>
          <Menu.Target>
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="default" aria-label="Mais opções">
              <IconDots size={22} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Tela</Menu.Label>
            <Menu.Item
              leftSection={<IconLayoutGrid size={16} />}
              rightSection={layout === 'grid' ? <IconCheck size={14} /> : null}
              onClick={() => {
                setLayout('grid');
                savePref(LAYOUT_KEY, 'grid');
              }}
            >
              Grade
            </Menu.Item>
            <Menu.Item
              leftSection={<IconUserSquare size={16} />}
              rightSection={layout === 'speaker' ? <IconCheck size={14} /> : null}
              onClick={() => {
                setLayout('speaker');
                savePref(LAYOUT_KEY, 'speaker');
              }}
            >
              Quem está falando em destaque
            </Menu.Item>
            <Menu.Item
              leftSection={<IconEyeOff size={16} />}
              rightSection={hideNoVideo ? <IconCheck size={14} /> : null}
              onClick={() => {
                setHideNoVideo(!hideNoVideo);
                savePref(HIDE_KEY, hideNoVideo ? '0' : '1');
              }}
            >
              Esconder quem está sem câmera
            </Menu.Item>
            {pinned && (
              <Menu.Item leftSection={<IconPin size={16} />} onClick={() => setPinned(null)}>
                Tirar o destaque fixo
              </Menu.Item>
            )}
            <Menu.Divider />
            {join.member && (
              <Menu.Item leftSection={<IconClock size={16} />} onClick={() => setTimerOpen(true)}>
                Cronômetro para todos
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={sounds ? <IconVolume size={16} /> : <IconVolumeOff size={16} />}
              onClick={() => {
                setSoundsOn(!sounds);
                setSounds(!sounds);
              }}
            >
              {sounds ? 'Desligar sons das reações' : 'Ligar sons das reações'}
            </Menu.Item>
            {canShareScreen && (
              <Menu.Item hiddenFrom="sm" leftSection={call.sharing ? <IconScreenShareOff size={16} /> : <IconScreenShare size={16} />} onClick={() => void call.toggleScreen()}>
                {call.sharing ? 'Parar de compartilhar' : 'Compartilhar tela'}
              </Menu.Item>
            )}
            {media.video && (
              <Menu.Item leftSection={<IconPhoto size={16} />} onClick={() => setPanel('background')}>
                Fundo
              </Menu.Item>
            )}
            {isTouch && media.video && (
              <Menu.Item leftSection={<IconCameraRotate size={16} />} disabled={!call.camOn} onClick={() => void call.flipCamera()}>
                Virar câmera
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
        {canEndAll ? (
          <Menu position="top-end" withinPortal zIndex={300}>
            <Menu.Target>
              <ActionIcon className={classes.ctl} radius="xl" size={48} variant="filled" color="red" loading={ending} aria-label="Sair ou encerrar a chamada">
                <IconPhone size={22} style={{ transform: 'rotate(135deg)' }} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconPhone size={16} style={{ transform: 'rotate(135deg)' }} />} onClick={() => void call.leave()}>
                Sair (a chamada continua para os outros)
              </Menu.Item>
              <Menu.Item color="red" leftSection={<IconPhoneOff size={16} />} onClick={() => void endForAll()}>
                Encerrar para todos
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        ) : (
          <Tooltip label="Sair">
            <ActionIcon className={classes.ctl} radius="xl" size={48} variant="filled" color="red" onClick={() => void call.leave()} aria-label="Sair da chamada">
              <IconPhone size={22} style={{ transform: 'rotate(135deg)' }} />
            </ActionIcon>
          </Tooltip>
        )}
      </div>
      {endError && (
        <Text size="sm" c="red.4" ta="center" pb="xs">
          {endError}
        </Text>
      )}

      {join.member && <TimerModal key={timerOpen ? 'open' : 'closed'} opened={timerOpen} onClose={() => setTimerOpen(false)} timer={call.timer} myName={join.name} onChange={call.setTimer} />}

      <Drawer opened={panel === 'chat'} onClose={() => setPanel(null)} position="right" title="Chat da chamada" zIndex={300} size="md">
        <ChatPanel lines={call.chat} onSend={call.sendChat} />
      </Drawer>

      <Drawer opened={panel === 'people'} onClose={() => setPanel(null)} position="right" title={`Pessoas (${call.people.length})`} zIndex={300} size="sm">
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
                    <Button size="xs" h={36} loading={busyKey === w.key} onClick={() => void answer(w.key, true)}>
                      Aceitar
                    </Button>
                    <Button size="xs" h={36} variant="default" disabled={busyKey === w.key} onClick={() => void answer(w.key, false)}>
                      Recusar
                    </Button>
                  </Group>
                </Group>
              ))}
            </Stack>
          )}
          {hands.length > 0 && (
            <Stack gap="xs">
              <Text fw={600} size="sm">
                Mãos levantadas (na ordem)
              </Text>
              {hands.map((p, i) => (
                <Group key={p.identity} justify="space-between" wrap="nowrap" gap="xs">
                  <Text size="sm" truncate>
                    {i + 1}. ✋ {p.local ? 'Você' : p.name}
                  </Text>
                  {(p.local || join.canManage) && (
                    <Button size="xs" h={36} variant="default" onClick={() => void (p.local ? call.toggleHand() : call.lowerHand(p.identity))}>
                      Abaixar
                    </Button>
                  )}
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
                <Group gap={4} wrap="nowrap">
                  {call.people.length > 1 && (
                    <Tooltip label={isPinned({ identity: p.identity, screen: false }) ? 'Tirar do destaque' : 'Destacar'}>
                      <ActionIcon
                        variant={isPinned({ identity: p.identity, screen: false }) ? 'filled' : 'subtle'}
                        className="touch-target"
                        onClick={() => togglePin({ identity: p.identity, screen: false })}
                        aria-label={isPinned({ identity: p.identity, screen: false }) ? `Tirar ${p.name} do destaque` : `Destacar ${p.name}`}
                      >
                        <IconPin size={18} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                  {canRemove(p) && (
                    <Tooltip label="Tirar da chamada">
                      <ActionIcon variant="subtle" color="red" className="touch-target" loading={busyKey === p.identity} onClick={() => void act(p.identity, () => actions!.remove(p.identity))} aria-label={`Tirar ${p.name} da chamada`}>
                        <IconUserMinus size={18} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                </Group>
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

      <Drawer opened={panel === 'background'} onClose={() => setPanel(null)} position="bottom" title="Fundo" zIndex={300} size="auto">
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
