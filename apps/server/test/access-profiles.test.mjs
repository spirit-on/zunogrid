import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const DEV = 'dev@exemplo.com';
const VENDAS = 'vendas@exemplo.com';
const ADMIN = 'admin@exemplo.com';

describe('perfis de acesso', () => {
  test('perfil esconde e bloqueia apps; exceção do membro vale por cima; admin da org vê tudo; excluir perfil libera', async () => {
    const { env, tokens } = await loggedIn([
      { email: OWNER, nome: 'Dona', papel: 'OWNER' },
      { email: DEV, nome: 'Dev' },
      { email: VENDAS, nome: 'Vendas' },
      { email: ADMIN, nome: 'Admin' },
    ]);
    const t = (e) => tokens[e];
    const org = await withApps(env, t(OWNER), await env.gs.createOrganization(t(OWNER), { name: 'Acme', key: 'ACME', logo: null }));
    await assert.rejects(() => env.gs.saveAccessProfile(t(DEV), org.id, { id: null, name: 'Dev', description: '', defaultAccess: 'EDITOR', apps: {} }));

    const dev = await env.gs.saveAccessProfile(t(OWNER), org.id, { id: null, name: 'Desenvolvedor', description: 'Time de tecnologia', defaultAccess: 'EDITOR', apps: { crm: 'NONE', contatos: 'NONE', rh: 'VIEWER' } });
    assert.equal(dev.defaultAccess, 'EDITOR');
    assert.deepEqual(dev.apps, { crm: 'NONE', contatos: 'NONE', rh: 'VIEWER' });
    await assert.rejects(() => env.gs.saveAccessProfile(t(OWNER), org.id, { id: null, name: 'desenvolvedor', description: '', defaultAccess: 'NONE', apps: {} }), /Já existe/);
    const comercial = await env.gs.saveAccessProfile(t(OWNER), org.id, { id: null, name: 'Comercial', description: '', defaultAccess: 'NONE', apps: { crm: 'EDITOR', contatos: 'EDITOR', conversas: 'EDITOR' } });

    await env.gs.setOrgMember(t(OWNER), org.id, { email: DEV, role: 'EDITOR', apps: { okrs: 'NONE' }, profileId: dev.id });
    await env.gs.setOrgMember(t(OWNER), org.id, { email: VENDAS, role: 'EDITOR', apps: {}, profileId: comercial.id });
    await env.gs.setOrgMember(t(OWNER), org.id, { email: ADMIN, role: 'ADMIN', apps: {}, profileId: comercial.id });
    await assert.rejects(() => env.gs.setOrgMember(t(OWNER), org.id, { email: DEV, role: 'EDITOR', apps: {}, profileId: 'nao-existe' }), /Perfil/);

    const seenByDev = (await env.gs.listOrganizations(t(DEV)))[0];
    assert.deepEqual([...seenByDev.blockedApps].sort(), ['contatos', 'crm', 'okrs']);
    assert.equal(seenByDev.appRoles.rh, 'VIEWER');
    assert.equal(seenByDev.appRoles.projetos, 'EDITOR');
    await assert.rejects(() => env.gs.getCrmBoard(t(DEV), org.id), /não tem acesso ao app CRM/);
    await assert.rejects(() => env.gs.getOkrs(t(DEV), org.id), /não tem acesso/);

    const seenBySales = (await env.gs.listOrganizations(t(VENDAS)))[0];
    assert.ok(seenBySales.blockedApps.includes('projetos') && !seenBySales.blockedApps.includes('crm'));
    assert.ok((await env.gs.getCrmBoard(t(VENDAS), org.id)).stages.length > 0);
    assert.deepEqual((await env.gs.listOrganizations(t(ADMIN)))[0].blockedApps, [], 'admin da org vê tudo');

    // Quem está sem acesso não recebe aviso do app.
    const project = await env.gs.createProject(t(OWNER), org.id, { name: 'Portal', key: 'PORTAL', logo: null });
    await env.gs.createKanbanItem(t(DEV), project.id, { typeId: 'task', title: 'x', assignee: DEV });
    await assert.rejects(() => env.gs.createKanbanItem(t(VENDAS), project.id, { typeId: 'task', title: 'x', assignee: null }), /não encontrado|não tem acesso/);

    const profiles = await env.gs.listAccessProfiles(t(OWNER), org.id);
    assert.equal(profiles.find((p) => p.id === comercial.id).members, 2);
    await env.gs.deleteAccessProfile(t(OWNER), org.id, comercial.id);
    assert.deepEqual((await env.gs.listOrganizations(t(VENDAS)))[0].blockedApps, [], 'sem perfil, volta ao papel padrão');
    assert.equal((await env.gs.listOrgMembers(t(OWNER), org.id)).find((m) => m.email === VENDAS).profileId, null);
  });
});
