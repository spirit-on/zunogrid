import { CHAT_LIMITS, CHAT_PRESENCE, chatPersonKey, type AuthSession, type ChatPresenceMark, type ChatPresenceState } from '@smarthub/shared';
import { chatStatus } from '../db';
import { PublicError } from '../lib/errors';
import { platform } from '../platform/context';
import { chatPresenceKey } from './keys';
import { statusId } from './notify';
import { chatAccess } from './service';

/**
 * Presença da org no canal `live/chatp.<org>` (`pessoas`: chave → marca). Cada gravação acorda todo mundo que escuta,
 * então só regrava quando o estado muda ou a cada 4 min (online = marca com menos de 5 min).
 */

async function writeMark(orgId: string, email: string, change: (prev: ChatPresenceMark | undefined) => ChatPresenceMark | null): Promise<void> {
  const key = chatPresenceKey(orgId);
  const doc = await platform().store.getLive(key);
  const people = (doc?.pessoas as Record<string, ChatPresenceMark> | undefined) ?? {};
  const mark = change(people[chatPersonKey(email)]);
  if (mark) await platform().store.mergeLive(key, { org: orgId, pessoas: { [chatPersonKey(email)]: mark } });
}

export async function setChatPresence(session: AuthSession, orgId: string, state: ChatPresenceState): Promise<void> {
  const who = await chatAccess(session, orgId);
  const status = await chatStatus.byId(statusId(orgId, who.email));
  const d = status?.data.nao_perturbe === 'SIM';
  const m = status?.data.frase ?? '';
  await writeMark(orgId, who.email, (prev) => {
    const at = Date.now();
    if (prev && prev.s === state && prev.d === d && prev.m === m && at - prev.t < CHAT_PRESENCE.refreshMs) return null;
    return { e: who.email, s: state, d, m, t: at };
  });
}

export async function setChatStatus(session: AuthSession, orgId: string, dnd: boolean, text: string): Promise<void> {
  const who = await chatAccess(session, orgId);
  const phrase = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (phrase.length > CHAT_LIMITS.statusText) throw new PublicError(`Frase de status com até ${CHAT_LIMITS.statusText} caracteres.`);
  const id = statusId(orgId, who.email);
  const existing = await chatStatus.byId(id);
  const data = { nao_perturbe: dnd ? 'SIM' : '', frase: phrase };
  if (existing) await chatStatus.update(existing, data);
  else await chatStatus.insert({ id, org_id: orgId, email: who.email, ...data });
  await writeMark(orgId, who.email, (prev) => ({
    e: who.email,
    s: prev && Date.now() - prev.t < CHAT_PRESENCE.onlineMs ? prev.s : 'online',
    d: dnd,
    m: phrase,
    t: Date.now(),
  }));
}

/** Meu status manual (para a tela). */
export async function myChatStatus(orgId: string, email: string): Promise<{ dnd: boolean; text: string }> {
  const row = await chatStatus.byId(statusId(orgId, email));
  return { dnd: row?.data.nao_perturbe === 'SIM', text: row?.data.frase ?? '' };
}
