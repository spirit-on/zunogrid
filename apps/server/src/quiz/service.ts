import {
  QUIZ_GET_READY_MS,
  QUIZ_LIMITS,
  quizPoints,
  type AuthSession,
  type Quiz,
  type QuizGameSummary,
  type QuizInput,
  type QuizList,
  type QuizMe,
  type QuizPhase,
  type QuizPublic,
  type QuizPublicQuestion,
  type QuizQuestion,
  type QuizSummary,
  type QuizView,
} from '@smarthub/shared';
import { findUserByEmail, quizAnswers, quizGames, quizPlayers, quizzes, userNames, type QuizGameRow, type QuizRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { participantOf, requireKey, type LiveCaller, type Participant } from '../live/participants';
import { registerLiveKind, type LiveSession } from '../live/share';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';
import { platform } from '../platform/context';

const QUIZ_NOT_FOUND = 'Quiz não encontrado.';
const GAME_NOT_FOUND = 'Partida não encontrada.';
/** Resposta que chega um pouco depois do fim (atraso da rede) ainda vale. */
const LATE_GRACE_MS = 1500;
const RECENT_GAMES = 20;
const now = () => new Date().toISOString();

type Access = AppAccess & { email: string };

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

/** Administrador do app, ou quem criou (sendo pelo menos Editor). */
const canEdit = (row: QuizRow, who: Access) => who.appRole === 'ADMIN' || (who.appRole === 'EDITOR' && row.data.criado_por.toLowerCase() === who.email);

/** Recusa de quem não pode editar: Leitor ouve "sem permissão"; Editor, quem pode. */
function requireEdit(row: QuizRow, who: Access, what: string): void {
  requireAppRole(who, 'EDITOR');
  if (!canEdit(row, who)) throw new PublicError(`Só quem criou o quiz (ou administradores deste app) pode ${what}.`);
}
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
  const recent = (await quizGames.list(orgId))
    .sort((a, b) => Number(phaseOf(a.data.fase) === 'podium') - Number(phaseOf(b.data.fase) === 'podium') || b.data.criado_em.localeCompare(a.data.criado_em))
    .slice(0, RECENT_GAMES);
  const games = await Promise.all(recent.map((row) => gameSummaryOf(row, names)));
  return { quizzes: list, games };
}

export async function getQuiz(session: AuthSession, id: string): Promise<Quiz> {
  const { row, who } = await requireQuiz(session, id);
  requireEdit(row, who, 'ver as respostas e editar');
  return quizOf(row, await userNames());
}

export async function saveQuiz(session: AuthSession, orgId: string, id: string | null, input: QuizInput): Promise<Quiz> {
  if (id) {
    const { row, who } = await requireQuiz(session, id);
    if (row.data.org_id !== orgId) throw new PublicError(QUIZ_NOT_FOUND);
    requireEdit(row, who, 'editar');
    await withScriptLock(async () => await quizzes.update((await quizzes.byId(id)) ?? row, { titulo: input.title, perguntas: JSON.stringify(input.questions), atualizado_em: now() }));
    return quizOf((await quizzes.byId(id))!, await userNames());
  }
  requireAppRole(await access(session, orgId), 'EDITOR');
  const newId = uuid();
  await withScriptLock(async () =>
    await quizzes.insert({ id: newId, org_id: orgId, titulo: input.title, perguntas: JSON.stringify(input.questions), criado_em: now(), criado_por: session.user.email, atualizado_em: now() }),
  );
  return quizOf((await quizzes.byId(newId))!, await userNames());
}

export async function deleteQuiz(session: AuthSession, id: string): Promise<void> {
  const { row, who } = await requireQuiz(session, id);
  requireEdit(row, who, 'excluí-lo');
  // As partidas guardam cópia das perguntas: continuam valendo.
  await withScriptLock(async () => {
    const again = await quizzes.byId(id);
    if (again) (await quizzes.remove([again]));
  });
}

/* ----------------------------------------------------------- Partidas */

