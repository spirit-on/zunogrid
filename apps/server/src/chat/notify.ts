import { createECDH, createHash } from 'node:crypto';
import { chatPersonKey, chatPreview, type AuthSession, type ChatAttachment, type ChatPushSubscription } from '@smarthub/shared';
import {
  allChatRows,
  chatConversations,
  chatMembers,
  chatNotices,
  chatPushTable,
  chatStatus,
  deleteDocs,
  findMember,
  findOrgById,
  findUserByEmail,
  isUserActive,
  userRole,
  userNames,
  type ChatConversationRow,
} from '../db';
import { PublicError } from '../lib/errors';
import { cacheGet, cachePut } from '../lib/cache';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { platform } from '../platform/context';
import type { VapidKeys } from '../platform/types';
import { trashFile } from '../storage/files';
import { chatMembersOf } from './keys';
import { memberId, notifyOf, type ConversationContext } from './service';
import { wantsPush } from '../notifications/prefs';
import { canUseApp } from '../orgs/access';
import { bump, purgeOldNotifications } from '../notifications/service';
import { runAgendaReminders } from '../agenda/service';

/**
 * Avisos do Conversas. Push (Web Push com VAPID; as chaves nascem no servidor e ficam em `_config/push`) para quem tem
 * notificação ligada; para quem não tem, um aviso pendente vira e-mail de resumo se continuar sem ler por 15 min
 * (`runChatTasks`, Function agendada `chatTasks`). Ninguém é avisado em "não perturbe" nem enquanto lê a conversa.
 */

const VIEWING_MS = 90_000;
const EMAIL_AFTER_MS = 15 * 60_000;
const EMAIL_GAP_S = 60 * 60;

/** Chaves VAPID do servidor (públicas para a tela se inscrever; a privada nunca sai daqui). */
export async function vapidKeys(): Promise<VapidKeys> {
  const { store } = platform();
  const doc = await store.get('_config', 'push');
  if (doc?.data.publico && doc.data.privado) return { publicKey: doc.data.publico, privateKey: doc.data.privado };
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const keys = { publico: ecdh.getPublicKey().toString('base64url'), privado: Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32).toString('base64url') };
  if (!(await store.create('_config', 'push', keys))) return vapidKeys();
  return { publicKey: keys.publico, privateKey: keys.privado };
}

/**
 * Serviços de push conhecidos (Chrome/Android, Firefox, Safari, Edge). O servidor faz a chamada para o endpoint que o
 * navegador informou: qualquer outro endereço seria um jeito de fazer a Function chamar endereços internos.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

/** Ainda pode receber avisos desta org: cadastro ativo e (membro da org ou OWNER/ADMIN global). */
export async function stillInOrg(orgId: string, email: string): Promise<boolean> {
  const [user, member] = await Promise.all([findUserByEmail(email), findMember(orgId, email)]);
  if (!user || !isUserActive(user)) return false;
  return !!member || userRole(user) !== 'MEMBER';
}

const pushId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

export async function savePushSubscription(session: AuthSession, sub: ChatPushSubscription): Promise<void> {
  const endpoint = String(sub?.endpoint ?? '');
  const p256dh = String(sub?.keys?.p256dh ?? '');
  const auth = String(sub?.keys?.auth ?? '');
  if (!isPushEndpoint(endpoint) || endpoint.length > 1000 || !p256dh || p256dh.length > 200 || !auth || auth.length > 100) {
    throw new PublicError('Inscrição de notificação inválida.');
  }
  const table = chatPushTable();
  const id = pushId(endpoint);
  const data = { id, email: session.user.email.toLowerCase(), endpoint, p256dh, auth, criado_em: new Date().toISOString() };
  const existing = await table.byDocId(id);
  if (existing) await table.update(existing, data);
  else await table.insert(data);
}

export async function removePushSubscription(session: AuthSession, endpoint: string): Promise<void> {
  const table = chatPushTable();
  const existing = await table.byDocId(pushId(String(endpoint)));
  if (existing && existing.data.email === session.user.email.toLowerCase()) await table.deleteRows([existing]);
}

export const statusId = (orgId: string, email: string) => `${orgId}_${chatPersonKey(email)}`;

