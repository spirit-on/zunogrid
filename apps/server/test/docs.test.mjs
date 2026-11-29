import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const APP_ADMIN = 'gerente@exemplo.com';
const EDITOR = 'editor@exemplo.com';
const OTHER = 'outra@exemplo.com';
const VIEWER = 'leitor@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');
const NOT_FOUND = /Página não encontrada/;

async function setup(apps) {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: APP_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: EDITOR, nome: 'Editor', ativo: 'SIM' },
    { email: OTHER, nome: 'Outra', ativo: 'SIM' },
    { email: VIEWER, nome: 'Leitor', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  const org = apps ? await withApps(env, tokens[OWNER], created, apps) : await withApps(env, tokens[OWNER], created);
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: APP_ADMIN, role: 'EDITOR', apps: { documentos: 'ADMIN' } });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: EDITOR, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: OTHER, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
  const t = (email) => tokens[email];
  const page = (email, input = {}) => env.gs.createDocItem(t(email), org.id, { parentId: null, private: false, ...input });
  const titles = async (email) => (await env.gs.listDocItems(t(email), org.id)).map((i) => i.title).sort();
  return { ...ctx, org, t, page, titles };
}

describe('documentos: árvore', () => {
  test('cria e lista páginas da org e subpáginas, na ordem pedida', async () => {
    const { env, org, t, page } = await setup();
    const a = await page(EDITOR, { title: 'A' });
    const b = await page(EDITOR, { title: 'B' });
    const c = await page(EDITOR, { title: '  C\n ', icon: '📕' });
    assert.equal(c.title, 'C');
    assert.equal(c.icon, '📕');
    const child = await page(OTHER, { parentId: a.id, title: 'Filha' });
    assert.equal(child.parentId, a.id);
    assert.equal(child.createdByName, 'Outra');
    // C antes de B
    await env.gs.moveDocItem(t(EDITOR), c.id, null, b.id, false);
    const roots = (await env.gs.listDocItems(t(EDITOR), org.id)).filter((i) => !i.parentId).sort((x, y) => (x.order < y.order ? -1 : 1));
    assert.deepEqual(roots.map((i) => i.title), ['A', 'C', 'B']);
    const renamed = await env.gs.updateDocItem(t(OTHER), a.id, { title: 'A2', icon: '' });
    assert.equal(renamed.title, 'A2');
    assert.equal(renamed.updatedByName, 'Outra');
  });

  test('privada só aparece para quem criou', async () => {
    const { env, org, t, page, titles } = await setup();
    await page(EDITOR, { title: 'Pública' });
    const secret = await page(EDITOR, { title: 'Segredo', private: true });
    const sub = await page(EDITOR, { title: 'Sub', parentId: secret.id, private: false });
    assert.equal(sub.private, true, 'subpágina herda o privado');
    assert.deepEqual(await titles(EDITOR), ['Pública', 'Segredo', 'Sub']);
    for (const who of [OTHER, APP_ADMIN, OWNER]) {
      assert.deepEqual(await titles(who), ['Pública'], who);
      await assert.rejects(env.gs.openDocPage(t(who), secret.id), NOT_FOUND);
      await assert.rejects(env.gs.updateDocItem(t(who), secret.id, { title: 'x' }), NOT_FOUND);
      await assert.rejects(env.gs.deleteDocItem(t(who), sub.id), NOT_FOUND);
      await assert.rejects(env.gs.createDocItem(t(who), org.id, { parentId: secret.id, private: true }), NOT_FOUND);
      await assert.rejects(env.gs.uploadAttachment(t(who), { owner: 'documentos', recordId: secret.id, name: 'a.png', mimeType: 'image/png', data: PNG }));
    }
    const mine = await env.gs.uploadAttachment(t(EDITOR), { owner: 'documentos', recordId: secret.id, name: 'a.png', mimeType: 'image/png', data: PNG });
    await assert.rejects(env.gs.downloadAttachment(t(APP_ADMIN), mine.id), /não encontrado/);
    await assert.rejects(env.gs.listDocItems(t(OUTSIDER), org.id), /não encontrada/);
  });

  test('leitor vê e não mexe', async () => {
    const { env, org, t, page, titles } = await setup();
    const a = await page(EDITOR, { title: 'A' });
    assert.deepEqual(await titles(VIEWER), ['A']);
    const [seen] = await env.gs.listDocItems(t(VIEWER), org.id);
    assert.equal(seen.canEdit, false);
    assert.equal(seen.canDelete, false);
    await assert.rejects(page(VIEWER, { title: 'B' }));
    await assert.rejects(page(VIEWER, { title: 'B', private: true }));
    await assert.rejects(env.gs.updateDocItem(t(VIEWER), a.id, { title: 'x' }));
    await assert.rejects(env.gs.moveDocItem(t(VIEWER), a.id, null, null, false));
    await assert.rejects(env.gs.deleteDocItem(t(VIEWER), a.id));
  });

  test('mover para dentro de si mesma ou de um descendente é recusado', async () => {
    const { env, t, page } = await setup();
    const a = await page(EDITOR, { title: 'A' });
    const b = await page(EDITOR, { title: 'B', parentId: a.id });
    const c = await page(EDITOR, { title: 'C', parentId: b.id });
    await assert.rejects(env.gs.moveDocItem(t(EDITOR), a.id, a.id, null, false), /dentro dela mesma/);
    await assert.rejects(env.gs.moveDocItem(t(EDITOR), a.id, c.id, null, false), /dentro dela mesma/);
    const tree = await env.gs.moveDocItem(t(EDITOR), c.id, null, null, false);
    assert.equal(tree.find((i) => i.id === c.id).parentId, null);
  });

  test('levar ao Privado só com toda a subárvore sua; leva as subpáginas', async () => {
    const { env, org, t, page, titles } = await setup();
    const a = await page(EDITOR, { title: 'A' });
    const other = await page(OTHER, { title: 'Dela', parentId: a.id });
    await assert.rejects(env.gs.moveDocItem(t(EDITOR), a.id, null, null, true), /criou/);
    await env.gs.deleteDocItem(t(OTHER), other.id);
    await page(EDITOR, { title: 'Minha', parentId: a.id });
    const tree = await env.gs.moveDocItem(t(EDITOR), a.id, null, null, true);
    assert.ok(tree.filter((i) => i.title === 'A' || i.title === 'Minha').every((i) => i.private));
    assert.deepEqual(await titles(OTHER), []);
    // De volta para a Organização: quem criou a raiz.
    await env.gs.moveDocItem(t(EDITOR), a.id, null, null, false);
    assert.deepEqual(await titles(OTHER), ['A', 'Minha']);
    // Não dá para pendurar página da org numa privada (seções diferentes) sem levá-la ao Privado.
    const priv = await page(EDITOR, { title: 'P', private: true });
    await assert.rejects(env.gs.moveDocItem(t(EDITOR), a.id, priv.id, null, false));
    assert.ok(org.id);
  });

  test('excluir leva subpáginas, conteúdo e anexos', async () => {
    const { env, t, page } = await setup();
    const a = await page(EDITOR, { title: 'A' });
    const b = await page(EDITOR, { title: 'B', parentId: a.id });
    const keep = await page(EDITOR, { title: 'Fica' });
    const file = await env.gs.uploadAttachment(t(EDITOR), { owner: 'documentos', recordId: b.id, name: 'b.png', mimeType: 'image/png', data: PNG });
    assert.equal((await env.gs.downloadAttachment(t(OTHER), file.id)).name, 'b.png');
    const removed = await env.gs.deleteDocItem(t(EDITOR), a.id);
    assert.deepEqual(removed.sort(), [a.id, b.id].sort());
    await assert.rejects(env.gs.downloadAttachment(t(EDITOR), file.id), /não encontrado/);
    assert.equal(env.records('anexos').length, 0);
    assert.equal(env.state.files.size, 0, 'arquivo apagado do Storage');
    assert.deepEqual(env.records('docs_itens').map((r) => r.id), [keep.id]);
  });

  test('imagens das páginas: só PNG, JPG, WebP ou GIF de verdade', async () => {
    const { env, t, page } = await setup();
    const p = await page(EDITOR, { title: 'A' });
    const up = (name, mimeType, data) => env.gs.uploadAttachment(t(EDITOR), { owner: 'documentos', recordId: p.id, name, mimeType, data });
    const html = Buffer.from('<script>alert(1)</script>').toString('base64');
    await assert.rejects(up('x.html', 'text/html', html), /Só imagens/);
    await assert.rejects(up('x.png', 'text/html', PNG), /Só imagens/);
    await assert.rejects(up('x.png', 'image/png', html), /Só imagens/);
    await assert.rejects(up('x.svg', 'image/svg+xml', html), /Só imagens/);
    await assert.rejects(up('x.pdf', 'application/pdf', Buffer.from('%PDF-1').toString('base64')), /Só imagens/);
    const ok = await up('x.png', 'image/png', PNG);
    assert.equal((await env.gs.downloadAttachment(t(OTHER), ok.id)).mimeType, 'image/png');
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64');
    await up('x.jpg', 'image/jpeg', jpg);
  });

  test('editor exclui o que criou; admin do app exclui de outros; editor não exclui de outro', async () => {
    const { env, t, page } = await setup();
    const mine = await page(EDITOR, { title: 'Minha' });
    const hers = await page(OTHER, { title: 'Dela' });
    assert.equal(mine.canDelete, true);
    await assert.rejects(env.gs.deleteDocItem(t(EDITOR), hers.id));
    await env.gs.deleteDocItem(t(EDITOR), mine.id);
    await env.gs.deleteDocItem(t(APP_ADMIN), hers.id);
  });

  test('editor não exclui página de outro pendurada sob a sua; admin do app exclui a subárvore', async () => {
    const { env, t, page } = await setup();
    const mine = await page(EDITOR, { title: 'Minha' });
    const hers = await page(OTHER, { title: 'Dela' });
    await env.gs.moveDocItem(t(EDITOR), hers.id, mine.id, null, false);
    await assert.rejects(env.gs.deleteDocItem(t(EDITOR), mine.id), /subpáginas de outras pessoas/);
    assert.equal(env.records('docs_itens').length, 2);
    assert.deepEqual((await env.gs.deleteDocItem(t(APP_ADMIN), mine.id)).sort(), [mine.id, hers.id].sort());
  });

  test('app não instalado recusa', async () => {
    const { env, org, t } = await setup(['projetos']);
    await assert.rejects(env.gs.listDocItems(t(OWNER), org.id), /não está instalado|não encontrad/);
  });
});
