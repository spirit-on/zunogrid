import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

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
  const stage = (name) => board.stages.find((s) => s.name === name);
  return { ...ctx, org, board, stage };
}

const blankDeal = {
  title: '', priority: 0, stageId: '', contactId: null, expectedRevenue: null, probability: null, owners: [], expectedClose: '',
  tags: [], description: '', campaign: '', medium: '', source: '', referredById: null,
};
const deal = (stageId, extra = {}) => ({ ...blankDeal, title: 'Clínica Bem Estar — sistema', stageId, ...extra });

const blankContact = {
  kind: 'COMPANY', name: 'Clínica Bem Estar', email: '', phone: '', companyId: null, jobTitle: '', document: '', stateRegistration: '',
  municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '',
  country: '', tags: [], notes: '', photo: null,
};

describe('crm', () => {
  test('primeira abertura cria o funil padrão, na ordem', async () => {
    const { env, tokens, org, board } = await setup();
    assert.deepEqual(
      [...board.stages].map((s) => `${s.name}:${s.kind}:${s.probability}`),
      ['Adormecidos:SLEEPING:0', 'Leads:OPEN:5', 'Primeiro contato:OPEN:10', 'Follow-up:OPEN:20', 'Reunião marcada:OPEN:40',
        'Proposta enviada:OPEN:60', 'Negociação:OPEN:80', 'Ganho:WON:100', 'Perdido:LOST:0'],
    );
    assert.deepEqual([...board.people].map((p) => p.name), ['Gerente', 'Membro']);
    const ownerBoard = await env.gs.getCrmBoard(tokens[OWNER], org.id);
    assert.deepEqual([...ownerBoard.people].map((p) => p.name), ['Dona', 'Gerente', 'Membro'], 'OWNER global entra na lista');
  });

  test('membro cria com contato, responsáveis e marcadores; quem é de fora não vê', async () => {
    const { env, tokens, org, stage } = await setup();
    const contact = await env.gs.createContact(tokens[MEMBER], org.id, blankContact);
    const created = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, {
      contactId: contact.id, expectedRevenue: 1250000, owners: [MEMBER, ORG_ADMIN.toUpperCase()], tags: ['Quente', 'quente', 'Saúde'],
      expectedClose: '2026-12-31', campaign: 'Black Friday', medium: 'Instagram', source: 'Anúncio',
    }));
    assert.equal(created.contactName, 'Clínica Bem Estar');
    assert.equal(created.expectedRevenue, 1250000);
    assert.equal(created.probability, 5, 'probabilidade automática = a da etapa');
    assert.equal(created.probabilityIsManual, false);
    assert.deepEqual([...created.owners], [MEMBER, ORG_ADMIN]);
    assert.equal(created.tagIds.length, 2, '"quente" reaproveita "Quente"');
    assert.equal(created.history[0].kind, 'CREATED');
    assert.equal(created.history[0].authorName, 'Membro');

    const board = await env.gs.getCrmBoard(tokens[MEMBER], org.id);
    assert.equal(board.deals.length, 1);
    assert.deepEqual([...board.campaigns], ['Black Friday']);
    await assert.rejects(() => env.gs.getCrmBoard(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.getDeal(tokens[OUTSIDER], created.id), /Oportunidade não encontrada/);
  });

  test('validações: responsável de fora, contato de outra org, data e etapa final na criação', async () => {
    const { env, tokens, org, stage } = await setup();
    const leads = stage('Leads').id;
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(leads, { owners: [OUTSIDER] })), /não é membro/);
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(leads, { expectedClose: '2026-02-30' })), /Data de fechamento inválida/);
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(leads, { expectedRevenue: 12.5 })), /Receita esperada inválida/);
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Ganho').id)), /etapa em andamento/);
    const other = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Outra', key: 'OUTRA', logo: null }));
    const foreign = await env.gs.createContact(tokens[OWNER], other.id, blankContact);
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(leads, { contactId: foreign.id })), /Contato não encontrado/);
  });

  test('mover registra no histórico; perder exige motivo; reabrir', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const moved = await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Reunião marcada').id });
    assert.equal(moved.probability, 40);
    await assert.rejects(() => env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Perdido').id }), /motivo da perda/);
    const lost = await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Perdido').id, lostReason: 'Preço' });
    assert.equal(lost.lostReason, 'Preço');
    await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Follow-up').id });
    const full = await env.gs.getDeal(tokens[MEMBER], d.id);
    assert.equal(full.lostReason, '');
    assert.deepEqual([...full.history].map((h) => h.kind).sort(), ['CREATED', 'LOST', 'REOPENED', 'STAGE']);
    assert.ok(full.history.some((h) => h.text === 'Moveu de Leads para Reunião marcada.'));
  });

  test('probabilidade manual fica, mesmo trocando de etapa; null volta para a automática', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { probability: 70 }));
    assert.equal((await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Follow-up').id })).probability, 70);
    const updated = await env.gs.updateDeal(tokens[MEMBER], d.id, deal(stage('Leads').id, { probability: null }));
    assert.equal(updated.probability, 20, 'automática da etapa atual (Follow-up)');
    assert.equal(updated.stageId, stage('Follow-up').id, 'updateDeal não muda a etapa');
  });

  test('prioridade: no formulário e direto pelo card; fora de 0–3 é recusada', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { priority: 2 }));
    assert.equal(d.priority, 2);
    assert.equal((await env.gs.setDealPriority(tokens[MEMBER], d.id, 3)).priority, 3);
    await assert.rejects(() => env.gs.setDealPriority(tokens[MEMBER], d.id, 4), /Prioridade deve ser de 0 a 3/);
    const { priority, ...withoutPriority } = deal(stage('Leads').id);
    void priority;
    assert.equal((await env.gs.createDeal(tokens[MEMBER], org.id, withoutPriority)).priority, 0, 'sem o campo = 0');
    await assert.rejects(() => env.gs.setDealPriority(tokens[OUTSIDER], d.id, 1), /Oportunidade não encontrada/);
  });

  test('notas: autor ou gestor apagam; membro não apaga a nota de outro', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const note = await env.gs.addDealNote(tokens[ORG_ADMIN], d.id, '  Ligar na segunda.  ');
    assert.equal(note.text, 'Ligar na segunda.');
    await assert.rejects(() => env.gs.addDealNote(tokens[MEMBER], d.id, '   '), /Escreva a nota/);
    await assert.rejects(() => env.gs.deleteDealNote(tokens[MEMBER], d.id, note.id), /Só quem escreveu/);
    const mine = await env.gs.addDealNote(tokens[MEMBER], d.id, 'Minha nota');
    await env.gs.deleteDealNote(tokens[MEMBER], d.id, mine.id);
    await env.gs.deleteDealNote(tokens[OWNER], d.id, note.id);
    assert.equal((await env.gs.getDeal(tokens[MEMBER], d.id)).history.filter((h) => h.kind === 'NOTE').length, 0);
  });

  test('funil: só gestor muda; renomeia, cria, reordena; não exclui etapa com oportunidades', async () => {
    const { env, tokens, org, board, stage } = await setup();
    const inputs = board.stages.map(({ id, name, kind, probability }) => ({ id, name, kind, probability }));
    await assert.rejects(() => env.gs.saveCrmStages(tokens[MEMBER], org.id, inputs), /Só administradores deste app/);

    const next = inputs.map((s) => (s.name === 'Primeiro contato' ? { ...s, name: 'Contato iniciado' } : s));
    next.splice(5, 0, { id: null, name: 'Demonstração', kind: 'OPEN', probability: 50 });
    const saved = await env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, next);
    assert.equal(saved[2].name, 'Contato iniciado');
    assert.equal(saved[5].name, 'Demonstração');

    await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const withoutLeads = saved.filter((s) => s.name !== 'Leads');
    await assert.rejects(() => env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, withoutLeads), /"Leads" tem 1 oportunidade/);
    const withoutWon = saved.filter((s) => s.kind !== 'WON');
    await assert.rejects(() => env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, withoutWon), /uma etapa de ganho e uma de perda/);
    const wonMiddle = [saved[7], ...saved.filter((s) => s !== saved[7])];
    await assert.rejects(() => env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, wonMiddle), /Adormecidos fica no começo|Ganho e Perdido ficam no fim/);
    const turnWon = saved.map((s) => (s.kind === 'WON' ? { ...s, kind: 'OPEN' } : s));
    await assert.rejects(() => env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, turnWon), /fixas/);
  });

  test('excluir: só gestor; leva junto histórico e anexos (arquivo apagado)', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const file = await env.gs.uploadAttachment(tokens[MEMBER], { owner: 'crm', recordId: d.id, name: 'proposta.pdf', mimeType: 'application/pdf', data: Buffer.from('%PDF-1').toString('base64') });
    await assert.rejects(() => env.gs.deleteDeal(tokens[MEMBER], d.id), /Só administradores deste app/);
    await env.gs.deleteDeal(tokens[ORG_ADMIN], d.id);
    await assert.rejects(() => env.gs.getDeal(tokens[OWNER], d.id), /Oportunidade não encontrada/);
    assert.equal(env.records('crm_historico').length, 0);
    assert.equal(env.records('anexos').length, 0);
    assert.equal([...env.state.files.keys()].some((k) => k.endsWith('-proposta.pdf')), false, 'arquivo apagado do Storage');
    await assert.rejects(() => env.gs.downloadAttachment(tokens[MEMBER], file.id), /Anexo não encontrado/);
  });

  test('marcadores: gestor renomeia e exclui (sai das oportunidades)', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { tags: ['Quente', 'Saúde'] }));
    const [quente] = (await env.gs.getCrmBoard(tokens[MEMBER], org.id)).tags.filter((t) => t.name === 'Quente');
    await assert.rejects(() => env.gs.updateCrmTag(tokens[MEMBER], quente.id, { name: 'Morno', color: 'red' }), /Só administradores/);
    await assert.rejects(() => env.gs.updateCrmTag(tokens[ORG_ADMIN], quente.id, { name: 'saúde', color: 'red' }), /Já existe/);
    assert.equal((await env.gs.updateCrmTag(tokens[ORG_ADMIN], quente.id, { name: 'Morno', color: 'red' })).name, 'Morno');
    await env.gs.deleteCrmTag(tokens[ORG_ADMIN], quente.id);
    assert.equal((await env.gs.getDeal(tokens[MEMBER], d.id)).tagIds.length, 1);
  });

  test('sem o app Contatos, o CRM não lista nem grava contato (as oportunidades continuam)', async () => {
    const { env, tokens, org, stage } = await setup();
    const c = await env.gs.createContact(tokens[MEMBER], org.id, { kind: 'PERSON', name: 'Fulana', email: '', phone: '', companyId: null, jobTitle: '', document: '', stateRegistration: '', municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', country: '', tags: [], notes: '', photo: null });
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { contactId: c.id }));
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos', 'crm']);
    const board = await env.gs.getCrmBoard(tokens[MEMBER], org.id);
    assert.equal(board.deals.find((x) => x.id === d.id).contactId, null, 'sem Contatos, o quadro não mostra o contato');
    await assert.rejects(() => env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { contactId: c.id })), /app Contatos não está instalado/);
    await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id)); // sem contato, normal
  });

  test('app CRM desinstalado: servidor recusa', async () => {
    const { env, tokens, org } = await setup();
    await env.gs.setOrgApps(tokens[OWNER], org.id, ['projetos', 'contatos']);
    await assert.rejects(() => env.gs.getCrmBoard(tokens[MEMBER], org.id), /O app CRM não está instalado/);
  });
});

