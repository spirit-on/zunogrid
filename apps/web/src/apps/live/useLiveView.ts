import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage, useMocks, watchPublic } from '../../api';

/** O que a abertura e as alterações de uma sessão ao vivo devolvem (ver shared/live.ts). */
export interface LiveView<P, M> {
  liveId: string;
  pub: P;
  me: M;
  serverNow: string;
}

/** Sem o canal do Firestore (erro ou mock), abre de novo pela Function a cada tanto. */
const FALLBACK_MS = 4000;

/**
 * Tela ao vivo no modelo novo: abre a sessão pela Function (visão pública + a sua + relógio do servidor) e daí escuta
 * o documento público `live_pub/{liveId}`, que o servidor atualiza a cada mudança. Nada de consultar a cada mudança:
 * a tela só chama a Function para agir.
 *
 * - `seq` (na visão pública) descarta documento mais velho que o que a tela já tem.
 * - `gone` (sessão apagada ou convite trocado): abre de novo (pode virar erro de "não encontrada").
 * - `pending`: nome da ação em andamento (botões com carregando).
 * - `serverNow()`: relógio acertado pelo do servidor (medido na resposta mais rápida).
 */
export function useLiveView<P extends { seq: number; gone?: boolean }, M>(key: string, open: () => Promise<LiveView<P, M>>) {
  const [pub, setPub] = useState<P | null>(null);
  const [me, setMe] = useState<M | null>(null);
  const [liveId, setLiveId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const seq = useRef(-1);
  const offset = useRef(0);
  const best = useRef(Infinity);
  const opener = useRef(open);
  opener.current = open;
  const failures = useRef(0);
  const latest = useRef<{ pub: P | null; me: M | null }>({ pub: null, me: null });
  latest.current = { pub, me };

  const accept = useCallback((view: LiveView<P, M>, sent: number) => {
    const received = Date.now();
    if (received - sent <= best.current) {
      best.current = received - sent;
      offset.current = Date.parse(view.serverNow) - (sent + received) / 2;
    }
    setLiveId(view.liveId);
    setMe(view.me);
    if (view.pub.seq >= seq.current) {
      seq.current = view.pub.seq;
      setPub(view.pub);
    }
  }, []);

  const reopen = useCallback(async () => {
    const sent = Date.now();
    try {
      const view = await opener.current();
      failures.current = 0;
      setOffline(false);
      setLoadError(null);
      accept(view, sent);
    } catch (err) {
      const message = errorMessage(err);
      if (/não encontrad|não vale mais|convite/i.test(message)) setLoadError(message);
      else if (++failures.current >= 2) setOffline(true);
    }
  }, [accept]);

  // Abre ao entrar (e quando a chave muda: outra sessão ou outra pessoa).
  useEffect(() => {
    seq.current = -1;
    best.current = Infinity;
    setPub(null);
    setMe(null);
    setLiveId(null);
    setLoadError(null);
    void reopen();
  }, [key, reopen]);

  // Escuta o documento público; sem canal, abre de novo de tempos em tempos.
  useEffect(() => {
    if (!liveId) return;
    let channelOk = !useMocks;
    let lastData = Date.now();
    const stop = watchPublic(
      liveId,
      (data) => {
        lastData = Date.now();
        if (!data) return;
        const next = data as unknown as P;
        if (next.gone) {
          void reopen();
          return;
        }
        setOffline(false);
        if (typeof next.seq === 'number' && next.seq >= seq.current) {
          seq.current = next.seq;
          setPub(next);
        }
      },
      () => {
        channelOk = false;
      },
    );
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!channelOk && Date.now() - lastData >= FALLBACK_MS - 200) {
        lastData = Date.now();
        void reopen();
      }
    }, FALLBACK_MS);
    // Ao voltar para a aba, confere (o celular pode ter suspendido a escuta).
    const onVisible = () => document.visibilityState === 'visible' && void reopen();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [liveId, reopen]);

  /**
   * Executa uma ação (`name` vai para `pending`). `preview` muda a tela na hora (otimista); se falhar, abre de novo.
   * Devolve a mensagem de erro (ou null).
   */
  const run = useCallback(
    async (name: string, fn: () => Promise<LiveView<P, M>>, preview?: (pub: P, me: M) => { pub?: P; me?: M }): Promise<string | null> => {
      setPending(name);
      if (preview && latest.current.pub && latest.current.me) {
        const r = preview(latest.current.pub, latest.current.me);
        if (r.pub) setPub(r.pub);
        if (r.me) setMe(r.me);
      }
      const sent = Date.now();
      try {
        accept(await fn(), sent);
        return null;
      } catch (err) {
        if (preview) void reopen();
        return errorMessage(err);
      } finally {
        setPending(null);
      }
    },
    [accept, reopen],
  );

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  return { pub, me, loadError, offline, pending, run, reopen, serverNow };
}
