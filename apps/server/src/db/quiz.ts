import { orgRepository } from './repository';

/** Quizzes. `perguntas`: JSON (QuizQuestion[], com a resposta certa). */
export const quizzes = orgRepository('quizzes', ['id', 'org_id', 'titulo', 'perguntas', 'criado_em', 'criado_por', 'atualizado_em'] as const);

/**
 * Partidas. `perguntas`: cópia das do quiz ao começar (editar o quiz não muda a partida). `fase`: SALA, PERGUNTA ou
 * PODIO. `pergunta`: índice da atual. `inicio`/`fim`: ISO de quando a pergunta abre e fecha. `jogadores`: JSON
 * `{email: nome}`. `respostas`: JSON `{índice: {email: [opção, ms desde a abertura]}}`. `criado_por`: quem conduz.
 */
export const quizGames = orgRepository('quiz_partidas', [
  'id',
  'org_id',
  'quiz_id',
  'titulo',
  'perguntas',
  'fase',
  'pergunta',
  'inicio',
  'fim',
  'jogadores',
  'respostas',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);

export type QuizRow = NonNullable<Awaited<ReturnType<typeof quizzes.byId>>>;
export type QuizGameRow = NonNullable<Awaited<ReturnType<typeof quizGames.byId>>>;
