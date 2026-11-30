import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ADMIN = 'gerente@exemplo.com';
const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const VIEWER = 'leitor@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';
const NOT_FOUND = /Conversa não encontrada/;
const MIN = 60_000;

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ADMIN, nome: 'Gerente' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: VIEWER, nome: 'Leitor' },
    { email: OUTSIDER, nome: 'De Fora' },
  ]);
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  const org = await withApps(env, tokens[OWNER], created);
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ADMIN, role: 'EDITOR', apps: { conversas: 'ADMIN' } });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
  const t = (email) => tokens[email];
  const channel = (email, input = {}) => env.gs.createChatChannel(t(email), org.id, { name: 'geral', description: '', private: false, members: [], ...input });
  const send = (email, id, text, extra = {}) => env.gs.sendChatMessage(t(email), id, { text, replyTo: null, attachments: [], mentions: [], ...extra }, -1);
  const inbox = (email) => env.gs.listChat(t(email), org.id);
  return { ...ctx, org, t, channel, send, inbox };
}

/** Simula o navegador enviando o arquivo pelo link assinado. */
function upload(env, ticket, bytes) {
  const path = decodeURIComponent(ticket.url.slice('mem://put/'.length).split('?')[0]);
  env.state.files.set(path, { bytes: new Uint8Array(bytes), contentType: ticket.contentType });
  return path;
}

describe('conversas: canais e diretas', () => {
  test('canal público: todos veem e entram; privado: só os membros', async () => {
    const { org, t, channel, inbox, env } = await setup();
    const pub = await channel(ANA, { name: 'geral' });
    const priv = await channel(ANA, { name: 'diretoria', private: true, members: [BIA] });
    assert.deepEqual((await inbox(OUTSIDER).catch((e) => e.message)), 'Organização não encontrada.');
    const bia = await inbox(BIA);
    assert.deepEqual(bia.conversations.map((c) => [c.name, c.joined]).sort(), [['diretoria', true], ['geral', false]]);
    const viewer = await inbox(VIEWER);
    assert.deepEqual(viewer.conversations.map((c) => c.name), ['geral']);
    await assert.rejects(() => env.gs.pullChat(t(VIEWER), priv.id, -1), NOT_FOUND);
    await assert.rejects(() => env.gs.joinChatChannel(t(VIEWER), priv.id), NOT_FOUND);
    const joined = await env.gs.joinChatChannel(t(VIEWER), pub.id);
    assert.ok(joined.joined && joined.members.includes(VIEWER));
    assert.equal(env.state.live.get(`chat.${pub.id}`).publico, true);
    assert.deepEqual(env.state.live.get(`chat.${priv.id}`).membros.sort(), [ANA, BIA]);
    assert.equal(env.state.live.get(`chat.${priv.id}`).org, org.id);
  });

  test('Leitor não cria canal, mas conversa direto; direta repetida reaproveita; nome de canal único', async () => {
    const { org, t, channel, env } = await setup();
    await assert.rejects(() => channel(VIEWER), /permissão/);
    const a = await env.gs.openDirectChat(t(VIEWER), org.id, [ANA]);
    const b = await env.gs.openDirectChat(t(ANA), org.id, [VIEWER.toUpperCase()]);
    assert.equal(a.id, b.id);
    assert.equal(a.kind, 'DIRECT');
    await assert.rejects(() => env.gs.openDirectChat(t(ANA), org.id, [OUTSIDER]), /não está na organização/);
    await channel(ANA, { name: 'Geral' });
    await assert.rejects(() => channel(BIA, { name: 'geral' }), /Já existe um canal/);
  });

  test('entrar numa conversa muda o canal "minhas conversas" de quem entrou; só quem gerencia remove', async () => {
    const { org, t, channel, env } = await setup();
    const priv = await channel(ANA, { name: 'time', private: true });
    const key = (email) => `chatu.${org.id}.${Buffer.from(email).toString('base64url')}`;
    const before = env.state.live.get(key(BIA))?.versao;
    await env.gs.addChatMembers(t(ANA), priv.id, [BIA]);
    assert.notEqual(env.state.live.get(key(BIA)).versao, before);
    assert.equal(env.state.live.get(key(BIA)).dono, BIA);
    await assert.rejects(() => env.gs.removeChatMember(t(BIA), priv.id, ANA), /permissão/);
    await assert.rejects(() => env.gs.removeChatMember(t(ADMIN), priv.id, BIA), NOT_FOUND, 'privado de outros não aparece nem para o Administrador do app');
    await env.gs.removeChatMember(t(ANA), priv.id, BIA);
    await assert.rejects(() => env.gs.pullChat(t(BIA), priv.id, -1), NOT_FOUND);
  });
  test('pessoas da lista: membros da org e quem participa das minhas conversas (OWNER global sem vínculo)', async () => {
    const { env, t, channel, inbox } = await setup();
    const c = await channel(OWNER, { name: 'geral' });
    await env.gs.joinChatChannel(t(ANA), c.id);
    const names = (await inbox(ANA)).people.map((p) => p.name);
    assert.ok(names.includes('Dona'), 'quem criou o canal aparece com nome');
    assert.ok(names.includes('Bia'));
    assert.ok(!names.includes('De Fora'));
    assert.ok((await inbox(OWNER)).people.some((p) => p.email === OWNER), 'eu mesmo apareço');
  });
});

