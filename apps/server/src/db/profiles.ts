import { defineTable, type TableRow } from './table';

/**
 * Perfil público (id do documento = e-mail em minúsculas). O nome público é o `nome` de `usuarios`.
 * - `perfis`: `pronome`, `bio`, `foto` (data URL pequena).
 * - `perfis_pronuncia`: `audio` (data URL), à parte para a lista de fotos não ler o áudio.
 */
const PROFILE_COLUMNS = ['email', 'pronome', 'bio', 'foto', 'tem_pronuncia', 'atualizado_em'] as const;
const PRONUNCIATION_COLUMNS = ['email', 'audio', 'atualizado_em'] as const;
export type ProfileRow = TableRow<(typeof PROFILE_COLUMNS)[number]>;

const profilesTable = defineTable('perfis', PROFILE_COLUMNS, (d) => d.email.toLowerCase());
const pronunciationTable = defineTable('perfis_pronuncia', PRONUNCIATION_COLUMNS, (d) => d.email.toLowerCase());

export async function findProfile(email: string): Promise<ProfileRow | null> {
  return email ? profilesTable().byDocId(email.toLowerCase()) : null;
}

export async function saveProfileRow(email: string, patch: Partial<Record<(typeof PROFILE_COLUMNS)[number], string>>): Promise<ProfileRow> {
  const key = email.toLowerCase();
  const row = await findProfile(key);
  const data = { ...patch, atualizado_em: new Date().toISOString() };
  if (row) {
    await profilesTable().update(row, data);
    return (await findProfile(key))!;
  }
  return profilesTable().insert({ email: key, ...data });
}

export async function findPronunciation(email: string): Promise<string | null> {
  const row = email ? await pronunciationTable().byDocId(email.toLowerCase()) : null;
  return row?.data.audio || null;
}

export async function savePronunciation(email: string, audio: string | null): Promise<void> {
  const key = email.toLowerCase();
  const row = await pronunciationTable().byDocId(key);
  if (!audio) {
    if (row) await pronunciationTable().deleteRows([row]);
    return;
  }
  if (row) await pronunciationTable().update(row, { audio, atualizado_em: new Date().toISOString() });
  else await pronunciationTable().insert({ email: key, audio, atualizado_em: new Date().toISOString() });
}
