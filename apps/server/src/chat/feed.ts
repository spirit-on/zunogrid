import {
  FEED_LIMITS,
  FEED_REACTIONS,
  chatPreview,
  previousMonth,
  type AuthSession,
  type ChatUploadRequest,
  type ChatUploadTicket,
  type FeedComment,
  type FeedPage,
  type FeedPost,
  type FeedPostInput,
  type FeedKudos,
  FEED_KUDOS,
} from '@smarthub/shared';
import { chatFeed, chatFeedComments, userNames, type ChatFeedRow } from '../db';
import { activeMemberNames } from '../orgs/access';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { platform } from '../platform/context';
import { attachmentsOf, consumeUploadsFor, issueUpload, publicAttachment, trashAttachments } from './media';
import { notify } from '../notifications/service';
import { chatAccess, type ChatAccess } from './service';

/**
 * Feed das Conversas: publicações para a org toda. Ver packages/shared/src/feed.ts. Todo membro com o app publica,
 * comenta e reage; quem escreveu edita e apaga; o Administrador do app fixa e apaga de qualquer um. Mídias pelo mesmo
 * caminho das mensagens (link assinado; escopo `feed`), só fotos e vídeos.
 */

const POST_NOT_FOUND = 'Publicação não encontrada.';
const MEDIA = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'mp4', 'webm', 'mov', 'm4v']);
const READ_LINK_MS = 6 * 60 * 60_000;
const now = () => new Date().toISOString();
const monthOf = (iso: string) => iso.slice(0, 7);
export const feedLiveKey = (orgId: string) => `chatf.${orgId}`;

function parse<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

async function bump(orgId: string): Promise<void> {
  await platform().store.mergeLive(feedLiveKey(orgId), { org: orgId, versao: uuid() });
}

