import { CHAT_LIMITS, chatPreview, type AuthSession, type ChatHistory, type ChatMessage, type ChatSendInput, type ChatSync } from '@smarthub/shared';
import { chatConversations, chatMembers, chatMessages, userNames, type ChatConversationRow, type ChatMessageRow } from '../db';
import { PublicError } from '../lib/errors';
import { withScriptLock } from '../lib/lock';
import { chatMembersOf } from './keys';
import { attachmentsOf, consumeUploads, publicAttachment, trashAttachments, type StoredAttachment } from './media';
import { notifyMessage } from './notify';
import {
  conversationLock,
  memberId,
  now,
  pinnedOf,
  requireConversation,
  requireJoined,
  toConversation,
  writeLive,
  type ConversationContext,
} from './service';

/**
 * Mensagens do Conversas. Cada evento da conversa ganha um `seq` (sob a trava `chat.<id>`): mensagem nova (MSG) ou
 * mudança numa mensagem (ATUALIZA, com o estado completo dela, para quem está com a conversa aberta). A original
 * também é atualizada, então quem abre depois lê direto o estado atual.
 */

const PAGE = CHAT_LIMITS.page;
const pageOf = (seq: number) => Math.floor(seq / PAGE);
const messageId = (conversationId: string, seq: number) => `${conversationId}_${String(seq).padStart(9, '0')}`;
const num = (value: string) => Number(value) || 0;

