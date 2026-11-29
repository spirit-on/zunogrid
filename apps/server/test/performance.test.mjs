import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, purge, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com'; // gestora da Bia
const BIA = 'bia@exemplo.com';
const CAIO = 'caio@exemplo.com'; // colega (Leitor)
const GERENTE = 'gerente@exemplo.com'; // Administrador do Desempenho e do RH
const OUTSIDER = 'fora@exemplo.com';
const ALL = { pillars: {}, goals: {}, strengths: '', improvements: '', overall: null, submitted: false, submittedAt: '' };

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: CAIO, nome: 'Caio' },
    { email: GERENTE, nome: 'Gerente' },
    { email: OUTSIDER, nome: 'Fora' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  for (const email of [ANA, BIA]) await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: CAIO, role: 'VIEWER', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: GERENTE, role: 'EDITOR', apps: { rh: 'ADMIN', desempenho: 'ADMIN' } });
  const t = (email) => tokens[email];
  const person = (input) =>
    env.gs.saveHrPerson(t(GERENTE), org.id, { id: null, name: 'x', email: null, jobTitle: '', department: '', departmentId: null, branchId: null, managerId: null, startDate: null, birthday: null, phone: '', location: '', contract: 'CLT', active: true, endDate: null, allocations: [], personal: null, professional: null, ...input });
  const ana = await person({ name: 'Ana', email: ANA });
  const bia = await person({ name: 'Bia', email: BIA, managerId: ana.id });
  const caio = await person({ name: 'Caio', email: CAIO, managerId: ana.id });
  return { ...ctx, org, t, ana, bia, caio };
}

describe('desempenho: ciclo 180°', () => {
  test('metas da pessoa, autoavaliação e gestor; sigilo até encerrar', async () => {
    const { env, org, t, bia } = await setup();
    await assert.rejects(() => env.gs.savePerfCycle(t(ANA), org.id, { id: null, name: '2027', start: '2027-01-01', end: '2027-06-30', pillars: [] }));
    const cycle = await env.gs.savePerfCycle(t(GERENTE), org.id, { id: null, name: '2027.1', start: '2027-01-01', end: '2027-06-30', pillars: ['Entrega', 'Colaboração'] });
    assert.equal(cycle.status, 'DRAFT');
    assert.equal((await env.gs.getPerformance(t(BIA), org.id)).cycles.length, 0, 'rascunho só o Administrador vê');

    const opened = await env.gs.setPerfCycleStatus(t(GERENTE), cycle.id, 'GOALS');
    assert.equal(opened.reviews.length, 3);
    const home = await env.gs.getPerformance(t(BIA), org.id);
    const reviewId = home.mine[0].id;
    assert.equal((await env.gs.getPerformance(t(ANA), org.id)).team.length, 2, 'a gestora vê a equipe');
    await assert.rejects(() => env.gs.getPerfReview(t(CAIO), reviewId), /não encontrada/, 'colega não vê');

    const goals = await env.gs.savePerfGoals(t(BIA), reviewId, [{ id: '', title: 'Lançar o app', description: '' }, { id: '', title: '  ', description: '' }]);
    assert.equal(goals.goalList.length, 1);
    const goalId = goals.goalList[0].id;
    await assert.rejects(() => env.gs.savePerfEvaluation(t(BIA), reviewId, 'SELF', ALL, false), /fechada/);

    await env.gs.setPerfCycleStatus(t(GERENTE), cycle.id, 'REVIEW');
    await assert.rejects(() => env.gs.savePerfGoals(t(BIA), reviewId, []), /etapa de metas/);
    await assert.rejects(() => env.gs.setPerfCycleStatus(t(GERENTE), cycle.id, 'DRAFT'), /rascunho/);
    await assert.rejects(() => env.gs.savePerfEvaluation(t(BIA), reviewId, 'SELF', { ...ALL, pillars: { Entrega: 'SUPERA' } }, true), /cada pilar/);
    const full = { ...ALL, pillars: { Entrega: 'SUPERA', Colaboração: 'ATENDE' }, goals: { [goalId]: 'ATENDE' }, overall: 'SUPERA', strengths: 'Entrego rápido' };
    await assert.rejects(() => env.gs.savePerfEvaluation(t(BIA), reviewId, 'MANAGER', full, false), /gestor da pessoa/);

    // Rascunho da gestora não aparece para a Bia; autoavaliação só aparece para a gestora depois de enviada.
    await env.gs.savePerfEvaluation(t(BIA), reviewId, 'SELF', full, false);
    assert.equal((await env.gs.getPerfReview(t(ANA), reviewId)).self, null);
    await env.gs.savePerfEvaluation(t(BIA), reviewId, 'SELF', full, true);
    assert.equal((await env.gs.getPerfReview(t(ANA), reviewId)).self.strengths, 'Entrego rápido');
    await assert.rejects(() => env.gs.savePerfEvaluation(t(BIA), reviewId, 'SELF', full, false), /já foi enviada/);

    await env.gs.savePerfEvaluation(t(ANA), reviewId, 'MANAGER', { ...full, overall: 'ATENDE', improvements: 'Documentar mais' }, true);
    const before = await env.gs.getPerfReview(t(BIA), reviewId);
    assert.equal(before.manager, null, 'a pessoa só vê ao encerrar');
    assert.equal(before.result, null);
    assert.equal((await env.gs.getPerfReview(t(GERENTE), reviewId)).result, 'ATENDE');

    await env.gs.setPerfCycleStatus(t(GERENTE), cycle.id, 'CLOSED');
    const after = await env.gs.getPerfReview(t(BIA), reviewId);
    assert.equal(after.manager.improvements, 'Documentar mais');
    assert.equal(after.result, 'ATENDE');
    await assert.rejects(() => env.gs.savePerfCycle(t(GERENTE), org.id, { ...cycle, pillars: ['Outro'] }), /pilares não mudam/);
    assert.equal((await env.gs.getPerfPerson(t(BIA), bia.id)).reviews[0].result, 'ATENDE');
    assert.equal((await env.gs.getPerfPerson(t(CAIO), bia.id)).reviews.length, 0);
  });
});

