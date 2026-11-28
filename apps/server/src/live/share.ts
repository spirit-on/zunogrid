import { LIVE_LIMITS, nicknameError, type AppId, type AuthSession, type GuestJoin, type LiveInvite, type LiveKind, type LiveShare } from '@smarthub/shared';
import { findOrgById, guestsTable, pinsTable } from '../db';
import { cacheGet, cacheIncrement } from '../lib/cache';
import { randomDigits } from '../lib/crypto';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { requireOrgApp } from '../orgs/access';
import { callerIp, platform } from '../platform/context';
import { createGuest, type LiveResource } from './participants';

/**
 * Convite de fora das sessões ao vivo (ver shared/live.ts): link secreto + PIN. Cada app registra como achar a sua
 * sessão e quem pode convidar (`registerLiveKind`).
 */
export interface LiveSession extends LiveResource {
  title: string;
  /** Documento público (`live_pub/{liveId}`). */
  liveId: string;
  /** Quem criou (conduz). */
  createdBy: string;
}

export interface LiveKindHandler {
  app: AppId;
  notFound: string;
  load(id: string): Promise<LiveSession | null>;
  byInvite(invite: string): Promise<LiveSession | null>;
  /** Grava convite e/ou documento público novos na sessão. */
  save(id: string, patch: { invite?: string; liveId?: string }): Promise<void>;
  /** Grava a visão pública inteira (no `liveId` atual da sessão, já salvo). */
  publish(id: string): Promise<void>;
}

const handlers = new Map<LiveKind, LiveKindHandler>();
export const registerLiveKind = (kind: LiveKind, handler: LiveKindHandler) => handlers.set(kind, handler);

function handler(kind: LiveKind): LiveKindHandler {
  const h = handlers.get(kind);
  if (!h) throw new PublicError('Tipo de sessão desconhecido.');
  return h;
}

const newInvite = () => (uuid() + uuid()).replace(/-/g, ''); // 64 hex
/**
 * Limites do PIN (janelas de 10 min), em degraus:
 * - normal: 20 tentativas por IP;
 * - com 300 erros no total (muitos IPs chutando): 3 por **rede** (/24 no IPv4, /64 no IPv6), para não bastar trocar
 *   de IP dentro da mesma rede; quem tem o PIN certo continua entrando;
 * - com 1000 erros no total: a busca por PIN para para todos até a janela virar (o link e o QR seguem valendo).
 *   Chegar aqui exige centenas de redes diferentes, e o teto limita o total de chutes (~72 mil em 12 h, a validade
 *   do PIN, entre 900 mil números).
 */
const PIN_TRIES_PER_IP = 20;
const PIN_FAILURES_STRICT = 300;
const PIN_TRIES_PER_NETWORK_STRICT = 3;
const PIN_FAILURES_STOP = 1000;

/** Rede do IP: /24 no IPv4, /64 no IPv6. */
export function networkOf(ip: string): string {
  const v4 = ip.match(/^(?:::ffff:)?(\d+\.\d+\.\d+)\.\d+$/i);
  if (v4) return v4[1]!;
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}
const JOINS_PER_INVITE_HOUR = 300;
const JOINS_PER_IP_HOUR = 40;

async function sessionFor(kind: LiveKind, id: string, session: AuthSession): Promise<{ h: LiveKindHandler; s: LiveSession }> {
  const h = handler(kind);
  const s = await h.load(id);
  if (!s) throw new PublicError(h.notFound);
  let canManage: boolean;
  try {
    canManage = (await requireOrgApp(session, s.orgId, h.app)).canManage;
  } catch (error) {
    if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(h.notFound);
    throw error;
  }
  if (!canManage && s.createdBy.toLowerCase() !== session.user.email.toLowerCase()) throw new PublicError('Só quem conduz pode convidar gente de fora.');
  return { h, s };
}

async function shareOf(s: LiveSession): Promise<LiveShare> {
  if (!s.invite) return { enabled: false, token: null, pin: null, pinExpiresAt: null };
  const pin = (await pinsTable().where('convite', s.invite)).find((p) => Date.parse(p.data.expira_em) > Date.now());
  return { enabled: true, token: s.invite, pin: pin?.data.pin ?? null, pinExpiresAt: pin?.data.expira_em ?? null };
}

/** PIN novo (6 dígitos, livre ou vencido), válido por algumas horas. */
async function issuePin(kind: LiveKind, s: LiveSession): Promise<void> {
  const expires = new Date(Date.now() + LIVE_LIMITS.pinHours * 3_600_000).toISOString();
  for (let attempt = 0; attempt < 20; attempt++) {
    const pin = randomDigits(6);
    if (pin.startsWith('0')) continue; // fica mais fácil de ditar
    const data = { pin, tipo: kind, recurso_id: s.id, convite: s.invite, expira_em: expires };
    if (await platform().store.create('convites_pin', pin, data)) return;
    const taken = await pinsTable().byDocId(pin);
    if (taken && Date.parse(taken.data.expira_em) <= Date.now()) {
      await platform().store.set('convites_pin', pin, data);
      return;
    }
  }
  throw new PublicError('Não deu para gerar um PIN agora. Tente de novo.');
}