/*
 * Ao vivo (ver shared/live.ts): a visão pública vai para `live_pub/{live_id}` e as telas a escutam. Entrar e
 * responder não usam trava (documento por jogador e por resposta, criados só se não existirem) e só mesclam um campo
 * na visão pública; abrir/fechar pergunta e o pódio regravam a visão sob a trava da partida.
 */

/** Conduz: quem começou a partida, sendo pelo menos Editor do Quiz (rebaixado a Leitor, perde a condução). */
const isHost = (row: QuizGameRow, p: Participant) => !!p.email && !!p.appRole && p.appRole !== 'VIEWER' && row.data.criado_por.toLowerCase() === p.email;
const scoresOf = (row: QuizGameRow) => parseJson<Record<string, number>>(row.data.placar, {});
const playerId = (gameId: string, key: string) => `${gameId}_${key}`;
const answerId = (gameId: string, index: number, key: string) => `${gameId}_${index}_${key}`;
const resourceOf = (row: QuizGameRow) => ({ id: row.data.id, orgId: row.data.org_id, invite: row.data.convite });

async function hostNameOf(row: QuizGameRow) {
  const user = await findUserByEmail(row.data.criado_por);
  return user?.data.nome || row.data.criado_por.split('@')[0] || '';
}

async function gameSummaryOf(row: QuizGameRow, names: Map<string, string>): Promise<QuizGameSummary> {
  return {
    id: row.data.id,
    title: row.data.titulo,
    phase: phaseOf(row.data.fase),
    playerCount: await quizPlayers.countWhere(row.data.org_id, { partida_id: row.data.id }),
    hostName: nameOf(names, row.data.criado_por),
    createdAt: row.data.criado_em,
  };
}

/** Estado da pergunta atual. Fechada = o servidor já fechou (e publicou a certa); o relógio só decide se ainda aceita. */
function stateOf(row: QuizGameRow) {
  const phase = phaseOf(row.data.fase);
  const questions = questionsOf(row.data.perguntas);
  const index = Number(row.data.pergunta) || 0;
  const closed = phase === 'question' && row.data.fechada === 'SIM';
  const step = phase === 'question' ? `q${index}:${closed ? 'closed' : 'open'}` : phase;
  return { phase, questions, index, closed, step };
}

async function requireGameRow(id: string): Promise<QuizGameRow> {
  const row = await quizGames.byId(id);
  if (!row) throw new PublicError(GAME_NOT_FOUND);
  return row;
}

async function requireGame(caller: LiveCaller, id: string): Promise<{ row: QuizGameRow; p: Participant }> {
  const row = await requireGameRow(id);
  return { row, p: await participantOf(caller, 'quiz', 'quiz', resourceOf(row), GAME_NOT_FOUND) };
}

/** Regrava a visão pública inteira (sob a trava da partida). */
async function publish(row: QuizGameRow): Promise<void> {
  const { phase, questions, index, closed, step } = stateOf(row);
  const scores = scoresOf(row);
  const players = await quizPlayers.listWhere(row.data.org_id, { partida_id: row.data.id });
  let question: QuizPublicQuestion | null = null;
  const q = questions[index];
  if (phase === 'question' && q) {
    let counts: number[] | null = null;
    let points: Record<string, number> | null = null;
    if (closed) {
      counts = q.options.map(() => 0);
      points = {};
      for (const a of await quizAnswers.listWhere(row.data.org_id, { partida_id: row.data.id, pergunta: String(index) })) {
        const option = Number(a.data.opcao);
        if (counts[option] !== undefined) counts[option]++;
        points[a.data.chave] = option === q.correct ? quizPoints(Number(a.data.ms) || 0, q.seconds) : 0;
      }
    }
    question = {
      index,
      text: q.text,
      options: q.options,
      seconds: q.seconds,
      startsAt: row.data.inicio,
      endsAt: row.data.fim,
      closed,
      correct: closed ? q.correct : null,
      counts,
      points,
    };
  }
  const seq = Math.max(Date.now(), (Number(row.data.seq) || 0) + 1);
  await quizGames.update(row, { seq: String(seq) });
  const pub: QuizPublic = {
    id: row.data.id,
    title: row.data.titulo,
    phase,
    hostName: await hostNameOf(row),
    questionCount: questions.length,
    question,
    step,
    players: Object.fromEntries(players.map((pl) => [pl.data.chave, { n: pl.data.nome, g: pl.data.convidado === 'SIM', s: scores[pl.data.chave] ?? 0 }])),
    answered: {},
    guests: !!row.data.convite,
    seq,
  };
  await platform().store.mergePublic(row.data.live_id, pub as unknown as Record<string, unknown>);
}

