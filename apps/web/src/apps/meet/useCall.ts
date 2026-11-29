import {
  ConnectionState,
  DisconnectReason,
  LocalAudioTrack,
  LocalVideoTrack,
  Participant,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  type TrackPublication,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MeetingJoin, MeetingParticipantMeta } from '@smarthub/shared';
import { applyBackground, type BackgroundChoice } from './background';

export interface CallPerson {
  identity: string;
  name: string;
  guest: boolean;
  local: boolean;
  speaking: boolean;
  micOn: boolean;
  camera: TrackPublication | null;
  screen: TrackPublication | null;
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
    return { guest: !!(JSON.parse(p.metadata || '{}') as MeetingParticipantMeta).guest };
  } catch {
    return { guest: false };
  }
};

function personOf(p: Participant, local: boolean): CallPerson {
  const camera = p.getTrackPublication(Track.Source.Camera) ?? null;
  const screen = p.getTrackPublication(Track.Source.ScreenShare) ?? null;
  return {
    identity: p.identity,
    name: p.name || 'Participante',
    guest: metaOf(p).guest,
    local,
    speaking: p.isSpeaking,
    micOn: p.isMicrophoneEnabled,
    camera: camera && camera.track && !camera.isMuted ? camera : null,
    screen: screen && screen.track && !screen.isMuted ? screen : null,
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

  const refresh = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    const list = [personOf(room.localParticipant, true), ...[...room.remoteParticipants.values()].map((p) => personOf(p, false))];
    setPeople(list);
    setSharing(room.localParticipant.isScreenShareEnabled);
  }, []);

  useEffect(() => {
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      publishDefaults: { simulcast: true, videoCodec: 'vp8' },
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
    if (!track) return;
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
      await room.localParticipant.setScreenShareEnabled(!room.localParticipant.isScreenShareEnabled, { audio: false });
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

  const leave = useCallback(async () => {
    await roomRef.current?.disconnect(true);
    setEnded('left');
  }, []);

  const startAudio = useCallback(async () => {
    await roomRef.current?.startAudio();
    setAudioBlocked(false);
  }, []);

  return { people, state, ended, error, micOn, camOn, sharing, audioBlocked, background, toggleMic, toggleCam, flipCamera, toggleScreen, setBackground, leave, startAudio };
}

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
