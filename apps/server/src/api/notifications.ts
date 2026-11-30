import { NOTIFY_KINDS, type NotificationPrefs, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as notifications from '../notifications/service';
import { expose } from './expose';
import { requireObject } from './validate';

/** Central de notificações e preferências de push. */
export const notificationsApi: Pick<ServerImpl, 'getNotifications' | 'markNotificationsRead' | 'setNotificationPrefs' | 'sendTestNotification'> = {
  getNotifications: expose('getNotifications', async (token, before) => {
    if (before !== null && before !== undefined && typeof before !== 'string') throw new PublicError('Requisição inválida.');
    return notifications.getNotifications(await requireSession(token), (before as string | null | undefined) ?? null);
  }),
  markNotificationsRead: expose('markNotificationsRead', async (token, ids) => {
    if (ids !== null && (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || id.length > 100))) throw new PublicError('Requisição inválida.');
    return notifications.markNotificationsRead(await requireSession(token), ids as string[] | null);
  }),
  setNotificationPrefs: expose('setNotificationPrefs', async (token, prefs) => {
    const input = requireObject(prefs);
    const push = requireObject(input.push ?? {});
    const clean: NotificationPrefs = { push: Object.fromEntries(NOTIFY_KINDS.map((k) => [k.value, push[k.value] !== false])), agendaEmail: input.agendaEmail !== false };
    return notifications.setNotificationPrefs(await requireSession(token), clean);
  }),
  sendTestNotification: expose('sendTestNotification', async (token) => notifications.sendTestNotification(await requireSession(token))),
};
