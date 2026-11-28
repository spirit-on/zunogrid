import type { AttachmentInfo } from '@smarthub/shared';
import { attachmentsTable, userNames, type AttachmentRow } from '../db';
import { trashFile } from '../storage/files';

/** Registro → informação para o front. */
export function toAttachmentInfo(row: AttachmentRow, nameMap: Map<string, string>): AttachmentInfo {
  const email = row.data.enviado_por.toLowerCase();
  return {
    id: row.data.id,
    name: row.data.nome,
    mimeType: row.data.tipo_mime,
    size: Number(row.data.tamanho) || 0,
    uploadedBy: email,
    // Sem "@": rótulo (ex.: "Cliente (formulário)"), mostrado como está.
    uploadedByName: email.includes('@') ? nameMap.get(email) || email.split('@')[0] || '' : row.data.enviado_por,
    uploadedAt: row.data.enviado_em,
  };
}

const rowsOf = (orgId: string, owner: string, recordId: string) => attachmentsTable.list(orgId, (a) => a.dono === owner && a.registro_id === recordId);

/** Anexos de um registro, do mais novo para o mais antigo. */
export async function listAttachmentInfos(orgId: string, owner: string, recordId: string): Promise<AttachmentInfo[]> {
  const names = await userNames();
  return (await rowsOf(orgId, owner, recordId)).map((row) => toAttachmentInfo(row, names)).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

/** Apaga anexos específicos (arquivos + registros). */
export async function removeAttachmentRows(rows: AttachmentRow[]): Promise<void> {
  for (const row of rows) await trashFile(row.data.arquivo);
  await attachmentsTable.remove(rows);
}

/** Quando o registro é excluído: arquivos e registros apagados. */
export async function removeAllAttachments(orgId: string, owner: string, recordId: string): Promise<void> {
  await removeAttachmentRows(await rowsOf(orgId, owner, recordId));
}
