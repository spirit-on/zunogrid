import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runCall } from '../.test-build/server.mjs';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const LEITOR = 'leitor@exemplo.com';
const ALWAYS = { newPerDay: 2, intervalMinutes: 2, days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24, finishAfterDays: 3, humanRoutine: false };

/** uazapi falsa: guarda o que foi enviado; `sem` = números sem WhatsApp. */
function fakeUazapi(env, opts = {}) {
  const sent = [];
  env.state.http.handler = ({ url, body }) => {
    const path = new URL(url).pathname;
    if (opts.down) return { status: 401, body: { error: 'Invalid token' } };
    if (path === '/instance/status') return { status: 200, body: { instance: { status: 'connected', profileName: 'Spiriton' }, status: { connected: true, loggedIn: true, jid: { user: '5511900000000' } } } };
    if (path === '/webhook') return { status: 200, body: {} };
    if (path === '/chat/check') return { status: 200, body: body.numbers.map((n) => ({ query: n, isInWhatsapp: !(opts.sem ?? []).includes(n), jid: `${n}@s.whatsapp.net` })) };
    if (path === '/send/text') {
      sent.push(body);
      return { status: 200, body: { messageid: 'X', response: { status: 'success' } } };
    }
    if (opts.business) {
      const b = opts.business;
      if (path === '/contact/add') {
        b.contacts.push(body);
        return { status: 200, body: { success: true } };
      }
      if (path === '/labels') return { status: 200, body: b.labels };
      if (path === '/label/edit') {
        b.labels.push({ id: `uuid-${b.labels.length}`, labelid: String(b.labels.length + 10), name: body.name });
        return { status: 200, body: { response: 'Label created' } };
      }
      if (path === '/chat/labels') {
        const name = (id) => b.labels.find((l) => l.labelid === id)?.name;
        const chat = (b.chats[body.number] ??= []);
        if (body.add_labelid) chat.push(name(body.add_labelid));
        if (body.remove_labelid) chat.splice(chat.indexOf(name(body.remove_labelid)), 1);
        return { status: 200, body: { response: 'ok' } };
      }
    }
    return { status: 404, body: { error: 'not found' } };
  };
  return sent;
}

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: LEITOR, nome: 'Leitor' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'EDITOR', apps: {}, profileId: null });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: LEITOR, role: 'VIEWER', apps: {}, profileId: null });
  const t = (e) => tokens[e];
  const tick = async () => {
    const { runFlowTick } = await import('../.test-build/server.mjs');
    await runCall(env.mem.platform, null, () => runFlowTick());
  };
  const hook = async (method, path, body) => {
    const { handleFlowHook } = await import('../.test-build/server.mjs');
    return runCall(env.mem.platform, null, () => handleFlowHook(method, path, body));
  };
  const later = (minutes) => (env.state.clockOffset += minutes * 60_000);
  return { ...ctx, org, t, tick, hook, later };
}

const reply = (phone, text) => ({ EventType: 'messages', token: 'x', message: { chatid: `${phone}@s.whatsapp.net`, fromMe: false, isGroup: false, text, messageType: 'Conversation' } });

