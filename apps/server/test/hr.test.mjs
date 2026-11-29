import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, purge, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com'; // gestora da Bia
const BIA = 'bia@exemplo.com';
const CAIO = 'caio@exemplo.com';
const GERENTE = 'gerente@exemplo.com'; // Administrador do app
const OUTSIDER = 'fora@exemplo.com';
const YEAR = 2027;

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: CAIO, nome: 'Caio' },
    { email: GERENTE, nome: 'Gerente' },
    { email: OUTSIDER, nome: 'De Fora' },
  ]);
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  const org = await withApps(env, tokens[OWNER], created);
  for (const email of [ANA, BIA, CAIO]) await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role: 'VIEWER', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: GERENTE, role: 'EDITOR', apps: { rh: 'ADMIN' } });
  const t = (email) => tokens[email];
  const person = (input) =>
    env.gs.saveHrPerson(t(GERENTE), org.id, { id: null, name: 'x', email: null, jobTitle: '', department: '', managerId: null, startDate: null, birthday: null, phone: '', location: '', contract: 'CLT', active: true, endDate: null, departmentId: null, branchId: null, allocations: [], personal: null, professional: null, ...input });
  const ana = await person({ name: 'Ana', email: ANA, jobTitle: 'Coordenadora', department: 'Vendas', startDate: '2020-03-10', birthday: '07-21' });
  const bia = await person({ name: 'Bia', email: BIA, jobTitle: 'Analista', department: 'Vendas', managerId: ana.id, contract: 'PJ' });
  const caio = await person({ name: 'Caio', email: CAIO, department: 'Suporte' });
  const absence = (email, input) => env.gs.requestHrAbsence(t(email), org.id, { personId: null, type: 'FERIAS', start: `${YEAR}-01-10`, end: `${YEAR}-01-20`, note: '', ...input });
  return { ...ctx, org, t, person, ana, bia, caio, absence };
}

describe('rh: pessoas', () => {
  test('Administrador cadastra; contrato só para ele; gestor sem ciclo; e-mail único; todos veem o diretório', async () => {
    const { env, org, t, person, ana, bia } = await setup();
    await assert.rejects(() => env.gs.saveHrPerson(t(ANA), org.id, { ...bia, id: bia.id, name: 'x' }));
    await assert.rejects(() => person({ name: 'Dup', email: BIA }), /Já existe uma ficha/);
    await assert.rejects(() => person({ name: 'Data', birthday: '13-40' }), /Aniversário inválido/);
    await assert.rejects(() => env.gs.saveHrPerson(t(GERENTE), org.id, { ...ana, id: ana.id, managerId: bia.id, contract: 'CLT' }), /acima dela/);
    const seenByCaio = await env.gs.getHr(t(CAIO), org.id, YEAR);
    assert.equal(seenByCaio.people.length, 3);
    assert.equal(seenByCaio.people.find((p) => p.id === bia.id).contract, null, 'contrato só para o Administrador');
    assert.equal((await env.gs.getHr(t(GERENTE), org.id, YEAR)).people.find((p) => p.id === bia.id).contract, 'PJ');
    assert.equal(seenByCaio.meId, (await env.gs.getHr(t(CAIO), org.id, YEAR)).people.find((p) => p.email === CAIO).id);
    await assert.rejects(() => env.gs.getHr(t(OUTSIDER), org.id, YEAR), /não encontrada/);
    // Excluir a gestora: a equipe fica sem gestor.
    await env.gs.deleteHrPerson(t(GERENTE), ana.id);
    assert.equal((await env.gs.getHr(t(GERENTE), org.id, YEAR)).people.find((p) => p.id === bia.id).managerId, null);
  });
});

