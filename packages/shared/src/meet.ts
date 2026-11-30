/**
 * App Reuniões: salas de chamada de voz e vídeo no LiveKit (servidor da Spiriton). O servidor do Zunogrid decide quem
 * entra e assina o token da sala; áudio e vídeo vão direto entre o navegador e o LiveKit.
 *
 * - Membros da org entram pela sala (`joinMeeting`). Identidade no LiveKit é opaca (nada de e-mail).
 * - Gente de fora entra pelo link `<APP_URL>/r/<código>` (quando quem gerencia liga): só com o nome, passando pela
 *   **sala de espera** (padrão) até um membro na chamada aceitar.
 */

export const MEET_LIMITS = {
  name: 60,
  /** Pessoas numa chamada. */
  participants: 16,
  /** Letras do código do link (minúsculas, sem vogais confundíveis). */
  codeLength: 10,
  /**
   * Validade do token para entrar. Curta de propósito: quem foi tirado da chamada não consegue voltar com o token
   * antigo depois disso (o servidor já não dá outro). Durante a chamada o LiveKit renova sozinho o de quem está nela.
   */
  tokenSeconds: 60,
  /** Quem espera há mais que isso some da lista (fechou a página sem avisar). */
  waitingMinutes: 15,
} as const;

/** Código do link: letras minúsculas (sem i, l, o, para ditar sem confusão). */
export const MEET_CODE = /^[a-hjkmnp-z]{10}$/;

export interface Meeting {
  id: string;
  organizationId: string;
  name: string;
  /** Criada por "Reunião agora". */
  adhoc: boolean;
  /** Convidados passam pela sala de espera. */
  waitingRoom: boolean;
  /** Código do link de convidados (null = link desligado). */
  code: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  lastUsedAt: string;
  /** Renomear, ligar o link, trocar a espera, excluir, remover membros: quem criou ou o Administrador do app. */
  canManage: boolean;
}

export interface MeetingList {
  meetings: Meeting[];
  /** Pessoas na chamada agora, por sala (só as que têm alguém). */
  live: Record<string, number>;
  canCreate: boolean;
  /** O servidor LiveKit está configurado (senão, a tela avisa). */
  configured: boolean;
}

export interface MeetingInput {
  name: string;
  adhoc: boolean;
}

/** Quem espera para entrar (`live/meet.<sala>` → `espera`). */
export interface MeetingWaiting {
  /** nome */
  n: string;
  /** desde (ms) */
  t: number;
}

/** O que a tela precisa para conectar. */
export interface MeetingJoin {
  url: string;
  token: string;
  /** Minha identidade no LiveKit. */
  identity: string;
  name: string;
  meetingId: string;
  meetingName: string;
  orgName: string;
  /** Membro da org (aceita convidados, vê a sala de espera em `live/<liveKey>`). */
  member: boolean;
  /** Pode remover membros (convidados, qualquer membro remove). */
  canManage: boolean;
  /** Pode encerrar a chamada para todos (Reuniões: quem gerencia a sala; Conversas: direta = quem está nela, canal = quem gerencia). */
  canEnd?: boolean;
  /** Canal da sala de espera (só membros). */
  liveKey: string | null;
  /** Quando a chamada começou (a sala no LiveKit; ISO), para o tempo decorrido; null = não informado. */
  startedAt: string | null;
  /** Hora do servidor ao responder (ISO): a tela corrige o relógio do aparelho com ela. */
  serverNow: string;
}

/** Página pública do link. */
export interface MeetingInvite {
  code: string;
  meetingName: string;
  orgName: string;
  orgLogo: string | null;
  waitingRoom: boolean;
}

export type MeetingGuestStatus = 'waiting' | 'admitted' | 'denied' | 'removed';

/** Convidado que acabou de pedir para entrar. */
export interface MeetingGuestEntry {
  /** Vai no 1º argumento de `getGuestMeetingToken` (`guestArg`). */
  credential: { invite: string; guestId: string; secret: string; name: string };
  status: MeetingGuestStatus;
  /** `live_pub/<statusId>`: `{ status }`, para a tela de espera saber quando entrar. */
  statusId: string;
}

/**
 * Metadados de cada participante no LiveKit (JSON em `participant.metadata`), assinados pelo servidor no token. Como o
 * token não dá `canUpdateOwnMetadata`, ninguém os troca: a tela confia em `host` para aceitar "abaixar a mão".
 */
export interface MeetingParticipantMeta {
  guest: boolean;
  /** Gerencia a sala (quem criou ou o Administrador do app). */
  host: boolean;
}

/** Mensagens entre as telas da chamada (dados do LiveKit, tópico `MEET_TOPIC`; não passam pelo servidor do Zunogrid). */
export const MEET_TOPIC = 'zg';
/** O último (📢) é o alerta de "atenção" (sirene): som alto, um por pessoa a cada 8 s. */
export const MEET_REACTIONS = ['👍', '👏', '😂', '❤️', '🎉', '😮', '📢'] as const;
export const MEET_CHAT_MAX = 1000;
export type MeetSignal =
  | { t: 'chat'; text: string }
  /** `silent`: mostra a reação sem tocar o som. */
  | { t: 'react'; emoji: string; silent?: boolean }
  /** Minha mão (at = quando levantei; null = abaixei). Reenviada a quem entra. */
  | { t: 'hand'; at: number | null }
  /** Só vale vindo de quem tem `host`: pede para quem é `who` abaixar a mão. */
  | { t: 'lower'; who: string }
  /** Cronômetro da chamada (null = tirar). Só vale vindo de quem não é convidado; reenviado a quem entra. */
  | { t: 'timer'; timer: MeetTimer | null };

/**
 * Cronômetro compartilhado da chamada. `up` conta o tempo; `down` é regressivo a partir de `durationMs`. Viaja o tempo
 * já corrido (`elapsedMs`) no instante do envio, não um horário: cada tela conta pelo próprio relógio, sem depender de
 * os relógios dos aparelhos baterem.
 */
export interface MeetTimer {
  mode: 'up' | 'down';
  durationMs: number;
  elapsedMs: number;
  running: boolean;
  /** Nome de quem mexeu por último. */
  by: string;
}

/** Até 4 h (o temporizador e o que o cronômetro aceita receber). */
export const MEET_TIMER_MAX_MS = 4 * 60 * 60 * 1000;

export const meetRoomName = (meetingId: string) => `zg_${meetingId}`;
