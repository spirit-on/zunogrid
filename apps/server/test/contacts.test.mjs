import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

const CPF = '52998224725';
const CNPJ = '11222333000181';

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ORG_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: MEMBER, nome: 'Membro', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'MEMBER' });
  return { ...ctx, org };
}

const blank = {
  kind: 'PERSON', name: '', email: '', phone: '', companyId: null, jobTitle: '', document: '', stateRegistration: '',
  municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '',
  state: '', country: '', tags: [], notes: '', photo: null,
};
const person = (extra = {}) => ({ ...blank, name: 'Ana Souza', ...extra });
const company = (extra = {}) => ({ ...blank, kind: 'COMPANY', name: 'Clínica Bem Estar', ...extra });

describe('contatos', () => {
  test('telefones extras, Instagram e seguidores', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person({
      extraPhones: [{ label: ' WhatsApp ', number: '+55 81 98888-0000' }, { label: 'Fixo', number: '  ' }],
      instagram: 'https://www.instagram.com/Clinica.BemEstar/', followers: 12500,
    }));
    assert.deepEqual(JSON.parse(JSON.stringify(c.extraPhones)), [{ label: 'WhatsApp', number: '+55 81 98888-0000' }], 'telefone vazio é descartado');
    assert.equal(c.instagram, 'clinica.bemestar');
    assert.equal(c.followers, 12500);
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person({ instagram: 'nome com espaço' })), /Instagram inválido/);
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person({ followers: -1 })), /seguidores inválido/);
    const sixPhones = Array.from({ length: 6 }, (_, i) => ({ label: '', number: String(i) }));
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person({ extraPhones: sixPhones })), /No máximo 5/);
    const plain = await env.gs.createContact(tokens[MEMBER], org.id, person());
    assert.equal(plain.extraPhones.length, 0, 'front antigo, sem os campos novos, continua funcionando');
    assert.equal(plain.followers, null);
  });

  test('membro cria, lê e edita; quem é de fora não vê nada', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person({
      email: ' ANA@Exemplo.com ', phone: '+55 81 99999-0000', document: '529.982.247-25', zip: '50.030-230',
      state: 'pe', city: 'Recife', country: 'Brasil', website: 'exemplo.com', notes: 'Prefere WhatsApp.',
    }));
    assert.equal(c.kind, 'PERSON');
    assert.equal(c.email, 'ana@exemplo.com');
    assert.equal(c.document, CPF, 'documento guardado só com dígitos');
    assert.equal(c.zip, '50030230');
    assert.equal(c.state, 'PE');
    assert.equal(c.website, 'https://exemplo.com');
    assert.equal(env.records('contatos')[0].criado_por, MEMBER);

    const [summary] = await env.gs.listContacts(tokens[MEMBER], org.id);
    assert.equal(summary.name, 'Ana Souza');
    assert.equal(summary.hasPhoto, false);
    assert.equal(summary.notes, undefined, 'listagem não traz notas');
    assert.equal((await env.gs.getContact(tokens[MEMBER], c.id)).notes, 'Prefere WhatsApp.');

    const edited = await env.gs.updateContact(tokens[MEMBER], c.id, person({ name: 'Ana Souza Lima' }));
    assert.equal(edited.name, 'Ana Souza Lima');
    assert.equal(edited.email, '', 'campos apagados ficam vazios');

    await assert.rejects(() => env.gs.listContacts(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.getContact(tokens[OUTSIDER], c.id), /^Error: Contato não encontrado\.$/);
    await assert.rejects(() => env.gs.updateContact(tokens[OUTSIDER], c.id, person()), /^Error: Contato não encontrado\.$/);
  });

  test('validações: tipo, nome, e-mail, CPF/CNPJ, CEP, UF, foto', async () => {
    const { env, tokens, org } = await setup();
    const create = (input) => () => env.gs.createContact(tokens[MEMBER], org.id, input);
    await assert.rejects(create({ ...person(), kind: 'ALIEN' }), /Pessoa ou Empresa/);
    await assert.rejects(create(person({ name: 'A' })), /pelo menos 2/);
    await assert.rejects(create(person({ email: 'sem-arroba' })), /E-mail inválido/);
    await assert.rejects(create(person({ document: '123.456.789-00' })), /CPF inválido/);
    await assert.rejects(create(person({ document: CNPJ })), /CPF inválido/, 'pessoa precisa de CPF');
    await assert.rejects(create(company({ document: CPF })), /CNPJ inválido/, 'empresa precisa de CNPJ');
    await assert.rejects(create(person({ zip: '123' })), /CEP deve ter 8 dígitos/);
    await assert.rejects(create(person({ state: 'XX' })), /UF inválida/);
    await assert.rejects(create(person({ photo: 'data:image/svg+xml;base64,PHN2Zz4=' })), /Formato de foto/);
    await assert.rejects(create(person({ notes: 'x'.repeat(5001) })), /no máximo 5000/);
    await assert.rejects(create(person({ tags: 'vip' })), /Marcadores inválidos/);
    assert.equal((await env.gs.createContact(tokens[MEMBER], org.id, company({ document: '11.222.333/0001-81' }))).document, CNPJ);
    assert.equal(env.records('contatos').length, 1);
  });

  test('pessoa ligada a empresa: nome da empresa vem junto; empresa precisa ser da mesma org', async () => {
    const { env, tokens, org } = await setup();
    const acme = await env.gs.createContact(tokens[MEMBER], org.id, company());
    const ana = await env.gs.createContact(tokens[MEMBER], org.id, person({ companyId: acme.id, jobTitle: 'Diretora' }));
    assert.equal(ana.companyName, 'Clínica Bem Estar');
    assert.equal(ana.jobTitle, 'Diretora');
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person({ companyId: ana.id })), /Empresa não encontrada/, 'pessoa não é empresa');

    const other = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Outra', key: 'OUT', logo: null }));
    const foreign = await env.gs.createContact(tokens[OWNER], other.id, company({ name: 'De outra org' }));
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person({ companyId: foreign.id })), /Empresa não encontrada/);

    await assert.rejects(() => env.gs.updateContact(tokens[MEMBER], acme.id, person({ name: 'Virou pessoa' })), /tem 1 pessoa\(s\) ligada/);
    const asCompany = await env.gs.updateContact(tokens[MEMBER], acme.id, company({ jobTitle: 'ignorado', companyId: ana.id }));
    assert.equal(asCompany.jobTitle, '', 'empresa não tem cargo');
    assert.equal(asCompany.companyId, null, 'empresa não tem empresa');
  });

  test('excluir: só quem gerencia a org; pessoas da empresa excluída ficam sem empresa', async () => {
    const { env, tokens, org } = await setup();
    const acme = await env.gs.createContact(tokens[MEMBER], org.id, company());
    const ana = await env.gs.createContact(tokens[MEMBER], org.id, person({ companyId: acme.id }));
    await assert.rejects(() => env.gs.deleteContact(tokens[MEMBER], acme.id), /Só administradores/);
    await env.gs.deleteContact(tokens[ORG_ADMIN], acme.id);
    assert.deepEqual((await env.gs.listContacts(tokens[MEMBER], org.id)).map((c) => c.name), ['Ana Souza']);
    assert.equal((await env.gs.getContact(tokens[MEMBER], ana.id)).companyId, null);
    await assert.rejects(() => env.gs.getContact(tokens[MEMBER], acme.id), /Contato não encontrado/);
  });

  test('app Contatos desligado: nada funciona, mas os dados ficam', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person());
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos']);
    await assert.rejects(() => env.gs.listContacts(tokens[OWNER], org.id), /O app Contatos não está instalado/);
    await assert.rejects(() => env.gs.getContact(tokens[MEMBER], c.id), /O app Contatos não está instalado/);
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos', 'contatos']);
    assert.equal((await env.gs.listContacts(tokens[MEMBER], org.id)).length, 1);
  });

  test('foto vai no getContact, não na listagem', async () => {
    const { env, tokens, org } = await setup();
    const photo = 'data:image/png;base64,iVBORw0KGgo=';
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person({ photo }));
    assert.equal((await env.gs.listContacts(tokens[MEMBER], org.id))[0].hasPhoto, true);
    assert.equal((await env.gs.listContacts(tokens[MEMBER], org.id))[0].photo, undefined);
    assert.equal((await env.gs.getContact(tokens[MEMBER], c.id)).photo, photo);
  });
});

