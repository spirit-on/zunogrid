/* --------------------------------------------------------------- Quiz */

/**
 * App Quiz: perguntas de múltipla escolha respondidas ao mesmo tempo, com pontos por acerto e rapidez. Ao vivo pelo
 * documento público (ver live.ts); membros da org e convidados de fora (convite) jogam.
 * Cada pergunta começa com alguns segundos de "prepare-se" (dá tempo de o aviso chegar a todos) e o tempo de
 * resposta vale pelo relógio do servidor.
 */
export const QUIZ_SECONDS = [10, 20, 30, 60] as const;
export const QUIZ_DEFAULT_SECONDS = 20;
/** "Prepare-se" antes de cada pergunta abrir. */
export const QUIZ_GET_READY_MS = 4000;

export const QUIZ_LIMITS = {
  title: 80,
  questions: 30,
  question: 200,
  optionsMin: 2,
  options: 4,
  option: 80,
  players: 50,
} as const;

export interface QuizQuestion {
  text: string;
  options: string[];
  /** Índice da opção certa. */
  correct: number;
  seconds: number;
}

export interface QuizInput {
  title: string;
  questions: QuizQuestion[];
}

export interface Quiz extends QuizInput {
  id: string;
  organizationId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuizSummary {
  id: string;
  title: string;
  questionCount: number;
  createdByName: string;
  /** Pode editar, ver as respostas e excluir (quem criou ou quem gerencia). */
  canEdit: boolean;
  updatedAt: string;
}

export type QuizPhase = 'lobby' | 'question' | 'podium';

export interface QuizGameSummary {
  id: string;
  title: string;
  phase: QuizPhase;
  playerCount: number;
  hostName: string;
  createdAt: string;
}

export interface QuizList {
  quizzes: QuizSummary[];
  /** Partidas recentes (as em andamento primeiro). */
  games: QuizGameSummary[];
}

export interface QuizPlayer {
  /** Identificador opaco do participante (não é o e-mail: convidados também veem a lista). */
  key: string;
  name: string;
  /** Entrou pelo convite (sem conta). */
  guest: boolean;
  score: number;
  /** 1 = primeiro (empates dividem a posição). */
  rank: number;
}

/** Pergunta como todos podem ver (vai no documento público). */
export interface QuizPublicQuestion {
  index: number;
  text: string;
  options: string[];
  seconds: number;
  /** ISO: abre para responder (antes disso, "prepare-se"). */
  startsAt: string;
  /** ISO: fecha. */
  endsAt: string;
  /** Fechada pelo servidor (tempo, todos responderam ou quem conduz encerrou). */
  closed: boolean;
  /** Só depois de fechar. */
  correct: number | null;
  /** Respostas por opção, só depois de fechar. */
  counts: number[] | null;
  /** Pontos de cada participante nesta pergunta, só depois de fechar. */
  points: Record<string, number> | null;
}

/**
 * Visão pública da partida (documento `live_pub/{liveId}`, ver live.ts). Entradas e respostas são mescladas no
 * documento sem trava; o resto é regravado pelo servidor a cada etapa (`seq` cresce).
 */
export interface QuizPublic {
  id: string;
  title: string;
  phase: QuizPhase;
  hostName: string;
  questionCount: number;
  question: QuizPublicQuestion | null;
  /** Etapa atual ("lobby", "q3:open", "q3:closed", "podium"): o comando de avançar confere para não pular duas. */
  step: string;
  /** Participantes: chave → nome, convidado e pontos (só das perguntas fechadas). */
  players: Record<string, { n: string; g: boolean; s: number }>;
  /** Quem já respondeu cada pergunta ("q3" → chave → true). Sem a alternativa. */
  answered: Record<string, Record<string, boolean>>;
  /** Convite de fora ligado. */
  guests: boolean;
  /** Cresce a cada regravação do servidor (descarta resposta velha). */
  seq: number;
  /** A sessão foi apagada ou o convite foi trocado: abra de novo pela Function. */
  gone?: boolean;
}

/** O que só quem chamou vê. */
export interface QuizMe {
  /** Chave na partida (null: ainda não entrou e não conduz). */
  key: string | null;
  name: string;
  isHost: boolean;
  /** Quem conduz ou quem gerencia a org. */
  canDelete: boolean;
  /** Pode ligar/desligar o convite de fora (quem conduz ou quem gerencia). */
  canInvite: boolean;
  /** Entrou pelo convite. */
  guest: boolean;
  /** Pergunta → alternativa escolhida. */
  myAnswers: Record<string, number>;
  organizationId: string;
  quizId: string;
}

/** Resposta das chamadas da partida: visão pública + a sua + relógio do servidor. */
export interface QuizView {
  liveId: string;
  pub: QuizPublic;
  me: QuizMe;
  /** Relógio do servidor quando a resposta saiu (ISO), para acertar a contagem na tela. */
  serverNow: string;
}

/** Pergunta em jogo, do jeito que cada um vê. */
export interface QuizLiveQuestion extends QuizPublicQuestion {
  answeredCount: number;
  myAnswer: number | null;
  /** Pontos que você fez nesta pergunta, só depois de fechar. */
  myPoints: number | null;
}

/** Partida montada para a tela (visão pública + a sua). */
export interface QuizGame {
  id: string;
  organizationId: string;
  quizId: string;
  title: string;
  phase: QuizPhase;
  hostName: string;
  isHost: boolean;
  canDelete: boolean;
  canInvite: boolean;
  guest: boolean;
  joined: boolean;
  myKey: string | null;
  /** Por pontos. Durante uma pergunta aberta, os pontos dela ainda não entram. */
  players: QuizPlayer[];
  questionCount: number;
  question: QuizLiveQuestion | null;
  step: string;
  guests: boolean;
}

/** Junta a visão pública e a sua (front e testes). */
export function composeQuizGame(pub: QuizPublic, me: QuizMe): QuizGame {
  const entries = Object.entries(pub.players ?? {}).sort((a, b) => b[1].s - a[1].s || a[1].n.localeCompare(b[1].n, 'pt-BR'));
  const players: QuizPlayer[] = entries.map(([key, p]) => ({
    key,
    name: p.n,
    guest: p.g,
    score: p.s,
    rank: entries.findIndex(([, o]) => o.s === p.s) + 1,
  }));
  const q = pub.question;
  const joined = !!me.key && me.key in (pub.players ?? {});
  let question: QuizLiveQuestion | null = null;
  if (pub.phase === 'question' && q) {
    const mine = me.myAnswers[String(q.index)];
    question = {
      ...q,
      answeredCount: Object.keys(pub.answered?.[`q${q.index}`] ?? {}).length,
      myAnswer: mine ?? null,
      myPoints: q.closed && joined && q.points ? (q.points[me.key!] ?? 0) : null,
    };
  }
  return {
    id: pub.id,
    organizationId: me.organizationId,
    quizId: me.quizId,
    title: pub.title,
    phase: pub.phase,
    hostName: pub.hostName,
    isHost: me.isHost,
    canDelete: me.canDelete,
    canInvite: me.canInvite,
    guest: me.guest,
    joined,
    myKey: me.key,
    players,
    questionCount: pub.questionCount,
    question,
    step: pub.step,
    guests: pub.guests,
  };
}

/** Pontos de uma resposta certa: 1000 na hora, caindo até 500 no último instante. */
export function quizPoints(elapsedMs: number, seconds: number): number {
  const fraction = Math.min(1, Math.max(0, elapsedMs / (seconds * 1000)));
  return Math.round(1000 * (1 - fraction / 2));
}
