import { chatCallRoomName, type AuthSession, type ChatCallStatus, type ChatRing, type MeetingJoin } from '@smarthub/shared';
import { chatConversations, findUserByEmail } from '../db';
import { cacheIncrement } from '../lib/cache';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { memberKey } from '../live/participants';
import { issueCallToken, requireConfigured } from '../meet/service';
import { enabledApps } from '../orgs/access';
import { platform } from '../platform/context';
import { chatInboxKey, chatMembersOf } from './keys';
import { postCallMessage } from './messages';
import { canManage, chatAccess, isMember, isPublic, requireConversation, requireJoined, type ConversationContext } from './service';

/**
 * Chamadas das Conversas: cada conversa tem a sua sala no LiveKit (`zg_chat_<id>`), sem registro nas Reuniões (não
 * aparece na lista de salas, não tem link de convidado). Só funciona com o app Reuniões instalado na org e o LiveKit
 * configurado; entra só quem está na conversa. A identidade é a mesma chave opaca das Reuniões (HMAC do e-mail pela
 * conversa): o e-mail nunca vai para o LiveKit.
 *
 * **Ligação direta**: numa conversa direta, quem entra com a sala vazia faz tocar para os outros (campo `toque` do canal
 * "minhas conversas" de cada um, `live/chatu.<org>.<chave>`); recusar apaga o toque e grava `recusa` no canal de quem
 * ligou. **Canal de voz**: canal com `voz` = SIM, em que a sala fica sempre à mão (a lista mostra quem está nela).
 */

const NO_MEET = 'Para fazer chamadas, instale o app Reuniões nesta organização.';
/** Janela em que entrar na sala vazia não repete o aviso "iniciou uma chamada" (quem cai e volta). */
const ANNOUNCE_GAP_S = 120;

const meetInstalled = (ctx: { who: { org: ConversationContext['who']['org'] } }) => enabledApps(ctx.who.org).includes('reunioes');

async function callContext(session: AuthSession, conversationId: string): Promise<ConversationContext> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  if (ctx.row.data.arquivada === 'SIM') throw new PublicError('Canal arquivado: não tem chamadas.');
  return ctx;
}

async function statusOf(room: string): Promise<{ people: number; names: string[] }> {
  try {
    const list = await platform().meet.listParticipants(room);
    return { people: list.length, names: list.map((p) => p.name || 'Participante') };
  } catch (error) {
    console.warn('[conversas] LiveKit não respondeu', error);
    return { people: 0, names: [] };
  }
}

export async function getChatCall(session: AuthSession, conversationId: string): Promise<ChatCallStatus> {
  const ctx = await callContext(session, conversationId);
  if (!meetInstalled(ctx) || !platform().meet.url()) return { available: false, people: 0, names: [] };
  return { available: true, ...(await statusOf(chatCallRoomName(conversationId))) };
}

/** Chamadas com gente nas conversas que eu vejo (as minhas e os canais de voz públicos): uma ida ao LiveKit para contar. */
export async function listChatCalls(session: AuthSession, orgId: string): Promise<Record<string, ChatCallStatus>> {
  const who = await chatAccess(session, orgId);
  if (!enabledApps(who.org).includes('reunioes') || !platform().meet.url()) return {};
  const rows = (await chatConversations.list(orgId)).filter((r) => r.data.arquivada !== 'SIM' && (isMember(r, who.email) || (isPublic(r) && r.data.voz === 'SIM')));
  if (!rows.length) return {};
  let counts: Record<string, number>;
  try {
    counts = await platform().meet.countParticipants(rows.map((r) => chatCallRoomName(r.data.id)));
  } catch (error) {
    console.warn('[conversas] LiveKit não respondeu à contagem', error);
    return {};
  }
  const busy = rows.filter((r) => (counts[chatCallRoomName(r.data.id)] ?? 0) > 0);
  const out: Record<string, ChatCallStatus> = {};
  await Promise.all(busy.map(async (r) => (out[r.data.id] = { available: true, ...(await statusOf(chatCallRoomName(r.data.id))) })));
  return out;
}