export async function getLiveShare(session: AuthSession, kind: LiveKind, id: string): Promise<LiveShare> {
  const { s } = await sessionFor(kind, id, session);
  return shareOf(s);
}

export async function setLiveShare(session: AuthSession, kind: LiveKind, id: string, enabled: boolean): Promise<LiveShare> {
  const { h } = await sessionFor(kind, id, session);
  await withScriptLock(async () => {
    const s = (await h.load(id))!;
    if (enabled) {
      if (!s.invite) {
        s.invite = newInvite();
        await h.save(id, { invite: s.invite });
        await platform().store.mergePublic(s.liveId, { guests: true });
      }
      if (!(await shareOf(s)).pin) await issuePin(kind, s);
      return;
    }
    if (!s.invite) return;
    // Desligar: PIN e convidados saem; o documento público muda de endereço (quem tinha o antigo para de receber).
    await pinsTable().deleteRows(await pinsTable().where('convite', s.invite));
    await guestsTable().deleteRows((await guestsTable().where('recurso_id', id)).filter((g) => g.data.tipo === kind));
    const old = s.liveId;
    const liveId = uuid();
    await h.save(id, { invite: '', liveId });
    await h.publish(id);
    await platform().store.replacePublic(old, { gone: true });
  }, `${kind}.${id}`);
  return shareOf((await h.load(id))!);
}

async function findByInvite(invite: string): Promise<{ kind: LiveKind; h: LiveKindHandler; s: LiveSession } | null> {
  if (!/^[0-9a-f]{64}$/.test(invite)) return null;
  for (const [kind, h] of handlers) {
    const s = await h.byInvite(invite);
    if (s) return { kind, h, s };
  }
  return null;
}

const INVITE_GONE = 'Este convite não vale mais. Peça um link novo a quem conduz.';

export async function getLiveInvite(invite: string): Promise<LiveInvite> {
  const found = await findByInvite(invite);
  if (!found) throw new PublicError(INVITE_GONE);
  const org = await findOrgById(found.s.orgId);
  return { kind: found.kind, id: found.s.id, title: found.s.title, orgName: org?.data.nome ?? '', orgLogo: org?.data.logo || null };
}

export async function resolveLivePin(pin: string): Promise<{ invite: string }> {
  const busy = 'Muitas tentativas. Espere alguns minutos e tente de novo.';
  const ip = callerIp();
  const [byIp, byNetwork] = await withScriptLock(
    async () => [await cacheIncrement(`pin-ip:${ip}`, 600), await cacheIncrement(`pin-rede:${networkOf(ip)}`, 600)] as const,
    'convites',
  );
  const failures = Number(await cacheGet('pin-falhas'));
  if (failures >= PIN_FAILURES_STOP) throw new PublicError('A entrada por PIN está pausada por alguns minutos. Peça o link ou o QR a quem conduz.');
  if (byIp > PIN_TRIES_PER_IP || (failures >= PIN_FAILURES_STRICT && byNetwork > PIN_TRIES_PER_NETWORK_STRICT)) throw new PublicError(busy);
  const row = /^\d{6}$/.test(pin) ? await pinsTable().byDocId(pin) : null;
  const found = row && Date.parse(row.data.expira_em) > Date.now() ? await findByInvite(row.data.convite) : null;
  if (!row || !found) {
    await withScriptLock(async () => await cacheIncrement('pin-falhas', 600), 'convites');
    throw new PublicError('PIN não encontrado. Confira os números com quem conduz.');
  }
  return { invite: row.data.convite };
}

export async function joinAsGuest(invite: string, nickname: string): Promise<GuestJoin> {
  const name = nickname.replace(/\s+/g, ' ').trim();
  const problem = nicknameError(name);
  if (problem) throw new PublicError(problem);
  const found = await findByInvite(invite);
  if (!found) throw new PublicError(INVITE_GONE);
  const [byInvite, byIp] = await withScriptLock(
    async () => [await cacheIncrement(`join:${invite}`, 3600), await cacheIncrement(`join-ip:${callerIp()}`, 3600)] as const,
    'convites',
  );
  if (byInvite > JOINS_PER_INVITE_HOUR || byIp > JOINS_PER_IP_HOUR) throw new PublicError('Muitas entradas agora há pouco. Tente de novo em alguns minutos.');
  const { guestId, secret } = await createGuest(found.kind, found.s, name);
  return { credential: { invite, guestId, secret, name } };
}