describe('conversas: mensagens', () => {
  test('mensagens numeradas; edição vira evento com o estado novo; só o autor edita', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA);
    await env.gs.joinChatChannel(t(BIA), c.id);
    await send(ANA, c.id, 'oi');
    const s2 = await send(BIA, c.id, 'olá', { replyTo: 1 });
    assert.deepEqual(s2.messages.map((m) => [m.seq, m.text, m.replyTo]), [[1, 'oi', null], [2, 'olá', 1]]);
    await assert.rejects(() => env.gs.editChatMessage(t(BIA), c.id, 1, 'x', 2), /Só quem escreveu/);
    const s3 = await env.gs.editChatMessage(t(ANA), c.id, 1, 'oi!', 2);
    assert.equal(s3.seq, 3);
    assert.deepEqual(s3.messages.map((m) => [m.seq, m.text, !!m.editedAt]), [[1, 'oi!', true]]);
    const full = await env.gs.pullChat(t(BIA), c.id, -1);
    assert.deepEqual(full.messages.map((m) => [m.seq, m.text]), [[1, 'oi!'], [2, 'olá']]);
    assert.equal(full.conversation.total, 2);
    const live = env.state.live.get(`chat.${c.id}`);
    assert.equal(live.seq, 3);
    assert.equal(live.total, 2);
    assert.deepEqual([live.ultima.previa, live.ultima.autor], ['olá', BIA], 'última mensagem no canal (a lista atualiza sem chamar a Function)');
  });

  test('reação alterna; apagar: autor ou Administrador do app no canal; fixar', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA);
    await env.gs.joinChatChannel(t(BIA), c.id);
    await send(BIA, c.id, 'msg');
    let s = await env.gs.reactChatMessage(t(ANA), c.id, 1, '👍', 1);
    assert.deepEqual(s.messages[0].reactions, { '👍': [ANA] });
    s = await env.gs.reactChatMessage(t(ANA), c.id, 1, '👍', 1);
    assert.deepEqual(s.messages[0].reactions, {});
    await assert.rejects(() => env.gs.deleteChatMessage(t(ANA), c.id, 1, 1), /Só quem escreveu/);
    await env.gs.joinChatChannel(t(ADMIN), c.id);
    s = await env.gs.pinChatMessage(t(ANA), c.id, 1, true, 1);
    assert.deepEqual(s.conversation.pinned, [1]);
    s = await env.gs.deleteChatMessage(t(ADMIN), c.id, 1, 1);
    const m = s.messages.find((x) => x.seq === 1);
    assert.ok(m.deleted && m.text === '' && m.attachments.length === 0);
    assert.deepEqual(s.conversation.pinned, []);
  });

  test('não lidas: total − lidas; menções só de membros', async () => {
    const { t, channel, send, inbox, env } = await setup();
    const c = await channel(ANA, { private: true, members: [BIA] });
    await send(ANA, c.id, 'um');
    const s = await send(ANA, c.id, 'dois @Bia @Leitor', { mentions: [BIA, VIEWER] });
    assert.deepEqual(s.messages.at(-1).mentions, [BIA]);
    let conv = (await inbox(BIA)).conversations[0];
    assert.equal(conv.total - conv.readTotal, 2);
    await env.gs.markChatRead(t(BIA), c.id, 2);
    conv = (await inbox(BIA)).conversations[0];
    assert.equal(conv.total - conv.readTotal, 0);
    conv = (await inbox(ANA)).conversations[0];
    assert.equal(conv.total - conv.readTotal, 0, 'as minhas contam como lidas');
  });

  test('histórico por páginas', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA);
    for (let i = 1; i <= 64; i++) await send(ANA, c.id, `m${i}`);
    const first = await env.gs.pullChat(t(ANA), c.id, -1);
    assert.equal(first.messages[0].seq, 20, 'cinco páginas de 10 (a última incompleta)');
    assert.equal(first.messages.at(-1).seq, 64);
    const older = await env.gs.loadChatHistory(t(ANA), c.id, first.oldestPage);
    assert.deepEqual([older.messages[0].seq, older.messages.at(-1).seq, older.oldestPage], [1, 19, 0]);
    const since = await env.gs.pullChat(t(ANA), c.id, 62);
    assert.deepEqual(since.messages.map((m) => m.seq), [63, 64]);
  });

  test('texto vazio sem anexo e texto longo demais são recusados', async () => {
    const { channel, send } = await setup();
    const c = await channel(ANA);
    await assert.rejects(() => send(ANA, c.id, '   '), /Escreva uma mensagem/);
    await assert.rejects(() => send(ANA, c.id, 'x'.repeat(4001)), /longa demais/);
  });
});

