import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { composeQuizGame } from '../.test-build/server.mjs';
import { loggedIn, withApps } from './helpers.mjs';

/** Partida como a tela monta (visão pública + a sua). */
const G = (view) => ({ ...composeQuizGame(view.pub, view.me), view });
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
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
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
    const g = async (email) => G(await env.gs.openQuizGame(tokens[email], game.id));

    const host = await g(HOST);
    assert.equal(host.isHost, true);
    assert.equal(host.view.pub.phase, 'lobby');
    assert.ok(env.state.pub.get(host.view.liveId), 'visão pública gravada');
    await assert.rejects(() => env.gs.joinQuizGame(tokens[HOST], game.id), /não joga/);
    await assert.rejects(() => env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby'), /Ninguém entrou/);
    const joined = G(await env.gs.joinQuizGame(tokens[ANA], game.id));
    assert.equal(joined.joined, true);
    await env.gs.joinQuizGame(tokens[ANA], game.id); // de novo: não duplica
    await env.gs.joinQuizGame(tokens[BIA], game.id);
    assert.equal((await g(HOST)).players.length, 2);
    assert.ok((await g(HOST)).players.every((p) => !p.key.includes('@')), 'sem e-mails na visão pública');
    await assert.rejects(() => env.gs.advanceQuizGame(tokens[ANA], game.id, 'lobby'), /Só quem conduz/);

    let state = G(await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby'));
    same(G(await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby')).step, 'q0:open', 'clique duplo não pula');
    assert.equal(state.question.correct, null, 'a certa não sai antes de fechar');
    assert.equal(JSON.stringify(env.state.pub.get(state.view.liveId)).includes('"correct":1'), false);
    await assert.rejects(() => env.gs.answerQuiz(tokens[ANA], game.id, 0, 1), /ainda não abriu/);

    wait(4000 + 2000);
    state = G(await env.gs.answerQuiz(tokens[ANA], game.id, 0, 1));
    assert.equal(state.question.myAnswer, 1);
    assert.equal(state.question.answeredCount, 1);
    assert.equal(state.question.closed, false);
    await assert.rejects(() => env.gs.answerQuiz(tokens[ANA], game.id, 0, 0), /já respondeu/);
    await assert.rejects(() => env.gs.answerQuiz(tokens[HOST], game.id, 0, 0), /Entre na partida/);
    assert.equal((await g(BIA)).players.every((p) => p.score === 0), true, 'pergunta aberta não entra no ranking');
    assert.equal((await g(BIA)).question.myAnswer, null, 'não vê a resposta dos outros');

    wait(8000);
    const closed = G(await env.gs.answerQuiz(tokens[BIA], game.id, 0, 0)); // todos responderam: fecha
    assert.equal(closed.question.closed, true);
    assert.equal(closed.question.correct, 1);
    same(closed.question.counts, [1, 1, 0]);
    assert.equal(closed.question.myPoints, 0);
    const ana = await g(ANA);
    assert.equal(ana.question.myPoints, 950, 'respondeu em 2 de 20 s: 1000 − 5%');
    same(ana.players.map((p) => [p.name, p.score, p.rank]), [['Ana', 950, 1], ['Bia', 0, 2]]);

    state = G(await env.gs.advanceQuizGame(tokens[HOST], game.id, 'q0:closed'));
    assert.equal(state.step, 'q1:open');
    wait(4000 + 10_000 + 100);
    await env.gs.closeQuizQuestion(tokens[BIA], game.id, 'q1:open'); // dentro da tolerância: ainda não fecha
    assert.equal((await g(BIA)).question.closed, false);
    await assert.rejects(() => (wait(2000), env.gs.answerQuiz(tokens[BIA], game.id, 1, 0)), /tempo acabou/);
    const timedOut = G(await env.gs.closeQuizQuestion(tokens[BIA], game.id, 'q1:open'));
    assert.equal(timedOut.question.closed, true, 'fecha pelo relógio');
    assert.equal(G(await env.gs.closeQuizQuestion(tokens[ANA], game.id, 'q1:open')).step, 'q1:closed', 'fechar de novo não faz nada');

    state = G(await env.gs.advanceQuizGame(tokens[HOST], game.id, 'q1:closed'));
    assert.equal(state.phase, 'podium');
    await assert.rejects(() => env.gs.joinQuizGame(tokens[ORG_ADMIN], game.id), /já terminou/);
    const list = await env.gs.listQuizzes(tokens[BIA], org.id);
    same(list.games.map((x) => [x.phase, x.playerCount]), [['podium', 2]]);
  });

  test('convidados: link, PIN, apelido, sem acesso depois de desligar', async () => {
    const { env, tokens, quiz, wait } = await setup();
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    await assert.rejects(() => env.gs.setLiveShare(tokens[ANA], 'quiz', game.id, true), /Só quem conduz/);
    const share = await env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, true);
    assert.equal(share.enabled, true);
    assert.match(share.token, /^[0-9a-f]{64}$/);
    assert.match(share.pin, /^[1-9]\d{5}$/);
    same(await env.gs.getLiveShare(tokens[ORG_ADMIN], 'quiz', game.id), share, 'religar não troca nada');

    same(await env.gs.resolveLivePin(share.pin), { invite: share.token });
    await assert.rejects(() => env.gs.resolveLivePin('000000'), /PIN não encontrado/);
    const invite = await env.gs.getLiveInvite(share.token);
    same([invite.kind, invite.id, invite.title, invite.orgName], ['quiz', game.id, 'Geral', 'Acme']);

    // Só com o convite: vê, mas não joga.
    const looking = G(await env.gs.openQuizGame(`guest:${share.token}`, game.id));
    assert.equal(looking.myKey, null);
    assert.equal(looking.organizationId, '', 'convidado não recebe ids internos');
    await assert.rejects(() => env.gs.joinQuizGame(`guest:${share.token}`, game.id), /apelido/);
    await assert.rejects(() => env.gs.joinAsGuest(share.token, ' x '), /pelo menos 2/);

    const { credential: zé } = await env.gs.joinAsGuest(share.token, '  Zé   da Silva ');
    assert.equal(zé.name, 'Zé da Silva');
    const zéArg = `guest:${zé.invite}:${zé.guestId}:${zé.secret}`;
    const { credential: ana2 } = await env.gs.joinAsGuest(share.token, 'Ana');
    const anaArg = `guest:${ana2.invite}:${ana2.guestId}:${ana2.secret}`;
    assert.equal(G(await env.gs.joinQuizGame(zéArg, game.id)).joined, true);
    await env.gs.joinQuizGame(tokens[ANA], game.id);
    await env.gs.joinQuizGame(anaArg, game.id);
    const names = (await env.gs.openQuizGame(tokens[HOST], game.id)).pub.players;
    same(Object.values(names).map((p) => [p.n, p.g]).sort((a, b) => a[0].localeCompare(b[0])), [['Ana', false], ['Ana 2', true], ['Zé da Silva', true]]);
    await assert.rejects(() => env.gs.joinQuizGame(`guest:${zé.invite}:${zé.guestId}:${'0'.repeat(64)}`, game.id), /não vale mais/);
    await assert.rejects(() => env.gs.advanceQuizGame(zéArg, game.id, 'lobby'), /Só quem conduz/);
    await assert.rejects(() => env.gs.setLiveShare(zéArg, 'quiz', game.id, false), /sessão|login|expirou/i);

    await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby');
    wait(5000);
    assert.equal(G(await env.gs.answerQuiz(zéArg, game.id, 0, 1)).question.myAnswer, 1);

    // Desligar: o documento público muda de endereço e os convidados perdem o acesso.
    const before = (await env.gs.openQuizGame(tokens[HOST], game.id)).liveId;
    same(await env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, false), { enabled: false, token: null, pin: null, pinExpiresAt: null });
    same(env.state.pub.get(before), { gone: true }, 'nada da partida fica no endereço antigo');
    assert.notEqual((await env.gs.openQuizGame(tokens[HOST], game.id)).liveId, before);
    await assert.rejects(() => env.gs.openQuizGame(zéArg, game.id), /Partida não encontrada/);
    await assert.rejects(() => env.gs.getLiveInvite(share.token), /não vale mais/);
    await assert.rejects(() => env.gs.resolveLivePin(share.pin), /PIN não encontrado/);
    const again = await env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, true);
    assert.notEqual(again.token, share.token, 'convite novo');
  });

  test('PIN: limite de tentativas', async () => {
    const { env } = await setup();
    for (let i = 0; i < 20; i++) await assert.rejects(() => env.gs.resolveLivePin('123456'), /PIN não encontrado/);
    await assert.rejects(() => env.gs.resolveLivePin('123456'), /Muitas tentativas/);
  });

  test('PIN: muitos erros no total apertam o limite por rede e, no fim, pausam o PIN', async () => {
    const { env, tokens, quiz } = await setup();
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    const share = await env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, true);
    const wrong = share.pin === '999999' ? '999998' : '999999';
    const fail = async (n, ipOf) => {
      for (let i = 0; i < n; i++) {
        env.state.ip = ipOf(i);
        await assert.rejects(() => env.gs.resolveLivePin(wrong), /PIN não encontrado/);
      }
    };
    await fail(300, (i) => `10.${i >> 8}.${i & 255}.1`);
    // Modo estrito: 3 por rede /24 (trocar o último número do IP não ajuda); PIN certo passa.
    env.state.ip = '172.16.5.1';
    assert.equal((await env.gs.resolveLivePin(share.pin)).invite, share.token, 'PIN certo passa');
    await fail(2, (i) => `172.16.5.${10 + i}`);
    env.state.ip = '172.16.5.99';
    await assert.rejects(() => env.gs.resolveLivePin(share.pin), /Muitas tentativas/, 'só 3 por rede');
    env.state.ip = '2001:db8:1:2:aaaa::1';
    await env.gs.resolveLivePin(share.pin);
    await fail(2, (i) => `2001:db8:1:2::${i + 5}`);
    env.state.ip = '2001:0db8:0001:0002:ffff::9';
    await assert.rejects(() => env.gs.resolveLivePin(share.pin), /Muitas tentativas/, 'IPv6 por /48');
    // Teto: 1000 erros no total pausam o PIN para todos.
    await fail(1000 - 304, (i) => `11.${i >> 8}.${i & 255}.1`);
    env.state.ip = '192.168.0.1';
    await assert.rejects(() => env.gs.resolveLivePin(share.pin), /pausada/);
    env.state.ip = undefined;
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
    const open = G(await env.gs.advanceQuizGame(tokens[BIA], game.id, 'lobby'));
    assert.equal(open.question.text, 'Capital do Brasil?');
    const ended = G(await env.gs.advanceQuizGame(tokens[BIA], game.id, 'q0:open'));
    assert.equal(ended.question.closed, true, 'encerrar o tempo');

    await assert.rejects(() => env.gs.openQuizGame(tokens[OUTSIDER], game.id), /Partida não encontrada/);
    await assert.rejects(() => env.gs.openQuizGame(`guest:${'a'.repeat(64)}`, game.id), /Partida não encontrada/);
    await assert.rejects(() => env.gs.listQuizzes(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.deleteQuizGame(tokens[ANA], game.id), /Só quem conduz/);
    const liveId = open.view.liveId;
    await env.gs.deleteQuizGame(tokens[ORG_ADMIN], game.id);
    same(env.state.pub.get(liveId), { gone: true });
    assert.equal(env.records('quiz_respostas').length + env.records('quiz_jogadores').length, 0);
    await assert.rejects(() => env.gs.deleteQuiz(tokens[BIA], quiz.id), /pode excluí-lo/);
    await env.gs.deleteQuiz(tokens[ANA], quiz.id);
    same(await env.gs.listQuizzes(tokens[ANA], org.id), { quizzes: [], games: [] });
  });
});

