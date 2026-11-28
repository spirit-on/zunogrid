import { QUIZ_LIMITS as L, QUIZ_SECONDS, type QuizInput, type QuizQuestion, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import { liveCaller } from '../live/participants';
import * as quiz from '../quiz/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado(a).`, 100);
const line = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function bounded(value: string, label: string, max: number): string {
  if (!value) throw new PublicError(`${label} não pode ficar vazio(a).`);
  if (value.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return value;
}

function parseQuestion(value: unknown, n: number): QuizQuestion {
  const data = requireObject(value);
  const label = `Pergunta ${n}`;
  if (!Array.isArray(data.options)) throw new PublicError(`${label}: alternativas inválidas.`);
  const options = data.options.map((o, i) => bounded(line(o), `${label}, alternativa ${i + 1}`, L.option));
  if (options.length < L.optionsMin || options.length > L.options) throw new PublicError(`${label}: de ${L.optionsMin} a ${L.options} alternativas.`);
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new PublicError(`${label}: há alternativas repetidas.`);
  const correct = data.correct;
  if (typeof correct !== 'number' || !Number.isInteger(correct) || correct < 0 || correct >= options.length) throw new PublicError(`${label}: marque a alternativa certa.`);
  const seconds = data.seconds;
  if (!QUIZ_SECONDS.includes(seconds as (typeof QUIZ_SECONDS)[number])) throw new PublicError(`${label}: tempo inválido.`);
  return { text: bounded(line(data.text), label, L.question), options, correct, seconds: seconds as number };
}

function parseInput(value: unknown): QuizInput {
  const data = requireObject(value);
  if (!Array.isArray(data.questions)) throw new PublicError('Perguntas inválidas.');
  if (data.questions.length < 1 || data.questions.length > L.questions) throw new PublicError(`De 1 a ${L.questions} perguntas.`);
  return { title: bounded(line(data.title), 'O título', L.title), questions: data.questions.map((q, i) => parseQuestion(q, i + 1)) };
}

const integer = (value: unknown, message: string) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1000) throw new PublicError(message);
  return value;
};

type QuizApi = Pick<
  ServerImpl,
  'listQuizzes' | 'getQuiz' | 'saveQuiz' | 'deleteQuiz' | 'startQuizGame' | 'openQuizGame' | 'joinQuizGame' | 'answerQuiz' | 'closeQuizQuestion' | 'advanceQuizGame' | 'deleteQuizGame'
>;

export const quizApi: QuizApi = {
  listQuizzes: expose('listQuizzes', async (token, orgId) => quiz.listQuizzes((await requireSession(token)), id(orgId, 'Organização'))),
  getQuiz: expose('getQuiz', async (token, quizId) => quiz.getQuiz((await requireSession(token)), id(quizId, 'Quiz'))),
  saveQuiz: expose('saveQuiz', async (token, orgId, quizId, input) => {
    const session = await requireSession(token);
    const existing = quizId === null || quizId === undefined || quizId === '' ? null : id(quizId, 'Quiz');
    return quiz.saveQuiz(session, id(orgId, 'Organização'), existing, parseInput(input));
  }),
  deleteQuiz: expose('deleteQuiz', async (token, quizId) => quiz.deleteQuiz((await requireSession(token)), id(quizId, 'Quiz'))),
  startQuizGame: expose('startQuizGame', async (token, quizId) => quiz.startQuizGame((await requireSession(token)), id(quizId, 'Quiz'))),
  openQuizGame: expose('openQuizGame', async (token, gameId) => quiz.openQuizGame(await liveCaller(token), id(gameId, 'Partida'))),
  joinQuizGame: expose('joinQuizGame', async (token, gameId) => quiz.joinQuizGame(await liveCaller(token), id(gameId, 'Partida'))),
  answerQuiz: expose('answerQuiz', async (token, gameId, index, option) =>
    quiz.answerQuiz(await liveCaller(token), id(gameId, 'Partida'), integer(index, 'Pergunta inválida.'), integer(option, 'Alternativa inválida.')),
  ),
  closeQuizQuestion: expose('closeQuizQuestion', async (token, gameId, step) =>
    quiz.closeQuizQuestion(await liveCaller(token), id(gameId, 'Partida'), requireString(step, 'Etapa inválida.', 20)),
  ),
  advanceQuizGame: expose('advanceQuizGame', async (token, gameId, step) =>
    quiz.advanceQuizGame(await liveCaller(token), id(gameId, 'Partida'), requireString(step, 'Etapa inválida.', 20)),
  ),
  deleteQuizGame: expose('deleteQuizGame', async (token, gameId) => quiz.deleteQuizGame((await requireSession(token)), id(gameId, 'Partida'))),
};
