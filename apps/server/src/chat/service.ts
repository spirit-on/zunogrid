import { CHAT_LIMITS, type AuthSession, type ChatChannelInput, type ChatConversation, type ChatNotify } from '@smarthub/shared';
import { chatConversations, chatMembers, chatMessages, chatNotices, chatUploads, isUserActive, listUserRows, type ChatConversationRow, type ChatMemberRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { activeMemberNames, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';
import { platform } from '../platform/context';
import { chatInboxKey, chatLiveKey, chatMembersOf } from './keys';
import { chatPersonKey } from '@smarthub/shared';

/**
 * App Conversas: canais e diretas. Canal público: todo membro do app vê e entra; canal privado e direta: só quem está
 * na conversa ("não é sua" = "não existe", inclusive para o Administrador do app). Mudanças numa conversa correm sob a
 * trava `chat.<id>` (mensagens, membros e o canal ao vivo andam juntos).
 */

export const NOT_FOUND = 'Conversa não encontrada.';
export const now = () => new Date().toISOString();
export const conversationLock = (id: string) => `chat.${id}`;

export type ChatAccess = AppAccess & { email: string };

export async function chatAccess(session: AuthSession, orgId: string): Promise<ChatAccess> {
  return { ...(await requireOrgApp(session, orgId, 'conversas')), email: session.user.email.toLowerCase() };
}

export const isPublic = (row: ChatConversationRow) => row.data.tipo === 'CANAL' && row.data.privado !== 'SIM';
export const isMember = (row: ChatConversationRow, email: string) => chatMembersOf(row).includes(email);
const visible = (row: ChatConversationRow, who: ChatAccess) => isPublic(row) || isMember(row, who.email);
export const canManage = (row: ChatConversationRow, who: ChatAccess) =>
  row.data.tipo === 'CANAL' && (row.data.criado_por === who.email || who.appRole === 'ADMIN');

export const memberId = (conversationId: string, email: string) => `${conversationId}_${chatPersonKey(email)}`;

export interface ConversationContext {
  row: ChatConversationRow;
  who: ChatAccess;
  member: ChatMemberRow | null;
}

/** Acha a conversa e confere que a pessoa a enxerga. */
export async function requireConversation(session: AuthSession, id: string): Promise<ConversationContext> {
  const row = await chatConversations.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  let who: ChatAccess;
  try {
    who = await chatAccess(session, row.data.org_id);
  } catch (error) {
    if (error instanceof PublicError && /não encontrad|não está instalado/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
  if (!visible(row, who)) throw new PublicError(NOT_FOUND);
  const member = isMember(row, who.email) ? await chatMembers.byId(memberId(id, who.email)) : null;
  return { row, who, member };
}

/** Exige estar na conversa (canal público em que não entrou: pede para entrar). */
export function requireJoined(ctx: ConversationContext): ChatMemberRow {
  if (!ctx.member) throw new PublicError('Entre no canal para participar.');
  return ctx.member;
}

const numberOf = (value: string) => Number(value) || 0;

export function pinnedOf(row: ChatConversationRow): number[] {
  try {
    const list = JSON.parse(row.data.fixadas || '[]') as unknown;
    return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
}

export function toConversation(row: ChatConversationRow, who: ChatAccess, member: ChatMemberRow | null): ChatConversation {
  const d = row.data;
  return {
    id: d.id,
    organizationId: d.org_id,
    kind: d.tipo === 'DIRETA' ? 'DIRECT' : 'CHANNEL',
    name: d.nome,
    description: d.descricao,
    private: !isPublic(row),
    members: chatMembersOf(row),
    createdBy: d.criado_por,
    joined: !!member,
    seq: numberOf(d.seq),
    total: numberOf(d.total),
    readSeq: member ? numberOf(member.data.lida_seq) : numberOf(d.seq),
    readTotal: member ? numberOf(member.data.lida_total) : numberOf(d.total),
    notify: notifyOf(row, member),
    lastAt: d.ultima_em || d.criado_em,
    lastPreview: d.ultima_previa,
    lastAuthor: d.ultimo_autor,
    pinned: pinnedOf(row),
    archived: d.arquivada === 'SIM',
    canManage: canManage(row, who),
    liveKey: chatLiveKey(d.id),
    voice: d.voz === 'SIM' && d.tipo === 'CANAL',
  };
}

export function notifyOf(row: ChatConversationRow, member: ChatMemberRow | null): ChatNotify {
  const value = member?.data.avisar;
  if (value === 'TUDO') return 'ALL';
  if (value === 'NADA') return 'NONE';
  if (value === 'MENCOES') return 'MENTIONS';
  return row.data.tipo === 'DIRETA' ? 'ALL' : 'MENTIONS';
}

/** Canal ao vivo da conversa: quem pode ler (público ou a lista) e os contadores. Chame sob a trava da conversa. */
export async function writeLive(row: ChatConversationRow): Promise<void> {
  const d = row.data;
  await platform().store.mergeLive(chatLiveKey(d.id), {
    org: d.org_id,
    publico: isPublic(row),
    membros: isPublic(row) ? [] : chatMembersOf(row),
    seq: numberOf(d.seq),
    total: numberOf(d.total),
    // Última mensagem, para a lista atualizar sem chamar a Function (só quem lê a conversa lê o canal).
    ultima: { em: d.ultima_em, previa: d.ultima_previa, autor: d.ultimo_autor },
  });
}

/** Avisa as pessoas que a lista de conversas delas mudou. */
export async function bumpInboxes(orgId: string, emails: string[]): Promise<void> {
  await Promise.all([...new Set(emails)].map((email) => platform().store.mergeLive(chatInboxKey(orgId, email), { org: orgId, dono: email, versao: uuid() })));
}

async function addMemberRows(row: ChatConversationRow, emails: string[]): Promise<void> {
  const at = now();
  for (const email of emails) {
    await chatMembers.create({
      id: memberId(row.data.id, email),
      org_id: row.data.org_id,
      conversa_id: row.data.id,
      email,
      // Quem entra não herda as antigas como "não lidas".
      lida_seq: row.data.seq || '0',
      lida_total: row.data.total || '0',
      avisar: '',
      vendo_em: '',
      entrou_em: at,
    });
  }
}

/** Confere que os e-mails são de membros ativos da org (normaliza e tira repetidos). */
async function requireOrgPeople(orgId: string, emails: string[]): Promise<string[]> {
  const people = await activeMemberNames(orgId);
  const out = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (const email of out) if (!people.has(email)) throw new PublicError(`${email} não está na organização.`);
  return out;
}

export async function listChat(session: AuthSession, orgId: string) {
  const who = await chatAccess(session, orgId);
  const [rows, mine, people] = await Promise.all([chatConversations.list(orgId), chatMembers.listWhere(orgId, { email: who.email }), activeMemberNames(orgId)]);
  const byConversation = new Map(mine.map((m) => [m.data.conversa_id, m]));
  const conversations = rows
    .filter((row) => visible(row, who))
    .map((row) => toConversation(row, who, isMember(row, who.email) ? (byConversation.get(row.data.id) ?? null) : null));
  // Quem participa sem vínculo na org (OWNER/ADMIN global) também precisa de nome e presença na tela.
  const missing = new Set([who.email, ...conversations.flatMap((c) => c.members)].filter((e) => !people.has(e)));
  if (missing.size) {
    for (const user of await listUserRows()) {
      const email = user.data.email.toLowerCase();
      if (missing.has(email) && isUserActive(user)) people.set(email, user.data.nome || email.split('@')[0]!);
    }
  }
  return { who, conversations, people };
}

function cleanName(value: string): { name: string; key: string } {
  const name = value.replace(/\s+/g, ' ').trim().replace(/^#/, '');
  if (name.length < 2 || name.length > CHAT_LIMITS.name) throw new PublicError(`O nome do canal precisa ter de 2 a ${CHAT_LIMITS.name} caracteres.`);
  return { name, key: name.toLowerCase() };
}

function cleanDescription(value: string): string {
  const text = value.trim();
  if (text.length > CHAT_LIMITS.description) throw new PublicError(`A descrição pode ter até ${CHAT_LIMITS.description} caracteres.`);
  return text;
}

const channelsLock = (orgId: string) => `chat.canais.${orgId}`;

async function requireUniqueName(orgId: string, key: string, except: string | null): Promise<void> {
  const same = await chatConversations.listWhere(orgId, { nome_chave: key });
  if (same.some((r) => r.data.id !== except && r.data.tipo === 'CANAL')) throw new PublicError('Já existe um canal com esse nome.');
}

export async function createChatChannel(session: AuthSession, orgId: string, input: ChatChannelInput): Promise<ChatConversation> {
  const who = await chatAccess(session, orgId);
  requireAppRole(who, 'EDITOR');
  const { name, key } = cleanName(input.name);
  const description = cleanDescription(input.description);
  const invited = (await requireOrgPeople(orgId, input.members)).filter((e) => e !== who.email);
  const members = [who.email, ...invited];
  const id = uuid();
  await withScriptLock(async () => {
    await requireUniqueName(orgId, key, null);
    await chatConversations.insert({
      id,
      org_id: orgId,
      tipo: 'CANAL',
      nome: name,
      nome_chave: key,
      descricao: description,
      privado: input.private ? 'SIM' : 'NAO',
      chave_direta: '',
      voz: input.voice ? 'SIM' : '',
      membros: JSON.stringify(members),
      criado_por: who.email,
      criado_em: now(),
      seq: '0',
      total: '0',
      ultima_em: '',
      ultima_previa: '',
      ultimo_autor: '',
      fixadas: '[]',
      arquivada: '',
    });
    const row = (await chatConversations.byId(id))!;
    await addMemberRows(row, members);
    await writeLive(row);
  }, channelsLock(orgId));
  // Canal público aparece para todos (na lista, como "entrar"); privado, só para os convidados.
  await bumpInboxes(orgId, input.private ? members : [...(await activeMemberNames(orgId)).keys()]);
  const row = (await chatConversations.byId(id))!;
  return toConversation(row, who, await chatMembers.byId(memberId(id, who.email)));
}

export async function openDirectChat(session: AuthSession, orgId: string, emails: string[]): Promise<ChatConversation> {
  const who = await chatAccess(session, orgId);
  const others = (await requireOrgPeople(orgId, emails)).filter((e) => e !== who.email);
  if (!others.length) throw new PublicError('Escolha com quem conversar.');
  if (others.length + 1 > CHAT_LIMITS.directMax) throw new PublicError(`Conversa direta com até ${CHAT_LIMITS.directMax} pessoas. Para mais, crie um canal.`);
  const members = [who.email, ...others].sort();
  const key = members.join(',');
  const id = await withScriptLock(async () => {
    const existing = (await chatConversations.listWhere(orgId, { chave_direta: key }))[0];
    if (existing) return existing.data.id;
    const fresh = uuid();
    await chatConversations.insert({
      id: fresh,
      org_id: orgId,
      tipo: 'DIRETA',
      nome: '',
      nome_chave: '',
      descricao: '',
      privado: 'SIM',
      chave_direta: key,
      voz: '',
      membros: JSON.stringify(members),
      criado_por: who.email,
      criado_em: now(),
      seq: '0',
      total: '0',
      ultima_em: '',
      ultima_previa: '',
      ultimo_autor: '',
      fixadas: '[]',
      arquivada: '',
    });
    const row = (await chatConversations.byId(fresh))!;
    await addMemberRows(row, members);
    await writeLive(row);
    await bumpInboxes(orgId, members);
    return fresh;
  }, `chat.diretas.${orgId}`);
  const row = (await chatConversations.byId(id))!;
  return toConversation(row, who, await chatMembers.byId(memberId(id, who.email)));
}

/** Roda `fn` sob a trava da conversa com a linha relida (fresca) e devolve a conversa do ponto de vista de quem chamou. */
async function mutate(
  ctx: ConversationContext,
  fn: (row: ChatConversationRow) => Promise<{ inboxes?: string[] } | void>,
): Promise<ChatConversation> {
  const id = ctx.row.data.id;
  const result = await withScriptLock(async () => {
    const row = await chatConversations.byId(id);
    if (!row) throw new PublicError(NOT_FOUND);
    const out = await fn(row);
    await writeLive((await chatConversations.byId(id))!);
    return out;
  }, conversationLock(id));
  if (result?.inboxes?.length) await bumpInboxes(ctx.row.data.org_id, result.inboxes);
  const row = (await chatConversations.byId(id))!;
  return toConversation(row, ctx.who, isMember(row, ctx.who.email) ? await chatMembers.byId(memberId(id, ctx.who.email)) : null);
}

function requireChannel(ctx: ConversationContext): void {
  if (ctx.row.data.tipo !== 'CANAL') throw new PublicError('Isso só vale para canais.');
}

function requireManager(ctx: ConversationContext): void {
  requireChannel(ctx);
  if (!canManage(ctx.row, ctx.who)) throw new PublicError('Você não tem permissão para fazer isso.');
}

export async function updateChatChannel(session: AuthSession, id: string, patch: { name?: string; description?: string }): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  requireManager(ctx);
  return mutate(ctx, async (row) => {
    const changes: Partial<Record<'nome' | 'nome_chave' | 'descricao', string>> = {};
    if (patch.name !== undefined) {
      const { name, key } = cleanName(patch.name);
      await withScriptLock(() => requireUniqueName(row.data.org_id, key, row.data.id), channelsLock(row.data.org_id));
      Object.assign(changes, { nome: name, nome_chave: key });
    }
    if (patch.description !== undefined) changes.descricao = cleanDescription(patch.description);
    await chatConversations.update(row, changes);
    return { inboxes: chatMembersOf(row) };
  });
}

export async function joinChatChannel(session: AuthSession, id: string): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  requireChannel(ctx);
  return mutate(ctx, async (row) => {
    const members = chatMembersOf(row);
    if (members.includes(ctx.who.email)) return;
    await chatConversations.update(row, { membros: JSON.stringify([...members, ctx.who.email]) });
    await addMemberRows(row, [ctx.who.email]);
    return { inboxes: [ctx.who.email] };
  });
}

async function dropMember(row: ChatConversationRow, email: string): Promise<void> {
  await chatConversations.update(row, { membros: JSON.stringify(chatMembersOf(row).filter((e) => e !== email)) });
  const member = await chatMembers.byId(memberId(row.data.id, email));
  if (member) await chatMembers.remove([member]);
}

export async function leaveChatChannel(session: AuthSession, id: string): Promise<void> {
  const ctx = await requireConversation(session, id);
  if (ctx.row.data.tipo !== 'CANAL') throw new PublicError('Não dá para sair de uma conversa direta.');
  await mutate(ctx, async (row) => {
    if (!isMember(row, ctx.who.email)) return;
    await dropMember(row, ctx.who.email);
    return { inboxes: [ctx.who.email] };
  });
}

export async function addChatMembers(session: AuthSession, id: string, emails: string[]): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  requireChannel(ctx);
  requireJoined(ctx);
  const people = await requireOrgPeople(ctx.row.data.org_id, emails);
  return mutate(ctx, async (row) => {
    const members = chatMembersOf(row);
    const added = people.filter((e) => !members.includes(e));
    if (!added.length) return;
    await chatConversations.update(row, { membros: JSON.stringify([...members, ...added]) });
    await addMemberRows(row, added);
    return { inboxes: added };
  });
}

export async function removeChatMember(session: AuthSession, id: string, email: string): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  requireManager(ctx);
  const target = email.trim().toLowerCase();
  return mutate(ctx, async (row) => {
    if (!isMember(row, target)) return;
    await dropMember(row, target);
    return { inboxes: [target] };
  });
}

export async function archiveChatChannel(session: AuthSession, id: string, archived: boolean): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  requireManager(ctx);
  return mutate(ctx, async (row) => {
    await chatConversations.update(row, { arquivada: archived ? 'SIM' : '' });
    return { inboxes: chatMembersOf(row) };
  });
}

/**
 * Exclui o canal de vez (quem criou ou o Administrador do app): mensagens, vínculos, envios pendentes, avisos, arquivos
 * (`anexos/<org>/conversas/<id>/`) e o canal ao vivo. Quem estava nele vê o canal sumir da lista. Conversa direta não.
 */
export async function deleteChatChannel(session: AuthSession, id: string): Promise<void> {
  const ctx = await requireConversation(session, id);
  requireManager(ctx);
  const orgId = ctx.row.data.org_id;
  const members = chatMembersOf(ctx.row);
  await withScriptLock(async () => {
    const row = await chatConversations.byId(id);
    if (!row) return;
    const [messages, links, uploads, notices] = await Promise.all([
      chatMessages.listWhere(orgId, { conversa_id: id }),
      chatMembers.listWhere(orgId, { conversa_id: id }),
      chatUploads.listWhere(orgId, { conversa_id: id }),
      chatNotices.listWhere(orgId, { conversa_id: id }),
    ]);
    await Promise.all([chatMessages.remove(messages), chatMembers.remove(links), chatUploads.remove(uploads), chatNotices.remove(notices)]);
    await platform().files.removePrefix(`anexos/${orgId}/conversas/${id}/`);
    await chatConversations.remove([row]);
    await platform().store.removeLive([chatLiveKey(id)]);
  }, conversationLock(id));
  await bumpInboxes(orgId, members);
}

export async function setChatNotify(session: AuthSession, id: string, notify: ChatNotify): Promise<ChatConversation> {
  const ctx = await requireConversation(session, id);
  const member = requireJoined(ctx);
  await chatMembers.update(member, { avisar: notify === 'ALL' ? 'TUDO' : notify === 'NONE' ? 'NADA' : 'MENCOES' });
  return toConversation(ctx.row, ctx.who, await chatMembers.byId(member.data.id));
}
