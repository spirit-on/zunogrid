import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { liveKitServer, renderMeetLink, runCall } from '../.test-build/server.mjs';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com'; // Editor
const BIA = 'bia@exemplo.com'; // Editor
const VIEWER = 'leitor@exemplo.com';
const OUTSIDER = 'fora@exemplo.com';
const NOT_FOUND = /Reunião não encontrada/;
const GONE = /não vale mais/;

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: VIEWER, nome: 'Leitor' },
    { email: OUTSIDER, nome: 'De Fora' },
  ]);
  const { env, tokens } = ctx;
  const created = await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null });
  const org = await withApps(env, tokens[OWNER], created);
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: ANA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: BIA, role: 'EDITOR', apps: {} });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: VIEWER, role: 'VIEWER', apps: {} });
  const t = (email) => tokens[email];
  const room = (email = ANA, input = {}) => env.gs.createMeeting(t(email), org.id, { name: 'Daily', adhoc: false, ...input });
  const guestArg = (entry) => `guest:${entry.credential.invite}:${entry.credential.guestId}:${entry.credential.secret}`;
  return { ...ctx, org, t, room, guestArg };
}

describe('reuniões: salas e entrada de membros', () => {
  test('Editor cria, Leitor entra mas não cria; fora da org não acha', async () => {
    const { env, org, t, room } = await setup();
    await assert.rejects(() => room(VIEWER), /Só Editores/);
    const m = await room(ANA);
    assert.equal(m.name, 'Daily');
    assert.equal(m.waitingRoom, true, 'sala de espera ligada por padrão');
    assert.equal(m.code, null, 'link desligado ao nascer');
    assert.equal(m.canManage, true);
    const list = await env.gs.listMeetings(t(VIEWER), org.id);
    assert.deepEqual(list.meetings.map((x) => [x.name, x.canManage]), [['Daily', false]]);
    assert.equal(list.canCreate, false);
    assert.equal(list.configured, true);
    await assert.rejects(() => env.gs.joinMeeting(t(OUTSIDER), m.id), NOT_FOUND);
    await assert.rejects(() => env.gs.listMeetings(t(OUTSIDER), org.id), /Organização não encontrada/);
    const adhoc = await env.gs.createMeeting(t(BIA), org.id, { name: '', adhoc: true });
    assert.equal(adhoc.name, 'Reunião de Bia');
  });

  test('token do membro: identidade opaca (sem e-mail), sala criada com limite, nº de pessoas na lista', async () => {
    const { env, org, t, room } = await setup();
    const m = await room();
    const join = await env.gs.joinMeeting(t(VIEWER), m.id);
    assert.equal(join.url, 'wss://livekit.test');
    assert.match(join.identity, /^m[0-9a-f]{20}$/);
    assert.equal(join.member, true);
    assert.equal(join.canManage, false);
    assert.equal(join.liveKey, `meet.${m.id}`);
    const grant = env.state.meet.tokens.at(-1);
    assert.equal(grant.room, `zg_${m.id}`);
    assert.equal(grant.name, 'Leitor');
    assert.deepEqual(JSON.parse(grant.metadata), { guest: false, host: false });
    await env.gs.joinMeeting(t(ANA), m.id);
    assert.deepEqual(JSON.parse(env.state.meet.tokens.at(-1).metadata), { guest: false, host: true }, 'quem criou conduz (abaixa mãos)');
    assert.ok(!JSON.stringify(grant).includes('@'), 'nenhum e-mail vai para o LiveKit');
    assert.ok(grant.ttlSeconds <= 60, 'token curto: quem é tirado não volta com o antigo');
    assert.equal(env.state.meet.rooms.get(`zg_${m.id}`).max, 16);
    const again = await env.gs.joinMeeting(t(VIEWER), m.id);
    assert.equal(again.identity, join.identity, 'mesma identidade na mesma sala');
    assert.ok(join.startedAt && join.startedAt === again.startedAt, 'tempo decorrido: o início é o da sala, igual para todos');
    assert.ok(Math.abs(Date.parse(again.serverNow) - Date.now()) < 5000, 'manda a hora do servidor (corrige o relógio do aparelho)');
    env.state.meet.rooms.get(`zg_${m.id}`).people.add(join.identity);
    assert.deepEqual((await env.gs.listMeetings(t(ANA), org.id)).live, { [m.id]: 1 });
    assert.equal(env.state.live.get(`meet.${m.id}`).org, org.id, 'canal da espera com a org (regra do Firestore)');
  });

  test('sem LiveKit configurado: avisa', async () => {
    const { env, org, t, room } = await setup();
    const m = await room();
    env.state.meet.configured = false;
    await assert.rejects(() => env.gs.joinMeeting(t(ANA), m.id), /ainda não estão configuradas/);
    assert.equal((await env.gs.listMeetings(t(ANA), org.id)).configured, false);
  });

  test('só quem criou ou o Administrador gerencia; remover membro também', async () => {
    const { env, t, room } = await setup();
    const m = await room(ANA);
    await assert.rejects(() => env.gs.updateMeeting(t(BIA), m.id, { name: 'Outra' }), /Só quem criou/);
    assert.equal((await env.gs.updateMeeting(t(OWNER), m.id, { name: 'Planejamento' })).name, 'Planejamento');
    const bia = await env.gs.joinMeeting(t(BIA), m.id);
    await assert.rejects(() => env.gs.removeMeetingParticipant(t(VIEWER), m.id, bia.identity), /Só quem criou/);
    await env.gs.removeMeetingParticipant(t(ANA), m.id, bia.identity);
    assert.deepEqual(env.state.meet.removed.at(-1), { room: `zg_${m.id}`, identity: bia.identity });
    // Encerrar para todos: só quem gerencia; o LiveKit apaga a sala.
    assert.equal(bia.canEnd, false);
    assert.equal((await env.gs.joinMeeting(t(ANA), m.id)).canEnd, true);
    await assert.rejects(() => env.gs.endMeeting(t(BIA), m.id), /Só quem criou/);
    await env.gs.endMeeting(t(ANA), m.id);
    assert.equal(env.state.meet.deleted.at(-1), `zg_${m.id}`);
    assert.ok(!env.state.meet.rooms.has(`zg_${m.id}`));
    await assert.rejects(() => env.gs.deleteMeeting(t(BIA), m.id), /Só quem criou/);
    await env.gs.deleteMeeting(t(ANA), m.id);
    await assert.rejects(() => env.gs.joinMeeting(t(ANA), m.id), NOT_FOUND);
    assert.ok(!env.state.live.has(`meet.${m.id}`));
  });
});