describe('flow', () => {
  test('WhatsApp: ritmo, limite por dia, follow-up, resposta pelo webhook, "sair" e sem WhatsApp', async () => {
    const { env, org, t, tick, hook, later } = await setup();
    const sent = fakeUazapi(env, { sem: ['5511933333333'] });
    const input = { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Comercial', serverUrl: 'https://spiriton.uazapi.com/qualquer', token: 'tok-instancia-123' };
    await assert.rejects(() => env.gs.saveFlowChannel(t(ANA), org.id, input), /Administrador/);
    await assert.rejects(() => env.gs.saveFlowChannel(t(OWNER), org.id, { ...input, serverUrl: 'http://10.0.0.1' }), /Endereço do servidor inválido/);
    // Token errado: explica o que conferir e não cria o canal.
    const handler = env.state.http.handler;
    env.state.http.handler = () => ({ status: 401, body: { error: 'Invalid token' } });
    await assert.rejects(() => env.gs.saveFlowChannel(t(OWNER), org.id, input), /recusou o token \(a uazapi disse: "Invalid token"\)\. Confira/);
    assert.equal((await env.gs.getFlowHome(t(OWNER), org.id)).channels.length, 0, 'não cria o canal');
    env.state.http.handler = handler;
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, input);
    assert.equal(channel.status, 'CONNECTED');
    assert.equal(channel.phone, '5511900000000');
    assert.equal(channel.tokenHint, '…-123');
    assert.ok(!JSON.stringify(channel).includes('tok-instancia'), 'o token não volta para a tela');
    const webhook = env.state.http.requests.find((r) => r.url.endsWith('/webhook'));
    assert.equal(webhook.headers.token, 'tok-instancia-123');
    const hookPath = new URL(webhook.body.url).pathname;
    assert.match(hookPath, /^\/hook\/flow\//);

    const steps = [
      { id: 'a', waitDays: 0, variants: ['Oi {{primeiro_nome}}, tudo bem? Sou da {Spiriton|Spiriton Tech}.'], subject: '' },
      { id: 'b', waitDays: 2, variants: ['{{primeiro_nome}}, conseguiu ver?'], subject: '' },
    ];
    const draft = { id: null, name: 'Prospecção', channelId: channel.id, steps, schedule: ALWAYS, notify: [OWNER] };
    await assert.rejects(() => env.gs.saveFlow(t(LEITOR), org.id, draft), /permissão/);
    const flow = await env.gs.saveFlow(t(ANA), org.id, draft);
    await assert.rejects(() => env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING'), /Adicione pessoas/);
    const imported = await env.gs.addFlowLeads(t(ANA), flow.id, {
      kind: 'LIST',
      text: 'nome;telefone;empresa\nJoão Silva;(11) 91111-1111;Acme\nMaria;11922222222\nSem Zap;11933333333\nJoão de novo;5511911111111\nInválido;123\nPedro;11944444444',
    });
    assert.deepEqual(imported, { added: 4, duplicated: 1, invalid: 1, blocked: 0 });
    await assert.rejects(() => env.gs.setFlowStatus(t(LEITOR), flow.id, 'RUNNING'), /Só quem criou/);
    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');

    await tick();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].number, '5511911111111');
    assert.match(sent[0].text, /^Oi João, tudo bem\? Sou da Spiriton( Tech)?\.$/);
    await tick();
    assert.equal(sent.length, 1, 'respeita o intervalo');
    later(3);
    await tick();
    assert.equal(sent.length, 2);
    assert.equal(sent[1].text.startsWith('Oi Maria'), true);
    later(3);
    await tick();
    assert.equal(sent.length, 2, 'limite de 2 pessoas novas por dia');

    // João responde: sai da jornada e a dona é avisada.
    assert.equal((await hook('POST', `${hookPath.replace(/[^/]+$/, 'errado')}`, reply('5511911111111', 'oi'))).status, 404);
    await hook('POST', hookPath, reply('5511911111111', 'Oi! Tenho interesse, me liga.'));
    const replied = await env.gs.listFlowLeads(t(ANA), flow.id, 'REPLIED');
    assert.equal(replied.length, 1);
    assert.equal(replied[0].reply, 'Oi! Tenho interesse, me liga.');
    assert.match((await env.gs.getNotifications(t(ANA), null)).items[0].title, /João Silva respondeu \(Prospecção\)/);

    // Dia seguinte: "Sem Zap" falha e o próximo da fila sai na mesma rodada.
    later(24 * 60);
    await tick();
    assert.equal(sent.length, 3);
    assert.equal(sent[2].number, '5511944444444');
    assert.equal((await env.gs.listFlowLeads(t(ANA), flow.id, 'FAILED'))[0].error, 'Número sem WhatsApp.');

    // Dois dias depois do 1º envio da Maria: follow-up (o João respondeu, não recebe).
    later(24 * 60 + 5);
    await tick();
    assert.equal(sent.length, 4);
    assert.equal(sent[3].text, 'Maria, conseguiu ver?');
    later(3);

    // Maria pede para sair: vai para o "Não contatar" e não entra de novo.
    await hook('POST', hookPath, reply('5511922222222', 'Sair'));
    assert.equal((await env.gs.listFlowLeads(t(ANA), flow.id, 'OPTED_OUT')).length, 1);
    assert.equal((await env.gs.listFlowBlocks(t(ANA), org.id))[0].contact, '5511922222222');
    const other = await env.gs.saveFlow(t(ANA), org.id, { ...draft, name: 'Outro' });
    assert.deepEqual(await env.gs.addFlowLeads(t(ANA), other.id, { kind: 'LIST', text: 'Maria;11922222222' }), { added: 0, duplicated: 0, invalid: 0, blocked: 1 });

    const summary = (await env.gs.getFlowHome(t(LEITOR), org.id)).flows.find((f) => f.id === flow.id);
    assert.equal(summary.stats.REPLIED, 1);
    assert.equal(summary.canEdit, false);
  });

  test('envios seguidos com erro (conta restrita): pausa sozinho e devolve as pessoas; "sem WhatsApp" não conta', async () => {
    const { env, org, t, tick } = await setup();
    const opts = { sem: ['5511922222222'] };
    const sent = fakeUazapi(env, opts);
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://x.uazapi.com', token: 'abcdefgh123' });
    const steps = [{ id: 'a', waitDays: 0, variants: ['Olá {{nome}}'], subject: '' }];
    const flow = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'Zap', channelId: channel.id, steps, schedule: { ...ALWAYS, newPerDay: 10 }, notify: [] });
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'LIST', text: '11922222222\n11911111111\n11944444444\n11966666666\n11977777777' });
    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');
    // O WhatsApp passa a recusar os envios (conta restrita).
    const base = env.state.http.handler;
    env.state.http.handler = (req) => (new URL(req.url).pathname === '/send/text' ? { status: 400, body: { error: 'account restricted' } } : base(req));
    await tick();
    const paused = await env.gs.getFlow(t(ANA), flow.id);
    assert.equal(paused.status, 'PAUSED');
    assert.match(paused.notice, /3 envios seguidos falharam.*account restricted/);
    assert.match((await env.gs.getNotifications(t(ANA), null)).items[0].title, /Fluxo pausado/);
    assert.equal((await env.gs.listFlowLeads(t(ANA), flow.id, 'FAILED')).length, 1, 'só o sem WhatsApp falhou de vez');
    assert.equal((await env.gs.listFlowLeads(t(ANA), flow.id, 'QUEUED')).length, 4, 'os outros voltam para a fila');

    // Liberou: iniciar de novo manda para quem tinha voltado, na ordem.
    env.state.http.handler = base;
    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');
    await tick();
    assert.equal(sent.at(-1).number, '5511911111111');
  });

  test('parecer gente: digitando pelo tamanho do texto, contato salvo antes da 1ª mensagem e etiquetas do Business', async () => {
    const { env, org, t, tick, hook, later } = await setup();
    const business = { contacts: [], labels: [{ id: 'u1', labelid: '1', name: 'Novo cliente' }], chats: {} };
    const sent = fakeUazapi(env, { business });
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://biz.uazapi.com', token: 'business-token-1' });
    const hookPath = new URL(env.state.http.requests.find((r) => r.url.endsWith('/webhook')).body.url).pathname;
    const long = 'x'.repeat(400);
    const steps = [
      { id: 'a', waitDays: 0, variants: ['Oi {{primeiro_nome}}! {Falo com quem cuida da {{empresa}}?|Você é da {{empresa}}?}'], subject: '' },
      { id: 'b', waitDays: 1, variants: [long], subject: '' },
    ];
    const flow = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'Zap', channelId: channel.id, steps, schedule: ALWAYS, notify: [] });
    assert.deepEqual([flow.schedule.saveToPhone, flow.schedule.waLabels], [true, true], 'ligados por padrão');
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'LIST', text: 'nome;telefone;empresa\nMaria Souza;11911111111;Clínica Bem Estar\nClínica Sol;11922222222;Clínica Sol' });
    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');
    await tick();
    later(3);
    await tick();
    assert.deepEqual(
      business.contacts.map((c) => [c.number, c.name]),
      [
        ['5511911111111', 'Maria Souza · Clínica Bem Estar'],
        ['5511922222222', 'Clínica Sol'],
      ],
    );
    // Contato que é a própria empresa (nome = empresa): sem "Oi Clínica!".
    assert.match(sent[1].text, /^Oi! (Falo com quem cuida da Clínica Sol\?|Você é da Clínica Sol\?)$/);
    // Sorteio com campo dentro da opção.
    assert.match(sent[0].text, /^Oi Maria! (Falo com quem cuida da Clínica Bem Estar\?|Você é da Clínica Bem Estar\?)$/);
    // Texto curto: ~150–220 ms por caractere (mínimo 4 s) mais a pausa de quem acabou de salvar o contato (2–4 s).
    const typing = Math.max(4000, sent[0].text.length * 150);
    assert.ok(sent[0].delay >= typing + 2000 && sent[0].delay <= Math.max(4000, sent[0].text.length * 220) + 4000, `delay ${sent[0].delay}`);
    assert.deepEqual(business.chats['5511911111111'], ['Prospecção']);
    assert.equal(business.labels.filter((l) => l.name === 'Prospecção').length, 1, 'cria a etiqueta uma vez só');

    // Respondeu: troca a etiqueta.
    await hook('POST', hookPath, reply('5511911111111', 'Oi, pode falar'));
    assert.deepEqual(business.chats['5511911111111'], ['Respondeu']);

    // Follow-up: texto longo digita mais (até 15 s), sem salvar o contato de novo nem etiquetar.
    later(24 * 60 + 5);
    await tick();
    const follow = sent.at(-1);
    assert.equal(follow.text, long);
    assert.ok(follow.delay >= 15000 * 0.99 && follow.delay <= 15000, `delay ${follow.delay}`);
    assert.equal(business.contacts.length, 2);
    assert.deepEqual(business.chats['5511922222222'], ['Prospecção']);

    // Desligado: nem contato nem etiqueta.
    const off = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'Sem', channelId: channel.id, steps, schedule: { ...ALWAYS, saveToPhone: false, waLabels: false }, notify: [] });
    await env.gs.setFlowStatus(t(ANA), flow.id, 'PAUSED');
    await env.gs.addFlowLeads(t(ANA), off.id, { kind: 'LIST', text: 'Pedro;11933333333' });
    await env.gs.setFlowStatus(t(ANA), off.id, 'RUNNING');
    later(3);
    await tick();
    assert.equal(sent.at(-1).number, '5511933333333');
    assert.equal(business.contacts.length, 2);
    assert.equal(business.chats['5511933333333'], undefined);
  });

  test('um número, uma mensagem por vez: dois fluxos no mesmo WhatsApp respeitam o intervalo juntos', async () => {
    const { env, org, t, tick, later } = await setup();
    const sent = fakeUazapi(env);
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://um.uazapi.com', token: 'um-numero-1' });
    const steps = [{ id: 'a', waitDays: 0, variants: ['Oi'], subject: '' }];
    const schedule = { ...ALWAYS, newPerDay: 10, intervalMinutes: 10 };
    const a = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'A', channelId: channel.id, steps, schedule, notify: [] });
    const b = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'B', channelId: channel.id, steps, schedule, notify: [] });
    await env.gs.addFlowLeads(t(ANA), a.id, { kind: 'LIST', text: '11911111111\n11922222222' });
    await env.gs.addFlowLeads(t(ANA), b.id, { kind: 'LIST', text: '11933333333\n11944444444' });
    await env.gs.setFlowStatus(t(ANA), a.id, 'RUNNING');
    await env.gs.setFlowStatus(t(ANA), b.id, 'RUNNING');
    await tick();
    assert.equal(sent.length, 1, 'só um dos fluxos manda');
    later(5);
    await tick();
    assert.equal(sent.length, 1, 'o outro fluxo espera o intervalo do número');
    later(8);
    await tick();
    assert.equal(sent.length, 2);
  });

  test('limite do número por dia (somando os fluxos) e rotina de gente (almoço)', async () => {
    const { env, org, t, tick, later } = await setup();
    const sent = fakeUazapi(env);
    await assert.rejects(
      () => env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://lim.uazapi.com', token: 'limite-123', dailyLimit: 0 }),
      /Limite por dia do número/,
    );
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://lim.uazapi.com', token: 'limite-123', dailyLimit: 2 });
    assert.equal(channel.dailyLimit, 2);
    const steps = [{ id: 'a', waitDays: 0, variants: ['Oi'], subject: '' }];
    const schedule = { ...ALWAYS, newPerDay: 10, intervalMinutes: 1 };
    const a = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'A', channelId: channel.id, steps, schedule, notify: [] });
    const b = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'B', channelId: channel.id, steps, schedule, notify: [] });
    await env.gs.addFlowLeads(t(ANA), a.id, { kind: 'LIST', text: '11911111111\n11922222222' });
    await env.gs.addFlowLeads(t(ANA), b.id, { kind: 'LIST', text: '11933333333\n11944444444' });
    await env.gs.setFlowStatus(t(ANA), a.id, 'RUNNING');
    await env.gs.setFlowStatus(t(ANA), b.id, 'RUNNING');
    for (let i = 0; i < 4; i++) {
      await tick();
      later(2);
    }
    assert.equal(sent.length, 2, 'o número para no limite do dia');
    assert.equal((await env.gs.getFlowHome(t(OWNER), org.id)).channels[0].sentToday, 2);
    later(24 * 60);
    await tick();
    assert.equal(sent.length, 3, 'no dia seguinte volta');

    // Rotina de gente: 12h40 de Brasília é sempre almoço (começa entre 11h45 e 12h29 e dura pelo menos 1 h); 15h, nunca.
    await env.gs.saveFlow(t(ANA), org.id, { id: b.id, name: 'B', channelId: channel.id, steps, schedule: { ...schedule, humanRoutine: true }, notify: [] });
    await env.gs.setFlowStatus(t(ANA), a.id, 'PAUSED');
    const at = (h, m) => {
      const now = new Date(Date.now() + env.state.clockOffset);
      const target = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, h + 3, m);
      env.state.clockOffset += target - now.getTime();
    };
    at(12, 40);
    await tick();
    const before = sent.length;
    assert.equal(sent.length, before, 'no almoço não manda');
    at(15, 0);
    await tick();
    assert.equal(sent.length, before + 1, 'à tarde manda');
  });

  test('público do CRM: oportunidade ligada a uma empresa usa o nome dela em {{empresa}}', async () => {
    const { env, org, t } = await setup();
    fakeUazapi(env);
    const board = await env.gs.getCrmBoard(t(ANA), org.id);
    const open = board.stages.find((s) => s.kind === 'OPEN');
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://x.uazapi.com', token: 'abcdefgh123' });
    const steps = [{ id: 'a', waitDays: 0, variants: ['Oi {{empresa}}'], subject: '' }];
    const flow = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'Clínicas', channelId: channel.id, steps, schedule: ALWAYS, notify: [] });
    const clinic = await env.gs.createContact(t(ANA), org.id, { kind: 'COMPANY', name: 'Clínica Mundos', email: '', phone: '(81) 98223-3638', extraPhones: [], instagram: '', followers: null, companyId: null, jobTitle: '', document: '', stateRegistration: '', municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', country: '', tags: [], notes: '', photo: null });
    await env.gs.createDeal(t(ANA), org.id, { title: 'Mundos', priority: 0, stageId: open.id, contactId: clinic.id, expectedRevenue: null, probability: null, owners: [ANA], expectedClose: '', tags: [], description: '', campaign: '', medium: '', source: '', referredById: null });
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'CRM', stageIds: [open.id], tagIds: [] });
    const [lead] = await env.gs.listFlowLeads(t(ANA), flow.id, 'QUEUED');
    assert.equal(lead.company, 'Clínica Mundos');
    // Removida, a pessoa pode ser adicionada de novo (repetida só se ainda estiver no fluxo).
    assert.equal((await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'CRM', stageIds: [open.id], tagIds: [] })).duplicated, 1);
    await env.gs.removeFlowLead(t(ANA), lead.id);
    assert.equal((await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'CRM', stageIds: [open.id], tagIds: [] })).added, 1);
  });

  test('canal desconectado pausa o fluxo e avisa; e-mail com descadastro', async () => {
    const { env, org, t, tick, hook, later } = await setup();
    const opts = {};
    fakeUazapi(env, opts);
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://x.uazapi.com', token: 'abcdefgh123' });
    const steps = [{ id: 'a', waitDays: 0, variants: ['Olá {{nome}}'], subject: '' }];
    const flow = await env.gs.saveFlow(t(ANA), org.id, { id: null, name: 'Zap', channelId: channel.id, steps, schedule: ALWAYS, notify: [] });
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'LIST', text: '11955555555' });
    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');
    opts.down = true;
    await tick();
    const paused = await env.gs.getFlow(t(OWNER), flow.id);
    assert.equal(paused.status, 'PAUSED');
    assert.match(paused.notice, /desconectou/);
    assert.match((await env.gs.getNotifications(t(ANA), null)).items[0].title, /Fluxo pausado/);
    assert.equal((await env.gs.listFlowLeads(t(OWNER), flow.id, 'QUEUED')).length, 1, 'a pessoa volta para a fila');

    // E-mail.
    await assert.rejects(() => env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'EMAIL', name: 'E-mail', serverUrl: '', token: '', replyTo: 'nao-e-email' }), /Responder para/);
    let mail = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'EMAIL', name: 'E-mail', serverUrl: '', token: '' });
    assert.deepEqual([mail.senderName, mail.replyTo, mail.signature], ['', '', '']);
    await assert.rejects(() => env.gs.saveFlow(t(OWNER), org.id, { id: null, name: 'News', channelId: mail.id, steps, schedule: ALWAYS, notify: [] }), /assunto/);
    const news = await env.gs.saveFlow(t(OWNER), org.id, { id: null, name: 'News', channelId: mail.id, steps: [{ ...steps[0], subject: 'Novidade para {{empresa}}' }], schedule: ALWAYS, notify: [] });
    await env.gs.addFlowLeads(t(OWNER), news.id, { kind: 'LIST', text: 'Bia;bia@cliente.com;Cliente SA\nsem email;11900000000' });
    await env.gs.setFlowStatus(t(OWNER), news.id, 'RUNNING');
    await tick();
    const email = env.state.outbox.find((m) => m.to === 'bia@cliente.com');
    assert.equal(email.subject, 'Novidade para Cliente SA');
    // Sem configurar: remetente = a org, respostas para quem criou, assinatura = quem criou + a org; sem o layout do Zunogrid.
    assert.equal(email.replyTo, OWNER);
    assert.equal(email.fromName, 'Acme');
    assert.match(email.text, /\nAcme\n/);
    assert.ok(!email.html.includes('Zunogrid'), 'sem a marca do Zunogrid');
    // Configurado: nome da marca, responder para o comercial, assinatura própria.
    mail = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: mail.id, kind: 'EMAIL', name: 'E-mail', serverUrl: '', token: '', senderName: 'Acme Saúde', replyTo: 'Comercial@Acme.com', signature: 'Equipe Acme\nacme.com' });
    assert.deepEqual([mail.senderName, mail.replyTo, mail.signature], ['Acme Saúde', 'comercial@acme.com', 'Equipe Acme\nacme.com']);
    await env.gs.sendFlowTest(t(OWNER), news.id, 'teste@acme.com');
    const sample = env.state.outbox.at(-1);
    assert.equal(sample.fromName, 'Acme Saúde');
    assert.equal(sample.replyTo, 'comercial@acme.com');
    assert.match(sample.html, /Equipe Acme<br>acme.com/);
    // Com marca: logo publicado pelo flowHook, cor no botão, rodapé; texto com **negrito**, link e botão.
    const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await assert.rejects(() => env.gs.saveFlowChannel(t(OWNER), org.id, { ...mail, token: '', layout: 'BRAND', logo: 'data:image/svg+xml;base64,AAAA' }), /Logo inválido/);
    mail = await env.gs.saveFlowChannel(t(OWNER), org.id, { ...mail, token: '', layout: 'BRAND', color: '#0CA678', logo, footer: 'acme.com · (11) 9999-0000' });
    assert.deepEqual([mail.layout, mail.color, mail.footer], ['BRAND', '#0ca678', 'acme.com · (11) 9999-0000']);
    const rich = await env.gs.saveFlow(t(OWNER), org.id, { id: null, name: 'Rico', channelId: mail.id, steps: [{ id: 'r', waitDays: 0, variants: ['Oi **{{nome}}**, veja [o site](https://acme.com).\n\n[botão: Ver material](https://acme.com/m)'], subject: 'Oi' }], schedule: ALWAYS, notify: [] });
    await env.gs.sendFlowTest(t(OWNER), rich.id, 'teste@acme.com');
    const branded = env.state.outbox.at(-1);
    const logoUrl = branded.html.match(/<img src="([^"]+)"/)[1];
    assert.match(logoUrl, new RegExp(`/hook/logo/${mail.id}/[0-9a-f]{10}$`));
    assert.match(branded.html, /background:#0ca678/);
    assert.match(branded.html, /<strong>/);
    assert.match(branded.html, /href="https:\/\/acme.com\/m"[^>]*>Ver material</);
    assert.match(branded.html, /acme.com · \(11\) 9999-0000/);
    assert.match(branded.text, /Ver material: https:\/\/acme.com\/m/);
    // Imagem da assinatura: vai embaixo da assinatura; sem assinatura em texto, nada de assinatura padrão.
    mail = await env.gs.saveFlowChannel(t(OWNER), org.id, { ...mail, token: '', signature: '', signatureImage: logo });
    await env.gs.sendFlowTest(t(OWNER), rich.id, 'teste@acme.com');
    const signed = env.state.outbox.at(-1);
    const signUrl = signed.html.match(/<img src="([^"]+\/hook\/assinatura\/[^"]+)"/)[1];
    assert.equal((await hook('GET', new URL(signUrl).pathname, null)).type, 'image/png');
    assert.ok(!signed.text.includes('dona@exemplo.com'), 'com imagem e sem texto, não põe a assinatura padrão');
    const img = await hook('GET', new URL(logoUrl).pathname, null);
    assert.equal(img.status, 200);
    assert.equal(img.type, 'image/png');
    assert.ok(Buffer.isBuffer(img.body));
    const leave = new URL(email.headers['List-Unsubscribe'].slice(1, -1)).pathname;
    const forged = leave.slice(0, -1) + (leave.endsWith('0') ? '1' : '0'); // sempre diferente da verdadeira
    assert.equal((await hook('GET', forged, null)).status, 404);
    assert.equal((await hook('POST', leave, null)).status, 200);
    assert.deepEqual((await env.gs.listFlowBlocks(t(OWNER), org.id)).map((b) => b.contact), ['bia@cliente.com']);
    later(10);
    await tick();
    assert.equal((await env.gs.getFlow(t(OWNER), news.id)).status, 'FINISHED');
  });

  test('Contatos e CRM: pessoa vira contato com marcador; resposta cria a oportunidade; sem resposta no fim = Adormecidos', async () => {
    const { env, org, t, tick, hook, later } = await setup();
    const sent = fakeUazapi(env);
    const board = await env.gs.getCrmBoard(t(ANA), org.id);
    const open = board.stages.filter((s) => s.kind === 'OPEN');
    const [first, second] = [open[0], open[1]];
    const channel = await env.gs.saveFlowChannel(t(OWNER), org.id, { id: null, kind: 'WHATSAPP_UAZAPI', name: 'Zap', serverUrl: 'https://x.uazapi.com', token: 'abcdefgh123' });
    const lost = board.stages.find((s) => s.kind === 'LOST');
    const steps = [{ id: 'a', waitDays: 0, variants: ['Oi {{primeiro_nome}}'], subject: '' }];
    const base = { id: null, name: 'Clínicas', channelId: channel.id, steps, schedule: { ...ALWAYS, finishAfterDays: 1 }, notify: [] };
    await assert.rejects(() => env.gs.saveFlow(t(ANA), org.id, { ...base, crm: { saveContacts: true, replyStageId: lost.id, finishAction: 'LOST' } }), /etapa em andamento/);
    const flow = await env.gs.saveFlow(t(ANA), org.id, { ...base, crm: { saveContacts: true, replyStageId: second.id, finishAction: 'SLEEPING' } });
    assert.deepEqual(flow.crm, { saveContacts: true, replyStageId: second.id, finishAction: 'SLEEPING' });
    // Sem escolha: Adormecidos; o formato antigo (`finishLost`) ainda é aceito.
    const plain = await env.gs.saveFlow(t(ANA), org.id, { ...base, name: 'Padrão', crm: { saveContacts: true, replyStageId: null } });
    assert.equal(plain.crm.finishAction, 'SLEEPING');
    const legacy = await env.gs.saveFlow(t(ANA), org.id, { ...base, name: 'Antigo', crm: { saveContacts: true, replyStageId: null, finishLost: true } });
    assert.equal(legacy.crm.finishAction, 'LOST');
    await env.gs.deleteFlow(t(ANA), plain.id);
    await env.gs.deleteFlow(t(ANA), legacy.id);

    // Uma pessoa já é contato com oportunidade (vem do CRM); outra vem da lista.
    const existing = await env.gs.createContact(t(ANA), org.id, { kind: 'PERSON', name: 'Bia Lima', email: '', phone: '(81) 97777-0000', extraPhones: [], instagram: '', followers: null, companyId: null, jobTitle: '', document: '', stateRegistration: '', municipalRegistration: '', website: '', zip: '', street: '', number: '', complement: '', district: '', city: '', state: '', country: '', tags: [], notes: '', photo: null });
    const dealB = await env.gs.createDeal(t(ANA), org.id, { title: 'Bia', priority: 0, stageId: first.id, contactId: existing.id, expectedRevenue: null, probability: null, owners: [ANA], expectedClose: '', tags: [], description: '', campaign: '', medium: '', source: '', referredById: null });
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'LIST', text: 'Carla Dias; 11966666666; Clínica Sorriso' });
    await env.gs.addFlowLeads(t(ANA), flow.id, { kind: 'CRM', stageIds: [first.id], tagIds: [] });
    const contacts = await env.gs.listContacts(t(ANA), org.id);
    let tags = await env.gs.listContactTags(t(ANA), org.id);
    const tagName = (id) => tags.find((x) => x.id === id)?.name;
    const refreshTags = async () => (tags = await env.gs.listContactTags(t(ANA), org.id));
    const carla = contacts.find((c) => c.name === 'Carla Dias');
    assert.equal(carla.phone, '5511966666666');
    assert.equal(carla.companyName, 'Clínica Sorriso', 'empresa vira contato EMPRESA');
    assert.deepEqual(carla.tagIds.map(tagName), ['Flow: Clínicas']);
    assert.deepEqual(contacts.find((c) => c.id === existing.id).tagIds.map(tagName), ['Flow: Clínicas'], 'contato existente reaproveitado');
    assert.equal(contacts.filter((c) => c.name === 'Bia Lima').length, 1);

    await env.gs.setFlowStatus(t(ANA), flow.id, 'RUNNING');
    await tick();
    later(3);
    await tick();
    assert.equal(sent.length, 2);
    const hookPath = new URL(env.state.http.requests.find((r) => r.url.endsWith('/webhook')).body.url).pathname;

    // Carla responde: nasce a oportunidade na etapa escolhida, ligada ao contato, com a Ana responsável.
    await hook('POST', hookPath, reply('5511966666666', 'Quero saber o preço'));
    const after = await env.gs.getCrmBoard(t(ANA), org.id);
    const created = after.deals.find((d) => d.contactId === carla.id);
    assert.ok(created, 'oportunidade criada');
    assert.equal(created.stageId, second.id);
    assert.deepEqual(created.owners, [ANA]);
    const full = await env.gs.getDeal(t(ANA), created.id);
    assert.equal(full.source, 'Flow: Clínicas');
    assert.ok(full.history.some((h) => /Quero saber o preço/.test(h.text)));
    await refreshTags();
    assert.ok((await env.gs.listContacts(t(ANA), org.id)).find((c) => c.id === carla.id).tagIds.map(tagName).includes('Flow: respondeu'));
    const activity = await env.gs.getFlowActivity(t(ANA), org.id, { dealId: created.id });
    assert.deepEqual(activity.map((a) => [a.flowName, a.state, a.reply]), [['Clínicas', 'REPLIED', 'Quero saber o preço']]);

    // Bia não responde: no fim, a oportunidade dela vai para os Adormecidos e o contato ganha "sem resposta".
    later(26 * 60);
    await tick();
    const sleeping = board.stages.find((s) => s.kind === 'SLEEPING');
    const bia = (await env.gs.getCrmBoard(t(ANA), org.id)).deals.find((d) => d.id === dealB.id);
    assert.equal(bia.stageId, sleeping.id);
    assert.ok((await env.gs.getDeal(t(ANA), dealB.id)).history.some((h) => h.kind === 'NOTE' && h.text.startsWith('Sem resposta na prospecção')));
    await refreshTags();
    assert.ok((await env.gs.listContacts(t(ANA), org.id)).find((c) => c.id === existing.id).tagIds.map(tagName).includes('Flow: sem resposta'));
    assert.equal((await env.gs.getFlowActivity(t(ANA), org.id, { contactId: existing.id }))[0].state, 'FINISHED');
  });
});
