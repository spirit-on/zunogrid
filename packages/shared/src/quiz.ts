/* --------------------------------------------------------------- Quiz */

/**
 * App Quiz: perguntas de múltipla escolha respondidas pelo time ao mesmo tempo, com pontos por acerto e rapidez.
 * "Ao vivo" como Retrospectiva e Planning Poker (versão no Firestore + busca pela Function): pensado para um time.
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
  email: string;
  name: string;
  score: number;
  /** 1 = primeiro (empates dividem a posição). */
  rank: number;
}

/** Pergunta em jogo, do jeito que cada um pode ver. */
export interface QuizLiveQuestion {
  index: number;
  text: string;
  options: string[];
  seconds: number;
  /** ISO: abre para responder (antes disso, "prepare-se"). */
  startsAt: string;
  /** ISO: fecha. */
  endsAt: string;
  /** Tempo acabou, todos responderam ou quem conduz encerrou. */
  closed: boolean;
  answeredCount: number;
  myAnswer: number | null;
  /** Só depois de fechar. */
  correct: number | null;
  /** Respostas por opção, só depois de fechar. */
  counts: number[] | null;
  /** Pontos que você fez nesta pergunta, só depois de fechar. */
  myPoints: number | null;
}

export interface QuizGame {
  id: string;
  organizationId: string;
  quizId: string;
  title: string;
  phase: QuizPhase;
  hostName: string;
  /** Quem conduz a partida (quem começou). Não joga. */
  isHost: boolean;
  /** Quem conduz ou quem gerencia a org. */
  canDelete: boolean;
  joined: boolean;
  /**
   * Por pontos. Durante uma pergunta aberta, os pontos dela ainda não entram (o ranking não pode entregar quem
   * acertou).
   */
  players: QuizPlayer[];
  questionCount: number;
  question: QuizLiveQuestion | null;
  /** Etapa atual ("lobby", "q3:open", "q3:closed", "podium"): o comando de avançar confere para não pular duas. */
  step: string;
  /** Relógio do servidor quando os dados saíram (ISO), para acertar a contagem na tela. */
  serverNow: string;
  createdAt: string;
  version: string;
}

export interface QuizPoll {
  version: string;
  /** null: nada mudou desde a versão informada. */
  game: QuizGame | null;
}

/** Pontos de uma resposta certa: 1000 na hora, caindo até 500 no último instante. */
export function quizPoints(elapsedMs: number, seconds: number): number {
  const fraction = Math.min(1, Math.max(0, elapsedMs / (seconds * 1000)));
  return Math.round(1000 * (1 - fraction / 2));
}
