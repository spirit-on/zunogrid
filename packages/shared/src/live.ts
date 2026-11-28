/* ----------------------------------------------------------- Ao vivo + convidados */

/**
 * Apps ao vivo (Quiz, Planning Poker, Retrospectiva).
 *
 * - **Visão pública**: o servidor grava em `live_pub/{liveId}` (Firestore) o que todo participante pode ver; as telas
 *   escutam esse documento e se atualizam sem chamar a Function. O sigilo (resposta certa, votos antes de revelar,
 *   cartões escondidos) é aplicado pelo servidor ao montar essa visão. O `liveId` é aleatório e só chega a quem abre
 *   a sessão pela Function.
 * - **Convidados**: quem conduz liga o convite (link secreto + PIN de 6 dígitos). Quem é de fora entra só com um
 *   apelido e recebe uma credencial (guardada no navegador) que vai no 1º argumento das chamadas:
 *   `guest:<convite>:<id>:<segredo>` (para entrar, só `guest:<convite>`). Membros da org continuam pelo login.
 */
export type LiveKind = 'quiz' | 'poker' | 'retro';

export const LIVE_LIMITS = {
  nickname: 30,
  /** Validade do PIN (o link vale enquanto o convite estiver ligado). */
  pinHours: 12,
} as const;

export const GUEST_PREFIX = 'guest:';

/** Credencial de convidado guardada no navegador. */
export interface GuestCredential {
  invite: string;
  guestId: string;
  secret: string;
  name: string;
}

export const guestArg = (c: GuestCredential) => `${GUEST_PREFIX}${c.invite}:${c.guestId}:${c.secret}`;
export const inviteArg = (invite: string) => `${GUEST_PREFIX}${invite}`;

/** O que a página pública mostra antes de entrar. */
export interface LiveInvite {
  kind: LiveKind;
  /** Id da partida/sala/quadro (para as chamadas seguintes). */
  id: string;
  title: string;
  orgName: string;
  orgLogo: string | null;
}

/** Estado do convite, para quem conduz. */
export interface LiveShare {
  enabled: boolean;
  /** Token do link (`<APP_URL>/#/ao-vivo/<token>`). */
  token: string | null;
  pin: string | null;
  /** ISO: quando o PIN para de valer. */
  pinExpiresAt: string | null;
}

/** Resposta de quem entra como convidado: a credencial nova (o resto chega pela abertura normal). */
export interface GuestJoin {
  credential: GuestCredential;
}

/** Valida um apelido (mesma regra no front e no servidor). Devolve a mensagem de erro ou null. */
export function nicknameError(name: string): string | null {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length < 2) return 'Digite um apelido com pelo menos 2 letras.';
  if (clean.length > LIVE_LIMITS.nickname) return `No máximo ${LIVE_LIMITS.nickname} caracteres.`;
  return null;
}
