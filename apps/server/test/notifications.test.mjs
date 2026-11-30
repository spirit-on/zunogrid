import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const sub = (email) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${email}`, keys: { p256dh: 'BEl6', auth: 'YXV0aA' } });

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  for (const email of [ANA, BIA]) await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role: 'EDITOR', apps: {} });
  const t = (email) => tokens[email];
  return { ...ctx, org, t };
}

describe('notificações', () => {
  test('Kanban: atribuir e comentar caem na central e no push; preferências desligam o push; marcar como lida', async () => {
    const { env, org, t } = await setup();
    await env.gs.savePushSubscription(t(BIA), sub(BIA));
    const project = await env.gs.createProject(t(OWNER), org.id, { name: 'Portal', key: 'PORTAL', logo: null });
    const item = await env.gs.createKanbanItem(t(ANA), project.id, { typeId: 'task', title: 'Tela de login', assignee: BIA });

    const page = await env.gs.getNotifications(t(BIA), null);
    assert.equal(page.unread, 1);
    assert.equal(page.items[0].kind, 'projetos');
    assert.match(page.items[0].title, /atribuiu um item/);
    assert.equal(page.items[0].path, `/o/ACME/projetos/PORTAL/itens/${item.key}`);
    assert.equal(page.items[0].orgName, 'Acme');
    assert.ok(page.pushKey);
    assert.equal(env.state.pushes.length, 1);
    assert.ok(env.state.live.get(page.liveKey).versao);
    assert.equal(env.state.live.get(page.liveKey).dono, BIA);
    assert.match(env.state.live.get(page.liveKey).ultimo.title, /atribuiu um item/, 'o app de desktop avisa pelo canal');
    assert.equal((await env.gs.getNotifications(t(ANA), null)).items.length, 0, 'quem fez não é avisado');

    // Sem push do Kanban: continua na central, sem push.
    await env.gs.setNotificationPrefs(t(BIA), { push: { projetos: false } });
    assert.equal((await env.gs.getNotifications(t(BIA), null)).prefs.push.projetos, false);
    await env.gs.addKanbanComment(t(ANA), item.id, 'Pode olhar?', []);
    assert.equal(env.state.pushes.length, 1);
    const after = await env.gs.getNotifications(t(BIA), null);
    assert.equal(after.unread, 2);

    await env.gs.markNotificationsRead(t(ANA), [after.items[0].id]);
    assert.equal((await env.gs.getNotifications(t(BIA), null)).unread, 2, 'só marca as próprias');
    await env.gs.markNotificationsRead(t(BIA), [after.items[0].id]);
    assert.equal((await env.gs.getNotifications(t(BIA), null)).unread, 1);
    await env.gs.markNotificationsRead(t(BIA), null);
    assert.equal((await env.gs.getNotifications(t(BIA), null)).unread, 0);
    assert.equal(await env.gs.sendTestNotification(t(BIA)), 1);
  });

  test('RH: pedido avisa a gestora, decisão avisa a pessoa; limpeza dos meses antigos', async () => {
    const { env, org, t } = await setup();
    const person = (input) =>
      env.gs.saveHrPerson(t(OWNER), org.id, { id: null, name: 'x', email: null, jobTitle: '', department: '', departmentId: null, branchId: null, managerId: null, startDate: null, birthday: null, phone: '', location: '', contract: 'CLT', active: true, endDate: null, allocations: [], personal: null, professional: null, ...input });
    const ana = await person({ name: 'Ana', email: ANA });
    await person({ name: 'Bia', email: BIA, managerId: ana.id });
    const absence = await env.gs.requestHrAbsence(t(BIA), org.id, { personId: null, type: 'FERIAS', start: '2027-01-10', end: '2027-01-20', note: '' });
    assert.match((await env.gs.getNotifications(t(ANA), null)).items[0].title, /Bia pediu férias/);
    await env.gs.decideHrAbsence(t(ANA), absence.id, true, '');
    assert.match((await env.gs.getNotifications(t(BIA), null)).items[0].title, /aprovada/);

    // Cinco meses depois, a limpeza tira as antigas.
    env.state.clockOffset = 5 * 31 * 24 * 60 * 60 * 1000;
    const { runChatTasks, runCall } = await import('../.test-build/server.mjs');
    await runCall(env.mem.platform, null, () => runChatTasks());
    assert.equal(env.mem.collections.get('notificacoes')?.size ?? 0, 0);
  });
});