describe('quiz: papéis', () => {
  test('Leitor joga e não cria', async () => {
    const { env, tokens, org, quiz, wait } = await setup();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'VIEWER', apps: {} });
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    await env.gs.joinQuizGame(tokens[BIA], game.id);
    await env.gs.advanceQuizGame(tokens[HOST], game.id, 'lobby');
    wait(5000);
    await env.gs.answerQuiz(tokens[BIA], game.id, 0, 1);
    await assert.rejects(() => env.gs.saveQuiz(tokens[BIA], org.id, null, { title: 'Meu', questions: QUESTIONS }), /não tem permissão/);
    await assert.rejects(() => env.gs.startQuizGame(tokens[BIA], quiz.id), /não tem permissão/);
    assert.ok((await env.gs.listQuizzes(tokens[BIA], org.id)).quizzes.every((q) => !q.canEdit));
  });

  test('Administrador do app edita quiz alheio e exclui partida; Editor não', async () => {
    const { env, tokens, org, quiz } = await setup();
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    await assert.rejects(() => env.gs.saveQuiz(tokens[BIA], org.id, quiz.id, { title: 'x', questions: QUESTIONS }), /administradores deste app/);
    await assert.rejects(() => env.gs.deleteQuizGame(tokens[BIA], game.id), /administradores deste app/);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'EDITOR', apps: { quiz: 'ADMIN' } });
    assert.ok((await env.gs.listQuizzes(tokens[BIA], org.id)).quizzes.every((q) => q.canEdit));
    await env.gs.saveQuiz(tokens[BIA], org.id, quiz.id, { title: 'Editado', questions: QUESTIONS });
    await env.gs.deleteQuizGame(tokens[BIA], game.id);
  });

  test('Editor rebaixado a Leitor não edita o próprio quiz', async () => {
    const { env, tokens, org, quiz } = await setup();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.saveQuiz(tokens[ANA], org.id, quiz.id, { title: 'x', questions: QUESTIONS }), /não tem permissão/);
    await assert.rejects(() => env.gs.getQuiz(tokens[ANA], quiz.id), /não tem permissão/);
  });
});

describe('convite ao vivo: papéis', () => {
  test('Leitor não liga convite; quem conduz (Editor) e Administrador do app ligam', async () => {
    const { env, tokens, org, quiz } = await setup();
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.setLiveShare(tokens[BIA], 'quiz', game.id, true), /Só quem conduz/);
    await env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, true);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'VIEWER', apps: { quiz: 'ADMIN' } });
    await env.gs.setLiveShare(tokens[ANA], 'quiz', game.id, false);
    const view = await env.gs.openQuizGame(tokens[ANA], game.id);
    assert.equal(view.me.canDelete, true);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: HOST, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.setLiveShare(tokens[HOST], 'quiz', game.id, true), /Só quem conduz/);
  });
});

describe('quiz: quem começou rebaixado', () => {
  test('não entra como jogador na própria partida', async () => {
    const { env, tokens, org, quiz } = await setup();
    const game = await env.gs.startQuizGame(tokens[HOST], quiz.id);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: HOST, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.joinQuizGame(tokens[HOST], game.id), /Quem começou a partida não joga/);
  });
});
