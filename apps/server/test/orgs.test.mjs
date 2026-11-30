import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { describe, test } from 'node:test';
import { loggedIn, setUserField, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ADMIN = 'admin@exemplo.com';
const MEMBER = 'membro@exemplo.com';

const ORG_ADMIN = 'gerente@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

/** OWNER e ADMIN globais; gerente (admin da org) e membro comum; alguém de fora de todas as orgs. */
async function team() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ADMIN, nome: 'Admin', ativo: 'SIM', papel: 'admin' },
    { email: ORG_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: MEMBER, nome: 'Membro', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  return ctx;
}

/** Cria a org ACME (pela dona) com o gerente como ADMIN e o membro como MEMBER. */
async function acme({ bare = false } = {}) {
  const ctx = await team();
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme Ltda', key: 'ACME', logo: null });
  const org = bare ? created : await withApps(env, tokens[OWNER], created);
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'MEMBER' });
  return { ...ctx, org };
}

const CONTACT = {
  kind: 'PERSON', name: 'Fulana', email: '', phone: '', companyId: null, jobTitle: '', document: '', stateRegistration: '',
  municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '',
  state: '', country: '', tags: [], notes: '', photo: null,
};

const entity = (name, key, logo = null) => ({ name, key, logo });

/** PNG 1x1 válido como data URL. */
function tinyPng() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from([0, 91, 31, 166, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}
function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

describe('papéis', () => {
  test('papel vem da planilha (OWNER/ADMIN em qualquer caixa; vazio ou outro valor = MEMBER)', async () => {
    const { env, tokens } = await loggedIn([
      { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
      { email: ADMIN, nome: 'Admin', ativo: 'SIM', papel: 'admin' },
      { email: MEMBER, nome: 'Membro', ativo: 'SIM', papel: 'chefe' },
    ]);
    assert.equal((await env.gs.getSession(tokens[OWNER])).user.role, 'OWNER');
    assert.equal((await env.gs.getSession(tokens[ADMIN])).user.role, 'ADMIN');
    assert.equal((await env.gs.getSession(tokens[MEMBER])).user.role, 'MEMBER');
  });
});

describe('organizações', () => {
  test('só OWNER/ADMIN global cria e edita organizações', async () => {
    const { env, tokens } = await team();
    const org = await env.gs.createOrganization(tokens[ADMIN], entity('Acme Ltda', 'acme'));
    assert.equal(org.key, 'ACME');
    assert.equal(org.myRole, null, 'quem cria não vira membro automaticamente');
    assert.equal(org.canManage, true);
    for (const who of [MEMBER, ORG_ADMIN]) {
      await assert.rejects(() => env.gs.createOrganization(tokens[who], entity('Pirata', 'PIR')), /não tem permissão/);
      await assert.rejects(() => env.gs.updateOrganization(tokens[who], org.id, entity('Pirata', 'PIR')), /não tem permissão/);
    }
    const edited = await env.gs.updateOrganization(tokens[OWNER], org.id, entity('Acme S.A.', 'ACME', tinyPng()));
    assert.equal(edited.name, 'Acme S.A.');
    assert.equal(edited.id, org.id);
    assert.ok(edited.logo.startsWith('data:image/png;base64,'));
  });

  test('chave de organização é única no Zunogrid', async () => {
    const { env, tokens } = await team();
    const a = await env.gs.createOrganization(tokens[OWNER], entity('Acme', 'ACME'));
    const b = await env.gs.createOrganization(tokens[OWNER], entity('Beta', 'BETA'));
    await assert.rejects(() => env.gs.createOrganization(tokens[OWNER], entity('Outra', 'acme')), /Já existe uma organização com a chave ACME/);
    await assert.rejects(() => env.gs.updateOrganization(tokens[OWNER], b.id, entity('Beta', 'ACME')), /Já existe uma organização/);
    await env.gs.updateOrganization(tokens[OWNER], a.id, entity('Acme 2', 'ACME')); // manter a própria chave pode
  });

  test('cada um vê só as organizações de que é membro; OWNER/ADMIN global vê todas', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.createOrganization(tokens[OWNER], entity('Beta', 'BETA'));
    assert.deepEqual((await env.gs.listOrganizations(tokens[OWNER])).map((o) => o.key), ['ACME', 'BETA']);
    assert.deepEqual((await env.gs.listOrganizations(tokens[ADMIN])).map((o) => o.key), ['ACME', 'BETA']);
    const [forAdmin] = await env.gs.listOrganizations(tokens[ORG_ADMIN]);
    assert.deepEqual([forAdmin.key, forAdmin.myRole, forAdmin.canManage], ['ACME', 'ADMIN', true]);
    const [forMember] = await env.gs.listOrganizations(tokens[MEMBER]);
    assert.deepEqual([forMember.key, forMember.myRole, forMember.canManage], ['ACME', 'EDITOR', false]);
    assert.deepEqual([...await env.gs.listOrganizations(tokens[OUTSIDER])], []);
    await assert.rejects(() => env.gs.listProjects(tokens[OUTSIDER], org.id), /^Error: Organização não encontrada\.$/);
  });

  test('sem sessão, nada funciona e a mensagem é a de sessão expirada', async () => {
    const { env, org } = await acme();
    for (const call of [
      () => env.gs.listOrganizations('x'),
      () => env.gs.createOrganization(undefined, entity('A', 'AA')),
      () => env.gs.listProjects('', org.id),
      () => env.gs.listOrgMembers('x', org.id),
    ]) {
      await assert.rejects(call, /^Error: Sua sessão expirou\. Entre de novo\.$/);
    }
  });
});

describe('apps da organização', () => {
  const ALL = ['projetos', 'contatos', 'crm', 'formularios', 'produtos', 'financeiro', 'rh', 'desempenho', 'flow', 'agenda', 'documentos', 'conversas', 'reunioes', 'okrs', 'assinar', 'roleta', 'retro', 'poker', 'quiz'];
  const DAY = 24 * 60 * 60 * 1000;
  const orgDoc = (env) => [...env.mem.collections.get('organizacoes').values()][0];
  /** Org no modelo antigo (antes desta mudança): guardava só os desligados. */
  const legacy = (env, off) => Object.assign(orgDoc(env), { apps_modelo: '', apps_instalados: '', apps_remocao: '', apps_desligados: off });

  test('organização nasce sem nenhum app instalado', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    assert.deepEqual([...org.apps], []);
    assert.deepEqual({ ...org.appRemovals }, {});
    assert.deepEqual([...(await env.gs.listOrganizations(tokens[MEMBER]))[0].apps], []);
    await assert.rejects(() => env.gs.listContacts(tokens[MEMBER], org.id), /não está instalado/);
  });

  test('admin da org instala e desinstala; membro comum e quem é de fora não', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    const updated = await env.gs.setOrgApps(tokens[ORG_ADMIN], org.id, ['crm', 'projetos', 'crm']);
    assert.deepEqual([...updated.apps], ['projetos', 'crm'], 'na ordem do catálogo, sem repetir');
    assert.deepEqual({ ...updated.appRemovals }, {}, 'instalar não agenda remoção');
    assert.deepEqual([...(await env.gs.listOrganizations(tokens[MEMBER]))[0].apps], ['projetos', 'crm']);
    await assert.rejects(() => env.gs.setOrgApps(tokens[MEMBER], org.id, []), /não tem permissão/);
    await assert.rejects(() => env.gs.setOrgApps(tokens[OUTSIDER], org.id, []), /Organização não encontrada/);
  });

  test('desinstalar agenda a remoção em 30 dias; reinstalar no prazo cancela e os dados continuam lá', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['contatos']);
    await env.gs.createContact(tokens[MEMBER], org.id, CONTACT);
    const before = Date.now();
    const off = await env.gs.setOrgApps(tokens[ORG_ADMIN], org.id, []);
    assert.deepEqual([...off.apps], []);
    const at = Date.parse(off.appRemovals.contatos);
    assert.ok(at >= before + 30 * DAY - 5000 && at <= Date.now() + 30 * DAY + 5000, off.appRemovals.contatos);
    await assert.rejects(() => env.gs.listContacts(tokens[MEMBER], org.id), /não está instalado/, 'no prazo ninguém acessa');
    env.state.clockOffset = 29 * DAY;
    const back = await env.gs.setOrgApps(tokens[ORG_ADMIN], org.id, ['contatos']);
    assert.deepEqual({ ...back.appRemovals }, {});
    assert.equal((await env.gs.listContacts(tokens[MEMBER], org.id)).length, 1);
  });

  test('depois do prazo, reinstalar espera a limpeza terminar', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['contatos']);
    await env.gs.setOrgApps(tokens[OWNER], org.id, []);
    env.state.clockOffset = 31 * DAY;
    await assert.rejects(() => env.gs.setOrgApps(tokens[OWNER], org.id, ['contatos']), /estão sendo apagados/);
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['crm']); // outro app instala normalmente
  });

  test('valida a lista de apps', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    for (const apps of [null, 'crm', ['crm', 'inventado'], [1]]) {
      await assert.rejects(() => env.gs.setOrgApps(tokens[OWNER], org.id, apps), /Lista de apps inválida/, JSON.stringify(apps));
    }
  });

  test('org do modelo antigo continua com os mesmos apps; a primeira gravação migra sem perder nenhum', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    legacy(env, ' CRM , app-que-nao-existe');
    const expected = ALL.filter((a) => a !== 'crm');
    assert.deepEqual([...(await env.gs.listOrganizations(tokens[MEMBER]))[0].apps], expected, 'app desconhecido é ignorado');
    const migrated = await env.gs.setOrgApps(tokens[OWNER], org.id, [...expected, 'crm']);
    assert.deepEqual([...migrated.apps], ALL);
    assert.equal(orgDoc(env).apps_modelo, '2');
    assert.deepEqual({ ...migrated.appRemovals }, {});
  });

  test('app que já estava desligado no modelo antigo não entra em remoção (os dados ficaram prometidos)', async () => {
    const { env, tokens, org } = await acme({ bare: true });
    legacy(env, 'crm');
    const migrated = await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos']);
    assert.deepEqual(Object.keys(migrated.appRemovals).sort(), ALL.filter((a) => a !== 'crm' && a !== 'projetos').sort(), 'só os que estavam instalados e saíram agora');
  });
});

