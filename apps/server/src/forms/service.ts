import {
  DEFAULT_FORM_TEMPLATES,
  DEFAULT_FORM_THEME,
  isGridField,
  FORM_LIMITS,
  formatBytes,
  formatDocument,
  isValidCnpj,
  isValidCpf,
  onlyDigits,
  type AuthSession,
  type Deal,
  type DealFormLink,
  type DealFormStatus,
  type FormAnswer,
  type FormAnswerFile,
  type FormField,
  type FormResponse,
  type FormTemplate,
  type FormTemplateInput,
  type FormTheme,
  type PublicForm,
  type PublicFormAnswers,
  type PublicFormFile,
  type PublicFormUpload,
} from '@smarthub/shared';
import { notify } from '../notifications/service';
import { storeAttachment } from '../attachments/service';
import { removeAllAttachments, removeAttachmentRows } from '../attachments/store';
import { addHistory, getDeal, requireDeal } from '../crm/service';
import {
  attachmentsTable,
  crmDeals,
  findOrgById,
  formLinks,
  formResponses,
  forms,
  type FormLinkRow,
  type FormResponseRow,
  type FormRow,
  userNames,
} from '../db';
import { cacheIncrement } from '../lib/cache';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { setLockScope } from '../platform/context';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/** Dono dos anexos enviados pelo link aberto (registro = id do formulário). */
export const FORMS_OWNER = 'formularios';
/** Autor dos eventos e anexos que vêm do formulário público. */
const CLIENT = 'Cliente (formulário)';
const now = () => new Date().toISOString();
const newToken = () => (uuid() + uuid()).replace(/-/g, ''); // 64 hex, 2×122 bits aleatórios
const STATUS_TO_SHEET: Record<Exclude<DealFormStatus, 'EXPIRED'>, string> = { OPEN: 'ABERTO', ANSWERED: 'RESPONDIDO', CANCELED: 'CANCELADO' };

