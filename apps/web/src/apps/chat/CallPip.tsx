import { IconMaximize, IconMicrophone, IconMicrophoneOff, IconPhone, IconVideo, IconVideoOff } from '@tabler/icons-react';
import type { Track } from 'livekit-client';
import { useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { CallControls, CallPerson } from '../meet/useCall';

/**
 * Picture-in-Picture da chamada (ao minimizar e, no Chrome/Edge, ao trocar de aba): uma janelinha que fica por cima de
 * tudo, inclusive de outros programas.
 * - Chrome/Edge no computador: **Document Picture-in-Picture** — janela com o vídeo de quem está em destaque e os
 *   controles (microfone, câmera, voltar, sair), desenhada aqui pelo React num portal.
 * - Safari/iPhone e outros: PiP de um `<video>` (só o vídeo; os controles são os do sistema).
 * O LiveKit trata o vídeo no PiP como visível (o `adaptiveStream` não pausa).
 */

interface DocumentPip {
  window: Window | null;
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

export const documentPip = (): DocumentPip | null => (window as unknown as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture ?? null;

/** Quem vai para a janelinha: tela compartilhada de alguém; senão quem falou por último (com câmera); senão alguém com câmera. */
export function pipSubject(people: CallPerson[], lastSpeaker: string | null): { person: CallPerson; screen: boolean } | null {
  const others = people.filter((p) => !p.local);
  const sharer = others.find((p) => p.screen) ?? people.find((p) => p.screen);
  if (sharer) return { person: sharer, screen: true };
  const speaker = others.find((p) => p.identity === lastSpeaker && p.camera);
  if (speaker) return { person: speaker, screen: false };
  const withCam = others.find((p) => p.camera);
  if (withCam) return { person: withCam, screen: false };
  const anyone = others[0] ?? people[0];
  return anyone ? { person: anyone, screen: false } : null;
}

const trackOf = (s: { person: CallPerson; screen: boolean } | null): Track | null => (s ? ((s.screen ? s.person.screen : s.person.camera)?.track ?? null) : null);

/* ------------------------------------------------------------------ PiP de vídeo (Safari, Firefox sem a API…) */

let videoPip: { el: HTMLVideoElement; track: Track } | null = null;

/** Abre o PiP de um `<video>` com a faixa (chamar no clique: o navegador exige o gesto). */
export async function startVideoPip(track: Track): Promise<void> {
  if (!document.pictureInPictureEnabled) return;
  stopVideoPip();
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.autoplay = true;
  // Fora da vista, mas no documento (o Safari só abre o PiP de vídeo que está na página).
  el.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;bottom:0;right:0;';
  document.body.appendChild(el);
  track.attach(el);
  videoPip = { el, track };
  el.addEventListener('leavepictureinpicture', () => {
    if (videoPip?.el === el) stopVideoPip();
  });
  try {
    if (el.readyState < 1) {
      await new Promise<void>((resolve, reject) => {
        el.addEventListener('loadedmetadata', () => resolve(), { once: true });
        window.setTimeout(() => reject(new Error('sem vídeo')), 1500);
      });
    }
    await el.requestPictureInPicture();
  } catch (err) {
    console.warn('[chamada] PiP', err);
    stopVideoPip();
  }
}

/** Troca a faixa do PiP de vídeo aberto (quem fala mudou, alguém compartilhou a tela). */
export function updateVideoPip(track: Track | null): void {
  if (!videoPip || !track || videoPip.track === track) return;
  videoPip.track.detach(videoPip.el);
  track.attach(videoPip.el);
  videoPip.track = track;
}

export function stopVideoPip(): void {
  if (!videoPip) return;
  const { el, track } = videoPip;
  videoPip = null;
  if (document.pictureInPictureElement === el) void document.exitPictureInPicture().catch(() => undefined);
  track.detach(el);
  el.remove();
}

export const videoPipOpen = () => !!videoPip;

/* --------------------------------------------------------------------- Document PiP (Chrome/Edge no computador) */

/** Prepara o documento da janelinha (sem as folhas de estilo do app: tudo aqui é estilo próprio). */
export function prepareDocPip(win: Window): void {
  const doc = win.document;
  doc.title = 'Chamada · Zunogrid';
  const style = doc.createElement('style');
  style.textContent = `
    html, body { margin: 0; height: 100%; background: #121016; color: #f4f2f7; overflow: hidden;
      font-family: 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif; }
    button { font: inherit; }
    button:focus-visible { outline: 2px solid #9b7bff; outline-offset: 2px; }
  `;
  doc.head.appendChild(style);
}

function PipVideo({ track, contain, mirror }: { track: Track; contain: boolean; mirror: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      style={{ width: '100%', height: '100%', objectFit: contain ? 'contain' : 'cover', background: '#000', display: 'block', transform: mirror ? 'scaleX(-1)' : undefined }}
    />
  );
}

const roundBtn = (bg: string): CSSProperties => ({
  width: 44,
  height: 44,
  borderRadius: '50%',
  border: 0,
  background: bg,
  color: '#fff',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
  padding: 0,
});

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** Conteúdo da janelinha (portal no documento do PiP). */
export function DocPipView({ win, call, title, onOpen }: { win: Window; call: CallControls | null; title: string; onOpen: () => void }) {
  const subject = call ? pipSubject(call.people, call.lastSpeaker) : null;
  const track = trackOf(subject);
  const others = call ? call.people.filter((p) => !p.local).length : 0;
  const label = subject ? (subject.screen ? `Tela de ${subject.person.local ? 'você' : subject.person.name}` : subject.person.local ? 'Você' : subject.person.name) : title;
  return createPortal(
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ position: 'relative', flex: 1, minHeight: 0, background: '#221d2b' }}>
        {track && subject ? (
          <PipVideo track={track} contain={subject.screen} mirror={subject.person.local && !subject.screen} />
        ) : (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#6d4ae0', display: 'grid', placeItems: 'center', fontSize: 22, fontWeight: 700 }}>
              {initials(subject?.person.name ?? title) || '·'}
            </div>
          </div>
        )}
        <div style={{ position: 'absolute', left: 6, top: 6, right: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
          <span style={{ background: 'rgba(0,0,0,.55)', borderRadius: 2, padding: '2px 8px', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {label}
            {others > 1 ? ` · ${others} pessoas` : ''}
          </span>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8, padding: 8 }}>
        <button type="button" style={roundBtn(call?.micOn ? '#3a3342' : '#e03131')} title={call?.micOn ? 'Desligar o microfone' : 'Ligar o microfone'} aria-label={call?.micOn ? 'Desligar o microfone' : 'Ligar o microfone'} onClick={() => void call?.toggleMic()}>
          {call?.micOn ? <IconMicrophone size={20} /> : <IconMicrophoneOff size={20} />}
        </button>
        <button type="button" style={roundBtn(call?.camOn ? '#3a3342' : '#e03131')} title={call?.camOn ? 'Desligar a câmera' : 'Ligar a câmera'} aria-label={call?.camOn ? 'Desligar a câmera' : 'Ligar a câmera'} onClick={() => void call?.toggleCam()}>
          {call?.camOn ? <IconVideo size={20} /> : <IconVideoOff size={20} />}
        </button>
        <button type="button" style={roundBtn('#3a3342')} title="Voltar para a chamada" aria-label="Voltar para a chamada" onClick={onOpen}>
          <IconMaximize size={20} />
        </button>
        <button type="button" style={roundBtn('#e03131')} title="Sair da chamada" aria-label="Sair da chamada" onClick={() => void call?.leave()}>
          <IconPhone size={20} style={{ transform: 'rotate(135deg)' }} />
        </button>
      </div>
    </div>,
    win.document.body,
  );
}

export { trackOf };
