import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const FACILITATOR = 'facilita@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

async function setup(items = ['Login com e-mail', 'Exportar CSV', 'Tela de ajuda']) {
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
  const room = await env.gs.createPokerRoom(tokens[FACILITATOR], org.id, { title: 'Sprint 12', deck: 'fibonacci', cards: [] }, items);
  const poll = (email, version = null) => env.gs.pollPokerRoom(tokens[email], room.id, version);
  return { ...ctx, org, room, poll };
}

describe('planning poker', () => {
  test('votos escondidos até revelar; outra rodada; estimativa avança para a próxima', async () => {
    const { env, tokens, org, room, poll } = await setup();
    assert.equal(room.itemCount, 3);
    const first = await poll(MEMBER);
    assert.equal(first.room.canFacilitate, false);
    same([...first.room.cards].slice(0, 4), ['0', '½', '1', '2']);
    const [login, csv] = first.room.items;
    assert.equal(first.room.currentItemId, login.id, 'a primeira história já começa em votação');
    assert.equal((await poll(MEMBER, first.version)).room, null, 'nada mudou: não manda a sala');
    same((await poll(FACILITATOR)).online.map((p) => p.name), ['Facilita', 'Membro']);

    await env.gs.votePoker(tokens[MEMBER], login.id, '5');
    const seen = await env.gs.votePoker(tokens[ORG_ADMIN], login.id, '8');
    assert.equal(seen.round.myVote, '8');
    same(seen.round.votes.map((v) => [v.name, v.value]), [['Gerente', null], ['Membro', null]], 'antes de revelar, a carta não sai do servidor');
    assert.equal(seen.items[0].voteCount, 2);
    await assert.rejects(() => env.gs.votePoker(tokens[MEMBER], login.id, '7'), /Carta inválida/);
    await assert.rejects(() => env.gs.votePoker(tokens[MEMBER], csv.id, '3'), /não está em votação/);
    await assert.rejects(() => env.gs.revealPoker(tokens[MEMBER], login.id), /Só quem conduz/);

    const revealed = await env.gs.revealPoker(tokens[FACILITATOR], login.id);
    same(revealed.round.votes.map((v) => v.value), ['8', '5']);
    await assert.rejects(() => env.gs.votePoker(tokens[MEMBER], login.id, '3'), /já foram revelados/);

    const again = await env.gs.resetPokerVotes(tokens[FACILITATOR], login.id);
    assert.equal(again.round.revealed, false);
    assert.equal(again.round.votes.length, 0);
    await env.gs.votePoker(tokens[MEMBER], login.id, '5');
    await env.gs.votePoker(tokens[MEMBER], login.id, null);
    assert.equal((await poll(MEMBER)).room.round.myVote, null, 'tirar o voto');

    await assert.rejects(() => env.gs.setPokerEstimate(tokens[FACILITATOR], login.id, 'XL', true), /carta do baralho/);
    const next = await env.gs.setPokerEstimate(tokens[ORG_ADMIN], login.id, '5', true);
    assert.equal(next.items[0].estimate, '5');
    assert.equal(next.currentItemId, csv.id, 'passa para a próxima sem estimativa');
    const summary = (await env.gs.listPokerRooms(tokens[MEMBER], org.id))[0];
    same([summary.itemCount, summary.estimatedCount], [3, 1]);
  });

  test('histórias, baralho próprio, acesso e exclusão', async () => {
    const { env, tokens, org, room, poll } = await setup([]);
    assert.equal((await poll(MEMBER)).room.currentItemId, null);
    await assert.rejects(() => env.gs.addPokerItems(tokens[MEMBER], room.id, ['x']), /Só quem conduz/);
    const added = await env.gs.addPokerItems(tokens[FACILITATOR], room.id, ['  Busca  ', '', 'Filtros']);
    same(added.items.map((i) => i.title), ['Busca', 'Filtros']);
    assert.equal(added.currentItemId, added.items[0].id, 'sem atual: a primeira nova vira a atual');
    const edited = await env.gs.updatePokerItem(tokens[FACILITATOR], added.items[1].id, 'Filtros salvos', 'https://exemplo.com/123');
    assert.equal(edited.items[1].detail, 'https://exemplo.com/123');
    await env.gs.selectPokerItem(tokens[FACILITATOR], room.id, added.items[1].id);
    const removed = await env.gs.deletePokerItem(tokens[FACILITATOR], added.items[1].id);
    assert.equal(removed.currentItemId, added.items[0].id, 'a atual saiu: vai para a próxima sem estimativa');

    await assert.rejects(() => env.gs.updatePokerRoom(tokens[FACILITATOR], room.id, { title: 'T', deck: 'livre', cards: ['1'] }), /de 2 a 16 cartas/);
    const custom = await env.gs.updatePokerRoom(tokens[FACILITATOR], room.id, { title: 'T-shirt', deck: 'livre', cards: ['P', 'M', 'G', 'M'] });
    same([...custom.cards], ['P', 'M', 'G']);
    assert.equal((await env.gs.updatePokerRoom(tokens[FACILITATOR], room.id, { title: 'T-shirt', deck: 'tshirt', cards: ['x'] })).cards.includes('GG'), true);

    await assert.rejects(() => poll(OUTSIDER), /Sala não encontrada/);
    await assert.rejects(() => env.gs.listPokerRooms(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.deletePokerRoom(tokens[MEMBER], room.id), /Só quem conduz/);
    await env.gs.deletePokerRoom(tokens[ORG_ADMIN], room.id);
    assert.equal((await env.gs.listPokerRooms(tokens[MEMBER], org.id)).length, 0);
    assert.equal(env.records('poker_itens').length, 0);

    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos']);
    await assert.rejects(() => env.gs.listPokerRooms(tokens[MEMBER], org.id), /não está instalado/);
  });
});

describe('planning poker: papéis', () => {
  test('Leitor vota e não cria sala nem revela', async () => {
    const { env, tokens, org, poll } = await setup();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: {} });
    const [login] = (await poll(MEMBER)).room.items;
    await env.gs.votePoker(tokens[MEMBER], login.id, '5');
    await assert.rejects(() => env.gs.revealPoker(tokens[MEMBER], login.id), /Só quem conduz/);
    await assert.rejects(() => env.gs.createPokerRoom(tokens[MEMBER], org.id, { title: 'Minha', deck: 'fibonacci', cards: [] }, []), /não tem permissão/);
  });

  test('Administrador do app conduz sala alheia; Editor rebaixado a Leitor deixa de conduzir', async () => {
    const { env, tokens, org, poll } = await setup();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { poker: 'ADMIN' } });
    const first = await poll(MEMBER);
    assert.equal(first.room.canFacilitate, true);
    await env.gs.revealPoker(tokens[MEMBER], first.room.items[0].id);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: FACILITATOR, role: 'VIEWER', apps: {} });
    assert.equal((await poll(FACILITATOR)).room.canFacilitate, false);
  });
});