describe('desempenho: feedback', () => {
  test('elogio público, melhoria sempre privada, Client input do Editor, pedidos de feedback', async () => {
    const { env, org, t, bia, caio, ana } = await setup();
    await assert.rejects(() => env.gs.givePerfFeedback(t(BIA), org.id, { personId: bia.id, kind: 'PRAISE', text: 'eu', visibility: 'PUBLIC', clientName: '', clientCompany: '', requestId: null }), /outra pessoa/);
    const praise = await env.gs.givePerfFeedback(t(CAIO), org.id, { personId: bia.id, kind: 'PRAISE', text: 'Mandou bem', visibility: 'PUBLIC', clientName: '', clientCompany: '', requestId: null });
    const improve = await env.gs.givePerfFeedback(t(CAIO), org.id, { personId: bia.id, kind: 'IMPROVE', text: 'Atrasou', visibility: 'PUBLIC', clientName: '', clientCompany: '', requestId: null });
    assert.equal(improve.visibility, 'PRIVATE', 'melhoria nunca é pública');
    await assert.rejects(() => env.gs.givePerfFeedback(t(CAIO), org.id, { personId: bia.id, kind: 'CLIENT', text: 'Ótima', visibility: 'PUBLIC', clientName: 'João', clientCompany: 'Cliente SA', requestId: null }), /permissão/);
    await assert.rejects(() => env.gs.givePerfFeedback(t(ANA), org.id, { personId: bia.id, kind: 'CLIENT', text: 'Ótima', visibility: 'PUBLIC', clientName: '', clientCompany: '', requestId: null }), /cliente/);
    await env.gs.givePerfFeedback(t(ANA), org.id, { personId: bia.id, kind: 'CLIENT', text: 'Ótima', visibility: 'PUBLIC', clientName: 'João', clientCompany: 'Cliente SA', requestId: null });

    // Colega (que não escreveu) vê só os públicos; a gestora e a Bia veem tudo.
    const outsiderView = await env.gs.getPerfPerson(t(GERENTE), bia.id);
    assert.equal(outsiderView.feedbacks.length, 3);
    const req = await env.gs.requestPerfFeedback(t(BIA), org.id, [caio.id, ana.id, bia.id], 'Como fui no projeto?');
    assert.equal(req.asked.length, 2, 'não pede a si mesma');
    assert.equal((await env.gs.getPerformance(t(CAIO), org.id)).requestsToMe.length, 1);
    await env.gs.givePerfFeedback(t(CAIO), org.id, { personId: bia.id, kind: 'PRAISE', text: 'Foi ótima', visibility: 'PRIVATE', clientName: '', clientCompany: '', requestId: req.id });
    await assert.rejects(() => env.gs.givePerfFeedback(t(CAIO), org.id, { personId: bia.id, kind: 'PRAISE', text: 'de novo', visibility: 'PRIVATE', clientName: '', clientCompany: '', requestId: req.id }), /já respondeu/);
    assert.equal((await env.gs.getPerformance(t(CAIO), org.id)).requestsToMe.length, 0);
    await env.gs.dismissPerfRequest(t(ANA), req.id);
    assert.equal((await env.gs.getPerformance(t(BIA), org.id)).myRequests[0].asked.length, 1, 'quem dispensa sai da lista');

    const biaHome = await env.gs.getPerformance(t(BIA), org.id);
    assert.equal(biaHome.received.length, 4);
    await assert.rejects(() => env.gs.deletePerfFeedback(t(BIA), praise.id), /Só quem escreveu/);
    await env.gs.deletePerfFeedback(t(CAIO), praise.id);
    await assert.rejects(() => env.gs.getPerformance(t(OUTSIDER), org.id), /não encontrada/);
  });

  test('sem RH não funciona; limpeza ao desinstalar', async () => {
    const { env, org, t, bia } = await setup();
    await env.gs.givePerfFeedback(t(ANA), org.id, { personId: bia.id, kind: 'PRAISE', text: 'ok', visibility: 'PUBLIC', clientName: '', clientCompany: '', requestId: null });
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'rh'));
    assert.equal((await env.gs.getPerformance(t(BIA), org.id)).hasHr, false);
    await assert.rejects(() => env.gs.requestPerfFeedback(t(BIA), org.id, [], ''), /instale o RH/);
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'rh' && a !== 'desempenho'));
    env.state.clockOffset = 31 * 24 * 60 * 60 * 1000;
    await purge(env);
    assert.equal(env.mem.collections.get('desempenho_feedbacks')?.size ?? 0, 0);
  });
});

describe('desempenho: loja', () => {
  test('instalar o Desempenho leva o RH junto', async () => {
    const { env, tokens } = await (await import('./helpers.mjs')).loggedIn([{ email: OWNER, nome: 'Dona', papel: 'OWNER' }]);
    const org = await env.gs.createOrganization(tokens[OWNER], { name: 'Beta', key: 'BETA', logo: null });
    const after = await env.gs.setOrgApps(tokens[OWNER], org.id, ['desempenho']);
    assert.deepEqual([...after.apps].sort(), ['desempenho', 'rh']);
  });
});
