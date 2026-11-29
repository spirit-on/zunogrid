import { CHAT_LIMITS, chatKindOf, type ChatSendAttachment } from '@smarthub/shared';
import { api, uploadChatFile } from '../../api';

/** Links de leitura das mídias (6 h no servidor): guardados por 5 h nesta aba. */
const urls = new Map<string, { url: string; until: number }>();

export async function mediaUrl(token: string, conversationId: string, seq: number, index: number): Promise<string> {
  const key = `${conversationId}:${seq}:${index}`;
  const hit = urls.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const url = await api.getChatMediaUrl(token, conversationId, seq, index);
  urls.set(key, { url, until: Date.now() + 5 * 60 * 60_000 });
  return url;
}

const MAX_IMAGE = 2560;

/** Foto grande vira WebP/JPEG de até 2560 px (GIF e fotos pequenas vão como estão). */
async function shrinkImage(file: File): Promise<{ file: File; width?: number; height?: number }> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return { file };
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return { file };
  const { width, height } = bitmap;
  const scale = Math.min(1, MAX_IMAGE / Math.max(width, height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) {
    bitmap.close();
    return { file, width, height };
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
  const out = blob && blob.type === 'image/webp' ? blob : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!out || out.size >= file.size) return { file, width, height };
  const ext = out.type === 'image/webp' ? 'webp' : 'jpg';
  return { file: new File([out], file.name.replace(/\.[^.]+$/, '') + `.${ext}`, { type: out.type }), width: canvas.width, height: canvas.height };
}

/** Duração (e tamanho do quadro, no vídeo) lendo só os metadados. */
function mediaMeta(file: File, kind: 'audio' | 'video'): Promise<{ duration?: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    const url = URL.createObjectURL(file);
    const done = (value: { duration?: number; width?: number; height?: number }) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) ? el.duration : undefined;
      if (kind === 'video') {
        const v = el as HTMLVideoElement;
        done({ duration, width: v.videoWidth || undefined, height: v.videoHeight || undefined });
      } else done({ duration });
    };
    el.onerror = () => done({});
    setTimeout(() => done({}), 5000);
    el.src = url;
  });
}

export interface PendingFile {
  id: string;
  file: File;
  progress: number;
  error: string | null;
  done: ChatSendAttachment | null;
}

/** Prepara (reduz foto, lê duração) e envia um arquivo; devolve o anexo para a mensagem. */
export async function uploadOne(
  token: string,
  conversationId: string,
  original: File,
  onProgress: (fraction: number) => void,
  extra: { duration?: number } = {},
): Promise<ChatSendAttachment> {
  if (original.size > CHAT_LIMITS.file) throw new Error(`${original.name}: arquivos de até 100 MB.`);
  const type = original.type || 'application/octet-stream';
  const kind = chatKindOf(type);
  let file = original;
  let meta: { width?: number; height?: number; duration?: number } = { ...extra };
  if (kind === 'image') {
    const shrunk = await shrinkImage(original);
    file = shrunk.file;
    meta = { width: shrunk.width, height: shrunk.height };
  } else if (kind === 'video' || kind === 'audio') {
    meta = { ...(await mediaMeta(original, kind)), ...extra };
  }
  const ticket = await api.startChatUpload(token, conversationId, { name: file.name, mimeType: file.type || type, size: file.size });
  await uploadChatFile(ticket, file, onProgress);
  return { uploadId: ticket.uploadId, ...meta };
}
