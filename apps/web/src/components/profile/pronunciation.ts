import { PROFILE_LIMITS } from '@smarthub/shared';

/** Grava a pronúncia do nome pelo microfone (até `pronunciationSeconds`) e devolve um data URL. */
export async function recordPronunciation(onStop: (stop: () => void) => void): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const types = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
  const mimeType = types.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : { audioBitsPerSecond: 32_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
  });
  const stop = () => recorder.state !== 'inactive' && recorder.stop();
  const timer = setTimeout(stop, PROFILE_LIMITS.pronunciationSeconds * 1000);
  recorder.start();
  onStop(stop);
  const blob = await done;
  clearTimeout(timer);
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Não foi possível ler a gravação.'));
    reader.readAsDataURL(blob);
  });
  // Alguns navegadores põem parâmetros extras no tipo; o servidor aceita só "tipo;codecs=x;base64".
  const clean = url.replace(/^data:(audio\/[a-z0-9]+)(;codecs=[a-z0-9.]+)?[^,]*;base64,/, (_m, t: string, c: string | undefined) => `data:${t}${c ?? ''};base64,`);
  if (clean.length > PROFILE_LIMITS.pronunciation) throw new Error('A gravação ficou grande demais. Grave mais curto.');
  return clean;
}

export function playAudio(url: string) {
  void new Audio(url).play().catch(() => {});
}
