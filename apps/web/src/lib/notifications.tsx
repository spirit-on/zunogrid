import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NotificationsPage } from '@smarthub/shared';
import { api, watchNotifications } from '../api';
import { useSession } from '../auth/useAuth';
import { useNavigate } from 'react-router';
import { desktop } from './desktop';
import { refreshPush } from './push';

/**
 * Central de notificações (todas as orgs): carrega ao entrar, escuta o canal `live/notif.<chave>` (só o dono lê) e,
 * sem canal, consulta a cada minuto com a aba visível. Mostra o número de não lidas no título da aba.
 */
interface NotificationsValue {
  page: NotificationsPage | null;
  reload(): Promise<void>;
  markRead(ids: string[] | null): Promise<void>;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

export function useNotifications(): NotificationsValue | null {
  return useContext(NotificationsContext);
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { token } = useSession();
  const [page, setPage] = useState<NotificationsPage | null>(null);

  const reload = useCallback(async () => {
    try {
      setPage(await api.getNotifications(token, null));
    } catch {
      // Sem rede: tenta de novo na próxima mudança/consulta.
    }
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Inscrição do aparelho: com a permissão já dada, confere sem perguntar nada (o navegador pode trocá-la).
  useEffect(() => {
    if (page?.pushKey) void refreshPush(token, page.pushKey);
  }, [token, page?.pushKey]);

  // App de desktop: clique na notificação ou link zunogrid:// abre o caminho.
  const navigate = useNavigate();
  useEffect(() => desktop()?.onNavigate((path) => navigate(path)), [navigate]);

  const liveKey = page?.liveKey ?? '';
  useEffect(() => {
    if (!liveKey) return;
    let first = true;
    let lastId: unknown = null;
    const stop = watchNotifications(
      liveKey,
      (data) => {
        // Último aviso (mensagem ou notificação): no app de desktop vira notificação do sistema.
        const last = data.ultimo as { id?: string; title?: string; body?: string; path?: string; tag?: string; em?: number } | undefined;
        if (last?.id && last.id !== lastId) {
          if (!first && Date.now() - (last.em ?? 0) < 60_000) desktop()?.notify({ title: last.title ?? 'Zunogrid', body: last.body ?? '', path: last.path ?? '/', tag: last.tag ?? '' });
          lastId = last.id;
        }
        if (first) {
          first = false;
          return;
        }
        void reload();
      },
      () => undefined,
    );
    const timer = setInterval(() => document.visibilityState === 'visible' && void reload(), 60_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [liveKey, reload]);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '');
    const n = page?.unread ?? 0;
    document.title = n ? `(${n > 99 ? '99+' : n}) ${base}` : base;
    // Contador no ícone: app de desktop e PWA instalado (Badging API, onde houver).
    desktop()?.setBadge(n);
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (n) void nav.setAppBadge?.(n).catch(() => undefined);
    else void nav.clearAppBadge?.().catch(() => undefined);
  }, [page?.unread]);

  const markRead = useCallback(
    async (ids: string[] | null) => {
      setPage((p) => (p ? { ...p, items: p.items.map((n) => (ids === null || ids.includes(n.id) ? { ...n, read: true } : n)), unread: ids === null ? 0 : Math.max(0, p.unread - p.items.filter((n) => !n.read && ids.includes(n.id)).length) } : p));
      await api.markNotificationsRead(token, ids).catch(() => undefined);
    },
    [token],
  );

  const value = useMemo(() => ({ page, reload, markRead }), [page, reload, markRead]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
