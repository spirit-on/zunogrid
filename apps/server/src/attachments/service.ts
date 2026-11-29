import {
  attachmentExtension,
  isAllowedAttachment,
  formatBytes,
  type AttachmentDownload,
  type AttachmentInfo,
  type AttachmentOwner,
  type AttachmentUpload,
  type AppRole,
  type AuthSession,
} from '@smarthub/shared';
import { addHistory, requireDeal } from '../crm/service';
import { requireDocItem } from '../docs/service';
import { attachmentsTable, forms, userNames, type AttachmentRow } from '../db';
import { requireAppRole, requireOrgAccess } from '../orgs/access';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { readFile, saveFile, trashFile } from '../storage/files';
import { toAttachmentInfo } from './store';

interface OwnerAccess {
  orgId: string;
  /** Papel no app do registro dono. */
  appRole: AppRole;
  /** Exclui anexo de qualquer pessoa (Administrador do app; os formulários não deixam ninguém excluir solto). */
  canDeleteAny: boolean;
  /** Registra no histórico do registro dono (se ele tiver histórico). */
  log(text: string): Promise<void>;
}

/**
 * Quem pode mexer nos anexos de cada tipo de registro: quem enxerga o registro. Para um app novo ter anexos,
 * acrescente o dono em AttachmentOwner (packages/shared) e aqui.
 */
const OWNERS: Record<AttachmentOwner, (session: AuthSession, recordId: string) => Promise<OwnerAccess>> = {
  async formularios(session, recordId) {
    // Arquivos enviados pelo link aberto: quem vê o formulário vê as respostas. Só se apagam com a resposta.
    const form = await forms.byId(recordId);
    if (!form) throw new PublicError('Formulário não encontrado.');
    const access = await requireOrgAccess(session, form.data.org_id);
    // Ninguém exclui um arquivo solto: ele sai junto com a resposta (deleteFormResponse) ou com o formulário.
    return { orgId: form.data.org_id, appRole: access.appRoles.formularios, canDeleteAny: false, log: async () => undefined };
  },
  async documentos(session, recordId) {
    // Imagens das páginas: quem vê a página vê as imagens (privada: só quem criou). Saem com a página ou com o app.
    const { row, who } = await requireDocItem(session, recordId);
    return { orgId: row.data.org_id, appRole: who.appRole, canDeleteAny: who.appRole === 'ADMIN', log: async () => undefined };
  },
  async crm(session, recordId) {
    const { row, access } = await requireDeal(session, recordId);
    return {
      orgId: row.data.org_id,
      appRole: access.appRole,
      canDeleteAny: access.appRole === 'ADMIN',
      log: async (text) => {
        await addHistory(row.data.org_id, recordId, 'ATTACHMENT', text, session.user.email);
      },
    };
  },
};

const NOT_FOUND = 'Anexo não encontrado.';

export async function uploadAttachment(session: AuthSession, input: AttachmentUpload): Promise<AttachmentInfo> {
  const owner = await OWNERS[input.owner](session, input.recordId);
  requireAppRole(owner, 'EDITOR');
  const row = await storeAttachment(owner.orgId, input, session.user.email);
  await owner.log(`Anexou ${input.name} (${formatBytes(Number(row.data.tamanho))}).`);
  return toAttachmentInfo(row, await userNames());
}

/**
 * Grava o arquivo no Cloud Storage e o registro na aba `anexos`, sem checar acesso: quem chama já checou (sessão ou token
 * de formulário público). `uploadedBy`: e-mail, ou um rótulo como "Cliente (formulário)".
 */
export async function storeAttachment(orgId: string, input: AttachmentUpload, uploadedBy: string): Promise<AttachmentRow> {
  const ext = attachmentExtension(input.name);
  if (!isAllowedAttachment(input.name)) throw new PublicError(`Tipo de arquivo não aceito${ext ? ` (.${ext})` : ''}.`);
  const file = await saveFile([orgId, input.owner, input.recordId], input.name, input.mimeType, input.data);
  return withScriptLock(async () => {
    const id = uuid();
    await attachmentsTable.insert({
      id,
      org_id: orgId,
      dono: input.owner,
      registro_id: input.recordId,
      nome: input.name,
      tipo_mime: input.mimeType,
      tamanho: String(file.size),
      arquivo: file.id,
      enviado_por: uploadedBy,
      enviado_em: new Date().toISOString(),
    });
    return (await attachmentsTable.byId(id))!;
  });
}

/** Acha o anexo e confere o acesso ao registro dono ("não é seu" = "não existe"). */
async function requireAttachment(session: AuthSession, id: string): Promise<{ row: AttachmentRow; owner: OwnerAccess }> {
  const row = await attachmentsTable.byId(id);
  const resolve = row && OWNERS[row.data.dono as AttachmentOwner];
  if (!row || !resolve) throw new PublicError(NOT_FOUND);
  try {
    return { row, owner: await resolve(session, row.data.registro_id) };
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(NOT_FOUND);
    throw error;
  }
}

export async function downloadAttachment(session: AuthSession, id: string): Promise<AttachmentDownload> {
  const { row } = await requireAttachment(session, id);
  try {
    const file = await readFile(row.data.arquivo);
    return { name: row.data.nome, mimeType: row.data.tipo_mime || 'application/octet-stream', data: file.data };
  } catch (error) {
    console.error('[downloadAttachment]', error);
    throw new PublicError('O arquivo não foi encontrado no armazenamento.');
  }
}

export async function deleteAttachment(session: AuthSession, id: string): Promise<void> {
  const { row, owner } = await requireAttachment(session, id);
  requireAppRole(owner, 'EDITOR');
  if (row.data.enviado_por.toLowerCase() !== session.user.email && !owner.canDeleteAny) {
    throw new PublicError('Só quem enviou o arquivo (ou administradores deste app) pode excluí-lo.');
  }
  await withScriptLock(async () => {
    const again = await attachmentsTable.byId(id);
    if (!again) return;
    await trashFile(again.data.arquivo);
    await attachmentsTable.remove([again]);
    await owner.log(`Excluiu o anexo ${again.data.nome}.`);
  });
}
