import { createHash } from 'node:crypto';
import { NOTIFY_KINDS, NOTIFY_LIMITS, previousMonth, type AppId, type AppNotification, type AuthSession, type NotificationPrefs, type NotificationsPage, type NotifyKind } from '@smarthub/shared';
import { doNotDisturb, sendPushTo, stillInOrg, vapidKeys } from '../chat/notify';
import { findOrgById, notificationsTable, type NotificationRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { appUrl } from '../mail';
import { platform } from '../platform/context';
import { prefsOf, savePrefs, wantsPush } from './prefs';
import { canUseApp } from '../orgs/access';

/**
 * Notificações: `notify` grava na central de cada pessoa, troca a versão do canal dela (`live/notif.<chave>`, só o dono
 * lê) e manda o push (se a pessoa quer esse tipo e não está em "não perturbe" na org). Melhor esforço: nunca derruba a
 * ação que gerou o aviso.
 */

const monthOf = (iso: string) => iso.slice(0, 7);
export const notifLiveKey = (email: string) => `notif.${createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 32)}`;

export interface Notice {
  kind: NotifyKind;
  title: string;
  body: string;
  /** Caminho do app, `/o/ACME/...`. */
  path: string;
  /** Agrupa no aparelho (a nova substitui a anterior com a mesma etiqueta). */
  tag?: string;
}

/**
 * Troca a versão do canal da pessoa. Com `last`, o canal leva também o último aviso (título, texto e caminho): o app
 * de desktop (Electron, que não recebe Web Push) mostra a notificação do sistema a partir dele.
 */
export async function bump(email: string, last?: { title: string; body: string; path: string; tag: string }): Promise<void> {
  await platform().store.mergeLive(notifLiveKey(email), { dono: email, versao: uuid(), ...(last ? { ultimo: { ...last, id: uuid(), em: Date.now() } } : {}) });
}

/** App de cada tipo de aviso (quem está sem acesso ao app não recebe). */
const APP_OF: Record<NotifyKind, AppId> = { conversas: 'conversas', feed: 'conversas', projetos: 'projetos', crm: 'crm', rh: 'rh', desempenho: 'desempenho', okrs: 'okrs', formularios: 'formularios', agenda: 'agenda', flow: 'flow' };

async function deliver(orgId: string, email: string, notice: Notice): Promise<void> {
  if (!(await stillInOrg(orgId, email)) || !(await canUseApp(orgId, email, APP_OF[notice.kind]))) return;
  const at = new Date().toISOString();
  await notificationsTable().insert({
    id: uuid(),
    email,
    org_id: orgId,
    tipo: notice.kind,
    titulo: notice.title.slice(0, 200),
    corpo: notice.body.slice(0, 500),
    caminho: notice.path,
    lida: '',
    mes: monthOf(at),
    criado_em: at,
  });
  const tag = notice.tag ?? `${notice.kind}.${notice.path}`;
  const wants = (await wantsPush(email, notice.kind)) && !(await doNotDisturb(orgId, email));
  await bump(email, wants ? { title: notice.title, body: notice.body, path: notice.path, tag } : undefined);
  if (wants) await sendPushTo(email, { title: notice.title, body: notice.body, url: `${appUrl()}/#${notice.path}`, tag });
}

/** Avisa estas pessoas (sem repetir e sem `except`, que costuma ser quem fez a ação). */
export async function notify(orgId: string, emails: (string | null | undefined)[], notice: Notice, except?: string): Promise<void> {
  const skip = except?.toLowerCase();
  const targets = [...new Set(emails.filter((e): e is string => !!e).map((e) => e.toLowerCase()))].filter((e) => e !== skip);
  const results = await Promise.allSettled(targets.map((email) => deliver(orgId, email, notice)));
  for (const r of results) if (r.status === 'rejected') console.warn('[notify] falhou', r.reason);
}

/* -------------------------------------------------------------------------------------------- central */

async function toItems(rows: NotificationRow[]): Promise<AppNotification[]> {
  const orgIds = [...new Set(rows.map((r) => r.data.org_id))];
  const orgs = new Map((await Promise.all(orgIds.map((id) => findOrgById(id)))).filter(Boolean).map((o) => [o!.data.id, o!.data.nome] as const));
  return rows.map((r) => ({
    id: r.data.id,
    kind: (NOTIFY_KINDS.some((k) => k.value === r.data.tipo) ? r.data.tipo : 'feed') as NotifyKind,
    orgId: r.data.org_id,
    orgName: orgs.get(r.data.org_id) ?? '',
    title: r.data.titulo,
    body: r.data.corpo,
    path: r.data.caminho,
    read: r.data.lida === 'SIM',
    createdAt: r.data.criado_em,
  }));
}

export async function getNotifications(session: AuthSession, before: string | null): Promise<NotificationsPage> {
  const email = session.user.email.toLowerCase();
  if (before !== null && !/^\d{4}-\d{2}$/.test(before)) throw new PublicError('Requisição inválida.');
  let month = before ?? monthOf(new Date().toISOString());
  const rows: NotificationRow[] = [];
  for (let i = 0; i < NOTIFY_LIMITS.months && rows.length < NOTIFY_LIMITS.page; i++) {
    rows.push(...(await notificationsTable().whereAll({ email, mes: month })));
    month = previousMonth(month);
  }
  rows.sort((a, b) => b.data.criado_em.localeCompare(a.data.criado_em));
  const [unread, keys, prefs] = await Promise.all([notificationsTable().count({ email, lida: '' }), vapidKeys(), prefsOf(email)]);
  return {
    items: await toItems(rows.slice(0, NOTIFY_LIMITS.page * 2)),
    unread,
    before: rows.length ? month : null,
    liveKey: notifLiveKey(email),
    pushKey: keys.publicKey,
    prefs,
  };
}

export async function markNotificationsRead(session: AuthSession, ids: string[] | null): Promise<void> {
  const email = session.user.email.toLowerCase();
  const table = notificationsTable();
  const rows = ids === null ? (await table.whereAll({ email, lida: '' })).slice(0, 500) : (await Promise.all(ids.slice(0, 200).map((id) => table.byDocId(id)))).filter((r): r is NotificationRow => !!r && r.data.email === email && r.data.lida !== 'SIM');
  await Promise.all(rows.map((r) => table.update(r, { lida: 'SIM' })));
  if (rows.length) await bump(email);
}

export async function setNotificationPrefs(session: AuthSession, prefs: NotificationPrefs): Promise<NotificationPrefs> {
  return savePrefs(session.user.email, prefs);
}

export async function sendTestNotification(session: AuthSession): Promise<number> {
  return sendPushTo(session.user.email.toLowerCase(), { title: 'Zunogrid', body: 'Notificações ligadas neste aparelho. 🎉', url: `${appUrl()}/#/notificacoes`, tag: 'teste' });
}

/** Limpeza (Function agendada `chatTasks`): notificações com mais de `keepMonths` meses saem. */
export async function purgeOldNotifications(): Promise<void> {
  let month = monthOf(new Date().toISOString());
  for (let i = 0; i < NOTIFY_LIMITS.keepMonths; i++) month = previousMonth(month);
  for (let i = 0; i < 12; i++) {
    const rows = await notificationsTable().where('mes', month);
    if (rows.length) await notificationsTable().deleteRows(rows);
    month = previousMonth(month);
  }
}
