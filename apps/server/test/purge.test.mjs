import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, purge, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const DAY = 24 * 60 * 60 * 1000;
const PDF = Buffer.from('%PDF-1').toString('base64');

const deal = (stageId, extra = {}) => ({
  title: 'Venda', priority: 0, stageId, contactId: null, expectedRevenue: null, probability: null, owners: [],
  expectedClose: '', tags: [], description: '', campaign: '', medium: '', source: '', referredById: null, ...extra,
});
const contact = (name) => ({
  kind: 'PERSON', name, email: '', phone: '', companyId: null, jobTitle: '', document: '', stateRegistration: '',
  municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '',
  state: '', country: '', tags: [], notes: '', photo: null,
});

/** Duas orgs com dados em vários apps. */
async function world() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ANA, nome: 'Ana', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const t = tokens[OWNER];
  const fill = async (name, key) => {
    const org = await withApps(env, t, await env.gs.createOrganization(t, { name, key, logo: null }));
    await env.gs.setOrgMember(t, org.id, { email: ANA, role: 'EDITOR', apps: { crm: 'VIEWER', roleta: 'VIEWER' } });
    await env.gs.createContact(t, org.id, contact(`Cliente ${key}`));
    const board = await env.gs.getCrmBoard(t, org.id);
    const d = await env.gs.createDeal(t, org.id, deal(board.stages[1].id));
    await env.gs.uploadAttachment(t, { owner: 'crm', recordId: d.id, name: 'proposta.pdf', mimeType: 'application/pdf', data: PDF });
    const forms = await env.gs.listFormTemplates(t, org.id);
    await env.gs.createDealFormLink(t, d.id, forms[0].id, 10);
    await env.gs.saveWheel(t, org.id, null, { name: 'Sorteio', entries: [{ id: 'a', label: 'Ana', out: false }], removeWinner: false, duration: 5, history: [] });
    const retro = await env.gs.createRetro(t, org.id, { title: 'Sprint', columns: ['Bem', 'Mal'], votesPerPerson: 2, hidden: false, anonymous: false });
    await env.gs.addRetroCard(t, retro.id, 'c1', 'Cartão');
    const quiz = await env.gs.saveQuiz(t, org.id, null, { title: 'Geral', questions: [{ text: 'P?', options: ['a', 'b'], correct: 0, seconds: 10 }] });
    const game = await env.gs.startQuizGame(t, quiz.id);
    const opened = await env.gs.openQuizGame(t, game.id);
    const room = await env.gs.createPokerRoom(t, org.id, { title: 'Sala', deck: 'fibonacci', cards: [] }, ['História']);
    const page = await env.gs.createDocItem(t, org.id, { parentId: null, private: false, title: 'Guia' });
    await env.gs.createDocItem(tokens[ANA], org.id, { parentId: null, private: true, title: 'Rascunho' });
    await env.gs.pushDocUpdate(t, page.id, 'AQHWqPflDgAEAQF0BU9sw6EhAA==', 0);
    await env.gs.setDocCursor(t, page.id, '{}');
    await env.gs.uploadAttachment(t, { owner: 'documentos', recordId: page.id, name: 'foto.png', mimeType: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64') });
    const channel = await env.gs.createChatChannel(t, org.id, { name: 'geral', description: '', private: true, members: [] });
    const ticket = await env.gs.startChatUpload(t, channel.id, { name: 'v.mp4', mimeType: 'video/mp4', size: 3 });
    env.state.files.set(decodeURIComponent(ticket.url.slice('mem://put/'.length).split('?')[0]), { bytes: new Uint8Array([1, 2, 3]), contentType: 'video/mp4' });
    await env.gs.sendChatMessage(t, channel.id, { text: 'oi', replyTo: null, attachments: [{ uploadId: ticket.uploadId }], mentions: [] }, -1);
    await env.gs.setChatPresence(t, org.id, 'online');
    return { org, deal: d, retro, game, liveId: opened.liveId, room, page, channel };
  };
  const acme = await fill('Acme', 'ACME');
  const beta = await fill('Beta', 'BETA');
  return { ...ctx, acme, beta };
}

const byOrg = (env, collection, orgId) => env.records(collection).filter((r) => r.org_id === orgId);
const REMOVED = ['contatos', 'crm', 'formularios', 'documentos', 'conversas', 'retro', 'quiz', 'poker'];
const COLLECTIONS = {
  contatos: ['contatos', 'marcadores_contato'],
  crm: ['crm_etapas', 'crm_oportunidades', 'crm_historico', 'crm_tarefas', 'crm_marcadores', 'formularios_links'],
  formularios: ['formularios', 'formularios_respostas'],
  retro: ['retros', 'retro_cartoes', 'retro_acoes'],
  quiz: ['quizzes', 'quiz_partidas', 'quiz_jogadores', 'quiz_respostas'],
  poker: ['poker_salas', 'poker_itens'],
  documentos: ['docs_itens', 'docs_conteudo', 'docs_atualizacoes'],
  conversas: ['chat_conversas', 'chat_membros', 'chat_mensagens'],
};

/** Roda rodadas pequenas até terminar (conta quantas foram). */
async function purgeAll(env, options) {
  for (let round = 1; round <= 200; round++) {
    const result = await purge(env, options);
    if (result.done) return round;
  }
  throw new Error('limpeza não terminou');
}

describe('limpeza dos apps desinstalados', () => {
  test('antes do prazo nada é apagado; depois, só os apps desinstalados daquela org (inclusive anexos e telas ao vivo)', async () => {
    const { env, tokens, acme, beta } = await world();
    const t = tokens[OWNER];
    const betaCounts = Object.fromEntries(Object.values(COLLECTIONS).flat().map((c) => [c, byOrg(env, c, beta.org.id).length]));
    assert.ok(byOrg(env, 'crm_oportunidades', acme.org.id).length === 1 && byOrg(env, 'anexos', acme.org.id).length === 2);
    assert.ok([...env.state.files.keys()].some((p) => p.startsWith(`anexos/${acme.org.id}/crm/`)));
    assert.ok(env.state.live.has(`retro.${acme.retro.id}`), 'canal ao vivo da retro existe');
    assert.equal(byOrg(env, 'docs_itens', acme.org.id).length, 2);
    assert.equal(byOrg(env, 'docs_atualizacoes', acme.org.id).length, 1);

    await env.gs.setOrgApps(t, acme.org.id, ['projetos', 'roleta']);
    env.state.clockOffset = 29 * DAY;
    assert.equal((await purge(env)).done, true, 'nada vencido');
    assert.equal(byOrg(env, 'crm_oportunidades', acme.org.id).length, 1, 'no prazo, nada some');

    env.state.clockOffset = 31 * DAY;
    const rounds = await purgeAll(env, { batch: 2, maxBatches: 3 });
    assert.ok(rounds > 1, `em lotes pequenos leva várias rodadas (${rounds})`);

    for (const app of REMOVED) for (const c of COLLECTIONS[app]) assert.equal(byOrg(env, c, acme.org.id).length, 0, `${c} da Acme apagado`);
    assert.equal(byOrg(env, 'anexos', acme.org.id).length, 0);
    assert.ok(![...env.state.files.keys()].some((p) => p.startsWith(`anexos/${acme.org.id}/crm/`)), 'arquivos do CRM apagados');
    assert.ok(!env.state.live.has(`retro.${acme.retro.id}`) && !env.state.live.has(`poker.${acme.room.id}`), 'canais ao vivo apagados');
    assert.ok(!env.state.live.has(`docs.${acme.page.id}`), 'canal da página apagado');
    assert.ok(![...env.state.files.keys()].some((p) => p.startsWith(`anexos/${acme.org.id}/documentos/`)), 'imagens das páginas apagadas');
    assert.ok(env.state.live.has(`docs.${beta.page.id}`), 'canal da Beta intacto');
    assert.ok(!env.state.live.has(`chat.${acme.channel.id}`) && !env.state.live.has(`chatp.${acme.org.id}`), 'canais das Conversas apagados');
    assert.ok(![...env.state.live.keys()].some((k) => k.startsWith(`chatu.${acme.org.id}.`)), 'canais "minhas conversas" apagados');
    assert.ok(![...env.state.files.keys()].some((p) => p.startsWith(`anexos/${acme.org.id}/conversas/`)), 'mídias das Conversas apagadas');
    assert.ok(env.state.live.has(`chat.${beta.channel.id}`), 'Conversas da Beta intactas');
    if (acme.liveId) assert.deepEqual(env.state.pub.get(acme.liveId), { gone: true }, 'visão pública do quiz vira gone');

    for (const [c, n] of Object.entries(betaCounts)) assert.equal(byOrg(env, c, beta.org.id).length, n, `${c} da Beta intacto`);
    assert.ok([...env.state.files.keys()].some((p) => p.startsWith(`anexos/${beta.org.id}/crm/`)), 'arquivos da Beta intactos');
    assert.equal(byOrg(env, 'roletas', acme.org.id).length, 1, 'app instalado da Acme (Roleta) intacto');

    const org = (await env.gs.listOrganizations(t)).find((o) => o.id === acme.org.id);
    assert.deepEqual({ ...org.appRemovals }, {}, 'remoção concluída sai da lista');
    const ana = env.records('membros_organizacao').find((m) => m.org_id === acme.org.id && m.email === ANA);
    assert.deepEqual(JSON.parse(ana.apps), { roleta: 'LEITOR' }, 'exceção do app apagado sai do vínculo');

    const back = await env.gs.setOrgApps(t, acme.org.id, ['projetos', 'roleta', 'crm']);
    assert.deepEqual([...back.apps], ['projetos', 'crm', 'roleta']);
    const board = await env.gs.getCrmBoard(t, acme.org.id);
    assert.equal(board.deals.length, 0, 'reinstalado depois da limpeza: vazio');
  });

  test('app reinstalado no prazo não é apagado; rodada sem nada vencido não faz nada', async () => {
    const { env, tokens, acme } = await world();
    const t = tokens[OWNER];
    await env.gs.setOrgApps(t, acme.org.id, ['projetos']);
    env.state.clockOffset = 10 * DAY;
    await env.gs.setOrgApps(t, acme.org.id, ['projetos', 'crm']);
    env.state.clockOffset = 40 * DAY;
    await purgeAll(env, {});
    assert.equal(byOrg(env, 'crm_oportunidades', acme.org.id).length, 1, 'CRM voltou a tempo: intacto');
    assert.equal(byOrg(env, 'contatos', acme.org.id).length, 0, 'Contatos venceu: apagado');
  });
});
