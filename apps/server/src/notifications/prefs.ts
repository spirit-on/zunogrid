import { NOTIFY_KINDS, type NotificationPrefs, type NotifyKind } from '@smarthub/shared';
import { notificationPrefsTable } from '../db';

/** Preferências de notificação de cada pessoa (push por tipo; ausente = ligado). */

export async function prefsOf(email: string): Promise<NotificationPrefs> {
  const row = await notificationPrefsTable().byDocId(email.toLowerCase());
  let push: NotificationPrefs['push'] = {};
  try {
    push = JSON.parse(row?.data.push || '{}');
  } catch {
    push = {};
  }
  return { push, agendaEmail: row?.data.email_agenda !== 'NAO' };
}

/** Quer os convites da Agenda por e-mail (padrão: sim). */
export async function wantsAgendaEmail(email: string): Promise<boolean> {
  return (await prefsOf(email)).agendaEmail !== false;
}

export async function wantsPush(email: string, kind: NotifyKind): Promise<boolean> {
  return (await prefsOf(email)).push[kind] !== false;
}

export async function savePrefs(email: string, prefs: NotificationPrefs): Promise<NotificationPrefs> {
  const push: NotificationPrefs['push'] = {};
  for (const k of NOTIFY_KINDS) if (prefs?.push?.[k.value] === false) push[k.value] = false;
  const table = notificationPrefsTable();
  const key = email.toLowerCase();
  const row = await table.byDocId(key);
  const agendaEmail = prefs?.agendaEmail !== false;
  const data = { email: key, push: JSON.stringify(push), email_agenda: agendaEmail ? '' : 'NAO', atualizado_em: new Date().toISOString() };
  if (row) await table.update(row, data);
  else await table.insert(data);
  return { push, agendaEmail };
}
