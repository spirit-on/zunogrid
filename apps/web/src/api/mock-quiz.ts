import {
  QUIZ_GET_READY_MS,
  quizPoints,
  type Quiz,
  type QuizGameSummary,
  type QuizPhase,
  type QuizPublic,
  type QuizQuestion,
  type QuizView,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';
import { registerMockLiveKind, writeMockPublic, type MockParticipant, type createLiveMock } from './mock-live';

/** App Quiz no servidor falso do `pnpm dev` (mesmo modelo do servidor: visão pública + a sua). */
const KEYS = { quizzes: 'smarthub.mock.quizzes', games: 'smarthub.mock.quiz-games-v2' };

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
  closed: boolean;
  /** chave → nome e se é convidado. */
  players: Record<string, { n: string; g: boolean }>;
  /** pergunta → chave → [opção, ms]. */
  answers: Record<string, Record<string, [number, number]>>;
  scores: Record<string, number>;
  invite: string;
  liveId: string;
  seq: number;
  createdAt: string;
  createdBy: string;
};

type QuizMock = Pick<
  ServerApi,
  'listQuizzes' | 'getQuiz' | 'saveQuiz' | 'deleteQuiz' | 'startQuizGame' | 'openQuizGame' | 'joinQuizGame' | 'answerQuiz' | 'closeQuizQuestion' | 'advanceQuizGame' | 'deleteQuizGame'
>;

const GAME_NOT_FOUND = 'Partida não encontrada.';

