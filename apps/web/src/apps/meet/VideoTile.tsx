import { Avatar } from '@mantine/core';
import { IconMicrophoneOff, IconScreenShare } from '@tabler/icons-react';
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

/** Quadro de uma pessoa (ou da tela que ela compartilha). */
export function VideoTile({ person, screen }: { person: CallPerson; screen?: boolean }) {
  const publication: TrackPublication | null = screen ? person.screen : person.camera;
  const track = publication?.track ?? null;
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
      <div className={classes.label}>
        {screen && <IconScreenShare size={14} aria-hidden />}
        {!screen && !person.micOn && <IconMicrophoneOff size={14} aria-label="Microfone desligado" />}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {screen ? `Tela de ${person.local ? 'você' : person.name}` : person.local ? `${person.name} (você)` : person.name}
          {!screen && person.guest ? ' · convidado' : ''}
        </span>
      </div>
    </div>
  );
}
