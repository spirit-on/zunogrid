import { chatCallRoomName, type AuthSession, type ChatCallStatus, type MeetingJoin } from '@smarthub/shared';
import { findUserByEmail } from '../db';
import { cacheIncrement } from '../lib/cache';
import { PublicError } from '../lib/errors';
import { memberKey } from '../live/participants';
import { issueCallToken, requireConfigured } from '../meet/service';
import { enabledApps } from '../orgs/access';
import { platform } from '../platform/context';
import { chatMembersOf } from './keys';
import { postCallMessage } from './messages';
import { canManage, requireConversation, requireJoined, type ConversationContext } from './service';

/**
 * Chamadas das Conversas: cada conversa tem a sua sala no LiveKit (`zg_chat_<id>`), sem registro nas Reuniões (não
 * aparece na lista de salas, não tem link de convidado). Só funciona com o app Reuniões instalado na org e o LiveKit
 * configurado; entra só quem está na conversa. A identidade é a mesma chave opaca das Reuniões (HMAC do e-mail pela
 * conversa): o e-mail nunca vai para o LiveKit.
 */

const NO_MEET = 'Para fazer chamadas, instale o app Reuniões nesta organização.';
/** Janela em que entrar na sala vazia não repete o aviso "iniciou uma chamada" (quem cai e volta). */
const ANNOUNCE_GAP_S = 120;

const meetInstalled = (ctx: ConversationContext) => enabledApps(ctx.who.org).includes('reunioes');

async function callContext(session: AuthSession, conversationId: string): Promise<ConversationContext> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  if (ctx.row.data.arquivada === 'SIM') throw new PublicError('Canal arquivado: não tem chamadas.');
  return ctx;
}

async function peopleIn(room: string): Promise<number> {
  try {
    return (await platform().meet.countParticipants([room]))[room] ?? 0;
  } catch (error) {
    console.warn('[conversas] LiveKit não respondeu à contagem', error);
    return 0;
  }
}

export async function getChatCall(session: AuthSession, conversationId: string): Promise<ChatCallStatus> {
  const ctx = await callContext(session, conversationId);
  if (!meetInstalled(ctx) || !platform().meet.url()) return { available: false, people: 0 };
  return { available: true, people: await peopleIn(chatCallRoomName(conversationId)) };
}

/** Nome da chamada na tela: o canal, ou quem mais está na conversa. */
async function callTitle(ctx: ConversationContext): Promise<string> {
  if (ctx.row.data.tipo === 'CANAL') return `#${ctx.row.data.nome}`;
  const others = chatMembersOf(ctx.row).filter((e) => e !== ctx.who.email);
  const users = await Promise.all(others.slice(0, 3).map((e) => findUserByEmail(e)));
  const names = users.map((u, i) => u?.data.nome || others[i]!.split('@')[0]!);
  return names.join(', ') + (others.length > 3 ? ` e mais ${others.length - 3}` : '') || 'Chamada';
}

export async function joinChatCall(session: AuthSession, conversationId: string): Promise<MeetingJoin> {
  const ctx = await callContext(session, conversationId);
  if (!meetInstalled(ctx)) throw new PublicError(NO_MEET);
  requireConfigured();
  const room = chatCallRoomName(conversationId);
  const email = ctx.who.email;
  const [people, identity, title] = await Promise.all([peopleIn(room), memberKey(email, `chat:${conversationId}`), callTitle(ctx)]);
  const name = session.user.name || email.split('@')[0]!;
  const call = await issueCallToken(room, identity, name, false, canManage(ctx.row, ctx.who));
  // Sala vazia: avisa a conversa uma vez (quem cai e volta logo não repete o aviso).
  if (people === 0 && (await cacheIncrement(`chatcall.${conversationId}`, ANNOUNCE_GAP_S)) === 1) await postCallMessage(ctx);
  return {
    ...call,
    identity,
    name,
    meetingId: conversationId,
    meetingName: title,
    orgName: ctx.who.org.data.nome,
    member: true,
    canManage: false,
    liveKey: null,
  };
}
