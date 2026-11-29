import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const FACILITATOR = 'facilita@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

async function setup(options = {}) {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ORG_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: FACILITATOR, nome: 'Facilita', ativo: 'SIM' },
    { email: MEMBER, nome: 'Membro', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: FACILITATOR, role: 'MEMBER' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'MEMBER' });
  const retro = await env.gs.createRetro(tokens[FACILITATOR], org.id, {
    title: 'Sprint 12',
    columns: ['Foi bem', 'A melhorar'],
    votesPerPerson: 2,
    hidden: true,
    anonymous: false,
    ...options,
  });
  const poll = (email, version = null) => env.gs.pollRetro(tokens[email], retro.id, version);
  return { ...ctx, org, retro, poll };
}

describe('retrospectiva', () => {
  test('cartões escondidos na escrita; votos secretos e limitados; ações na discussão; só quem conduz muda a etapa', async () => {
    const { env, tokens, org, retro, poll } = await setup();
    assert.equal(retro.phase, 'write');
    assert.deepEqual([...retro.columns], ['Foi bem', 'A melhorar']);

    const first = await poll(MEMBER);
    assert.deepEqual([...first.board.columns].map((c) => c.id), ['c1', 'c2']);
    assert.equal(first.board.canFacilitate, false);
    const unchanged = await poll(MEMBER, first.version);
    assert.equal(unchanged.board, null, 'nada mudou: não manda o quadro');
    assert.deepEqual([...unchanged.online], ['Membro']);

    const mine = await env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', '  Deploy\r\n\n\n\nsem susto  ');
    assert.equal(mine.cards[0].text, 'Deploy\n\nsem susto');
    await env.gs.addRetroCard(tokens[FACILITATOR], retro.id, 'c2', 'Reuniões longas');
    const seen = await poll(MEMBER, first.version);
    assert.notEqual(seen.version, first.version);
    const other = seen.board.cards.find((c) => !c.mine);
    assert.equal(other.hidden, true);
    assert.equal(other.text, '', 'o texto alheio não sai do servidor');
    assert.equal(other.authorName, '');
    assert.deepEqual([...(await poll(FACILITATOR)).online], ['Facilita', 'Membro']);

    await assert.rejects(() => env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c9', 'x'), /Coluna não encontrada/);
    await assert.rejects(() => env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', '   '), /não pode ficar vazio/);
    await assert.rejects(() => env.gs.updateRetroCard(tokens[MEMBER], other.id, 'meu agora'), /Só quem escreveu/);
    await assert.rejects(() => env.gs.setRetroPhase(tokens[MEMBER], retro.id, 'vote'), /Só quem conduz/);
    await assert.rejects(() => env.gs.voteRetroCard(tokens[MEMBER], other.id, 1), /votação não está aberta/);

    const voting = await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'vote');
    assert.equal(voting.cards.find((c) => c.id === other.id).text, 'Reuniões longas', 'revelado na votação');
    assert.equal(voting.cards[0].authorName, 'Membro');
    await env.gs.voteRetroCard(tokens[MEMBER], other.id, 1);
    const voted = await env.gs.voteRetroCard(tokens[MEMBER], other.id, 1);
    const card = voted.cards.find((c) => c.id === other.id);
    assert.equal(card.myVotes, 2);
    assert.equal(card.votes, null, 'total escondido durante a votação');
    assert.equal(voted.myVotesLeft, 0);
    await assert.rejects(() => env.gs.voteRetroCard(tokens[MEMBER], mine.cards[0].id, 1), /já usou seus 2 votos/);
    await env.gs.voteRetroCard(tokens[FACILITATOR], other.id, 1);
    await assert.rejects(() => env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { text: 'x', assignee: null, due: '', done: false, cardId: null }), /etapa "Discutir"/);

    const discussing = await env.gs.setRetroPhase(tokens[ORG_ADMIN], retro.id, 'discuss');
    assert.equal(discussing.cards.find((c) => c.id === other.id).votes, 3);
    const withAction = await env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { text: 'Pauta antes da reunião', assignee: FACILITATOR, due: '2026-12-05', done: false, cardId: other.id });
    const action = withAction.actions[0];
    assert.equal(action.assigneeName, 'Facilita');
    assert.equal(action.cardId, other.id);
    await assert.rejects(() => env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { text: 'x', assignee: OUTSIDER, due: '', done: false, cardId: null }), /não é membro/);
    await assert.rejects(() => env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { text: 'x', assignee: null, due: '05/12', done: false, cardId: null }), /Prazo inválido/);
    await env.gs.saveRetroAction(tokens[FACILITATOR], retro.id, action.id, { ...action, done: true });
    assert.equal((await env.gs.listRetros(tokens[MEMBER], org.id))[0].openActions, 0);

    const timed = await env.gs.setRetroTimer(tokens[FACILITATOR], retro.id, 5);
    assert.ok(Date.parse(timed.timerEndsAt) > Date.now() + 4 * 60_000);
    await assert.rejects(() => env.gs.setRetroTimer(tokens[FACILITATOR], retro.id, 0), /de 1 a 60 minutos/);

    const done = await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'done');
    assert.equal(done.timerEndsAt, null);
    await assert.rejects(() => env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', 'tarde demais'), /já foi concluída/);
    await assert.rejects(() => env.gs.deleteRetroCard(tokens[MEMBER], mine.cards[0].id), /Só quem escreveu/);
    const summary = (await env.gs.listRetros(tokens[MEMBER], org.id))[0];
    assert.equal(summary.cardCount, 2);
    assert.equal(summary.phase, 'done');
  });

  test('anônima não mostra autor; acesso e exclusão', async () => {
    const { env, tokens, org, retro, poll } = await setup({ anonymous: true, hidden: false });
    await env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', 'Bom café');
    const board = (await poll(FACILITATOR)).board;
    assert.equal(board.cards[0].text, 'Bom café', 'sem esconder: aparece já na escrita');
    assert.equal(board.cards[0].authorName, '');

    await assert.rejects(() => poll(OUTSIDER), /Retrospectiva não encontrada/);
    await assert.rejects(() => env.gs.listRetros(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.updateRetro(tokens[MEMBER], retro.id, { title: 'x', votesPerPerson: 3, hidden: true, anonymous: false }), /Só quem conduz/);
    assert.equal((await env.gs.updateRetro(tokens[FACILITATOR], retro.id, { title: 'Sprint 13', votesPerPerson: 3, hidden: true, anonymous: false })).title, 'Sprint 13');
    await assert.rejects(() => env.gs.createRetro(tokens[MEMBER], org.id, { title: 'X', columns: [], votesPerPerson: 3, hidden: true, anonymous: false }), /De 1 a 6 colunas/);
    await assert.rejects(() => env.gs.createRetro(tokens[MEMBER], org.id, { title: 'X', columns: ['A'], votesPerPerson: 0, hidden: true, anonymous: false }), /Votos por pessoa/);

    await assert.rejects(() => env.gs.deleteRetro(tokens[MEMBER], retro.id), /Só quem conduz/);
    await env.gs.deleteRetro(tokens[ORG_ADMIN], retro.id);
    assert.equal((await env.gs.listRetros(tokens[MEMBER], org.id)).length, 0);
    assert.equal(env.records('retro_cartoes').length, 0);
  });

  test('agrupar: mesma coluna, grupo vota como um só, excluir quem encabeça promove o próximo', async () => {
    const { env, tokens, retro } = await setup({ votesPerPerson: 3 });
    const add = async (email, col, text) => (await env.gs.addRetroCard(tokens[email], retro.id, col, text)).cards.find((c) => c.text === text && c.mine);
    const a = await add(MEMBER, 'c1', 'Deploy lento');
    const b = await add(FACILITATOR, 'c1', 'Pipeline demora');
    const c = await add(MEMBER, 'c1', 'Build quebra');
    const other = await add(MEMBER, 'c2', 'Outra coluna');
    await assert.rejects(() => env.gs.groupRetroCard(tokens[MEMBER], b.id, a.id), /depois que os cartões aparecerem/);

    await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'vote');
    await assert.rejects(() => env.gs.groupRetroCard(tokens[MEMBER], other.id, a.id), /mesma coluna/);
    await env.gs.groupRetroCard(tokens[MEMBER], b.id, a.id);
    // c entra no grupo apontando para b: vai para quem encabeça (a).
    let board = await env.gs.groupRetroCard(tokens[MEMBER], c.id, b.id);
    const groupOf = (id) => board.cards.find((x) => x.id === id).groupId;
    assert.deepEqual([groupOf(a.id), groupOf(b.id), groupOf(c.id)], [null, a.id, a.id]);

    // Votar num membro vota em quem encabeça; tirar tira de onde houver.
    board = await env.gs.voteRetroCard(tokens[MEMBER], c.id, 1);
    assert.equal(board.cards.find((x) => x.id === a.id).myVotes, 1);
    await env.gs.voteRetroCard(tokens[MEMBER], a.id, 1);
    board = await env.gs.voteRetroCard(tokens[MEMBER], b.id, -1);
    assert.equal(board.cards.find((x) => x.id === a.id).myVotes, 1);
    assert.equal(board.myVotesLeft, 2);

    // Excluir quem encabeça: o mais antigo do grupo (b) assume.
    board = await env.gs.deleteRetroCard(tokens[MEMBER], a.id);
    assert.deepEqual([groupOf(b.id), groupOf(c.id)], [null, b.id]);
    // Separar um membro; separar quem encabeça desfaz o grupo.
    await env.gs.groupRetroCard(tokens[MEMBER], other.id, null);
    board = await env.gs.groupRetroCard(tokens[FACILITATOR], b.id, null);
    assert.equal(groupOf(c.id), null);

    await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'done');
    await assert.rejects(() => env.gs.groupRetroCard(tokens[MEMBER], c.id, b.id), /já foi concluída/);
  });

  test('ações: revisão na retro seguinte, lista da org e marcar como feita de qualquer lugar', async () => {
    const { env, tokens, org, retro } = await setup();
    await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'discuss');
    const action = (text, assignee = null) => ({ text, assignee, due: '', done: false, cardId: null });
    await env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, action('Pauta antes', MEMBER));
    const old = (await env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { ...action('Já feita'), done: true })).actions;
    assert.ok(old[1].doneAt, 'feita guarda quando');

    const wait = Date.now() + 5;
    while (Date.now() < wait); // criado_em diferente
    const next = await env.gs.createRetro(tokens[MEMBER], org.id, { title: 'Sprint 13', columns: ['A'], votesPerPerson: 3, hidden: true, anonymous: false });
    const first = await env.gs.pollRetro(tokens[MEMBER], next.id, null);
    assert.deepEqual(first.board.previousActions.map((a) => [a.text, a.retroTitle]), [['Pauta antes', 'Sprint 12']], 'só as em aberto (a feita antes desta retro fica de fora)');
    assert.equal((await env.gs.pollRetro(tokens[FACILITATOR], retro.id, null)).board.previousActions.length, 0, 'a mais antiga não revisa a mais nova');

    const pending = first.board.previousActions[0];
    const done = await env.gs.setRetroActionDone(tokens[FACILITATOR], pending.id, true);
    assert.equal(done.done, true);
    const again = await env.gs.pollRetro(tokens[MEMBER], next.id, first.version);
    assert.notEqual(again.board, null, 'a retro mais nova fica sabendo');
    assert.equal(again.board.previousActions[0].done, true, 'feita durante esta retro continua visível');

    const all = await env.gs.listRetroActions(tokens[MEMBER], org.id);
    assert.deepEqual(all.map((a) => a.text).sort(), ['Já feita', 'Pauta antes']);
    assert.ok(all.every((a) => a.retroTitle === 'Sprint 12'));
    await assert.rejects(() => env.gs.listRetroActions(tokens[OUTSIDER], org.id), /não encontrada/);
    await assert.rejects(() => env.gs.setRetroActionDone(tokens[OUTSIDER], pending.id, false), /não encontrada/);
    await assert.rejects(() => env.gs.setRetroActionDone(tokens[MEMBER], pending.id, 'sim'), /Valor inválido/);
    assert.equal((await env.gs.setRetroActionDone(tokens[MEMBER], pending.id, false)).doneAt, '');
  });
});

