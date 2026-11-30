/**
 * Sons da chamada. Aplauso (👏), risada (😂 e 🎉) e alerta (📢) são mp3 do Pixabay em `public/meet-sounds/` (licença
 * do Pixabay: uso comercial livre, sem crédito; origem em `CREDITOS.txt`), baixados uma vez quando a chamada começa
 * (`preloadSounds`) e cortados aqui (`seconds`, com o fim sumindo). ❤️, 👍 e 😮 não têm som. Mão levantada e chat
 * são bipes do Web Audio. Cada pessoa desliga os sons para si (`smarthub.meet.sounds`) e pode reagir sem som para
 * todos (`smarthub.meet.react-silent`).
 */
const KEY = 'smarthub.meet.sounds';
let ctx: AudioContext | null = null;
let master: AudioNode | null = null;
const lastAt = new Map<string, number>();

export function soundsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

const SILENT_KEY = 'smarthub.meet.react-silent';

/** Minhas reações saem sem som (para todos). */
export function reactSilent(): boolean {
  try {
    return localStorage.getItem(SILENT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setReactSilent(on: boolean) {
  try {
    localStorage.setItem(SILENT_KEY, on ? '1' : '0');
  } catch {
    // vale só nesta sessão
  }
}

export function setSoundsOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // vale só nesta sessão
  }
}

/** O alerta 📢: a tela aceita um por pessoa a cada `HORN_COOLDOWN_MS` (é alto de propósito). */
export const HORN = '📢';
export const HORN_COOLDOWN_MS = 8000;

/** Gravações: arquivo, quanto tocar (os originais são longos) e volume. */
const FILES: Record<string, { file: string; seconds: number; volume: number }> = {
  '👏': { file: 'aplauso.mp3', seconds: 3.5, volume: 1 },
  '😂': { file: 'risada.mp3', seconds: 3.5, volume: 1 },
  '🎉': { file: 'risada.mp3', seconds: 3.5, volume: 1 },
  [HORN]: { file: 'alerta.mp3', seconds: 3, volume: 1 },
};

/** Intervalo mínimo para repetir o mesmo som (uma enxurrada de reações não vira barulho contínuo). */
const GAP: Record<string, number> = { '👏': 900, '😂': 900, '🎉': 900, [HORN]: 2000 };

function audio(): { ac: AudioContext; out: AudioNode } {
  if (!ctx) {
    ctx = new AudioContext();
    // Limitador na saída: só segura os picos (volume acima de 1, vários sons juntos), sem abaixar o resto.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -1;
    comp.knee.value = 0;
    comp.ratio.value = 20;
    comp.attack.value = 0.002;
    comp.release.value = 0.1;
    comp.connect(ctx.destination);
    master = comp;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return { ac: ctx, out: master! };
}

const buffers = new Map<string, Promise<AudioBuffer | null>>();

function load(kind: string): Promise<AudioBuffer | null> | null {
  const entry = FILES[kind];
  if (!entry) return null;
  let p = buffers.get(entry.file);
  if (!p) {
    const { ac } = audio();
    p = fetch(`${import.meta.env.BASE_URL}meet-sounds/${entry.file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ac.decodeAudioData(data))
      .catch(() => {
        buffers.delete(entry.file); // tenta de novo na próxima
        return null;
      });
    buffers.set(entry.file, p);
  }
  return p;
}

/** Baixa as gravações em segundo plano (chamado ao entrar na chamada), para o 1º som não atrasar. */
export function preloadSounds() {
  if (!soundsOn()) return;
  try {
    for (const kind of Object.keys(FILES)) void load(kind);
  } catch {
    // sem áudio
  }
}

/** Notas simples (bipes). */
function tones(ac: AudioContext, out: AudioNode, notes: number[], step: number, type: OscillatorType, peak: number) {
  const at = ac.currentTime + 0.02;
  notes.forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t = at + i * step;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + step * 1.6);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + step * 1.8);
  });
}

const TONES: Record<string, [number[], number, OscillatorType, number]> = {
  hand: [[784, 988], 0.12, 'sine', 0.18],
  /** Fim do temporizador da chamada. */
  timer: [[988, 988, 988, 1319], 0.22, 'sine', 0.3],
  chat: [[880], 0.08, 'sine', 0.1],
  /** Alguém entrou / saiu (e eu entrei / saí), como no Discord: dois tons subindo ou descendo. */
  join: [[523, 784], 0.09, 'triangle', 0.22],
  leave: [[784, 523], 0.09, 'triangle', 0.18],
};

export function playSound(kind: string) {
  if (!soundsOn()) return;
  if (!FILES[kind] && !TONES[kind]) return;
  const now = performance.now();
  if (now - (lastAt.get(kind) ?? -Infinity) < (GAP[kind] ?? 120)) return;
  lastAt.set(kind, now);
  try {
    const { ac, out } = audio();
    const tone = TONES[kind];
    if (tone) {
      tones(ac, out, ...tone);
      return;
    }
    void load(kind)?.then((buffer) => {
      // Chegou tarde demais (rede lenta): melhor ficar quieto do que tocar fora de hora.
      if (!buffer || performance.now() - now > 1500) return;
      const { seconds, volume } = FILES[kind]!;
      const length = Math.min(seconds, buffer.duration);
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const gain = ac.createGain();
      const t = ac.currentTime;
      // Some no último segundo (o original continua; aqui fica só o começo).
      gain.gain.setValueAtTime(volume, t);
      gain.gain.setValueAtTime(volume, t + Math.max(0, length - 1));
      gain.gain.linearRampToValueAtTime(0.0001, t + length);
      src.connect(gain).connect(out);
      src.start(t, 0, length);
    });
  } catch {
    // sem áudio: segue em silêncio
  }
}
