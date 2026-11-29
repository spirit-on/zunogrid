import { ActionIcon, Loader, Text, UnstyledButton } from '@mantine/core';
import { IconPlayerPauseFilled, IconPlayerPlayFilled } from '@tabler/icons-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDuration } from './format';
import classes from './chat.module.css';

/** Só um áudio toca por vez em toda a tela. */
let playing: HTMLAudioElement | null = null;

const SPEEDS = [1, 1.5, 2];
const FLAT = '4'.repeat(48);

interface Props {
  /** Busca o link (assinado) só quando a pessoa toca: áudio parado não baixa nada. */
  load(): Promise<string>;
  duration?: number;
  waveform?: string;
  /** Nome falado pelo leitor de tela ("mensagem de voz" ou o nome do arquivo). */
  label: string;
}

/**
 * Player de mensagem de voz/áudio: tocar/pausar, forma de onda que mostra o progresso e aceita toque/arraste para
 * pular, tempo e velocidade. O `<audio>` nativo fica escondido (no tema escuro ele some quase todo).
 */
export function AudioPlayer({ load, duration: declared, waveform, label }: Props) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [isPlaying, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(declared ?? 0);
  const [speed, setSpeed] = useState(1);
  const bars = (waveform || FLAT).split('').map((c) => parseInt(c, 16));
  const progress = duration ? Math.min(1, time / duration) : 0;

  useEffect(
    () => () => {
      const el = audio.current;
      if (el) {
        el.pause();
        if (playing === el) playing = null;
      }
    },
    [],
  );

  const ensure = async (): Promise<HTMLAudioElement | null> => {
    if (audio.current) return audio.current;
    setLoading(true);
    try {
      const el = new Audio();
      el.preload = 'auto';
      el.src = await load();
      el.playbackRate = speed;
      el.addEventListener('timeupdate', () => setTime(el.currentTime));
      el.addEventListener('play', () => setPlaying(true));
      el.addEventListener('pause', () => setPlaying(false));
      el.addEventListener('ended', () => {
        setPlaying(false);
        setTime(0);
        el.currentTime = 0;
      });
      el.addEventListener('durationchange', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
      });
      el.addEventListener('error', () => setError(true));
      audio.current = el;
      return el;
    } catch {
      setError(true);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const toggle = async () => {
    const el = await ensure();
    if (!el) return;
    if (!el.paused) return el.pause();
    if (playing && playing !== el) playing.pause();
    playing = el;
    try {
      await el.play();
    } catch {
      setError(true);
    }
  };

  const seekTo = async (fraction: number) => {
    if (!duration) return;
    const el = await ensure();
    if (!el) return;
    const target = Math.max(0, Math.min(1, fraction)) * duration;
    el.currentTime = target;
    setTime(target);
  };

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return (e.clientX - box.left) / box.width;
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!duration) return;
    const stepBy = (s: number) => void seekTo((time + s) / duration);
    if (e.key === 'ArrowRight') stepBy(5);
    else if (e.key === 'ArrowLeft') stepBy(-5);
    else if (e.key === ' ' || e.key === 'Enter') void toggle();
    else return;
    e.preventDefault();
  };

  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  return (
    <div className={classes.player}>
      <ActionIcon
        size={40}
        radius="sm"
        variant="filled"
        onClick={() => void toggle()}
        aria-label={isPlaying ? `Pausar ${label}` : `Tocar ${label}`}
        className="touch-target"
        disabled={error}
      >
        {loading ? <Loader size={16} color="white" /> : isPlaying ? <IconPlayerPauseFilled size={18} /> : <IconPlayerPlayFilled size={18} />}
      </ActionIcon>
      <div
        className={classes.wave}
        role="slider"
        tabIndex={0}
        aria-label={`Posição de ${label}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${formatDuration(time)} de ${formatDuration(duration)}`}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          void seekTo(fromPointer(e));
        }}
        onPointerMove={(e) => {
          if (e.buttons) void seekTo(fromPointer(e));
        }}
      >
        {bars.map((level, i) => (
          <span
            key={i}
            className={(i + 0.5) / bars.length <= progress ? classes.barPlayed : classes.bar}
            style={{ height: `${Math.max(12, (level / 15) * 100)}%` }}
          />
        ))}
      </div>
      <div className={classes.playerSide}>
        <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {error ? 'Erro' : formatDuration(isPlaying || time ? time : duration)}
        </Text>
        <UnstyledButton className={classes.speed} onClick={nextSpeed} aria-label={`Velocidade ${speed}×`}>
          {String(speed).replace('.', ',')}×
        </UnstyledButton>
      </div>
    </div>
  );
}
