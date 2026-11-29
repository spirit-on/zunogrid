import { MEET_TIMER_MAX_MS, type MeetTimer } from '@smarthub/shared';

/**
 * Cronômetro da chamada como cada tela guarda: rodando, vale `startedAt` (no relógio deste aparelho, o instante em que o
 * tempo corrido era zero); parado, vale `elapsedMs`. Na rede vai o tempo corrido (`MeetTimer`), que não depende de os
 * relógios dos aparelhos baterem.
 */
export interface CallTimer {
  mode: 'up' | 'down';
  durationMs: number;
  running: boolean;
  startedAt: number;
  elapsedMs: number;
  by: string;
}

export const elapsedOf = (t: CallTimer, now = Date.now()) => Math.min(MEET_TIMER_MAX_MS, Math.max(0, t.running ? now - t.startedAt : t.elapsedMs));

/** O que a tela mostra: tempo corrido (`up`) ou o que falta (`down`, para em zero). */
export const shownOf = (t: CallTimer, now = Date.now()) => (t.mode === 'down' ? Math.max(0, t.durationMs - elapsedOf(t, now)) : elapsedOf(t, now));

export const finishedOf = (t: CallTimer, now = Date.now()) => t.mode === 'down' && elapsedOf(t, now) >= t.durationMs;

export function toWire(t: CallTimer, now = Date.now()): MeetTimer {
  return { mode: t.mode, durationMs: t.durationMs, elapsedMs: Math.round(elapsedOf(t, now)), running: t.running, by: t.by };
}

const okMs = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= MEET_TIMER_MAX_MS;

/** Confere o que chegou de outra tela (qualquer um pode mandar qualquer coisa pelo LiveKit). */
export function fromWire(w: unknown, now = Date.now()): CallTimer | null {
  if (!w || typeof w !== 'object') return null;
  const t = w as Partial<MeetTimer>;
  if (t.mode !== 'up' && t.mode !== 'down') return null;
  if (!okMs(t.elapsedMs, 0) || typeof t.running !== 'boolean') return null;
  if (t.mode === 'down' && !okMs(t.durationMs, 1000)) return null;
  return {
    mode: t.mode,
    durationMs: t.mode === 'down' ? Math.round(t.durationMs!) : 0,
    running: t.running,
    startedAt: now - t.elapsedMs,
    elapsedMs: t.elapsedMs,
    by: typeof t.by === 'string' ? t.by.slice(0, 60) : '',
  };
}

export function startTimer(mode: 'up' | 'down', durationMs: number, by: string, now = Date.now()): CallTimer {
  return { mode, durationMs: mode === 'down' ? durationMs : 0, running: true, startedAt: now, elapsedMs: 0, by };
}

export function pauseTimer(t: CallTimer, by: string, now = Date.now()): CallTimer {
  return { ...t, running: false, elapsedMs: elapsedOf(t, now), by };
}

export function resumeTimer(t: CallTimer, by: string, now = Date.now()): CallTimer {
  return { ...t, running: true, startedAt: now - t.elapsedMs, by };
}

/** 05:09, ou 1:05:09 a partir de uma hora. `ceil`: arredonda o segundo para cima (o regressivo mostra 00:01 até acabar de verdade). */
export function formatClock(ms: number, ceil = false): string {
  const total = ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}
