/**
 * Perfil público do usuário (vale em todas as orgs): nome público (o `nome` do cadastro), foto, pronome, bio e a
 * pronúncia do nome gravada. Cada um edita o próprio em `#/perfil`; quem é da mesma org vê.
 */

export const PROFILE_LIMITS = {
  name: 80,
  pronouns: 30,
  bio: 500,
  /** Foto: data URL (quadrada, reduzida no navegador). */
  photo: 60_000,
  /** Pronúncia: data URL de áudio (até ~8 s). */
  pronunciation: 200_000,
  pronunciationSeconds: 8,
  /** Por chamada de `getAvatars`. */
  avatars: 300,
} as const;

export const PRONOUN_SUGGESTIONS = ['ele/dele', 'ela/dela', 'elu/delu'] as const;

export interface UserProfile {
  email: string;
  /** Nome público (aparece em todo o Zunogrid). */
  name: string;
  pronouns: string;
  bio: string;
  photo: string | null;
  hasPronunciation: boolean;
}

export interface ProfileInput {
  name: string;
  pronouns: string;
  bio: string;
  photo: string | null;
}
