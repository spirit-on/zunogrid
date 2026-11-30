import { ActionIcon, Group, Loader, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconMaximize, IconMicrophone, IconMicrophoneOff, IconPhoneOff, IconVideo, IconVideoOff } from '@tabler/icons-react';
import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { MeetingJoin } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import type { CallActions } from '../meet/CallView';
import type { CallControls, CallEnd, LocalMedia } from '../meet/useCall';
import classes from './chat.module.css';

/**
 * Chamada ativa das Conversas, acima das telas (no `OrgLayout`), como no Discord: entrar num canal de voz e continuar
 * navegando (outras conversas, outros apps) sem cair. A conexão (`useCall`, com o LiveKit) vive no `CallHost`, carregado
 * só quando há chamada; a tela da chamada e o painel "Voz conectada" leem os controles de um store externo.
 */
export interface ActiveCall {
  key: string;
  /** `chat:<conversa>` ou `meet:<sala>`. */
  callId: string;
  /** Conversa da chamada (vazio nas Reuniões). */
  conversationId: string;
  title: string;
  /** Tela cheia da chamada. */
  screenPath: string;
  /** "Minimizar" e o fim da chamada levam para cá. */
  homePath: string;
  join: MeetingJoin;
  media: LocalMedia;
  /** Reuniões: aceitar/tirar convidados (a tela da chamada usa). */
  actions?: CallActions | null;
  startedAt: number;
}

interface ActiveCallValue {
  current: ActiveCall | null;
  start(call: Omit<ActiveCall, 'key' | 'startedAt'>): void;
  /** Entra direto na voz de uma conversa (só microfone, sem prévia): canais de voz. */
  quickJoin(conversationId: string, title: string, path: string): Promise<void>;
  end(reason: CallEnd): void;
  lastEnd: { callId: string; reason: CallEnd; at: number } | null;
}

const Ctx = createContext<ActiveCallValue | null>(null);
export const useActiveCall = () => useContext(Ctx);

/* Controles da conexão (store externo: o CallHost publica a cada render, quem lê re-renderiza; sem laço de estado). */
let controls: CallControls | null = null;
const listeners = new Set<() => void>();
export const callStore = {
  set(next: CallControls | null) {
    controls = next;
    listeners.forEach((l) => l());
  },
};
export function useCallControls(): CallControls | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => controls,
  );
}

const CallHost = lazy(() => import('./CallHost').then((m) => ({ default: m.CallHost })));

const stopMedia = (media: LocalMedia) => {
  media.audio?.stop();
  media.video?.stop();
};

export function ActiveCallProvider({ children }: { children: ReactNode }) {
  const { token } = useSession();
  const navigate = useNavigate();
  const [current, setCurrent] = useState<ActiveCall | null>(null);
  const [lastEnd, setLastEnd] = useState<ActiveCallValue['lastEnd']>(null);

  const start = useCallback((call: Omit<ActiveCall, 'key' | 'startedAt'>) => {
    setCurrent((old) => {
      // Uma chamada por vez: a anterior cai (o CallHost dela desmonta e desconecta).
      if (old) stopMedia(old.media);
      return { ...call, key: crypto.randomUUID(), startedAt: Date.now() };
    });
  }, []);

  const end = useCallback(
    (reason: CallEnd) => {
      setCurrent((old) => {
        if (!old) return old;
        stopMedia(old.media);
        setLastEnd({ callId: old.callId, reason, at: Date.now() });
        // Estava na tela da chamada: volta (para a conversa ou para as salas).
        if (window.location.hash.replace(/^#/, '').split('?')[0] === old.screenPath) navigate(old.homePath, { replace: true });
        return null;
      });
    },
    [navigate],
  );

  const quickJoin = useCallback(
    async (conversationId: string, title: string, path: string) => {
      const { createLocalAudioTrack } = await import('livekit-client');
      let audio;
      try {
        audio = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      } catch {
        throw new Error('Sem acesso ao microfone. Libere no navegador (o cadeado na barra de endereço) e tente de novo.');
      }
      try {
        const join = await api.joinChatCall(token, conversationId, false);
        start({
          callId: `chat:${conversationId}`,
          conversationId,
          title,
          screenPath: `${path}/chamada`,
          homePath: path,
          join,
          media: { audio, video: null, micOn: true, camOn: false, background: { kind: 'none' } },
        });
      } catch (error) {
        audio.stop();
        throw error;
      }
    },
    [token, start],
  );

  const value = useMemo(() => ({ current, start, quickJoin, end, lastEnd }), [current, start, quickJoin, end, lastEnd]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {current && (
        <Suspense fallback={null}>
          <CallHost key={current.key} call={current} onEnd={end} />
        </Suspense>
      )}
    </Ctx.Provider>
  );
}

/**
 * Painel "Voz conectada" (como no Discord): na lista das Conversas e, fora delas, flutuando no canto. Microfone,
 * câmera, abrir a chamada e sair, de qualquer tela.
 */
export function VoiceDock({ floating = false, top = false }: { floating?: boolean; top?: boolean }) {
  const active = useActiveCall();
  const call = useCallControls();
  const navigate = useNavigate();
  const location = useLocation();
  if (!active?.current) return null;
  const { current } = active;
  // Na própria tela da chamada, os controles já estão lá.
  if (location.pathname === current.screenPath) return null;
  const label = current.conversationId ? 'Voz conectada' : 'Em reunião';
  const others = call ? call.people.filter((p) => !p.local).length : 0;
  return (
    <div className={floating ? classes.voiceDockFloating : classes.voiceDock} data-top={top || undefined} role="region" aria-label="Voz conectada">
      <UnstyledButton className={classes.voiceDockInfo} onClick={() => navigate(current.screenPath)}>
        <Group gap={6} wrap="nowrap">
          {call && String(call.state) !== 'connecting' ? <span className={classes.voiceDot} aria-hidden /> : <Loader size={10} color="green" />}
          <Text size="sm" fw={700} c="green" truncate>
            {call && String(call.state) !== 'connecting' ? label : 'Conectando…'}
          </Text>
        </Group>
        <Text size="xs" c="dimmed" truncate>
          {current.title}
          {others ? ` · com ${others} ${others === 1 ? 'pessoa' : 'pessoas'}` : ''}
        </Text>
      </UnstyledButton>
      <Group gap={2} wrap="nowrap">
        <Tooltip label={call?.micOn ? 'Desligar o microfone' : 'Ligar o microfone'}>
          <ActionIcon variant={call?.micOn ? 'subtle' : 'light'} color={call?.micOn ? 'gray' : 'red'} size={40} disabled={!call} onClick={() => void call?.toggleMic()} aria-label={call?.micOn ? 'Desligar o microfone' : 'Ligar o microfone'}>
            {call?.micOn ? <IconMicrophone size={20} /> : <IconMicrophoneOff size={20} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label={call?.camOn ? 'Desligar a câmera' : 'Ligar a câmera'}>
          <ActionIcon variant="subtle" color="gray" size={40} disabled={!call} onClick={() => void call?.toggleCam()} aria-label={call?.camOn ? 'Desligar a câmera' : 'Ligar a câmera'}>
            {call?.camOn ? <IconVideo size={20} /> : <IconVideoOff size={20} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Abrir a chamada">
          <ActionIcon variant="subtle" color="gray" size={40} onClick={() => navigate(current.screenPath)} aria-label="Abrir a chamada">
            <IconMaximize size={18} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Sair da voz">
          <ActionIcon variant="filled" color="red" size={40} onClick={() => (call ? void call.leave() : active.end('left'))} aria-label="Sair da voz">
            <IconPhoneOff size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </div>
  );
}
