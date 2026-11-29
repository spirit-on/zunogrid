import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cycleElapsed, krProgress, objectiveProgress } from '../.test-build/server.mjs';
import { loggedIn, purge, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com'; // Editor
const BIA = 'bia@exemplo.com'; // Editor
const GERENTE = 'gerente@exemplo.com'; // Administrador do app
const VIEWER = 'leitor@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: GERENTE, nome: 'Gerente' },
    { email: VIEWER, nome: 'Leitor' },
    { email: OUTSIDER, nome: 'De Fora' },
  ]);
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  const org = await withApps(env, tokens[OWNER], created);
  for (const [email, role, apps] of [[ANA, 'EDITOR', {}], [BIA, 'EDITOR', {}], [GERENTE, 'EDITOR', { okrs: 'ADMIN' }], [VIEWER, 'VIEWER', {}]]) {
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role, apps });
  }
  const t = (email) => tokens[email];
  const cycle = await env.gs.saveOkrCycle(t(GERENTE), org.id, { id: '', name: '2027 · 1º tri', start: '2027-01-01', end: '2027-03-31' });
  const objective = (email, input = {}) =>
    env.gs.createOkrObjective(t(email), org.id, { cycleId: cycle.id, title: 'Crescer', description: '', level: 'COMPANY', team: '', owner: null, parentId: null, initiatives: [], ...input });
  const kr = (email, objectiveId, input = {}, krId = null) =>
    env.gs.saveOkrKeyResult(t(email), objectiveId, krId, { title: 'Clientes', metric: 'NUMBER', startValue: 10, target: 30, unit: 'clientes', owner: null, ...input });
  return { ...ctx, org, t, cycle, objective, kr };
}

describe('okrs: contas', () => {
  test('progresso do KR (subir, reduzir, marco), do objetivo e do ciclo', () => {
    assert.equal(krProgress({ metric: 'NUMBER', startValue: 10, target: 30, current: 20 }), 0.5);
    assert.equal(krProgress({ metric: 'NUMBER', startValue: 10, target: 30, current: 50 }), 1, 'passou da meta: 100%');
    assert.equal(krProgress({ metric: 'PERCENT', startValue: 40, target: 10, current: 25 }), 0.5, 'reduzir também conta');
    assert.equal(krProgress({ metric: 'MILESTONE', startValue: 0, target: 1, current: 1 }), 1);
    assert.equal(objectiveProgress({ keyResults: [{ metric: 'MILESTONE', startValue: 0, target: 1, current: 0 }, { metric: 'NUMBER', startValue: 0, target: 10, current: 10 }] }), 0.5);
    assert.equal(objectiveProgress({ keyResults: [] }), 0);
    assert.ok(Math.abs(cycleElapsed({ start: '2027-01-01', end: '2027-01-31' }, '2027-01-16') - 0.5) < 0.03);
  });
});

describe('okrs: objetivos, KRs e check-ins', () => {
  test('Editor cria, só quem pode edita; check-in de qualquer Editor; Leitor só vê', async () => {
    const { env, org, t, objective, kr } = await setup();
    const company = await objective(ANA, { title: 'Ser referência', owner: BIA });
    await assert.rejects(() => objective(VIEWER));
    await assert.rejects(() => env.gs.getOkrs(t(OUTSIDER), org.id), /não encontrada/);
    const withKr = await kr(ANA, company.id);
    const krId = withKr.keyResults[0].id;
    assert.equal(withKr.keyResults[0].current, 10, 'nasce no valor inicial');
    await assert.rejects(() => kr(ANA, company.id, { target: 10 }), /diferente do valor inicial/);

    // Bia é dona: edita. Gerente (Administrador) também. Outro Editor não.
    await env.gs.updateOkrObjective(t(BIA), company.id, { ...company, title: 'Ser a referência' });
    const team = await objective(GERENTE, { title: 'Time de vendas', level: 'TEAM', team: 'Vendas', parentId: company.id });
    await assert.rejects(() => env.gs.updateOkrObjective(t(ANA), team.id, { ...team, title: 'x' }), /Só quem criou/);
    await assert.rejects(() => env.gs.updateOkrObjective(t(GERENTE), company.id, { ...company, parentId: team.id }), /alinhar a ele mesmo/);

    const detail = await env.gs.checkInOkr(t(BIA), krId, { value: 20, confidence: 'AT_RISK', note: 'Metade' });
    assert.equal(detail.objective.keyResults[0].current, 20);
    assert.equal(detail.objective.keyResults[0].confidence, 'AT_RISK');
    assert.equal(detail.checkIns[0].authorName, 'Bia');
    await assert.rejects(() => env.gs.checkInOkr(t(VIEWER), krId, { value: 1, confidence: 'ON_TRACK', note: '' }));

    const overview = await env.gs.getOkrs(t(VIEWER), org.id);
    assert.equal(overview.objectives.length, 2);
    assert.equal(overview.objectives.find((o) => o.id === team.id).parentId, company.id);
    assert.equal(overview.objectives[0].canEdit, false, 'Leitor não edita');

    // Excluir o de cima: o alinhado fica, sem pai; KRs e check-ins saem.
    await env.gs.deleteOkrObjective(t(ANA), company.id);
    const after = await env.gs.getOkrs(t(ANA), org.id);
    assert.equal(after.objectives.length, 1);
    assert.equal(after.objectives[0].parentId, null);
    assert.equal(env.mem.collections.get('okr_checkins')?.size ?? 0, 0);
  });

  test('ciclos: só o Administrador; ciclo com objetivos não sai; limpeza ao desinstalar', async () => {
    const { env, org, t, cycle, objective } = await setup();
    await assert.rejects(() => env.gs.saveOkrCycle(t(ANA), org.id, { id: '', name: 'x', start: '2027-01-01', end: '2027-02-01' }));
    await assert.rejects(() => env.gs.saveOkrCycle(t(GERENTE), org.id, { id: '', name: 'x', start: '2027-02-01', end: '2027-01-01' }), /termina antes/);
    await objective(ANA);
    await assert.rejects(() => env.gs.deleteOkrCycle(t(GERENTE), cycle.id), /tem objetivos/);
    const other = await env.gs.saveOkrCycle(t(GERENTE), org.id, { id: '', name: '2º tri', start: '2027-04-01', end: '2027-06-30' });
    await env.gs.deleteOkrCycle(t(GERENTE), other.id);
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'okrs'));
    env.state.clockOffset = 31 * 24 * 60 * 60 * 1000;
    await purge(env);
    for (const name of ['okr_ciclos', 'okr_objetivos', 'okr_krs', 'okr_checkins']) assert.equal(env.mem.collections.get(name)?.size ?? 0, 0, name);
  });
});
