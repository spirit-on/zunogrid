import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn } from './helpers.mjs';

const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const HOST = 'host@exemplo.com';
const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

const QUESTIONS = [
  { text: 'Capital do Brasil?', options: ['Rio', 'Brasília', 'Salvador'], correct: 1, seconds: 20 },
  { text: '2 + 2?', options: ['4', '5'], correct: 0, seconds: 10 },
];

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ORG_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: HOST, nome: 'Host', ativo: 'SIM' },
    { email: ANA, nome: 'Ana', ativo: 'SIM' },
    { email: BIA, nome: 'Bia', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const org = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN' });
  for (const email of [HOST, ANA, BIA]) await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role: 'MEMBER' });
  const quiz = await env.gs.saveQuiz(tokens[ANA], org.id, null, { title: '  Geral ', questions: QUESTIONS });
  /** Adianta o relógio do servidor. */
  const wait = (ms) => (env.state.clockOffset += ms);
  return { ...ctx, org, quiz, wait };
}

describe('quiz', () => {
  test('partida: sala, prepare-se, respostas, pontos por rapidez, ranking sem vazar e pódio', async () => {
    const { env, tokens, org, quiz, wait } = await setup();
    assert.equal(quiz.title, 'Geral');
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    const g = async (email) => (await env.gs.pollQuizGame(tokens[email], game.id, null)).game;

    assert.equal((await g(HOST)).isHost, true);
    await assert.rejects(() => env.gs.joinQuizGame(tokens[HOST], game.id), /não joga/);
    await assert.rejects(() => env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby'), /Ninguém entrou/);
    await env.gs.joinQuizGame(tokens[ANA], game.id);
    await env.gs.joinQuizGame(tokens[BIA], game.id);
    await assert.rejects(() => env.gs.advanceQuizGame(tokens[ANA], game.id, 'lobby'), /Só quem conduz/);

    let state = await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby');
    same((await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby')).step, 'q0:open', 'clique duplo não pula');
    assert.equal(state.question.correct, null, 'a certa não sai antes de fechar');
    await assert.rejects(() => env.gs.answerQuiz(tokens[ANA], game.id, 0, 1), /ainda não abriu/);

    wait(4000 + 2000);
    state = await env.gs.answerQuiz(tokens[ANA], game.id, 0, 1);
    assert.equal(state.question.myAnswer, 1);
    assert.equal(state.question.closed, false);
    await assert.rejects(() => env.gs.answerQuiz(tokens[ANA], game.id, 0, 0), /já respondeu/);
    await assert.rejects(() => env.gs.answerQuiz(tokens[HOST], game.id, 0, 0), /Entre na partida/);
    assert.equal((await g(BIA)).players.every((p) => p.score === 0), true, 'pergunta aberta não entra no ranking');

    const before = (await env.gs.pollQuizGame(tokens[BIA], game.id, null)).version;
    wait(8000);
    const closed = await env.gs.answerQuiz(tokens[BIA], game.id, 0, 0); // todos responderam: fecha
    assert.equal(closed.question.closed, true);
    assert.equal(closed.question.correct, 1);
    same(closed.question.counts, [1, 1, 0]);
    assert.equal(closed.question.myPoints, 0);
    assert.notEqual(closed.version, before);
    const ana = await g(ANA);
    assert.equal(ana.question.myPoints, 950, 'respondeu em 2 de 20 s: 1000 − 5%');
    same(ana.players.map((p) => [p.name, p.score, p.rank]), [['Ana', 950, 1], ['Bia', 0, 2]]);

    state = await env.gs.advanceQuizGame(tokens[HOST], game.id, 'q0:closed');
    assert.equal(state.step, 'q1:open');
    wait(4000);
    const version = (await env.gs.pollQuizGame(tokens[BIA], game.id, null)).version;
    wait(10_000 + 100);
    const timedOut = await env.gs.pollQuizGame(tokens[BIA], game.id, version);
    assert.ok(timedOut.game, 'o tempo acabar muda a versão sem ninguém gravar');
    assert.equal(timedOut.game.question.closed, true);
    await assert.rejects(() => (wait(2000), env.gs.answerQuiz(tokens[BIA], game.id, 1, 0)), /tempo acabou/);

    state = await env.gs.advanceQuizGame(tokens[HOST], game.id, 'q1:closed');
    assert.equal(state.phase, 'podium');
    await assert.rejects(() => env.gs.joinQuizGame(tokens[ORG_ADMIN], game.id), /já terminou/);
    const list = await env.gs.listQuizzes(tokens[BIA], org.id);
    same(list.games.map((x) => [x.phase, x.playerCount]), [['podium', 2]]);
  });

  test('editar, ver respostas e excluir; encerrar o tempo; acesso', async () => {
    const { env, tokens, org, quiz } = await setup();
    const summary = (await env.gs.listQuizzes(tokens[BIA], org.id)).quizzes[0];
    assert.equal(summary.canEdit, false);
    assert.equal(summary.questionCount, 2);
    await assert.rejects(() => env.gs.getQuiz(tokens[BIA], quiz.id), /ver as respostas/);
    assert.equal((await env.gs.getQuiz(tokens[ORG_ADMIN], quiz.id)).questions[0].correct, 1);
    await assert.rejects(() => env.gs.saveQuiz(tokens[BIA], org.id, quiz.id, { title: 'x', questions: QUESTIONS }), /pode editar/);
    const bad = (q) => () => env.gs.saveQuiz(tokens[ANA], org.id, null, { title: 'X', questions: [{ ...QUESTIONS[0], ...q }] });
    await assert.rejects(bad({ options: ['Só uma'] }), /de 2 a 4 alternativas/);
    await assert.rejects(bad({ options: ['A', 'a'] }), /repetidas/);
    await assert.rejects(bad({ correct: 5 }), /marque a alternativa certa/);
    await assert.rejects(bad({ seconds: 15 }), /tempo inválido/);
    await assert.rejects(() => env.gs.saveQuiz(tokens[ANA], org.id, null, { title: 'X', questions: [] }), /De 1 a 30 perguntas/);

    // Qualquer membro começa uma partida; editar o quiz depois não muda a partida.
    const game = await env.gs.startQuizGame(tokens[BIA], quiz.id);
    await env.gs.saveQuiz(tokens[ANA], org.id, quiz.id, { title: 'Geral 2', questions: [QUESTIONS[1]] });
    await env.gs.joinQuizGame(tokens[ANA], game.id);
    const open = await env.gs.advanceQuizGame(tokens[BIA], game.id, 'lobby');
    assert.equal(open.question.text, 'Capital do Brasil?');
    const ended = await env.gs.advanceQuizGame(tokens[BIA], game.id, 'q0:open');
    assert.equal(ended.question.closed, true, 'encerrar o tempo');

    await assert.rejects(() => env.gs.pollQuizGame(tokens[OUTSIDER], game.id, null), /Partida não encontrada/);
    await assert.rejects(() => env.gs.listQuizzes(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.deleteQuizGame(tokens[ANA], game.id), /Só quem conduz/);
    await env.gs.deleteQuizGame(tokens[ORG_ADMIN], game.id);
    await assert.rejects(() => env.gs.deleteQuiz(tokens[BIA], quiz.id), /pode excluí-lo/);
    await env.gs.deleteQuiz(tokens[ANA], quiz.id);
    same(await env.gs.listQuizzes(tokens[ANA], org.id), { quizzes: [], games: [] });
  });
});
