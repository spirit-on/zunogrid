import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { identityOf } from '../.test-build/server.mjs';
import { definePassword, setup } from './helpers.mjs';

const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const ZE = 'ze@exemplo.com';
const PASS = 'senhaforte1';
const MIN = 60_000;

const WRONG = /^Error: E-mail ou senha incorretos\.$/;
const lockedFor = (n) => new RegExp(`^Error: Conta bloqueada\\. Tente de novo em ${n} min\\.$`);
const TOTAL = /^Error: Conta bloqueada\. Redefina sua senha pelo "Esqueci a senha"\.$/;
const NETWORK = /^Error: Muitas tentativas desta rede\. Tente de novo em alguns minutos\.$/;

async function ready() {
  const env = setup([
    { email: ANA, nome: 'Ana', ativo: 'SIM', papel: 'OWNER' },
    { email: BIA, nome: 'Bia', ativo: 'SIM' },
    { email: ZE, nome: 'Zé', ativo: 'NAO' },
  ]);
  await definePassword(env, ANA, PASS);
  await definePassword(env, BIA, PASS);
  env.state.cache.clear();
  env.state.ip = '200.1.1.1';
  return env;
}

const login = (env, email, password) => env.gs.signInWithPassword({ email, password });
const fail = async (env, email, n, re = WRONG) => {
  for (let i = 0; i < n; i++) await assert.rejects(() => login(env, email, 'errada123'), re);
};
const later = (env, ms) => (env.state.clockOffset += ms);

describe('login com bloqueio escalonado', () => {
  test('senha certa devolve customToken e zera os erros', async () => {
    const env = await ready();
    await fail(env, ANA, 4);
    const { customToken } = await login(env, ANA, PASS);
    assert.equal(customToken, `custom:${env.state.authUsers.get(ANA).uid}`);
    await fail(env, ANA, 4); // a contagem recomeçou: ainda não bloqueia
  });

  test('escala 1/3/6/9/12 e total', async () => {
    const env = await ready();
    await fail(env, ANA, 4);
    await assert.rejects(() => login(env, ANA, 'errada123'), lockedFor(1));
    await assert.rejects(() => login(env, ANA, PASS), lockedFor(1), 'senha certa não entra durante o bloqueio');
    for (const n of [3, 6, 9, 12]) {
      later(env, 13 * MIN);
      await assert.rejects(() => login(env, ANA, 'errada123'), lockedFor(n));
    }
    later(env, 13 * MIN);
    await assert.rejects(() => login(env, ANA, 'errada123'), TOTAL);
    later(env, 48 * 60 * MIN);
    await assert.rejects(() => login(env, ANA, PASS), TOTAL, 'o total não vence');
  });

  test('24 h sem erro zera', async () => {
    const env = await ready();
    await fail(env, ANA, 4);
    later(env, 25 * 60 * MIN);
    await fail(env, ANA, 4);
    await login(env, ANA, PASS);
  });

  test('redefinir a senha destrava o total', async () => {
    const env = await ready();
    await fail(env, ANA, 4);
    await assert.rejects(() => login(env, ANA, 'x'), lockedFor(1));
    for (let i = 0; i < 5; i++) {
      later(env, 13 * MIN);
      await assert.rejects(() => login(env, ANA, 'x'));
    }
    await assert.rejects(() => login(env, ANA, PASS), TOTAL);
    env.state.cache.clear();
    await definePassword(env, ANA, 'outrasenha9');
    await login(env, ANA, 'outrasenha9');
  });

  test('e-mail inexistente, inativo ou sem senha bloqueiam igual', async () => {
    const env = await ready();
    for (const email of ['ninguem@exemplo.com', ZE]) {
      await fail(env, email, 4);
      await assert.rejects(() => login(env, email, 'errada123'), lockedFor(1));
    }
    const env2 = setup([{ email: 'semsenha@exemplo.com', nome: 'S', ativo: 'SIM' }]);
    await assert.rejects(() => login(env2, 'semsenha@exemplo.com', 'qualquer1'), WRONG);
  });

  test('e-mail com maiúsculas e espaços cai no mesmo contador', async () => {
    const env = await ready();
    await fail(env, ' Ana@Exemplo.COM ', 2);
    await fail(env, ANA, 2);
    await assert.rejects(() => login(env, 'ANA@exemplo.com', 'errada123'), lockedFor(1));
    later(env, 2 * MIN);
    await login(env, ' Ana@Exemplo.COM ', PASS);
  });

  test('tentativas simultâneas não pulam degrau', async () => {
    const env = await ready();
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => login(env, ANA, 'errada123')));
    assert.ok(results.every((r) => r.status === 'rejected'));
    const [lock] = env.records('bloqueios_login');
    assert.equal(lock.degrau, '0');
    assert.equal(lock.erros, '5');
    await assert.rejects(() => login(env, ANA, PASS), lockedFor(1));
  });

  test('rajada em paralelo: só 5 senhas são conferidas', async () => {
    const env = await ready();
    const store = env.mem.platform.store;
    const get = store.get.bind(store);
    let checked = 0;
    store.get = async (name, id) => {
      if (name === 'credenciais') checked++;
      return get(name, id);
    };
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => login(env, ANA, 'errada123')));
    assert.equal(checked, 5, 'a senha guardada só é lida (e conferida) 5 vezes');
    assert.equal(results.filter((r) => /incorretos/.test(String(r.reason))).length, 4, 'só 4 respostas de senha errada');
    assert.equal(results.filter((r) => /Conta bloqueada/.test(String(r.reason))).length, 16);
    assert.equal(env.records('bloqueios_login')[0].erros, '5');
    await assert.rejects(() => login(env, ANA, PASS), lockedFor(1));
  });

  test('rede: rajada em paralelo não passa de 30', async () => {
    const env = await ready();
    const burst = Array.from({ length: 40 }, (_, i) => login(env, `r${i}@exemplo.com`, 'errada123'));
    const results = await Promise.allSettled(burst);
    assert.equal(results.filter((r) => /incorretos/.test(String(r.reason))).length, 30);
    assert.equal(results.filter((r) => /desta rede/.test(String(r.reason))).length, 10);
  });

  test('rede: 30 erros em 10 min bloqueiam a /24 e a /48 do IPv6', async () => {
    const env = await ready();
    for (let i = 0; i < 30; i++) {
      env.state.ip = `10.1.1.${i}`;
      await assert.rejects(() => login(env, `x${i}@exemplo.com`, 'errada123'), WRONG);
    }
    env.state.ip = '10.1.1.200';
    await assert.rejects(() => login(env, BIA, PASS), NETWORK);
    env.state.ip = '10.1.2.1';
    await login(env, BIA, PASS);

    for (let i = 0; i < 30; i++) {
      env.state.ip = `2001:db8:a:${i.toString(16)}::1`;
      await assert.rejects(() => login(env, `y${i}@exemplo.com`, 'errada123'), WRONG);
    }
    env.state.ip = '2001:0db8:000a:ffff::9';
    await assert.rejects(() => login(env, BIA, PASS), NETWORK);
    later(env, 11 * MIN);
    await login(env, BIA, PASS);
  });

  test('e-mail malformado: senha errada, sem gravar bloqueio', async () => {
    const env = await ready();
    for (const email of ['', 'a/b@exemplo.com', 'sem-arroba', 'x'.repeat(300)]) {
      await assert.rejects(() => login(env, email, 'errada123'), WRONG);
    }
    assert.equal(env.records('bloqueios_login').length, 0);
  });

  test('rede: o bloqueio dura 10 min a partir do 30º erro', async () => {
    const env = await ready();
    for (let i = 0; i < 29; i++) {
      env.state.ip = `10.7.7.${i}`;
      await assert.rejects(() => login(env, `w${i}@exemplo.com`, 'errada123'), WRONG);
    }
    later(env, 9 * MIN);
    await assert.rejects(() => login(env, 'w99@exemplo.com', 'errada123'), WRONG);
    later(env, 9 * MIN);
    env.state.ip = '10.7.7.250';
    await assert.rejects(() => login(env, BIA, PASS), NETWORK, 'ainda dentro dos 10 min do 30º erro');
    later(env, 2 * MIN);
    await login(env, BIA, PASS);
  });

  test('bloqueio total avisa por e-mail só quem tem cadastro ativo', async () => {
    const env = await ready();
    const toTotal = async (email) => {
      await fail(env, email, 4);
      await assert.rejects(() => login(env, email, 'x'), lockedFor(1));
      for (let i = 0; i < 5; i++) {
        later(env, 13 * MIN);
        await assert.rejects(() => login(env, email, 'x'));
      }
    };
    const before = env.state.outbox.length;
    await toTotal(ANA);
    await toTotal('ninguem@exemplo.com');
    const sent = env.state.outbox.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, ANA);
    assert.match(sent[0].text, /#\/esqueci-senha/);
  });
});