describe('marcadores de contato', () => {
  test('salvar contato cria os marcadores que faltam (sem duplicar por maiúsculas) e reaproveita os existentes', async () => {
    const { env, tokens, org } = await setup();
    const a = await env.gs.createContact(tokens[MEMBER], org.id, person({ tags: ['VIP', 'Cliente', 'vip'] }));
    const b = await env.gs.createContact(tokens[MEMBER], org.id, person({ name: 'Bruno', tags: ['cliente', 'Fornecedor'] }));
    const tags = await env.gs.listContactTags(tokens[MEMBER], org.id);
    assert.deepEqual(tags.map((t) => t.name), ['Cliente', 'Fornecedor', 'VIP']);
    const byName = Object.fromEntries(tags.map((t) => [t.name, t.id]));
    assert.deepEqual([...a.tagIds], [byName.VIP, byName.Cliente]);
    assert.deepEqual([...b.tagIds], [byName.Cliente, byName.Fornecedor]);
    assert.ok(tags.every((t) => t.color !== 'gray'), 'marcador novo ganha cor');
  });

  test('renomear, trocar cor e excluir: só quem gerencia; excluir tira dos contatos', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person({ tags: ['VIP', 'Cliente'] }));
    const [cliente, vip] = await env.gs.listContactTags(tokens[MEMBER], org.id);
    await assert.rejects(() => env.gs.updateContactTag(tokens[MEMBER], vip.id, { name: 'Premium', color: 'yellow' }), /Só administradores/);
    const renamed = await env.gs.updateContactTag(tokens[ORG_ADMIN], vip.id, { name: 'Premium', color: 'yellow' });
    assert.deepEqual([renamed.name, renamed.color], ['Premium', 'yellow']);
    await assert.rejects(() => env.gs.updateContactTag(tokens[ORG_ADMIN], vip.id, { name: 'cliente', color: 'red' }), /Já existe um marcador/);
    await assert.rejects(() => env.gs.updateContactTag(tokens[ORG_ADMIN], vip.id, { name: 'X', color: 'roxo-neon' }), /Cor inválida/);
    await env.gs.deleteContactTag(tokens[ORG_ADMIN], cliente.id);
    assert.deepEqual([...(await env.gs.getContact(tokens[MEMBER], c.id)).tagIds], [vip.id]);
    assert.deepEqual((await env.gs.listContactTags(tokens[MEMBER], org.id)).map((t) => t.name), ['Premium']);
    await assert.rejects(() => env.gs.deleteContactTag(tokens[OUTSIDER], vip.id), /Marcador não encontrado/);
  });
});

