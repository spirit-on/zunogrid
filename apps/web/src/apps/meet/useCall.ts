import {
  ConnectionState,
  DisconnectReason,
  LocalAudioTrack,
  LocalVideoTrack,
  Participant,
  Room,
  RoomEvent,
  ScreenSharePresets,
  Track,
  VideoPresets,
  type TrackPublication,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MEET_CHAT_MAX, MEET_REACTIONS, MEET_TOPIC, type MeetSignal, type MeetingJoin, type MeetingParticipantMeta } from '@smarthub/shared';
import { HORN, HORN_COOLDOWN_MS, playSound, preloadSounds } from './sounds';
import { fromWire, toWire, type CallTimer } from './timer';
import { applyBackground, type BackgroundChoice } from './background';

export interface CallPerson {
  identity: string;
  name: string;
  guest: boolean;
  host: boolean;
  /** Mão levantada desde (ms); null = abaixada. */
  hand: number | null;
  /** 0–1. */
  level: number;
  local: boolean;
  speaking: boolean;
  micOn: boolean;
  camera: TrackPublication | null;
  screen: TrackPublication | null;
  /** Quando entrou na sala (ms, pelo servidor do LiveKit). */
  joinedAt: number | null;
}

export interface LocalMedia {
  audio: LocalAudioTrack | null;
  video: LocalVideoTrack | null;
  micOn: boolean;
  camOn: boolean;
  background: BackgroundChoice;
}

export type CallEnd = 'left' | 'removed' | 'ended' | 'full' | 'failed';

const metaOf = (p: Participant): MeetingParticipantMeta => {
  try {
    const meta = JSON.parse(p.metadata || '{}') as Partial<MeetingParticipantMeta>;
    return { guest: !!meta.guest, host: !!meta.host };
  } catch {
    return { guest: false, host: false };
  }
};

export interface ChatLine {
  id: number;
  identity: string;
  name: string;
  text: string;
  at: number;
  mine: boolean;
}

export interface FloatingReaction {
  id: number;
  emoji: string;
  name: string;
}

let nextId = 1;

function personOf(p: Participant, local: boolean, hands: Map<string, number>): CallPerson {
  const meta = metaOf(p);
  const camera = p.getTrackPublication(Track.Source.Camera) ?? null;
  const screen = p.getTrackPublication(Track.Source.ScreenShare) ?? null;
  return {
    identity: p.identity,
    name: p.name || 'Participante',
    guest: meta.guest,
    host: meta.host,
    hand: hands.get(p.identity) ?? null,
    level: p.audioLevel,
    local,
    speaking: p.isSpeaking,
    micOn: p.isMicrophoneEnabled,
    camera: camera && camera.track && !camera.isMuted ? camera : null,
    screen: screen && screen.track && !screen.isMuted ? screen : null,
    joinedAt: p.joinedAt?.getTime() ?? null,
  };
}

/**
 * Chamada no LiveKit: conecta com o token do servidor, publica as faixas da prévia e mantém a lista de pessoas.
 * Toda mudança de sala vira um novo `people` (a tela redesenha pelo estado, não por eventos).
 */