describe('rh: ausências', () => {
  test('pedido próprio, aprovação pelo gestor, motivo sensível oculto para os outros', async () => {
    const { env, org, t, bia, absence } = await setup();
    const ferias = await absence(BIA, {});
    assert.equal(ferias.status, 'PENDING');
    assert.equal(ferias.personId, bia.id);
    const caioId = (await env.gs.getHr(t(BIA), org.id, YEAR)).people.find((p) => p.email === CAIO).id;
    await assert.rejects(() => absence(BIA, { personId: caioId }), /Só o Administrador/);
    await assert.rejects(() => absence(BIA, { start: `${YEAR}-02-10`, end: `${YEAR}-02-01` }), /termina antes/);

    // Caio não vê o pedido pendente da Bia; Ana (gestora) vê e decide.
    assert.equal((await env.gs.getHr(t(CAIO), org.id, YEAR)).absences.length, 0);
    const forAna = (await env.gs.getHr(t(ANA), org.id, YEAR)).absences[0];
    assert.equal(forAna.canDecide, true);
    await assert.rejects(() => env.gs.decideHrAbsence(t(CAIO), ferias.id, true, ''), /gestor/);
    const approved = await env.gs.decideHrAbsence(t(ANA), ferias.id, true, 'Boas férias');
    assert.equal(approved.status, 'APPROVED');
    await assert.rejects(() => env.gs.decideHrAbsence(t(ANA), ferias.id, false, ''), /já foi decidida/);
    assert.equal((await env.gs.getHr(t(CAIO), org.id, YEAR)).absences[0].type, 'FERIAS', 'aprovada aparece para todos');

    // Atestado aprovado: os outros veem só "Ausente", sem nota.
    const atestado = await absence(BIA, { type: 'ATESTADO', start: `${YEAR}-03-01`, end: `${YEAR}-03-02`, note: 'CID sigiloso' });
    await env.gs.decideHrAbsence(t(GERENTE), atestado.id, true, '');
    const caioView = (await env.gs.getHr(t(CAIO), org.id, YEAR)).absences.find((a) => a.id === atestado.id);
    assert.equal(caioView.type, 'AUSENTE');
    assert.equal(caioView.note, '');
    assert.equal((await env.gs.getHr(t(BIA), org.id, YEAR)).absences.find((a) => a.id === atestado.id).note, 'CID sigiloso');

    // Administrador lança para outra pessoa: já entra aprovada. Quem pediu cancela.
    const caio = (await env.gs.getHr(t(GERENTE), org.id, YEAR)).people.find((p) => p.email === CAIO);
    assert.equal((await absence(GERENTE, { personId: caio.id, type: 'FOLGA' })).status, 'APPROVED');
    const pending = await absence(CAIO, { type: 'FOLGA', start: `${YEAR + 1}-01-05`, end: `${YEAR + 1}-01-05` });
    assert.equal((await env.gs.cancelHrAbsence(t(CAIO), pending.id)).status, 'CANCELED');
    await assert.rejects(() => absence(OUTSIDER, {}));
  });

  test('sem ficha não pede; virada de ano aparece nos dois anos; limpeza ao desinstalar', async () => {
    const { env, org, t, absence } = await setup();
    await assert.rejects(() => absence(OWNER, {}), /não tem ficha/);
    await absence(BIA, { start: `${YEAR}-12-28`, end: `${YEAR + 1}-01-03` });
    assert.equal((await env.gs.getHr(t(BIA), org.id, YEAR)).absences.length, 1);
    assert.equal((await env.gs.getHr(t(BIA), org.id, YEAR + 1)).absences.length, 1);
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'rh'));
    env.state.clockOffset = 31 * 24 * 60 * 60 * 1000;
    await purge(env);
    for (const name of ['rh_pessoas', 'rh_ausencias', 'rh_catalogo']) assert.equal(env.mem.collections.get(name)?.size ?? 0, 0, name);
  });
});

