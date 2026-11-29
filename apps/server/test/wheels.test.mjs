import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ORG_ADMIN = 'gerente@exemplo.com';
const MEMBER = 'membro@exemplo.com';
const OTHER = 'outra@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' },
    { email: ORG_ADMIN, nome: 'Gerente', ativo: 'SIM' },
    { email: MEMBER, nome: 'Membro', ativo: 'SIM' },
    { email: OTHER, nome: 'Outra', ativo: 'SIM' },
    { email: OUTSIDER, nome: 'De Fora', ativo: 'SIM' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ORG_ADMIN, role: 'ADMIN' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'MEMBER' });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: OTHER, role: 'MEMBER' });
  return { ...ctx, org };
}

const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const input = {
  name: 'Daily',
  entries: [
    { id: 'a', label: '  Ana  ', out: false },
    { id: 'b', label: 'Bruno\nSilva', out: true },
    { id: 'c', label: '   ', out: false },
  ],
  removeWinner: true,
  duration: 6,
  history: [{ label: 'Bruno Silva', at: '2026-11-27T12:00:00.000Z' }],
};

describe('roleta', () => {
  test('membro cria, lista e edita; nomes limpos; excluir é de quem criou ou gestor; de fora não vê', async () => {
    const { env, tokens, org } = await setup();
    const first = await env.gs.listWheels(tokens[MEMBER], org.id);
    same(first.wheels, []);
    same(first.members, ['Gerente', 'Membro', 'Outra']);

    const created = await env.gs.saveWheel(tokens[MEMBER], org.id, null, input);
    same(created.entries, [
      { id: 'a', label: 'Ana', out: false },
      { id: 'b', label: 'Bruno Silva', out: true },
    ]);
    assert.equal(created.removeWinner, true);
    assert.equal(created.duration, 6);
    same(created.history, input.history);
    assert.equal(created.createdByName, 'Membro');
    assert.equal(created.canDelete, true);

    const edited = await env.gs.saveWheel(tokens[OTHER], org.id, created.id, { ...input, name: 'Daily de sexta', removeWinner: false });
    assert.equal(edited.name, 'Daily de sexta');
    assert.equal(edited.updatedByName, 'Outra');
    assert.equal(edited.canDelete, false);
    assert.equal((await env.gs.listWheels(tokens[OTHER], org.id)).wheels[0].removeWinner, false);

    await assert.rejects(() => env.gs.saveWheel(tokens[MEMBER], org.id, null, { ...input, name: ' ' }), /Dê um nome/);
    await assert.rejects(() => env.gs.saveWheel(tokens[MEMBER], org.id, null, { ...input, duration: 60 }), /de 2 a 15 segundos/);
    await assert.rejects(
      () => env.gs.saveWheel(tokens[MEMBER], org.id, null, { ...input, entries: [{ id: 'x', label: 'A', out: false }, { id: 'x', label: 'B', out: false }] }),
      /Lista de nomes inválida/,
    );
    const many = Array.from({ length: 201 }, (_, i) => ({ id: `n${i}`, label: `Nome ${i}`, out: false }));
    await assert.rejects(() => env.gs.saveWheel(tokens[MEMBER], org.id, null, { ...input, entries: many }), /no máximo 200/);

    await assert.rejects(() => env.gs.listWheels(tokens[OUTSIDER], org.id), /Organização não encontrada/);
    await assert.rejects(() => env.gs.deleteWheel(tokens[OUTSIDER], created.id), /Roleta não encontrada/);
    await assert.rejects(() => env.gs.saveWheel(tokens[OUTSIDER], org.id, created.id, input), /Organização não encontrada/);
    await assert.rejects(() => env.gs.deleteWheel(tokens[OTHER], created.id), /Só quem criou/);
    await env.gs.deleteWheel(tokens[ORG_ADMIN], created.id);
    same((await env.gs.listWheels(tokens[MEMBER], org.id)).wheels, []);
  });

  test('app desinstalado bloqueia', async () => {
    const { env, tokens, org } = await setup();
    const apps = org.apps.filter((a) => a !== 'roleta');
    await env.gs.setOrgApps(tokens[OWNER], org.id, apps);
    await assert.rejects(() => env.gs.listWheels(tokens[MEMBER], org.id), /não está instalado/);
  });
});

describe('roleta: papéis', () => {
  test('Leitor lista e não salva', async () => {
    const { env, tokens, org } = await setup();
    const w = await env.gs.saveWheel(tokens[OTHER], org.id, null, input);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: {} });
    const list = await env.gs.listWheels(tokens[MEMBER], org.id);
    assert.equal(list.wheels.length, 1);
    assert.equal(list.wheels[0].canDelete, false);
    await assert.rejects(() => env.gs.saveWheel(tokens[MEMBER], org.id, null, input), /não tem permissão/);
    await assert.rejects(() => env.gs.saveWheel(tokens[MEMBER], org.id, w.id, input), /não tem permissão/);
  });

  test('Editor rebaixado a Leitor não exclui a própria; Administrador do app exclui a alheia', async () => {
    const { env, tokens, org } = await setup();
    const mine = await env.gs.saveWheel(tokens[MEMBER], org.id, null, input);
    const theirs = await env.gs.saveWheel(tokens[OTHER], org.id, null, { ...input, name: 'Outra' });
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: {} });
    await assert.rejects(() => env.gs.deleteWheel(tokens[MEMBER], mine.id), /não tem permissão/);
    await env.gs.setOrgMember(tokens[OWNER], org.id, { email: MEMBER, role: 'VIEWER', apps: { roleta: 'ADMIN' } });
    await env.gs.deleteWheel(tokens[MEMBER], theirs.id);
  });
});