describe('membros da organização', () => {
  test('admin da org e OWNER/ADMIN global gerenciam membros; membro comum e quem é de fora não', async () => {
    const { env, tokens, org } = await acme();
    const list = await env.gs.listOrgMembers(tokens[ORG_ADMIN], org.id);
    assert.deepEqual(list.map((m) => [m.email, m.name, m.role, m.active]), [
      [ORG_ADMIN, 'Gerente', 'ADMIN', true],
      [MEMBER, 'Membro', 'EDITOR', true],
    ]);
    await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: OUTSIDER, role: 'MEMBER' });
    assert.equal((await env.gs.listOrganizations(tokens[OUTSIDER])).length, 1, 'quem entra passa a ver a org');
    await assert.rejects(() => env.gs.listOrgMembers(tokens[MEMBER], org.id), /não tem permissão/);
    await assert.rejects(() => env.gs.setOrgMember(tokens[MEMBER], org.id, { email: MEMBER, role: 'ADMIN' }), /não tem permissão/);
    const other = await env.gs.createOrganization(tokens[OWNER], entity('Beta', 'BETA'));
    await assert.rejects(() => env.gs.setOrgMember(tokens[ORG_ADMIN], other.id, { email: ORG_ADMIN, role: 'ADMIN' }), /Organização não encontrada/);
  });

  test('mudar papel atualiza a mesma linha; remover tira o acesso na hora', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER.toUpperCase(), role: 'ADMIN' });
    assert.equal(env.records('membros_organizacao').filter((r) => r.email.toLowerCase() === MEMBER).length, 1);
    assert.equal((await env.gs.listOrganizations(tokens[MEMBER]))[0].canManage, true);
    await env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, MEMBER);
    assert.deepEqual([...await env.gs.listOrganizations(tokens[MEMBER])], []);
    await assert.rejects(() => env.gs.listProjects(tokens[MEMBER], org.id), /Organização não encontrada/);
  });

  test('valida e-mail e papel; usuário desativado aparece como inativo', async () => {
    const { env, tokens, org } = await acme();
    await assert.rejects(() => env.gs.setOrgMember(tokens[OWNER], org.id, { email: 'invalido', role: 'MEMBER' }), /e-mail válido/);
    await assert.rejects(() => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'OWNER' }), /Papel inválido/);
    setUserField(env, MEMBER, 'ativo', 'NAO');
    assert.equal((await env.gs.listOrgMembers(tokens[OWNER], org.id)).find((m) => m.email === MEMBER).active, false);
  });
});

