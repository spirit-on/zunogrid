import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, useMocks, watchVersion } from '../../api';

/**
 * Consulta de reserva com a aba visível (presença e segurança, caso o canal caia). Com o canal do Firestore
 * funcionando, as mudanças chegam na hora; sem ele (mock ou erro), consulta a cada 3 s. Com a aba escondida, não
 * consulta (volta na hora ao reaparecer).
 */
const POLL_MS = 3000;
const POLL_WITH_CHANNEL_MS = 12_000;
/** A versão do Quiz ganha ":c" ao fechar a pergunta; o canal só conhece a parte antes disso. */
const baseVersion = (v: string | null) => (v ?? '').replace(/:.*$/, '');

export interface LivePoll<T, O> {
  version: string;
  /** null: nada mudou desde a versão informada. */
  data: T | null;
  online: O;
}

/**
 * Tela "ao vivo" (Retrospectiva, Planning Poker, Quiz). O navegador escuta o documento live/{channel} no Firestore:
 * quando a versão muda, busca os dados pela Function (o servidor aplica o sigilo e só manda os dados se a versão
 * mudou). Cada alteração devolve os dados novos; consultas que começaram antes de uma alteração terminar são
 * descartadas, para não voltar a tela para trás.
 */
export function useLive<T extends { version: string }, O>(
  key: string,
  channel: string,
  load: (version: string | null) => Promise<LivePoll<T, O>>,
  emptyOnline: O,
) {
  const [data, setData] = useState<T | null>(null);
  const [online, setOnline] = useState<O>(emptyOnline);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const version = useRef<string | null>(null);
  const generation = useRef(0);
  const polling = useRef(false);
  const failures = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const poll = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    const started = generation.current;
    try {
      const result = await loader.current(version.current);
      failures.current = 0;
      setOffline(false);
      if (started !== generation.current) return;
      version.current = result.version;
      if (result.data) setData(result.data);
      setOnline(result.online);
    } catch (err) {
      const message = errorMessage(err);
      if (/não encontrad/i.test(message)) setLoadError(message);
      else if (++failures.current >= 2) setOffline(true);
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    version.current = null;
    setData(null);
    setLoadError(null);
    void poll();
    let channelOk = !useMocks;
    let lastPoll = Date.now();
    const pollNow = () => {
      lastPoll = Date.now();
      void poll();
    };
    const stop = watchVersion(
      channel,
      (v) => {
        channelOk = true;
        if (v !== baseVersion(version.current)) pollNow();
      },
      () => (channelOk = false),
    );
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastPoll >= (channelOk ? POLL_WITH_CHANNEL_MS : POLL_MS) - 200) pollNow();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && pollNow();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [poll, key, channel]);

  /** Aplica uma alteração (otimista, se `preview`) e guarda o que o servidor devolver. */
  const run = useCallback(
    async (fn: () => Promise<T>, preview?: (d: T) => T): Promise<T> => {
      generation.current++;
      if (preview) setData((d) => (d ? preview(d) : d));
      try {
        const next = await fn();
        generation.current++;
        version.current = next.version;
        setData(next);
        return next;
      } catch (err) {
        generation.current++;
        // Desfaz o otimista buscando de novo.
        version.current = null;
        void poll();
        throw err;
      }
    },
    [poll],
  );

  /** Alteração que não devolve os dados: aplica o otimista e, no fim, busca de novo (a versão já mudou no servidor). */
  const act = useCallback(
    async (fn: () => Promise<unknown>, preview: (d: T) => T): Promise<void> => {
      generation.current++;
      setData((d) => (d ? preview(d) : d));
      try {
        await fn();
      } finally {
        generation.current++;
        version.current = null;
        void poll();
      }
    },
    [poll],
  );

  /** Consulta agora (ex.: quando um prazo acaba na tela). */
  const refresh = useCallback(() => void poll(), [poll]);

  return { data, online, loadError, offline, run, act, refresh };
}
