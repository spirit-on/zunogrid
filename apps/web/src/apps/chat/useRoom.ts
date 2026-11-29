import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatConversation, ChatMessage, ChatSendInput, ChatSync } from '@smarthub/shared';
import { api, errorMessage, watchChat } from '../../api';

/**
 * Conversa aberta: busca as últimas páginas, escuta o canal `live/chat.<id>` e, quando o `seq` passa do conhecido,
 * busca só o que mudou (`pullChat`). Ações devolvem o `ChatSync` e já entram na tela. Busca de reserva a cada 20 s
 * com a aba visível (se o canal cair).
 */

const BACKUP_MS = 20_000;

/**
 * Mensagem minha a caminho do servidor: aparece na hora ("enviando") e sai da lista quando a resposta (ou a busca ao
 * vivo) traz a mensagem de verdade. As da fila vão uma por vez, na ordem; a que falha fica para tentar de novo.
 */
export interface OutgoingMessage {
  key: string;
  input: ChatSendInput;
  at: string;
  status: 'sending' | 'failed';
  error: string | null;
  /** `seq` conhecido ao enfileirar: a mensagem de verdade vem depois dele. */
  afterSeq: number;
}

export interface RoomState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  /** Página mais velha já trazida (0 = tudo). */
  oldestPage: number;
  loadingOlder: boolean;
  loadOlder(): Promise<void>;
  /** `seq` lido quando a conversa abriu (para a linha "novas"). */
  readAtOpen: number;
  /** Enfileira e volta na hora (o resultado aparece em `outbox`). */
  send(input: ChatSendInput): Promise<void>;
  outbox: OutgoingMessage[];
  retry(key: string): void;
  discard(key: string): void;
  edit(seq: number, text: string): Promise<void>;
  remove(seq: number): Promise<void>;
  react(seq: number, emoji: string): Promise<void>;
  pin(seq: number, pinned: boolean): Promise<void>;
  setConversation(c: ChatConversation): void;
}

