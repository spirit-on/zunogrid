import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import * as Y from 'yjs';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const VIEWER = 'leitor@exemplo.com';

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ANA, nome: 'Ana', ativo: 'SIM' },
    { email: BIA, nome: 'Bia', ativo: 'SIM' },
    { email: VIEWER, nome: 'Leitor', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
  const t = (email) => tokens[email];
  const page = await env.gs.createDocItem(t(ANA), org.id, { parentId: null, private: false, title: 'Página' });
  return { ...ctx, org, t, page };
}

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
/** Uma pessoa escrevendo num Y.Doc próprio; devolve a atualização (base64). */
function typing(doc, text) {
  let update = null;
  const grab = (u) => (update = u);
  doc.on('update', grab);
  doc.getText('t').insert(doc.getText('t').length, text);
  doc.off('update', grab);
  return b64(update);
}
/** Aplica um DocSync num Y.Doc novo e devolve o texto. */
function textOf(...syncs) {
  const doc = new Y.Doc();
  for (const sync of syncs) {
    if (sync.state) Y.applyUpdate(doc, Buffer.from(sync.state, 'base64'));
    for (const u of sync.updates) Y.applyUpdate(doc, Buffer.from(u.data, 'base64'));
  }
  return doc.getText('t').toString();
}

describe('documentos: edição simultânea', () => {
  test('duas pessoas editam ao mesmo tempo e as versões convergem', async () => {
    const { env, t, page } = await setup();
    const a = new Y.Doc();
    const b = new Y.Doc();
    const [ra, rb] = await Promise.all([
      env.gs.pushDocUpdate(t(ANA), page.id, typing(a, 'Olá '), 0),
      env.gs.pushDocUpdate(t(BIA), page.id, typing(b, 'mundo'), 0),
    ]);
    const seqs = [ra, rb].flatMap((r) => r.updates.map((u) => u.seq));
    assert.deepEqual([...new Set(seqs)].sort(), [1, 2]);
    const opened = await env.gs.openDocPage(t(VIEWER), page.id);
    assert.equal(opened.item.title, 'Página');
    assert.equal(opened.sync.seq, 2);
    const text = textOf(opened.sync);
    assert.ok(text.includes('Olá ') && text.includes('mundo'), text);
    assert.equal(env.state.live.get(`docs.${page.id}`).versao, '2');
    const later = await env.gs.pullDocUpdates(t(ANA), page.id, 2);
    assert.deepEqual(later, { seq: 2, state: null, updates: [] });
  });

  test('compacta depois de 100 e quem ficou para trás recebe o estado', async () => {
    const { env, t, page } = await setup();
    const a = new Y.Doc();
    for (let i = 0; i < 101; i++) await env.gs.pushDocUpdate(t(ANA), page.id, typing(a, `${i};`), i);
    const loose = env.records('docs_atualizacoes').filter((r) => r.item_id === page.id);
    assert.ok(loose.length <= 1, `soltas: ${loose.length}`);
    const behind = await env.gs.pullDocUpdates(t(BIA), page.id, 3);
    assert.ok(behind.state, 'manda o estado inteiro');
    assert.equal(behind.seq, 101);
    assert.equal(textOf(behind), a.getText('t').toString());
    const fresh = await env.gs.openDocPage(t(BIA), page.id);
    assert.equal(textOf(fresh.sync), a.getText('t').toString());
  });

  test('leitor recebe mas não envia; privada de outro não abre', async () => {
    const { env, org, t, page } = await setup();
    await assert.rejects(env.gs.pushDocUpdate(t(VIEWER), page.id, typing(new Y.Doc(), 'x'), 0));
    const secret = await env.gs.createDocItem(t(ANA), org.id, { parentId: null, private: true, title: 'S' });
    for (const call of [
      () => env.gs.openDocPage(t(BIA), secret.id),
      () => env.gs.pullDocUpdates(t(BIA), secret.id, 0),
      () => env.gs.pushDocUpdate(t(BIA), secret.id, typing(new Y.Doc(), 'x'), 0),
      () => env.gs.setDocCursor(t(BIA), secret.id, '{}'),
    ]) {
      await assert.rejects(call(), /Página não encontrada/);
    }
  });

  test('atualização malformada ou grande demais é recusada sem gravar', async () => {
    const { env, t, page } = await setup();
    await assert.rejects(env.gs.pushDocUpdate(t(ANA), page.id, b64(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0x01])), 0), /Edição inválida/);
    await assert.rejects(env.gs.pushDocUpdate(t(ANA), page.id, 'não é base64!', 0), /Edição inválida/);
    await assert.rejects(env.gs.pushDocUpdate(t(ANA), page.id, 'A'.repeat(350_004), 0), /grande demais/);
    assert.equal(env.records('docs_atualizacoes').length, 0);
    assert.equal((await env.gs.pullDocUpdates(t(ANA), page.id, 0)).updates.length, 0);
  });

  test('página grande demais recusa a edição', async () => {
    const { env, t, page } = await setup();
    const a = new Y.Doc();
    const chunk = () => typing(a, randomBytes(120_000).toString('hex')); // ~240 KB → ~320 mil em base64
    await env.gs.pushDocUpdate(t(ANA), page.id, chunk(), 0);
    await env.gs.pushDocUpdate(t(ANA), page.id, chunk(), 0);
    await assert.rejects(async () => {
      for (let i = 0; i < 3; i++) await env.gs.pushDocUpdate(t(ANA), page.id, chunk(), 0);
    }, /grande demais/);
    const sync = await env.gs.pullDocUpdates(t(ANA), page.id, -1);
    assert.ok((sync.state?.length ?? 0) <= 900_000);
  });

  test('canal de página privada guarda o dono (a regra só deixa ele ler); volta à org e o dono sai', async () => {
    const { env, org, t, page } = await setup();
    await env.gs.setDocCursor(t(ANA), page.id, '{}');
    assert.ok(!env.state.live.get(`docs.${page.id}`).dono);
    await env.gs.moveDocItem(t(ANA), page.id, null, null, true);
    assert.equal(env.state.live.get(`docs.${page.id}`).dono, ANA);
    await env.gs.pushDocUpdate(t(ANA), page.id, typing(new Y.Doc(), 'x'), 0);
    assert.equal(env.state.live.get(`docs.${page.id}`).dono, ANA);
    const fresh = await env.gs.createDocItem(t(ANA), org.id, { parentId: null, private: true, title: 'P' });
    assert.equal(env.state.live.get(`docs.${fresh.id}`)?.dono, ANA, 'canal nasce com o dono');
    // Edições e cursores não regravam o dono (só criar e mover, sob a trava da árvore): sem corrida com mover.
    env.state.live.get(`docs.${fresh.id}`).dono = 'marca';
    await env.gs.pushDocUpdate(t(ANA), fresh.id, typing(new Y.Doc(), 'y'), 0);
    await env.gs.setDocCursor(t(ANA), fresh.id, '{}');
    assert.equal(env.state.live.get(`docs.${fresh.id}`).dono, 'marca');
    await env.gs.moveDocItem(t(ANA), page.id, null, null, false);
    assert.equal(env.state.live.get(`docs.${page.id}`).dono, '');
  });

  test('canal sem dono (de antes da regra ou gravação que falhou) ganha o dono ao abrir a página', async () => {
    const { env, org, t } = await setup();
    const priv = await env.gs.createDocItem(t(ANA), org.id, { parentId: null, private: true, title: 'P' });
    const pub = await env.gs.createDocItem(t(ANA), org.id, { parentId: null, private: false, title: 'O' });
    delete env.state.live.get(`docs.${priv.id}`).dono;
    delete env.state.live.get(`docs.${pub.id}`).dono;
    await env.gs.openDocPage(t(ANA), priv.id);
    await env.gs.openDocPage(t(ANA), pub.id);
    assert.equal(env.state.live.get(`docs.${priv.id}`).dono, ANA);
    assert.equal(env.state.live.get(`docs.${pub.id}`).dono, '');
  });

  test('cursor aparece no canal e some depois de 25 s', async () => {
    const { env, t, page } = await setup();
    await env.gs.setDocCursor(t(ANA), page.id, '{"a":1}');
    await env.gs.setDocCursor(t(VIEWER), page.id, '{"a":2}');
    const channel = () => env.state.live.get(`docs.${page.id}`);
    assert.deepEqual(Object.values(channel().cursores).map((c) => c.n).sort(), ['Ana', 'Leitor']);
    assert.ok(!('titulo' in channel()));
    env.state.clockOffset = 26_000;
    await env.gs.setDocCursor(t(BIA), page.id, '{"a":3}');
    assert.deepEqual(Object.values(channel().cursores).map((c) => c.n), ['Bia']);
    await env.gs.setDocCursor(t(BIA), page.id, null);
    assert.deepEqual(Object.values(channel().cursores), []);
    await assert.rejects(env.gs.setDocCursor(t(ANA), page.id, 'x'.repeat(2_001)));
  });
});