describe('projetos', () => {
  test('Administrador do app Projetos (sem ser admin da org) cria e edita; Editor e Leitor só veem', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: OUTSIDER, role: 'VIEWER', apps: {} });
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { projetos: 'ADMIN' } });
    const p = await env.gs.createProject(tokens[MEMBER], org.id, entity('Vendas', 'VEND'));
    await env.gs.updateProject(tokens[MEMBER], p.id, entity('Vendas 2', 'VEND'));
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: {} });
    for (const who of [MEMBER, OUTSIDER]) {
      await assert.rejects(() => env.gs.createProject(tokens[who], org.id, entity('Pirata', 'PIR')), /não tem permissão/);
      await assert.rejects(() => env.gs.updateProject(tokens[who], p.id, entity('Pirata', 'PIR')), /não tem permissão/);
      assert.equal((await env.gs.listProjects(tokens[who], org.id)).length, 1);
    }
  });

  test('admin da org e OWNER/ADMIN global criam projetos; membro só vê', async () => {
    const { env, tokens, org } = await acme();
    const a = await env.gs.createProject(tokens[ORG_ADMIN], org.id, entity('Smart Hub Vendas', 'shv'));
    assert.equal(a.key, 'SHV');
    assert.equal(a.organizationId, org.id);
    await env.gs.createProject(tokens[ADMIN], org.id, entity('Marketing', 'MKT'));
    await assert.rejects(() => env.gs.createProject(tokens[MEMBER], org.id, entity('Pirata', 'PIR')), /não tem permissão/);
    await assert.rejects(() => env.gs.createProject(tokens[OUTSIDER], org.id, entity('Pirata', 'PIR')), /Organização não encontrada/);
    assert.deepEqual((await env.gs.listProjects(tokens[MEMBER], org.id)).map((p) => p.key), ['MKT', 'SHV']);
    assert.equal(env.records('projetos').find((r) => r.chave === 'SHV').criado_por, ORG_ADMIN);
  });

  test('projetos ficam separados por organização; a chave é única só dentro da org', async () => {
    const { env, tokens, org } = await acme();
    const beta = await env.gs.createOrganization(tokens[OWNER], entity('Beta', 'BETA'));
    await env.gs.createProject(tokens[OWNER], org.id, entity('Vendas', 'VEND'));
    await env.gs.createProject(tokens[OWNER], beta.id, entity('Vendas', 'VEND'));
    await assert.rejects(() => env.gs.createProject(tokens[OWNER], org.id, entity('Outro', 'vend')), /Já existe um projeto com a chave VEND nesta organização/);
    assert.equal((await env.gs.listProjects(tokens[OWNER], org.id)).length, 1);
    assert.equal((await env.gs.listProjects(tokens[OWNER], beta.id)).length, 1);
  });

  test('editar exige gerenciar a org do projeto; projeto de outra org parece não existir', async () => {
    const { env, tokens, org } = await acme();
    const p = await env.gs.createProject(tokens[OWNER], org.id, entity('Alfa', 'ALFA', tinyPng()));
    await env.gs.createProject(tokens[OWNER], org.id, entity('Beta', 'BETA'));
    const edited = await env.gs.updateProject(tokens[ORG_ADMIN], p.id, entity('Alfa 2', 'ALF2'));
    assert.deepEqual([edited.id, edited.key, edited.logo], [p.id, 'ALF2', null]);
    await assert.rejects(() => env.gs.updateProject(tokens[ORG_ADMIN], p.id, entity('Alfa', 'beta')), /Já existe um projeto com a chave BETA/);
    await assert.rejects(() => env.gs.updateProject(tokens[MEMBER], p.id, entity('Xis', 'XIS')), /não tem permissão/);
    await assert.rejects(() => env.gs.updateProject(tokens[OUTSIDER], p.id, entity('Xis', 'XIS')), /^Error: Projeto não encontrado\.$/);
    await assert.rejects(() => env.gs.updateProject(tokens[OWNER], 'nao-existe', entity('Xis', 'XIS')), /Projeto não encontrado/);
  });

  test('projeto antigo sem organização (versão anterior) não aparece nem pode ser editado', async () => {
    const { env, tokens, org } = await acme();
    if (!env.mem.collections.has('projetos')) env.mem.collections.set('projetos', new Map());
    env.mem.collections.get('projetos').set('velho', { id: 'velho', org_id: '', chave: 'BHC', nome: 'Antigo' });
    assert.deepEqual([...await env.gs.listProjects(tokens[OWNER], org.id)], []);
    await assert.rejects(() => env.gs.updateProject(tokens[OWNER], 'velho', entity('Antigo', 'BHC')), /Projeto não encontrado/);
  });

  test('valida nome, chave e logo', async () => {
    const { env, tokens, org } = await acme();
    const create = (input) => () => env.gs.createProject(tokens[OWNER], org.id, { ...entity('Projeto', 'PROJ'), ...input });
    await assert.rejects(create({ name: 'A' }), /entre 2 e 60/);
    await assert.rejects(create({ name: 'x'.repeat(61) }), /entre 2 e 60/);
    for (const key of ['1ABC', 'A', 'AB CD', 'ÁGUA', 'ABCDEFGHIJK', '']) await assert.rejects(create({ key }), /A chave deve começar com letra/, key);
    await assert.rejects(create({ logo: 'https://exemplo.com/logo.png' }), /Formato de logo/);
    await assert.rejects(create({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), /Formato de logo/);
    await assert.rejects(create({ logo: 'data:image/png;base64,' + 'A'.repeat(50_000) }), /grande demais/);
    await assert.rejects(() => env.gs.createProject(tokens[OWNER], org.id, null), /Requisição inválida/);
    assert.equal(env.records('projetos').length, 0);
  });

  test('nome é normalizado e a lista sai em ordem alfabética (pt-BR)', async () => {
    const { env, tokens, org } = await acme();
    const p = await env.gs.createProject(tokens[OWNER], org.id, entity('  Projeto   com  espaços ', 'PCE'));
    assert.equal(p.name, 'Projeto com espaços');
    for (const [name, key] of [['Zeta', 'ZETA'], ['Ágata', 'AGAT'], ['beta', 'BETA']]) await env.gs.createProject(tokens[OWNER], org.id, entity(name, key));
    assert.deepEqual((await env.gs.listProjects(tokens[MEMBER], org.id)).map((x) => x.name), ['Ágata', 'beta', 'Projeto com espaços', 'Zeta']);
  });
});


