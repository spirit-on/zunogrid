import { platform } from '../platform/context';
import { uuid } from './ids';

/**
 * "Ao vivo" (Retrospectiva, Planning Poker, Quiz): cada quadro/sala/partida tem um documento `live/{prefixo}.{id}`
 * com a versão e quem está com a tela aberta. O navegador escuta esse documento (onSnapshot) e, quando a versão muda,
 * busca os dados pela Function (que aplica o sigilo). O documento não tem nada sigiloso: versão, nomes de quem está
 * na tela e a org (a regra do Firestore só deixa membros da org lerem).
 */
const ONLINE_MS = 25_000;
/** Não regrava a própria marca se ela tem menos que isto (cada gravação acorda todos os ouvintes). */
const TOUCH_EVERY_MS = 8_000;

export interface LivePerson {
  email: string;
  name: string;
}

interface Mark {
  e: string;
  n: string;
  t: number;
}

/** Chave de mapa no Firestore não pode ter "." nem "/": usa o e-mail codificado. */
const personKey = (email: string) => Buffer.from(email).toString('base64url');

export function liveChannel(prefix: string) {
  const key = (id: string) => `${prefix}.${id}`;
  return {
    key,
    async version(id: string, orgId: string): Promise<string> {
      const doc = await platform().store.getLive(key(id));
      const known = doc?.versao;
      if (typeof known === 'string' && known) return known;
      const fresh = uuid();
      await platform().store.mergeLive(key(id), { versao: fresh, org: orgId });
      return fresh;
    },
    /** Troca a versão: quem escuta busca tudo de novo. */
    async bump(id: string, orgId: string): Promise<void> {
      await platform().store.mergeLive(key(id), { versao: uuid(), org: orgId });
    },
    /** Marca quem consultou agora e devolve quem consultou nos últimos segundos. */
    async touch(id: string, orgId: string, person: LivePerson): Promise<LivePerson[]> {
      const at = Date.now();
      const doc = await platform().store.getLive(key(id));
      const seen = { ...((doc?.online as Record<string, Mark> | undefined) ?? {}) };
      const me = personKey(person.email);
      const stale = Object.keys(seen).filter((k) => at - seen[k]!.t >= ONLINE_MS);
      const mine = seen[me];
      if (!mine || at - mine.t >= TOUCH_EVERY_MS || mine.n !== person.name || stale.length || doc?.org !== orgId) {
        const online: Record<string, Mark | null> = { [me]: { e: person.email, n: person.name, t: at } };
        for (const k of stale) if (k !== me) online[k] = null; // null = apagar o campo
        await platform().store.mergeLive(key(id), { org: orgId, online });
      }
      seen[me] = { e: person.email, n: person.name, t: at };
      return Object.values(seen)
        .filter((p) => at - p.t < ONLINE_MS)
        .map((p) => ({ email: p.e, name: p.n }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    },
  };
}