/** Nome da chamada na tela: o canal, ou quem mais está na conversa. */
async function callTitle(ctx: ConversationContext): Promise<string> {
  if (ctx.row.data.tipo === 'CANAL') return `#${ctx.row.data.nome}`;
  const others = chatMembersOf(ctx.row).filter((e) => e !== ctx.who.email);
  const users = await Promise.all(others.slice(0, 3).map((e) => findUserByEmail(e)));
  const names = users.map((u, i) => u?.data.nome || others[i]!.split('@')[0]!);
  return names.join(', ') + (others.length > 3 ? ` e mais ${others.length - 3}` : '') || 'Chamada';
}

export async function joinChatCall(session: AuthSession, conversationId: string, video = false): Promise<MeetingJoin> {
  const ctx = await callContext(session, conversationId);
  if (!meetInstalled(ctx)) throw new PublicError(NO_MEET);
  requireConfigured();
  const room = chatCallRoomName(conversationId);
  const email = ctx.who.email;
  const orgId = ctx.row.data.org_id;
  const [{ people }, identity, title] = await Promise.all([statusOf(room), memberKey(email, `chat:${conversationId}`), callTitle(ctx)]);
  const name = session.user.name || email.split('@')[0]!;
  const call = await issueCallToken(room, identity, name, false, canManage(ctx.row, ctx.who));
  // Entrar: o meu toque (se havia) para de tocar.
  const mine = platform().store.mergeLive(chatInboxKey(orgId, email), { org: orgId, dono: email, toque: null });
  // Sala vazia: avisa a conversa uma vez (quem cai e volta logo não repete) e, na direta, faz tocar para os outros.
  if (people === 0 && (await cacheIncrement(`chatcall.${conversationId}`, ANNOUNCE_GAP_S)) === 1) {
    const ring: ChatRing = { id: uuid(), conversationId, from: email, fromName: name, video, at: new Date().toISOString() };
    const others = ctx.row.data.tipo === 'DIRETA' ? chatMembersOf(ctx.row).filter((e) => e !== email) : [];
    await Promise.all([postCallMessage(ctx), ...others.map((e) => platform().store.mergeLive(chatInboxKey(orgId, e), { org: orgId, dono: e, toque: ring }))]);
  }
  await mine;
  return { ...call, identity, name, meetingId: conversationId, meetingName: title, orgName: ctx.who.org.data.nome, member: true, canManage: false, canEnd: canEndCall(ctx), liveKey: null };
}

/** Direta: quem está nela encerra; canal: quem gerencia o canal. */
const canEndCall = (ctx: ConversationContext) => ctx.row.data.tipo === 'DIRETA' || canManage(ctx.row, ctx.who);

/** Encerra a chamada da conversa para todos (apaga a sala no LiveKit; o toque da direta para). */
export async function endChatCall(session: AuthSession, conversationId: string): Promise<void> {
  const ctx = await callContext(session, conversationId);
  if (!canEndCall(ctx)) throw new PublicError('Só quem gerencia o canal encerra a chamada para todos.');
  requireConfigured();
  try {
    await platform().meet.deleteRoom(chatCallRoomName(conversationId));
  } catch (error) {
    console.error('[conversas] encerrar chamada', error);
    throw new PublicError('O servidor de chamadas não respondeu. Tente de novo em instantes.');
  }
  if (ctx.row.data.tipo === 'DIRETA') {
    const orgId = ctx.row.data.org_id;
    await Promise.all(chatMembersOf(ctx.row).filter((e) => e !== ctx.who.email).map((e) => platform().store.mergeLive(chatInboxKey(orgId, e), { org: orgId, dono: e, toque: null })));
  }
}

export async function declineChatCall(session: AuthSession, conversationId: string): Promise<void> {
  const ctx = await callContext(session, conversationId);
  const orgId = ctx.row.data.org_id;
  const email = ctx.who.email;
  const doc = await platform().store.getLive(chatInboxKey(orgId, email));
  const ring = (doc?.toque ?? null) as ChatRing | null;
  await platform().store.mergeLive(chatInboxKey(orgId, email), { org: orgId, dono: email, toque: null });
  // Quem ligou fica sabendo (só se o toque era desta conversa e ele ainda está nela).
  if (ring && ring.conversationId === conversationId && isMember(ctx.row, ring.from)) {
    await platform().store.mergeLive(chatInboxKey(orgId, ring.from), {
      org: orgId,
      dono: ring.from,
      recusa: { conversationId, byName: session.user.name || email.split('@')[0], at: new Date().toISOString() },
    });
  }
}
