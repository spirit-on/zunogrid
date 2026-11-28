import { useEffect, useMemo, useState } from 'react';
import { composeQuizGame, type QuizMe, type QuizPublic } from '@smarthub/shared';
import { api } from '../../api';
import { useLiveView } from '../live/useLiveView';

/**
 * Partida ao vivo (ver `useLiveView`): visão pública escutada no Firestore + a sua, montadas no formato da tela.
 * `token`: a sessão (membro) ou a credencial de convidado.
 */
export function useQuizGame(token: string, gameId: string) {
  const live = useLiveView<QuizPublic, QuizMe>(`${token}:${gameId}`, () => api.openQuizGame(token, gameId));
  const game = useMemo(() => (live.pub && live.me ? composeQuizGame(live.pub, live.me) : null), [live.pub, live.me]);
  return { ...live, game };
}

/** Relógio que atualiza a tela a cada `ms` enquanto `active`. */
export function useTicker(active: boolean, ms = 200) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setTick((t) => t + 1), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}