export function createQuizMock(ctx: MockContext, live: ReturnType<typeof createLiveMock>): QuizMock {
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
  const gameById = (id: string) => {
    const game = games().find((g) => g.id === id);
    if (!game) throw new Error(GAME_NOT_FOUND);
    return game;
  };
  function findGame(token: string, id: string) {
    const game = gameById(id);
    const p = live.participant(token, 'quiz', game, GAME_NOT_FOUND);
    return { game, p, isHost: !!p.email && game.createdBy === p.email };
  }

  function publish(g: StoredGame) {
    const q = g.questions[g.index];
    const current = g.answers[String(g.index)] ?? {};
    const pub: QuizPublic = {
      id: g.id,
      title: g.title,
      phase: g.phase,
      hostName: ctx.nameFromEmail(g.createdBy),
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
              closed: g.closed,
              correct: g.closed ? q.correct : null,
              counts: g.closed ? q.options.map((_, i) => Object.values(current).filter(([o]) => o === i).length) : null,
              points: g.closed ? Object.fromEntries(Object.entries(current).map(([k, [o, ms]]) => [k, o === q.correct ? quizPoints(ms, q.seconds) : 0])) : null,
            }
          : null,
      step: g.phase === 'question' ? `q${g.index}:${g.closed ? 'closed' : 'open'}` : g.phase,
      players: Object.fromEntries(Object.entries(g.players).map(([k, p]) => [k, { ...p, s: g.scores[k] ?? 0 }])),
      answered: Object.fromEntries(Object.entries(g.answers).map(([i, a]) => [`q${i}`, Object.fromEntries(Object.keys(a).map((k) => [k, true]))])),
      guests: !!g.invite,
      seq: g.seq,
    };
    writeMockPublic(g.liveId, pub as unknown as Record<string, unknown>);
  }
  function saveGame(game: StoredGame) {
    const next = { ...game, seq: game.seq + 1 };
    save(KEYS.games, games().map((g) => (g.id === game.id ? next : g)));
    publish(next);
    return next;
  }

  registerMockLiveKind('quiz', {
    app: 'quiz',
    sessions: () => games().map((g) => ({ id: g.id, orgId: g.orgId, title: g.title, invite: g.invite, liveId: g.liveId, createdBy: g.createdBy, ended: g.phase === 'podium' })),
    save: (id, patch) => save(KEYS.games, games().map((g) => (g.id === id ? { ...g, ...(patch.invite !== undefined ? { invite: patch.invite } : {}), ...(patch.liveId ? { liveId: patch.liveId } : {}) } : g))),
    publish: (id) => saveGame(gameById(id)),
  });

  function view(id: string, p: MockParticipant): QuizView {
    const g = gameById(id);
    const host = !!p.email && g.createdBy === p.email;
    const myAnswers: Record<string, number> = {};
    if (p.key) for (const [i, a] of Object.entries(g.answers)) if (a[p.key]) myAnswers[i] = a[p.key]![0];
    const raw = localStorage.getItem(`smarthub.mock.live_pub.${g.liveId}`);
    if (!raw) publish(g);
    return {
      liveId: g.liveId,
      pub: JSON.parse(localStorage.getItem(`smarthub.mock.live_pub.${g.liveId}`)!) as QuizPublic,
      me: {
        key: host ? null : p.key,
        name: p.name,
        isHost: host,
        canDelete: host || p.canManage,
        canInvite: host || p.canManage,
        guest: p.guest,
        myAnswers,
        organizationId: p.guest ? '' : g.orgId,
        quizId: p.guest ? '' : g.quizId,
      },
      serverNow: now(),
    };
  }

  function close(g: StoredGame) {
    const q = g.questions[g.index]!;
    const scores = { ...g.scores };
    for (const [k, [o, ms]] of Object.entries(g.answers[String(g.index)] ?? {})) if (o === q.correct) scores[k] = (scores[k] ?? 0) + quizPoints(ms, q.seconds);
    return saveGame({ ...g, closed: true, scores });
  }
  const summaryOf = (g: StoredGame): QuizGameSummary => ({ id: g.id, title: g.title, phase: g.phase, playerCount: Object.keys(g.players).length, hostName: ctx.nameFromEmail(g.createdBy), createdAt: g.createdAt });
  const toQuiz = (q: StoredQuiz): Quiz => ({ id: q.id, organizationId: q.orgId, title: q.title, questions: q.questions, createdByName: ctx.nameFromEmail(q.createdBy), createdAt: q.createdAt, updatedAt: q.updatedAt });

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
      const game: StoredGame = {
        id: crypto.randomUUID(),
        orgId: quiz.orgId,
        quizId,
        title: quiz.title,
        questions: quiz.questions,
        phase: 'lobby',
        index: 0,
        startsAt: '',
        endsAt: '',
        closed: false,
        players: {},
        answers: {},
        scores: {},
        invite: '',
        liveId: crypto.randomUUID(),
        seq: 1,
        createdAt: now(),
        createdBy: session.user.email,
      };
      save(KEYS.games, [...games(), game]);
      publish(game);
      return summaryOf(game);
    },
    openQuizGame(token, gameId) {
      const { p } = findGame(token, gameId);
      return view(gameId, p);
    },
    joinQuizGame(token, gameId) {
      const { game, p, isHost } = findGame(token, gameId);
      if (!p.key) throw new Error('Entre com um apelido para participar.');
      if (isHost) throw new Error('Quem conduz a partida não joga.');
      if (game.phase === 'podium') throw new Error('Esta partida já terminou.');
      if (!game.players[p.key]) {
        let name = p.name;
        const taken = new Set(Object.values(game.players).map((x) => x.n.toLowerCase()));
        for (let n = 2; p.guest && taken.has(name.toLowerCase()); n++) name = `${p.name} ${n}`;
        saveGame({ ...game, players: { ...game.players, [p.key]: { n: name, g: p.guest } } });
      }
      return view(gameId, p);
    },
    answerQuiz(token, gameId, index, option) {
      const { game, p } = findGame(token, gameId);
      const at = Date.now();
      if (!p.key || !game.players[p.key]) throw new Error('Entre na partida para responder.');
      if (game.phase !== 'question' || game.index !== index || game.closed) throw new Error('Esta pergunta não está aberta.');
      if (at < Date.parse(game.startsAt) - 500) throw new Error('A pergunta ainda não abriu.');
      if (at > Date.parse(game.endsAt) + 1500) throw new Error('O tempo acabou.');
      const mine = { ...(game.answers[String(index)] ?? {}) };
      if (mine[p.key]) throw new Error('Você já respondeu esta pergunta.');
      const q = game.questions[index]!;
      mine[p.key] = [option, Math.min(q.seconds * 1000, Math.max(0, at - Date.parse(game.startsAt)))];
      const saved = saveGame({ ...game, answers: { ...game.answers, [String(index)]: mine } });
      if (Object.keys(mine).length >= Object.keys(saved.players).length) close(saved);
      return view(gameId, p);
    },
    closeQuizQuestion(token, gameId, step) {
      const { game, p } = findGame(token, gameId);
      const current = game.phase === 'question' ? `q${game.index}:${game.closed ? 'closed' : 'open'}` : game.phase;
      if (current === step && game.phase === 'question' && !game.closed && Date.now() >= Date.parse(game.endsAt) + 1500) close(game);
      return view(gameId, p);
    },
    advanceQuizGame(token, gameId, step) {
      const { game, p, isHost } = findGame(token, gameId);
      if (!isHost) throw new Error('Só quem conduz a partida pode avançar.');
      const current = game.phase === 'question' ? `q${game.index}:${game.closed ? 'closed' : 'open'}` : game.phase;
      if (current !== step) return view(gameId, p);
      const open = (index: number) => {
        const start = Date.now() + QUIZ_GET_READY_MS;
        saveGame({ ...game, phase: 'question', index, closed: false, startsAt: new Date(start).toISOString(), endsAt: new Date(start + game.questions[index]!.seconds * 1000).toISOString() });
      };
      if (game.phase === 'lobby') {
        if (!Object.keys(game.players).length) throw new Error('Ninguém entrou na partida ainda.');
        open(0);
      } else if (game.phase === 'question' && !game.closed) close({ ...game, endsAt: now() });
      else if (game.phase === 'question') {
        if (game.index + 1 < game.questions.length) open(game.index + 1);
        else saveGame({ ...game, phase: 'podium' });
      }
      return view(gameId, p);
    },
    deleteQuizGame(token, gameId) {
      const { game, isHost, p } = findGame(token, gameId);
      if (!isHost && !p.canManage) throw new Error('Só quem conduz a partida (ou quem gerencia a organização) pode excluí-la.');
      save(KEYS.games, games().filter((g) => g.id !== gameId));
      writeMockPublic(game.liveId, { gone: true });
    },
  };
}
