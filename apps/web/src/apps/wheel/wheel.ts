import { WHEEL_LIMITS, type WheelEntry } from '@smarthub/shared';

/** Cores das fatias (paleta da Spiriton) e a cor do texto que fica legível em cada uma. */
export const SLICE_COLORS = [
  { fill: '#6a2bbd', text: '#ffffff' },
  { fill: '#ffc21a', text: '#2f0f5c' },
  { fill: '#1ec8a5', text: '#0f2f29' },
  { fill: '#ff6b57', text: '#ffffff' },
  { fill: '#3b9bff', text: '#ffffff' },
  { fill: '#e0539b', text: '#ffffff' },
  { fill: '#2f0f5c', text: '#ffffff' },
] as const;

/** Cor da fatia `i` de `n`, sem a última repetir a cor da primeira (elas se encostam). */
export function sliceColor(i: number, n: number) {
  const len = SLICE_COLORS.length;
  let index = i % len;
  if (n > 1 && i === n - 1 && index === 0) index = 1 + ((i - 1) % (len - 1));
  return SLICE_COLORS[index]!;
}

/** Inteiro uniforme em [0, n) com o gerador criptográfico do navegador (sem viés de módulo). */
export function randomIndex(n: number): number {
  if (n <= 1) return 0;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0]! < limit) return buffer[0]! % n;
  }
}

/** Número em [0, 1) do gerador criptográfico. */
export const randomUnit = () => randomIndex(1_000_000) / 1_000_000;

export const newEntryId = () => crypto.randomUUID();

export const cleanLabel = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, WHEEL_LIMITS.label);

/** Texto da caixa de nomes: só quem está na roleta, um por linha. */
export const entriesText = (entries: WheelEntry[]) =>
  entries
    .filter((e) => !e.out)
    .map((e) => e.label)
    .join('\n');

/**
 * Aplica o texto digitado aos nomes que estão na roleta. Linhas iguais às de antes mantêm o id (os resultados e a
 * marca de "fora" não se perdem); quem está fora da roleta continua como estava.
 */
export function applyText(text: string, entries: WheelEntry[]): WheelEntry[] {
  const pool = new Map<string, WheelEntry[]>();
  for (const e of entries) {
    if (e.out) continue;
    pool.set(e.label, [...(pool.get(e.label) ?? []), e]);
  }
  const active = text
    .split('\n')
    .map(cleanLabel)
    .filter(Boolean)
    .map((label) => pool.get(label)?.shift() ?? { id: newEntryId(), label, out: false });
  return [...active, ...entries.filter((e) => e.out)];
}

/** Embaralha (Fisher–Yates) só quem está na roleta. */
export function shuffled(entries: WheelEntry[]): WheelEntry[] {
  const active = entries.filter((e) => !e.out);
  for (let i = active.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [active[i], active[j]] = [active[j]!, active[i]!];
  }
  return [...active, ...entries.filter((e) => e.out)];
}

export function sortedByName(entries: WheelEntry[]): WheelEntry[] {
  const active = entries.filter((e) => !e.out).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  return [...active, ...entries.filter((e) => e.out)];
}

/** Acrescenta os nomes que ainda não estão na lista (sem diferenciar maiúsculas). */
export function withNames(entries: WheelEntry[], names: string[]): WheelEntry[] {
  const have = new Set(entries.map((e) => e.label.toLowerCase()));
  const added = names
    .map(cleanLabel)
    .filter((n) => n && !have.has(n.toLowerCase()))
    .map((label) => ({ id: newEntryId(), label, out: false }));
  return [...entries.filter((e) => !e.out), ...added, ...entries.filter((e) => e.out)].slice(0, WHEEL_LIMITS.entries);
}

/** Fundo `conic-gradient` com as cores das fatias (miniatura da roleta na lista). */
export function wheelGradient(count: number): string {
  const n = Math.max(1, Math.min(count, 24));
  if (count === 0) return 'var(--mantine-color-default-border)';
  const stops = Array.from({ length: n }, (_, i) => `${sliceColor(i, n).fill} ${(i * 360) / n}deg ${((i + 1) * 360) / n}deg`);
  return `conic-gradient(${stops.join(', ')})`;
}
