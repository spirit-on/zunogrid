import { GUEST_PREFIX, nicknameError, type LiveKind, type LiveShare, type ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/**
 * Ao vivo no servidor falso do `pnpm dev`: a visão pública (live_pub) fica no localStorage e a tela a lê de tempos em
 * tempos (e na hora, quando outra aba grava), imitando o documento do Firestore. Convites e convidados também.
 */
const PUB = 'smarthub.mock.live_pub.';
const KEYS = { guests: 'smarthub.mock.live-guests', pins: 'smarthub.mock.live-pins' };
const listeners = new Map<string, Set<(data: Record<string, unknown> | null) => void>>();

function readPub(liveId: string): Record<string, unknown> | null {
  try {
    const raw = localStorage.getItem(PUB + liveId);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Grava a visão pública inteira e avisa quem está escutando nesta aba. */
export function writeMockPublic(liveId: string, data: Record<string, unknown>) {
  localStorage.setItem(PUB + liveId, JSON.stringify(data));
  listeners.get(liveId)?.forEach((fn) => fn(structuredClone(data)));
}

export function watchMockPublic(liveId: string, onData: (data: Record<string, unknown> | null) => void): () => void {
  const set = listeners.get(liveId) ?? new Set();
  listeners.set(liveId, set);
  // Chega com um pequeno atraso, como pela rede.
  const deliver = (data: Record<string, unknown> | null) => window.setTimeout(() => onData(data), 120);
  set.add(deliver);
  deliver(readPub(liveId));
  const onStorage = (e: StorageEvent) => e.key === PUB + liveId && deliver(readPub(liveId));
  window.addEventListener('storage', onStorage);
  return () => {
    set.delete(deliver);
    window.removeEventListener('storage', onStorage);
  };
}

/** O que cada app expõe para os convites. */
export interface MockLiveSession {
  id: string;
  orgId: string;
  title: string;
  invite: string;
  liveId: string;
  createdBy: string;
  ended?: boolean;
}
export interface MockLiveKind {
  app: string;
  sessions(): MockLiveSession[];
  save(id: string, patch: { invite?: string; liveId?: string }): void;
  publish(id: string): void;
}
const kinds = new Map<LiveKind, MockLiveKind>();
export const registerMockLiveKind = (kind: LiveKind, k: MockLiveKind) => kinds.set(kind, k);

type StoredGuest = { id: string; secret: string; kind: LiveKind; resourceId: string; invite: string; name: string };
type StoredPin = { pin: string; invite: string; expiresAt: string };

/** Participante numa sessão do mock: membro (sessão) ou convidado (credencial). */
export interface MockParticipant {
  key: string | null;
  name: string;
  guest: boolean;
  email: string | null;
  canManage: boolean;
}

export function createLiveMock(ctx: MockContext) {
  const guests = () => ctx.load<StoredGuest[]>(KEYS.guests, []);
  const pins = () => ctx.load<StoredPin[]>(KEYS.pins, []);
  const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

  function participant(token: string, kind: LiveKind, s: MockLiveSession, notFound: string): MockParticipant {
    if (token.startsWith(GUEST_PREFIX)) {
      const [invite, guestId, secret] = token.slice(GUEST_PREFIX.length).split(':');
      if (!s.invite || invite !== s.invite) throw new Error(notFound);
      if (!guestId) return { key: null, name: '', guest: true, email: null, canManage: false };
      const g = guests().find((x) => x.id === guestId && x.secret === secret && x.kind === kind && x.resourceId === s.id && x.invite === s.invite);
      if (!g) throw new Error('Sua entrada como convidado não vale mais. Entre de novo pelo link.');
      return { key: `g${g.id.replace(/-/g, '')}`, name: g.name, guest: true, email: null, canManage: false };
    }
    let access;
    try {
      access = ctx.requireOrg(token, s.orgId);
    } catch {
      throw new Error(notFound);
    }
    const email = access.session.user.email;
    return { key: `m${btoa(email).replace(/[^A-Za-z0-9]/g, '').slice(0, 16)}`, name: access.session.user.name, guest: false, email, canManage: access.org.canManage };
  }

  function find(invite: string) {
    for (const [kind, k] of kinds) {
      const s = k.sessions().find((x) => x.invite && x.invite === invite && !x.ended);
      if (s) return { kind, k, s };
    }
    return null;
  }

  function shareOf(s: MockLiveSession): LiveShare {
    if (!s.invite) return { enabled: false, token: null, pin: null, pinExpiresAt: null };
    const pin = pins().find((p) => p.invite === s.invite);
    return { enabled: true, token: s.invite, pin: pin?.pin ?? null, pinExpiresAt: pin?.expiresAt ?? null };
  }

  function owned(token: string, kind: LiveKind, id: string) {
    const k = kinds.get(kind)!;
    const s = k.sessions().find((x) => x.id === id);
    if (!s) throw new Error('Sessão não encontrada.');
    const { session, org } = ctx.requireOrg(token, s.orgId);
    if (!org.canManage && s.createdBy !== session.user.email) throw new Error('Só quem conduz pode convidar gente de fora.');
    return { k, s };
  }

  const api: Pick<ServerApi, 'getLiveInvite' | 'resolveLivePin' | 'joinAsGuest' | 'setLiveShare' | 'getLiveShare'> = {
    getLiveInvite(invite) {
      const f = find(invite);
      if (!f) throw new Error('Este convite não vale mais. Peça um link novo a quem conduz.');
      const org = ctx.orgInfo(f.s.orgId);
      return { kind: f.kind, id: f.s.id, title: f.s.title, orgName: org?.name ?? '', orgLogo: org?.logo ?? null };
    },
    resolveLivePin(pin) {
      const p = pins().find((x) => x.pin === pin.replace(/\D/g, ''));
      if (!p || !find(p.invite)) throw new Error('PIN não encontrado. Confira os números com quem conduz.');
      return { invite: p.invite };
    },
    joinAsGuest(invite, nickname) {
      const name = nickname.replace(/\s+/g, ' ').trim();
      const problem = nicknameError(name);
      if (problem) throw new Error(problem);
      const f = find(invite);
      if (!f) throw new Error('Este convite não vale mais. Peça um link novo a quem conduz.');
      const g: StoredGuest = { id: crypto.randomUUID(), secret: hex(), kind: f.kind, resourceId: f.s.id, invite, name };
      ctx.save(KEYS.guests, [...guests(), g]);
      return { credential: { invite, guestId: g.id, secret: g.secret, name } };
    },
    getLiveShare(token, kind, id) {
      return shareOf(owned(token, kind, id).s);
    },
    setLiveShare(token, kind, id, enabled) {
      const { k, s } = owned(token, kind, id);
      if (enabled && !s.invite) {
        const invite = hex();
        k.save(id, { invite });
        ctx.save(KEYS.pins, [...pins(), { pin: String(100000 + Math.floor(Math.random() * 900000)), invite, expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString() }]);
        k.publish(id);
      } else if (!enabled && s.invite) {
        ctx.save(KEYS.pins, pins().filter((p) => p.invite !== s.invite));
        ctx.save(KEYS.guests, guests().filter((g) => g.invite !== s.invite));
        const old = s.liveId;
        k.save(id, { invite: '', liveId: crypto.randomUUID() });
        k.publish(id);
        writeMockPublic(old, { ...(readPub(old) ?? {}), gone: true });
      }
      return shareOf(k.sessions().find((x) => x.id === id)!);
    },
  };
  return { api, participant };
}
