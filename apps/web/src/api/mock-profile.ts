import type { AuthSession, ServerApi, UserProfile } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** Perfil público no servidor falso (localStorage). */
const KEY = 'smarthub.mock.profiles';
const AUDIO_KEY = 'smarthub.mock.pronunciations';
const SESSIONS = 'smarthub.mock.sessions';

type Stored = Omit<UserProfile, 'hasPronunciation'>;
type ProfileMock = Pick<ServerApi, 'getMyProfile' | 'saveMyProfile' | 'setMyPronunciation' | 'getUserProfile' | 'getPronunciation' | 'getOrgAvatars'>;

export function createProfileMock(ctx: MockContext): ProfileMock {
  const all = () => ctx.load<Record<string, Stored>>(KEY, {});
  const audios = () => ctx.load<Record<string, string>>(AUDIO_KEY, {});
  const session = (token: string): AuthSession => {
    const s = ctx.load<Record<string, AuthSession>>(SESSIONS, {})[token];
    if (!s) throw new Error('Sua sessão expirou. Entre de novo.');
    return s;
  };
  const of = (email: string, fallbackName?: string): UserProfile => {
    const p = all()[email];
    return { email, name: p?.name || fallbackName || ctx.nameFromEmail(email), pronouns: p?.pronouns ?? '', bio: p?.bio ?? '', photo: p?.photo ?? null, hasPronunciation: !!audios()[email] };
  };
  const sameOrg = (token: string, orgId: string, email: string) => {
    if (session(token).user.email === email.toLowerCase()) return;
    ctx.requireOrg(token, orgId);
    if (!ctx.memberEmails(orgId).includes(email.toLowerCase()) && session(token).user.email !== email) throw new Error('Pessoa não encontrada.');
  };
  return {
    getMyProfile: (token) => {
      const s = session(token);
      return of(s.user.email, s.user.name);
    },
    saveMyProfile: (token, input) => {
      const s = session(token);
      const name = input.name.trim();
      if (name.length < 2) throw new Error('O nome precisa ter de 2 a 80 caracteres.');
      ctx.save(KEY, { ...all(), [s.user.email]: { email: s.user.email, name, pronouns: input.pronouns.trim(), bio: input.bio.trim(), photo: input.photo } });
      // O nome público é o do cadastro: atualiza as sessões dessa pessoa.
      const sessions = ctx.load<Record<string, AuthSession>>(SESSIONS, {});
      for (const v of Object.values(sessions)) if (v.user.email === s.user.email) v.user.name = name;
      ctx.save(SESSIONS, sessions);
      return of(s.user.email);
    },
    setMyPronunciation: (token, audio) => {
      const s = session(token);
      const next = { ...audios() };
      if (audio) next[s.user.email] = audio;
      else delete next[s.user.email];
      ctx.save(AUDIO_KEY, next);
    },
    getUserProfile: (token, orgId, email) => {
      sameOrg(token, orgId, email);
      return of(email.toLowerCase());
    },
    getPronunciation: (token, orgId, email) => {
      sameOrg(token, orgId, email);
      return audios()[email.toLowerCase()] ?? null;
    },
    getOrgAvatars: (token, orgId) => {
      ctx.requireOrg(token, orgId);
      const out: Record<string, string> = {};
      for (const [email, p] of Object.entries(all())) if (p.photo) out[email] = p.photo;
      return out;
    },
  };
}
