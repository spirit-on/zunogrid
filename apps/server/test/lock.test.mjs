import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';

/** Anota a chave de cada trava pedida. */
function spyLocks(env) {
  const keys = [];
  const store = env.mem.platform.store;
  const tryLock = store.tryLock;
  store.tryLock = async (key, ...rest) => {
    keys.push(key);
    return tryLock(key, ...rest);
  };
  return keys;
}

describe('trava', () => {
  test('dados de uma org usam a trava da org; chaves de org e usuários, a delas', async () => {
    const { env, tokens } = await loggedIn([{ email: OWNER, nome: 'Dona', ativo: 'SIM', papel: 'OWNER' }]);
    const keys = spyLocks(env);

    const acme = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
    const beta = await env.gs.createOrganization(tokens[OWNER], { name: 'Beta', key: 'BETA', logo: null });
    assert.deepEqual(keys.splice(0), ['organizacoes', 'organizacoes']);

    await withApps(env, tokens[OWNER], acme);
    await withApps(env, tokens[OWNER], beta);
    assert.deepEqual(keys.splice(0), [`apps.${acme.id}`, `apps.${beta.id}`], 'instalar/desinstalar: trava dos apps da org');

    await env.gs.updateOrganization(tokens[OWNER], acme.id, { name: 'Acme SA', key: 'ACME', logo: null });
    assert.deepEqual(keys.splice(0), ['organizacoes'], 'chave de org é única no Zunogrid todo, mesmo editando uma org');

    const board = await env.gs.getCrmBoard(tokens[OWNER], acme.id);
    keys.splice(0);
    await env.gs.createDeal(tokens[OWNER], acme.id, {
      title: 'Venda', priority: 0, stageId: board.stages[1].id, contactId: null, expectedRevenue: null, probability: null, owners: [],
      expectedClose: '', tags: [], description: '', campaign: '', medium: '', source: '', referredById: null,
    });
    assert.ok(keys.length > 0 && keys.every((k) => k === `org.${acme.id}`), `esperava org.${acme.id}, veio ${keys}`);

    keys.splice(0);
    await env.gs.listFormTemplates(tokens[OWNER], beta.id); // cria os formulários padrão
    assert.ok(keys.length > 0 && keys.every((k) => k === `org.${beta.id}`), `esperava org.${beta.id}, veio ${keys}`);

    keys.splice(0);
    await env.gs.saveUser(tokens[OWNER], { email: 'nova@exemplo.com', name: 'Nova', role: 'MEMBER', active: true });
    assert.deepEqual(keys, ['usuarios'], 'usuários: mesma trava do cadastro feito por uma org');
  });
});