function parseJson<T>(json: string, fallback: T): T {
  try {
    return json ? (JSON.parse(json) as T) : fallback;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------ Formulários */

const NOT_FOUND_FORM = 'Formulário não encontrado.';
const publicUrl = (token: string) => `${appUrl()}/#/formulario/${token}`;
const nameOf = (names: Map<string, string>, email: string) => names.get(email.toLowerCase()) || email.split('@')[0] || '';

function toForm(row: FormRow, access: FormsAccess, names: Map<string, string>, counts: Map<string, number>): FormTemplate {
  const d = row.data;
  return {
    id: d.id,
    organizationId: d.org_id,
    name: d.nome,
    description: d.descricao,
    fields: parseJson<FormField[]>(d.campos, []),
    theme: themeOf(d.tema),
    cover: d.capa || null,
    acceptingResponses: d.aceita_respostas === 'SIM',
    publicUrl: publicUrl(d.token),
    responseCount: counts.get(d.id) ?? 0,
    createdBy: d.criado_por,
    createdByName: d.criado_por ? nameOf(names, d.criado_por) : 'Zunogrid',
    canDelete: access.appRole === 'ADMIN' || (access.appRole === 'EDITOR' && d.criado_por.toLowerCase() === access.email),
    updatedAt: d.atualizado_em,
    updatedByName: d.atualizado_por ? nameOf(names, d.atualizado_por) : '',
  };
}

const themeOf = (json: string): FormTheme => ({ ...DEFAULT_FORM_THEME, ...parseJson<Partial<FormTheme>>(json, {}) });

/** Respostas por formulário: uma contagem no Firestore por formulário, em paralelo (não lê as respostas). */
async function responseCounts(orgId: string, formIds: string[]): Promise<Map<string, number>> {
  const counts = await Promise.all(formIds.map((id) => formResponses.countWhere(orgId, { formulario_id: id })));
  return new Map(formIds.map((id, i) => [id, counts[i]!] as const));
}

const formRows = async (orgId: string) => (await forms.list(orgId)).sort((a, b) => a.data.nome.localeCompare(b.data.nome, 'pt-BR'));

const APP = 'formularios' as const;
type FormsAccess = AppAccess & { email: string };

/** Acesso ao app Formulários (instalado) com o e-mail de quem está usando (para "quem criou"). O CRM também passa por aqui. */
async function orgAccess(session: AuthSession, orgId: string): Promise<FormsAccess> {
  return { ...(await requireOrgApp(session, orgId, APP)), email: session.user.email.toLowerCase() };
}

/** Acha o formulário e confere o acesso ("não é seu" = "não existe"). */
async function requireForm(session: AuthSession, id: string): Promise<{ row: FormRow; access: FormsAccess }> {
  const row = await forms.byId(id);
  if (!row) throw new PublicError(NOT_FOUND_FORM);
  try {
    return { row, access: await orgAccess(session, row.data.org_id) };
  } catch (error) {
    if (error instanceof PublicError) throw new PublicError(NOT_FOUND_FORM);
    throw error;
  }
}

async function formFor(session: AuthSession, row: FormRow): Promise<FormTemplate> {
  const [access, names, counts] = await Promise.all([orgAccess(session, row.data.org_id), userNames(), responseCounts(row.data.org_id, [row.data.id])]);
  return toForm(row, access, names, counts);
}

export async function listFormTemplates(session: AuthSession, orgId: string): Promise<FormTemplate[]> {
  const access = await orgAccess(session, orgId);
  let rows = await formRows(orgId);
  if (!rows.length) {
    // Primeira vez: formulários padrão. Uma org que apagou todos ganha de novo (melhor que uma tela vazia).
    rows = await withScriptLock(async () => {
      if (!(await formRows(orgId)).length) {
        for (const template of DEFAULT_FORM_TEMPLATES) {
          await forms.insert({
            id: uuid(),
            org_id: orgId,
            nome: template.name,
            descricao: template.description,
            campos: JSON.stringify(template.fields),
            aceita_respostas: '',
            token: newToken(),
            criado_em: now(),
            criado_por: '',
            atualizado_em: now(),
            atualizado_por: '',
            tema: '',
            capa: '',
          });
        }
      }
      return await formRows(orgId);
    });
  }
  const [names, counts] = await Promise.all([userNames(), responseCounts(orgId, rows.map((r) => r.data.id))]);
  return rows.map((row) => toForm(row, access, names, counts));
}

export async function saveFormTemplate(session: AuthSession, orgId: string, id: string | null, input: FormTemplateInput): Promise<FormTemplate> {
  requireAppRole(await orgAccess(session, orgId), 'EDITOR');
  return withScriptLock(async () => {
    const clash = (await forms.list(orgId)).find((t) => t.data.id !== id && t.data.nome.toLowerCase() === input.name.toLowerCase());
    if (clash) throw new PublicError(`Já existe um formulário chamado "${clash.data.nome}".`);
    const columns = {
      nome: input.name,
      descricao: input.description,
      campos: JSON.stringify(input.fields),
      tema: JSON.stringify(input.theme),
      capa: input.cover ?? '',
      atualizado_em: now(),
      atualizado_por: session.user.email,
    };
    if (id) {
      const row = await forms.byId(id);
      if (!row || row.data.org_id !== orgId) throw new PublicError(NOT_FOUND_FORM);
      await forms.update(row, columns);
      return await formFor(session, row);
    }
    const newId = uuid();
    await forms.insert({ id: newId, org_id: orgId, aceita_respostas: '', token: newToken(), criado_em: now(), criado_por: session.user.email, ...columns });
    return await formFor(session, (await forms.byId(newId))!);
  });
}

export async function setFormAccepting(session: AuthSession, id: string, accepting: boolean): Promise<FormTemplate> {
  const { row, access } = await requireForm(session, id);
  requireAppRole(access, 'EDITOR');
  await withScriptLock(async () => await forms.update(row, { aceita_respostas: accepting ? 'SIM' : '' }));
  return await formFor(session, row);
}

export async function deleteFormTemplate(session: AuthSession, id: string): Promise<void> {
  const { row, access } = await requireForm(session, id);
  requireAppRole(access, 'EDITOR');
  if (access.appRole !== 'ADMIN' && row.data.criado_por.toLowerCase() !== access.email) {
    throw new PublicError('Só quem criou o formulário (ou administradores deste app) pode excluí-lo.');
  }
  const orgId = row.data.org_id;
  // Links individuais já enviados guardam a própria cópia do formulário e as respostas: continuam na oportunidade.
  await withScriptLock(async () => {
    const again = await forms.byId(id);
    if (!again) return;
    await formResponses.remove(await formResponses.listWhere(orgId, { formulario_id: id }));
    await removeAllAttachments(orgId, FORMS_OWNER, id);
    await forms.remove([again]);
  });
}

/* --------------------------------------------------------------- Respostas */

function toResponse(row: FormResponseRow, deals: Map<string, string>): FormResponse {
  const dealId = row.data.oportunidade_id;
  return {
    id: row.data.id,
    formId: row.data.formulario_id,
    submittedAt: row.data.enviado_em,
    deal: dealId ? { id: dealId, title: deals.get(dealId) ?? 'Oportunidade excluída' } : null,
    answers: parseJson<FormAnswer[]>(row.data.respostas, []),
  };
}

export async function listFormResponses(session: AuthSession, id: string): Promise<FormResponse[]> {
  const { row } = await requireForm(session, id);
  const orgId = row.data.org_id;
  const deals = new Map((await crmDeals.list(orgId)).map((d) => [d.data.id, d.data.titulo] as const));
  return (await formResponses.listWhere(orgId, { formulario_id: id }))
    .map((r) => toResponse(r, deals))
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

export async function deleteFormResponse(session: AuthSession, responseId: string): Promise<void> {
  const row = await formResponses.byId(responseId);
  if (!row) throw new PublicError('Resposta não encontrada.');
  const { access } = await requireForm(session, row.data.formulario_id);
  requireAppRole(access, 'ADMIN', 'Só administradores deste app podem excluir respostas.');
  await withScriptLock(async () => {
    const again = await formResponses.byId(responseId);
    if (!again) return;
    // Arquivos do link aberto saem junto; os do CRM são anexos da oportunidade e ficam lá.
    if (!again.data.link_id) {
      const ids = new Set(parseJson<FormAnswer[]>(again.data.respostas, []).flatMap((a) => (a.files ?? []).map((f) => f.id)));
      const files = await attachmentsTable.list(again.data.org_id, (a) => ids.has(a.id) && a.dono === FORMS_OWNER);
      if (files.length) (await removeAttachmentRows(files));
    }
    await formResponses.remove([again]);
  });
}

/* -------------------------------------------------- Links individuais (CRM) */

function statusOf(row: FormLinkRow): DealFormStatus {
  const status = row.data.status;
  if (status === 'RESPONDIDO') return 'ANSWERED';
  if (status === 'CANCELADO') return 'CANCELED';
  return row.data.expira_em && row.data.expira_em < now() ? 'EXPIRED' : 'OPEN';
}

function toLink(row: FormLinkRow, names: Map<string, string>): DealFormLink {
  const by = row.data.criado_por.toLowerCase();
  return {
    id: row.data.id,
    dealId: row.data.oportunidade_id,
    templateName: row.data.modelo_nome,
    url: publicUrl(row.data.token),
    status: statusOf(row),
    expiresAt: row.data.expira_em,
    createdAt: row.data.criado_em,
    createdByName: names.get(by) || by.split('@')[0] || '',
    answeredAt: row.data.respondido_em,
    answers: parseJson<FormAnswer[]>(row.data.respostas, []),
  };
}

/** Links da oportunidade, do mais novo para o mais antigo (usado por getDeal). */
export async function listDealForms(orgId: string, dealId: string, names: Map<string, string>): Promise<DealFormLink[]> {
  return (await formLinks.listWhere(orgId, { oportunidade_id: dealId }))
    .map((row) => toLink(row, names))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Ao excluir a oportunidade (dentro do lock). Os anexos enviados pelo link saem com os da oportunidade. */
export async function removeDealForms(orgId: string, dealId: string): Promise<void> {
  await formLinks.remove(await formLinks.listWhere(orgId, { oportunidade_id: dealId }));
}

export async function createDealFormLink(session: AuthSession, dealId: string, templateId: string, days: number): Promise<Deal> {
  const { row: deal } = await requireDeal(session, dealId, 'EDITOR');
  const orgId = deal.data.org_id;
  await orgAccess(session, orgId); // o modelo vem do app Formulários: precisa estar instalado
  const template = await forms.byId(templateId);
  if (!template || template.data.org_id !== orgId) throw new PublicError(NOT_FOUND_FORM);
  await withScriptLock(async () => {
    const at = new Date();
    const expires = new Date(at.getTime() + days * 86_400_000);
    await formLinks.insert({
      id: uuid(),
      org_id: orgId,
      formulario_id: template.data.id,
      oportunidade_id: dealId,
      modelo_nome: template.data.nome,
      modelo_descricao: template.data.descricao,
      campos: template.data.campos,
      token: newToken(),
      expira_em: expires.toISOString(),
      status: STATUS_TO_SHEET.OPEN,
      criado_em: at.toISOString(),
      criado_por: session.user.email,
      respondido_em: '',
      respostas: '',
      arquivos: '',
    });
    await addHistory(orgId, dealId, 'FORM', `Gerou o link do formulário ${template.data.nome} (vale ${days} dias).`, session.user.email);
  });
  return getDeal(session, dealId);
}

export async function cancelDealFormLink(session: AuthSession, linkId: string): Promise<Deal> {
  const link = await formLinks.byId(linkId);
  if (!link) throw new PublicError('Link não encontrado.');
  const { row: deal } = await requireDeal(session, link.data.oportunidade_id, 'EDITOR');
  await withScriptLock(async () => {
    const again = await formLinks.byId(linkId);
    if (!again || statusOf(again) !== 'OPEN') return;
    await formLinks.update(again, { status: STATUS_TO_SHEET.CANCELED });
    await addHistory(deal.data.org_id, deal.data.id, 'FORM', `Cancelou o link do formulário ${again.data.modelo_nome}.`, session.user.email);
  });
  return getDeal(session, deal.data.id);
}

/* ---------------------------------------------------------------- Público */

const NOT_FOUND = 'Formulário não encontrado. Confira o link com quem enviou.';

/** O token é de um link individual (CRM) ou do link aberto de um formulário. */
type Target = { kind: 'link'; row: FormLinkRow } | { kind: 'form'; row: FormRow };

async function findTarget(token: string): Promise<Target> {
  const link = await formLinks.findBy('token', token);
  const target: Target | null = link ? { kind: 'link', row: link } : await forms.findBy('token', token).then((form) => (form ? { kind: 'form', row: form } : null));
  if (!target) throw new PublicError(NOT_FOUND);
  setLockScope(target.row.data.org_id); // grava na org do formulário (trava da org; ver lib/lock)
  return target;
}

const fieldsOf = (target: Target) => parseJson<FormField[]>(target.row.data.campos, []);
const titleOf = (target: Target) => (target.kind === 'link' ? target.row.data.modelo_nome : target.row.data.nome);
const publicStatus = (target: Target): PublicForm['status'] =>
  target.kind === 'link' ? statusOf(target.row) : target.row.data.aceita_respostas === 'SIM' ? 'OPEN' : 'CLOSED';

function requireOpen(target: Target): void {
  const status = publicStatus(target);
  if (status === 'ANSWERED') throw new PublicError('Este formulário já foi respondido. Obrigado!');
  if (status === 'CANCELED') throw new PublicError('Este link foi cancelado. Peça um novo a quem enviou.');
  if (status === 'EXPIRED') throw new PublicError('Este link expirou. Peça um novo a quem enviou.');
  if (status === 'CLOSED') throw new PublicError('Este formulário não está mais aceitando respostas.');
}

/** Relê a linha (dentro do lock), para conferir o status de novo. */
async function reload(target: Target): Promise<Target> {
  const row = target.kind === 'link' ? await formLinks.byId(target.row.data.id) : await forms.byId(target.row.data.id);
  if (!row) throw new PublicError(NOT_FOUND);
  return { kind: target.kind, row } as Target;
}

export async function getPublicForm(token: string): Promise<PublicForm> {
  const target = await findTarget(token);
  const org = await findOrgById(target.row.data.org_id);
  if (!org) throw new PublicError(NOT_FOUND);
  const status = publicStatus(target);
  // Tema e capa vêm do formulário (o link individual copia só as perguntas; capa repetida pesaria na planilha).
  const form = target.kind === 'form' ? target.row : target.row.data.formulario_id ? await forms.byId(target.row.data.formulario_id) : null;
  return {
    theme: form ? themeOf(form.data.tema) : DEFAULT_FORM_THEME,
    cover: form?.data.capa || null,
    organizationName: org.data.nome,
    organizationLogo: org.data.logo || null,
    title: titleOf(target),
    description: target.kind === 'link' ? target.row.data.modelo_descricao : target.row.data.descricao,
    // Respondido, cancelado, expirado ou fechado: não manda os campos (nada para preencher).
    fields: status === 'OPEN' ? fieldsOf(target) : [],
    status,
    expiresAt: target.kind === 'link' ? target.row.data.expira_em : '',
    reusable: target.kind === 'form',
  };
}

/** Arquivo enviado e ainda não usado numa resposta. `fieldId` vazio: link aberto (vale para qualquer pergunta de arquivo). */
interface LinkFile {
  id: string;
  fieldId: string;
  name: string;
  size: number;
}

export async function uploadPublicFormFile(token: string, upload: PublicFormUpload): Promise<PublicFormFile> {
  const target = await findTarget(token);
  requireOpen(target);
  const field = fieldsOf(target).find((f) => f.id === upload.fieldId);
  if (!field || field.type !== 'file') throw new PublicError('Campo de arquivo não encontrado.');
  const orgId = target.row.data.org_id;
  const file = { name: upload.name, mimeType: upload.mimeType, data: upload.data };

  if (target.kind === 'form') {
    // Link aberto é anônimo: limite por hora para ninguém encher o armazenamento.
    const count = await withScriptLock(async () => await cacheIncrement(`form-upload:${target.row.data.id}`, 3600));
    if (count > FORM_LIMITS.openUploadsPerHour) throw new PublicError('Muitos arquivos enviados agora há pouco. Tente de novo mais tarde.');
    const stored = await storeAttachment(orgId, { owner: FORMS_OWNER, recordId: target.row.data.id, ...file }, CLIENT);
    return { id: stored.data.id, name: stored.data.nome, size: Number(stored.data.tamanho) };
  }

  const row = target.row;
  if (parseJson<LinkFile[]>(row.data.arquivos, []).length >= FORM_LIMITS.files) {
    throw new PublicError(`No máximo ${FORM_LIMITS.files} arquivos por formulário.`);
  }
  const dealId = row.data.oportunidade_id;
  const stored = await storeAttachment(orgId, { owner: 'crm', recordId: dealId, ...file }, CLIENT);
  const sent: LinkFile = { id: stored.data.id, fieldId: field.id, name: stored.data.nome, size: Number(stored.data.tamanho) };
  await withScriptLock(async () => {
    const again = (await formLinks.byId(row.data.id))!;
    await formLinks.update(again, { arquivos: JSON.stringify([...parseJson<LinkFile[]>(again.data.arquivos, []), sent]) });
    await addHistory(orgId, dealId, 'ATTACHMENT', `Enviou ${sent.name} (${formatBytes(sent.size)}) pelo formulário ${row.data.modelo_nome}.`, CLIENT);
  });
  return { id: sent.id, name: sent.name, size: sent.size };
}

/** Arquivos do link aberto que ainda não estão em nenhuma resposta (chamar dentro do lock). */
async function unclaimedFormFiles(form: FormRow): Promise<LinkFile[]> {
  const orgId = form.data.org_id;
  const claimed = new Set(
    (await formResponses.listWhere(orgId, { formulario_id: form.data.id })).filter((r) => !r.data.link_id)
      .flatMap((r) => parseJson<FormAnswer[]>(r.data.respostas, []).flatMap((a) => (a.files ?? []).map((f) => f.id))),
  );
  return (await attachmentsTable.listWhere(orgId, { dono: FORMS_OWNER, registro_id: form.data.id })).filter((a) => !claimed.has(a.data.id))
    .map((a) => ({ id: a.data.id, fieldId: '', name: a.data.nome, size: Number(a.data.tamanho) }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Confere cada resposta contra o campo e devolve o que guardar. */
function answerFor(field: FormField, raw: unknown, files: LinkFile[]): FormAnswer {
  const label = `"${field.label}"`;
  const answer = (value: string, extra: Partial<FormAnswer> = {}): FormAnswer => ({ fieldId: field.id, label: field.label, type: field.type, value, ...extra });
  if (isGridField(field.type)) return gridAnswer(field, raw, answer);
  if (field.type === 'multi' || field.type === 'file') {
    const list = raw === undefined || raw === null ? [] : raw;
    if (!Array.isArray(list) || list.some((v) => typeof v !== 'string')) throw new PublicError(`Resposta inválida em ${label}.`);
    if (field.required && !list.length) throw new PublicError(`Preencha ${label}.`);
    if (field.type === 'multi') {
      const unknown = list.find((v) => !field.options.includes(v));
      if (unknown) throw new PublicError(`Opção inválida em ${label}.`);
      return answer(field.options.filter((o) => list.includes(o)).join(', '));
    }
    const mine = files.filter((f) => f.fieldId === field.id || f.fieldId === '');
    const chosen = [...new Set(list)].map((id) => mine.find((f) => f.id === id));
    if (chosen.some((f) => !f)) throw new PublicError(`Arquivo inválido em ${label}. Envie de novo.`);
    if (chosen.length > FORM_LIMITS.files) throw new PublicError(`No máximo ${FORM_LIMITS.files} arquivos em ${label}.`);
    const picked: FormAnswerFile[] = chosen.map((f) => ({ id: f!.id, name: f!.name, size: f!.size }));
    return answer(picked.map((f) => f.name).join(', '), { files: picked });
  }
  if (raw !== undefined && raw !== null && typeof raw !== 'string') throw new PublicError(`Resposta inválida em ${label}.`);
  const value = String(raw ?? '').trim();
  if (!value) {
    if (field.required) throw new PublicError(`Preencha ${label}.`);
    return answer('');
  }
  if (value.length > FORM_LIMITS.answer) throw new PublicError(`${label} pode ter no máximo ${FORM_LIMITS.answer} caracteres.`);
  switch (field.type) {
    case 'email':
      if (!EMAIL.test(value)) throw new PublicError(`E-mail inválido em ${label}.`);
      return answer(value.toLowerCase());
    case 'phone': {
      const digits = onlyDigits(value);
      if (digits.length < 8 || digits.length > 15) throw new PublicError(`Telefone inválido em ${label}.`);
      return answer(value);
    }
    case 'number':
      if (!/^-?\d+([.,]\d+)?$/.test(value)) throw new PublicError(`Número inválido em ${label}.`);
      return answer(value);
    case 'date':
      if (!isValidDate(value)) throw new PublicError(`Data inválida em ${label}.`);
      return answer(value);
    case 'document': {
      const digits = onlyDigits(value);
      if (!(digits.length === 11 ? isValidCpf(digits) : digits.length === 14 ? isValidCnpj(digits) : false)) {
        throw new PublicError(`CPF ou CNPJ inválido em ${label}.`);
      }
      return answer(formatDocument(digits));
    }
    case 'choice':
      if (!field.options.includes(value)) throw new PublicError(`Opção inválida em ${label}.`);
      return answer(value);
    case 'scale':
    case 'rating': {
      const min = field.type === 'rating' ? 1 : (field.scale?.min ?? 1);
      const max = field.scale?.max ?? 5;
      const n = Number(value);
      if (!/^\d{1,2}$/.test(value) || n < min || n > max) throw new PublicError(`Resposta inválida em ${label}.`);
      return answer(String(n));
    }
    default:
      return answer(value);
  }
}

/**
 * Grade: `raw` traz uma entrada por linha (múltipla escolha: a coluna ou ''; caixas: a lista de colunas).
 * Obrigatória = todas as linhas respondidas. Texto guardado: "Linha: Coluna; Linha 2: Coluna A, Coluna B".
 */
function gridAnswer(field: FormField, raw: unknown, answer: (value: string, extra?: Partial<FormAnswer>) => FormAnswer): FormAnswer {
  const label = `"${field.label}"`;
  const rows = field.rows ?? [];
  const list = raw === undefined || raw === null || raw === '' ? [] : raw;
  if (!Array.isArray(list) || list.length > rows.length) throw new PublicError(`Resposta inválida em ${label}.`);
  const grid = rows.map((row, i) => {
    const item: unknown = list[i];
    const picked = item === undefined || item === '' ? [] : field.type === 'grid' ? [item] : item;
    if (!Array.isArray(picked) || picked.some((v) => typeof v !== 'string' || !field.options.includes(v))) throw new PublicError(`Opção inválida em ${label}.`);
    if (field.type === 'grid' && picked.length > 1) throw new PublicError(`Opção inválida em ${label}.`);
    return { row, values: field.options.filter((o) => picked.includes(o)) };
  });
  if (field.required && grid.some((g) => !g.values.length)) throw new PublicError(`Responda todas as linhas de ${label}.`);
  const answered = grid.filter((g) => g.values.length);
  return answer(answered.map((g) => `${g.row}: ${g.values.join(', ')}`).join('; '), answered.length ? { grid: answered } : {});
}

function buildAnswers(fields: FormField[], answers: PublicFormAnswers, files: LinkFile[]): { result: FormAnswer[]; json: string } {
  const result = fields.filter((f) => f.type !== 'section').map((f) => answerFor(f, answers[f.id], files));
  const ids = result.flatMap((a) => (a.files ?? []).map((f) => f.id));
  if (new Set(ids).size !== ids.length) throw new PublicError('O mesmo arquivo foi usado em duas perguntas. Envie de novo.');
  const json = JSON.stringify(result);
  // Uma célula da planilha guarda até 50 mil caracteres.
  if (json.length > 45_000) throw new PublicError('As respostas ficaram longas demais. Encurte os textos maiores.');
  return { result, json };
}

export async function submitPublicForm(token: string, answers: PublicFormAnswers): Promise<void> {
  const target = await findTarget(token);
  requireOpen(target);
  const fields = fieldsOf(target);
  const orgId = target.row.data.org_id;

  if (target.kind === 'form') {
    const formId = target.row.data.id;
    await withScriptLock(async () => {
      const again = await reload(target) as Extract<Target, { kind: 'form' }>;
      requireOpen(again);
      const { json } = buildAnswers(fields, answers, await unclaimedFormFiles(again.row));
      await formResponses.insert({ id: uuid(), org_id: orgId, formulario_id: formId, link_id: '', oportunidade_id: '', respostas: json, enviado_em: now() });
    });
    const org = await findOrgById(orgId);
    if (org) {
      await notify(orgId, [target.row.data.criado_por], { kind: 'formularios', title: `Nova resposta: ${target.row.data.nome}`, body: 'Alguém respondeu o seu formulário.', path: `/o/${org.data.chave}/formularios/${formId}`, tag: `form.${formId}` });
    }
    return;
  }

  const row = target.row;
  const { json } = buildAnswers(fields, answers, parseJson<LinkFile[]>(row.data.arquivos, []));
  const dealId = row.data.oportunidade_id;
  await withScriptLock(async () => {
    const again = (await formLinks.byId(row.data.id))!;
    requireOpen({ kind: 'link', row: again }); // duas abas enviando ao mesmo tempo
    const at = now();
    await formLinks.update(again, { status: STATUS_TO_SHEET.ANSWERED, respondido_em: at, respostas: json });
    // Também nas respostas do formulário (se ele ainda existe), para aparecer no app Formulários.
    if (row.data.formulario_id && await forms.byId(row.data.formulario_id)) {
      await formResponses.insert({
        id: uuid(),
        org_id: orgId,
        formulario_id: row.data.formulario_id,
        link_id: row.data.id,
        oportunidade_id: dealId,
        respostas: json,
        enviado_em: at,
      });
    }
    await addHistory(orgId, dealId, 'FORM', `Respondeu o formulário ${row.data.modelo_nome}.`, CLIENT);
  });
  await notifyOwners(row, orgId, dealId);
}

/** Avisa os responsáveis da oportunidade. Falha de e-mail não desfaz a resposta. */
async function notifyOwners(link: FormLinkRow, orgId: string, dealId: string): Promise<void> {
  try {
    const row = await crmDeals.byId(dealId);
    const org = await findOrgById(orgId);
    if (!row || !org) return;
    const deal = { title: row.data.titulo };
    const owners = row.data.responsaveis.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (!owners.length) return;
    const names = await userNames();
    const url = `${appUrl()}/#/o/${org.data.chave}/crm/${dealId}`;
    await notify(orgId, owners, { kind: 'crm', title: `Formulário respondido: ${link.data.modelo_nome}`, body: deal.title, path: `/o/${org.data.chave}/crm/${dealId}`, tag: `crm.${dealId}` });
    for (const email of owners) {
      const first = (names.get(email) ?? '').split(' ')[0];
      await sendEmail({
        to: email,
        subject: `Formulário ${link.data.modelo_nome} respondido: ${deal.title}`,
        text: `Olá${first ? `, ${first}` : ''}!\n\nO formulário ${link.data.modelo_nome} da oportunidade "${deal.title}" foi respondido.\n\nVer as respostas: ${url}`,
        html: emailHtml({
          title: 'Formulário respondido',
          paragraphs: [`O formulário ${link.data.modelo_nome} da oportunidade "${deal.title}" (${org.data.nome}) foi respondido.`],
          action: { label: 'Ver as respostas', url },
          footer: 'Você recebeu este e-mail porque é responsável por esta oportunidade no CRM do Zunogrid.',
        }),
      });
    }
  } catch (error) {
    console.error('[submitPublicForm] aviso aos responsáveis', error);
  }
}