describe('papéis por app', () => {
  const rolesOf = async (env, token, orgId) => (await env.gs.listOrganizations(token)).find((o) => o.id === orgId).appRoles;

  test('padrão EDITOR vale em todo app', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: {} });
    const roles = await rolesOf(env, tokens[MEMBER], org.id);
    assert.equal(roles.crm, 'EDITOR');
    assert.equal(roles.quiz, 'EDITOR');
  });

  test('exceção sobe e desce', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: { crm: 'ADMIN', quiz: 'VIEWER' } });
    const roles = await rolesOf(env, tokens[MEMBER], org.id);
    assert.equal(roles.crm, 'ADMIN');
    assert.equal(roles.contatos, 'VIEWER');
    assert.equal(roles.quiz, 'VIEWER');
    const [org2] = await env.gs.listOrganizations(tokens[MEMBER]);
    assert.equal(org2.myRole, 'VIEWER');
    assert.equal(org2.canManage, false);
  });

  test('exceção pode descer em relação ao padrão', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { crm: 'VIEWER' } });
    const roles = await rolesOf(env, tokens[MEMBER], org.id);
    assert.equal(roles.crm, 'VIEWER');
    assert.equal(roles.contatos, 'EDITOR');
  });

  test('admin da org é ADMIN em tudo, ignora exceção', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN', apps: { crm: 'VIEWER' } });
    const roles = await rolesOf(env, tokens[ORG_ADMIN], org.id);
    assert.equal(roles.crm, 'ADMIN');
    assert.ok(Object.values(roles).every((r) => r === 'ADMIN'));
  });

  test('global com vínculo de Leitor é ADMIN em tudo', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ADMIN, role: 'VIEWER', apps: {} });
    const roles = await rolesOf(env, tokens[ADMIN], org.id);
    assert.ok(Object.values(roles).every((r) => r === 'ADMIN'));
    assert.equal(Object.keys(roles).length, 19);
  });

  test('vínculo antigo (papel vazio) é EDITOR', async () => {
    const { env, tokens, org } = await acme();
    const doc = env.mem.collections.get('membros_organizacao').get(`${org.id}_${MEMBER}`);
    doc.papel = '';
    delete doc.apps;
    assert.equal((await rolesOf(env, tokens[MEMBER], org.id)).crm, 'EDITOR');
    assert.equal((await env.gs.listOrganizations(tokens[MEMBER]))[0].myRole, 'EDITOR');
    doc.papel = 'admin';
    assert.equal((await env.gs.listOrganizations(tokens[MEMBER]))[0].myRole, 'ADMIN');
  });

  test('exceção de app desinstalado volta ao reinstalar', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { crm: 'VIEWER' } });
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos']);
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos', 'crm']);
    assert.equal((await rolesOf(env, tokens[MEMBER], org.id)).crm, 'VIEWER');
    const member = (await env.gs.listOrgMembers(tokens[OWNER], org.id)).find((m) => m.email === MEMBER);
    assert.deepEqual({ ...member.apps }, { crm: 'VIEWER' });
  });

  test("role 'MEMBER' antigo vira EDITOR", async () => {
    const { env, tokens, org } = await acme();
    assert.equal((await env.gs.listOrganizations(tokens[MEMBER]))[0].myRole, 'EDITOR');
    assert.equal((await env.gs.listOrgMembers(tokens[OWNER], org.id)).find((m) => m.email === MEMBER).role, 'EDITOR');
  });

  test('exceção gravada à mão com app desconhecido é ignorada', async () => {
    const { env, tokens, org } = await acme();
    const doc = env.mem.collections.get('membros_organizacao').get(`${org.id}_${MEMBER}`);
    doc.apps = '{"crm":"LEITOR","inexistente":"ADMIN","quiz":"chefe"}';
    const roles = await rolesOf(env, tokens[MEMBER], org.id);
    assert.equal(roles.crm, 'VIEWER');
    assert.equal(roles.quiz, 'EDITOR');
    assert.equal(roles.inexistente, undefined);
  });

  test('apps com id desconhecido ou papel inválido é recusado', async () => {
    const { env, tokens, org } = await acme();
    await assert.rejects(() => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { xyz: 'ADMIN' } }), /apps inválid/);
    await assert.rejects(() => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { crm: 'DONO' } }), /apps inválid/);
    await assert.rejects(() => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: [] }), /apps inválid/);
  });
});

