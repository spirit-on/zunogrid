import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CHAT_PRESENCE, CHAT_RING_SECONDS, presenceOf, type ChatCallStatus, type ChatRing, type ChatRingDecline, type ChatConversation, type ChatInbox, type ChatPerson, type ChatPresenceMark, type ChatPresenceState } from '@smarthub/shared';
import { api, errorMessage, watchChat } from '../../api';

/**
 * Estado do app Conversas (um por org aberta): a lista de conversas (`listChat`), os contadores ao vivo de cada
 * conversa (canal `live/chat.<id>`, sem chamar a Function), a presença da org (`live/chatp.<org>`) e a minha presença
 * (online/ausente pela aba visível, regravada a cada 4 min).
 */

export interface PersonView extends ChatPerson {
  state: ChatPresenceState;
  dnd: boolean;
  text: string;
}

export interface ChatState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  inbox: ChatInbox | null;
  conversations: ChatConversation[];
  people: Map<string, PersonView>;
  /** Não lidas de uma conversa (0 se não estou nela). */
  unread(c: ChatConversation): number;
  totalUnread: number;
  reload(): Promise<void>;
  /** Troca/acrescenta uma conversa na lista (depois de uma ação que devolveu a conversa). */
  upsert(c: ChatConversation): void;
  remove(id: string): void;
  /** Marca como lida até `seq` (tela e servidor). */
  markRead(c: ChatConversation, seq: number, total: number): void;
  nameOf(email: string): string;
  titleOf(c: ChatConversation): string;
  setStatus(dnd: boolean, text: string): Promise<void>;
  /** Chamada tocando para mim (ligação direta), enquanto vale. */
  ring: ChatRing | null;
  /** Última recusa de uma ligação minha. */
  declined: ChatRingDecline | null;
  /** Para o toque (recusar, ou atendi por outro lugar). */
  dismissRing(): void;
  /** Chamadas acontecendo nas minhas conversas e nos canais de voz (id → quem está). */
  calls: Record<string, ChatCallStatus>;
  refreshCalls(): void;
}

export const ChatContext = createContext<ChatState | null>(null);

export function useChat(): ChatState {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat precisa estar dentro do app Conversas.');
  return ctx;
}

interface LiveCounts {
  seq: number;
  total: number;
  lastAt: string;
  lastPreview: string;
  lastAuthor: string;
}

const byRecent = (a: ChatConversation, b: ChatConversation) => (b.lastAt || '').localeCompare(a.lastAt || '');

