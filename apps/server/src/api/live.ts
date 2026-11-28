import type { LiveKind, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as live from '../live/share';
import { expose } from './expose';
import { requireString } from './validate';

const KINDS: readonly LiveKind[] = ['quiz', 'poker', 'retro'];
const kind = (value: unknown): LiveKind => {
  if (!KINDS.includes(value as LiveKind)) throw new PublicError('Tipo de sessão desconhecido.');
  return value as LiveKind;
};
const invite = (value: unknown) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new PublicError('Este convite não vale mais. Peça um link novo a quem conduz.');
  return value;
};
const id = (value: unknown) => requireString(value, 'Sessão não encontrada.', 100);

type LiveApi = Pick<ServerImpl, 'getLiveInvite' | 'resolveLivePin' | 'joinAsGuest' | 'setLiveShare' | 'getLiveShare'>;

/** Convite de fora dos apps ao vivo. As três primeiras são públicas (só o convite/PIN dá acesso). */
export const liveApi: LiveApi = {
  getLiveInvite: expose('getLiveInvite', async (token) => live.getLiveInvite(invite(token))),
  resolveLivePin: expose('resolveLivePin', async (pin) => live.resolveLivePin(typeof pin === 'string' ? pin.replace(/\D/g, '').slice(0, 6) : '')),
  joinAsGuest: expose('joinAsGuest', async (token, nickname) => live.joinAsGuest(invite(token), typeof nickname === 'string' ? nickname.slice(0, 200) : '')),
  setLiveShare: expose('setLiveShare', async (token, k, resourceId, enabled) => live.setLiveShare(await requireSession(token), kind(k), id(resourceId), enabled === true)),
  getLiveShare: expose('getLiveShare', async (token, k, resourceId) => live.getLiveShare(await requireSession(token), kind(k), id(resourceId))),
};