interface SentMessage {
  seq: number;
  author: string;
  text: string;
  mentions: string[];
  attachments: ChatAttachment[];
}

function titleFor(row: ChatConversationRow, authorName: string, others: number): { title: string; body: (preview: string) => string } {
  if (row.data.tipo === 'CANAL') return { title: `#${row.data.nome}`, body: (p) => `${authorName}: ${p}` };
  if (others > 1) return { title: `${authorName} (grupo)`, body: (p) => p };
  return { title: authorName, body: (p) => p };
}

/**
 * Avisa os membros da conversa sobre uma mensagem nova (push ou aviso para o e-mail). Tudo em paralelo (as pessoas e,
 * de cada uma, os aparelhos): quem envia espera esta função, e em fila cada push (100–500 ms nos serviços do Google e
 * da Apple) somava segundos ao envio.
 */
export async function notifyMessage(ctx: ConversationContext, row: ChatConversationRow, sent: SentMessage): Promise<void> {
  const orgId = row.data.org_id;
  const members = chatMembersOf(row).filter((e) => e !== sent.author);
  if (!members.length) return;
  const author = await findUserByEmail(sent.author);
  const authorName = author?.data.nome || sent.author.split('@')[0]!;
  const preview = chatPreview(sent.text, sent.attachments) || 'Nova mensagem';
  const { title, body } = titleFor(row, authorName, members.length);
  const url = `${appUrl()}/#/o/${ctx.who.org.data.chave}/conversas/${row.data.id}`;
  const payload = JSON.stringify({ title, body: body(preview), tag: row.data.id, url });
  let keys: Promise<VapidKeys> | null = null;

  async function notifyOne(email: string): Promise<void> {
    const [member, status, inOrg, subs] = await Promise.all([
      chatMembers.byId(memberId(row.data.id, email)),
      chatStatus.byId(statusId(orgId, email)),
      stillInOrg(orgId, email),
      chatPushTable().where('email', email),
    ]);
    if (!member || !inOrg || !(await canUseApp(orgId, email, 'conversas'))) return;
    const mode = notifyOf(row, member);
    if (mode === 'NONE' || (mode === 'MENTIONS' && !sent.mentions.includes(email))) return;
    if (status?.data.nao_perturbe === 'SIM') return;
    if (!(await wantsPush(email, 'conversas'))) return;
    // App de desktop: o aviso vai pelo canal da pessoa (sem gravar na central).
    await bump(email, { title, body: body(preview), path: `/o/${ctx.who.org.data.chave}/conversas/${row.data.id}`, tag: row.data.id });
    if (Date.now() - (Date.parse(member.data.vendo_em || '') || 0) < VIEWING_MS) return;
    if (!subs.length) {
      await chatNotices.create({
        id: `${row.data.id}_${chatPersonKey(email)}`,
        org_id: orgId,
        email,
        conversa_id: row.data.id,
        vence_em: new Date(Date.now() + EMAIL_AFTER_MS).toISOString(),
      });
      return;
    }
    keys ??= vapidKeys();
    const vapid = await keys;
    await Promise.all(
      subs
        .filter((sub) => isPushEndpoint(sub.data.endpoint))
        .map(async (sub) => {
          try {
            const result = await platform().push.send({ endpoint: sub.data.endpoint, p256dh: sub.data.p256dh, auth: sub.data.auth }, payload, vapid, appUrl());
            if (result === 'gone') await chatPushTable().deleteRows([sub]);
          } catch (error) {
            // Push é melhor esforço: não desfaz a mensagem.
            console.warn('[chat] push falhou', error);
          }
        }),
    );
  }

  const results = await Promise.allSettled(members.map(notifyOne));
  for (const r of results) if (r.status === 'rejected') console.warn('[chat] aviso falhou', r.reason);
}

/**
 * Push para os aparelhos de uma pessoa (melhor esforço: falha não desfaz nada; inscrição vencida sai). Devolve quantos
 * aparelhos aceitaram. Quem chama decide se a pessoa quer (preferências, "não perturbe").
 */
