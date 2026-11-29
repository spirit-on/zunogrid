/**
 * Mensagem de voz pelo microfone (MediaRecorder). Chrome/Firefox/Android gravam WebM/Opus; Safari, MP4/AAC.
 */
export interface Recording {
  stop(): Promise<{ file: File; duration: number } | null>;
  cancel(): void;
  startedAt: number;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export const canRecord = () => typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start(250);
  const startedAt = Date.now();
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    startedAt,
    cancel() {
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    },
    stop() {
      return new Promise((resolve) => {
        recorder.onstop = () => {
          release();
          const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0]!;
          const blob = new Blob(chunks, { type });
          if (!blob.size) return resolve(null);
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
          resolve({ file: new File([blob], `voz-${stamp}.${ext}`, { type }), duration: (Date.now() - startedAt) / 1000 });
        };
        if (recorder.state !== 'inactive') recorder.stop();
      });
    },
  };
}
