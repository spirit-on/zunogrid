import { useCallback } from 'react';
import type { RetroBoard } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useLive } from '../live/useLive';

const NOBODY: string[] = [];

/** Quadro da retrospectiva ao vivo (ver `useLive`). */
export function useRetroBoard(retroId: string) {
  const { token } = useSession();
  const load = useCallback(
    (version: string | null) => api.pollRetro(token, retroId, version).then((r) => ({ version: r.version, data: r.board, online: r.online })),
    [token, retroId],
  );
  const { data: board, ...rest } = useLive<RetroBoard, string[]>(`${token}:${retroId}`, `retro.${retroId}`, load, NOBODY);
  return { board, ...rest, token };
}
