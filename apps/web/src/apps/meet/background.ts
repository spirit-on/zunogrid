import type { LocalVideoTrack } from 'livekit-client';

/**
 * Fundo da câmera (desfoque ou imagem), processado no próprio aparelho pelo `@livekit/track-processors` (MediaPipe).
 * O wasm e o modelo são servidos pelo Zunogrid (`/mediapipe/`), sem CDN de terceiros. O pacote só baixa quando a
 * pessoa escolhe um fundo. A escolha fica no navegador (`smarthub.meet.background`); a imagem própria também
 * (reduzida), nunca vai para o servidor.
 */
export type BackgroundChoice = { kind: 'none' } | { kind: 'blur'; strength: 'light' | 'strong' } | { kind: 'image'; id: string };

export interface BackgroundImage {
  id: string;
  label: string;
  src: string;
}

export const BACKGROUND_IMAGES: BackgroundImage[] = [
  { id: 'escritorio', label: 'Escritório', src: '/meet-bg/escritorio.jpg' },
  { id: 'estante', label: 'Estante', src: '/meet-bg/estante.jpg' },
  { id: 'jardim', label: 'Jardim', src: '/meet-bg/jardim.jpg' },
  { id: 'formas', label: 'Formas', src: '/meet-bg/formas.jpg' },
  { id: 'noite', label: 'Noite', src: '/meet-bg/noite.jpg' },
];

const CHOICE_KEY = 'smarthub.meet.background';
const CUSTOM_KEY = 'smarthub.meet.background.custom';
export const CUSTOM_ID = 'minha';
const BLUR = { light: 8, strong: 20 } as const;

export function readChoice(): BackgroundChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null') as BackgroundChoice | null;
    if (raw?.kind === 'blur' && (raw.strength === 'light' || raw.strength === 'strong')) return raw;
    if (raw?.kind === 'image' && (raw.id === CUSTOM_ID ? !!readCustomImage() : BACKGROUND_IMAGES.some((b) => b.id === raw.id))) return raw;
  } catch {
    // sem armazenamento
  }
  return { kind: 'none' };
}

export function saveChoice(choice: BackgroundChoice) {
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // segue sem guardar
  }
}

export function readCustomImage(): string | null {
  try {
    return localStorage.getItem(CUSTOM_KEY);
  } catch {
    return null;
  }
}

/** Reduz a imagem escolhida (até 1280×720, JPEG) e guarda no navegador. Devolve a data URL. */
export async function saveCustomImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha uma imagem.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / bitmap.width, 720 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL('image/jpeg', 0.85);
  try {
    localStorage.setItem(CUSTOM_KEY, url);
  } catch {
    // não coube: vale só nesta sessão
  }
  return url;
}

export function imageSrc(id: string): string | null {
  return id === CUSTOM_ID ? readCustomImage() : (BACKGROUND_IMAGES.find((b) => b.id === id)?.src ?? null);
}

type Processors = typeof import('@livekit/track-processors');
let processors: Promise<Processors> | null = null;
const loadProcessors = () => (processors ??= import('@livekit/track-processors'));

/** O navegador consegue processar o fundo? (Safari antigo e alguns celulares não.) */
export async function backgroundSupported(): Promise<boolean> {
  try {
    const { supportsBackgroundProcessors } = await loadProcessors();
    return supportsBackgroundProcessors();
  } catch {
    return false;
  }
}

const ASSETS = { tasksVisionFileSet: '/mediapipe/wasm', modelAssetPath: '/mediapipe/selfie_segmenter.tflite' };

/** Aplica a escolha à faixa de vídeo (troca o processador já ligado, sem recriar). */
export async function applyBackground(track: LocalVideoTrack, choice: BackgroundChoice): Promise<void> {
  const current = track.getProcessor() as { switchTo?: (o: unknown) => Promise<void> } | undefined;
  if (choice.kind === 'none') {
    if (current) await track.stopProcessor();
    return;
  }
  const options =
    choice.kind === 'blur'
      ? ({ mode: 'background-blur', blurRadius: BLUR[choice.strength] } as const)
      : ({ mode: 'virtual-background', imagePath: imageSrc(choice.id) ?? '' } as const);
  if (current?.switchTo) {
    await current.switchTo(options);
    return;
  }
  const { BackgroundProcessor } = await loadProcessors();
  await track.setProcessor(BackgroundProcessor({ ...options, assetPaths: ASSETS }));
}