/** Partida antiga (de antes do documento público) ganha um na primeira abertura. */
async function ensureLive(row: QuizGameRow): Promise<QuizGameRow> {
  if (row.data.live_id) return row;
  await withScriptLock(async () => {
    const fresh = await requireGameRow(row.data.id);
    if (fresh.data.live_id) return;
    await quizGames.update(fresh, { live_id: uuid() });
    await publish(fresh);
  }, `quiz.${row.data.id}`);
  return requireGameRow(row.data.id);
}

async function viewFor(row: QuizGameRow, p: Participant): Promise<QuizView> {
  const fresh = await ensureLive(row);
  let pub = (await platform().store.getPublic(fresh.data.live_id)) as unknown as QuizPublic | null;
  if (!pub) {
    await withScriptLock(async () => await publish(await requireGameRow(row.data.id)), `quiz.${row.data.id}`);
    pub = (await platform().store.getPublic(fresh.data.live_id)) as unknown as QuizPublic;
  }
  const myAnswers: Record<string, number> = {};
  if (p.key) {
    for (const a of await quizAnswers.listWhere(row.data.org_id, { partida_id: row.data.id, chave: p.key })) myAnswers[a.data.pergunta] = Number(a.data.opcao);
  }
  const host = isHost(fresh, p);
  const me: QuizMe = {
    key: host ? null : p.key,
    name: p.name,
    isHost: host,
    canDelete: host || p.appRole === 'ADMIN',
    canInvite: host || p.appRole === 'ADMIN',
    guest: p.guest,
    myAnswers,
    organizationId: p.guest ? '' : row.data.org_id,
    quizId: p.guest ? '' : row.data.quiz_id,
  };
  return { liveId: fresh.data.live_id, pub, me, serverNow: new Date().toISOString() };
}

/** Grava sob a trava da partida (relendo) e regrava a visão pública. */
async function mutate(id: string, fn: (fresh: QuizGameRow) => Promise<boolean | void>): Promise<void> {
  await withScriptLock(async () => {
    const fresh = await ensureLive(await requireGameRow(id));
    if ((await fn(fresh)) === false) return;
    await publish((await quizGames.byId(id)) ?? fresh);
  }, `quiz.${id}`);
}

registerLiveKind('quiz', {
  app: 'quiz',
  notFound: GAME_NOT_FOUND,
  async load(id) {
    const row = await quizGames.byId(id);
    return row ? sessionOf(await ensureLive(row)) : null;
  },
  async byInvite(invite) {
    const row = await quizGames.findBy('convite', invite);
    return row && phaseOf(row.data.fase) !== 'podium' ? sessionOf(row) : null;
  },
  async save(id, patch) {
    const row = await requireGameRow(id);
    await quizGames.update(row, { ...(patch.invite !== undefined ? { convite: patch.invite } : {}), ...(patch.liveId ? { live_id: patch.liveId } : {}) });
  },
  async publish(id) {
    await publish(await requireGameRow(id));
  },
});

function sessionOf(row: QuizGameRow): LiveSession {
  return { id: row.data.id, orgId: row.data.org_id, invite: row.data.convite, title: row.data.titulo, liveId: row.data.live_id, createdBy: row.data.criado_por };
}

export async function startQuizGame(session: AuthSession, quizId: string): Promise<QuizGameSummary> {
  const { row, who } = await requireQuiz(session, quizId);
  requireAppRole(who, 'EDITOR');
  const questions = questionsOf(row.data.perguntas);
  if (!questions.length) throw new PublicError('Este quiz ainda não tem perguntas.');
  const id = uuid();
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
    fechada: '',
    placar: '{}',
    convite: '',
    live_id: uuid(),
    seq: '0',
    jogadores: '',
    respostas: '',
    criado_em: now(),
    criado_por: session.user.email,
    atualizado_em: now(),
  });
  const created = (await quizGames.byId(id))!;
  await withScriptLock(async () => await publish(created), `quiz.${id}`);
  return gameSummaryOf(created, await userNames());
}

