import { ActionIcon, Avatar } from '@mantine/core';
import { IconMicrophoneOff, IconPin, IconPinnedOff, IconScreenShare } from '@tabler/icons-react';
import type { Track, TrackPublication } from 'livekit-client';
import { useEffect, useRef } from 'react';
import type { CallPerson } from './useCall';
import classes from './meet.module.css';

/** Liga a faixa de vídeo a um <video> enquanto o componente existir. */
export function TrackVideo({ track, mirror, contain }: { track: Track; mirror?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <video ref={ref} className={`${classes.video} ${mirror ? classes.mirror : ''} ${contain ? classes.contain : ''}`} autoPlay playsInline muted />;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** Três barrinhas que sobem com o volume de quem fala. */
export function VoiceBars({ level, active }: { level: number; active: boolean }) {
  const v = active ? Math.min(1, 0.35 + level * 2.5) : 0.15;
  return (
    <span className={classes.bars} aria-label={active ? 'Falando' : undefined} role={active ? 'img' : undefined}>
      {[0.6, 1, 0.75].map((k, i) => (
        <span key={i} style={{ transform: `scaleY(${Math.max(0.2, v * k)})` }} />
      ))}
    </span>
  );
}

/** Quadro de uma pessoa (ou da tela que ela compartilha). */
export function VideoTile({ person, screen, pinned, onPin }: { person: CallPerson; screen?: boolean; pinned?: boolean; onPin?: () => void }) {
  const publication: TrackPublication | null = screen ? person.screen : person.camera;
  const track = publication?.track ?? null;
  const label = screen ? `Tela de ${person.local ? 'você' : person.name}` : person.local ? `${person.name} (você)` : person.name;
  return (
    <div className={`${classes.tile} ${person.speaking && !screen ? classes.speaking : ''}`}>
      {track ? (
        <TrackVideo track={track} mirror={person.local && !screen} contain={screen} />
      ) : (
        <div className={classes.avatarWrap}>
          <Avatar size={64} radius="xl" color="brand" variant="filled">
            {initials(person.name)}
          </Avatar>
        </div>
      )}
      {!screen && person.hand && (
        <div className={classes.hand} aria-label={`${person.name} levantou a mão`} role="img">
          ✋
        </div>
      )}
      {onPin && (
        <ActionIcon
          className={`${classes.pin} touch-target`}
          variant="filled"
          color="dark"
          radius="xl"
          size={32}
          onClick={onPin}
          aria-label={pinned ? 'Tirar do destaque' : `Destacar ${label}`}
          aria-pressed={pinned}
        >
          {pinned ? <IconPinnedOff size={16} /> : <IconPin size={16} />}
        </ActionIcon>
      )}
      <div className={classes.label}>
        {screen && <IconScreenShare size={14} aria-hidden />}
        {!screen && (person.micOn ? <VoiceBars level={person.level} active={person.speaking} /> : <IconMicrophoneOff size={14} aria-label="Microfone desligado" />)}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
          {!screen && person.guest ? ' · convidado' : ''}
        </span>
      </div>
    </div>
  );
}