function parse<T>(value: string, fallback: T): T {
  try {
    return (JSON.parse(value || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

type MessageState = Pick<
  Record<string, string>,
  'autor' | 'texto' | 'resposta_a' | 'anexos' | 'reacoes' | 'mencoes' | 'editada_em' | 'apagada' | 'criado_em' | 'chamada'
>;
const STATE_FIELDS = ['autor', 'texto', 'resposta_a', 'anexos', 'reacoes', 'mencoes', 'editada_em', 'apagada', 'criado_em', 'chamada'] as const;

function toMessage(seq: number, d: MessageState, names: Map<string, string>): ChatMessage {
  const deleted = d.apagada === 'SIM';
  return {
    seq,
    author: d.autor,
    authorName: names.get(d.autor) || d.autor.split('@')[0] || '',
    text: deleted ? '' : d.texto,
    replyTo: d.resposta_a ? num(d.resposta_a) : null,
    attachments: deleted ? [] : attachmentsOf(d.anexos).map(publicAttachment),
    reactions: deleted ? {} : parse<Record<string, string[]>>(d.reacoes, {}),
    mentions: parse<string[]>(d.mencoes, []),
    editedAt: d.editada_em,
    deleted,
    createdAt: d.criado_em,
    call: d.chamada === 'SIM',
  };
}

/** Mensagens das páginas `from..to`, depois de `since`, no estado mais novo (eventos posteriores vencem). */
async function readPages(row: ChatConversationRow, from: number, to: number, since: number, minTarget: number): Promise<ChatMessage[]> {
  const pages = [];
  for (let p = Math.max(0, from); p <= to; p++) pages.push(p);
  const docs = (await Promise.all(pages.map((p) => chatMessages.listWhere(row.data.org_id, { conversa_id: row.data.id, pagina: String(p) })))).flat();
  const names = await userNames();
  const out = new Map<number, ChatMessage>();
  for (const doc of docs.filter((d) => num(d.data.seq) > since).sort((a, b) => num(a.data.seq) - num(b.data.seq))) {
    const target = doc.data.tipo === 'ATUALIZA' ? num(doc.data.alvo) : num(doc.data.seq);
    if (target < minTarget) continue;
    out.set(target, toMessage(target, doc.data, names));
  }
  return [...out.values()].sort((a, b) => a.seq - b.seq);
}

async function syncSince(ctx: ConversationContext, since: number): Promise<ChatSync> {
  const row = (await chatConversations.byId(ctx.row.data.id))!;
  const member = ctx.member ? await chatMembers.byId(ctx.member.data.id) : null;
  const seq = num(row.data.seq);
  const conversation = toConversation(row, ctx.who, member);
  if (since >= seq) return { seq, messages: [], conversation, oldestPage: -1 };
  if (since < 0) {
    const last = pageOf(seq);
    const first = Math.max(0, last - CHAT_LIMITS.pagesPerLoad + 1);
    return { seq, messages: await readPages(row, first, last, 0, first * PAGE), conversation, oldestPage: first };
  }
  return { seq, messages: await readPages(row, pageOf(since + 1), pageOf(seq), since, 0), conversation, oldestPage: -1 };
}

export async function pullChat(session: AuthSession, conversationId: string, since: number): Promise<ChatSync> {
  return syncSince(await requireConversation(session, conversationId), since);
}

export async function loadChatHistory(session: AuthSession, conversationId: string, beforePage: number): Promise<ChatHistory> {
  const ctx = await requireConversation(session, conversationId);
  if (beforePage <= 0) return { messages: [], oldestPage: 0 };
  const first = Math.max(0, beforePage - CHAT_LIMITS.pagesPerLoad);
  const messages = (await readPages(ctx.row, first, beforePage - 1, 0, 0)).filter((m) => m.seq < beforePage * PAGE);
  return { messages, oldestPage: first };
}

function cleanText(text: string): string {
  const clean = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (clean.length > CHAT_LIMITS.text) throw new PublicError(`Mensagem longa demais (até ${CHAT_LIMITS.text} caracteres).`);
  return clean;
}

/** Grava um evento novo na conversa e atualiza contadores e o canal ao vivo. Sob a trava da conversa. */
async function appendEvent(
  row: ChatConversationRow,
  fields: Record<string, string>,
  isMessage: boolean,
  conversationPatch: Partial<Record<'ultima_em' | 'ultima_previa' | 'ultimo_autor', string>> = {},
): Promise<{ seq: number; row: ChatConversationRow }> {
  const seq = num(row.data.seq) + 1;
  const total = num(row.data.total) + (isMessage ? 1 : 0);
  // A mensagem e o contador juntos (a trava da conversa garante a ordem); o canal ao vivo só depois dos dois, porque é
  // ele que faz as outras telas buscarem.
  const insert = chatMessages.insert({
    id: messageId(row.data.id, seq),
    org_id: row.data.org_id,
    conversa_id: row.data.id,
    seq: String(seq),
    pagina: String(pageOf(seq)),
    numero: String(total),
    tipo: isMessage ? 'MSG' : 'ATUALIZA',
    alvo: '',
    autor: '',
    texto: '',
    resposta_a: '',
    anexos: '[]',
    reacoes: '{}',
    mencoes: '[]',
    editada_em: '',
    apagada: '',
    chamada: '',
    criado_em: now(),
    ...fields,
  });
  await Promise.all([insert, chatConversations.update(row, { seq: String(seq), total: String(total), ...conversationPatch })]);
  const fresh = (await chatConversations.byId(row.data.id))!;
  await writeLive(fresh);
  return { seq, row: fresh };
}

export async function sendChatMessage(session: AuthSession, conversationId: string, input: ChatSendInput, since: number): Promise<ChatSync> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  if (ctx.row.data.arquivada === 'SIM') throw new PublicError('Canal arquivado: não recebe mensagens.');
  const text = cleanText(input.text);
  if (input.attachments.length > CHAT_LIMITS.attachments) throw new PublicError(`Até ${CHAT_LIMITS.attachments} arquivos por mensagem.`);
  if (!text && !input.attachments.length) throw new PublicError('Escreva uma mensagem.');
  const email = ctx.who.email;
  const sent = await withScriptLock(async () => {
    const row = (await chatConversations.byId(conversationId))!;
    const members = chatMembersOf(row);
    const mentions = [...new Set(input.mentions.map((e) => String(e).toLowerCase()))].filter((e) => e !== email && members.includes(e));
    const attachments = await consumeUploads(row, ctx.who, input.attachments);
    const replyTo = input.replyTo && input.replyTo > 0 && input.replyTo <= num(row.data.seq) ? String(input.replyTo) : '';
    const at = now();
    const { seq, row: fresh } = await appendEvent(
      row,
      { autor: email, texto: text, resposta_a: replyTo, anexos: JSON.stringify(attachments), mencoes: JSON.stringify(mentions), criado_em: at },
      true,
      { ultima_em: at, ultima_previa: chatPreview(text, attachments), ultimo_autor: email },
    );
    // As minhas contam como lidas.
    const member = await chatMembers.byId(memberId(conversationId, email));
    if (member) await chatMembers.update(member, { lida_seq: String(seq), lida_total: fresh.data.total });
    return { row: fresh, seq, mentions, text, attachments };
  }, conversationLock(conversationId));
  // A resposta (o que mudou desde `since`) é montada enquanto os avisos saem.
  const [sync] = await Promise.all([
    syncSince(ctx, since),
    notifyMessage(ctx, sent.row, { seq: sent.seq, author: email, text: sent.text, mentions: sent.mentions, attachments: sent.attachments }),
  ]);
  return sync;
}

/** Aviso "iniciou uma chamada" na conversa (push para quem está nela, como uma mensagem). */
export async function postCallMessage(ctx: ConversationContext): Promise<void> {
  const conversationId = ctx.row.data.id;
  const email = ctx.who.email;
  const preview = '📞 Chamada';
  const sent = await withScriptLock(async () => {
    const row = (await chatConversations.byId(conversationId))!;
    const at = now();
    const { seq, row: fresh } = await appendEvent(row, { autor: email, texto: '', chamada: 'SIM', criado_em: at }, true, { ultima_em: at, ultima_previa: preview, ultimo_autor: email });
    const member = await chatMembers.byId(memberId(conversationId, email));
    if (member) await chatMembers.update(member, { lida_seq: String(seq), lida_total: fresh.data.total });
    return { row: fresh, seq };
  }, conversationLock(conversationId));
  await notifyMessage(ctx, sent.row, { seq: sent.seq, author: email, text: '📞 iniciou uma chamada', mentions: [], attachments: [] });
}

/** Muda uma mensagem (sob a trava) e grava o evento ATUALIZA com o estado novo. */
async function changeMessage(
  ctx: ConversationContext,
  seq: number,
  change: (message: ChatMessageRow, row: ChatConversationRow) => Promise<Partial<MessageState> | null>,
): Promise<void> {
  const id = ctx.row.data.id;
  await withScriptLock(async () => {
    const message = await chatMessages.byId(messageId(id, seq));
    if (!message || message.data.tipo !== 'MSG' || message.data.apagada === 'SIM') throw new PublicError('Mensagem não encontrada.');
    const row = (await chatConversations.byId(id))!;
    const patch = await change(message, row);
    if (!patch) return;
    await chatMessages.update(message, patch);
    const updated = (await chatMessages.byId(message.data.id))!;
    const state = Object.fromEntries(STATE_FIELDS.map((f) => [f, updated.data[f]]));
    await appendEvent((await chatConversations.byId(id))!, { ...state, alvo: String(seq) }, false);
  }, conversationLock(id));
}

function requireAuthor(message: ChatMessageRow, email: string): void {
  if (message.data.autor !== email) throw new PublicError('Só quem escreveu pode mudar a mensagem.');
}

export async function editChatMessage(session: AuthSession, conversationId: string, seq: number, text: string, since: number): Promise<ChatSync> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  const clean = cleanText(text);
  await changeMessage(ctx, seq, async (message) => {
    requireAuthor(message, ctx.who.email);
    if (!clean && !attachmentsOf(message.data.anexos).length) throw new PublicError('Escreva uma mensagem.');
    if (clean === message.data.texto) return null;
    return { texto: clean, editada_em: now() };
  });
  return syncSince(ctx, since);
}

export async function deleteChatMessage(session: AuthSession, conversationId: string, seq: number, since: number): Promise<ChatSync> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  let files: StoredAttachment[] = [];
  await changeMessage(ctx, seq, async (message, row) => {
    const adminInChannel = ctx.who.appRole === 'ADMIN' && row.data.tipo === 'CANAL';
    if (message.data.autor !== ctx.who.email && !adminInChannel) throw new PublicError('Só quem escreveu pode mudar a mensagem.');
    files = attachmentsOf(message.data.anexos);
    const pinned = pinnedOf(row);
    if (pinned.includes(seq)) await chatConversations.update(row, { fixadas: JSON.stringify(pinned.filter((n) => n !== seq)) });
    return { apagada: 'SIM', texto: '', anexos: '[]', reacoes: '{}' };
  });
  await trashAttachments(files);
  return syncSince(ctx, since);
}

export async function reactChatMessage(session: AuthSession, conversationId: string, seq: number, emoji: string, since: number): Promise<ChatSync> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  const value = String(emoji ?? '').trim();
  if (!value || value.length > 16) throw new PublicError('Reação inválida.');
  await changeMessage(ctx, seq, async (message) => {
    const reactions = parse<Record<string, string[]>>(message.data.reacoes, {});
    const list = reactions[value] ?? [];
    if (list.includes(ctx.who.email)) {
      const rest = list.filter((e) => e !== ctx.who.email);
      if (rest.length) reactions[value] = rest;
      else delete reactions[value];
    } else {
      if (!reactions[value] && Object.keys(reactions).length >= CHAT_LIMITS.reactions) throw new PublicError('Reações demais nesta mensagem.');
      reactions[value] = [...list, ctx.who.email];
    }
    return { reacoes: JSON.stringify(reactions) };
  });
  return syncSince(ctx, since);
}

