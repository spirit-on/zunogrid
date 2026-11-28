import { SLICE_COLORS } from './wheel';

/* Sons curtos gerados na hora (Web Audio): nada de arquivo de áudio no index.html. */

let audio: AudioContext | null = null;

function context(): AudioContext | null {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    return audio;
  } catch {
    return null;
  }
}

/** Prepara o áudio dentro do gesto da pessoa (o navegador só libera som depois de um toque/clique). */
export const unlockAudio = () => void context();

function beep(frequency: number, start: number, length: number, volume: number, type: OscillatorType) {
  const ctx = context();
  if (!ctx) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

/** "Tique" de cada fatia que passa pelo marcador. */
export const playTick = () => beep(1400, 0, 0.035, 0.08, 'square');

/** Acorde curto do resultado. */
export function playWin() {
  beep(660, 0, 0.18, 0.12, 'triangle');
  beep(880, 0.1, 0.22, 0.12, 'triangle');
  beep(1320, 0.2, 0.35, 0.1, 'triangle');
}

/* Confete: um canvas por cima da tela, por ~2,5 s. */

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function confetti() {
  if (prefersReducedMotion()) return;
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '1000' });
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas.remove();
  ctx.scale(dpr, dpr);

  const pieces = Array.from({ length: Math.min(160, Math.round(w / 6)) }, () => ({
    x: w / 2 + (Math.random() - 0.5) * w * 0.3,
    y: h * 0.45,
    vx: (Math.random() - 0.5) * 14,
    vy: -6 - Math.random() * 12,
    size: 6 + Math.random() * 6,
    spin: (Math.random() - 0.5) * 0.4,
    angle: Math.random() * Math.PI,
    color: SLICE_COLORS[Math.floor(Math.random() * SLICE_COLORS.length)]!.fill,
  }));
  const started = performance.now();
  const frame = (t: number) => {
    const elapsed = t - started;
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = Math.max(0, 1 - elapsed / 2500);
    for (const p of pieces) {
      p.vy += 0.35;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.angle += p.spin;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    if (elapsed < 2500) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
