import type { ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as profile from '../users/profile';
import { expose } from './expose';
import { requireEmail, requireObject, requireString } from './validate';

const orgId = (value: unknown) => (value === '' ? '' : requireString(value, 'Organização não encontrada.', 100));
const text = (value: unknown, max: number) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};

/** Perfil público do usuário. */
export const profileApi: Pick<ServerImpl, 'getMyProfile' | 'saveMyProfile' | 'setMyPronunciation' | 'getUserProfile' | 'getPronunciation' | 'getOrgAvatars'> = {
  getMyProfile: expose('getMyProfile', async (token) => profile.getMyProfile(await requireSession(token))),
  saveMyProfile: expose('saveMyProfile', async (token, input) => {
    const d = requireObject(input);
    return profile.saveMyProfile(await requireSession(token), {
      name: text(d.name, 500),
      pronouns: text(d.pronouns, 200),
      bio: text(d.bio, 5000),
      photo: d.photo === null || d.photo === undefined || d.photo === '' ? null : text(d.photo, 100_000),
    });
  }),
  setMyPronunciation: expose('setMyPronunciation', async (token, audio) =>
    profile.setMyPronunciation(await requireSession(token), audio === null || audio === undefined || audio === '' ? null : text(audio, 300_000)),
  ),
  getUserProfile: expose('getUserProfile', async (token, org, email) => profile.getUserProfile(await requireSession(token), orgId(org), requireEmail(email))),
  getPronunciation: expose('getPronunciation', async (token, org, email) => profile.getPronunciation(await requireSession(token), orgId(org), requireEmail(email))),
  getOrgAvatars: expose('getOrgAvatars', async (token, org) => profile.getOrgAvatars(await requireSession(token), orgId(org))),
};
