import { Text, UnstyledButton, useComputedColorScheme } from '@mantine/core';
import type { WheelEntry } from '@smarthub/shared';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { playTick, prefersReducedMotion, unlockAudio } from './effects';
import { randomIndex, randomUnit, sliceColor } from './wheel';
import classes from './wheel.module.css';

export interface SpinWheelHandle {
  spin(): void;
}

interface Props {
  /** Só quem está na roleta (os de fora não entram). */
  entries: WheelEntry[];
  /** Segundos. */
  duration: number;
  sound: boolean;
  onSpinStart(): void;
  onResult(entry: WheelEntry): void;
}

const FONT = '600 {size}px "IBM Plex Sans", system-ui, sans-serif';
const font = (size: number) => FONT.replace('{size}', size.toFixed(1));
/** Desaceleração longa, como uma roleta de verdade perdendo força. */
const ease = (t: number) => 1 - Math.pow(1 - t, 3.6);
const norm = (deg: number) => ((deg % 360) + 360) % 360;

/** Corta o texto com reticências até caber em `max` px. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= max) low = mid;
    else high = mid - 1;
  }
  return low ? `${text.slice(0, low)}…` : '';
}

function draw(canvas: HTMLCanvasElement, entries: WheelEntry[], size: number, dark: boolean) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx || !size) return;
  ctx.scale(dpr, dpr);
  const r = size / 2;
  const rim = Math.max(3, size * 0.012);
  const inner = r - rim;
  ctx.translate(r, r);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = dark ? '#2e2e2e' : '#ffffff';
  ctx.fill();

  const n = entries.length;
  if (!n) {
    ctx.beginPath();
    ctx.arc(0, 0, inner, 0, Math.PI * 2);
    ctx.fillStyle = dark ? '#3a3a3a' : '#ececf1';
    ctx.fill();
    return;
  }

  const slice = (Math.PI * 2) / n;
  // A fatia 0 começa no topo (onde fica o marcador) e as seguintes vêm no sentido horário.
  const top = -Math.PI / 2;
  for (let i = 0; i < n; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, inner, top + i * slice, top + (i + 1) * slice);
    ctx.closePath();
    ctx.fillStyle = sliceColor(i, n).fill;
    ctx.fill();
    if (n > 1 && n <= 80) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(1, size * 0.003);
      ctx.stroke();
    }
  }

  // Nomes ao longo do raio, encostados na borda.
  const textStart = r * 0.24;
  const textEnd = inner - r * 0.06;
  const arcAtText = (2 * Math.PI * r * 0.66) / n;
  const size_ = Math.min(r * 0.085, arcAtText * 0.55, 26);
  if (size_ >= 8) {
    ctx.font = font(size_);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const text = fit(ctx, entries[i]!.label, textEnd - textStart);
      if (!text) continue;
      ctx.save();
      ctx.rotate(top + (i + 0.5) * slice);
      ctx.fillStyle = sliceColor(i, n).text;
      ctx.fillText(text, textEnd, 0);
      ctx.restore();
    }
  }
}

/**
 * A roleta: desenhada uma vez num canvas, que gira por CSS (barato mesmo com 200 nomes). O vencedor é sorteado
 * antes do giro (gerador criptográfico) e a roleta para dentro da fatia dele, longe das bordas.
 */
export const SpinWheel = forwardRef<SpinWheelHandle, Props>(function SpinWheel({ entries, duration, sound, onSpinStart, onResult }, ref) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const rotation = useRef(0);
  const frame = useRef(0);
  const busy = useRef(false);
  const [spinning, setSpinning] = useState(false);
  const [size, setSize] = useState(0);
  const dark = useComputedColorScheme('light') === 'dark';
  // Os callbacks mudam a cada render; o giro em andamento usa sempre os mais novos.
  const latest = useRef({ entries, duration, sound, onSpinStart, onResult });
  latest.current = { entries, duration, sound, onSpinStart, onResult };

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => setSize(Math.floor(entry!.contentRect.width)));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // A fonte embutida pode chegar depois do primeiro desenho.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    void document.fonts?.ready.then(() => setFontsReady(true));
  }, []);

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, entries, size, dark);
  }, [entries, size, dark, fontsReady]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const setRotation = (deg: number) => {
    rotation.current = deg;
    if (canvasRef.current) canvasRef.current.style.transform = `rotate(${deg}deg)`;
  };

  const spin = () => {
    const { entries: list, duration: seconds } = latest.current;
    if (busy.current || !list.length) return;
    busy.current = true;
    unlockAudio();
    const n = list.length;
    const sliceDeg = 360 / n;
    const winner = randomIndex(n);
    const reduced = prefersReducedMotion();
    const total = reduced ? 900 : seconds * 1000;
    const turns = reduced ? 1 : Math.max(3, Math.round(seconds * 1.4));
    // Ângulo (no desenho) onde o marcador vai parar: dentro da fatia, nunca colado na divisa.
    const target = (winner + 0.15 + randomUnit() * 0.7) * sliceDeg;
    const start = rotation.current;
    const end = start + turns * 360 + norm(-target - start);
    let lastSlice = Math.floor(norm(-start) / sliceDeg);
    let lastTick = 0;
    const began = performance.now();
    setSpinning(true);
    latest.current.onSpinStart();

    const step = (now: number) => {
      const t = Math.min(1, (now - began) / total);
      const deg = start + (end - start) * ease(t);
      setRotation(deg);
      const current = Math.floor(norm(-deg) / sliceDeg);
      if (current !== lastSlice) {
        lastSlice = current;
        if (now - lastTick > 45) {
          lastTick = now;
          if (latest.current.sound) playTick();
          if (!reduced) pointerRef.current?.animate([{ rotate: '0deg' }, { rotate: '-22deg' }, { rotate: '0deg' }], { duration: 140 });
        }
      }
      if (t < 1) {
        frame.current = requestAnimationFrame(step);
        return;
      }
      setRotation(norm(end));
      busy.current = false;
      setSpinning(false);
      latest.current.onResult(list[winner]!);
    };
    frame.current = requestAnimationFrame(step);
  };

  useImperativeHandle(ref, () => ({ spin }));

  return (
    <div ref={stageRef} className={classes.stage}>
      <canvas ref={canvasRef} className={classes.disc} aria-hidden="true" onClick={spin} style={{ transform: `rotate(${rotation.current}deg)` }} />
      <div ref={pointerRef} className={classes.pointer} aria-hidden="true" />
      {!entries.length ? (
        <div className={classes.empty}>
          <Text size="sm" c="dimmed" fw={500}>
            Adicione nomes à lista para girar
          </Text>
        </div>
      ) : (
      <UnstyledButton
        className={classes.hub}
        onClick={spin}
        disabled={spinning}
        aria-label="Girar a roleta"
      >
        {spinning ? '…' : 'Girar'}
      </UnstyledButton>
      )}
    </div>
  );
});
