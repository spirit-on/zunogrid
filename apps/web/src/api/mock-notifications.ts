import type { AppNotification, NotificationPrefs, ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** Central de notificações no servidor falso: as notificações do mock são só um aviso de boas-vindas por pessoa. */
const KEY = 'smarthub.mock.notifications';
const SESSIONS = 'smarthub.mock.sessions';

interface State {
  items: Record<string, AppNotification[]>;
  prefs: Record<string, NotificationPrefs>;
}

export function createNotificationsMock(ctx: MockContext): Pick<ServerApi, 'getNotifications' | 'markNotificationsRead' | 'setNotificationPrefs' | 'sendTestNotification'> {
  const load = () => ctx.load<State>(KEY, { items: {}, prefs: {} });
  const me = (token: string) => {
    const s = ctx.load<Record<string, { user: { email: string } }>>(SESSIONS, {})[token];
    if (!s) throw new Error('Sua sessão expirou. Entre de novo.');
    return s.user.email;
  };
  const listOf = (state: State, email: string) =>
    (state.items[email] ??= [
      {
        id: crypto.randomUUID(),
        kind: 'feed',
        orgId: '',
        orgName: 'Zunogrid',
        title: 'Bem-vindo à central de notificações',
        body: 'Aqui aparece o que acontece nos seus apps. No modo de teste, só este aviso.',
        path: '/notificacoes',
        read: false,
        createdAt: new Date().toISOString(),
      },
    ]);
  return {
    getNotifications(token) {
      const email = me(token);
      const state = load();
      const items = listOf(state, email);
      ctx.save(KEY, state);
      return { items, unread: items.filter((n) => !n.read).length, before: null, liveKey: `notif.${email}`, pushKey: '', prefs: state.prefs[email] ?? { push: {} } };
    },
    markNotificationsRead(token, ids) {
      const email = me(token);
      const state = load();
      for (const n of listOf(state, email)) if (ids === null || ids.includes(n.id)) n.read = true;
      ctx.save(KEY, state);
    },
    setNotificationPrefs(token, prefs) {
      const state = load();
      state.prefs[me(token)] = prefs;
      ctx.save(KEY, state);
      return prefs;
    },
    sendTestNotification: () => 0,
  };
}
