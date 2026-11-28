import {
  QUIZ_GET_READY_MS,
  QUIZ_LIMITS,
  quizPoints,
  type AuthSession,
  type Quiz,
  type QuizGame,
  type QuizGameSummary,
  type QuizInput,
  type QuizList,
  type QuizLiveQuestion,
  type QuizPhase,
  type QuizPlayer,
  type QuizPoll,
  type QuizQuestion,
  type QuizSummary,
} from '@smarthub/shared';
import { quizGames, quizzes, userNames, type QuizGameRow, type QuizRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { liveChannel } from '../lib/live';
import { withScriptLock } from '../lib/lock';
import { requireOrgApp, type OrgAccess } from '../orgs/access';

const QUIZ_NOT_FOUND = 'Quiz não encontrado.';
const GAME_NOT_FOUND = 'Partida não encontrada.';
/** Resposta que chega um pouco depois do fim (atraso da rede) ainda vale. */
const LATE_GRACE_MS = 1500;
const RECENT_GAMES = 20;
const now = () => new Date().toISOString();
const live = liveChannel('quiz');

type Access = OrgAccess & { email: string };
type Answers = Record<string, Record<string, [number, number]>>;

const PHASE_TO_SHEET: Record<QuizPhase, string> = { lobby: 'SALA', question: 'PERGUNTA', podium: 'PODIO' };
const phaseOf = (value: string): QuizPhase =>
  (Object.entries(PHASE_TO_SHEET).find(([, sheet]) => sheet === value)?.[0] as QuizPhase | undefined) ?? 'lobby';

function parseJson<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function access(session: AuthSession, orgId: string): Promise<Access> {
  return { ...await requireOrgApp(session, orgId, 'quiz'), email: session.user.email.toLowerCase() };
}

const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

/** Troca "não é sua" por "não existe" (não revela o que há em outras orgs). */
async function guarded<T>(fn: () => Promise<T>, message: string): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof PublicError && /não encontrada/.test(error.message)) throw new PublicError(message);
    throw error;
  }
}

/* ------------------------------------------------------------ Quizzes */

const canEdit = (row: QuizRow, who: Access) => who.canManage || row.data.criado_por.toLowerCase() === who.email;
const questionsOf = (json: string) => parseJson<QuizQuestion[]>(json, []);

async function requireQuiz(session: AuthSession, id: string): Promise<{ row: QuizRow; who: Access }> {
  const row = await quizzes.byId(id);
  if (!row) throw new PublicError(QUIZ_NOT_FOUND);
  return { row, who: await guarded(() => access(session, row.data.org_id), QUIZ_NOT_FOUND) };
}

function quizOf(row: QuizRow, names: Map<string, string>): Quiz {
  return {
    id: row.data.id,
    organizationId: row.data.org_id,
    title: row.data.titulo,
    questions: questionsOf(row.data.perguntas),
    createdByName: nameOf(names, row.data.criado_por),
    createdAt: row.data.criado_em,
    updatedAt: row.data.atualizado_em,
  };
}

export async function listQuizzes(session: AuthSession, orgId: string): Promise<QuizList> {
  const who = await access(session, orgId);
  const names = await userNames();
  const list = (await quizzes.list(orgId))
    .sort((a, b) => b.data.atualizado_em.localeCompare(a.data.atualizado_em))
    .map(
      (row): QuizSummary => ({
        id: row.data.id,
        title: row.data.titulo,
        questionCount: questionsOf(row.data.perguntas).length,
        createdByName: nameOf(names, row.data.criado_por),
        canEdit: canEdit(row, who),
        updatedAt: row.data.atualizado_em,
      }),
    );
  const games = (await quizGames.list(orgId))
    .sort((a, b) => Number(phaseOf(a.data.fase) === 'podium') - Number(phaseOf(b.data.fase) === 'podium') || b.data.criado_em.localeCompare(a.data.criado_em))
    .slice(0, RECENT_GAMES)
    .map((row) => gameSummaryOf(row, names));
  return { quizzes: list, games };
}