describe('reuniões: convidados', () => {
  test('link → sala de espera → membro (até Leitor) aceita → token de convidado', async () => {
    const { env, t, room, guestArg } = await setup();
    const m = await room();
    await assert.rejects(() => env.gs.setMeetingGuests(t(BIA), m.id, true), /Só quem criou/);
    const on = await env.gs.setMeetingGuests(t(ANA), m.id, true);
    assert.match(on.code, /^[a-hjkmnp-z]{10}$/);
    const invite = await env.gs.getMeetingInvite(on.code);
    assert.deepEqual([invite.meetingName, invite.orgName, invite.waitingRoom], ['Daily', 'Acme', true]);

    const entry = await env.gs.joinMeetingAsGuest(on.code, '  Carla   Cliente ');
    assert.equal(entry.status, 'waiting');
    assert.equal(entry.credential.name, 'Carla Cliente');
    assert.deepEqual(env.state.pub.get(entry.statusId), { status: 'waiting' });
    const key = `g${entry.credential.guestId.replace(/-/g, '')}`;
    assert.equal(env.state.live.get(`meet.${m.id}`).espera[key].n, 'Carla Cliente');
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(entry)), /Ainda esperando/);

    await env.gs.admitMeetingGuest(t(VIEWER), m.id, key, true);
    assert.deepEqual(env.state.pub.get(entry.statusId), { status: 'admitted' });
    assert.equal(env.state.live.get(`meet.${m.id}`).espera[key], undefined, 'saiu da lista de espera');
    const join = await env.gs.getGuestMeetingToken(guestArg(entry));
    assert.equal(join.identity, key);
    assert.equal(join.member, false);
    assert.equal(join.liveKey, null);
    assert.deepEqual(JSON.parse(env.state.meet.tokens.at(-1).metadata), { guest: true, host: false });
    await assert.rejects(() => env.gs.admitMeetingGuest(t(OUTSIDER), m.id, key, true), NOT_FOUND);
  });

  test('recusado ou removido não ganha token; credencial forjada ou de outra sala não vale', async () => {
    const { env, t, room, guestArg } = await setup();
    const a = await env.gs.setMeetingGuests(t(ANA), (await room()).id, true);
    const b = await env.gs.setMeetingGuests(t(ANA), (await room(ANA, { name: 'Outra' })).id, true);
    const denied = await env.gs.joinMeetingAsGuest(a.code, 'Recusado');
    await env.gs.admitMeetingGuest(t(BIA), a.id, `g${denied.credential.guestId.replace(/-/g, '')}`, false);
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(denied)), /não foi aceita/);
    assert.deepEqual(env.state.pub.get(denied.statusId), { status: 'denied' });

    const kicked = await env.gs.joinMeetingAsGuest(a.code, 'Removido');
    const kickedKey = `g${kicked.credential.guestId.replace(/-/g, '')}`;
    await env.gs.admitMeetingGuest(t(BIA), a.id, kickedKey, true);
    await env.gs.removeMeetingParticipant(t(VIEWER), a.id, kickedKey);
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(kicked)), /removido/);
    assert.deepEqual(env.state.meet.removed.at(-1), { room: `zg_${a.id}`, identity: kickedKey });

    const other = await env.gs.joinMeetingAsGuest(b.code, 'Outra sala');
    const forged = { ...other, credential: { ...other.credential, invite: denied.credential.invite } };
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(forged)), GONE);
    const wrongSecret = { ...other, credential: { ...other.credential, secret: 'f'.repeat(64) } };
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(wrongSecret)), GONE);
  });

  test('desligar e religar o link: código novo, convidados antigos fora', async () => {
    const { env, t, room, guestArg } = await setup();
    const m = await env.gs.setMeetingGuests(t(ANA), (await room()).id, true);
    const waiting = await env.gs.joinMeetingAsGuest(m.code, 'Esperando');
    const inside = await env.gs.joinMeetingAsGuest(m.code, 'Dentro');
    await env.gs.admitMeetingGuest(t(ANA), m.id, `g${inside.credential.guestId.replace(/-/g, '')}`, true);
    const off = await env.gs.setMeetingGuests(t(ANA), m.id, false);
    assert.equal(off.code, null);
    assert.deepEqual(env.state.pub.get(waiting.statusId), { gone: true });
    assert.ok(env.state.meet.removed.some((r) => r.identity === `g${inside.credential.guestId.replace(/-/g, '')}`), 'quem estava dentro sai da chamada');
    await assert.rejects(() => env.gs.getMeetingInvite(m.code), GONE);
    const again = await env.gs.setMeetingGuests(t(ANA), m.id, true);
    assert.notEqual(again.code, m.code);
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(inside)), GONE);
  });

  test('sem sala de espera entra direto; quem é da org vai para a sala, quem não é entra como convidado', async () => {
    const { env, org, t, room, guestArg } = await setup();
    const m = await room();
    await env.gs.updateMeeting(t(ANA), m.id, { waitingRoom: false });
    const on = await env.gs.setMeetingGuests(t(ANA), m.id, true);
    const entry = await env.gs.joinMeetingAsGuest(on.code, 'Direto');
    assert.equal(entry.status, 'admitted');
    assert.ok((await env.gs.getGuestMeetingToken(guestArg(entry))).token);
    assert.deepEqual(await env.gs.resolveMeetingCode(t(VIEWER), on.code), { orgKey: 'ACME', meetingId: m.id });
    await assert.rejects(() => env.gs.resolveMeetingCode(t(OUTSIDER), on.code), /entre como convidado/);
    await env.gs.setOrgApps(t(OWNER), org.id, ['projetos']);
    await assert.rejects(() => env.gs.getMeetingInvite(on.code), GONE, 'app desinstalado: link não vale');
    await assert.rejects(() => env.gs.getGuestMeetingToken(guestArg(entry)), GONE);
  });

  test('limite de entradas por IP; desistir tira da espera', async () => {
    const { env, t, room, guestArg } = await setup();
    const m = await env.gs.setMeetingGuests(t(ANA), (await room()).id, true);
    env.state.ip = '203.0.113.7';
    let last;
    for (let i = 0; i < 40; i++) last = await env.gs.joinMeetingAsGuest(m.code, `Pessoa ${i}`);
    await assert.rejects(() => env.gs.joinMeetingAsGuest(m.code, 'Mais uma'), /Muitas entradas/);
    const key = `g${last.credential.guestId.replace(/-/g, '')}`;
    await env.gs.leaveMeetingQueue(guestArg(last));
    assert.equal(env.state.live.get(`meet.${m.id}`).espera[key], undefined);
    assert.deepEqual(env.state.pub.get(last.statusId), { gone: true });
  });

  test('prévia do link: og com nome escapado; link inválido dá página genérica', async () => {
    const { env, t, room } = await setup();
    const m = await env.gs.setMeetingGuests(t(ANA), (await room(ANA, { name: 'Daily <b>"x"</b>' })).id, true);
    const html = await runCall(env.mem.platform, null, () => renderMeetLink(m.code));
    assert.match(html, /<meta property="og:title" content="Daily &lt;b&gt;&quot;x&quot;&lt;\/b&gt; · Acme">/);
    assert.match(html, /og:image" content="https:\/\/zunogrid\.test\/og\/reuniao\.png"/);
    assert.match(html, new RegExp(`location\\.replace\\("/#/r/${m.code}"\\)`));
    assert.ok(!html.includes('<b>'), 'nada de HTML do nome');
    const generic = await runCall(env.mem.platform, null, () => renderMeetLink('naoexiste'));
    assert.match(generic, /og:title" content="Reunião no Zunogrid"/);
    const weird = await runCall(env.mem.platform, null, () => renderMeetLink('"><script>'));
    assert.ok(!weird.includes('<script>alert') && weird.includes('location.replace("/#/r/")'));
  });
});

