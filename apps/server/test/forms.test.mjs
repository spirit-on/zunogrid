import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

const blankDeal = {
  title: 'Clínica Aurora', priority: 0, stageId: '', contactId: null, expectedRevenue: null, probability: null, owners: [], expectedClose: '',
  tags: [], description: '', campaign: '', medium: '', source: '', referredById: null,
};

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
  const board = await env.gs.getCrmBoard(tokens[MEMBER], org.id);
  const leads = board.stages.find((s) => s.name === 'Leads');
  const deal = await env.gs.createDeal(tokens[MEMBER], org.id, { ...blankDeal, stageId: leads.id, owners: [MEMBER] });
  const templates = await env.gs.listFormTemplates(tokens[MEMBER], org.id);
  const byName = (name) => templates.find((t) => t.name === name);
  return { ...ctx, org, deal, templates, byName };
}

/** Compara objetos vindos do bundle (outro realm do vm) pela estrutura. */
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const tokenOf = (url) => /#\/formulario\/([0-9a-f]{64})$/.exec(url)[1];

describe('formulários', () => {
  test('formulários padrão; membro cria e edita; excluir é de quem criou ou gestor; nome único; campos validados', async () => {
    const { env, tokens, org, templates, byName } = await setup();
    assert.deepEqual([...templates].map((t) => t.name), ['Contrato', 'Demonstração']);
    const input = { name: 'Onboarding', description: '', fields: [{ id: 'a1', type: 'short', label: 'Nome', help: '', required: true, options: [] }] };
    const created = await env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input);
    assert.equal(created.fields[0].label, 'Nome');
    assert.equal(created.createdByName, 'Membro');
    assert.equal(created.canDelete, true);
    assert.equal(created.acceptingResponses, false);
    assert.equal(byName('Contrato').canDelete, false, 'padrão: só gestor exclui');
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[ORG_ADMIN], org.id, null, { ...input, name: 'contrato' }), /Já existe um formulário chamado "Contrato"/);
    await assert.rejects(
      () => env.gs.saveFormTemplate(tokens[ORG_ADMIN], org.id, null, { ...input, name: 'X1', fields: [{ id: 'a1', type: 'choice', label: 'Qual?', help: '', required: false, options: ['Só uma'] }] }),
      /pelo menos 2 opções/,
    );
    await assert.rejects(
      () => env.gs.saveFormTemplate(tokens[ORG_ADMIN], org.id, null, { ...input, name: 'X2', fields: [{ id: '__proto__', type: 'short', label: 'x', help: '', required: false, options: [] }] }),
      /Campo inválido/,
    );
    await assert.rejects(() => env.gs.deleteFormTemplate(tokens[MEMBER], byName('Contrato').id), /Só quem criou/);
    await assert.rejects(() => env.gs.deleteFormTemplate(tokens[OUTSIDER], created.id), /Formulário não encontrado/);
    await env.gs.deleteFormTemplate(tokens[MEMBER], created.id);
    assert.equal((await env.gs.listFormTemplates(tokens[MEMBER], org.id)).length, 2);
    await assert.rejects(() => env.gs.listFormTemplates(tokens[OUTSIDER], org.id), /Organização não encontrada/);
  });

  test('link: membro gera; cliente abre sem login, envia arquivo e responde uma vez; responsável recebe e-mail', async () => {
    const { env, tokens, deal, byName } = await setup();
    await assert.rejects(() => env.gs.createDealFormLink(tokens[OUTSIDER], deal.id, byName('Contrato').id, 30), /Oportunidade não encontrada/);
    await assert.rejects(() => env.gs.createDealFormLink(tokens[MEMBER], deal.id, byName('Contrato').id, 0), /de 1 a 90 dias/);
    let full = await env.gs.createDealFormLink(tokens[MEMBER], deal.id, byName('Contrato').id, 30);
    const [link] = full.forms;
    assert.equal(link.status, 'OPEN');
    assert.match(link.url, /^https:\/\/zunogrid\.test\/#\/formulario\/[0-9a-f]{64}$/);
    assert.equal(full.history[0].kind, 'FORM');
    const token = tokenOf(link.url);

    const form = await env.gs.getPublicForm(token);
    assert.equal(form.organizationName, 'Acme');
    assert.equal(form.title, 'Contrato');
    assert.equal(form.status, 'OPEN');
    assert.equal(JSON.stringify(form).includes('Clínica Aurora'), false, 'não vaza a oportunidade');
    await assert.rejects(() => env.gs.getPublicForm('a'.repeat(64)), /Formulário não encontrado/);
    await assert.rejects(() => env.gs.getPublicForm('curto'), /Formulário não encontrado/);

    const fileField = form.fields.find((f) => f.type === 'file');
    const upload = { fieldId: fileField.id, name: 'cartao-cnpj.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1').toString('base64') };
    await assert.rejects(() => env.gs.uploadPublicFormFile(token, { ...upload, fieldId: 'c2' }), /Campo de arquivo não encontrado/);
    await assert.rejects(() => env.gs.uploadPublicFormFile(token, { ...upload, name: 'x.exe' }), /Tipo de arquivo não aceito/);
    const file = await env.gs.uploadPublicFormFile(token, upload);

    const answers = {
      c2: 'Clínica Aurora Ltda', c3: '11.222.333/0001-81', c4: 'Rua A, 1, Centro, Recife/PE, 50000-000',
      c6: 'Ana Souza', c7: '529.982.247-25', c8: 'ana@aurora.com', c9: '(81) 99999-0000', c11: 'FINANCEIRO@aurora.com', c12: '10', c13: [file.id],
    };
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...answers, c2: '' }), /Preencha "Razão social"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...answers, c3: '11.222.333/0001-80' }), /CPF ou CNPJ inválido em "CNPJ"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...answers, c8: 'ana@' }), /E-mail inválido/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...answers, c12: '31' }), /Opção inválida/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...answers, c13: ['outro-id'] }), /Arquivo inválido/);

    const before = env.state.outbox.length;
    await env.gs.submitPublicForm(token, answers);
    const mail = env.state.outbox.slice(before);
    assert.equal(mail.length, 1);
    assert.equal(mail[0].to, MEMBER);
    assert.match(mail[0].subject, /Formulário Contrato respondido: Clínica Aurora/);

    await assert.rejects(() => env.gs.submitPublicForm(token, answers), /já foi respondido/);
    await assert.rejects(() => env.gs.uploadPublicFormFile(token, upload), /já foi respondido/);
    assert.equal((await env.gs.getPublicForm(token)).status, 'ANSWERED');
    assert.equal((await env.gs.getPublicForm(token)).fields.length, 0);

    full = await env.gs.getDeal(tokens[MEMBER], deal.id);
    const answered = full.forms[0];
    assert.equal(answered.status, 'ANSWERED');
    const value = (label) => answered.answers.find((a) => a.label === label).value;
    assert.equal(value('CNPJ'), '11.222.333/0001-81');
    assert.equal(value('E-mail para notas e boletos'), 'financeiro@aurora.com');
    assert.equal(value('Contrato social ou cartão CNPJ'), 'cartao-cnpj.pdf');
    assert.equal(full.attachments[0].name, 'cartao-cnpj.pdf');
    assert.equal(full.attachments[0].uploadedByName, 'Cliente (formulário)');
    assert.equal(full.history[0].authorName, 'Cliente (formulário)');
    assert.match(full.history[0].text, /Respondeu o formulário Contrato/);

    // A resposta também aparece no app Formulários, ligada à oportunidade.
    const [response] = await env.gs.listFormResponses(tokens[MEMBER], byName('Contrato').id);
    assert.deepEqual({ ...response.deal }, { id: deal.id, title: 'Clínica Aurora' });
    assert.equal(response.answers.find((a) => a.type === 'file').files[0].name, 'cartao-cnpj.pdf');
    assert.equal((await env.gs.listFormTemplates(tokens[MEMBER], deal.organizationId)).find((t) => t.name === 'Contrato').responseCount, 1);
  });

  test('link aberto: fechado por padrão; aceita várias respostas; arquivos; resposta apagada por gestor', async () => {
    const { env, tokens, byName } = await setup();
    const demo = byName('Demonstração');
    const token = tokenOf(demo.publicUrl);
    assert.equal((await env.gs.getPublicForm(token)).status, 'CLOSED');
    assert.equal((await env.gs.getPublicForm(token)).fields.length, 0);
    await assert.rejects(() => env.gs.submitPublicForm(token, {}), /não está mais aceitando/);
    await assert.rejects(() => env.gs.setFormAccepting(tokens[OUTSIDER], demo.id, true), /Formulário não encontrado/);
    assert.equal((await env.gs.setFormAccepting(tokens[MEMBER], demo.id, true)).acceptingResponses, true);

    const open = await env.gs.getPublicForm(token);
    assert.equal(open.status, 'OPEN');
    assert.equal(open.reusable, true);
    const answers = { c1: 'Ana', c2: 'Aurora', c3: 'ana@aurora.com', c4: '81999990000' };
    await env.gs.submitPublicForm(token, answers);
    await env.gs.submitPublicForm(token, { ...answers, c1: 'Bia', c7: ['Manhã', 'Noite'] });
    const responses = await env.gs.listFormResponses(tokens[MEMBER], demo.id);
    assert.equal(responses.length, 2);
    assert.equal(responses.every((r) => r.deal === null), true);
    assert.deepEqual(responses.map((r) => r.answers[0].value).sort(), ['Ana', 'Bia']);
    await assert.rejects(() => env.gs.listFormResponses(tokens[OUTSIDER], demo.id), /Formulário não encontrado/);

    // Arquivo no link aberto: usado em uma resposta só.
    const withFile = await env.gs.saveFormTemplate(tokens[MEMBER], demo.organizationId, null, {
      name: 'Currículos', description: '', fields: [{ id: 'f1', type: 'file', label: 'Currículo', help: '', required: true, options: [] }],
    });
    await env.gs.setFormAccepting(tokens[MEMBER], withFile.id, true);
    const t2 = tokenOf(withFile.publicUrl);
    const file = await env.gs.uploadPublicFormFile(t2, { fieldId: 'f1', name: 'cv.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF').toString('base64') });
    await env.gs.submitPublicForm(t2, { f1: [file.id] });
    await assert.rejects(() => env.gs.submitPublicForm(t2, { f1: [file.id] }), /Arquivo inválido/);
    const [cv] = await env.gs.listFormResponses(tokens[MEMBER], withFile.id);
    assert.equal(cv.answers[0].files[0].id, file.id);
    assert.equal((await env.gs.downloadAttachment(tokens[MEMBER], file.id)).name, 'cv.pdf');
    await assert.rejects(() => env.gs.downloadAttachment(tokens[OUTSIDER], file.id), /não encontrado/);
    await assert.rejects(() => env.gs.deleteAttachment(tokens[ORG_ADMIN], file.id), /Só quem enviou/);
    await assert.rejects(() => env.gs.uploadAttachment(tokens[MEMBER], { owner: 'formularios', recordId: withFile.id, name: 'x.pdf', mimeType: 'application/pdf', data: 'JVBERg==' }), /Requisição inválida/);

    await assert.rejects(() => env.gs.deleteFormResponse(tokens[MEMBER], cv.id), /Só administradores deste app/);
    await env.gs.deleteFormResponse(tokens[ORG_ADMIN], cv.id);
    assert.equal((await env.gs.listFormResponses(tokens[MEMBER], withFile.id)).length, 0);
    await assert.rejects(() => env.gs.downloadAttachment(tokens[MEMBER], file.id), /não encontrado/);

    await env.gs.setFormAccepting(tokens[MEMBER], demo.id, false);
    await assert.rejects(() => env.gs.submitPublicForm(token, answers), /não está mais aceitando/);
    await env.gs.deleteFormTemplate(tokens[ORG_ADMIN], demo.id);
    await assert.rejects(() => env.gs.getPublicForm(token), /Formulário não encontrado/);
  });

  test('cancelar e expirar fecham o link; editar o modelo não muda link enviado; excluir a oportunidade leva os links', async () => {
    const { env, tokens, org, deal, byName } = await setup();
    const demo = byName('Demonstração');
    const full = await env.gs.createDealFormLink(tokens[MEMBER], deal.id, demo.id, 7);
    const token = tokenOf(full.forms[0].url);
    await env.gs.saveFormTemplate(tokens[MEMBER], org.id, demo.id, { ...demo, name: 'Demo nova', fields: demo.fields.slice(0, 1) });
    assert.equal((await env.gs.getPublicForm(token)).title, 'Demonstração');
    assert.equal((await env.gs.getPublicForm(token)).fields.length, demo.fields.length);

    const canceled = await env.gs.cancelDealFormLink(tokens[MEMBER], full.forms[0].id);
    assert.equal(canceled.forms[0].status, 'CANCELED');
    await assert.rejects(() => env.gs.submitPublicForm(token, {}), /foi cancelado/);

    const second = await env.gs.createDealFormLink(tokens[MEMBER], deal.id, demo.id, 1);
    const token2 = tokenOf(second.forms[0].url);
    // Expira: põe a validade no passado direto no banco.
    const linkDoc = [...env.mem.collections.get('formularios_links').values()].find((d) => d.token === token2);
    linkDoc.expira_em = new Date(Date.now() - 1000).toISOString();
    assert.equal((await env.gs.getPublicForm(token2)).status, 'EXPIRED');
    await assert.rejects(() => env.gs.submitPublicForm(token2, {}), /expirou/);
    assert.equal((await env.gs.getDeal(tokens[MEMBER], deal.id)).forms[0].status, 'EXPIRED');

    await env.gs.deleteDeal(tokens[ORG_ADMIN], deal.id);
    await assert.rejects(() => env.gs.getPublicForm(token2), /Formulário não encontrado/);
  });
  test('escala, classificação e grades; tema e capa valem no link aberto e no individual', async () => {
    const { env, tokens, org, deal } = await setup();
    const COVER = 'data:image/webp;base64,UklGRg==';
    const input = {
      name: 'Pesquisa',
      description: '',
      theme: { color: 'teal', background: 'tint' },
      cover: COVER,
      fields: [
        { id: 's1', type: 'scale', label: 'Recomendaria?', help: '', required: true, options: [], scale: { min: 0, max: 10, minLabel: 'Nunca', maxLabel: 'Com certeza' } },
        { id: 'r1', type: 'rating', label: 'Nota', help: '', required: false, options: [], scale: { min: 1, max: 5, minLabel: '', maxLabel: '' } },
        { id: 'g1', type: 'grid', label: 'Atendimento', help: '', required: true, options: ['Ruim', 'Bom'], rows: ['Rapidez', 'Cordialidade'] },
        { id: 'k1', type: 'checkgrid', label: 'Dias', help: '', required: false, options: ['Manhã', 'Tarde'], rows: ['Seg', 'Ter'] },
      ],
    };
    const form = await env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input);
    same(form.theme, { color: 'teal', background: 'tint' });
    assert.equal(form.cover, COVER);
    same(form.fields[0].scale, { min: 0, max: 10, minLabel: 'Nunca', maxLabel: 'Com certeza' });
    same(form.fields[2].rows, ['Rapidez', 'Cordialidade']);

    // Validação do modelo
    const bad = (fields, re) => assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, form.id, { ...input, fields }), re);
    await bad([{ ...input.fields[0], scale: { min: 2, max: 10, minLabel: '', maxLabel: '' } }], /começa em 0 ou 1/);
    await bad([{ ...input.fields[1], scale: { min: 1, max: 11, minLabel: '', maxLabel: '' } }], /3 a 10 estrelas/);
    await bad([{ ...input.fields[2], rows: [] }], /pelo menos 1 linha/);
    await bad([{ ...input.fields[2], options: ['Só'] }], /pelo menos 2 colunas/);
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, form.id, { ...input, theme: { color: 'ouro', background: 'tint' } }), /Cor do tema inválida/);
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, form.id, { ...input, cover: 'data:image/svg+xml;base64,AAAA' }), /Formato de capa/);

    // Link aberto: tema e capa chegam ao cliente
    await env.gs.setFormAccepting(tokens[MEMBER], form.id, true);
    const token = tokenOf(form.publicUrl);
    const page = await env.gs.getPublicForm(token);
    same(page.theme, { color: 'teal', background: 'tint' });
    assert.equal(page.cover, COVER);

    const ok = { s1: '9', r1: '4', g1: ['Bom', 'Ruim'], k1: [['Manhã', 'Tarde'], []] };
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...ok, s1: '11' }), /Resposta inválida em "Recomendaria\?"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...ok, r1: '0' }), /Resposta inválida em "Nota"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...ok, g1: ['Bom', ''] }), /Responda todas as linhas de "Atendimento"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...ok, g1: ['Ótimo', 'Bom'] }), /Opção inválida em "Atendimento"/);
    await assert.rejects(() => env.gs.submitPublicForm(token, { ...ok, k1: [['Noite']] }), /Opção inválida em "Dias"/);
    await env.gs.submitPublicForm(token, ok);

    const [response] = await env.gs.listFormResponses(tokens[MEMBER], form.id);
    const by = (id) => response.answers.find((a) => a.fieldId === id);
    assert.equal(by('s1').value, '9');
    assert.equal(by('r1').value, '4');
    assert.equal(by('g1').value, 'Rapidez: Bom; Cordialidade: Ruim');
    same(by('k1').grid, [{ row: 'Seg', values: ['Manhã', 'Tarde'] }]);

    // Link individual do CRM: usa o tema e a capa do formulário
    const withLink = await env.gs.createDealFormLink(tokens[MEMBER], deal.id, form.id, 7);
    const linkPage = await env.gs.getPublicForm(tokenOf(withLink.forms[0].url));
    assert.equal(linkPage.cover, COVER);
    assert.equal(linkPage.theme.color, 'teal');
  });
});