export async function getQuiz(session: AuthSession, id: string): Promise<Quiz> {
  const { row, who } = await requireQuiz(session, id);
  if (!canEdit(row, who)) throw new PublicError('Só quem criou o quiz (ou quem gerencia a organização) pode ver as respostas e editar.');
  return quizOf(row, await userNames());
}

export async function saveQuiz(session: AuthSession, orgId: string, id: string | null, input: QuizInput): Promise<Quiz> {
  if (id) {
    const { row, who } = await requireQuiz(session, id);
    if (row.data.org_id !== orgId) throw new PublicError(QUIZ_NOT_FOUND);
    if (!canEdit(row, who)) throw new PublicError('Só quem criou o quiz (ou quem gerencia a organização) pode editar.');
    await withScriptLock(async () => await quizzes.update((await quizzes.byId(id)) ?? row, { titulo: input.title, perguntas: JSON.stringify(input.questions), atualizado_em: now() }));
    return quizOf((await quizzes.byId(id))!, await userNames());
  }
  await access(session, orgId);
  const newId = uuid();
  await withScriptLock(async () =>
    await quizzes.insert({ id: newId, org_id: orgId, titulo: input.title, perguntas: JSON.stringify(input.questions), criado_em: now(), criado_por: session.user.email, atualizado_em: now() }),
  );
  return quizOf((await quizzes.byId(newId))!, await userNames());
}

export async function deleteQuiz(session: AuthSession, id: string): Promise<void> {
  const { row, who } = await requireQuiz(session, id);
  if (!canEdit(row, who)) throw new PublicError('Só quem criou o quiz (ou quem gerencia a organização) pode excluí-lo.');
  // As partidas guardam cópia das perguntas: continuam valendo.
  await withScriptLock(async () => {
    const again = await quizzes.byId(id);
    if (again) (await quizzes.remove([again]));
  });
}

/* ----------------------------------------------------------- Partidas */

const isHost = (row: QuizGameRow, who: Access) => row.data.criado_por.toLowerCase() === who.email;
const playersOf = (row: QuizGameRow) => parseJson<Record<string, string>>(row.data.jogadores, {});
const answersOf = (row: QuizGameRow) => parseJson<Answers>(row.data.respostas, {});

async function requireGame(session: AuthSession, id: string): Promise<{ row: QuizGameRow; who: Access }> {
  const row = await quizGames.byId(id);
  if (!row) throw new PublicError(GAME_NOT_FOUND);
  return { row, who: await guarded(() => access(session, row.data.org_id), GAME_NOT_FOUND) };
}

function gameSummaryOf(row: QuizGameRow, names: Map<string, string>): QuizGameSummary {
  return {
    id: row.data.id,
    title: row.data.titulo,
    phase: phaseOf(row.data.fase),
    playerCount: Object.keys(playersOf(row)).length,
    hostName: nameOf(names, row.data.criado_por),
    createdAt: row.data.criado_em,
  };
}

/** Estado da pergunta atual, derivado do relógio (fecha sozinha no fim do tempo ou quando todos respondem). */
function stateOf(row: QuizGameRow, at = Date.now()) {
  const phase = phaseOf(row.data.fase);
  const questions = questionsOf(row.data.perguntas);
  const index = Number(row.data.pergunta) || 0;
  const players = playersOf(row);
  const answers = answersOf(row);
  const current = answers[String(index)] ?? {};
  const playerCount = Object.keys(players).length;
  const answered = Object.keys(current).length;
  const closed = phase === 'question' && (at >= Date.parse(row.data.fim) || (playerCount > 0 && answered >= playerCount));
  const step = phase === 'question' ? `q${index}:${closed ? 'closed' : 'open'}` : phase;
  return { phase, questions, index, players, answers, closed, step };
}

/** A versão muda também quando a pergunta fecha pelo relógio (sem ninguém gravar nada). */
const versionOf = async (row: QuizGameRow) => await live.version(row.data.id, row.data.org_id) + (stateOf(row).closed ? ':c' : '');

