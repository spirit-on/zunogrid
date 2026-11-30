import {
  MEET_CODE,
  MEET_LIMITS,
  meetRoomName,
  nicknameError,
  GUEST_PREFIX,
  type Meeting,
  type MeetingGuestStatus,
  type MeetingJoin,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';
import { watchMockPublic, writeMockPublic } from './mock-live';

/**
 * Reuniões no servidor falso do `pnpm dev`. Salas e sala de espera no `localStorage`; os canais (`live/meet.<id>` e o
 * status do convidado) pelo mesmo armazenamento da visão pública do mock (vale entre abas).
 *
 * A chamada em si precisa de um LiveKit de verdade: o mock assina o token no navegador para um servidor local de
 * desenvolvimento (`podman run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev
 * --bind 0.0.0.0 --node-ip 127.0.0.1`, chaves `devkey`/`secret`; o --node-ip faz a mídia ir por localhost, que o WSL repassa ao Windows). Outro endereço: `VITE_LIVEKIT_URL`.
 */
const KEY = 'smarthub.mock.meet';
export const LIVEKIT_URL = (import.meta.env.VITE_LIVEKIT_URL as string | undefined) ?? 'ws://localhost:7880';
const DEV_KEY = 'devkey';
const DEV_SECRET = 'secret';

interface StoredRoom {
  id: string;
  orgId: string;
  name: string;
  adhoc: boolean;
  waitingRoom: boolean;
  invite: string;
  code: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string;
}

interface StoredGuest {
  id: string;
  roomId: string;
  invite: string;
  name: string;
  secret: string;
  status: 'ESPERA' | 'ACEITO' | 'RECUSADO' | 'REMOVIDO';
  pubId: string;
}

interface State {
  rooms: StoredRoom[];
  guests: StoredGuest[];
}

const STATUS: Record<StoredGuest['status'], MeetingGuestStatus> = { ESPERA: 'waiting', ACEITO: 'admitted', RECUSADO: 'denied', REMOVIDO: 'removed' };
const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
const b64url = (data: string | Uint8Array) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export async function signToken(claims: Record<string, unknown>): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: DEV_KEY, ...claims }));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(DEV_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** Canal da espera no mock (mesma forma de `live/meet.<id>`). */
export const mockMeetLiveId = (key: string) => `live:${key}`;
export function watchMockMeet(key: string, onData: (data: Record<string, unknown> | null) => void): () => void {
  return watchMockPublic(mockMeetLiveId(key), onData);
}

type MeetMock = Pick<
  ServerApi,
  | 'listMeetings'
  | 'createMeeting'
  | 'updateMeeting'
  | 'setMeetingGuests'
  | 'deleteMeeting'
  | 'joinMeeting'
  | 'admitMeetingGuest'
  | 'removeMeetingParticipant'
  | 'endMeeting'
  | 'resolveMeetingCode'
  | 'getMeetingInvite'
  | 'joinMeetingAsGuest'
  | 'getGuestMeetingToken'
  | 'leaveMeetingQueue'
>;

export function createMeetMock(ctx: MockContext): MeetMock {
  const load = () => ctx.load<State>(KEY, { rooms: [], guests: [] });
  const save = (state: State) => ctx.save(KEY, state);
  const liveKey = (id: string) => `meet.${id}`;

  function publishWaiting(state: State, roomId: string) {
    const room = state.rooms.find((r) => r.id === roomId);
    const espera = Object.fromEntries(
      state.guests.filter((g) => g.roomId === roomId && g.status === 'ESPERA').map((g) => [`g${g.id}`, { n: g.name, t: Date.now() }]),
    );
    writeMockPublic(mockMeetLiveId(liveKey(roomId)), { org: room?.orgId ?? '', espera, v: Date.now() });
  }

  function access(token: string, room: StoredRoom) {
    let found;
    try {
      found = ctx.requireOrg(token, room.orgId);
    } catch {
      throw new Error('Reunião não encontrada.');
    }
    const role = found.org.appRoles?.reunioes ?? 'EDITOR';
    const email = found.session.user.email;
    return { ...found, role, email, manage: role === 'ADMIN' || (role === 'EDITOR' && room.createdBy === email) };
  }

  function requireRoom(token: string, id: string) {
    const state = load();
    const room = state.rooms.find((r) => r.id === id);
    if (!room) throw new Error('Reunião não encontrada.');
    return { state, room, ...access(token, room) };
  }

  function toMeeting(room: StoredRoom, manage: boolean): Meeting {
    return {
      id: room.id,
      organizationId: room.orgId,
      name: room.name,
      adhoc: room.adhoc,
      waitingRoom: room.waitingRoom,
      code: room.code || null,
      createdBy: room.createdBy,
      createdByName: ctx.nameFromEmail(room.createdBy),
      createdAt: room.createdAt,
      lastUsedAt: room.lastUsedAt,
      canManage: manage,
    };
  }

  function requireManage(manage: boolean) {
    if (!manage) throw new Error('Só quem criou a sala ou o Administrador do app pode fazer isso.');
  }

  const roomByCode = (state: State, code: string) => (MEET_CODE.test(code) ? state.rooms.find((r) => r.code === code && r.invite) : undefined);
  const gone = () => new Error('Este link de reunião não vale mais. Peça um novo a quem convidou.');

  async function token(room: StoredRoom, identity: string, name: string, guest: boolean, orgName: string, extra: Partial<MeetingJoin>): Promise<MeetingJoin> {
    const host = !!extra.canManage;
    const now = Math.floor(Date.now() / 1000);
    const jwt = await signToken({
      sub: identity,
      name,
      metadata: JSON.stringify({ guest, host }),
      nbf: now - 10,
      exp: now + MEET_LIMITS.tokenSeconds,
      video: { room: meetRoomName(room.id), roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true },
    });
    return { url: LIVEKIT_URL, token: jwt, identity, name, meetingId: room.id, meetingName: room.name, orgName, member: !guest, canManage: false, liveKey: null, startedAt: null, serverNow: new Date().toISOString(), ...extra };
  }

  function guestOf(arg: string) {
    const [invite, id, secret] = arg.startsWith(GUEST_PREFIX) ? arg.slice(GUEST_PREFIX.length).split(':') : [];
    const state = load();
    const guest = state.guests.find((g) => g.id === id && g.invite === invite && g.secret === secret);
    const room = guest && state.rooms.find((r) => r.id === guest.roomId && r.invite === guest.invite);
    if (!guest || !room) throw gone();
    return { state, guest, room };
  }

  const mock: MeetMock = {
    listMeetings(tok, orgId) {
      const { org, session } = ctx.requireOrg(tok, orgId);
      const role = org.appRoles?.reunioes ?? 'EDITOR';
      const email = session.user.email;
      const meetings = load()
        .rooms.filter((r) => r.orgId === orgId)
        .map((r) => toMeeting(r, role === 'ADMIN' || (role === 'EDITOR' && r.createdBy === email)))
        .sort((a, b) => Number(a.adhoc) - Number(b.adhoc) || (a.adhoc ? b.lastUsedAt.localeCompare(a.lastUsedAt) : a.name.localeCompare(b.name, 'pt-BR')));
      return { meetings, live: {}, canCreate: role !== 'VIEWER', configured: true };
    },
    createMeeting(tok, orgId, input) {
      const { org, session } = ctx.requireOrg(tok, orgId);
      if ((org.appRoles?.reunioes ?? 'EDITOR') === 'VIEWER') throw new Error('Só Editores do app Reuniões criam salas.');
      const name = input.adhoc && !input.name.trim() ? `Reunião de ${session.user.name.split(' ')[0]}` : input.name.trim();
      if (name.length < 2) throw new Error('Dê um nome com pelo menos 2 letras à sala.');
      const now = new Date().toISOString();
      const room: StoredRoom = { id: crypto.randomUUID(), orgId, name: name.slice(0, MEET_LIMITS.name), adhoc: input.adhoc, waitingRoom: true, invite: '', code: '', createdBy: session.user.email, createdAt: now, lastUsedAt: now };
      const state = load();
      state.rooms.push(room);
      save(state);
      return toMeeting(room, true);
    },
    updateMeeting(tok, id, patch) {
      const { state, room, manage } = requireRoom(tok, id);
      requireManage(manage);
      if (patch.name !== undefined) {
        if (patch.name.trim().length < 2) throw new Error('Dê um nome com pelo menos 2 letras à sala.');
        room.name = patch.name.trim().slice(0, MEET_LIMITS.name);
      }
      if (patch.waitingRoom !== undefined) room.waitingRoom = patch.waitingRoom;
      save(state);
      return toMeeting(room, manage);
    },
    setMeetingGuests(tok, id, enabled) {
      const { state, room, manage } = requireRoom(tok, id);
      requireManage(manage);
      if (enabled && !room.invite) {
        room.invite = hex(32);
        room.code = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghjkmnpqrstuvwxyz'[b % 23]).join('');
      } else if (!enabled && room.invite) {
        for (const g of state.guests.filter((x) => x.roomId === id)) writeMockPublic(g.pubId, { gone: true });
        state.guests = state.guests.filter((x) => x.roomId !== id);
        room.invite = '';
        room.code = '';
      }
      save(state);
      publishWaiting(state, id);
      return toMeeting(room, manage);
    },
    deleteMeeting(tok, id) {
      const { state, manage } = requireRoom(tok, id);
      requireManage(manage);
      state.rooms = state.rooms.filter((r) => r.id !== id);
      state.guests = state.guests.filter((g) => g.roomId !== id);
      save(state);
    },
    joinMeeting(tok, id) {
      const { state, room, session, org, manage } = requireRoom(tok, id);
      room.lastUsedAt = new Date().toISOString();
      save(state);
      const identity = `m${hex(10)}`;
      return token(room, identity, session.user.name, false, org.name, { canManage: manage, canEnd: manage, liveKey: liveKey(id) }) as unknown as MeetingJoin;
    },
    admitMeetingGuest(tok, id, key, accept) {
      const { state } = requireRoom(tok, id);
      const guest = state.guests.find((g) => `g${g.id}` === key && g.roomId === id);
      if (!guest) throw new Error('Convidado não encontrado.');
      if (guest.status !== 'ESPERA') return;
      guest.status = accept ? 'ACEITO' : 'RECUSADO';
      save(state);
      writeMockPublic(guest.pubId, { status: STATUS[guest.status] });
      publishWaiting(state, id);
    },
    removeMeetingParticipant(tok, id, identity) {
      const { state, manage } = requireRoom(tok, id);
      const guest = state.guests.find((g) => `g${g.id}` === identity && g.roomId === id);
      if (guest) {
        guest.status = 'REMOVIDO';
        save(state);
        writeMockPublic(guest.pubId, { status: 'removed' });
      } else requireManage(manage);
      // O mock não fala com a API de salas do LiveKit: quem foi removido sai pela própria tela (status "removed").
    },
    endMeeting(tok, id) {
      const { manage } = requireRoom(tok, id);
      requireManage(manage);
      // Sem a API de salas do LiveKit no mock: só quem encerrou sai (os outros continuam na sala local).
    },
    resolveMeetingCode(tok, code) {
      const state = load();
      const room = roomByCode(state, code);
      if (!room) throw gone();
      try {
        const { org } = ctx.requireOrg(tok, room.orgId);
        return { orgKey: org.key, meetingId: room.id };
      } catch {
        throw new Error('Você não participa desta organização: entre como convidado.');
      }
    },
    getMeetingInvite(code) {
      const room = roomByCode(load(), code);
      if (!room) throw gone();
      const org = ctx.orgInfo(room.orgId);
      return { code, meetingName: room.name, orgName: org?.name ?? '', orgLogo: org?.logo ?? null, waitingRoom: room.waitingRoom };
    },
    joinMeetingAsGuest(code, nickname) {
      const name = nickname.replace(/\s+/g, ' ').trim();
      const problem = nicknameError(name);
      if (problem) throw new Error(problem.replace('apelido', 'nome'));
      const state = load();
      const room = roomByCode(state, code);
      if (!room) throw gone();
      const guest: StoredGuest = { id: hex(16), roomId: room.id, invite: room.invite, name, secret: hex(32), status: room.waitingRoom ? 'ESPERA' : 'ACEITO', pubId: crypto.randomUUID() };
      state.guests.push(guest);
      save(state);
      writeMockPublic(guest.pubId, { status: STATUS[guest.status] });
      publishWaiting(state, room.id);
      return { credential: { invite: room.invite, guestId: guest.id, secret: guest.secret, name }, status: STATUS[guest.status], statusId: guest.pubId };
    },
    getGuestMeetingToken(arg) {
      const { guest, room } = guestOf(arg);
      if (guest.status === 'ESPERA') throw new Error('Ainda esperando alguém da reunião aceitar sua entrada.');
      if (guest.status === 'RECUSADO') throw new Error('Sua entrada não foi aceita.');
      if (guest.status === 'REMOVIDO') throw new Error('Você foi removido desta reunião.');
      return token(room, `g${guest.id}`, guest.name, true, ctx.orgInfo(room.orgId)?.name ?? '', {}) as unknown as MeetingJoin;
    },
    leaveMeetingQueue(arg) {
      const { state, guest, room } = guestOf(arg);
      if (guest.status !== 'ESPERA') return;
      state.guests = state.guests.filter((g) => g.id !== guest.id);
      save(state);
      writeMockPublic(guest.pubId, { gone: true });
      publishWaiting(state, room.id);
    },
  };
  return mock;
}
