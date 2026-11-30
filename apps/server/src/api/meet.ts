import { MEET_CODE, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as meet from '../meet/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown) => requireString(value, 'Reunião não encontrada.', 100);
const orgId = (value: unknown) => requireString(value, 'Organização não encontrada.', 100);
const code = (value: unknown) => {
  if (typeof value !== 'string' || !MEET_CODE.test(value)) throw new PublicError('Este link de reunião não vale mais. Peça um novo a quem convidou.');
  return value;
};
const identity = (value: unknown) => requireString(value, 'Participante não encontrado.', 64);

type MeetApi = Pick<
  ServerImpl,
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

/** App Reuniões. `getMeetingInvite` e `joinMeetingAsGuest` são públicas (só o código do link dá acesso). */
export const meetApi: MeetApi = {
  listMeetings: expose('listMeetings', async (token, org) => meet.listMeetings(await requireSession(token), orgId(org))),
  createMeeting: expose('createMeeting', async (token, org, input) => {
    const data = requireObject(input);
    return meet.createMeeting(await requireSession(token), orgId(org), { name: typeof data.name === 'string' ? data.name.slice(0, 200) : '', adhoc: data.adhoc === true });
  }),
  updateMeeting: expose('updateMeeting', async (token, meetingId, input) => {
    const data = requireObject(input);
    return meet.updateMeeting(await requireSession(token), id(meetingId), {
      name: typeof data.name === 'string' ? data.name.slice(0, 200) : undefined,
      waitingRoom: typeof data.waitingRoom === 'boolean' ? data.waitingRoom : undefined,
    });
  }),
  setMeetingGuests: expose('setMeetingGuests', async (token, meetingId, enabled) => meet.setMeetingGuests(await requireSession(token), id(meetingId), enabled === true)),
  deleteMeeting: expose('deleteMeeting', async (token, meetingId) => meet.deleteMeeting(await requireSession(token), id(meetingId))),
  joinMeeting: expose('joinMeeting', async (token, meetingId) => meet.joinMeeting(await requireSession(token), id(meetingId))),
  admitMeetingGuest: expose('admitMeetingGuest', async (token, meetingId, key, accept) =>
    meet.admitMeetingGuest(await requireSession(token), id(meetingId), identity(key), accept === true),
  ),
  removeMeetingParticipant: expose('removeMeetingParticipant', async (token, meetingId, who) =>
    meet.removeMeetingParticipant(await requireSession(token), id(meetingId), identity(who)),
  ),
  endMeeting: expose('endMeeting', async (token, meetingId) => meet.endMeeting(await requireSession(token), id(meetingId))),
  resolveMeetingCode: expose('resolveMeetingCode', async (token, c) => meet.resolveMeetingCode(await requireSession(token), code(c))),
  getMeetingInvite: expose('getMeetingInvite', async (c) => meet.getMeetingInvite(code(c))),
  joinMeetingAsGuest: expose('joinMeetingAsGuest', async (c, name) => meet.joinMeetingAsGuest(code(c), typeof name === 'string' ? name.slice(0, 200) : '')),
  getGuestMeetingToken: expose('getGuestMeetingToken', async (token) => meet.getGuestMeetingToken(token)),
  leaveMeetingQueue: expose('leaveMeetingQueue', async (token) => meet.leaveMeetingQueue(token)),
};
