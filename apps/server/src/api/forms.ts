import {
  DEFAULT_FORM_THEME,
  DEFAULT_SCALE,
  FORM_COLORS,
  FORM_COVER_MAX_CHARS,
  FORM_COVER_PATTERN,
  FORM_FIELD_TYPES,
  hasFormOptions,
  isGridField,
  FORM_LIMITS as L,
  FORM_TOKEN_PATTERN,
  type FormField,
  type FormFieldType,
  type FormScale,
  type FormTemplateInput,
  type FormTheme,
  type PublicFormAnswers,
  type PublicFormUpload,
  type ServerImpl,
} from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as forms from '../forms/service';
import { PublicError } from '../lib/errors';
import { parseFile } from './attachments';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

function text(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new PublicError(`${label} inválido(a).`);
  const clean = value.trim();
  if (clean.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return clean;
}

const TYPES = FORM_FIELD_TYPES.map((t) => t.value);

function parseField(value: unknown, index: number): FormField {
  const data = requireObject(value);
  const id = requireString(data.id, 'Campo inválido.', 40);
  if (!/^[A-Za-z0-9][\w-]{0,39}$/.test(id)) throw new PublicError('Campo inválido.');
  if (!TYPES.includes(data.type as FormFieldType)) throw new PublicError('Tipo de campo inválido.');
  const type = data.type as FormFieldType;
  const label = text(data.label, 'Pergunta', L.label);
  if (!label) throw new PublicError(`Escreva a pergunta do campo ${index + 1}.`);
  const grid = isGridField(type);
  let options: string[] = [];
  if (hasFormOptions(type)) {
    options = textList(data.options, grid ? L.gridColumns : L.options, grid ? `No máximo ${L.gridColumns} colunas em "${label}".` : `No máximo ${L.options} opções em "${label}".`);
    if (options.length < 2) throw new PublicError(`"${label}" precisa de pelo menos 2 ${grid ? 'colunas' : 'opções'}.`);
  }
  const field: FormField = { id, type, label, help: text(data.help, 'Ajuda', L.help), required: type !== 'section' && data.required === true, options };
  if (grid) {
    field.rows = textList(data.rows, L.gridRows, `No máximo ${L.gridRows} linhas em "${label}".`);
    if (!field.rows.length) throw new PublicError(`"${label}" precisa de pelo menos 1 linha.`);
  }
  if (type === 'scale' || type === 'rating') field.scale = parseScale(type, data.scale, label);
  return field;
}

/** Lista de textos sem vazios nem repetidos. */
function textList(value: unknown, max: number, tooMany: string): string[] {
  if (!Array.isArray(value) || value.length > max) throw new PublicError(tooMany);
  const list: string[] = [];
  for (const item of value) {
    const clean = text(item, 'Opção', L.option);
    if (clean && !list.includes(clean)) list.push(clean);
  }
  return list;
}

function parseScale(type: 'scale' | 'rating', value: unknown, label: string): FormScale {
  const data = value === undefined || value === null ? DEFAULT_SCALE : requireObject(value);
  const max = data.max;
  if (type === 'rating') {
    if (typeof max !== 'number' || !Number.isInteger(max) || max < 3 || max > 10) throw new PublicError(`A classificação de "${label}" vai de 3 a 10 estrelas.`);
    return { min: 1, max, minLabel: '', maxLabel: '' };
  }
  const min = data.min;
  if (min !== 0 && min !== 1) throw new PublicError(`A escala de "${label}" começa em 0 ou 1.`);
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 2 || max > 10) throw new PublicError(`A escala de "${label}" termina entre 2 e 10.`);
  return { min, max, minLabel: text(data.minLabel, 'Rótulo', L.scaleLabel), maxLabel: text(data.maxLabel, 'Rótulo', L.scaleLabel) };
}

function parseTheme(value: unknown): FormTheme {
  if (value === undefined || value === null) return DEFAULT_FORM_THEME;
  const data = requireObject(value);
  if (!FORM_COLORS.includes(data.color as FormTheme['color'])) throw new PublicError('Cor do tema inválida.');
  if (data.background !== 'neutral' && data.background !== 'tint') throw new PublicError('Fundo do tema inválido.');
  return { color: data.color as FormTheme['color'], background: data.background };
}

function parseCover(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > FORM_COVER_MAX_CHARS) throw new PublicError('A imagem da capa é grande demais. Escolha outra.');
  if (!new RegExp(FORM_COVER_PATTERN).test(value)) throw new PublicError('Formato de capa não suportado. Use PNG, JPEG ou WebP.');
  return value;
}

