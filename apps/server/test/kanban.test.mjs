import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, purge, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com'; // Editor
const BIA = 'bia@exemplo.com'; // Editor
const GERENTE = 'gerente@exemplo.com'; // Administrador do app
const VIEWER = 'leitor@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';
const ITEM_NOT_FOUND = /Item não encontrado/;
const PROJECT_NOT_FOUND = /Projeto não encontrado/;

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
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: GERENTE, role: 'EDITOR', apps: { projetos: 'ADMIN' } });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
  const project = await env.gs.createProject(tokens[OWNER], org.id, { name: 'Smart Hub', key: 'SHV', logo: null });
  const t = (email) => tokens[email];
  const create = (email, input) => env.gs.createKanbanItem(t(email), project.id, { typeId: 'task', title: 'Item', ...input });
  const board = (email = ANA) => env.gs.getKanbanBoard(t(email), project.id);
  return { ...ctx, org, project, t, create, board };
}

describe('kanban: quadro e itens', () => {
  test('quadro padrão, números por projeto e acesso', async () => {
    const { env, project, t, create, board } = await setup();
    const b = await board();
    assert.deepEqual(b.config.statuses.map((s) => s.name), ['A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
    assert.deepEqual(b.config.types.map((x) => x.level), ['EPIC', 'STANDARD', 'STANDARD', 'STANDARD', 'SUBTASK']);
    const a = await create(ANA, { title: 'Login com senha', typeId: 'story' });
    const c = await create(BIA, { title: 'Erro no cadastro', typeId: 'bug', priority: 'HIGH', assignee: ANA });
    assert.equal(a.key, 'SHV-1');
    assert.equal(c.key, 'SHV-2');
    assert.equal(a.statusId, 'todo', 'nasce na primeira coluna "a fazer"');
    assert.equal(c.reporter, BIA);
    assert.equal((await env.gs.getKanbanItem(t(VIEWER), project.id, 'shv-2')).title, 'Erro no cadastro', 'Leitor vê; chave sem diferenciar maiúsculas');
    await assert.rejects(() => env.gs.getKanbanItem(t(ANA), project.id, 'SHV-99'), ITEM_NOT_FOUND);
    await assert.rejects(() => env.gs.getKanbanItem(t(ANA), project.id, 'OUT-1'), ITEM_NOT_FOUND);
    await assert.rejects(() => create(VIEWER, { title: 'x' }), /permissão|Leitor|não pode/i);
    await assert.rejects(() => board(OUTSIDER), PROJECT_NOT_FOUND);
    await assert.rejects(() => create(ANA, { assignee: OUTSIDER }), /não é membro/);
    assert.equal((await board()).items.length, 2);
  });

  test('subtarefas, épicos e níveis', async () => {
    const { env, t, create } = await setup();
    const epic = await create(ANA, { title: 'Onboarding', typeId: 'epic' });
    const story = await create(ANA, { title: 'Tela de boas-vindas', typeId: 'story', epicId: epic.id });
    assert.equal(story.epicId, epic.id);
    await assert.rejects(() => create(ANA, { typeId: 'subtask', title: 'solta' }), /item pai/);
    const sub = await create(BIA, { typeId: 'subtask', title: 'Texto', parentId: story.id });
    await assert.rejects(() => create(ANA, { typeId: 'subtask', title: 'neta', parentId: sub.id }), /Subtarefa não tem subtarefa/);
    await assert.rejects(() => create(ANA, { typeId: 'task', title: 'x', epicId: story.id }), /Épico não encontrado/);
    await assert.rejects(() => create(ANA, { typeId: 'epic', title: 'x', epicId: epic.id }), /Só itens do quadro/);
    await assert.rejects(() => env.gs.updateKanbanItem(t(ANA), story.id, { typeId: 'epic' }), /mesmo nível/);
    await env.gs.moveKanbanItem(t(BIA), sub.id, { statusId: 'done', beforeId: null });
    const full = await env.gs.getKanbanItem(t(ANA), story.projectId, story.key);
    assert.deepEqual(full.subtasks, { total: 1, done: 1 });
    assert.equal(full.subtaskItems[0].title, 'Texto');
    // Excluir o épico: a história fica, sem épico.
    await env.gs.deleteKanbanItem(t(ANA), epic.id);
    assert.equal((await env.gs.getKanbanItem(t(ANA), story.projectId, story.key)).epicId, null);
  });

  test('mover: ordem entre vizinhos, concluído e histórico', async () => {
    const { env, t, create, board } = await setup();
    const a = await create(ANA, { title: 'A' });
    const b = await create(ANA, { title: 'B' });
    const c = await create(ANA, { title: 'C' });
    await env.gs.moveKanbanItem(t(ANA), c.id, { statusId: 'todo', beforeId: a.id });
    const order = (await board()).items.filter((i) => i.statusId === 'todo').sort((x, y) => x.order - y.order).map((i) => i.title);
    assert.deepEqual(order, ['C', 'A', 'B']);
    const done = await env.gs.moveKanbanItem(t(BIA), b.id, { statusId: 'done', beforeId: null });
    assert.ok(done.doneAt);
    const back = await env.gs.moveKanbanItem(t(BIA), b.id, { statusId: 'doing', beforeId: null });
    assert.equal(back.doneAt, null);
    const full = await env.gs.getKanbanItem(t(ANA), b.projectId, b.key);
    assert.deepEqual(full.history.filter((h) => h.kind === 'STATUS').map((h) => h.text).sort(), ['A fazer → Concluído', 'Concluído → Em andamento']);
    await assert.rejects(() => env.gs.moveKanbanItem(t(VIEWER), a.id, { statusId: 'done', beforeId: null }));
  });

  test('editar registra histórico; excluir: quem criou ou Administrador', async () => {
    const { env, t, create } = await setup();
    const item = await create(ANA, { title: 'Relatório' });
    const edited = await env.gs.updateKanbanItem(t(BIA), item.id, { priority: 'HIGHEST', assignee: BIA, points: 5, dueDate: '2026-12-10', title: 'Relatório mensal' });
    assert.equal(edited.title, 'Relatório mensal');
    assert.equal(edited.assignee, BIA);
    assert.equal(edited.points, 5);
    const kinds = edited.history.map((h) => h.kind);
    assert.ok(kinds.includes('ASSIGNEE') && kinds.includes('FIELD') && kinds.includes('CREATED'));
    await assert.rejects(() => env.gs.updateKanbanItem(t(ANA), item.id, { dueDate: '10/12/2026' }), /Prazo inválido/);
    assert.equal(edited.canDelete, false, 'Bia não criou');
    await assert.rejects(() => env.gs.deleteKanbanItem(t(BIA), item.id), /Só quem criou/);
    const other = await create(BIA, { title: 'Outro' });
    await env.gs.deleteKanbanItem(t(GERENTE), other.id);
    await env.gs.addKanbanComment(t(BIA), item.id, 'vou ver', []);
    const sub = await create(BIA, { typeId: 'subtask', title: 's', parentId: item.id });
    await env.gs.deleteKanbanItem(t(ANA), item.id);
    await assert.rejects(() => env.gs.getKanbanItem(t(ANA), item.projectId, sub.key), ITEM_NOT_FOUND, 'subtarefas saem junto');
    assert.equal(env.mem.collections.get('kanban_comentarios')?.size ?? 0, 0);
  });
});

describe('kanban: comentários', () => {
  test('menção avisa por e-mail; editar só quem escreveu; excluir quem escreveu ou Administrador', async () => {
    const { env, t, create } = await setup();
    const item = await create(ANA, { title: 'Contrato' });
    await assert.rejects(() => env.gs.addKanbanComment(t(ANA), item.id, 'oi @fora', [OUTSIDER]), /não é membro/);
    const withComment = await env.gs.addKanbanComment(t(ANA), item.id, 'Olha isso @Bia', [BIA]);
    const comment = withComment.commentList[0];
    assert.equal(comment.authorName, 'Ana');
    const mail = env.state.outbox.find((m) => m.to === BIA && /mencionou/.test(m.subject));
    assert.match(mail.subject, /Ana mencionou você em SHV-1/);
    await assert.rejects(() => env.gs.updateKanbanComment(t(BIA), comment.id, 'mudei'), /Só quem escreveu/);
    assert.equal((await env.gs.updateKanbanComment(t(ANA), comment.id, 'Olha isso')).commentList[0].text, 'Olha isso');
    await assert.rejects(() => env.gs.deleteKanbanComment(t(BIA), comment.id), /Só quem escreveu/);
    assert.equal((await env.gs.deleteKanbanComment(t(GERENTE), comment.id)).commentList.length, 0);
    await assert.rejects(() => env.gs.addKanbanComment(t(VIEWER), item.id, 'x', []));
  });
});

describe('kanban: configuração', () => {
  test('só o Administrador; coluna com itens não sai; marcador excluído sai dos itens', async () => {
    const { env, project, t, create, board } = await setup();
    const config = (await board()).config;
    await assert.rejects(() => env.gs.saveKanbanConfig(t(ANA), project.id, config));
    const withLabel = await env.gs.saveKanbanConfig(t(GERENTE), project.id, { ...config, labels: [{ id: '', name: 'Front', color: 'blue' }] });
    const label = withLabel.labels[0];
    assert.ok(label.id);
    const item = await create(ANA, { title: 'Tela', labels: [label.id] });
    assert.deepEqual(item.labels, [label.id]);
    await assert.rejects(
      () => env.gs.saveKanbanConfig(t(GERENTE), project.id, { ...withLabel, statuses: withLabel.statuses.filter((s) => s.id !== 'todo') }),
      /Mova os itens da coluna "A fazer"/,
    );
    await assert.rejects(() => env.gs.saveKanbanConfig(t(GERENTE), project.id, { ...withLabel, statuses: withLabel.statuses.filter((s) => s.category !== 'DONE') }), /Concluído/);
    await env.gs.saveKanbanConfig(t(GERENTE), project.id, { ...withLabel, labels: [] });
    assert.deepEqual((await env.gs.getKanbanItem(t(ANA), project.id, item.key)).labels, []);
    const renamed = await env.gs.saveKanbanConfig(t(GERENTE), project.id, {
      ...withLabel,
      labels: [],
      statuses: [...withLabel.statuses.map((s) => (s.id === 'todo' ? { ...s, name: 'Backlog' } : s)), { id: '', name: 'Bloqueado', category: 'DOING' }],
    });
    assert.equal(renamed.statuses.length, 5);
    assert.equal((await board()).config.statuses[0].name, 'Backlog');
  });

  test('desinstalar e limpar: itens, comentários e histórico saem junto com os projetos', async () => {
    const { env, org, t, create } = await setup();
    const item = await create(ANA, { title: 'x' });
    await env.gs.addKanbanComment(t(ANA), item.id, 'y', []);
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'projetos'));
    env.state.clockOffset = 31 * 24 * 60 * 60 * 1000;
    await purge(env);
    for (const name of ['kanban_itens', 'kanban_comentarios', 'kanban_historico', 'projetos']) assert.equal(env.mem.collections.get(name)?.size ?? 0, 0, name);
  });
});