export async function sendPushTo(email: string, message: { title: string; body: string; url: string; tag: string }): Promise<number> {
  const subs = (await chatPushTable().where('email', email)).filter((sub) => isPushEndpoint(sub.data.endpoint));
  if (!subs.length) return 0;
  const vapid = await vapidKeys();
  const results = await Promise.allSettled(
    subs.map(async (sub) => {
      const result = await platform().push.send({ endpoint: sub.data.endpoint, p256dh: sub.data.p256dh, auth: sub.data.auth }, JSON.stringify(message), vapid, appUrl());
      if (result === 'gone') await chatPushTable().deleteRows([sub]);
      return result;
    }),
  );
  return results.filter((r) => r.status === 'fulfilled' && r.value !== 'gone').length;
}

/** "Não perturbe" do Conversas nesta org (vale para todo push da org). */
export async function doNotDisturb(orgId: string, email: string): Promise<boolean> {
  return (await chatStatus.byId(statusId(orgId, email)))?.data.nao_perturbe === 'SIM';
}

/**
 * Tarefas agendadas (Function `chatTasks`, a cada 10 min): e-mail de resumo para quem continua sem ler (no máximo 1 por
 * hora por pessoa) e limpeza dos envios de mídia vencidos e não usados.
 */
export async function runChatTasks(): Promise<void> {
  await purgeOldNotifications().catch((e) => console.warn('[notify] limpeza falhou', e));
  await runAgendaReminders().catch((e) => console.warn('[agenda] lembretes falharam', e));
  const at = Date.now();
  const notices = (await allChatRows('chat_avisos')).filter((n) => Date.parse(n.data.vence_em) <= at);
  const byEmail = new Map<string, typeof notices>();
  for (const n of notices) byEmail.set(n.data.email, [...(byEmail.get(n.data.email) ?? []), n]);
  const names = byEmail.size ? await userNames() : new Map<string, string>();
  for (const [email, list] of byEmail) {
    if (await cacheGet(`chat-email:${email}`)) continue; // segura para depois da janela
    const lines: { text: string; url: string }[] = [];
    for (const n of list) {
      const row = await chatConversations.byId(n.data.conversa_id);
      const member = row && (await chatMembers.byId(memberId(row.data.id, email)));
      if (!row || !member || !(await stillInOrg(row.data.org_id, email))) continue;
      const unread = (Number(row.data.total) || 0) - (Number(member.data.lida_total) || 0);
      if (unread <= 0) continue;
      const org = await findOrgById(row.data.org_id);
      const name =
        row.data.tipo === 'CANAL'
          ? `#${row.data.nome}`
          : chatMembersOf(row)
              .filter((e) => e !== email)
              .map((e) => names.get(e) || e.split('@')[0])
              .join(', ');
      const who = names.get(row.data.ultimo_autor) || row.data.ultimo_autor.split('@')[0] || '';
      lines.push({
        text: `${name} (${unread} ${unread === 1 ? 'nova' : 'novas'}) — ${who}: ${row.data.ultima_previa}`,
        url: `${appUrl()}/#/o/${org?.data.chave ?? ''}/conversas/${row.data.id}`,
      });
    }
    await deleteDocs('chat_avisos', list.map((n) => n.docId));
    if (!lines.length) continue;
    const title = 'Mensagens esperando por você';
    const paragraphs = ['Você tem mensagens sem ler no Zunogrid:', ...lines.map((l) => l.text)];
    await sendEmail({
      to: email,
      subject: `Conversas: ${lines.length === 1 ? 'mensagem nova' : `${lines.length} conversas com mensagens novas`} no Zunogrid`,
      text: `${paragraphs.join('\n')}\n\nAbrir: ${lines[0]!.url}`,
      html: emailHtml({
        title,
        paragraphs,
        action: { label: 'Abrir as conversas', url: lines[0]!.url },
        footer: 'Você recebeu este aviso porque não tem as notificações do Zunogrid ligadas neste aparelho.',
      }),
    });
    await cachePut(`chat-email:${email}`, '1', EMAIL_GAP_S);
  }

  const uploads = (await allChatRows('chat_envios')).filter((u) => Date.parse(u.data.vence_em) < at);
  for (const u of uploads) await trashFile(u.data.arquivo);
  await deleteDocs('chat_envios', uploads.map((u) => u.docId));
}