describe('conversas: mídias', () => {
  test('envio direto ao Storage: só o próprio envio, uma vez, dentro do limite', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA);
    await env.gs.joinChatChannel(t(BIA), c.id);
    await assert.rejects(() => env.gs.startChatUpload(t(ANA), c.id, { name: 'big.mp4', mimeType: 'video/mp4', size: 101 * 1024 * 1024 }), /até 100 MB/);
    const ticket = await env.gs.startChatUpload(t(ANA), c.id, { name: 'foto.jpg', mimeType: 'image/jpeg', size: 4 });
    assert.match(ticket.url, /^mem:\/\/put\/anexos\/.+\/conversas\//);
    await assert.rejects(() => send(ANA, c.id, '', { attachments: [{ uploadId: ticket.uploadId }] }), /não chegou/);
    upload(env, ticket, [0xff, 0xd8, 0xff, 0xe0]);
    await assert.rejects(() => send(BIA, c.id, '', { attachments: [{ uploadId: ticket.uploadId }] }), /Envio não encontrado/);
    const s = await send(ANA, c.id, '', { attachments: [{ uploadId: ticket.uploadId, width: 10, height: 20 }] });
    assert.deepEqual(s.messages[0].attachments, [{ kind: 'image', name: 'foto.jpg', mimeType: 'image/jpeg', size: 4, width: 10, height: 20 }]);
    await assert.rejects(() => send(ANA, c.id, 'de novo', { attachments: [{ uploadId: ticket.uploadId }] }), /Envio não encontrado/);
    const url = await env.gs.getChatMediaUrl(t(BIA), c.id, 1, 0);
    assert.match(url, /^mem:\/\/get\/anexos\//);
    assert.doesNotMatch(url, /download=/, 'imagem abre no navegador');
  });

  test('arquivo maior que o declarado é recusado e apagado; documento baixa com o nome', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA, { private: true });
    const t1 = await env.gs.startChatUpload(t(ANA), c.id, { name: 'a.pdf', mimeType: 'application/pdf', size: 2 });
    const path = upload(env, t1, [1, 2, 3, 4, 5]);
    await assert.rejects(() => send(ANA, c.id, '', { attachments: [{ uploadId: t1.uploadId }] }), /maior que o informado/);
    assert.ok(!env.state.files.has(path));
    const t2 = await env.gs.startChatUpload(t(ANA), c.id, { name: 'contrato.pdf', mimeType: 'application/pdf', size: 3 });
    upload(env, t2, [1, 2, 3]);
    await send(ANA, c.id, 'segue', { attachments: [{ uploadId: t2.uploadId }] });
    assert.match(await env.gs.getChatMediaUrl(t(ANA), c.id, 1, 0), /download=contrato\.pdf/);
    await assert.rejects(() => env.gs.getChatMediaUrl(t(BIA), c.id, 1, 0), NOT_FOUND);
    await assert.rejects(() => env.gs.startChatUpload(t(ANA), c.id, { name: 'x.exe', mimeType: 'application/octet-stream', size: 3 }), /Tipo de arquivo não aceito/);
  });

  test('mensagem de voz guarda duração e forma de onda (só no formato certo)', async () => {
    const { t, channel, send, env } = await setup();
    const c = await channel(ANA);
    const voice = async (waveform) => {
      const ticket = await env.gs.startChatUpload(t(ANA), c.id, { name: 'voz.webm', mimeType: 'audio/webm', size: 3 });
      upload(env, ticket, [1, 2, 3]);
      return (await send(ANA, c.id, '', { attachments: [{ uploadId: ticket.uploadId, duration: 6.4, waveform }] })).messages.at(-1).attachments[0];
    };
    const ok = await voice('0123456789abcdef');
    assert.equal(ok.kind, 'audio');
    assert.equal(ok.duration, 6.4);
    assert.equal(ok.waveform, '0123456789abcdef');
    assert.equal((await voice('<script>')).waveform, undefined);
    assert.equal((await voice('f'.repeat(65))).waveform, undefined);
  });

  test('transcrição: só em áudio, limitada, e vira a prévia da conversa', async () => {
    const { t, channel, send, env, inbox } = await setup();
    const c = await channel(ANA);
    const ticket = await env.gs.startChatUpload(t(ANA), c.id, { name: 'voz.webm', mimeType: 'audio/webm', size: 3 });
    upload(env, ticket, [1, 2, 3]);
    const s = await send(ANA, c.id, '', { attachments: [{ uploadId: ticket.uploadId, duration: 2, transcript: '  Oi pessoal,   tudo certo  ' }] });
    assert.equal(s.messages.at(-1).attachments[0].transcript, 'Oi pessoal, tudo certo');
    assert.equal(env.state.live.get(`chat.${c.id}`).ultima.previa, '🎤 Oi pessoal, tudo certo');
    assert.equal((await inbox(ANA)).conversations[0].lastPreview, '🎤 Oi pessoal, tudo certo');
    const long = await env.gs.startChatUpload(t(ANA), c.id, { name: 'voz2.webm', mimeType: 'audio/webm', size: 3 });
    upload(env, long, [1, 2, 3]);
    const s2 = await send(ANA, c.id, '', { attachments: [{ uploadId: long.uploadId, transcript: 'a'.repeat(5000) }] });
    assert.equal(s2.messages.at(-1).attachments[0].transcript.length, 4000);
    const img = await env.gs.startChatUpload(t(ANA), c.id, { name: 'f.png', mimeType: 'image/png', size: 3 });
    upload(env, img, [1, 2, 3]);
    const s3 = await send(ANA, c.id, '', { attachments: [{ uploadId: img.uploadId, transcript: 'não é áudio' }] });
    assert.equal(s3.messages.at(-1).attachments[0].transcript, undefined);
  });
});