/** `callsOn`: app Reuniões instalado (sem ele não há chamadas para acompanhar). */
export function useChatState(token: string, orgId: string, callsOn = false): ChatState {
  const [inbox, setInbox] = useState<ChatInbox | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [live, setLive] = useState<Record<string, LiveCounts>>({});
  const [marks, setMarks] = useState<Record<string, ChatPresenceMark>>({});
  const [, setTick] = useState(0);
  const [ring, setRing] = useState<ChatRing | null>(null);
  const [declined, setDeclined] = useState<ChatRingDecline | null>(null);
  const [calls, setCalls] = useState<Record<string, ChatCallStatus>>({});
  const loading = useRef<Promise<void> | null>(null);

  const reload = useCallback(async () => {
    if (loading.current) return loading.current;
    loading.current = api
      .listChat(token, orgId)
      .then(
        (data) => {
          setInbox(data);
          setConversations([...data.conversations].sort(byRecent));
          setError(null);
        },
        (err) => setError(errorMessage(err)),
      )
      .finally(() => {
        loading.current = null;
      });
    return loading.current;
  }, [token, orgId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // "Minhas conversas": entrou/saiu de alguma → recarrega a lista.
  const inboxKey = inbox?.inboxKey;
  // O mesmo canal traz o toque de uma ligação para mim e a recusa de uma ligação minha (mudam sem mexer na lista).
  useEffect(() => {
    if (!inboxKey) return;
    let version: unknown;
    return watchChat(
      inboxKey,
      (data) => {
        if (version !== undefined && data?.versao !== version) void reload();
        version = data?.versao;
        const toque = (data?.toque ?? null) as ChatRing | null;
        setRing(toque && Date.now() - Date.parse(toque.at) < CHAT_RING_SECONDS * 1000 ? toque : null);
        setDeclined((data?.recusa ?? null) as ChatRingDecline | null);
      },
      () => undefined,
    );
  }, [inboxKey, reload]);

  // O toque para sozinho depois de CHAT_RING_SECONDS.
  useEffect(() => {
    if (!ring) return;
    const left = CHAT_RING_SECONDS * 1000 - (Date.now() - Date.parse(ring.at));
    const id = window.setTimeout(() => setRing(null), Math.max(0, left));
    return () => window.clearTimeout(id);
  }, [ring]);

  // Quem está em chamada (lista e canais de voz): o LiveKit não avisa, então confere de tempos em tempos.
  const refreshCalls = useCallback(() => {
    if (!callsOn || document.visibilityState !== 'visible') return;
    api.listChatCalls(token, orgId).then(setCalls, () => undefined);
  }, [callsOn, token, orgId]);
  useEffect(() => {
    if (!callsOn) return;
    refreshCalls();
    const id = window.setInterval(refreshCalls, 20_000);
    document.addEventListener('visibilitychange', refreshCalls);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refreshCalls);
    };
  }, [callsOn, refreshCalls]);

  // Contadores ao vivo de cada conversa em que estou.
  const joinedKeys = conversations
    .filter((c) => c.joined)
    .map((c) => c.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!joinedKeys) return;
    const stops = joinedKeys.split(',').map((id) =>
      watchChat(
        `chat.${id}`,
        (data) => {
          if (!data) return;
          const seq = Number(data.seq) || 0;
          const total = Number(data.total) || 0;
          const last = (data.ultima ?? {}) as { em?: string; previa?: string; autor?: string };
          setLive((prev) =>
            prev[id]?.seq === seq && prev[id]?.total === total
              ? prev
              : { ...prev, [id]: { seq, total, lastAt: last.em ?? '', lastPreview: last.previa ?? '', lastAuthor: last.autor ?? '' } },
          );
        },
        () => undefined,
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [joinedKeys]);

  // Presença da org.
  const presenceKey = inbox?.presenceKey;
  useEffect(() => {
    if (!presenceKey) return;
    return watchChat(presenceKey, (data) => setMarks(((data?.pessoas ?? {}) as Record<string, ChatPresenceMark>) || {}), () => undefined);
  }, [presenceKey]);

  // Marcas envelhecem sem ninguém gravar: recalcula a cada minuto.
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Minha presença: aba visível = online; escondida = ausente; fechando = offline.
  useEffect(() => {
    let last: ChatPresenceState | null = null;
    let lastAt = 0;
    const send = (state: ChatPresenceState, force = false) => {
      if (!force && state === last && Date.now() - lastAt < CHAT_PRESENCE.refreshMs - 10_000) return;
      last = state;
      lastAt = Date.now();
      void api.setChatPresence(token, orgId, state).catch(() => undefined);
    };
    const current = (): ChatPresenceState => (document.visibilityState === 'visible' ? 'online' : 'away');
    send(current(), true);
    const onVisibility = () => send(current());
    const onHide = () => send('offline', true);
    const timer = setInterval(() => send(current()), CHAT_PRESENCE.refreshMs);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onHide);
    };
  }, [token, orgId]);

  const people = useMemo(() => {
    const out = new Map<string, PersonView>();
    const byEmail = new Map(Object.values(marks).map((m) => [m.e, m]));
    for (const p of inbox?.people ?? []) {
      const mark = byEmail.get(p.email);
      out.set(p.email, { ...p, state: presenceOf(mark), dnd: !!mark?.d && presenceOf(mark) !== 'offline', text: mark?.m ?? '' });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox?.people, marks, Math.floor(Date.now() / 60_000)]);

  const nameOf = useCallback((email: string) => people.get(email)?.name || email.split('@')[0] || email, [people]);

  const me = inbox?.me ?? '';
  const titleOf = useCallback(
    (c: ChatConversation) => {
      if (c.kind === 'CHANNEL') return c.name;
      const others = c.members.filter((e) => e !== me);
      return others.length ? others.map(nameOf).join(', ') : nameOf(me);
    },
    [me, nameOf],
  );

  const unread = useCallback(
    (c: ChatConversation) => {
      if (!c.joined) return 0;
      const total = Math.max(live[c.id]?.total ?? 0, c.total);
      return Math.max(0, total - c.readTotal);
    },
    [live],
  );

  const totalUnread = conversations.reduce((n, c) => n + unread(c), 0);

  // Título da aba com as não lidas.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = totalUnread ? `(${totalUnread}) ${base}` : base;
    return () => {
      document.title = document.title.replace(/^\(\d+\) /, '');
    };
  }, [totalUnread]);

  const upsert = useCallback((c: ChatConversation) => {
    setConversations((prev) => {
      const old = prev.find((x) => x.id === c.id);
      const next = old ? { ...c, readSeq: Math.max(c.readSeq, old.readSeq), readTotal: Math.max(c.readTotal, old.readTotal) } : c;
      return [...prev.filter((x) => x.id !== c.id), next].sort(byRecent);
    });
  }, []);

  const remove = useCallback((id: string) => setConversations((prev) => prev.filter((c) => c.id !== id)), []);

  const markRead = useCallback(
    (c: ChatConversation, seq: number, total: number) => {
      if (!c.joined) return;
      setConversations((prev) => prev.map((x) => (x.id === c.id ? { ...x, readSeq: Math.max(x.readSeq, seq), readTotal: Math.max(x.readTotal, total) } : x)));
      void api.markChatRead(token, c.id, seq).catch(() => undefined);
    },
    [token],
  );

  const setStatus = useCallback(
    async (dnd: boolean, text: string) => {
      await api.setChatStatus(token, orgId, dnd, text);
      setInbox((prev) => (prev ? { ...prev, dnd, statusText: text } : prev));
    },
    [token, orgId],
  );

  // A lista usa o que o canal ao vivo trouxe (contadores e última mensagem) quando é mais novo que o da lista.
  const merged = useMemo(
    () =>
      conversations
        .map((c) => {
          const l = live[c.id];
          if (!l || l.seq <= c.seq) return c;
          const newer = l.lastAt && l.lastAt >= (c.lastAt || '');
          return { ...c, seq: l.seq, total: Math.max(c.total, l.total), ...(newer ? { lastAt: l.lastAt, lastPreview: l.lastPreview, lastAuthor: l.lastAuthor } : {}) };
        })
        .sort(byRecent),
    [conversations, live],
  );

  return {
    status: inbox ? 'ready' : error ? 'error' : 'loading',
    error,
    inbox,
    conversations: merged,
    people,
    unread,
    totalUnread,
    reload,
    upsert,
    remove,
    markRead,
    nameOf,
    titleOf,
    setStatus,
    ring,
    declined,
    dismissRing: () => setRing(null),
    calls,
    refreshCalls,
  };
}