describe('membros pela org', () => {
  const later = (env, ms) => (env.state.clockOffset += ms);
  const add = (env, token, orgId, email, extra = {}) => env.gs.setOrgMember(token, orgId, { email, role: 'EDITOR', apps: {}, ...extra });

  test('admin da org adiciona e-mail novo: cria cadastro e manda convite', async () => {
    const { env, tokens, org } = await acme();
    const before = env.state.outbox.length;
    const member = await add(env, tokens[ORG_ADMIN], org.id, 'Novo@Exemplo.com', { name: '  Novo  Fulano ' });
    assert.equal(member.email, 'novo@exemplo.com');
    assert.equal(member.pending, true);
    const user = env.records('usuarios').find((u) => u.email === 'novo@exemplo.com');
    assert.deepEqual([user.ativo, user.papel, user.nome, user.criado_por], ['SIM', '', 'Novo Fulano', ORG_ADMIN]);
    const sent = env.state.outbox.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'novo@exemplo.com');
    assert.match(sent[0].subject, /Acme Ltda/);
    assert.match(sent[0].text, /Gerente adicionou você/);
    assert.match(sent[0].text, /#\/esqueci-senha\?primeiro-acesso=1&email=novo%40exemplo\.com/);
    const listed = (await env.gs.listOrgMembers(tokens[ORG_ADMIN], org.id)).find((m) => m.email === 'novo@exemplo.com');
    assert.equal(listed.pending, true);
    assert.equal((await env.gs.listOrganizations('tok:novo@exemplo.com'))[0].id, org.id, 'já entra na org');
  });

  test('sem nome, usa a parte antes do @', async () => {
    const { env, tokens, org } = await acme();
    await add(env, tokens[ORG_ADMIN], org.id, 'semnome@exemplo.com');
    assert.equal(env.records('usuarios').find((u) => u.email === 'semnome@exemplo.com').nome, 'semnome');
  });

  test('já cadastrado recebe aviso, sem convite de senha', async () => {
    const { env, tokens, org } = await acme();
    setUserField(env, OUTSIDER, 'senha_definida', 'SIM');
    const before = env.state.outbox.length;
    await add(env, tokens[ORG_ADMIN], org.id, OUTSIDER);
    const sent = env.state.outbox.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, OUTSIDER);
    assert.match(sent[0].text, /https:\/\/zunogrid\.test/);
    assert.doesNotMatch(sent[0].text, /primeiro-acesso/);
    assert.equal(env.records('usuarios').find((u) => u.email === OUTSIDER).nome, 'De Fora', 'não troca o nome de quem já existe');
  });

  test('mudar papel de quem já é membro não manda e-mail', async () => {
    const { env, tokens, org } = await acme();
    const before = env.state.outbox.length;
    await add(env, tokens[ORG_ADMIN], org.id, MEMBER, { role: 'VIEWER' });
    assert.equal(env.state.outbox.length, before);
  });

  test('inativo é recusado', async () => {
    const { env, tokens, org } = await acme();
    setUserField(env, OUTSIDER, 'ativo', 'NAO');
    const before = env.state.outbox.length;
    await assert.rejects(() => add(env, tokens[ORG_ADMIN], org.id, OUTSIDER), /Este usuário está desativado/);
    assert.equal(env.state.outbox.length, before);
  });

  test('falha no e-mail não desfaz', async () => {
    const { env, tokens, org } = await acme();
    env.mem.platform.mailer.send = async () => {
      throw new Error('provedor fora');
    };
    await add(env, tokens[ORG_ADMIN], org.id, 'novo2@exemplo.com');
    assert.ok(env.records('membros_organizacao').some((m) => m.email === 'novo2@exemplo.com'));
  });

  test('limite de 20 cadastros novos por dia por org', async () => {
    const { env, tokens, org } = await acme();
    for (let i = 0; i < 20; i++) await add(env, tokens[ORG_ADMIN], org.id, `p${i}@exemplo.com`);
    await assert.rejects(() => add(env, tokens[ORG_ADMIN], org.id, 'p20@exemplo.com'), /20 pessoas novas hoje/);
    await add(env, tokens[ORG_ADMIN], org.id, OUTSIDER); // já cadastrado não conta
    later(env, 25 * 3_600_000);
    await add(env, tokens[ORG_ADMIN], org.id, 'p20@exemplo.com');
  });

  test('último Admin da org não se rebaixa nem sai', async () => {
    const { env, tokens, org } = await acme();
    await assert.rejects(() => add(env, tokens[ORG_ADMIN], org.id, ORG_ADMIN, { role: 'EDITOR' }), /último administrador/);
    await assert.rejects(() => env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, ORG_ADMIN), /último administrador/);
    await add(env, tokens[ORG_ADMIN], org.id, MEMBER, { role: 'ADMIN' });
    await add(env, tokens[ORG_ADMIN], org.id, ORG_ADMIN, { role: 'EDITOR' });
    await add(env, tokens[OWNER], org.id, MEMBER, { role: 'EDITOR' }); // global pode deixar a org sem admin
  });

  test('admin de outra org não mexe aqui; membro comum não adiciona', async () => {
    const { env, tokens, org } = await acme();
    const beta = await env.gs.createOrganization(tokens[OWNER], entity('Beta', 'BETA'));
    await assert.rejects(() => add(env, tokens[ORG_ADMIN], beta.id, 'x@exemplo.com'), /Organização não encontrada/);
    await assert.rejects(() => env.gs.reinviteOrgMember(tokens[ORG_ADMIN], beta.id, OWNER), /Organização não encontrada/);
    await assert.rejects(() => add(env, tokens[MEMBER], org.id, 'x@exemplo.com'), /não tem permissão/);
    assert.ok(!env.records('usuarios').some((u) => u.email === 'x@exemplo.com'));
  });

  test('reenviar convite', async () => {
    const { env, tokens, org } = await acme();
    await add(env, tokens[ORG_ADMIN], org.id, 'novo@exemplo.com');
    env.state.cache.clear();
    let before = env.state.outbox.length;
    await env.gs.reinviteOrgMember(tokens[ORG_ADMIN], org.id, 'novo@exemplo.com');
    assert.equal(env.state.outbox.length, before + 1);
    assert.match(env.state.outbox.at(-1).text, /primeiro-acesso=1/);
    before = env.state.outbox.length;
    await env.gs.reinviteOrgMember(tokens[ORG_ADMIN], org.id, 'novo@exemplo.com');
    assert.equal(env.state.outbox.length, before, 'segundo em menos de 30 s não manda');
    setUserField(env, MEMBER, 'senha_definida', 'SIM');
    await assert.rejects(() => env.gs.reinviteOrgMember(tokens[ORG_ADMIN], org.id, MEMBER), /já definiu a senha/);
    await assert.rejects(() => env.gs.reinviteOrgMember(tokens[ORG_ADMIN], org.id, OUTSIDER), /não é membro/);
    await assert.rejects(() => env.gs.reinviteOrgMember(tokens[MEMBER], org.id, 'novo@exemplo.com'), /não tem permissão/);
  });

  test('remover tira só o vínculo', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, MEMBER);
    assert.ok(env.records('usuarios').some((u) => u.email === MEMBER));
  });
});