async function gameFor(row: QuizGameRow, who: Access): Promise<QuizGame> {
  const at = Date.now();
  const { phase, questions, index, players, answers, closed, step } = stateOf(row, at);
  const names = await userNames();

  // Pontos só das perguntas já fechadas (a aberta não entra: o ranking entregaria quem acertou).
  const lastScored = phase === 'podium' ? questions.length - 1 : phase === 'question' ? (closed ? index : index - 1) : -1;
  const scores = new Map<string, number>(Object.keys(players).map((email) => [email, 0]));
  const pointsAt = (i: number, email: string) => {
    const answer = answers[String(i)]?.[email];
    const q = questions[i];
    return answer && q && answer[0] === q.correct ? quizPoints(answer[1], q.seconds) : 0;
  };
  for (let i = 0; i <= lastScored; i++) for (const email of scores.keys()) scores.set(email, scores.get(email)! + pointsAt(i, email));
  const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1] || (players[a[0]] ?? '').localeCompare(players[b[0]] ?? '', 'pt-BR'));
  const ranking: QuizPlayer[] = sorted.map(([email, score]) => ({
    email,
    name: players[email] || nameOf(names, email),
    score,
    rank: sorted.findIndex(([, s]) => s === score) + 1,
  }));

  let question: QuizLiveQuestion | null = null;
  const q = questions[index];
  if (phase === 'question' && q) {
    const current = answers[String(index)] ?? {};
    const mine = current[who.email];
    const counts = q.options.map(() => 0);
    for (const [option] of Object.values(current)) if (counts[option] !== undefined) counts[option]++;
    question = {
      index,
      text: q.text,
      options: q.options,
      seconds: q.seconds,
      startsAt: row.data.inicio,
      endsAt: row.data.fim,
      closed,
      answeredCount: Object.keys(current).length,
      myAnswer: mine ? mine[0] : null,
      correct: closed ? q.correct : null,
      counts: closed ? counts : null,
      myPoints: closed && who.email in players ? pointsAt(index, who.email) : null,
    };
  }

  return {
    id: row.data.id,
    organizationId: row.data.org_id,
    quizId: row.data.quiz_id,
    title: row.data.titulo,
    phase,
    hostName: nameOf(names, row.data.criado_por),
    isHost: isHost(row, who),
    canDelete: isHost(row, who) || who.canManage,
    joined: who.email in players,
    players: ranking,
    questionCount: questions.length,
    question,
    step,
    serverNow: new Date(at).toISOString(),
    createdAt: row.data.criado_em,
    version: await versionOf(row),
  };
}

/** Grava sob lock (relendo a partida), troca a versão e devolve a partida. */
async function mutate(id: string, who: Access, fn: (fresh: QuizGameRow) => Promise<unknown> | unknown): Promise<QuizGame> {
  let orgId = '';
  await withScriptLock(async () => {
    const fresh = await quizGames.byId(id);
    if (!fresh) throw new PublicError(GAME_NOT_FOUND);
    orgId = fresh.data.org_id;
    await fn(fresh);
  }, `quiz.${id}`);
  await live.bump(id, orgId);
  return await gameFor((await quizGames.byId(id))!, who);
}

export async function startQuizGame(session: AuthSession, quizId: string): Promise<QuizGameSummary> {
  const { row } = await requireQuiz(session, quizId);
  const questions = questionsOf(row.data.perguntas);
  if (!questions.length) throw new PublicError('Este quiz ainda não tem perguntas.');
  const id = uuid();
  await withScriptLock(async () =>
    await quizGames.insert({
      id,
      org_id: row.data.org_id,
      quiz_id: quizId,
      titulo: row.data.titulo,
      perguntas: row.data.perguntas,
      fase: PHASE_TO_SHEET.lobby,
      pergunta: '0',
      inicio: '',
      fim: '',
      jogadores: '{}',
      respostas: '{}',
      criado_em: now(),
      criado_por: session.user.email,
      atualizado_em: now(),
    }),
  );
  return gameSummaryOf((await quizGames.byId(id))!, await userNames());
}

