import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loggedIn, withApps } from './helpers.mjs';

const OWNER = 'dona@exemplo.com';
const ANA = 'ana@exemplo.com';
const BIA = 'bia@exemplo.com';
const LEITOR = 'leitor@exemplo.com';
const EXTERNO = 'cliente@empresa.com';
const D = (h, day = '2027-03-10') => `${day}T${String(h).padStart(2, '0')}:00:00.000Z`;

async function setup() {
  const ctx = await loggedIn([
    { email: OWNER, nome: 'Dona', papel: 'OWNER' },
    { email: ANA, nome: 'Ana' },
    { email: BIA, nome: 'Bia' },
    { email: LEITOR, nome: 'Leitor' },
  ]);
  const { env, tokens } = ctx;
  const org = await withApps(env, tokens[OWNER], await env.gs.createOrganization(tokens[OWNER], { name: 'Acme', key: 'ACME', logo: null }));
  for (const email of [ANA, BIA]) await env.gs.setOrgMember(tokens[OWNER], org.id, { email, role: 'EDITOR', apps: {}, profileId: null });
  await env.gs.setOrgMember(tokens[OWNER], org.id, { email: LEITOR, role: 'VIEWER', apps: {}, profileId: null });
  const t = (e) => tokens[e];
  const base = { id: null, title: 'Planejamento', description: 'Pauta', location: 'Sala 1', start: D(13), end: D(14), allDay: false, attendees: [], private: false, reminderMinutes: 10, withMeeting: false };
  return { ...ctx, org, t, base };
}

describe('agenda', () => {
  test('convite com obrigatório/opcional e externo; conflito; respostas; sugestão; .ics por e-mail', async () => {
    const { env, org, t, base } = await setup();
    await assert.rejects(() => env.gs.saveAgendaEvent(t(LEITOR), org.id, base), /permissão/);
    await assert.rejects(() => env.gs.saveAgendaEvent(t(ANA), org.id, { ...base, end: D(12) }), /termina antes/);

    const ev = await env.gs.saveAgendaEvent(t(ANA), org.id, { ...base, attendees: [{ email: BIA, required: true }, { email: EXTERNO, required: false }, { email: ANA, required: true }] });
    assert.deepEqual(ev.attendees.map((a) => [a.email, a.external, a.required, a.response]), [[BIA, false, true, 'PENDING'], [EXTERNO, true, false, 'PENDING']], 'quem organiza não entra como convidado');
    assert.match((await env.gs.getNotifications(t(BIA), null)).items[0].title, /Ana convidou você: Planejamento/);
    const mail = env.state.outbox.find((m) => m.to === EXTERNO);
    assert.ok(mail, 'externo recebe e-mail');
    const ics = Buffer.from(mail.attachments[0].content, 'base64').toString();
    assert.match(ics, /METHOD:REQUEST/);
    assert.match(ics, /ATTENDEE;CN=cliente@empresa.com;ROLE=OPT-PARTICIPANT/);
    const internal = env.state.outbox.find((m) => m.to === BIA && /^Convite/.test(m.subject));
    assert.ok(internal, 'quem é da org também recebe o e-mail (padrão ligado)');
    assert.match(Buffer.from(internal.attachments[0].content, 'base64').toString(), /URL:.*agenda\?evento=/);

    // Desligou o e-mail da Agenda: só a central e o push.
    await env.gs.setNotificationPrefs(t(BIA), { push: {}, agendaEmail: false });
    assert.equal((await env.gs.getNotifications(t(BIA), null)).prefs.agendaEmail, false);

    // Conflito: a Bia já tem esse horário.
    const conflicts = await env.gs.checkAgendaConflicts(t(BIA), org.id, { ...base, start: D(13, '2027-03-10').replace('13:00', '13:30'), end: D(15) });
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].title, 'Planejamento');

    // A Bia vê na agenda dela; responde; sugere outro horário.
    assert.equal((await env.gs.getAgenda(t(BIA), org.id, '2027-03', '2027-03', null)).events[0].myResponse, 'PENDING');
    assert.equal((await env.gs.respondAgendaEvent(t(BIA), ev.id, 'ACCEPTED', '')).myResponse, 'ACCEPTED');
    const proposed = await env.gs.proposeAgendaTime(t(BIA), ev.id, D(15), D(16), 'Pode ser mais tarde?');
    assert.deepEqual(proposed.attendees.find((a) => a.email === BIA).proposal, { start: D(15), end: D(16) });
    assert.match((await env.gs.getNotifications(t(ANA), null)).items[0].title, /sugeriu outro horário/);
    await assert.rejects(() => env.gs.respondAgendaEvent(t(LEITOR), ev.id, 'ACCEPTED', ''), /não foi convidado/);

    // A organizadora aplica o horário: respostas voltam a "sem resposta".
    const moved = await env.gs.saveAgendaEvent(t(ANA), org.id, { ...base, id: ev.id, start: D(15), end: D(16), attendees: ev.attendees.map((a) => ({ email: a.email, required: a.required })) });
    assert.equal(moved.attendees.find((a) => a.email === BIA).response, 'PENDING');
    assert.equal(moved.sequence, 1);
    await assert.rejects(() => env.gs.saveAgendaEvent(t(BIA), org.id, { ...base, id: ev.id }), /Só quem organizou/);

    await env.gs.cancelAgendaEvent(t(ANA), ev.id);
    assert.match((await env.gs.getNotifications(t(BIA), null)).items[0].title, /Cancelado/);
    assert.ok(env.state.outbox.some((m) => m.to === EXTERNO && /Cancelado/.test(m.subject)));
    assert.ok(!env.state.outbox.some((m) => m.to === BIA && /Cancelado/.test(m.subject)), 'quem desligou não recebe');
  });

  test('evento privado: os outros veem "Ocupado"; lembrete sai na hora certa', async () => {
    const { env, org, t, base } = await setup();
    const soon = new Date(Date.now() + 15 * 60_000);
    soon.setUTCSeconds(0, 0);
    const ev = await env.gs.saveAgendaEvent(t(ANA), org.id, { ...base, private: true, start: soon.toISOString(), end: new Date(soon.getTime() + 3600_000).toISOString(), reminderMinutes: 10 });
    const month = soon.toISOString().slice(0, 7);
    const seen = (await env.gs.getAgenda(t(BIA), org.id, month, month, ANA)).events[0];
    assert.equal(seen.title, 'Ocupado');
    assert.equal(seen.busyOnly, true);
    assert.equal((await env.gs.getAgenda(t(ANA), org.id, month, month, null)).events[0].title, 'Planejamento');

    env.state.clockOffset = 6 * 60_000;
    const { runChatTasks, runCall } = await import('../.test-build/server.mjs');
    await runCall(env.mem.platform, null, () => runChatTasks());
    const items = (await env.gs.getNotifications(t(ANA), null)).items;
    assert.ok(items.some((n) => n.kind === 'agenda' && /Planejamento/.test(n.title)), 'lembrete chegou');
    void ev;
  });
});
