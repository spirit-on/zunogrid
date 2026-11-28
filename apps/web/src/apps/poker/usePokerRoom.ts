import { useCallback } from 'react';
import type { PokerPerson, PokerRoom } from '@smarthub/shared';
import { api } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useLive } from '../live/useLive';

const NOBODY: PokerPerson[] = [];

/** Sala do Planning Poker ao vivo (ver `useLive`). */
export function usePokerRoom(roomId: string) {
  const { token, user } = useSession();
  const load = useCallback(
    (version: string | null) => api.pollPokerRoom(token, roomId, version).then((r) => ({ version: r.version, data: r.room, online: r.online })),
    [token, roomId],
  );
  const { data: room, ...rest } = useLive<PokerRoom, PokerPerson[]>(`${token}:${roomId}`, `poker.${roomId}`, load, NOBODY);
  return { room, ...rest, token, me: { email: user.email.toLowerCase(), name: user.name } };
}