const task = (extra = {}) => ({ title: 'Ligar para confirmar', kind: 'CALL', assignee: null, due: '', ...extra });

describe('tarefas', () => {
  test('membro cria, edita, conclui e reabre; concluir vai para o histórico; resumo conta', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { owners: [MEMBER] }));
    let full = await env.gs.addDealTask(tokens[MEMBER], d.id, task({ assignee: ORG_ADMIN, due: '2026-12-01' }));
    assert.equal(full.tasks.length, 1);
    const [t] = full.tasks;
    assert.equal(t.assigneeName, 'Gerente');
    assert.equal(t.stageId, null);
    full = await env.gs.addDealTask(tokens[MEMBER], d.id, task({ title: 'Mandar proposta', kind: 'EMAIL', due: '2026-11-28' }));
    assert.deepEqual([...full.tasks].map((x) => x.title), ['Mandar proposta', 'Ligar para confirmar'], 'por prazo');

    full = await env.gs.updateDealTask(tokens[MEMBER], t.id, task({ title: 'Ligar na segunda', assignee: MEMBER, due: '2026-11-30' }));
    assert.equal(full.tasks.find((x) => x.id === t.id).title, 'Ligar na segunda');

    full = await env.gs.setDealTaskDone(tokens[MEMBER], t.id, true);
    const done = full.tasks.find((x) => x.id === t.id);
    assert.ok(done.doneAt);
    assert.equal(done.doneBy, MEMBER);
    assert.equal(full.history[0].kind, 'TASK');
    assert.match(full.history[0].text, /Concluiu a tarefa: Ligar na segunda/);
    assert.equal(full.tasks.at(-1).id, t.id, 'concluída vai para o fim');

    const summary = (await env.gs.getCrmBoard(tokens[MEMBER], org.id)).deals.find((x) => x.id === d.id);
    assert.equal(summary.openTasks, 1);
    assert.equal(summary.doneTasks, 1);
    assert.equal(summary.nextTaskDue, '2026-11-28');

    full = await env.gs.setDealTaskDone(tokens[MEMBER], t.id, false);
    assert.equal(full.tasks.find((x) => x.id === t.id).doneAt, '');

    const list = await env.gs.listCrmTasks(tokens[MEMBER], org.id);
    assert.deepEqual([...list].map((x) => x.dealTitle), ['Clínica Bem Estar — sistema', 'Clínica Bem Estar — sistema']);
    await assert.rejects(() => env.gs.listCrmTasks(tokens[OUTSIDER], org.id), /Organização não encontrada/);
  });

  test('validações e permissões: responsável de fora, prazo, tipo; excluir só autor ou gestor', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    await assert.rejects(() => env.gs.addDealTask(tokens[MEMBER], d.id, task({ assignee: OUTSIDER })), /não é membro/);
    await assert.rejects(() => env.gs.addDealTask(tokens[MEMBER], d.id, task({ due: '2026-02-30' })), /Prazo inválido/);
    await assert.rejects(() => env.gs.addDealTask(tokens[MEMBER], d.id, task({ kind: 'FAX' })), /Tipo de tarefa inválido/);
    await assert.rejects(() => env.gs.addDealTask(tokens[MEMBER], d.id, task({ title: ' ' })), /Descreva a tarefa/);
    await assert.rejects(() => env.gs.addDealTask(tokens[OUTSIDER], d.id, task()), /Oportunidade não encontrada/);

    const t = (await env.gs.addDealTask(tokens[ORG_ADMIN], d.id, task())).tasks[0];
    await assert.rejects(() => env.gs.setDealTaskDone(tokens[OUTSIDER], t.id, true), /Oportunidade não encontrada/);
    await assert.rejects(() => env.gs.deleteDealTask(tokens[MEMBER], t.id), /Só quem criou a tarefa/);
    const mine = (await env.gs.addDealTask(tokens[MEMBER], d.id, task({ title: 'Minha' }))).tasks.find((x) => x.title === 'Minha');
    assert.equal((await env.gs.deleteDealTask(tokens[MEMBER], mine.id)).tasks.length, 1);
    assert.equal((await env.gs.deleteDealTask(tokens[ORG_ADMIN], t.id)).tasks.length, 0);
  });

  test('roteiro da etapa: tarefas nascem ao entrar (prazo e responsável); não repete; criar já na etapa também', async () => {
    const { env, tokens, org, board, stage } = await setup();
    const inputs = board.stages.map(({ id, name, kind, probability, tasks }) =>
      name === 'Reunião marcada'
        ? { id, name, kind, probability, tasks: [{ title: 'Confirmar a reunião', kind: 'WHATSAPP', days: 1 }, { title: 'Preparar a demo', kind: 'TODO', days: 0 }] }
        : { id, name, kind, probability, tasks },
    );
    await assert.rejects(
      () => env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, inputs.map((s) => (s.name === 'Leads' ? { ...s, tasks: [{ title: 'x', kind: 'TODO', days: 999 }] } : s))),
      /de 0 a 365 dias/,
    );
    const saved = await env.gs.saveCrmStages(tokens[ORG_ADMIN], org.id, inputs);
    assert.equal(saved.find((s) => s.name === 'Reunião marcada').tasks.length, 2);

    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { owners: [ORG_ADMIN, MEMBER] }));
    assert.equal(d.tasks.length, 0);
    const moved = await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Reunião marcada').id });
    assert.equal(moved.openTasks, 2);
    const full = await env.gs.getDeal(tokens[MEMBER], d.id);
    const confirm = full.tasks.find((t) => t.title === 'Confirmar a reunião');
    assert.equal(confirm.kind, 'WHATSAPP');
    assert.equal(confirm.assignee, ORG_ADMIN, 'primeiro responsável');
    assert.equal(confirm.stageId, stage('Reunião marcada').id);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    assert.equal(full.tasks.find((t) => t.title === 'Preparar a demo').due, today);
    assert.ok(confirm.due > today);

    await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Leads').id });
    await env.gs.moveDeal(tokens[MEMBER], d.id, { stageId: stage('Reunião marcada').id });
    assert.equal((await env.gs.getDeal(tokens[MEMBER], d.id)).tasks.length, 2, 'ida e volta não duplica');

    const direct = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Reunião marcada').id));
    assert.equal(direct.tasks.length, 2);
    assert.equal(direct.tasks[0].assignee, MEMBER, 'sem responsável: quem criou');

    await env.gs.deleteDeal(tokens[ORG_ADMIN], d.id);
    assert.equal((await env.gs.listCrmTasks(tokens[MEMBER], org.id)).length, 2, 'excluir oportunidade leva as tarefas');
  });
});

