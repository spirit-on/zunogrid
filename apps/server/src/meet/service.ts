import { randomBytes, randomInt } from 'node:crypto';
import {
  MEET_CODE,
  MEET_LIMITS,
  meetRoomName,
  nicknameError,
  type AuthSession,
  type Meeting,
  type MeetingGuestEntry,
  type MeetingGuestStatus,
  type MeetingInput,
  type MeetingInvite,
  type MeetingJoin,
  type MeetingList,
} from '@smarthub/shared';
import { findOrgById, guestsTable, listUserRows, meetRooms, meetWaiting, type OrgRow } from '../db';
import { markPublicGone } from '../db/purge';
import { cacheIncrement } from '../lib/cache';
import { safeEqual, sha256Hex } from '../lib/crypto';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { guestKey, liveCaller, memberKey } from '../live/participants';
import { enabledApps, requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';
import { callerIp, platform, setLockScope } from '../platform/context';

type RoomRow = NonNullable<Awaited<ReturnType<typeof meetRooms.byId>>>;
type WaitingRow = NonNullable<Awaited<ReturnType<typeof meetWaiting.byId>>>;

const NOT_FOUND = 'Reunião não encontrada.';
const LINK_GONE = 'Este link de reunião não vale mais. Peça um novo a quem convidou.';
const NOT_CONFIGURED = 'As Reuniões ainda não estão configuradas no servidor. Fale com o administrador.';
/** Entradas de convidados por hora (limites do link e de cada IP). */
const GUEST_JOINS_PER_CODE_HOUR = 100;
const GUEST_JOINS_PER_IP_HOUR = 40;
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz';
const GUEST_KEY = /^g[0-9a-f]{32}$/;
const MEMBER_KEY = /^m[0-9a-f]{20}$/;

export const meetLiveKey = (meetingId: string) => `meet.${meetingId}`;
const yes = (value: string | undefined) => value === 'SIM';
const flag = (value: boolean) => (value ? 'SIM' : 'NAO');
const guestIdOf = (key: string) => {
  const hex = key.slice(1);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

function cleanName(value: unknown): string {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (name.length < 2) throw new PublicError('Dê um nome com pelo menos 2 letras à sala.');
  if (name.length > MEET_LIMITS.name) throw new PublicError(`Nome de sala com no máximo ${MEET_LIMITS.name} caracteres.`);
  return name;
}

export function requireConfigured(): string {
  const url = platform().meet.url();
  if (!url) throw new PublicError(NOT_CONFIGURED);
  return url;
}

async function meetAccess(session: AuthSession, orgId: string): Promise<AppAccess> {
  return requireOrgApp(session, orgId, 'reunioes');
}

interface RoomContext {
  row: RoomRow;
  access: AppAccess;
  email: string;
}

/** Acha a sala e confere o acesso (fora da org ou sem o app = "não encontrada"). */
async function requireRoom(session: AuthSession, id: string): Promise<RoomContext> {
  const row = await meetRooms.byId(id);
  if (!row) throw new PublicError(NOT_FOUND);
  let access: AppAccess;
  try {
    access = await meetAccess(session, row.data.org_id);
  } catch (error) {
    if (error instanceof PublicError && /não encontrad|não está instalado/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
  return { row, access, email: session.user.email.toLowerCase() };
}

const canManageRoom = ({ row, access, email }: RoomContext) =>
  access.appRole === 'ADMIN' || (access.appRole === 'EDITOR' && row.data.criado_por.toLowerCase() === email);

function requireManage(ctx: RoomContext): void {
  if (!canManageRoom(ctx)) throw new PublicError('Só quem criou a sala ou o Administrador do app pode fazer isso.');
}

async function namesOf(emails: string[]): Promise<Map<string, string>> {
  const wanted = new Set(emails.map((e) => e.toLowerCase()));
  const out = new Map<string, string>();
  if (!wanted.size) return out;
  for (const user of await listUserRows()) {
    const email = user.data.email.toLowerCase();
    if (wanted.has(email)) out.set(email, user.data.nome || email.split('@')[0]!);
  }
  return out;
}

function toMeeting(ctx: RoomContext, names: Map<string, string>): Meeting {
  const d = ctx.row.data;
  return {
    id: d.id,
    organizationId: d.org_id,
    name: d.nome,
    adhoc: yes(d.avulsa),
    waitingRoom: d.espera !== 'NAO',
    code: d.codigo || null,
    createdBy: d.criado_por,
    createdByName: names.get(d.criado_por.toLowerCase()) ?? d.criado_por.split('@')[0] ?? '',
    createdAt: d.criado_em,
    lastUsedAt: d.usada_em || d.criado_em,
    canManage: canManageRoom(ctx),
  };
}

async function meetingOf(ctx: RoomContext): Promise<Meeting> {
  return toMeeting(ctx, await namesOf([ctx.row.data.criado_por]));
}

/* ------------------------------------------------------------------------------------------- salas (membros) */

export async function listMeetings(session: AuthSession, orgId: string): Promise<MeetingList> {
  const access = await meetAccess(session, orgId);
  const email = session.user.email.toLowerCase();
  const rows = await meetRooms.list(orgId);
  const names = await namesOf(rows.map((r) => r.data.criado_por));
  const configured = !!platform().meet.url();
  let counts: Record<string, number> = {};
  if (configured && rows.length) {
    try {
      counts = await platform().meet.countParticipants(rows.map((r) => meetRoomName(r.data.id)));
    } catch (error) {
      console.error('[reunioes] LiveKit fora do ar ao listar salas', error);
    }
  }
  const live: Record<string, number> = {};
  for (const r of rows) {
    const n = counts[meetRoomName(r.data.id)] ?? 0;
    if (n > 0) live[r.data.id] = n;
  }
  const meetings = rows
    .map((row) => toMeeting({ row, access, email }, names))
    .sort((a, b) => Number(a.adhoc) - Number(b.adhoc) || (a.adhoc ? b.lastUsedAt.localeCompare(a.lastUsedAt) : a.name.localeCompare(b.name, 'pt-BR')));
  return { meetings, live, canCreate: access.appRole !== 'VIEWER', configured };
}

export async function createMeeting(session: AuthSession, orgId: string, input: MeetingInput): Promise<Meeting> {
  const access = await meetAccess(session, orgId);
  requireAppRole(access, 'EDITOR', 'Só Editores do app Reuniões criam salas.');
  const email = session.user.email.toLowerCase();
  const adhoc = !!input.adhoc;
  const first = (session.user.name || email.split('@')[0]!).split(' ')[0];
  const name = adhoc && !String(input.name ?? '').trim() ? `Reunião de ${first}` : cleanName(input.name);
  const now = new Date().toISOString();
  const row = await meetRooms.insert({
    id: uuid(),
    org_id: orgId,
    nome: name,
    avulsa: flag(adhoc),
    espera: 'SIM',
    convite: '',
    codigo: '',
    criado_por: email,
    criado_em: now,
    usada_em: now,
  });
  // Canal da sala de espera (lido pelos membros da org; a regra confere o `org`).
  await platform().store.mergeLive(meetLiveKey(row.data.id), { org: orgId, espera: {}, v: Date.now() });
  return meetingOf({ row, access, email });
}

export async function updateMeeting(session: AuthSession, id: string, input: { name?: string; waitingRoom?: boolean }): Promise<Meeting> {
  const ctx = await requireRoom(session, id);
  requireManage(ctx);
  const patch: Partial<Record<'nome' | 'espera', string>> = {};
  if (input.name !== undefined) patch.nome = cleanName(input.name);
  if (input.waitingRoom !== undefined) patch.espera = flag(!!input.waitingRoom);
  if (Object.keys(patch).length) await meetRooms.update(ctx.row, patch);
  return meetingOf({ ...ctx, row: (await meetRooms.byId(id))! });
}

async function newCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = Array.from({ length: MEET_LIMITS.codeLength }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    if (!(await meetRooms.findBy('codigo', code))) return code;
  }
  throw new PublicError('Não deu para gerar o link agora. Tente de novo.');
}

/** Tira todos os convidados da sala: credenciais, espera, telas deles e quem já estava na chamada. */
async function dropGuests(row: RoomRow): Promise<void> {
  const id = row.data.id;
  const waiting = await meetWaiting.listWhere(row.data.org_id, { sala_id: id });
  for (const w of waiting) await markPublicGone(w.data.pub_id);
  const live = Object.fromEntries(waiting.map((w) => [guestKey(w.data.id), null]));
  if (waiting.length) await platform().store.mergeLive(meetLiveKey(id), { espera: live, v: Date.now() });
  const inCall = waiting.filter((w) => w.data.status === 'ACEITO');
  await meetWaiting.remove(waiting);
  const guests = (await guestsTable().where('recurso_id', id)).filter((g) => g.data.tipo === 'meet');
  await guestsTable().deleteRows(guests);
  if (inCall.length && platform().meet.url()) {
    try {
      for (const w of inCall) await platform().meet.removeParticipant(meetRoomName(id), guestKey(w.data.id));
    } catch (error) {
      console.error('[reunioes] não deu para tirar convidados da chamada', error);
    }
  }
}

export async function setMeetingGuests(session: AuthSession, id: string, enabled: boolean): Promise<Meeting> {
  const ctx = await requireRoom(session, id);
  requireManage(ctx);
  await withScriptLock(async () => {
    const row = (await meetRooms.byId(id))!;
    if (enabled) {
      if (row.data.convite) return;
      const invite = randomBytes(32).toString('hex');
      await meetRooms.update(row, { convite: invite, codigo: await newCode() });
      return;
    }
    if (!row.data.convite) return;
    await meetRooms.update(row, { convite: '', codigo: '' });
    await dropGuests(row);
  }, meetLiveKey(id));
  return meetingOf({ ...ctx, row: (await meetRooms.byId(id))! });
}

export async function deleteMeeting(session: AuthSession, id: string): Promise<void> {
  const ctx = await requireRoom(session, id);
  requireManage(ctx);
  await withScriptLock(async () => {
    await dropGuests(ctx.row);
    await meetRooms.remove([ctx.row]);
    await platform().store.removeLive([meetLiveKey(id)]);
  }, meetLiveKey(id));
}

/**
 * Garante a sala no LiveKit e assina o token de entrada (60 s, só para conectar). Usado pelas salas das Reuniões e
 * pelas chamadas das Conversas (sala `zg_chat_<conversa>`). `host` vai assinado nos metadados (abaixa mãos alheias).
 */
export async function issueCallToken(
  room: string,
  identity: string,
  name: string,
  guest: boolean,
  host: boolean,
): Promise<{ url: string; token: string; startedAt: string | null; serverNow: string }> {
  const url = requireConfigured();
  let startedAt: number | null;
  try {
    ({ startedAt } = await platform().meet.ensureRoom(room, MEET_LIMITS.participants));
  } catch (error) {
    console.error('[reunioes] LiveKit fora do ar', error);
    throw new PublicError('O servidor de chamadas não respondeu. Tente de novo em instantes.');
  }
  const token = await platform().meet.token({ room, identity, name, metadata: JSON.stringify({ guest, host }), ttlSeconds: MEET_LIMITS.tokenSeconds });
  return { url, token, startedAt: startedAt ? new Date(startedAt).toISOString() : null, serverNow: new Date().toISOString() };
}

const tokenFor = (row: RoomRow, identity: string, name: string, guest: boolean, host: boolean) => issueCallToken(meetRoomName(row.data.id), identity, name, guest, host);

export async function joinMeeting(session: AuthSession, id: string): Promise<MeetingJoin> {
  const ctx = await requireRoom(session, id);
  requireConfigured();
  const name = session.user.name || ctx.email.split('@')[0]!;
  const identity = await memberKey(ctx.email, id);
  const { url, token, startedAt, serverNow } = await tokenFor(ctx.row, identity, name, false, canManageRoom(ctx));
  // "Usada em" ordena as avulsas; regravar no máximo a cada 5 min.
  if (Date.now() - Date.parse(ctx.row.data.usada_em || '0') > 5 * 60_000) await meetRooms.update(ctx.row, { usada_em: new Date().toISOString() });
  return {
    url,
    token,
    identity,
    name,
    meetingId: id,
    meetingName: ctx.row.data.nome,
    orgName: ctx.access.org.data.nome,
    member: true,
    canManage: canManageRoom(ctx),
    canEnd: canManageRoom(ctx),
    liveKey: meetLiveKey(id),
    startedAt,
    serverNow,
  };
}

/* ------------------------------------------------------------------------------------- sala de espera (membros) */

const STATUS_OF: Record<string, MeetingGuestStatus> = { ESPERA: 'waiting', ACEITO: 'admitted', RECUSADO: 'denied', REMOVIDO: 'removed' };

async function setGuestStatus(row: RoomRow, w: WaitingRow, status: 'ACEITO' | 'RECUSADO' | 'REMOVIDO'): Promise<void> {
  // As três juntas (a tela do convidado escuta a pública): cada ida ao banco em sequência somava segundos ao aceite.
  await Promise.all([
    platform().store.mergePublic(w.data.pub_id, { status: STATUS_OF[status] }),
    meetWaiting.update(w, { status }),
    platform().store.mergeLive(meetLiveKey(row.data.id), { espera: { [guestKey(w.data.id)]: null }, v: Date.now() }),
  ]);
}

export async function admitMeetingGuest(session: AuthSession, id: string, key: string, accept: boolean): Promise<void> {
  const ctx = await requireRoom(session, id);
  if (!GUEST_KEY.test(key)) throw new PublicError('Convidado não encontrado.');
  await withScriptLock(async () => {
    const w = await meetWaiting.byId(guestIdOf(key));
    if (!w || w.data.sala_id !== id) throw new PublicError('Convidado não encontrado.');
    if (w.data.status !== 'ESPERA') return; // outra pessoa já respondeu
    await setGuestStatus(ctx.row, w, accept ? 'ACEITO' : 'RECUSADO');
  }, meetLiveKey(id));
}

export async function removeMeetingParticipant(session: AuthSession, id: string, identity: string): Promise<void> {
  const ctx = await requireRoom(session, id);
  if (GUEST_KEY.test(identity)) {
    await withScriptLock(async () => {
      const w = await meetWaiting.byId(guestIdOf(identity));
      if (w && w.data.sala_id === id) await setGuestStatus(ctx.row, w, 'REMOVIDO');
    }, meetLiveKey(id));
  } else if (MEMBER_KEY.test(identity)) {
    requireManage(ctx);
  } else {
    throw new PublicError('Participante não encontrado.');
  }
  requireConfigured();
  try {
    await platform().meet.removeParticipant(meetRoomName(id), identity);
  } catch (error) {
    console.error('[reunioes] remover participante', error);
    throw new PublicError('O servidor de chamadas não respondeu. Tente de novo em instantes.');
  }
}

/** Encerra a reunião para todos (quem gerencia a sala): o LiveKit apaga a sala e cada tela mostra "a reunião terminou". */
export async function endMeeting(session: AuthSession, id: string): Promise<void> {
  const ctx = await requireRoom(session, id);
  requireManage(ctx);
  requireConfigured();
  try {
    await platform().meet.deleteRoom(meetRoomName(id));
  } catch (error) {
    console.error('[reunioes] encerrar', error);
    throw new PublicError('O servidor de chamadas não respondeu. Tente de novo em instantes.');
  }
}

/* ------------------------------------------------------------------------------------------- link (convidados) */

/** Sala do link (código válido, convite ligado e app instalado na org) ou null. */
async function roomByCode(code: string): Promise<{ row: RoomRow; org: OrgRow } | null> {
  if (!MEET_CODE.test(code)) return null;
  const row = await meetRooms.findBy('codigo', code);
  if (!row || !row.data.convite) return null;
  const org = await findOrgById(row.data.org_id);
  if (!org || !enabledApps(org).includes('reunioes')) return null;
  return { row, org };
}

/** Para a página da prévia do link (`meetLink`): null se o link não vale. */
export async function meetingPreview(code: string): Promise<{ meetingName: string; orgName: string } | null> {
  const found = await roomByCode(code);
  return found ? { meetingName: found.row.data.nome, orgName: found.org.data.nome } : null;
}

export async function getMeetingInvite(code: string): Promise<MeetingInvite> {
  const found = await roomByCode(code);
  if (!found) throw new PublicError(LINK_GONE);
  return {
    code,
    meetingName: found.row.data.nome,
    orgName: found.org.data.nome,
    orgLogo: found.org.data.logo || null,
    waitingRoom: found.row.data.espera !== 'NAO',
  };
}

export async function resolveMeetingCode(session: AuthSession, code: string): Promise<{ orgKey: string; meetingId: string }> {
  const found = await roomByCode(code);
  if (!found) throw new PublicError(LINK_GONE);
  try {
    await meetAccess(session, found.row.data.org_id);
  } catch {
    // Não é da org: entra como convidado (passa pela espera, como qualquer um de fora).
    throw new PublicError('Você não participa desta organização: entre como convidado.');
  }
  return { orgKey: found.org.data.chave, meetingId: found.row.data.id };
}

export async function joinMeetingAsGuest(code: string, nickname: unknown): Promise<MeetingGuestEntry> {
  const name = String(nickname ?? '').replace(/\s+/g, ' ').trim();
  const problem = nicknameError(name);
  if (problem) throw new PublicError(problem.replace('apelido', 'nome'));
  const found = await roomByCode(code);
  if (!found) throw new PublicError(LINK_GONE);
  const { row } = found;
  setLockScope(row.data.org_id);
  const [byCode, byIp] = await withScriptLock(
    async () => [await cacheIncrement(`meet-join:${code}`, 3600), await cacheIncrement(`meet-join-ip:${callerIp()}`, 3600)] as const,
    'convites',
  );
  if (byCode > GUEST_JOINS_PER_CODE_HOUR || byIp > GUEST_JOINS_PER_IP_HOUR) throw new PublicError('Muitas entradas agora há pouco. Tente de novo em alguns minutos.');

  const secret = randomBytes(32).toString('hex');
  const guestId = uuid();
  const now = new Date().toISOString();
  await guestsTable().insert({
    id: guestId,
    org_id: row.data.org_id,
    tipo: 'meet',
    recurso_id: row.data.id,
    convite: row.data.convite,
    apelido: name,
    segredo: sha256Hex(secret),
    criado_em: now,
  });
  const waiting = row.data.espera !== 'NAO';
  const statusId = uuid();
  const status: MeetingGuestStatus = waiting ? 'waiting' : 'admitted';
  await platform().store.replacePublic(statusId, { status });
  await meetWaiting.insert({ id: guestId, org_id: row.data.org_id, sala_id: row.data.id, nome: name, status: waiting ? 'ESPERA' : 'ACEITO', pub_id: statusId, criado_em: now });
  if (waiting) await platform().store.mergeLive(meetLiveKey(row.data.id), { org: row.data.org_id, espera: { [guestKey(guestId)]: { n: name, t: Date.now() } }, v: Date.now() });
  return { credential: { invite: row.data.convite, guestId, secret, name }, status, statusId };
}

/** Confere a credencial de convidado: sala com o mesmo convite ligado e o segredo certo. */
async function requireGuest(token: unknown): Promise<{ row: RoomRow; waiting: WaitingRow; name: string }> {
  const caller = await liveCaller(token);
  const guest = caller.guest;
  if (!guest?.guestId || !guest.secret) throw new PublicError(LINK_GONE);
  const row = await meetRooms.findBy('convite', guest.invite);
  const cred = row ? await guestsTable().byDocId(guest.guestId) : null;
  if (!row || !cred || cred.data.tipo !== 'meet' || cred.data.recurso_id !== row.data.id || cred.data.convite !== row.data.convite) throw new PublicError(LINK_GONE);
  if (!safeEqual(cred.data.segredo, sha256Hex(guest.secret))) throw new PublicError(LINK_GONE);
  const waiting = await meetWaiting.byId(guest.guestId);
  if (!waiting) throw new PublicError(LINK_GONE);
  setLockScope(row.data.org_id);
  return { row, waiting, name: cred.data.apelido };
}

export async function getGuestMeetingToken(token: unknown): Promise<MeetingJoin> {
  const { row, waiting, name } = await requireGuest(token);
  const org = await findOrgById(row.data.org_id);
  if (!org || !enabledApps(org).includes('reunioes')) throw new PublicError(LINK_GONE);
  const status = waiting.data.status;
  if (status === 'ESPERA') throw new PublicError('Ainda esperando alguém da reunião aceitar sua entrada.');
  if (status === 'RECUSADO') throw new PublicError('Sua entrada não foi aceita.');
  if (status === 'REMOVIDO') throw new PublicError('Você foi removido desta reunião.');
  const identity = guestKey(waiting.data.id);
  const { url, token: jwt, startedAt, serverNow } = await tokenFor(row, identity, name, true, false);
  return { url, token: jwt, identity, name, meetingId: row.data.id, meetingName: row.data.nome, orgName: org.data.nome, member: false, canManage: false, liveKey: null, startedAt, serverNow };
}

export async function leaveMeetingQueue(token: unknown): Promise<void> {
  const { row, waiting } = await requireGuest(token);
  if (waiting.data.status !== 'ESPERA') return;
  await withScriptLock(async () => {
    await platform().store.mergeLive(meetLiveKey(row.data.id), { espera: { [guestKey(waiting.data.id)]: null }, v: Date.now() });
    await markPublicGone(waiting.data.pub_id);
    await meetWaiting.remove([waiting]);
  }, meetLiveKey(row.data.id));
}