export async function openQuizGame(caller: LiveCaller, id: string): Promise<QuizView> {
  const { row, p } = await requireGame(caller, id);
  return viewFor(row, p);
}

export async function joinQuizGame(caller: LiveCaller, id: string): Promise<QuizView> {
  const { row, p } = await requireGame(caller, id);
  const key = requireKey(p);
  if (isHost(row, p)) throw new PublicError('Quem conduz a partida não joga.');
  // Rebaixado no meio da partida: já viu as respostas, então continua sem jogar.
  if (p.email && row.data.criado_por.toLowerCase() === p.email) throw new PublicError('Quem começou a partida não joga.');
  if (phaseOf(row.data.fase) === 'podium') throw new PublicError('Esta partida já terminou.');
  if (!(await quizPlayers.byId(playerId(id, key)))) {
    if ((await quizPlayers.countWhere(row.data.org_id, { partida_id: id })) >= QUIZ_LIMITS.players) throw new PublicError(`A partida já tem ${QUIZ_LIMITS.players} pessoas.`);
    // Apelido repetido ganha um número (membros mantêm o nome do cadastro).
    let name = p.name;
    if (p.guest) {
      const taken = new Set((await quizPlayers.listWhere(row.data.org_id, { partida_id: id })).map((pl) => pl.data.nome.toLowerCase()));
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${p.name} ${n}`;
    }
    const created = await quizPlayers.create({ id: playerId(id, key), org_id: row.data.org_id, partida_id: id, chave: key, nome: name, convidado: p.guest ? 'SIM' : '', entrou_em: now() });
    if (created) await platform().store.mergePublic(row.data.live_id, { players: { [key]: { n: name, g: p.guest, s: scoresOf(row)[key] ?? 0 } } });
  }
  return viewFor(row, p);
}

export async function answerQuiz(caller: LiveCaller, id: string, index: number, option: number): Promise<QuizView> {
  const at = Date.now();
  const { row, p } = await requireGame(caller, id);
  const key = requireKey(p);
  if (!(await quizPlayers.byId(playerId(id, key)))) throw new PublicError('Entre na partida para responder.');
  const { phase, questions, index: current, closed } = stateOf(row);
  if (phase !== 'question' || current !== index || closed) throw new PublicError('Esta pergunta não está aberta.');
  const q = questions[index]!;
  if (!Number.isInteger(option) || option < 0 || option >= q.options.length) throw new PublicError('Alternativa inválida.');
  const start = Date.parse(row.data.inicio);
  if (at < start - 500) throw new PublicError('A pergunta ainda não abriu.');
  if (at > Date.parse(row.data.fim) + LATE_GRACE_MS) throw new PublicError('O tempo acabou.');
  const ms = Math.min(q.seconds * 1000, Math.max(0, at - start));
  const created = await quizAnswers.create({ id: answerId(id, index, key), org_id: row.data.org_id, partida_id: id, pergunta: String(index), chave: key, opcao: String(option), ms: String(ms), criado_em: now() });
  if (!created) throw new PublicError('Você já respondeu esta pergunta.');
  await platform().store.mergePublic(row.data.live_id, { answered: { [`q${index}`]: { [key]: true } } });
  // Todos responderam: fecha na hora (sem esperar o tempo).
  const [answered, players] = await Promise.all([
    quizAnswers.countWhere(row.data.org_id, { partida_id: id, pergunta: String(index) }),
    quizPlayers.countWhere(row.data.org_id, { partida_id: id }),
  ]);
  if (answered >= players) await closeQuestion(id, `q${index}:open`, true);
  return viewFor((await quizGames.byId(id)) ?? row, p);
}

/** Fecha a pergunta aberta (se ainda for `step`): soma os pontos dela no placar e publica a certa. */
async function closeQuestion(id: string, step: string, force: boolean): Promise<void> {
  await mutate(id, async (fresh) => {
    const state = stateOf(fresh);
    if (state.step !== step) return false;
    // Pelo relógio: só depois do fim + a tolerância de quem respondeu no último instante.
    if (!force && Date.now() < Date.parse(fresh.data.fim) + LATE_GRACE_MS) return false;
    const q = state.questions[state.index]!;
    const scores = scoresOf(fresh);
    for (const a of await quizAnswers.listWhere(fresh.data.org_id, { partida_id: id, pergunta: String(state.index) })) {
      if (Number(a.data.opcao) === q.correct) scores[a.data.chave] = (scores[a.data.chave] ?? 0) + quizPoints(Number(a.data.ms) || 0, q.seconds);
    }
    await quizGames.update(fresh, { fechada: 'SIM', placar: JSON.stringify(scores), atualizado_em: now() });
  });
}

export async function closeQuizQuestion(caller: LiveCaller, id: string, step: string): Promise<QuizView> {
  const { row, p } = await requireGame(caller, id);
  await closeQuestion(id, step, false);
  return viewFor((await quizGames.byId(id)) ?? row, p);
}

export async function advanceQuizGame(caller: LiveCaller, id: string, step: string): Promise<QuizView> {
  const { row, p } = await requireGame(caller, id);
  if (!isHost(row, p)) throw new PublicError('Só quem conduz a partida pode avançar.');
  const state = stateOf(row);
  if (state.step === step && state.phase === 'question' && !state.closed) {
    // Encerrar o tempo: fecha já (quem conduz manda).
    await withScriptLock(async () => {
      const fresh = await requireGameRow(id);
      if (stateOf(fresh).step === step) await quizGames.update(fresh, { fim: now() });
    }, `quiz.${id}`);
    await closeQuestion(id, step, true);
    return viewFor((await quizGames.byId(id)) ?? row, p);
  }
  await mutate(id, async (fresh) => {
    const current = stateOf(fresh);
    if (current.step !== step) return false; // já avançou (clique duplo ou outra aba)
    const open = async (index: number) => {
      const start = Date.now() + QUIZ_GET_READY_MS;
      const q = current.questions[index]!;
      await quizGames.update(fresh, {
        fase: PHASE_TO_SHEET.question,
        pergunta: String(index),
        inicio: new Date(start).toISOString(),
        fim: new Date(start + q.seconds * 1000).toISOString(),
        fechada: '',
        atualizado_em: now(),
      });
    };
    if (current.phase === 'lobby') {
      if (!(await quizPlayers.countWhere(fresh.data.org_id, { partida_id: id }))) throw new PublicError('Ninguém entrou na partida ainda.');
      await open(0);
    } else if (current.phase === 'question' && current.closed) {
      if (current.index + 1 < current.questions.length) await open(current.index + 1);
      else await quizGames.update(fresh, { fase: PHASE_TO_SHEET.podium, atualizado_em: now() });
    } else return false;
  });
  return viewFor((await quizGames.byId(id)) ?? row, p);
}

export async function deleteQuizGame(session: AuthSession, id: string): Promise<void> {
  const row = await requireGameRow(id);
  const who = await guarded(() => access(session, row.data.org_id), GAME_NOT_FOUND);
  requireAppRole(who, 'EDITOR');
  if (row.data.criado_por.toLowerCase() !== who.email && who.appRole !== 'ADMIN') throw new PublicError('Só quem conduz a partida (ou administradores deste app) pode excluí-la.');
  await withScriptLock(async () => {
    const again = await quizGames.byId(id);
    if (!again) return;
    const [players, answers] = await Promise.all([quizPlayers.listWhere(again.data.org_id, { partida_id: id }), quizAnswers.listWhere(again.data.org_id, { partida_id: id })]);
    await quizAnswers.remove(answers);
    await quizPlayers.remove(players);
    await quizGames.remove([again]);
    if (again.data.live_id) await platform().store.replacePublic(again.data.live_id, { gone: true });
  }, `quiz.${id}`);
}