describe('contatos: papéis', () => {
  const role = (env, tokens, org, r, apps = {}) => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: r, apps });

  test('Leitor vê e não grava', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[ORG_ADMIN], org.id, person({ tags: ['VIP'] }));
    await role(env, tokens, org, 'VIEWER');
    assert.equal((await env.gs.listContacts(tokens[MEMBER], org.id)).length, 1);
    await env.gs.getContact(tokens[MEMBER], c.id);
    await env.gs.listContactTags(tokens[MEMBER], org.id);
    await assert.rejects(() => env.gs.createContact(tokens[MEMBER], org.id, person()), /não tem permissão/);
    await assert.rejects(() => env.gs.updateContact(tokens[MEMBER], c.id, person({ name: 'Outra' })), /não tem permissão/);
  });

  test('Leitor no padrão e Editor por exceção grava', async () => {
    const { env, tokens, org } = await setup();
    await role(env, tokens, org, 'VIEWER', { contatos: 'EDITOR' });
    await env.gs.createContact(tokens[MEMBER], org.id, person());
  });

  test('Administrador do app exclui contato e mexe em marcador; Editor não', async () => {
    const { env, tokens, org } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, person({ tags: ['VIP'] }));
    const [tag] = await env.gs.listContactTags(tokens[MEMBER], org.id);
    await assert.rejects(() => env.gs.deleteContact(tokens[MEMBER], c.id), /administradores deste app/);
    await assert.rejects(() => env.gs.deleteContactTag(tokens[MEMBER], tag.id), /administradores deste app/);
    await role(env, tokens, org, 'EDITOR', { contatos: 'ADMIN' });
    await env.gs.updateContactTag(tokens[MEMBER], tag.id, { name: 'Premium', color: 'yellow' });
    await env.gs.deleteContact(tokens[MEMBER], c.id);
    assert.equal((await env.gs.listOrganizations(tokens[MEMBER]))[0].canManage, false, 'não vira admin da org');
  });
});
