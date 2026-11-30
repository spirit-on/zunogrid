import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { declaredTables, handlers } from '../.test-build/server.mjs';
import { createEnv, definePassword, requestCode, setup, setUserField } from './helpers.mjs';

const ANA = 'ana.souza@exemplo.com';
const tok = (email) => `tok:${email}`;

describe('primeiro acesso e redefinição de senha', () => {
  test('código por e-mail cria a conta no Firebase Auth com a senha; sessão vem do cadastro', async () => {
    const env = setup();
    const code = await requestCode(env, 'Ana.Souza@Exemplo.com');
    assert.match(code, /^\d{6}$/);
    const mail = env.state.outbox.at(-1);
    assert.equal(mail.to, ANA);
    assert.match(mail.html, /Crie sua senha/);
    assert.equal(env.records('codigos_redefinicao')[0].codigo_hash.includes(code), false, 'guarda o HMAC, não o código');

    await env.gs.resetPassword({ email: ANA, code, newPassword: 'senhaforte1' });
    const account = env.state.authUsers.get(ANA);
    assert.match(account.password, /^[0-9a-f]{64}Zg9!$/, 'no Firebase Auth fica uma senha aleatória (a antiga para de valer)');
    const [credential] = env.records('credenciais');
    assert.equal(credential.email, ANA);
    assert.match(credential.hash, /^scrypt\$16384\$8\$1\$/);
    assert.equal(credential.hash.includes('senhaforte1'), false, 'guarda o hash, não a senha');
    assert.equal(account.revoked, 1, 'derruba sessões abertas');
    assert.equal(env.records('usuarios')[0].senha_definida, 'SIM');

    const session = await env.gs.getSession(tok(ANA));
    assert.deepEqual(session.user, { email: ANA, name: 'Ana Souza', role: 'MEMBER' });
    assert.ok(env.records('usuarios')[0].ultimo_login_em);

    env.state.cache.clear();
    await requestCode(env, ANA);
    assert.match(env.state.outbox.at(-1).html, /Redefina sua senha/);
  });

  test('código vale uma vez, expira, e cai depois de 5 tentativas erradas', async () => {
    const env = setup();
    const code = await requestCode(env, ANA);
    const reset = (c) => env.gs.resetPassword({ email: ANA, code: c, newPassword: 'senhaforte1' });
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await assert.rejects(() => reset(wrong), /Código inválido ou expirado/);
    await assert.rejects(() => reset(code), /Código inválido ou expirado/, 'bloqueado depois de 5 erros');

    env.state.cache.clear();
    const fresh = await requestCode(env, ANA);
    await reset(fresh);
    await assert.rejects(() => reset(fresh), /Código inválido/, 'uso único');

    env.state.cache.clear();
    const late = await requestCode(env, ANA);
    env.state.clockOffset = 16 * 60_000;
    await assert.rejects(() => reset(late), /Código inválido/, 'vale 15 minutos');
    env.state.clockOffset = 0;
  });

  test('não revela quem existe: e-mail desconhecido ou inativo não recebe nada nem dá erro', async () => {
    const env = setup([
      { email: ANA, nome: 'Ana', ativo: 'SIM' },
      { email: 'inativa@exemplo.com', nome: 'Inativa', ativo: 'NAO' },
    ]);
    await env.gs.requestPasswordReset({ email: 'ninguem@exemplo.com' });
    await env.gs.requestPasswordReset({ email: 'inativa@exemplo.com' });
    assert.equal(env.state.outbox.length, 0);
    await assert.rejects(() => env.gs.requestPasswordReset({ email: 'não é e-mail' }), /e-mail válido/);
  });

  test('intervalo de 30 s entre envios e no máximo 5 por hora', async () => {
    const env = setup();
    await requestCode(env, ANA);
    await env.gs.requestPasswordReset({ email: ANA });
    assert.equal(env.state.outbox.length, 1, 'repetido em menos de 30 s é ignorado');
    for (let i = 0; i < 6; i++) {
      env.state.clockOffset += 31_000;
      await env.gs.requestPasswordReset({ email: ANA });
    }
    assert.equal(env.state.outbox.length, 5, 'teto por hora');
    env.state.clockOffset = 0;
  });

  test('senha fora do tamanho e código mal formado são recusados', async () => {
    const env = setup();
    const code = await requestCode(env, ANA);
    await assert.rejects(() => env.gs.resetPassword({ email: ANA, code, newPassword: 'curta' }), /entre 8 e 128/);
    await assert.rejects(() => env.gs.resetPassword({ email: ANA, code: '12a456', newPassword: 'senhaforte1' }), /Código inválido/);
  });

  test('falha no envio do e-mail avisa e libera o reenvio', async () => {
    const env = setup();
    const send = env.mem.platform.mailer.send;
    env.mem.platform.mailer.send = async () => {
      throw new Error('Resend fora do ar');
    };
    await assert.rejects(() => env.gs.requestPasswordReset({ email: ANA }), /Não conseguimos enviar o e-mail/);
    env.mem.platform.mailer.send = send;
    await env.gs.requestPasswordReset({ email: ANA });
    assert.equal(env.state.outbox.length, 1);
  });
});