describe('formulários: papéis', () => {
  const input = (name) => ({ name, description: '', fields: [{ id: 'a1', type: 'short', label: 'Nome', help: '', required: true, options: [] }] });
  const as = (env, tokens, org, role, apps = {}) => env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role, apps });

  test('Leitor vê formulários e respostas, não cria nem edita nem liga link', async () => {
    const { env, tokens, org, byName, deal } = await setup();
    await as(env, tokens, org, 'VIEWER');
    const forms = await env.gs.listFormTemplates(tokens[MEMBER], org.id);
    assert.ok(forms.every((f) => !f.canDelete));
    await env.gs.listFormResponses(tokens[MEMBER], byName('Contrato').id);
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input('Novo')), /não tem permissão/);
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, byName('Contrato').id, input('Contrato')), /não tem permissão/);
    await assert.rejects(() => env.gs.setFormAccepting(tokens[MEMBER], byName('Contrato').id, true), /não tem permissão/);
    await assert.rejects(() => env.gs.createDealFormLink(tokens[MEMBER], deal.id, byName('Contrato').id, 30), /não tem permissão/);
  });

  test('Editor exclui o seu, não o alheio; Administrador do app exclui qualquer e exclui respostas', async () => {
    const { env, tokens, org } = await setup();
    const mine = await env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input('Meu'));
    const theirs = await env.gs.saveFormTemplate(tokens[ORG_ADMIN], org.id, null, input('Do gerente'));
    const list = await env.gs.listFormTemplates(tokens[MEMBER], org.id);
    assert.equal(list.find((f) => f.id === mine.id).canDelete, true);
    assert.equal(list.find((f) => f.id === theirs.id).canDelete, false);
    await assert.rejects(() => env.gs.deleteFormTemplate(tokens[MEMBER], theirs.id), /administradores deste app/);
    await env.gs.deleteFormTemplate(tokens[MEMBER], mine.id);
    await as(env, tokens, org, 'VIEWER', { formularios: 'ADMIN' });
    assert.ok((await env.gs.listFormTemplates(tokens[MEMBER], org.id)).every((f) => f.canDelete));
    await env.gs.deleteFormTemplate(tokens[MEMBER], theirs.id);
  });

  test('Editor rebaixado a Leitor não exclui o próprio formulário', async () => {
    const { env, tokens, org } = await setup();
    const mine = await env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input('Meu'));
    await as(env, tokens, org, 'VIEWER');
    await assert.rejects(() => env.gs.deleteFormTemplate(tokens[MEMBER], mine.id), /não tem permissão/);
  });

  test('formulários exigem o app instalado, inclusive para o CRM gerar link', async () => {
    const { env, tokens, org, deal } = await setup();
    const [template] = await env.gs.listFormTemplates(tokens[MEMBER], org.id);
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['crm']);
    await assert.rejects(() => env.gs.saveFormTemplate(tokens[MEMBER], org.id, null, input('Xis')), /não está instalado/);
    await assert.rejects(() => env.gs.listFormTemplates(tokens[MEMBER], org.id), /O app Formulários não está instalado/);
    await assert.rejects(() => env.gs.createDealFormLink(tokens[MEMBER], deal.id, template.id, 10), /O app Formulários não está instalado/);
  });

  test('anexos: Leitor do CRM baixa e não envia; Editor exclui o que enviou; Administrador do app exclui o alheio', async () => {
    const { env, tokens, org, deal } = await setup();
    const pdf = Buffer.from('%PDF-1').toString('base64');
    const up = (who) => env.gs.uploadAttachment(tokens[who], { owner: 'crm', recordId: deal.id, name: 'a.pdf', mimeType: 'application/pdf', data: pdf });
    const theirs = await up(ORG_ADMIN);
    const mine = await up(MEMBER);
    await assert.rejects(() => env.gs.deleteAttachment(tokens[MEMBER], theirs.id), /administradores deste app/);
    await env.gs.deleteAttachment(tokens[MEMBER], mine.id);
    await as(env, tokens, org, 'EDITOR', { crm: 'VIEWER' });
    await env.gs.downloadAttachment(tokens[MEMBER], theirs.id);
    await assert.rejects(() => up(MEMBER), /não tem permissão/);
    await as(env, tokens, org, 'EDITOR', { crm: 'ADMIN' });
    await env.gs.deleteAttachment(tokens[MEMBER], theirs.id);
  });
});