export function useCall(join: MeetingJoin, media: LocalMedia) {
  const roomRef = useRef<Room | null>(null);
  const [people, setPeople] = useState<CallPerson[]>([]);
  const [state, setState] = useState<ConnectionState>(ConnectionState.Connecting);
  const [ended, setEnded] = useState<CallEnd | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(media.micOn && !!media.audio);
  const [camOn, setCamOn] = useState(media.camOn && !!media.video);
  const [sharing, setSharing] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [background, setBackgroundState] = useState<BackgroundChoice>(media.background);
  const hands = useRef(new Map<string, number>());
  /** Última buzina de cada pessoa (a minha em `me`): uma a cada `HORN_COOLDOWN_MS`. */
  const horns = useRef(new Map<string, number>());
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  /** Cronômetro compartilhado (o ref serve para reenviar a quem entra). */
  const [timer, setTimerState] = useState<CallTimer | null>(null);
  const timerRef = useRef<CallTimer | null>(null);
  /** Última pessoa (de fora) que falou: vai para a tela grande no modo "quem fala". */
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    const list = [personOf(room.localParticipant, true, hands.current), ...[...room.remoteParticipants.values()].map((p) => personOf(p, false, hands.current))];
    setPeople(list);
    setSharing(room.localParticipant.isScreenShareEnabled);
  }, []);

  const sendTo = useCallback(async (room: Room, signal: MeetSignal, to?: string[]) => {
    const data = new TextEncoder().encode(JSON.stringify(signal));
    await room.localParticipant.publishData(data, { reliable: true, topic: MEET_TOPIC, destinationIdentities: to });
  }, []);

  const showReaction = useCallback((emoji: string, name: string, sound: boolean) => {
    const id = nextId++;
    setReactions((list) => [...list.slice(-24), { id, emoji, name }]);
    window.setTimeout(() => setReactions((list) => list.filter((r) => r.id !== id)), 4600);
    if (sound) playSound(emoji);
  }, []);

  const receive = useCallback(
    (room: Room, signal: MeetSignal, from: Participant) => {
      const name = from.name || 'Participante';
      if (signal.t === 'chat' && typeof signal.text === 'string' && signal.text.trim()) {
        setChat((list) => [...list.slice(-199), { id: nextId++, identity: from.identity, name, text: signal.text.slice(0, MEET_CHAT_MAX), at: Date.now(), mine: false }]);
        playSound('chat');
      } else if (signal.t === 'react' && (MEET_REACTIONS as readonly string[]).includes(signal.emoji)) {
        if (signal.emoji === HORN) {
          // Folga para o atraso da rede; quem burla o próprio limite continua limitado aqui.
          const last = horns.current.get(from.identity) ?? -Infinity;
          if (Date.now() - last < HORN_COOLDOWN_MS * 0.75) return;
          horns.current.set(from.identity, Date.now());
        }
        showReaction(signal.emoji, name, signal.silent !== true);
      } else if (signal.t === 'hand') {
        if (typeof signal.at === 'number') {
          if (!hands.current.has(from.identity)) playSound('hand');
          hands.current.set(from.identity, signal.at);
        } else hands.current.delete(from.identity);
        refresh();
      } else if (signal.t === 'timer' && !metaOf(from).guest) {
        // Convidado não mexe no cronômetro (o `guest` vem assinado pelo servidor no token).
        const next = signal.timer === null ? null : fromWire(signal.timer);
        if (signal.timer !== null && !next) return;
        timerRef.current = next;
        setTimerState(next);
      } else if (signal.t === 'lower' && signal.who === room.localParticipant.identity && metaOf(from).host) {
        hands.current.delete(room.localParticipant.identity);
        void sendTo(room, { t: 'hand', at: null });
        refresh();
      }
    },
    [refresh, sendTo, showReaction],
  );

  useEffect(() => {
    const room = new Room({
      // Pede a camada pelo dobro do tamanho do quadro na tela: em tela comum o padrão (1×) pegava a camada baixa e o
      // vídeo ficava borrado.
      adaptiveStream: { pixelDensity: 2 },
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      publishDefaults: {
        simulcast: true,
        videoCodec: 'vp8',
        // Câmera em 720p com mais folga (o padrão do LiveKit é 1,7 Mbps) e camadas de 180p/360p para quem está mal de rede.
        videoEncoding: { maxBitrate: 2_500_000, maxFramerate: 30 },
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        // Tela: 1080p a 15 qps com até 4 Mbps (o padrão é 2,5 Mbps).
        screenShareEncoding: { maxBitrate: 4_000_000, maxFramerate: 15 },
      },
    });
    roomRef.current = room;
    const events = [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.ActiveSpeakersChanged,
      RoomEvent.ParticipantNameChanged,
      RoomEvent.ParticipantMetadataChanged,
    ] as const;
    for (const e of events) room.on(e, refresh);
    // Áudio das outras pessoas: um <audio> por faixa (o navegador mistura), fora da árvore do React.
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) {
        const el = track.attach();
        el.style.display = 'none';
        document.body.appendChild(el);
      }
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) track.detach().forEach((el) => el.remove());
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
      const other = speakers.find((p) => p.identity !== room.localParticipant.identity);
      if (other) setLastSpeaker(other.identity);
    });
    // Mensagens das outras telas (o LiveKit carimba quem mandou: `from` é confiável).
    room.on(RoomEvent.DataReceived, (payload: Uint8Array, from?: Participant, _kind?: unknown, topic?: string) => {
      if (topic !== MEET_TOPIC || !from) return;
      let signal: MeetSignal;
      try {
        signal = JSON.parse(new TextDecoder().decode(payload)) as MeetSignal;
      } catch {
        return;
      }
      receive(room, signal, from);
    });
    room.on(RoomEvent.ParticipantConnected, (p: Participant) => {
      playSound('join');
      // Quem chega não viu minha mão levantar: conto só para essa pessoa.
      const mine = hands.current.get(room.localParticipant.identity);
      if (mine) void sendTo(room, { t: 'hand', at: mine }, [p.identity]);
      // O cronômetro também (todo membro que o tem manda; chegar repetido não muda nada).
      if (timerRef.current && !metaOf(room.localParticipant).guest) void sendTo(room, { t: 'timer', timer: toWire(timerRef.current) }, [p.identity]);
    });
    room.on(RoomEvent.ParticipantDisconnected, (p: Participant) => {
      playSound('leave');
      hands.current.delete(p.identity);
    });
    room.on(RoomEvent.ConnectionStateChanged, setState);
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
    room.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
      // Sair (botão) ou desmontar a tela: não é queda. Vale por sala (o modo estrito do React monta duas vezes).
      if (closed || reason === DisconnectReason.CLIENT_INITIATED) return;
      setEnded(
        reason === DisconnectReason.PARTICIPANT_REMOVED
          ? 'removed'
          : reason === DisconnectReason.ROOM_DELETED
            ? 'ended'
            : reason === DisconnectReason.JOIN_FAILURE
              ? 'full'
              : 'failed',
      );
    });

    let cancelled = false;
    let closed = false;
    (async () => {
      try {
        await room.connect(join.url, join.token);
        if (cancelled) return;
        preloadSounds();
        playSound('join');
        if (media.audio) {
          await room.localParticipant.publishTrack(media.audio, { source: Track.Source.Microphone });
          if (!media.micOn) await media.audio.mute();
        }
        if (media.video) {
          await room.localParticipant.publishTrack(media.video, { source: Track.Source.Camera });
          if (!media.camOn) await media.video.mute();
        }
        setAudioBlocked(!room.canPlaybackAudio);
        refresh();
      } catch (err) {
        if (cancelled) return;
        console.error('[reunioes] conectar', err);
        const message = err instanceof Error ? err.message : '';
        if (/full|max/i.test(message)) setEnded('full');
        else {
          setError('Não foi possível entrar na chamada. Confira sua internet e tente de novo.');
          setEnded('failed');
        }
      }
    })();

    return () => {
      cancelled = true;
      closed = true;
      room.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach((pub) => pub.track?.detach().forEach((el) => el.remove())));
      void room.disconnect(false);
      if (roomRef.current === room) roomRef.current = null;
    };
    // A sala vive enquanto o token for o mesmo (as faixas da prévia entram uma vez).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [join.token]);

  const toggleMic = useCallback(async () => {
    const track = media.audio;
    if (!track) return;
    if (track.isMuted) await track.unmute();
    else await track.mute();
    setMicOn(!track.isMuted);
    refresh();
  }, [media.audio, refresh]);

  const toggleCam = useCallback(async () => {
    const track = media.video;
    if (!track) {
      // Entrou sem câmera (ex.: canal de voz, direto): o LiveKit abre e publica a câmera agora (ou para).
      const room = roomRef.current;
      if (!room) return;
      const on = !room.localParticipant.isCameraEnabled;
      await room.localParticipant.setCameraEnabled(on, { resolution: VideoPresets.h720.resolution, facingMode: 'user' });
      setCamOn(on);
      refresh();
      return;
    }
    if (track.isMuted) await track.unmute();
    else await track.mute();
    setCamOn(!track.isMuted);
    refresh();
  }, [media.video, refresh]);

  /** Celular: alterna entre a câmera da frente e a de trás. */
  const flipCamera = useCallback(async () => {
    const track = media.video;
    if (!track) return;
    const facing = track.mediaStreamTrack.getSettings().facingMode === 'environment' ? 'user' : 'environment';
    await track.restartTrack({ facingMode: facing });
    refresh();
  }, [media.video, refresh]);

  const toggleScreen = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      // Com o som do que é compartilhado (aba no Chrome/Edge; sistema inteiro no Windows); sem eco da própria aba.
      await room.localParticipant.setScreenShareEnabled(
        !room.localParticipant.isScreenShareEnabled,
        {
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          systemAudio: 'include',
          suppressLocalAudioPlayback: true,
          selfBrowserSurface: 'exclude',
          resolution: ScreenSharePresets.h1080fps15.resolution,
          // Texto nítido: o navegador prioriza a resolução (não a fluidez) ao codificar a tela.
          contentHint: 'detail',
        },
        { screenShareEncoding: { maxBitrate: 4_000_000, maxFramerate: 15 }, degradationPreference: 'maintain-resolution' },
      );
    } catch (err) {
      // Cancelar a escolha da tela também cai aqui.
      if (!(err instanceof Error && /Permission|NotAllowed|cancel/i.test(err.name + err.message))) console.error('[reunioes] tela', err);
    }
    refresh();
  }, [refresh]);

  const setBackground = useCallback(
    async (choice: BackgroundChoice) => {
      if (!media.video) return;
      await applyBackground(media.video, choice);
      setBackgroundState(choice);
    },
    [media.video],
  );

  const sendChat = useCallback(
    async (text: string) => {
      const room = roomRef.current;
      const clean = text.trim().slice(0, MEET_CHAT_MAX);
      if (!room || !clean) return;
      await sendTo(room, { t: 'chat', text: clean });
      setChat((list) => [...list.slice(-199), { id: nextId++, identity: room.localParticipant.identity, name: room.localParticipant.name || 'Você', text: clean, at: Date.now(), mine: true }]);
    },
    [sendTo],
  );

  const react = useCallback(
    /** `silent`: quem reage escolheu não tocar o som (em ninguém). */
    async (emoji: string, silent = false) => {
      const room = roomRef.current;
      if (!room) return;
      if (emoji === HORN) {
        if (Date.now() - (horns.current.get('me') ?? -Infinity) < HORN_COOLDOWN_MS) return;
        horns.current.set('me', Date.now());
      }
      showReaction(emoji, 'Você', !silent);
      await sendTo(room, silent ? { t: 'react', emoji, silent: true } : { t: 'react', emoji });
    },
    [sendTo, showReaction],
  );

  const toggleHand = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const me = room.localParticipant.identity;
    const at = hands.current.has(me) ? null : Date.now();
    if (at) hands.current.set(me, at);
    else hands.current.delete(me);
    refresh();
    await sendTo(room, { t: 'hand', at });
  }, [refresh, sendTo]);

  /** Quem gerencia a sala abaixa a mão de outra pessoa (a tela dela confere `host` antes de obedecer). */
  const lowerHand = useCallback(
    async (identity: string) => {
      const room = roomRef.current;
      if (!room) return;
      await sendTo(room, { t: 'lower', who: identity }, [identity]);
    },
    [sendTo],
  );

  /** Liga, pausa, zera ou tira o cronômetro de todos (só membros: a tela dos outros ignora convidados). */
  const setTimer = useCallback(
    async (next: CallTimer | null) => {
      const room = roomRef.current;
      if (!room) return;
      timerRef.current = next;
      setTimerState(next);
      await sendTo(room, { t: 'timer', timer: next ? toWire(next) : null });
    },
    [sendTo],
  );

  const leave = useCallback(async () => {
    playSound('leave');
    await roomRef.current?.disconnect(true);
    setEnded('left');
  }, []);

  const startAudio = useCallback(async () => {
    await roomRef.current?.startAudio();
    setAudioBlocked(false);
  }, []);

  return {
    people,
    state,
    ended,
    error,
    micOn,
    camOn,
    sharing,
    audioBlocked,
    background,
    chat,
    reactions,
    lastSpeaker,
    toggleMic,
    toggleCam,
    flipCamera,
    toggleScreen,
    setBackground,
    sendChat,
    react,
    toggleHand,
    lowerHand,
    timer,
    setTimer,
    leave,
    startAudio,
  };
}

export type CallControls = ReturnType<typeof useCall>;

/** Prévia: pede câmera e microfone. O que for negado fica de fora (entra sem). */
export async function openLocalMedia(): Promise<{ audio: LocalAudioTrack | null; video: LocalVideoTrack | null; problem: string | null }> {
  const { createLocalAudioTrack, createLocalVideoTrack } = await import('livekit-client');
  let audio: LocalAudioTrack | null = null;
  let video: LocalVideoTrack | null = null;
  const problems: string[] = [];
  try {
    audio = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  } catch {
    problems.push('microfone');
  }
  try {
    video = await createLocalVideoTrack({ resolution: VideoPresets.h720.resolution, facingMode: 'user' });
  } catch {
    problems.push('câmera');
  }
  return {
    audio,
    video,
    problem: problems.length ? `Sem acesso a ${problems.join(' e ')}. Confira a permissão do navegador (o cadeado na barra de endereço).` : null,
  };
}
