/**
 * Mensagem de voz pelo microfone (MediaRecorder). Chrome/Firefox/Android gravam WebM/Opus; Safari, MP4/AAC.
 */
export interface Recording {
  stop(): Promise<{ file: File; duration: number; transcript: string } | null>;
  cancel(): void;
  startedAt: number;
  /** Transcrevendo ao vivo (o navegador aceitou). */
  transcribing: boolean;
}

// ---- Transcrição (Web Speech API) -------------------------------------------------------------------------------
// Só existe para o microfone ao vivo, então roda junto com a gravação. Chrome/Edge mandam o áudio ao Google para
// transcrever (ou fazem no aparelho, nas versões novas); Safari, à Apple. Firefox não tem. Qualquer falha só deixa a
// mensagem sem texto: a gravação nunca depende disto.

interface RecognitionResultList {
  length: number;
  [index: number]: { isFinal: boolean; 0: { transcript: string } };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: { resultIndex: number; results: RecognitionResultList }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

const TRANSCRIBE_KEY = "smarthub.chat.transcribe";

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canTranscribe = () => !!recognitionCtor();

/** Preferência da pessoa (ligada por padrão). */
export function transcribeEnabled(): boolean {
  try {
    return localStorage.getItem(TRANSCRIBE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setTranscribeEnabled(on: boolean): void {
  try {
    localStorage.setItem(TRANSCRIBE_KEY, on ? "1" : "0");
  } catch {
    // sem armazenamento: vale só nesta tela
  }
}

interface Transcriber {
  /** Para e devolve o texto final (espera o navegador fechar, no máximo ~1,5 s). */
  finish(): Promise<string>;
  abort(): void;
}

function startTranscriber(onText: (text: string) => void): Transcriber | null {
  const Ctor = recognitionCtor();
  if (!Ctor || !transcribeEnabled()) return null;
  let recognition: Recognition;
  try {
    recognition = new Ctor();
  } catch {
    return null;
  }
  recognition.lang = navigator.language?.toLowerCase().startsWith("pt")
    ? navigator.language
    : "pt-BR";
  recognition.continuous = true;
  recognition.interimResults = true;
  const finals: string[] = [];
  let interim = "";
  let stopping = false;
  let failed = false;
  let ended: () => void = () => undefined;
  const endedPromise = new Promise<void>((resolve) => (ended = resolve));
  const text = () => [...finals, interim].join(" ").replace(/\s+/g, " ").trim();

  recognition.onresult = (event) => {
    interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]!;
      if (result.isFinal) finals[i] = result[0].transcript;
      else interim += result[0].transcript;
    }
    onText(text());
  };
  recognition.onerror = (event) => {
    // "no-speech" e "aborted" são normais; o resto (sem permissão, rede, microfone ocupado) encerra a transcrição.
    if (event.error !== "no-speech" && event.error !== "aborted") failed = true;
  };
  recognition.onend = () => {
    // O Chrome encerra sozinho depois de um silêncio: recomeça enquanto a gravação segue.
    if (!stopping && !failed) {
      try {
        recognition.start();
        return;
      } catch {
        // não recomeçou: fica com o que tinha
      }
    }
    ended();
  };
  try {
    recognition.start();
  } catch {
    return null;
  }
  return {
    async finish() {
      stopping = true;
      try {
        recognition.stop();
      } catch {
        ended();
      }
      await Promise.race([
        endedPromise,
        new Promise((r) => setTimeout(r, 1500)),
      ]);
      return text();
    },
    abort() {
      stopping = true;
      try {
        recognition.abort();
      } catch {
        // já parado
      }
    },
  };
}

const TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export const canRecord = () =>
  typeof window !== "undefined" &&
  typeof MediaRecorder !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia;

export async function startRecording(
  onTranscript: (text: string) => void = () => undefined,
): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
  const recorder = new MediaRecorder(
    stream,
    mimeType ? { mimeType } : undefined,
  );
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.start(250);
  const startedAt = Date.now();
  const transcriber = startTranscriber(onTranscript);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    startedAt,
    transcribing: !!transcriber,
    cancel() {
      transcriber?.abort();
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
    async stop() {
      const [recorded, transcript] = await Promise.all([
        stopRecorder(),
        transcriber?.finish() ?? Promise.resolve(""),
      ]);
      return recorded ? { ...recorded, transcript } : null;
    },
  };

  function stopRecorder(): Promise<{ file: File; duration: number } | null> {
    return new Promise((resolve) => {
      recorder.onstop = () => {
        release();
        const type = (recorder.mimeType || mimeType || "audio/webm").split(
          ";",
        )[0]!;
        const blob = new Blob(chunks, { type });
        if (!blob.size) return resolve(null);
        const ext = type.includes("mp4")
          ? "m4a"
          : type.includes("ogg")
            ? "ogg"
            : "webm";
        const stamp = new Date()
          .toISOString()
          .slice(0, 19)
          .replace(/[-:T]/g, "");
        resolve({
          file: new File([blob], `voz-${stamp}.${ext}`, { type }),
          duration: (Date.now() - startedAt) / 1000,
        });
      };
      if (recorder.state !== "inactive") recorder.stop();
    });
  }
}
