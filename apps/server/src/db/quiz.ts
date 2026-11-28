import { orgRepository } from './repository';

/** Quizzes. `perguntas`: JSON (QuizQuestion[], com a resposta certa). */
export const quizzes = orgRepository('quizzes', ['id', 'org_id', 'titulo', 'perguntas', 'criado_em', 'criado_por', 'atualizado_em'] as const);

/**
 * Partidas. `perguntas`: cópia das do quiz ao começar (editar o quiz não muda a partida). `fase`: SALA, PERGUNTA ou
 * PODIO. `pergunta`: índice da atual. `inicio`/`fim`: ISO de quando a pergunta abre e fecha. `fechada`: SIM quando o
 * servidor fechou a atual (e publicou a certa). `placar`: JSON `{chave: pontos}` das perguntas fechadas. `convite`:
 * token do convite de fora (vazio = desligado). `live_id`: documento público (`live_pub/`). `seq`: contador da visão
 * pública. `criado_por`: quem conduz. (`jogadores`/`respostas`: formato antigo, não usado.)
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
  'fechada',
  'placar',
  'convite',
  'live_id',
  'seq',
  'jogadores',
  'respostas',
  'criado_em',
  'criado_por',
  'atualizado_em',
] as const);

/** Quem entrou numa partida. Id: `<partida>_<chave>` (entrar de novo não duplica). `convidado`: SIM se de fora. */
export const quizPlayers = orgRepository('quiz_jogadores', ['id', 'org_id', 'partida_id', 'chave', 'nome', 'convidado', 'entrou_em'] as const);

/**
 * Respostas. Id: `<partida>_<pergunta>_<chave>` (criado só se não existir: uma resposta por pessoa, sem trava).
 * `ms`: tempo desde a abertura da pergunta.
 */
export const quizAnswers = orgRepository('quiz_respostas', ['id', 'org_id', 'partida_id', 'pergunta', 'chave', 'opcao', 'ms', 'criado_em'] as const);

export type QuizRow = NonNullable<Awaited<ReturnType<typeof quizzes.byId>>>;
export type QuizGameRow = NonNullable<Awaited<ReturnType<typeof quizGames.byId>>>;
export type QuizPlayerRow = NonNullable<Awaited<ReturnType<typeof quizPlayers.byId>>>;