export function useRoom(token: string, conversationId: string, onConversation: (c: ChatConversation) => void, me: string): RoomState {
  const meRef = useRef(me);
  meRef.current = me;
  const [status, setStatus] = useState<RoomState['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<Map<number, ChatMessage>>(new Map());
  const [oldestPage, setOldestPage] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [readAtOpen, setReadAtOpen] = useState(0);
  const seqRef = useRef(-1);
  const pulling = useRef(false);
  const again = useRef(false);
  const alive = useRef(true);
  const [outbox, setOutbox] = useState<OutgoingMessage[]>([]);
  const outboxRef = useRef<OutgoingMessage[]>([]);
  const sendingRef = useRef(false);
  const onConversationRef = useRef(onConversation);
  onConversationRef.current = onConversation;

  const apply = useCallback((sync: ChatSync, first = false) => {
    if (!alive.current) return;
    seqRef.current = Math.max(seqRef.current, sync.seq);
    setConversation(sync.conversation);
    onConversationRef.current(sync.conversation);
    setMessages((prev) => {
      const next = first ? new Map<number, ChatMessage>() : new Map(prev);
      const oldest = first ? Infinity : Math.min(...(prev.size ? prev.keys() : [Infinity]));
      for (const m of sync.messages) {
        // Mudança numa mensagem mais velha que as que tenho: fica para quando o histórico for aberto.
        if (!first && !next.has(m.seq) && m.seq < oldest && prev.size) continue;
        next.set(m.seq, m);
      }
      return next;
    });
    if (sync.oldestPage >= 0) setOldestPage(sync.oldestPage);
  }, []);

  const pull = useCallback(async () => {
    if (pulling.current) {
      again.current = true;
      return;
    }
    pulling.current = true;
    try {
      apply(await api.pullChat(token, conversationId, seqRef.current));
    } catch {
      // a reserva tenta de novo
    } finally {
      pulling.current = false;
    }
    if (again.current && alive.current) {
      again.current = false;
      void pull();
    }
  }, [token, conversationId, apply]);

  useEffect(() => {
    alive.current = true;
    seqRef.current = -1;
    setStatus('loading');
    setMessages(new Map());
    api.pullChat(token, conversationId, -1).then(
      (sync) => {
        setReadAtOpen(sync.conversation.readSeq);
        apply(sync, true);
        setStatus('ready');
      },
      (err) => {
        if (!alive.current) return;
        setError(errorMessage(err));
        setStatus('error');
      },
    );
    const stop = watchChat(
      `chat.${conversationId}`,
      (data) => {
        if (data && Number(data.seq) > seqRef.current && seqRef.current >= 0) void pull();
      },
      () => undefined,
    );
    const backup = setInterval(() => {
      if (document.visibilityState === 'visible' && seqRef.current >= 0) void pull();
    }, BACKUP_MS);
    return () => {
      alive.current = false;
      stop();
      clearInterval(backup);
    };
  }, [token, conversationId, apply, pull]);

  const loadOlder = useCallback(async () => {
    if (loadingOlder || oldestPage <= 0) return;
    setLoadingOlder(true);
    try {
      const history = await api.loadChatHistory(token, conversationId, oldestPage);
      setMessages((prev) => {
        const next = new Map(prev);
        for (const m of history.messages) if (!next.has(m.seq)) next.set(m.seq, m);
        return next;
      });
      setOldestPage(history.oldestPage);
    } finally {
      setLoadingOlder(false);
    }
  }, [token, conversationId, oldestPage, loadingOlder]);

  const act = useCallback(async (call: (since: number) => Promise<ChatSync>) => apply(await call(seqRef.current)), [apply]);

  const setBox = useCallback((change: (list: OutgoingMessage[]) => OutgoingMessage[]) => {
    outboxRef.current = change(outboxRef.current);
    setOutbox(outboxRef.current);
  }, []);

  /** Manda a fila, uma por vez (a ordem da conversa é a do envio). */
  const flush = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      for (;;) {
        const next = outboxRef.current.find((o) => o.status === 'sending');
        if (!next || !alive.current) return;
        try {
          const sync = await api.sendChatMessage(token, conversationId, next.input, seqRef.current);
          apply(sync);
          setBox((list) => list.filter((o) => o.key !== next.key));
        } catch (err) {
          setBox((list) => list.map((o) => (o.key === next.key ? { ...o, status: 'failed', error: errorMessage(err) } : o)));
        }
      }
    } finally {
      sendingRef.current = false;
    }
  }, [token, conversationId, apply, setBox]);

  // Outra conversa: a fila é desta.
  useEffect(() => {
    outboxRef.current = [];
    setOutbox([]);
  }, [conversationId]);

  const sorted = [...messages.values()].sort((a, b) => a.seq - b.seq);
  // A busca ao vivo pode trazer a mensagem antes da resposta do envio: a pendente igual some (uma para uma).
  const visibleOutbox = (() => {
    const used = new Set<number>();
    return outbox.filter((o) => {
      const match = sorted.find(
        (m) => !used.has(m.seq) && m.seq > o.afterSeq && m.author === meRef.current && m.text === o.input.text.trim() && m.attachments.length === o.input.attachments.length,
      );
      if (!match) return true;
      used.add(match.seq);
      return false;
    });
  })();

  return {
    status,
    error,
    conversation,
    messages: sorted,
    outbox: visibleOutbox,
    retry: (key) => {
      setBox((list) => list.map((o) => (o.key === key ? { ...o, status: 'sending', error: null } : o)));
      void flush();
    },
    discard: (key) => setBox((list) => list.filter((o) => o.key !== key)),
    oldestPage,
    loadingOlder,
    loadOlder,
    readAtOpen,
    send: async (input) => {
      const item: OutgoingMessage = { key: crypto.randomUUID(), input, at: new Date().toISOString(), status: 'sending', error: null, afterSeq: seqRef.current };
      setBox((list) => [...list, item]);
      void flush();
    },
    edit: (seq, text) => act((since) => api.editChatMessage(token, conversationId, seq, text, since)),
    remove: (seq) => act((since) => api.deleteChatMessage(token, conversationId, seq, since)),
    react: (seq, emoji) => act((since) => api.reactChatMessage(token, conversationId, seq, emoji, since)),
    pin: (seq, pinned) => act((since) => api.pinChatMessage(token, conversationId, seq, pinned, since)),
    setConversation: (c) => {
      setConversation(c);
      onConversationRef.current(c);
    },
  };
}