function parseTemplate(value: unknown): FormTemplateInput {
  const data = requireObject(value);
  const name = text(data.name, 'Título do formulário', L.name);
  if (name.length < 2) throw new PublicError('Dê um título ao formulário.');
  if (!Array.isArray(data.fields) || data.fields.length > L.fields) throw new PublicError(`No máximo ${L.fields} perguntas por formulário.`);
  const fields = data.fields.map(parseField);
  if (new Set(fields.map((f) => f.id)).size !== fields.length) throw new PublicError('Campos repetidos. Recarregue a página.');
  if (!fields.some((f) => f.type !== 'section')) throw new PublicError('O formulário precisa de pelo menos uma pergunta.');
  return { name, description: text(data.description, 'Descrição', L.description), fields, theme: parseTheme(data.theme), cover: parseCover(data.cover) };
}

function parseDays(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > L.maxDays) {
    throw new PublicError(`O link vale de 1 a ${L.maxDays} dias.`);
  }
  return value;
}

/** Token do link público. Formato errado = "não encontrado" (não diz nada a quem está tentando adivinhar). */
function formToken(value: unknown): string {
  if (typeof value !== 'string' || !FORM_TOKEN_PATTERN.test(value)) throw new PublicError('Formulário não encontrado. Confira o link com quem enviou.');
  return value;
}

function parsePublicUpload(value: unknown): PublicFormUpload {
  const data = requireObject(value);
  return { fieldId: requireString(data.fieldId, 'Campo de arquivo não encontrado.', 40), ...parseFile(data) };
}

function parseAnswers(value: unknown): PublicFormAnswers {
  const data = requireObject(value);
  const keys = Object.keys(data);
  if (keys.length > L.fields) throw new PublicError('Respostas inválidas.');
  // Sem protótipo: uma chave "__proto__" vira só mais uma chave.
  const answers: PublicFormAnswers = Object.create(null);
  for (const key of keys) {
    const item = data[key];
    const short = (v: unknown) => typeof v === 'string' && v.length <= 200;
    if (typeof item === 'string') answers[key] = item;
    else if (Array.isArray(item) && item.length <= L.options && item.every(short)) answers[key] = item as string[];
    // Grade de caixas: uma lista de colunas por linha.
    else if (Array.isArray(item) && item.length <= L.gridRows && item.every((r) => Array.isArray(r) && r.length <= L.gridColumns && r.every(short))) answers[key] = item as string[][];
    else if (item !== null && item !== undefined) throw new PublicError('Respostas inválidas.');
  }
  return answers;
}

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado.`, 100);
const optionalId = (value: unknown) => (value === null || value === undefined || value === '' ? null : id(value, 'Modelo'));

type FormsApi = Pick<
  ServerImpl,
  | 'listFormTemplates'
  | 'saveFormTemplate'
  | 'deleteFormTemplate'
  | 'setFormAccepting'
  | 'listFormResponses'
  | 'deleteFormResponse'
  | 'createDealFormLink'
  | 'cancelDealFormLink'
  | 'getPublicForm'
  | 'uploadPublicFormFile'
  | 'submitPublicForm'
>;

export const formsApi: FormsApi = {
  listFormTemplates: expose('listFormTemplates', async (token, orgId) => forms.listFormTemplates((await requireSession(token)), id(orgId, 'Organização'))),
  saveFormTemplate: expose('saveFormTemplate', async (token, orgId, templateId, input) => {
    const session = await requireSession(token);
    return forms.saveFormTemplate(session, id(orgId, 'Organização'), optionalId(templateId), parseTemplate(input));
  }),
  deleteFormTemplate: expose('deleteFormTemplate', async (token, templateId) => forms.deleteFormTemplate((await requireSession(token)), id(templateId, 'Modelo'))),
  setFormAccepting: expose('setFormAccepting', async (token, templateId, accepting) => {
    if (typeof accepting !== 'boolean') throw new PublicError('Valor inválido.');
    return forms.setFormAccepting((await requireSession(token)), id(templateId, 'Formulário'), accepting);
  }),
  listFormResponses: expose('listFormResponses', async (token, templateId) => forms.listFormResponses((await requireSession(token)), id(templateId, 'Formulário'))),
  deleteFormResponse: expose('deleteFormResponse', async (token, responseId) => forms.deleteFormResponse((await requireSession(token)), id(responseId, 'Resposta'))),
  createDealFormLink: expose('createDealFormLink', async (token, dealId, templateId, days) => {
    const session = await requireSession(token);
    return forms.createDealFormLink(session, id(dealId, 'Oportunidade'), id(templateId, 'Modelo'), parseDays(days));
  }),
  cancelDealFormLink: expose('cancelDealFormLink', async (token, linkId) => forms.cancelDealFormLink((await requireSession(token)), id(linkId, 'Link'))),
  // Públicas: sem sessão, só com o token do link.
  getPublicForm: expose('getPublicForm', async (formTokenValue) => forms.getPublicForm(formToken(formTokenValue))),
  uploadPublicFormFile: expose('uploadPublicFormFile', async (formTokenValue, upload) =>
    forms.uploadPublicFormFile(formToken(formTokenValue), parsePublicUpload(upload)),
  ),
  submitPublicForm: expose('submitPublicForm', async (formTokenValue, answers) => forms.submitPublicForm(formToken(formTokenValue), parseAnswers(answers))),
};
