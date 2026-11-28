import { QUIZ_GET_READY_MS, quizPoints, type Quiz, type QuizGame, type QuizGameSummary, type QuizPhase, type QuizQuestion, type ServerApi } from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Quiz no servidor falso do `pnpm dev`. */
const KEYS = { quizzes: 'smarthub.mock.quizzes', games: 'smarthub.mock.quiz-games' };

type StoredQuiz = { id: string; orgId: string; title: string; questions: QuizQuestion[]; createdAt: string; createdBy: string; updatedAt: string };
type StoredGame = {
  id: string;
  orgId: string;
  quizId: string;
  title: string;
  questions: QuizQuestion[];
  phase: QuizPhase;
  index: number;
  startsAt: string;
  endsAt: string;
  players: Record<string, string>;
  answers: Record<string, Record<string, [number, number]>>;
  createdAt: string;
  createdBy: string;
  version: number;
};

type QuizMock = Pick<
  ServerApi,
  'listQuizzes' | 'getQuiz' | 'saveQuiz' | 'deleteQuiz' | 'startQuizGame' | 'pollQuizGame' | 'joinQuizGame' | 'answerQuiz' | 'advanceQuizGame' | 'deleteQuizGame'
>;

export function createQuizMock(ctx: MockContext): QuizMock {
  const { load, save } = ctx;
  const quizzes = () => load<StoredQuiz[]>(KEYS.quizzes, []);
  const games = () => load<StoredGame[]>(KEYS.games, []);
  const now = () => new Date().toISOString();

  function requireApp(token: string, orgId: string) {
    const access = ctx.requireOrg(token, orgId);
    if (!access.org.apps.includes('quiz')) throw new Error('O app Quiz não está instalado nesta organização.');
    return access;
  }
  function findQuiz(token: string, id: string) {
    const quiz = quizzes().find((q) => q.id === id);
    if (!quiz) throw new Error('Quiz não encontrado.');
    const { session, org } = requireApp(token, quiz.orgId);
    return { quiz, session, canEdit: org.canManage || quiz.createdBy === session.user.email };
  }
  function findGame(token: string, id: string) {
    const game = games().find((g) => g.id === id);
    if (!game) throw new Error('Partida não encontrada.');
    const { session, org } = requireApp(token, game.orgId);
    return { game, session, email: session.user.email, isHost: game.createdBy === session.user.email, canManage: org.canManage };
  }
  const saveGame = (game: StoredGame) => save(KEYS.games, games().map((g) => (g.id === game.id ? { ...game, version: game.version + 1 } : g)));

  const toQuiz = (q: StoredQuiz): Quiz => ({ id: q.id, organizationId: q.orgId, title: q.title, questions: q.questions, createdByName: ctx.nameFromEmail(q.createdBy), createdAt: q.createdAt, updatedAt: q.updatedAt });
  const summaryOf = (g: StoredGame): QuizGameSummary => ({ id: g.id, title: g.title, phase: g.phase, playerCount: Object.keys(g.players).length, hostName: ctx.nameFromEmail(g.createdBy), createdAt: g.createdAt });

  function stateOf(g: StoredGame, at = Date.now()) {
    const current = g.answers[String(g.index)] ?? {};
    const playerCount = Object.keys(g.players).length;
    const closed = g.phase === 'question' && (at >= Date.parse(g.endsAt) || (playerCount > 0 && Object.keys(current).length >= playerCount));
    return { closed, step: g.phase === 'question' ? `q${g.index}:${closed ? 'closed' : 'open'}` : g.phase };
  }
  const versionOf = (g: StoredGame) => `${g.version}${stateOf(g).closed ? ':c' : ''}`;

  function gameFor(token: string, id: string): QuizGame {
    const { game: g, email, isHost, canManage } = findGame(token, id);
    const { closed, step } = stateOf(g);
    const last = g.phase === 'podium' ? g.questions.length - 1 : g.phase === 'question' ? (closed ? g.index : g.index - 1) : -1;
    const pointsAt = (i: number, who: string) => {
      const a = g.answers[String(i)]?.[who];
      const q = g.questions[i];
      return a && q && a[0] === q.correct ? quizPoints(a[1], q.seconds) : 0;
    };
    const scored = Object.entries(g.players)
      .map(([e, name]) => {
        let score = 0;
        for (let i = 0; i <= last; i++) score += pointsAt(i, e);
        return { email: e, name, score };
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'pt-BR'));
    const q = g.questions[g.index];
    const current = g.answers[String(g.index)] ?? {};
    const counts = q ? q.options.map((_, i) => Object.values(current).filter(([o]) => o === i).length) : [];
    return {
      id: g.id,
      organizationId: g.orgId,
      quizId: g.quizId,
      title: g.title,
      phase: g.phase,
      hostName: ctx.nameFromEmail(g.createdBy),
      isHost,
      canDelete: isHost || canManage,
      joined: email in g.players,
      players: scored.map((p) => ({ ...p, rank: scored.findIndex((x) => x.score === p.score) + 1 })),
      questionCount: g.questions.length,
      question:
        g.phase === 'question' && q
          ? {
              index: g.index,
              text: q.text,
              options: q.options,
              seconds: q.seconds,
              startsAt: g.startsAt,
              endsAt: g.endsAt,
              closed,
              answeredCount: Object.keys(current).length,
              myAnswer: current[email]?.[0] ?? null,
              correct: closed ? q.correct : null,
              counts: closed ? counts : null,
              myPoints: closed && email in g.players ? pointsAt(g.index, email) : null,
            }
          : null,
      step,
      serverNow: now(),
      createdAt: g.createdAt,
      version: versionOf(g),
    };
  }

  return {
    listQuizzes(token, orgId) {
      const { session, org } = requireApp(token, orgId);
      return {
        quizzes: quizzes()
          .filter((q) => q.orgId === orgId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((q) => ({ id: q.id, title: q.title, questionCount: q.questions.length, createdByName: ctx.nameFromEmail(q.createdBy), canEdit: org.canManage || q.createdBy === session.user.email, updatedAt: q.updatedAt })),
        games: games()
          .filter((g) => g.orgId === orgId)
          .sort((a, b) => Number(a.phase === 'podium') - Number(b.phase === 'podium') || b.createdAt.localeCompare(a.createdAt))
          .slice(0, 20)
          .map(summaryOf),
      };
    },
    getQuiz(token, quizId) {
      const { quiz, canEdit } = findQuiz(token, quizId);
      if (!canEdit) throw new Error('Só quem criou o quiz (ou quem gerencia a organização) pode ver as respostas e editar.');
      return toQuiz(quiz);
    },
    saveQuiz(token, orgId, quizId, input) {
      if (!input.title.trim()) throw new Error('O título não pode ficar vazio(a).');
      if (!input.questions.length) throw new Error('De 1 a 30 perguntas.');
      if (quizId) {
        const { quiz, canEdit } = findQuiz(token, quizId);
        if (!canEdit) throw new Error('Só quem criou o quiz (ou quem gerencia a organização) pode editar.');
        const updated = { ...quiz, title: input.title.trim(), questions: input.questions, updatedAt: now() };
        save(KEYS.quizzes, quizzes().map((q) => (q.id === quizId ? updated : q)));
        return toQuiz(updated);
      }
      const { session } = requireApp(token, orgId);
      const quiz: StoredQuiz = { id: crypto.randomUUID(), orgId, title: input.title.trim(), questions: input.questions, createdAt: now(), createdBy: session.user.email, updatedAt: now() };
      save(KEYS.quizzes, [...quizzes(), quiz]);
      return toQuiz(quiz);
    },
    deleteQuiz(token, quizId) {
      const { canEdit } = findQuiz(token, quizId);
      if (!canEdit) throw new Error('Só quem criou o quiz (ou quem gerencia a organização) pode excluí-lo.');
      save(KEYS.quizzes, quizzes().filter((q) => q.id !== quizId));
    },
    startQuizGame(token, quizId) {
      const { quiz, session } = findQuiz(token, quizId);
      const game: StoredGame = { id: crypto.randomUUID(), orgId: quiz.orgId, quizId, title: quiz.title, questions: quiz.questions, phase: 'lobby', index: 0, startsAt: '', endsAt: '', players: {}, answers: {}, createdAt: now(), createdBy: session.user.email, version: 1 };
      save(KEYS.games, [...games(), game]);
      return summaryOf(game);
    },
    pollQuizGame(token, gameId, version) {
      const { game } = findGame(token, gameId);
      const current = versionOf(game);
      return { version: current, game: version === current ? null : gameFor(token, gameId) };
    },
    joinQuizGame(token, gameId) {
      const { game, email, isHost, session } = findGame(token, gameId);
      if (isHost) throw new Error('Quem conduz a partida não joga.');
      if (game.phase === 'podium') throw new Error('Esta partida já terminou.');
      if (!(email in game.players)) saveGame({ ...game, players: { ...game.players, [email]: session.user.name } });
      return gameFor(token, gameId);
    },
    answerQuiz(token, gameId, index, option) {
      const { game, email } = findGame(token, gameId);
      const at = Date.now();
      if (!(email in game.players)) throw new Error('Entre na partida para responder.');
      if (game.phase !== 'question' || game.index !== index) throw new Error('Esta pergunta não está aberta.');
      if (at < Date.parse(game.startsAt) - 500) throw new Error('A pergunta ainda não abriu.');
      if (at > Date.parse(game.endsAt) + 1500) throw new Error('O tempo acabou.');
      const mine = { ...(game.answers[String(index)] ?? {}) };
      if (mine[email]) throw new Error('Você já respondeu esta pergunta.');
      const q = game.questions[index]!;
      mine[email] = [option, Math.min(q.seconds * 1000, Math.max(0, at - Date.parse(game.startsAt)))];
      saveGame({ ...game, answers: { ...game.answers, [String(index)]: mine } });
      return gameFor(token, gameId);
    },
    advanceQuizGame(token, gameId, step) {
      const { game, isHost } = findGame(token, gameId);
      if (!isHost) throw new Error('Só quem conduz a partida pode avançar.');
      const state = stateOf(game);
      if (state.step !== step) return gameFor(token, gameId);
      const open = (index: number) => {
        const start = Date.now() + QUIZ_GET_READY_MS;
        saveGame({ ...game, phase: 'question', index, startsAt: new Date(start).toISOString(), endsAt: new Date(start + game.questions[index]!.seconds * 1000).toISOString() });
      };
      if (game.phase === 'lobby') {
        if (!Object.keys(game.players).length) throw new Error('Ninguém entrou na partida ainda.');
        open(0);
      } else if (game.phase === 'question' && !state.closed) saveGame({ ...game, endsAt: now() });
      else if (game.phase === 'question') {
        if (game.index + 1 < game.questions.length) open(game.index + 1);
        else saveGame({ ...game, phase: 'podium' });
      }
      return gameFor(token, gameId);
    },
    deleteQuizGame(token, gameId) {
      const { isHost, canManage } = findGame(token, gameId);
      if (!isHost && !canManage) throw new Error('Só quem conduz a partida (ou quem gerencia a organização) pode excluí-la.');
      save(KEYS.games, games().filter((g) => g.id !== gameId));
    },
  };
}