describe('membros pela org: abusos', () => {
  test('adicionar e remover em loop não manda e-mail sem limite para a mesma pessoa', async () => {
    const { env, tokens, org } = await acme();
    const before = env.state.outbox.length;
    for (let i = 0; i < 4; i++) {
      await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: OUTSIDER, role: 'EDITOR', apps: {} });
      await env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, OUTSIDER);
    }
    assert.equal(env.state.outbox.length - before, 1, 'segundo aviso em menos de 30 s não sai');
  });

  test('dois admins se rebaixando ao mesmo tempo não deixam a org sem admin', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: MEMBER, role: 'ADMIN', apps: {} });
    const results = await Promise.allSettled([
      env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: ORG_ADMIN, role: 'EDITOR', apps: {} }),
      env.gs.setOrgMember(tokens[MEMBER], org.id, { email: MEMBER, role: 'EDITOR', apps: {} }),
    ]);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    assert.equal(env.records('membros_organizacao').filter((m) => m.papel === 'ADMIN').length, 1);
  });

  test('e-mail de OWNER_EMAILS adicionado pela org continua virando OWNER', async () => {
    const { env, tokens, org } = await acme();
    env.mem.platform.config = (key) => (key === 'OWNER_EMAILS' ? 'chefe@exemplo.com' : key === 'APP_URL' ? 'https://zunogrid.test' : null);
    await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: 'chefe@exemplo.com', role: 'VIEWER', apps: {} });
    assert.equal(env.records('usuarios').find((u) => u.email === 'chefe@exemplo.com').papel, 'OWNER');
  });
});