describe('sessão', () => {
  test('anônimo, sem cadastro ou inativo não tem sessão; funções protegidas pedem login de novo', async () => {
    const env = setup([{ email: ANA, nome: 'Ana', ativo: 'SIM' }]);
    await definePassword(env, ANA, 'senhaforte1');
    assert.equal(await env.gs.getSession(''), null);
    assert.equal(await env.gs.getSession(tok('estranho@exemplo.com')), null, 'conta no Auth sem cadastro não entra');
    assert.ok(await env.gs.getSession(tok(ANA)));

    setUserField(env, ANA, 'ativo', 'NAO');
    assert.equal(await env.gs.getSession(tok(ANA)), null, 'desativar corta na hora');
    await assert.rejects(() => env.gs.listOrganizations(tok(ANA)), /^Error: Sua sessão expirou\. Entre de novo\.$/);
    await assert.rejects(() => env.gs.listOrganizations(''), /Sua sessão expirou/);
  });

  test('papel global vem do cadastro e vale na hora', async () => {
    const env = setup([{ email: ANA, nome: 'Ana', ativo: 'SIM', papel: 'admin' }]);
    assert.equal((await env.gs.getSession(tok(ANA))).user.role, 'ADMIN');
    setUserField(env, ANA, 'papel', '');
    assert.equal((await env.gs.getSession(tok(ANA))).user.role, 'MEMBER');
  });

  test('OWNER_EMAILS: o primeiro dono entra com o banco vazio', async () => {
    const env = createEnv({ OWNER_EMAILS: 'Dona@Exemplo.com, outra@exemplo.com' });
    const session = await env.gs.getSession(tok('dona@exemplo.com'));
    assert.equal(session.user.role, 'OWNER');
    assert.equal(env.records('usuarios')[0].criado_por, 'OWNER_EMAILS');
    assert.equal(await env.gs.getSession(tok('fulano@exemplo.com')), null);
    // Também pode começar pelo "primeiro acesso".
    await env.gs.requestPasswordReset({ email: 'outra@exemplo.com' });
    assert.equal(env.state.outbox.length, 1);
  });
});

describe('troca de senha derruba logins anteriores', () => {
  test('token emitido antes da redefinição não vale; login novo vale', async () => {
    const env = setup([{ email: 'ana@exemplo.com', nome: 'Ana', ativo: 'SIM' }]);
    await definePassword(env, 'ana@exemplo.com', 'senhaforte1');
    const old = Math.floor(Date.now() / 1000) - 120;
    await new Promise((r) => setTimeout(r, 5));
    await definePassword(env, 'ana@exemplo.com', 'outrasenha2');
    assert.equal(await env.gs.getSession(`tok:ana@exemplo.com|${old}`), null);
    const fresh = Math.floor(Date.now() / 1000) + 1;
    assert.equal((await env.gs.getSession(`tok:ana@exemplo.com|${fresh}`)).user.email, 'ana@exemplo.com');
  });
});

