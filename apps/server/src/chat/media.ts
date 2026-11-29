import {
  ATTACHMENT_EXTENSIONS,
  CHAT_LIMITS,
  CHAT_MEDIA_EXTENSIONS,
  CHAT_WAVEFORM,
  attachmentExtension,
  chatKindOf,
  type AuthSession,
  type ChatAttachment,
  type ChatSendAttachment,
  type ChatUploadRequest,
  type ChatUploadTicket,
} from '@smarthub/shared';
import { chatMessages, chatUploads, type ChatConversationRow } from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { platform } from '../platform/context';
import { trashFile } from '../storage/files';
import { NOT_FOUND, requireConversation, requireJoined, type ChatAccess } from './service';

/**
 * Mídias do Conversas: o navegador envia e lê direto do Storage por links assinados de uso curto. O servidor emite o
 * link de envio (preso ao tipo e ao caminho), confere o arquivo de verdade ao mandar a mensagem e emite o link de
 * leitura só para quem enxerga a conversa. O bucket continua fechado (regras do Storage negam tudo).
 */

const UPLOAD_LINK_MS = 15 * 60_000;
/** Prazo para usar o envio numa mensagem (o vídeo pode demorar a subir depois que o envio começa). */
const UPLOAD_VALID_MS = 60 * 60_000;
const READ_LINK_MS = 6 * 60 * 60_000;
const ALLOWED = new Set<string>([...ATTACHMENT_EXTENSIONS, ...CHAT_MEDIA_EXTENSIONS]);
const MIME = /^[\w.+-]+\/[\w.+-]+$/;

/** Anexo como fica gravado (com o caminho no Storage, que não vai para a tela). */
export interface StoredAttachment extends ChatAttachment {
  path: string;
}

export function attachmentsOf(value: string): StoredAttachment[] {
  try {
    const list = JSON.parse(value || '[]') as unknown;
    return Array.isArray(list) ? (list as StoredAttachment[]) : [];
  } catch {
    return [];
  }
}

export const publicAttachment = ({ path: _path, ...rest }: StoredAttachment): ChatAttachment => rest;

export async function startChatUpload(session: AuthSession, conversationId: string, request: ChatUploadRequest): Promise<ChatUploadTicket> {
  const ctx = await requireConversation(session, conversationId);
  requireJoined(ctx);
  if (ctx.row.data.arquivada === 'SIM') throw new PublicError('Canal arquivado.');
  return issueUpload(ctx.row.data.org_id, conversationId, ctx.who.email, request, ALLOWED);
}

/**
 * Emite o link de envio (preso ao tipo e ao caminho `anexos/<org>/conversas/<escopo>/…`) e guarda o envio por 1 h.
 * `scope` = id da conversa, ou `feed` para os posts do Feed.
 */
export async function issueUpload(orgId: string, scope: string, email: string, request: ChatUploadRequest, allowed: Set<string>): Promise<ChatUploadTicket> {
  const name = String(request.name ?? '').trim().slice(0, 150);
  const ext = attachmentExtension(name);
  if (!name || !allowed.has(ext)) throw new PublicError(`Tipo de arquivo não aceito${ext ? ` (.${ext})` : ''}.`);
  const size = Number(request.size);
  if (!Number.isInteger(size) || size <= 0) throw new PublicError('Arquivo vazio.');
  if (size > CHAT_LIMITS.file) throw new PublicError('Arquivos de até 100 MB.');
  const contentType = MIME.test(String(request.mimeType ?? '')) && request.mimeType.length <= 100 ? request.mimeType.toLowerCase() : 'application/octet-stream';
  const safe = name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  const path = ['anexos', orgId, 'conversas', scope, `${uuid()}-${safe}`].join('/');
  const id = uuid();
  await chatUploads.insert({
    id,
    org_id: orgId,
    conversa_id: scope,
    autor: email,
    arquivo: path,
    nome: name,
    tipo_mime: contentType,
    tamanho: String(size),
    vence_em: new Date(Date.now() + UPLOAD_VALID_MS).toISOString(),
  });
  return { uploadId: id, url: await platform().files.signUpload(path, contentType, UPLOAD_LINK_MS), contentType };
}