describe('retrospectiva: papéis', () => {
  const asViewer = (env, tokens, org, apps = {}) => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps });

  test('Leitor participa e não cria nem conduz', async () => {
    const { env, tokens, org, retro } = await setup({ hidden: false });
    await asViewer(env, tokens, org);
    const a = (await env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', 'Primeiro')).cards[0];
    await env.gs.updateRetroCard(tokens[MEMBER], a.id, 'Primeiro!');
    const b = (await env.gs.addRetroCard(tokens[MEMBER], retro.id, 'c1', 'Segundo')).cards.find((c) => c.text === 'Segundo');
    await env.gs.groupRetroCard(tokens[MEMBER], b.id, a.id);
    await assert.rejects(() => env.gs.setRetroPhase(tokens[MEMBER], retro.id, 'vote'), /Só quem conduz/);
    await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'vote');
    await env.gs.voteRetroCard(tokens[MEMBER], a.id, 1);
    await env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'discuss');
    const action = (await env.gs.saveRetroAction(tokens[MEMBER], retro.id, null, { text: 'Fazer X', assignee: null, due: '', done: false, cardId: null })).actions[0];
    await env.gs.setRetroActionDone(tokens[MEMBER], action.id, true);
    await assert.rejects(() => env.gs.createRetro(tokens[MEMBER], org.id, { title: 'Minha', columns: ['A'], votesPerPerson: 3, hidden: true, anonymous: false }), /não tem permissão/);
  });

  test('Administrador do app conduz retro alheia; Editor rebaixado a Leitor deixa de conduzir a sua', async () => {
    const { env, tokens, org, retro, poll } = await setup();
    await asViewer(env, tokens, org, { retro: 'ADMIN' });
    assert.equal((await poll(MEMBER)).board.canFacilitate, true);
    await env.gs.setRetroPhase(tokens[MEMBER], retro.id, 'vote');
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: FACILITATOR, role: 'VIEWER', apps: {} });
    assert.equal((await poll(FACILITATOR)).board.canFacilitate, false);
    await assert.rejects(() => env.gs.setRetroPhase(tokens[FACILITATOR], retro.id, 'discuss'), /Só quem conduz/);
  });
});