describe('usuários (tela Usuários)', () => {
  const people = [
    { email: 'dona@exemplo.com', nome: 'Dona', papel: 'OWNER' },
    { email: 'adm@exemplo.com', nome: 'Adm', papel: 'ADMIN' },
    { email: 'membro@exemplo.com', nome: 'Membro' },
  ];

  test('OWNER/ADMIN listam e cadastram; membro não', async () => {
    const env = setup(people);
    await assert.rejects(() => env.gs.listUsers(tok('membro@exemplo.com')), /permissão/);
    const created = await env.gs.saveUser(tok('adm@exemplo.com'), { email: 'Nova@Exemplo.com', name: '  Nova   Pessoa ', role: 'MEMBER', active: true });
    assert.deepEqual({ ...created, createdAt: '' }, { email: 'nova@exemplo.com', name: 'Nova Pessoa', role: 'MEMBER', active: true, passwordSet: false, createdAt: '', lastLoginAt: '', lock: null });
    const list = await env.gs.listUsers(tok('dona@exemplo.com'));
    assert.deepEqual(list.map((u) => u.email), ['adm@exemplo.com', 'dona@exemplo.com', 'membro@exemplo.com', 'nova@exemplo.com']);
    // A nova pessoa já pode fazer o primeiro acesso.
    assert.match(await requestCode(env, 'nova@exemplo.com'), /^\d{6}$/);
  });

  test('só OWNER mexe em OWNER; ninguém se desativa nem troca o próprio papel', async () => {
    const env = setup(people);
    const adm = tok('adm@exemplo.com');
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'x@exemplo.com', name: 'Xis', role: 'OWNER', active: true }), /Só um OWNER/);
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'dona@exemplo.com', name: 'Dona', role: 'OWNER', active: false }), /Só um OWNER/);
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'membro@exemplo.com', name: 'Membro', role: 'OWNER', active: true }), /Só um OWNER/);
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'adm@exemplo.com', name: 'Adm', role: 'MEMBER', active: true }), /próprio papel/);
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'adm@exemplo.com', name: 'Adm', role: 'ADMIN', active: false }), /desativar/);
    const promoted = await env.gs.saveUser(tok('dona@exemplo.com'), { email: 'membro@exemplo.com', name: 'Membro', role: 'ADMIN', active: true });
    assert.equal(promoted.role, 'ADMIN');
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'membro@exemplo.com', name: 'Membro', role: 'GOD', active: true }), /Papel inválido/);
    await assert.rejects(() => env.gs.saveUser(adm, { email: 'membro@exemplo.com', name: 'M', role: 'MEMBER', active: true }), /de 2 a 80/);
  });

  test('desativar bloqueia a conta no Auth e derruba as sessões; reativar libera', async () => {
    const env = setup(people);
    await definePassword(env, 'membro@exemplo.com', 'senhaforte1');
    const account = env.state.authUsers.get('membro@exemplo.com');
    const revokedBefore = account.revoked;
    await env.gs.saveUser(tok('adm@exemplo.com'), { email: 'membro@exemplo.com', name: 'Membro', role: 'MEMBER', active: false });
    assert.equal(account.disabled, true);
    assert.equal(account.revoked, revokedBefore + 1);
    assert.equal(await env.gs.getSession(tok('membro@exemplo.com')), null);
    await env.gs.saveUser(tok('adm@exemplo.com'), { email: 'membro@exemplo.com', name: 'Membro Novo', role: 'MEMBER', active: true });
    assert.equal(account.disabled, false);
    assert.equal(account.displayName, 'Membro Novo');
  });
});

describe('superfície', () => {
  test('toda função do contrato existe; erro inesperado vira mensagem genérica', async () => {
    const names = Object.keys(handlers);
    assert.ok(names.length > 90);
    for (const name of names) assert.equal(typeof handlers[name], 'function', name);
    assert.equal(names.includes('loginWithPassword'), false, 'o login é signInWithPassword (custom token)');
    const env = setup();
    env.mem.platform.store.get = async () => {
      throw new Error('detalhe interno');
    };
    await assert.rejects(() => env.gs.getSession(tok(ANA)), /^Error: Algo deu errado no servidor/);
  });

  test('coleções declaradas', () => {
    assert.deepEqual([...declaredTables.keys()].sort(), [
      'agenda_convites',
      'agenda_eventos',
      'anexos',
      'bloqueios_login',
      'chat_avisos',
      'chat_conversas',
      'chat_envios', 'chat_feed', 'chat_feed_comentarios',
      'chat_membros',
      'chat_mensagens',
      'chat_push',
      'chat_status',
      'codigos_redefinicao',
      'contatos',
      'convidados',
      'convites_pin',
      'credenciais',
      'crm_etapas',
      'crm_historico',
      'crm_marcadores',
      'crm_oportunidades',
      'crm_tarefas',
      'desempenho_avaliacoes',
      'desempenho_ciclos',
      'desempenho_feedbacks',
      'desempenho_pedidos',
      'docs_atualizacoes',
      'docs_conteudo',
      'docs_itens',
      'flow_bloqueios',
      'flow_canais',
      'flow_fluxos',
      'flow_leads',
      'formularios',
      'formularios_links',
      'formularios_respostas', 'kanban_comentarios', 'kanban_historico', 'kanban_itens',
      'marcadores_contato',
      'membros_organizacao', 'notificacoes', 'notificacoes_prefs', 'okr_checkins', 'okr_ciclos', 'okr_krs', 'okr_objetivos',
      'organizacoes',
      'perfis',
      'perfis_acesso',
      'perfis_pronuncia',
      'poker_itens',
      'poker_salas',
      'projetos',
      'quiz_jogadores',
      'quiz_partidas',
      'quiz_respostas',
      'quizzes',
      'retro_acoes',
      'retro_cartoes',
      'retros',
      'reunioes_espera',
      'reunioes_salas', 'rh_ausencias', 'rh_catalogo', 'rh_pessoas',
      'roletas',
      'usuarios',
    ]);
  });
});