describe('membros pela org: revisão final', () => {
  test('e-mail de convite explica por que a pessoa recebeu (não fala em código pedido)', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: 'novo@exemplo.com', role: 'EDITOR', apps: {} });
    const mail = env.state.outbox.at(-1);
    assert.doesNotMatch(mail.html, /pediu um código/);
    assert.match(mail.html, /Gerente adicionou este endereço/);
  });

  test('Usuários (global) e Membros (org) criando a mesma pessoa ao mesmo tempo: o papel global não se perde', async () => {
    const { env, tokens, org } = await acme();
    // allSettled: em paralelo, o conferidor de "operação sem await" dos testes pode acusar a outra chamada.
    await Promise.allSettled([
      env.gs.saveUser(tokens[OWNER], { email: 'x@exemplo.com', name: 'Xis', role: 'ADMIN', active: true }),
      env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: 'x@exemplo.com', role: 'EDITOR', apps: {} }),
    ]);
    assert.equal(env.records('usuarios').find((u) => u.email === 'x@exemplo.com').papel, 'ADMIN');
  });
});

describe('membros pela org: último admin ativo', () => {
  test('admin desativado não conta como o outro admin da org', async () => {
    const { env, tokens, org } = await acme();
    await env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: MEMBER, role: 'ADMIN', apps: {} });
    setUserField(env, MEMBER, 'ativo', 'NAO');
    await assert.rejects(
      () => env.gs.setOrgMember(tokens[ORG_ADMIN], org.id, { email: ORG_ADMIN, role: 'EDITOR', apps: {} }),
      /último administrador/,
    );
    await assert.rejects(() => env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, ORG_ADMIN), /último administrador/);
    await env.gs.removeOrgMember(tokens[ORG_ADMIN], org.id, MEMBER); // tirar o desativado pode
  });
});
