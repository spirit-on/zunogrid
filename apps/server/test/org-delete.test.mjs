import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ADMIN = 'admin@exemplo.com'; // admin da org
const ANA = 'ana@exemplo.com';

describe('excluir organização', () => {
  test('só quem gerencia, com a chave; some na hora; apaga tudo da org e só dela; a chave fica livre', async () => {
    const { env, tokens } = await loggedIn([
      { email: OWNER, nome: 'Dona', papel: 'OWNER' },
      { email: ADMIN, nome: 'Admin' },
      { email: ANA, nome: 'Ana' },
    ]);
    const t = (e) => tokens[e];
    const org = await withApps(env, t(OWNER), await env.gs.createOrganization(t(OWNER), { name: 'Acme', key: 'ACME', logo: null }));
    const other = await withApps(env, t(OWNER), await env.gs.createOrganization(t(OWNER), { name: 'Beta', key: 'BETA', logo: null }));
    await env.gs.setOrgMember(t(OWNER), org.id, { email: ADMIN, role: 'ADMIN', apps: {} });
    await env.gs.setOrgMember(t(OWNER), org.id, { email: ANA, role: 'EDITOR', apps: {} });
    await env.gs.setOrgMember(t(OWNER), other.id, { email: ANA, role: 'EDITOR', apps: {} });

    // Dados em vários apps das duas orgs.
    for (const o of [org, other]) {
      const project = await env.gs.createProject(t(OWNER), o.id, { name: 'Portal', key: 'PORTAL', logo: null });
      await env.gs.createKanbanItem(t(ANA), project.id, { typeId: 'task', title: 'Item', assignee: ANA });
      const channel = await env.gs.createChatChannel(t(ANA), o.id, { name: 'geral', description: '', private: false, members: [] });
      await env.gs.sendChatMessage(t(ANA), channel.id, { text: 'oi', replyTo: null, mentions: [], attachments: [] }, -1);
      await env.gs.saveHrPerson(t(OWNER), o.id, { id: null, name: 'Ana', email: ANA, jobTitle: '', department: '', departmentId: null, branchId: null, managerId: null, startDate: null, birthday: null, phone: '', location: '', contract: 'CLT', active: true, endDate: null, allocations: [], personal: null, professional: null });
      await env.gs.createFeedPost(t(ANA), o.id, { text: 'Olá', mentions: [], mentionAll: false, media: [] });
    }

    await assert.rejects(() => env.gs.deleteOrganization(t(ANA), org.id, 'ACME'), /permissão/);
    await assert.rejects(() => env.gs.deleteOrganization(t(ADMIN), org.id, 'ACM'), /digite a chave/);
    await env.gs.deleteOrganization(t(ADMIN), org.id, 'acme');

    assert.deepEqual((await env.gs.listOrganizations(t(ANA))).map((o) => o.key), ['BETA']);
    await assert.rejects(() => env.gs.getHr(t(ANA), org.id, 2027), /não encontrada/);

    // Nenhum documento com o org_id dela em lugar nenhum; os da outra org continuam.
    let others = 0;
    for (const [name, docs] of env.mem.collections) {
      for (const [, data] of docs) {
        assert.notEqual(data.org_id, org.id, `sobrou em ${name}`);
        if (data.org_id === other.id) others++;
      }
    }
    assert.ok(others >= 8, `a outra org fica intacta (${others})`);
    assert.equal(env.mem.collections.get('organizacoes').has(org.id), false, 'o documento da org sai por último');
    const leftLive = [...env.state.live.keys()].filter((k) => k.includes(org.id));
    assert.deepEqual(leftLive, [], 'canais ao vivo da org saem');

    const again = await env.gs.createOrganization(t(OWNER), { name: 'Acme 2', key: 'ACME', logo: null });
    assert.equal(again.key, 'ACME', 'a chave fica livre');
  });
});