describe('menções', () => {
  test('nota com @ avisa por e-mail quem foi mencionado (menos quem escreveu); de fora é recusado', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const before = env.state.outbox.length;
    await env.gs.addDealNote(tokens[MEMBER], d.id, '@Gerente pode ligar amanhã?', [ORG_ADMIN, MEMBER]);
    const sent = env.state.outbox.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, ORG_ADMIN);
    assert.match(sent[0].subject, /Membro mencionou você em "Clínica Bem Estar — sistema"/);
    assert.match(sent[0].html, new RegExp(`#/o/ACME/crm/${d.id}`));
    assert.match(sent[0].text, /@Gerente pode ligar amanhã\?/);
    await assert.rejects(() => env.gs.addDealNote(tokens[MEMBER], d.id, 'oi', [OUTSIDER]), /não é membro/);
    assert.equal((await env.gs.getDeal(tokens[MEMBER], d.id)).history.filter((h) => h.kind === 'NOTE').length, 1);
  });
});

describe('anexos', () => {
  const pdf = Buffer.from('%PDF-1.4 conteúdo de teste').toString('base64');

  test('envia, lista na oportunidade, baixa igual e registra no histórico; de fora não baixa', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const info = await env.gs.uploadAttachment(tokens[MEMBER], { owner: 'crm', recordId: d.id, name: 'proposta.pdf', mimeType: 'application/pdf', data: pdf });
    assert.equal(info.size, Buffer.from(pdf, 'base64').length);
    assert.equal(info.uploadedByName, 'Membro');
    const full = await env.gs.getDeal(tokens[ORG_ADMIN], d.id);
    assert.deepEqual([...full.attachments].map((a) => a.name), ['proposta.pdf']);
    assert.ok(full.history.some((h) => h.kind === 'ATTACHMENT' && /Anexou proposta.pdf/.test(h.text)));
    const down = await env.gs.downloadAttachment(tokens[ORG_ADMIN], info.id);
    assert.equal(down.data, pdf);
    assert.equal(down.name, 'proposta.pdf');
    await assert.rejects(() => env.gs.downloadAttachment(tokens[OUTSIDER], info.id), /Anexo não encontrado/);
    // Caminho no Storage: anexos / org / crm / oportunidade / <uuid>-nome
    const path = [...env.state.files.keys()].find((k) => k.endsWith('-proposta.pdf'));
    assert.deepEqual(path.split('/').slice(0, 4), ['anexos', org.id, 'crm', d.id]);
    assert.equal(env.state.files.get(path).contentType, 'application/pdf');
  });

  test('recusa tipo proibido, arquivo grande demais e base64 inválido', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const up = (extra) => env.gs.uploadAttachment(tokens[MEMBER], { owner: 'crm', recordId: d.id, name: 'a.pdf', mimeType: 'application/pdf', data: pdf, ...extra });
    await assert.rejects(() => up({ name: 'virus.exe' }), /Tipo de arquivo não aceito \(\.exe\)/);
    await assert.rejects(() => up({ data: 'A'.repeat(14_000_000) }), /passa de 10 MB/);
    await assert.rejects(() => up({ data: 'não é base64!' }), /corrompido/);
    await assert.rejects(() => up({ owner: 'outro' }), /Requisição inválida/);
    await assert.rejects(() => env.gs.uploadAttachment(tokens[OUTSIDER], { owner: 'crm', recordId: d.id, name: 'a.pdf', mimeType: 'application/pdf', data: pdf }), /Oportunidade não encontrada/);
  });

  test('excluir: quem enviou ou gestor; some do Storage', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const info = await env.gs.uploadAttachment(tokens[ORG_ADMIN], { owner: 'crm', recordId: d.id, name: 'contrato.pdf', mimeType: 'application/pdf', data: pdf });
    await assert.rejects(() => env.gs.deleteAttachment(tokens[MEMBER], info.id), /Só quem enviou/);
    await env.gs.deleteAttachment(tokens[ORG_ADMIN], info.id);
    assert.equal((await env.gs.getDeal(tokens[MEMBER], d.id)).attachments.length, 0);
    assert.equal([...env.state.files.keys()].some((k) => k.endsWith('-contrato.pdf')), false);
  });
});

