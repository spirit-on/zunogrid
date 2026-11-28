import { randomBytes } from 'node:crypto';
import { GUEST_PREFIX, SESSION_EXPIRED_MESSAGE, type AppId, type AppRole, type AuthSession, type LiveKind } from '@smarthub/shared';
import { currentSession } from '../auth/session';
import { guestsTable } from '../db';
import { hmacHex, safeEqual, sha256Hex } from '../lib/crypto';
import { getAuthSecret } from '../lib/secret';
import { PublicError } from '../lib/errors';
import { requireOrgApp } from '../orgs/access';
import { uuid } from '../lib/ids';
import { setLockScope } from '../platform/context';

/**
 * Quem está chamando uma função dos apps ao vivo: membro da org (login) ou convidado (credencial do convite, que vem
 * no 1º argumento; ver shared/live.ts).
 */
export interface LiveCaller {
  session: AuthSession | null;
  guest: { invite: string; guestId: string | null; secret: string | null } | null;
}

/** Participante de uma sessão. `key` null: convidado que abriu o link mas ainda não entrou (só vê). */
export interface Participant {
  key: string | null;
  name: string;
  guest: boolean;
  /** E-mail (só membros). */
  email: string | null;
  /** Papel no app da sessão (só membros; convidado: null). */
  appRole: AppRole | null;
  orgId: string;
}

/** O que a sessão precisa expor para conferir quem chama. */
export interface LiveResource {
  id: string;
  orgId: string;
  /** Token do convite ligado, ou vazio. */
  invite: string;
}

const HEX = /^[0-9a-f]{64}$/;
const ID = /^[0-9a-f-]{36}$/;

/** Lê o 1º argumento: credencial de convidado ou sessão de membro (sem nenhuma das duas: sessão expirada). */
export async function liveCaller(token: unknown): Promise<LiveCaller> {
  if (typeof token === 'string' && token.startsWith(GUEST_PREFIX)) {
    const [invite = '', guestId = '', secret = ''] = token.slice(GUEST_PREFIX.length).split(':');
    if (!HEX.test(invite)) throw new PublicError('Convite inválido. Peça um link novo a quem conduz.');
    const full = ID.test(guestId) && HEX.test(secret);
    return { session: null, guest: { invite, guestId: full ? guestId : null, secret: full ? secret : null } };
  }
  const session = await currentSession();
  if (!session) throw new PublicError(SESSION_EXPIRED_MESSAGE);
  return { session, guest: null };
}

/**
 * Chave do membro na sessão: HMAC do e-mail com o segredo do servidor e o id da sessão. Opaca (convidados veem a
 * lista de participantes e não dá para testar e-mails conhecidos contra ela) e diferente em cada sessão.
 */
export const memberKey = async (email: string, resourceId: string) => `m${hmacHex(await getAuthSecret(), `live:${resourceId}:${email.toLowerCase()}`).slice(0, 20)}`;
export const guestKey = (guestId: string) => `g${guestId.replace(/-/g, '')}`;

/**
 * Confere quem chama nesta sessão. Membro: acesso à org e app instalado. Convidado: convite ligado e igual ao da
 * credencial, e o registro de convidado bate. Qualquer falha vira `notFound` (não revela o que existe).
 */
export async function participantOf(caller: LiveCaller, kind: LiveKind, app: AppId, res: LiveResource, notFound: string): Promise<Participant> {
  if (caller.session) {
    const session = caller.session;
    let appRole: AppRole;
    try {
      appRole = (await requireOrgApp(session, res.orgId, app)).appRole;
    } catch (error) {
      if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(notFound);
      throw error;
    }
    const email = session.user.email.toLowerCase();
    return { key: await memberKey(email, res.id), name: session.user.name || email.split('@')[0]!, guest: false, email, appRole, orgId: res.orgId };
  }
  const guest = caller.guest!;
  if (!res.invite || !safeEqual(guest.invite, res.invite)) throw new PublicError(notFound);
  setLockScope(res.orgId); // grava nos dados da org da sessão (trava da org; ver lib/lock)
  if (!guest.guestId || !guest.secret) return { key: null, name: '', guest: true, email: null, appRole: null, orgId: res.orgId };
  const row = await guestsTable().byDocId(guest.guestId);
  if (!row || row.data.tipo !== kind || row.data.recurso_id !== res.id || row.data.convite !== res.invite || !safeEqual(row.data.segredo, sha256Hex(guest.secret))) {
    throw new PublicError('Sua entrada como convidado não vale mais. Entre de novo pelo link.');
  }
  return { key: guestKey(row.data.id), name: row.data.apelido, guest: true, email: null, appRole: null, orgId: res.orgId };
}

/** Exige um participante identificado (convidado que já entrou com apelido, ou membro). */
export function requireKey(p: Participant): string {
  if (!p.key) throw new PublicError('Entre com um apelido para participar.');
  return p.key;
}

/** Cria o registro do convidado e devolve o segredo (só vai para o navegador dele). */
export async function createGuest(kind: LiveKind, res: LiveResource, nickname: string): Promise<{ guestId: string; secret: string }> {
  const secret = randomBytes(32).toString('hex');
  const row = await guestsTable().insert({
    id: uuid(),
    org_id: res.orgId,
    tipo: kind,
    recurso_id: res.id,
    convite: res.invite,
    apelido: nickname,
    segredo: sha256Hex(secret),
    criado_em: new Date().toISOString(),
  });
  return { guestId: row.data.id, secret };
}