describe('rh: ficha completa', () => {
  test('estrutura do Administrador; a pessoa edita o próprio perfil; dados pessoais e arquivos com sigilo', async () => {
    const { env, org, t, person, ana, bia } = await setup();
    await assert.rejects(() => env.gs.saveHrCatalogItem(t(ANA), org.id, { id: null, kind: 'DEPARTMENT', name: 'Vendas', detail: '', parentId: null, headId: null }));
    const vendas = await env.gs.saveHrCatalogItem(t(GERENTE), org.id, { id: null, kind: 'DEPARTMENT', name: 'Vendas', detail: '', parentId: null, headId: ana.id });
    const inside = await env.gs.saveHrCatalogItem(t(GERENTE), org.id, { id: null, kind: 'DEPARTMENT', name: 'Inside Sales', detail: '', parentId: vendas.id, headId: null });
    await assert.rejects(() => env.gs.saveHrCatalogItem(t(GERENTE), org.id, { ...vendas, parentId: inside.id }), /dentro dele mesmo/);
    await assert.rejects(() => env.gs.saveHrCatalogItem(t(GERENTE), org.id, { id: null, kind: 'DEPARTMENT', name: 'vendas', detail: '', parentId: null, headId: null }), /Já existe/);
    const sp = await env.gs.saveHrCatalogItem(t(GERENTE), org.id, { id: null, kind: 'BRANCH', name: 'São Paulo', detail: 'São Paulo/SP', parentId: null, headId: null });
    const project = await env.gs.createProject(t(OWNER), org.id, { name: 'Portal', key: 'PORTAL', logo: null });

    const saved = await env.gs.saveHrPerson(t(GERENTE), org.id, { ...bia, id: bia.id, contract: 'PJ', departmentId: inside.id, branchId: sp.id, allocations: [{ projectId: project.id, role: 'Dev', percent: 50 }], personal: null, professional: null });
    assert.equal(saved.departmentId, inside.id);
    assert.deepEqual(saved.allocations, [{ projectId: project.id, role: 'Dev', percent: 50 }]);
    await assert.rejects(() => env.gs.saveHrPerson(t(GERENTE), org.id, { ...saved, allocations: [{ projectId: 'x', role: '', percent: null }], personal: null, professional: null, contract: 'PJ' }), /Projeto não encontrado/);
    await assert.rejects(() => env.gs.deleteHrCatalogItem(t(GERENTE), inside.id), /em uso/);
    await assert.rejects(() => env.gs.deleteHrCatalogItem(t(GERENTE), sp.id), /em uso/);

    // Bia (Leitora) edita o próprio perfil; Caio não edita o dela.
    const self = {
      personal: { personalEmail: 'bia@pessoal.com', personalPhone: '11 9999', address: { zip: '01001-000', street: 'Praça da Sé', number: '1', complement: '', district: 'Sé', city: 'São Paulo', state: 'sp' }, emergencyName: 'Mãe', emergencyPhone: '11 8888', emergencyRelation: 'Mãe' },
      professional: { about: 'Analista', skills: [{ name: 'SQL', level: 3 }, { name: 'sql', level: 1 }], education: [{ institution: 'USP', course: 'ADM', degree: 'GRADUACAO', start: '2015-02', end: '2019-12' }], experience: [], links: [{ kind: 'LINKEDIN', url: 'https://linkedin.com/in/bia' }] },
    };
    await assert.rejects(() => env.gs.saveHrSelf(t(CAIO), bia.id, self), /própria pessoa/);
    await assert.rejects(() => env.gs.saveHrSelf(t(BIA), bia.id, { ...self, professional: { ...self.professional, links: [{ kind: 'OUTRO', url: 'javascript:alert(1)' }] } }), /https/);
    const mine = await env.gs.saveHrSelf(t(BIA), bia.id, self);
    assert.deepEqual(mine.professional.skills, [{ name: 'SQL', level: 3 }], 'skill repetida sai');
    assert.equal(mine.personal.address.zip, '01001000');
    assert.equal(mine.personal.address.state, 'SP');

    // Colegas veem o perfil profissional, não os dados pessoais nem os arquivos; a gestora vê os arquivos.
    const byCaio = await env.gs.getHrPerson(t(CAIO), bia.id);
    assert.equal(byCaio.personal, null);
    assert.equal(byCaio.files, null);
    assert.deepEqual(byCaio.skills, ['SQL']);
    const byAna = await env.gs.getHrPerson(t(ANA), bia.id);
    assert.equal(byAna.personal, null, 'gestora não vê dados pessoais');
    assert.deepEqual(byAna.files, []);
    assert.equal((await env.gs.getHrPerson(t(GERENTE), bia.id)).personal.personalEmail, 'bia@pessoal.com');

    // Currículo: a Bia (Leitora) envia; Caio não vê; a gestora baixa.
    const cv = await env.gs.uploadAttachment(t(BIA), { owner: 'rh', recordId: bia.id, name: 'cv.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF').toString('base64') });
    await assert.rejects(() => env.gs.downloadAttachment(t(CAIO), cv.id), /não encontrado/);
    assert.equal((await env.gs.downloadAttachment(t(ANA), cv.id)).name, 'cv.pdf');
    await assert.rejects(() => env.gs.uploadAttachment(t(ANA), { owner: 'rh', recordId: bia.id, name: 'x.pdf', mimeType: 'application/pdf', data: 'JVBERg==' }));
    void person;
  });
});