export async function pinChatMessage(session: AuthSession, conversationId: string, seq: number, pinned: boolean, since: number): Promise<ChatSync> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  const id = ctx.row.data.id;
  await withScriptLock(async () => {
    const message = await chatMessages.byId(messageId(id, seq));
    if (!message || message.data.tipo !== 'MSG' || message.data.apagada === 'SIM') throw new PublicError('Mensagem não encontrada.');
    const row = (await chatConversations.byId(id))!;
    const list = pinnedOf(row).filter((n) => n !== seq);
    if (pinned) {
      if (list.length >= CHAT_LIMITS.pinned) throw new PublicError(`Até ${CHAT_LIMITS.pinned} mensagens fixadas.`);
      list.push(seq);
    }
    await chatConversations.update(row, { fixadas: JSON.stringify(list.sort((a, b) => a - b)) });
    // Fixar muda a conversa, não a mensagem: um evento vazio faz quem está nela buscar de novo.
    await appendEvent((await chatConversations.byId(id))!, { ...Object.fromEntries(STATE_FIELDS.map((f) => [f, message.data[f]])), alvo: String(seq) }, false);
  }, conversationLock(id));
  return syncSince(ctx, since);
}

const VIEWING_REFRESH_MS = 30_000;

export async function markChatRead(session: AuthSession, conversationId: string, seq: number): Promise<void> {
  const ctx = await requireConversation(session, conversationId);
  const member = ctx.member;
  if (!member) return;
  const last = num(ctx.row.data.seq);
  const target = Math.min(Math.max(seq, 0), last);
  const patch: Record<string, string> = {};
  if (target > num(member.data.lida_seq)) {
    // Quantas mensagens havia até o evento lido (o evento guarda o total de então).
    const event = target === last ? null : await chatMessages.byId(messageId(conversationId, target));
    patch.lida_seq = String(target);
    patch.lida_total = event ? event.data.numero : ctx.row.data.total;
  }
  const viewing = Date.parse(member.data.vendo_em || '') || 0;
  if (Object.keys(patch).length || Date.now() - viewing > VIEWING_REFRESH_MS) patch.vendo_em = now();
  if (Object.keys(patch).length) await chatMembers.update(member, patch);
}
