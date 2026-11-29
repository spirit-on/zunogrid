import { PROFILE_LIMITS, type AuthSession, type ProfileInput, type UserProfile } from '@smarthub/shared';
import { findMember, findProfile, findPronunciation, findUserByEmail, listOrgMembers, saveProfileRow, savePronunciation, updateUser, type ProfileRow } from '../db';
import { PublicError } from '../lib/errors';
import { requireOrgAccess } from '../orgs/access';

/** Perfil público. Ver packages/shared/src/profile.ts. */

const PHOTO = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
const AUDIO = /^data:audio\/(webm|ogg|mp4|mpeg|wav|aac)(;codecs=[a-z0-9.]+)?;base64,[A-Za-z0-9+/=]+$/;
const NOT_FOUND = 'Pessoa não encontrada.';

function toProfile(email: string, name: string, row: ProfileRow | null): UserProfile {
  return {
    email,
    name: name || email.split('@')[0]!,
    pronouns: row?.data.pronome ?? '',
    bio: row?.data.bio ?? '',
    photo: row?.data.foto || null,
    hasPronunciation: row?.data.tem_pronuncia === 'SIM',
  };
}

async function profileOf(email: string): Promise<UserProfile> {
  const [user, row] = await Promise.all([findUserByEmail(email), findProfile(email)]);
  if (!user) throw new PublicError(NOT_FOUND);
  return toProfile(user.data.email, user.data.nome, row);
}

export async function getMyProfile(session: AuthSession): Promise<UserProfile> {
  return profileOf(session.user.email.toLowerCase());
}

export async function saveMyProfile(session: AuthSession, input: ProfileInput): Promise<UserProfile> {
  const email = session.user.email.toLowerCase();
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > PROFILE_LIMITS.name) throw new PublicError(`O nome precisa ter de 2 a ${PROFILE_LIMITS.name} caracteres.`);
  const pronouns = input.pronouns.trim();
  if (pronouns.length > PROFILE_LIMITS.pronouns) throw new PublicError(`O pronome tem no máximo ${PROFILE_LIMITS.pronouns} caracteres.`);
  const bio = input.bio.trim();
  if (bio.length > PROFILE_LIMITS.bio) throw new PublicError(`A bio tem no máximo ${PROFILE_LIMITS.bio} caracteres.`);
  if (input.photo !== null && (input.photo.length > PROFILE_LIMITS.photo || !PHOTO.test(input.photo))) throw new PublicError('Foto inválida ou grande demais.');
  const user = await findUserByEmail(email);
  if (!user) throw new PublicError(NOT_FOUND);
  if (user.data.nome !== name) await updateUser(user, { nome: name });
  const row = await saveProfileRow(email, { pronome: pronouns, bio, foto: input.photo ?? '' });
  return toProfile(email, name, row);
}

export async function setMyPronunciation(session: AuthSession, audio: string | null): Promise<void> {
  const email = session.user.email.toLowerCase();
  if (audio !== null && (audio.length > PROFILE_LIMITS.pronunciation || !AUDIO.test(audio))) throw new PublicError('Gravação inválida ou longa demais.');
  await savePronunciation(email, audio);
  await saveProfileRow(email, { tem_pronuncia: audio ? 'SIM' : '' });
}

/** Ver outra pessoa: as duas na org (o próprio perfil sempre). */
async function requireSameOrg(session: AuthSession, orgId: string, email: string): Promise<string> {
  const target = email.toLowerCase();
  if (target === session.user.email.toLowerCase()) return target;
  await requireOrgAccess(session, orgId);
  if (!(await findMember(orgId, target))) throw new PublicError(NOT_FOUND);
  return target;
}

export async function getUserProfile(session: AuthSession, orgId: string, email: string): Promise<UserProfile> {
  return profileOf(await requireSameOrg(session, orgId, email));
}

export async function getPronunciation(session: AuthSession, orgId: string, email: string): Promise<string | null> {
  return findPronunciation(await requireSameOrg(session, orgId, email));
}

export async function getOrgAvatars(session: AuthSession, orgId: string): Promise<Record<string, string>> {
  await requireOrgAccess(session, orgId);
  const emails = [...new Set([session.user.email.toLowerCase(), ...(await listOrgMembers(orgId)).map((m) => m.data.email.toLowerCase())])].slice(0, PROFILE_LIMITS.avatars);
  const rows = await Promise.all(emails.map((e) => findProfile(e)));
  const out: Record<string, string> = {};
  rows.forEach((row, i) => {
    if (row?.data.foto) out[emails[i]!] = row.data.foto;
  });
  return out;
}