const dimension = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100_000 ? Math.round(value) : undefined);
const seconds = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 100_000 ? Math.round(value * 10) / 10 : undefined);

/**
 * Transforma os envios em anexos da mensagem: só envios da própria pessoa, desta conversa, no prazo, com o arquivo no
 * Storage, do tipo e no tamanho declarados. Usado = apagado (não serve para outra mensagem).
 */
export async function consumeUploads(row: ChatConversationRow, who: ChatAccess, items: ChatSendAttachment[]): Promise<StoredAttachment[]> {
  return consumeUploadsFor(row.data.org_id, row.data.id, who.email, items);
}

/** Igual a `consumeUploads`, para qualquer escopo (conversa ou `feed`) da org. */
export async function consumeUploadsFor(orgId: string, scope: string, email: string, items: ChatSendAttachment[]): Promise<StoredAttachment[]> {
  const out: StoredAttachment[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.uploadId)) throw new PublicError('Envio não encontrado.');
    seen.add(item.uploadId);
    const upload = await chatUploads.byId(item.uploadId);
    if (!upload || upload.data.autor !== email || upload.data.org_id !== orgId || upload.data.conversa_id !== scope || Date.parse(upload.data.vence_em) < Date.now()) {
      throw new PublicError('Envio não encontrado.');
    }
    const stat = await platform().files.stat(upload.data.arquivo);
    if (!stat) throw new PublicError(`O arquivo ${upload.data.nome} ainda não chegou. Tente de novo.`);
    if (stat.size > Number(upload.data.tamanho) || stat.size > CHAT_LIMITS.file || stat.contentType !== upload.data.tipo_mime) {
      await trashFile(upload.data.arquivo);
      await chatUploads.remove([upload]);
      throw new PublicError(`O arquivo ${upload.data.nome} é maior que o informado ou mudou de tipo. Envie de novo.`);
    }
    const kind = chatKindOf(upload.data.tipo_mime);
    const attachment: StoredAttachment = { kind, name: upload.data.nome, mimeType: upload.data.tipo_mime, size: stat.size, path: upload.data.arquivo };
    if (kind === 'image' || kind === 'video') {
      const width = dimension(item.width);
      const height = dimension(item.height);
      if (width && height) Object.assign(attachment, { width, height });
    }
    if (kind === 'audio' || kind === 'video') {
      const duration = seconds(item.duration);
      if (duration) attachment.duration = duration;
    }
    if (kind === 'audio' && typeof item.waveform === 'string' && CHAT_WAVEFORM.test(item.waveform)) attachment.waveform = item.waveform;
    if (kind === 'audio' && typeof item.transcript === 'string') {
      const said = item.transcript.replace(/\s+/g, ' ').trim().slice(0, CHAT_LIMITS.transcript);
      if (said) attachment.transcript = said;
    }
    out.push(attachment);
  }
  for (const item of items) {
    const upload = await chatUploads.byId(item.uploadId);
    if (upload) await chatUploads.remove([upload]);
  }
  return out;
}

export async function getChatMediaUrl(session: AuthSession, conversationId: string, seq: number, index: number): Promise<string> {
  const ctx = await requireConversation(session, conversationId);
  const message = await chatMessages.byId(`${conversationId}_${String(seq).padStart(9, '0')}`);
  if (!message || message.data.tipo !== 'MSG' || message.data.apagada === 'SIM') throw new PublicError('Arquivo não encontrado.');
  const attachment = attachmentsOf(message.data.anexos)[index];
  if (!attachment) throw new PublicError('Arquivo não encontrado.');
  if (message.data.org_id !== ctx.row.data.org_id) throw new PublicError(NOT_FOUND);
  return platform().files.signRead(attachment.path, READ_LINK_MS, attachment.kind === 'file' ? attachment.name : null);
}

/** Apaga os arquivos de uma mensagem (ao apagá-la). */
export async function trashAttachments(list: StoredAttachment[]): Promise<void> {
  for (const a of list) await trashFile(a.path);
}
