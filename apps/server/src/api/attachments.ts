import { ATTACHMENT_MAX_BASE64, ATTACHMENT_MAX_BYTES, formatBytes, type AttachmentUpload, type ServerImpl } from '@smarthub/shared';
import * as attachments from '../attachments/service';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const OWNERS = ['crm', 'documentos', 'projetos', 'rh'] as const;

function parseUpload(value: unknown): AttachmentUpload {
  const data = requireObject(value);
  if (!OWNERS.includes(data.owner as (typeof OWNERS)[number])) throw new PublicError('Requisição inválida.');
  return {
    owner: data.owner as AttachmentUpload['owner'],
    recordId: requireString(data.recordId, 'Registro não encontrado.', 100),
    ...parseFile(data),
  };
}

/** Nome, tipo e conteúdo (base64) de um arquivo enviado; confere tamanho e formato. */
export function parseFile(data: Record<string, unknown>): Pick<AttachmentUpload, 'name' | 'mimeType' | 'data'> {
  const name = typeof data.name === 'string' ? data.name.replace(/[\\/\u0000-\u001f]/g, '_').trim() : '';
  if (!name || name.length > 150) throw new PublicError('Nome de arquivo inválido (até 150 caracteres).');
  const mimeType = typeof data.mimeType === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(data.mimeType) ? data.mimeType : 'application/octet-stream';
  if (typeof data.data !== 'string' || !data.data) throw new PublicError('Arquivo vazio.');
  if (data.data.length > ATTACHMENT_MAX_BASE64) throw new PublicError(`O arquivo passa de ${formatBytes(ATTACHMENT_MAX_BYTES)}.`);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data.data)) throw new PublicError('Arquivo corrompido. Tente de novo.');
  return { name, mimeType, data: data.data };
}

const id = (value: unknown) => requireString(value, 'Anexo não encontrado.', 100);

type AttachmentsApi = Pick<ServerImpl, 'uploadAttachment' | 'downloadAttachment' | 'deleteAttachment'>;

export const attachmentsApi: AttachmentsApi = {
  uploadAttachment: expose('uploadAttachment', async (token, input) => {
    const session = await requireSession(token);
    return attachments.uploadAttachment(session, parseUpload(input));
  }),
  downloadAttachment: expose('downloadAttachment', async (token, attachmentId) => attachments.downloadAttachment((await requireSession(token)), id(attachmentId))),
  deleteAttachment: expose('deleteAttachment', async (token, attachmentId) => attachments.deleteAttachment((await requireSession(token)), id(attachmentId))),
};