describe('conversas: presença e avisos', () => {
  test('presença no canal da org; não regrava antes de 4 min sem mudança', async () => {
    const { org, t, env } = await setup();
    await env.gs.setChatPresence(t(ANA), org.id, 'online');
    const key = `chatp.${org.id}`;
    const mark = () => env.state.live.get(key).pessoas[Buffer.from(ANA).toString('base64url')];
    const first = mark().t;
    env.state.clockOffset = 2 * MIN;
    await env.gs.setChatPresence(t(ANA), org.id, 'online');
    assert.equal(mark().t, first, 'sem mudança, não regrava');
    await env.gs.setChatPresence(t(ANA), org.id, 'away');
    assert.equal(mark().s, 'away');
    await env.gs.setChatStatus(t(ANA), org.id, true, 'Em reunião');
    assert.deepEqual([mark().d, mark().m], [true, 'Em reunião']);
    env.state.clockOffset = 0;
  });

  test('push: direta e menção, não o autor, não quem está em não perturbe, não quem está lendo; inscrição vencida sai', async () => {
    const { org, t, channel, send, env } = await setup();
    const sub = (email) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${email}`, keys: { p256dh: 'BPk', auth: 'au' } });
    for (const email of [ANA, BIA, ADMIN]) await env.gs.savePushSubscription(t(email), sub(email));
    const direct = await env.gs.openDirectChat(t(ANA), org.id, [BIA]);
    await send(ANA, direct.id, 'oi Bia');
    assert.deepEqual(env.state.pushes.map((p) => p.endpoint), [sub(BIA).endpoint]);
    const payload = JSON.parse(env.state.pushes[0].payload);
    assert.equal(payload.title, 'Ana');
    assert.match(payload.body, /oi Bia/);

    env.state.pushes.length = 0;
    const c = await channel(ANA);
    await env.gs.joinChatChannel(t(BIA), c.id);
    await env.gs.joinChatChannel(t(ADMIN), c.id);
    await send(ANA, c.id, 'sem menção');
    assert.equal(env.state.pushes.length, 0, 'canal: só menções por padrão');
    await send(ANA, c.id, '@Gerente olha', { mentions: [ADMIN] });
    assert.deepEqual(env.state.pushes.map((p) => p.endpoint), [sub(ADMIN).endpoint]);

    env.state.pushes.length = 0;
    await env.gs.setChatStatus(t(BIA), org.id, true, '');
    await send(ANA, direct.id, 'de novo');
    assert.equal(env.state.pushes.length, 0, 'não perturbe');
    await env.gs.setChatStatus(t(BIA), org.id, false, '');
    await env.gs.markChatRead(t(BIA), direct.id, 2);
    await send(ANA, direct.id, 'lendo');
    assert.equal(env.state.pushes.length, 0, 'leu há pouco: está na conversa');

    env.state.clockOffset = 5 * MIN;
    env.state.gonePush.add(sub(BIA).endpoint);
    await send(ANA, direct.id, 'sumiu');
    assert.equal(env.records('chat_push').filter((r) => r.email === BIA).length, 0, 'inscrição vencida apagada');
    env.state.clockOffset = 0;
  });

  test('push só para serviços de push conhecidos (sem endereço interno)', async () => {
    const { t, env } = await setup();
    const keys = { p256dh: 'BPk', auth: 'au' };
    for (const endpoint of ['https://10.0.0.1/x', 'https://169.254.169.254/latest', 'https://evil.example/push', 'https://fcm.googleapis.com.evil.example/x', 'http://fcm.googleapis.com/x']) {
      await assert.rejects(() => env.gs.savePushSubscription(t(ANA), { endpoint, keys }), /inválida/, endpoint);
    }
    for (const endpoint of ['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://web.push.apple.com/a', 'https://wns2-by3p.notify.windows.com/w/?token=a']) {
      await env.gs.savePushSubscription(t(ANA), { endpoint, keys });
    }
    assert.equal(env.records('chat_push').length, 4);
  });

  test('quem saiu da org não recebe push nem e-mail das conversas em que estava', async () => {
    const { org, t, send, env } = await setup();
    const { runChatTasks, runCall } = await import('../.test-build/server.mjs');
    await env.gs.savePushSubscription(t(BIA), { endpoint: 'https://fcm.googleapis.com/fcm/send/bia', keys: { p256dh: 'BPk', auth: 'au' } });
    const direct = await env.gs.openDirectChat(t(ANA), org.id, [BIA, ADMIN]);
    await env.gs.removeOrgMember(t(OWNER), org.id, BIA);
    await env.gs.removeOrgMember(t(OWNER), org.id, ADMIN);
    await send(ANA, direct.id, 'segredo');
    assert.equal(env.state.pushes.length, 0);
    env.state.clockOffset = 16 * MIN;
    await runCall(env.mem.platform, null, () => runChatTasks());
    assert.equal(env.state.outbox.filter((m) => /Conversas/.test(m.subject)).length, 0);
    env.state.clockOffset = 0;
  });

  test('sem push: e-mail de resumo depois de 15 min se continuar sem ler (1 por hora)', async () => {
    const { org, t, send, env } = await setup();
    const { runChatTasks } = await import('../.test-build/server.mjs');
    const { runCall } = await import('../.test-build/server.mjs');
    const tasks = () => runCall(env.mem.platform, null, () => runChatTasks());
    const direct = await env.gs.openDirectChat(t(ANA), org.id, [BIA, ADMIN]);
    await send(ANA, direct.id, 'reunião amanhã');
    const outbox = () => env.state.outbox.filter((m) => /Conversas/.test(m.subject));
    await tasks();
    assert.equal(outbox().length, 0, 'antes de 15 min, nada');
    await env.gs.markChatRead(t(ADMIN), direct.id, 1);
    env.state.clockOffset = 16 * MIN;
    await tasks();
    assert.deepEqual(outbox().map((m) => m.to), [BIA], 'só quem não leu');
    assert.match(outbox()[0].text, /reunião amanhã/);
    await send(ANA, direct.id, 'mais uma');
    env.state.clockOffset = 32 * MIN;
    await tasks();
    assert.equal(outbox().filter((m) => m.to === BIA).length, 1, 'no máximo 1 por hora');
    assert.deepEqual(outbox().map((m) => m.to), [BIA, ADMIN], 'a Gerente (que leu a 1ª) recebe pela 2ª');
    env.state.clockOffset = 0;
  });

  test('envios vencidos e não usados são apagados', async () => {
    const { t, channel, env } = await setup();
    const { runChatTasks, runCall } = await import('../.test-build/server.mjs');
    const c = await channel(ANA);
    const ticket = await env.gs.startChatUpload(t(ANA), c.id, { name: 'v.mp4', mimeType: 'video/mp4', size: 3 });
    const path = upload(env, ticket, [1, 2, 3]);
    env.state.clockOffset = 2 * 60 * MIN;
    await runCall(env.mem.platform, null, () => runChatTasks());
    assert.ok(!env.state.files.has(path));
    assert.equal(env.records('chat_envios').length, 0);
    env.state.clockOffset = 0;
  });
});

describe('conversas: chamadas', () => {
  test('sala própria no LiveKit, só quem está na conversa; avisa a conversa uma vez ao começar', async () => {
    const { env, org, t, channel } = await setup();
    const priv = await channel(ANA, { name: 'diretoria', private: true, members: [BIA] });
    assert.deepEqual(await env.gs.getChatCall(t(ANA), priv.id), { available: true, people: 0, names: [] });
    const join = await env.gs.joinChatCall(t(ANA), priv.id);
    assert.match(join.identity, /^m[0-9a-f]{20}$/);
    assert.equal(join.meetingName, '#diretoria');
    assert.equal(join.liveKey, null, 'sem sala de espera nem convidados');
    const grant = env.state.meet.tokens.at(-1);
    assert.equal(grant.room, `zg_chat_${priv.id}`);
    assert.ok(!JSON.stringify(grant).includes('@'), 'nenhum e-mail vai para o LiveKit');
    assert.deepEqual(JSON.parse(grant.metadata), { guest: false, host: true }, 'quem criou o canal conduz');
    assert.ok(!(await env.gs.listMeetings(t(ANA), org.id)).meetings.length, 'não vira sala das Reuniões');

    const sync = await env.gs.pullChat(t(BIA), priv.id, -1);
    const calls = sync.messages.filter((m) => m.call);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].author, ANA);
    assert.equal(sync.conversation.lastPreview, '📞 Chamada');

    // Ninguém conectou ainda (sala vazia): entrar de novo logo depois não repete o aviso.
    await env.gs.joinChatCall(t(BIA), priv.id);
    assert.equal((await env.gs.pullChat(t(BIA), priv.id, -1)).messages.filter((m) => m.call).length, 1);
    env.state.meet.rooms.get(`zg_chat_${priv.id}`).people.add(join.identity);
    env.state.meet.names.set(join.identity, 'Ana');
    assert.deepEqual(await env.gs.getChatCall(t(BIA), priv.id), { available: true, people: 1, names: ['Ana'] });
    assert.deepEqual(Object.keys(await env.gs.listChatCalls(t(BIA), org.id)), [priv.id]);
    assert.deepEqual(await env.gs.listChatCalls(t(VIEWER), org.id), {}, 'não vê a chamada de conversa privada alheia');

    await assert.rejects(() => env.gs.joinChatCall(t(VIEWER), priv.id), NOT_FOUND);
    const pub = await channel(ANA, { name: 'geral' });
    await assert.rejects(() => env.gs.joinChatCall(t(VIEWER), pub.id), /Entre no canal/);

    // Encerrar para todos: no canal, só quem gerencia.
    assert.equal(join.canEnd, true);
    assert.equal((await env.gs.joinChatCall(t(BIA), priv.id)).canEnd, false);
    await assert.rejects(() => env.gs.endChatCall(t(BIA), priv.id), /Só quem gerencia/);
    await env.gs.endChatCall(t(ANA), priv.id);
    assert.equal(env.state.meet.deleted.at(-1), `zg_chat_${priv.id}`);
    assert.deepEqual(await env.gs.getChatCall(t(BIA), priv.id), { available: true, people: 0, names: [] });
  });

  test('sem o app Reuniões ou sem LiveKit: indisponível', async () => {
    const { env, org, t, channel } = await setup();
    const pub = await channel(ANA, { name: 'geral' });
    env.state.meet.configured = false;
    assert.deepEqual(await env.gs.getChatCall(t(ANA), pub.id), { available: false, people: 0, names: [] });
    await assert.rejects(() => env.gs.joinChatCall(t(ANA), pub.id), /não estão configuradas/);
    env.state.meet.configured = true;
    await env.gs.setOrgApps(t(OWNER), org.id, org.apps.filter((a) => a !== 'reunioes'));
    assert.deepEqual(await env.gs.getChatCall(t(ANA), pub.id), { available: false, people: 0, names: [] });
    await assert.rejects(() => env.gs.joinChatCall(t(ANA), pub.id), /instale o app Reuniões/);
  });
});

describe('conversas: ligação direta e canal de voz', () => {
  test('direta: ligar faz tocar para o outro; recusar avisa quem ligou; entrar para o toque', async () => {
    const { env, org, t } = await setup();
    const direct = await env.gs.openDirectChat(t(ANA), org.id, [BIA]);
    await env.gs.joinChatCall(t(ANA), direct.id, true);
    const inbox = (email) => [...env.state.live.entries()].find(([k, v]) => k.startsWith(`chatu.${org.id}.`) && v.dono === email)?.[1];
    const ring = inbox(BIA).toque;
    assert.equal(ring.conversationId, direct.id);
    assert.equal(ring.fromName, 'Ana');
    assert.equal(ring.video, true);
    assert.ok(!inbox(ANA)?.toque, 'não toca para quem ligou');
    await env.gs.declineChatCall(t(BIA), direct.id);
    assert.equal(inbox(BIA).toque, null);
    assert.equal(inbox(ANA).recusa.byName, 'Bia');
    assert.equal(inbox(ANA).recusa.conversationId, direct.id);
    // Canal não toca para ninguém (só a mensagem e o push).
    const channel = await env.gs.createChatChannel(t(ANA), org.id, { name: 'geral', description: '', private: false, members: [BIA] });
    await env.gs.joinChatCall(t(ANA), channel.id, false);
    assert.equal(inbox(BIA).toque, null);
  });

  test('canal de voz: marcado na conversa e aparece em listChatCalls para quem não entrou', async () => {
    const { env, org, t } = await setup();
    const voice = await env.gs.createChatChannel(t(ANA), org.id, { name: 'sala', description: '', private: false, members: [], voice: true });
    assert.equal(voice.voice, true);
    const join = await env.gs.joinChatCall(t(ANA), voice.id, false);
    env.state.meet.rooms.get(`zg_chat_${voice.id}`).people.add(join.identity);
    env.state.meet.names.set(join.identity, 'Ana');
    assert.deepEqual((await env.gs.listChatCalls(t(VIEWER), org.id))[voice.id].names, ['Ana']);
    const text = await env.gs.createChatChannel(t(ANA), org.id, { name: 'texto', description: '', private: false, members: [] });
    assert.equal(text.voice, false);
  });
});

describe('conversas: feed', () => {
  test('publicar com foto, reagir, comentar; editar só quem publicou; apagar quem publicou ou Administrador', async () => {
    const { env, org, t } = await setup();
    const ticket = await env.gs.startFeedUpload(t(ANA), org.id, { name: 'foto.png', mimeType: 'image/png', size: 4 });
    upload(env, ticket, [1, 2, 3, 4]);
    await assert.rejects(() => env.gs.startFeedUpload(t(ANA), org.id, { name: 'planilha.xlsx', mimeType: 'application/vnd.ms-excel', size: 4 }), /Tipo de arquivo/);
    const post = await env.gs.createFeedPost(t(ANA), org.id, { text: 'Bem-vindos @Bia', mentions: [BIA, 'fora@x.com'], mentionAll: false, media: [{ uploadId: ticket.uploadId, width: 10, height: 10 }] });
    assert.equal(post.media.length, 1);
    assert.equal(post.media[0].kind, 'image');
    assert.deepEqual(post.mentions, [BIA], 'só menciona gente da org');
    assert.ok((await env.gs.getFeedMediaUrl(t(VIEWER), post.id, 0)).length > 0, 'todo membro vê as mídias');
    await assert.rejects(() => env.gs.createFeedPost(t(ANA), org.id, { text: 'x', mentions: [], mentionAll: false, media: [{ uploadId: ticket.uploadId }] }), /Envio não encontrado/, 'envio usado uma vez');

    const liked = await env.gs.reactFeedPost(t(BIA), post.id, '👍');
    assert.deepEqual(liked.reactions['👍'], [BIA]);
    assert.deepEqual((await env.gs.reactFeedPost(t(BIA), post.id, '👍')).reactions, {}, 'de novo tira');
    const commented = await env.gs.addFeedComment(t(VIEWER), post.id, 'Oi!', [], null);
    assert.equal(commented.commentCount, 1);
    assert.equal(commented.comments[0].authorName, 'Leitor');

    await assert.rejects(() => env.gs.updateFeedPost(t(BIA), post.id, 'mudei', [], false), /Só quem publicou/);
    assert.equal((await env.gs.updateFeedPost(t(ANA), post.id, 'Bem-vindos!', [], false)).text, 'Bem-vindos!');
    await assert.rejects(() => env.gs.pinFeedPost(t(ANA), post.id, true), /Administrador/);
    assert.equal((await env.gs.pinFeedPost(t(ADMIN), post.id, true)).pinned, true);

    const page = await env.gs.getFeed(t(BIA), org.id, null);
    assert.equal(page.pinned[0].id, post.id, 'fixado vem à parte');
    assert.equal(page.posts.length, 0);
    assert.ok(env.state.live.get(`chatf.${org.id}`).versao);

    await assert.rejects(() => env.gs.deleteFeedPost(t(BIA), post.id), /Só quem publicou/);
    await env.gs.deleteFeedPost(t(ADMIN), post.id);
    assert.equal((await env.gs.getFeed(t(ANA), org.id, null)).pinned.length, 0);
    await assert.rejects(() => env.gs.getFeed(t(OUTSIDER), org.id, null), /não encontrada/);
  });

  test('@todos (a partir de Editor), respostas num nível só, curtir comentário; apagar leva as respostas', async () => {
    const { env, org, t } = await setup();
    await assert.rejects(() => env.gs.createFeedPost(t(VIEWER), org.id, { text: 'Oi @todos', mentions: [], mentionAll: true, media: [] }), /Leitor/);
    const post = await env.gs.createFeedPost(t(ANA), org.id, { text: 'Reunião geral @todos', mentions: [], mentionAll: true, media: [] });
    assert.equal(post.mentionAll, true);

    const first = (await env.gs.addFeedComment(t(BIA), post.id, 'Vou!', [], null)).comments[0];
    const reply = (await env.gs.addFeedComment(t(ANA), post.id, 'Boa', [], first.id)).comments.find((c) => c.text === 'Boa');
    assert.equal(reply.parentId, first.id);
    const deep = (await env.gs.addFeedComment(t(VIEWER), post.id, 'Eu também', [], reply.id)).comments.find((c) => c.text === 'Eu também');
    assert.equal(deep.parentId, first.id, 'resposta de resposta fica no de cima');
    await assert.rejects(() => env.gs.addFeedComment(t(ANA), post.id, 'x', [], 'nao-existe'), /Comentário não encontrado/);

    const liked = await env.gs.likeFeedComment(t(ANA), first.id);
    assert.deepEqual(liked.comments.find((c) => c.id === first.id).likes, [ANA]);
    assert.deepEqual((await env.gs.likeFeedComment(t(ANA), first.id)).comments.find((c) => c.id === first.id).likes, [], 'de novo tira');

    // Prévia: 3 últimos de primeiro nível com as respostas.
    for (const text of ['a', 'b', 'c']) await env.gs.addFeedComment(t(BIA), post.id, text, [], null);
    const preview = (await env.gs.getFeed(t(ANA), org.id, null)).posts[0];
    assert.equal(preview.commentCount, 6);
    assert.deepEqual(preview.comments.map((c) => c.text), ['a', 'b', 'c']);

    const after = await env.gs.deleteFeedComment(t(BIA), first.id);
    assert.equal(after.commentCount, 3, 'as respostas saem junto');
  });
});

describe('conversas: kudos no feed', () => {
  test('tipo válido, para gente da org, sem texto obrigatório; quem recebe é avisado', async () => {
    const { env, org, t } = await setup();
    await assert.rejects(() => env.gs.createFeedPost(t(ANA), org.id, { text: '', mentions: [], mentionAll: false, media: [], kudos: { type: 'xpto', to: [BIA] } }), /Tipo de kudos/);
    await assert.rejects(() => env.gs.createFeedPost(t(ANA), org.id, { text: '', mentions: [], mentionAll: false, media: [], kudos: { type: 'mandou-bem', to: [ANA] } }), /quem recebe/);
    const post = await env.gs.createFeedPost(t(ANA), org.id, { text: '', mentions: [], mentionAll: false, media: [], kudos: { type: 'mandou-bem', to: [BIA, 'fora@x.com'] } });
    assert.deepEqual(post.kudos, { type: 'mandou-bem', to: [BIA] });
    assert.match((await env.gs.getNotifications(t(BIA), null)).items[0].title, /te deu kudos: Mandou bem/);
  });
});

describe('conversas: excluir canal', () => {
  test('só quem criou ou o Administrador do app; some tudo do canal; direta não', async () => {
    const { env, org, t } = await setup();
    const channel = await env.gs.createChatChannel(t(ANA), org.id, { name: 'temporario', description: '', private: false, members: [BIA] });
    await env.gs.sendChatMessage(t(ANA), channel.id, { text: 'oi', replyTo: null, mentions: [], attachments: [] }, -1);
    await assert.rejects(() => env.gs.deleteChatChannel(t(BIA), channel.id), /permissão/);
    await env.gs.deleteChatChannel(t(ANA), channel.id);
    for (const name of ['chat_conversas', 'chat_mensagens', 'chat_membros']) {
      assert.ok(![...(env.mem.collections.get(name)?.values() ?? [])].some((d) => d.conversa_id === channel.id || d.id === channel.id), name);
    }
    assert.equal(env.state.live.has(`chat.${channel.id}`), false);
    const direct = await env.gs.openDirectChat(t(ANA), org.id, [BIA]);
    await assert.rejects(() => env.gs.deleteChatChannel(t(ANA), direct.id), /só vale para canais/);
  });
});