describe('reuniões: token do LiveKit', () => {
  test('JWT HS256 com a sala, sem permissão de trocar o próprio nome/metadados', async () => {
    const { createHmac } = await import('node:crypto');
    const server = liveKitServer(() => ({ url: 'wss://lk.test', apiKey: 'key1', apiSecret: 'segredo' }));
    const jwt = await server.token({ room: 'zg_x', identity: 'm1', name: 'Ana', metadata: '{"guest":false,"host":true}', ttlSeconds: 60 });
    const [h, b, sig] = jwt.split('.');
    assert.equal(createHmac('sha256', 'segredo').update(`${h}.${b}`).digest('base64url'), sig);
    const claims = JSON.parse(Buffer.from(b, 'base64url').toString());
    assert.equal(claims.iss, 'key1');
    assert.equal(claims.sub, 'm1');
    assert.ok(claims.exp - claims.nbf <= 70);
    assert.equal(claims.video.room, 'zg_x');
    assert.equal(claims.video.roomJoin, true);
    assert.ok(!claims.video.canUpdateOwnMetadata && !claims.video.roomAdmin, 'sem trocar metadados nem administrar a sala');
  });

  test('LiveKit: o início da sala vem da resposta do CreateRoom (ms, segundos ou ausente)', async () => {
    const server = liveKitServer(() => ({ url: 'wss://lk.test', apiKey: 'key1', apiSecret: 'segredo' }));
    const real = globalThis.fetch;
    const answer = (body) => {
      globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 });
    };
    try {
      answer({ name: 'zg_x', creation_time: '1764400000', creation_time_ms: '1764400000123' });
      assert.deepEqual(await server.ensureRoom('zg_x', 16), { startedAt: 1764400000123 });
      answer({ name: 'zg_x', creation_time: '1764400000' });
      assert.deepEqual(await server.ensureRoom('zg_x', 16), { startedAt: 1764400000000 });
      answer({ name: 'zg_x' });
      assert.deepEqual(await server.ensureRoom('zg_x', 16), { startedAt: null });
    } finally {
      globalThis.fetch = real;
    }
  });
});