describe('quem identifica', () => {
  test('só token do nosso login (custom) e com e-mail verificado', () => {
    const base = { email: 'a@x.com', email_verified: true };
    assert.equal(identityOf({ ...base, firebase: { sign_in_provider: 'password' } }), null, 'login antigo não vale');
    assert.equal(identityOf({ ...base, firebase: { sign_in_provider: 'custom' } }), 'a@x.com');
    assert.equal(identityOf({ email: 'a@x.com', firebase: { sign_in_provider: 'custom' } }), null);
    assert.equal(identityOf(undefined), null);
  });
});

describe('Destravar (Usuários)', () => {
  const lockIn = async (env, token, email) => (await env.gs.listUsers(token)).find((u) => u.email === email).lock;

  test('listUsers mostra o bloqueio e OWNER destrava', async () => {
    const env = await ready();
    assert.equal(await lockIn(env, `tok:${ANA}`, BIA), null);
    await fail(env, BIA, 4);
    await assert.rejects(() => login(env, BIA, 'x'), lockedFor(1));
    const timed = await lockIn(env, `tok:${ANA}`, BIA);
    assert.equal(timed.total, false);
    assert.ok(Date.parse(timed.until) > Date.now());
    later(env, 2 * MIN);
    assert.equal(await lockIn(env, `tok:${ANA}`, BIA), null, 'venceu');
    for (let i = 0; i < 5; i++) {
      later(env, 13 * MIN);
      await assert.rejects(() => login(env, BIA, 'x'));
    }
    assert.deepEqual(await lockIn(env, `tok:${ANA}`, BIA), { until: null, total: true });
    const user = await env.gs.unlockUser(`tok:${ANA}`, BIA);
    assert.equal(user.lock, null);
    await login(env, BIA, PASS);
  });

  test('ADMIN global não destrava OWNER; membro não destrava ninguém', async () => {
    const env = setup([
      { email: ANA, nome: 'Ana', ativo: 'SIM', papel: 'OWNER' },
      { email: 'adm@exemplo.com', nome: 'Adm', ativo: 'SIM', papel: 'ADMIN' },
      { email: BIA, nome: 'Bia', ativo: 'SIM' },
    ]);
    await assert.rejects(() => env.gs.unlockUser('tok:adm@exemplo.com', ANA), /Só um OWNER pode alterar outro OWNER/);
    await assert.rejects(() => env.gs.unlockUser(`tok:${BIA}`, BIA), /não tem permissão/);
    await env.gs.unlockUser('tok:adm@exemplo.com', BIA);
  });
});