async function requirePost(session: AuthSession, postId: string): Promise<{ row: ChatFeedRow; who: ChatAccess }> {
  const row = await chatFeed.byId(postId);
  if (!row) throw new PublicError(POST_NOT_FOUND);
  try {
    return { row, who: await chatAccess(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad|não está instalado/.test(error.message)) throw new PublicError(POST_NOT_FOUND);
    throw error;
  }
}

function toComment(row: { data: Record<string, string> }, names: Map<string, string>): FeedComment {
  const d = row.data;
  return {
    id: d.id!,
    author: d.autor!,
    authorName: names.get(d.autor!) || d.autor!.split('@')[0]!,
    text: d.texto!,
    mentions: parse<string[]>(d.mencoes!, []),
    parentId: d.resposta_a || null,
    likes: parse<string[]>(d.curtidas!, []),
    createdAt: d.criado_em!,
  };
}

/** Prévia do post: os 3 últimos comentários de primeiro nível, com as respostas deles. */
function previewComments(list: FeedComment[]): FeedComment[] {
  const roots = new Set(list.filter((c) => !c.parentId).slice(-3).map((c) => c.id));
  return list.filter((c) => roots.has(c.id) || (c.parentId && roots.has(c.parentId)));
}

async function toPosts(rows: ChatFeedRow[], who: ChatAccess): Promise<FeedPost[]> {
  const names = await userNames();
  const comments = await Promise.all(rows.map((r) => (Number(r.data.comentarios) > 0 ? chatFeedComments.listWhere(r.data.org_id, { post_id: r.data.id }) : Promise.resolve([]))));
  return rows.map((row, i) => {
    const d = row.data;
    const list = comments[i]!.map((c) => toComment(c, names)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const mine = d.autor === who.email;
    return {
      id: d.id,
      author: d.autor,
      authorName: names.get(d.autor) || d.autor.split('@')[0]!,
      text: d.texto,
      mentions: parse<string[]>(d.mencoes, []),
      mentionAll: d.todos === 'SIM',
      kudos: parse<FeedKudos | null>(d.kudos, null),
      media: attachmentsOf(d.anexos).map(publicAttachment),
      reactions: parse<Record<string, string[]>>(d.reacoes, {}),
      pinned: d.fixado === 'SIM',
      commentCount: list.length,
      comments: previewComments(list),
      createdAt: d.criado_em,
      editedAt: d.editado_em,
      canDelete: mine || who.appRole === 'ADMIN',
      canEdit: mine,
    };
  });
}

const byNewest = (a: ChatFeedRow, b: ChatFeedRow) => b.data.criado_em.localeCompare(a.data.criado_em);

export async function getFeed(session: AuthSession, orgId: string, before: string | null): Promise<FeedPage> {
  const who = await chatAccess(session, orgId);
  if (before !== null && !/^\d{4}-\d{2}$/.test(before)) throw new PublicError('Requisição inválida.');
  let month = before ?? monthOf(now());
  const rows: ChatFeedRow[] = [];
  let scanned = 0;
  // Junta meses (do mais novo para trás) até ter uma página ou olhar o máximo de meses de uma vez.
  while (rows.length < FEED_LIMITS.pageSize && scanned < FEED_LIMITS.monthsPerLoad) {
    rows.push(...(await chatFeed.listWhere(orgId, { mes: month })));
    month = previousMonth(month);
    scanned++;
  }
  // Meses seguidos sem nada: considera que acabou (o feed da org ainda não existia antes disso).
  const exhausted = rows.length === 0;
  const pinnedRows = before === null ? await chatFeed.listWhere(orgId, { fixado: 'SIM' }) : [];
  const pinnedIds = new Set(pinnedRows.map((r) => r.data.id));
  return {
    posts: await toPosts(rows.filter((r) => !pinnedIds.has(r.data.id)).sort(byNewest), who),
    pinned: await toPosts(pinnedRows.sort(byNewest), who),
    before: exhausted ? null : month,
    liveKey: feedLiveKey(orgId),
    canModerate: who.appRole === 'ADMIN',
  };
}

export async function startFeedUpload(session: AuthSession, orgId: string, request: ChatUploadRequest): Promise<ChatUploadTicket> {
  const who = await chatAccess(session, orgId);
  return issueUpload(orgId, 'feed', who.email, request, MEDIA);
}

function cleanText(value: unknown, max: number, required: boolean): string {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim();
  if (required && !text) throw new PublicError('Escreva alguma coisa.');
  if (text.length > max) throw new PublicError(`Texto com no máximo ${max} caracteres.`);
  return text;
}

/** Menções: só gente da org (a lista do Conversas), sem a própria pessoa. */
async function cleanMentions(who: ChatAccess, mentions: string[]): Promise<string[]> {
  const names = await userNames();
  return [...new Set(mentions.map((e) => String(e).toLowerCase()))].filter((e) => e !== who.email && names.has(e)).slice(0, 50);
}

function feedPath(who: ChatAccess) {
  return `/o/${who.org.data.chave}/conversas/feed`;
}

/** `@todos`: só a partir de Editor; avisa todo mundo ativo da org (menos quem escreveu). */
async function everyone(who: ChatAccess, orgId: string, mentionAll: boolean): Promise<string[]> {
  if (!mentionAll) return [];
  if (who.appRole === 'VIEWER') throw new PublicError('Leitor não pode mencionar @todos.');
  return [...(await activeMemberNames(orgId)).keys()].filter((e) => e !== who.email);
}

export async function createFeedPost(session: AuthSession, orgId: string, input: FeedPostInput): Promise<FeedPost> {
  const who = await chatAccess(session, orgId);
  const all = await everyone(who, orgId, input.mentionAll);
  if (input.media.length > FEED_LIMITS.media) throw new PublicError(`Até ${FEED_LIMITS.media} fotos ou vídeos por publicação.`);
  // Kudos: o cartão já é o conteúdo (texto opcional); quem recebe é gente da org, não a própria pessoa.
  let kudos: FeedKudos | null = null;
  if (input.kudos) {
    if (!FEED_KUDOS.some((k) => k.value === input.kudos!.type)) throw new PublicError('Tipo de kudos inválido.');
    const to = await cleanMentions(who, input.kudos.to);
    if (!to.length) throw new PublicError('Escolha quem recebe o kudos.');
    if (to.length > 10) throw new PublicError('Kudos para até 10 pessoas.');
    kudos = { type: input.kudos.type, to };
  }
  const text = cleanText(input.text, FEED_LIMITS.text, input.media.length === 0 && !kudos);
  const mentions = (await cleanMentions(who, input.mentions)).filter((e) => !kudos?.to.includes(e));
  const media = await consumeUploadsFor(orgId, 'feed', who.email, input.media);
  const at = now();
  const id = uuid();
  await chatFeed.insert({
    id,
    org_id: orgId,
    autor: who.email,
    texto: text,
    anexos: JSON.stringify(media),
    mencoes: JSON.stringify(mentions),
    todos: input.mentionAll ? 'SIM' : '',
    kudos: kudos ? JSON.stringify(kudos) : '',
    reacoes: '{}',
    fixado: '',
    comentarios: '0',
    mes: monthOf(at),
    criado_em: at,
    editado_em: '',
  });
  const author = session.user.name || who.email.split('@')[0]!;
  const kudosLabel = kudos ? FEED_KUDOS.find((k) => k.value === kudos!.type)! : null;
  await Promise.all([
    bump(orgId),
    kudos && kudosLabel
      ? notify(orgId, kudos.to, { kind: 'feed', title: `${kudosLabel.emoji} ${author} te deu kudos: ${kudosLabel.label}`, body: text || 'Veja no Feed', path: feedPath(who), tag: `feed.${id}` }, who.email)
      : Promise.resolve(),
    notify(orgId, mentions, { kind: 'feed', title: `${author} mencionou você no Feed`, body: chatPreview(text, media) || 'Nova publicação', path: feedPath(who), tag: `feed.${id}` }, who.email),
    notify(orgId, all.filter((e) => !mentions.includes(e)), { kind: 'feed', title: `${author} publicou para todos no Feed`, body: chatPreview(text, media) || 'Nova publicação', path: feedPath(who), tag: `feed.${id}` }, who.email),
  ]);
  return (await toPosts([(await chatFeed.byId(id))!], who))[0]!;
}

async function requireAuthor(session: AuthSession, postId: string) {
  const ctx = await requirePost(session, postId);
  if (ctx.row.data.autor !== ctx.who.email) throw new PublicError('Só quem publicou pode editar.');
  return ctx;
}

export async function updateFeedPost(session: AuthSession, postId: string, text: string, mentions: string[], mentionAll: boolean): Promise<FeedPost> {
  const { row, who } = await requireAuthor(session, postId);
  const clean = cleanText(text, FEED_LIMITS.text, attachmentsOf(row.data.anexos).length === 0);
  // Editar não avisa de novo; só confere quem pode usar @todos.
  if (mentionAll && row.data.todos !== 'SIM' && who.appRole === 'VIEWER') throw new PublicError('Leitor não pode mencionar @todos.');
  await chatFeed.update(row, { texto: clean, mencoes: JSON.stringify(await cleanMentions(who, mentions)), todos: mentionAll ? 'SIM' : '', editado_em: now() });
  await bump(row.data.org_id);
  return (await toPosts([(await chatFeed.byId(postId))!], who))[0]!;
}

export async function deleteFeedPost(session: AuthSession, postId: string): Promise<void> {
  const { row, who } = await requirePost(session, postId);
  if (row.data.autor !== who.email && who.appRole !== 'ADMIN') throw new PublicError('Só quem publicou ou o Administrador do app pode apagar.');
  await chatFeedComments.remove(await chatFeedComments.listWhere(row.data.org_id, { post_id: postId }));
  await trashAttachments(attachmentsOf(row.data.anexos));
  await chatFeed.remove([row]);
  await bump(row.data.org_id);
}

export async function reactFeedPost(session: AuthSession, postId: string, emoji: string): Promise<FeedPost> {
  const { row, who } = await requirePost(session, postId);
  if (!(FEED_REACTIONS as readonly string[]).includes(emoji)) throw new PublicError('Reação inválida.');
  await withScriptLock(async () => {
    const fresh = (await chatFeed.byId(postId))!;
    const reactions = parse<Record<string, string[]>>(fresh.data.reacoes, {});
    const list = reactions[emoji] ?? [];
    reactions[emoji] = list.includes(who.email) ? list.filter((e) => e !== who.email) : [...list, who.email];
    if (!reactions[emoji]!.length) delete reactions[emoji];
    await chatFeed.update(fresh, { reacoes: JSON.stringify(reactions) });
  }, `feed.${postId}`);
  await bump(row.data.org_id);
  return (await toPosts([(await chatFeed.byId(postId))!], who))[0]!;
}

export async function pinFeedPost(session: AuthSession, postId: string, pinned: boolean): Promise<FeedPost> {
  const { row, who } = await requirePost(session, postId);
  if (who.appRole !== 'ADMIN') throw new PublicError('Só o Administrador do app fixa publicações.');
  await chatFeed.update(row, { fixado: pinned ? 'SIM' : '' });
  await bump(row.data.org_id);
  return (await toPosts([(await chatFeed.byId(postId))!], who))[0]!;
}

export async function getFeedComments(session: AuthSession, postId: string): Promise<FeedComment[]> {
  const { row } = await requirePost(session, postId);
  const names = await userNames();
  return (await chatFeedComments.listWhere(row.data.org_id, { post_id: postId })).map((c) => toComment(c, names)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function recount(postId: string): Promise<void> {
  const row = (await chatFeed.byId(postId))!;
  await chatFeed.update(row, { comentarios: String(await chatFeedComments.countWhere(row.data.org_id, { post_id: postId })) });
}

export async function addFeedComment(session: AuthSession, postId: string, text: string, mentions: string[], parentId: string | null): Promise<FeedPost> {
  const { row, who } = await requirePost(session, postId);
  const clean = cleanText(text, FEED_LIMITS.comment, true);
  const cited = await cleanMentions(who, mentions);
  // Resposta de resposta vira resposta do comentário de cima (um nível só).
  let parent = parentId ? await chatFeedComments.byId(parentId) : null;
  if (parentId && (!parent || parent.data.post_id !== postId)) throw new PublicError('Comentário não encontrado.');
  const replied = parent?.data.autor ?? null;
  if (parent?.data.resposta_a) parent = await chatFeedComments.byId(parent.data.resposta_a);
  await chatFeedComments.insert({ id: uuid(), org_id: row.data.org_id, post_id: postId, resposta_a: parent?.data.id ?? '', autor: who.email, texto: clean, mencoes: JSON.stringify(cited), curtidas: '[]', criado_em: now() });
  await withScriptLock(() => recount(postId), `feed.${postId}`);
  const author = session.user.name || who.email.split('@')[0]!;
  const skip = (e: string | null) => !e || e === who.email || cited.includes(e);
  const toReplied = replied && !skip(replied) ? [replied] : [];
  const toAuthor = !skip(row.data.autor) && row.data.autor !== replied ? [row.data.autor] : [];
  const push = (emails: string[], title: string) => notify(row.data.org_id, emails, { kind: 'feed', title, body: clean.slice(0, 120), path: feedPath(who), tag: `feed.${postId}` }, who.email);
  await Promise.all([
    bump(row.data.org_id),
    push(cited, `${author} mencionou você num comentário`),
    push(toReplied, `${author} respondeu o seu comentário`),
    push(toAuthor, `${author} comentou a sua publicação`),
  ]);
  return (await toPosts([(await chatFeed.byId(postId))!], who))[0]!;
}

export async function likeFeedComment(session: AuthSession, commentId: string): Promise<FeedPost> {
  const comment = await chatFeedComments.byId(commentId);
  if (!comment) throw new PublicError('Comentário não encontrado.');
  const { row, who } = await requirePost(session, comment.data.post_id);
  await withScriptLock(async () => {
    const fresh = await chatFeedComments.byId(commentId);
    if (!fresh) return;
    const likes = parse<string[]>(fresh.data.curtidas, []);
    await chatFeedComments.update(fresh, { curtidas: JSON.stringify(likes.includes(who.email) ? likes.filter((e) => e !== who.email) : [...likes, who.email]) });
  }, `feed.${row.data.id}`);
  await bump(row.data.org_id);
  return (await toPosts([(await chatFeed.byId(row.data.id))!], who))[0]!;
}

export async function deleteFeedComment(session: AuthSession, commentId: string): Promise<FeedPost> {
  const comment = await chatFeedComments.byId(commentId);
  if (!comment) throw new PublicError('Comentário não encontrado.');
  const { row, who } = await requirePost(session, comment.data.post_id);
  if (comment.data.autor !== who.email && who.appRole !== 'ADMIN') throw new PublicError('Só quem comentou ou o Administrador do app pode apagar.');
  // Apagar um comentário leva as respostas junto.
  const replies = comment.data.resposta_a ? [] : await chatFeedComments.listWhere(row.data.org_id, { resposta_a: comment.data.id });
  await chatFeedComments.remove([comment, ...replies]);
  await withScriptLock(() => recount(row.data.id), `feed.${row.data.id}`);
  await bump(row.data.org_id);
  return (await toPosts([(await chatFeed.byId(row.data.id))!], who))[0]!;
}

export async function getFeedMediaUrl(session: AuthSession, postId: string, index: number): Promise<string> {
  const { row } = await requirePost(session, postId);
  const media = attachmentsOf(row.data.anexos)[index];
  if (!media) throw new PublicError('Arquivo não encontrado.');
  return platform().files.signRead(media.path, READ_LINK_MS, null);
}
