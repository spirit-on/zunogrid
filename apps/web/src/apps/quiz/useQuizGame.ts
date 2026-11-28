import { useCallback, useEffect, useRef, useState } from 'react';
import type { QuizGame } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useLive } from '../live/useLive';

/**
 * Partida ao vivo (ver `useLive`) com o relógio acertado pelo do servidor: a diferença é medida em cada consulta
 * (descontando metade do tempo de ida e volta), para a contagem bater com a de todo mundo.
 */
export function useQuizGame(gameId: string) {
  const { token } = useSession();
  const offset = useRef(0);
  const best = useRef(Infinity);
  const load = useCallback(
    async (version: string | null) => {
      const sent = Date.now();
      const r = await api.pollQuizGame(token, gameId, version);
      const received = Date.now();
      // Guarda a medida da consulta mais rápida (a menos incerta).
      if (r.game && received - sent <= best.current) {
        best.current = received - sent;
        offset.current = Date.parse(r.game.serverNow) - (sent + received) / 2;
      }
      return { version: r.version, data: r.game, online: null };
    },
    [token, gameId],
  );
  const { data: game, ...rest } = useLive<QuizGame, null>(`${token}:${gameId}`, `quiz.${gameId}`, load, null);
  return { game, ...rest, token, serverNow: () => Date.now() + offset.current };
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