describe('crm: papéis', () => {
  const VIEWER = 'leitor@exemplo.com';
  async function withViewer() {
    const ctx = await setup();
    const { env, tokens, org } = ctx;
    env.mem.collections.get('usuarios').set(VIEWER, { email: VIEWER, nome: 'Leitor', ativo: 'SIM', papel: '', criado_em: '', criado_por: '', atualizado_em: '', ultimo_login_em: '', senha_definida: 'SIM' });
    tokens[VIEWER] = `tok:${VIEWER}`;
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
    return ctx;
  }

  test('Leitor vê quadro, ficha e tarefas, e não grava', async () => {
    const { env, tokens, org, stage } = await withViewer();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const full = await env.gs.addDealTask(tokens[MEMBER], d.id, task());
    await env.gs.getCrmBoard(tokens[VIEWER], org.id);
    await env.gs.getDeal(tokens[VIEWER], d.id);
    await env.gs.listCrmTasks(tokens[VIEWER], org.id);
    const t = full.tasks[0].id;
    const denied = [
      () => env.gs.createDeal(tokens[VIEWER], org.id, deal(stage('Leads').id)),
      () => env.gs.updateDeal(tokens[VIEWER], d.id, deal(stage('Leads').id, { title: 'Outro' })),
      () => env.gs.moveDeal(tokens[VIEWER], d.id, { stageId: stage('Follow-up').id }),
      () => env.gs.setDealPriority(tokens[VIEWER], d.id, 2),
      () => env.gs.addDealNote(tokens[VIEWER], d.id, 'oi'),
      () => env.gs.addDealTask(tokens[VIEWER], d.id, task()),
      () => env.gs.updateDealTask(tokens[VIEWER], t, task({ title: 'X' })),
      () => env.gs.setDealTaskDone(tokens[VIEWER], t, true),
      () => env.gs.deleteDealTask(tokens[VIEWER], t),
    ];
    for (const fn of denied) await assert.rejects(fn, /não tem permissão/);
  });

  test('Administrador do app (não admin da org) configura funil, marcadores e exclui oportunidade; Editor não', async () => {
    const { env, tokens, org, board, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { tags: ['Quente'] }));
    const inputs = board.stages.map(({ id, name, kind, probability }) => ({ id, name, kind, probability }));
    await assert.rejects(() => env.gs.saveCrmStages(tokens[MEMBER], org.id, inputs), /administradores deste app/);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'EDITOR', apps: { crm: 'ADMIN' } });
    await env.gs.saveCrmStages(tokens[MEMBER], org.id, inputs);
    const [tag] = (await env.gs.getCrmBoard(tokens[MEMBER], org.id)).tags;
    await env.gs.updateCrmTag(tokens[MEMBER], tag.id, { name: 'Morno', color: 'red' });
    await env.gs.deleteDeal(tokens[MEMBER], d.id);
  });

  test('Editor exclui a própria nota/tarefa, não a alheia; Administrador do app exclui a alheia', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const note = await env.gs.addDealNote(tokens[ORG_ADMIN], d.id, 'Do gerente');
    const t = (await env.gs.addDealTask(tokens[ORG_ADMIN], d.id, task())).tasks[0].id;
    await assert.rejects(() => env.gs.deleteDealNote(tokens[MEMBER], d.id, note.id), /administradores deste app/);
    await assert.rejects(() => env.gs.deleteDealTask(tokens[MEMBER], t), /administradores deste app/);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: { crm: 'ADMIN' } });
    await env.gs.deleteDealNote(tokens[MEMBER], d.id, note.id);
    await env.gs.deleteDealTask(tokens[MEMBER], t);
  });

  test('Editor rebaixado a Leitor não apaga a própria nota', async () => {
    const { env, tokens, org, stage } = await setup();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id));
    const note = await env.gs.addDealNote(tokens[MEMBER], d.id, 'Minha');
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.deleteDealNote(tokens[MEMBER], d.id, note.id), /não tem permissão/);
  });

  test('Leitor pode ser responsável e mencionado', async () => {
    const { env, tokens, org, stage } = await withViewer();
    const d = await env.gs.createDeal(tokens[MEMBER], org.id, deal(stage('Leads').id, { owners: [VIEWER] }));
    assert.ok(d.owners.some((o) => (o.email ?? o) === VIEWER));
    const before = env.state.outbox.length;
    await env.gs.addDealNote(tokens[MEMBER], d.id, '@Leitor olha isso', [VIEWER]);
    assert.ok(env.state.outbox.slice(before).some((m) => m.to === VIEWER));
  });
});
