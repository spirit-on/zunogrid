/**
 * Anexos: arquivos no Cloud Storage (anexos/<org>/<app>/<registro>/...), com o registro na coleção `anexos`.
 * O download passa pelo servidor (sem link público).
 */

/** De qual app/registro é o anexo. Novos donos de anexo entram aqui (e no servidor, em attachments/owners). */
/** Registro dono: oportunidade do CRM, ou formulário (arquivos do link aberto). */
export type AttachmentOwner = 'crm' | 'formularios' | 'documentos' | 'projetos' | 'rh';

export interface AttachmentInfo {
  id: string;
  name: string;
  mimeType: string;
  /** Bytes. */
  size: number;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface AttachmentUpload {
  owner: AttachmentOwner;
  recordId: string;
  name: string;
  mimeType: string;
  /** Conteúdo em base64 (sem o prefixo data:). */
  data: string;
}

export interface AttachmentDownload {
  name: string;
  mimeType: string;
  data: string;
}

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
/** Tamanho máximo do base64 de um arquivo de 10 MB. */
export const ATTACHMENT_MAX_BASE64 = Math.ceil(ATTACHMENT_MAX_BYTES / 3) * 4;

/** Extensões aceitas (o tipo informado pelo navegador nem sempre é confiável; a extensão decide). */
export const ATTACHMENT_EXTENSIONS = [
  'pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'heic',
  'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'odt', 'ods', 'odp',
  'txt', 'md', 'rtf', 'zip', 'mp3', 'm4a', 'ogg', 'opus',
] as const;

export function attachmentExtension(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return match ? match[1]!.toLowerCase() : '';
}

export const isAllowedAttachment = (name: string) =>
  (ATTACHMENT_EXTENSIONS as readonly string[]).includes(attachmentExtension(name));

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}