export async function pollQuizGame(session: AuthSession, id: string, version: string | null): Promise<QuizPoll> {
  const { row, who } = await requireGame(session, id);
  const current = await versionOf(row);
  return { version: current, game: version === current ? null : await gameFor(row, who) };
}

export async function joinQuizGame(session: AuthSession, id: string): Promise<QuizGame> {
  const { row, who } = await requireGame(session, id);
  if (isHost(row, who)) throw new PublicError('Quem conduz a partida não joga.');
  if (phaseOf(row.data.fase) === 'podium') throw new PublicError('Esta partida já terminou.');
  return await mutate(id, who, async (fresh) => {
    const players = playersOf(fresh);
    if (who.email in players) return;
    if (Object.keys(players).length >= QUIZ_LIMITS.players) throw new PublicError(`A partida já tem ${QUIZ_LIMITS.players} pessoas.`);
    players[who.email] = session.user.name || who.email.split('@')[0]!;
    await quizGames.update(fresh, { jogadores: JSON.stringify(players), atualizado_em: now() });
  });
}

export async function answerQuiz(session: AuthSession, id: string, index: number, option: number): Promise<QuizGame> {
  const { who } = await requireGame(session, id);
  const at = Date.now();
  return await mutate(id, who, async (fresh) => {
    const { phase, questions, index: current, players, answers } = stateOf(fresh, at);
    if (!(who.email in players)) throw new PublicError('Entre na partida para responder.');
    if (phase !== 'question' || current !== index) throw new PublicError('Esta pergunta não está aberta.');
    const q = questions[index]!;
    if (!Number.isInteger(option) || option < 0 || option >= q.options.length) throw new PublicError('Alternativa inválida.');
    const start = Date.parse(fresh.data.inicio);
    if (at < start - 500) throw new PublicError('A pergunta ainda não abriu.');
    if (at > Date.parse(fresh.data.fim) + LATE_GRACE_MS) throw new PublicError('O tempo acabou.');
    const mine = answers[String(index)] ?? {};
    if (mine[who.email]) throw new PublicError('Você já respondeu esta pergunta.');
    mine[who.email] = [option, Math.min(q.seconds * 1000, Math.max(0, at - start))];
    answers[String(index)] = mine;
    await quizGames.update(fresh, { respostas: JSON.stringify(answers), atualizado_em: now() });
  });
}

export async function advanceQuizGame(session: AuthSession, id: string, step: string): Promise<QuizGame> {
  const { row, who } = await requireGame(session, id);
  if (!isHost(row, who)) throw new PublicError('Só quem conduz a partida pode avançar.');
  return await mutate(id, who, async (fresh) => {
    const state = stateOf(fresh);
    if (state.step !== step) return; // já avançou (clique duplo ou outra aba)
    const open = async (index: number) => {
      const start = Date.now() + QUIZ_GET_READY_MS;
      const q = state.questions[index]!;
      await quizGames.update(fresh, {
        fase: PHASE_TO_SHEET.question,
        pergunta: String(index),
        inicio: new Date(start).toISOString(),
        fim: new Date(start + q.seconds * 1000).toISOString(),
        atualizado_em: now(),
      });
    };
    if (state.phase === 'lobby') {
      if (!Object.keys(state.players).length) throw new PublicError('Ninguém entrou na partida ainda.');
      await open(0);
    } else if (state.phase === 'question' && !state.closed) {
      await quizGames.update(fresh, { fim: now(), atualizado_em: now() });
    } else if (state.phase === 'question') {
      if (state.index + 1 < state.questions.length) await open(state.index + 1);
      else (await quizGames.update(fresh, { fase: PHASE_TO_SHEET.podium, atualizado_em: now() }));
    }
  });
}

export async function deleteQuizGame(session: AuthSession, id: string): Promise<void> {
  const { row, who } = await requireGame(session, id);
  if (!isHost(row, who) && !who.canManage) throw new PublicError('Só quem conduz a partida (ou quem gerencia a organização) pode excluí-la.');
  await withScriptLock(async () => {
    const again = await quizGames.byId(id);
    if (again) (await quizGames.remove([again]));
  });
  await live.bump(id, row.data.org_id);
}
