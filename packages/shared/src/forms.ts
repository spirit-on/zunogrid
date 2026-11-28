/**
 * App Formulários (estilo Google Forms): a organização monta formulários, que são respondidos sem login por um
 * link aberto (várias respostas) ou por um link individual enviado de uma oportunidade do CRM (uma resposta).
 * Os dois links têm a forma /exec?formulario=<token>.
 */
import type { AttachmentUpload } from './attachments';

export type FormFieldType =
  | 'short'
  | 'long'
  | 'email'
  | 'phone'
  | 'number'
  | 'date'
  | 'document'
  | 'choice'
  | 'multi'
  | 'scale'
  | 'rating'
  | 'grid'
  | 'checkgrid'
  | 'file'
  | 'section';

export const FORM_FIELD_TYPES: readonly { value: FormFieldType; label: string }[] = [
  { value: 'short', label: 'Texto curto' },
  { value: 'long', label: 'Texto longo' },
  { value: 'email', label: 'E-mail' },
  { value: 'phone', label: 'Telefone' },
  { value: 'number', label: 'Número' },
  { value: 'date', label: 'Data' },
  { value: 'document', label: 'CPF ou CNPJ' },
  { value: 'choice', label: 'Escolha única' },
  { value: 'multi', label: 'Múltipla escolha' },
  { value: 'scale', label: 'Escala linear' },
  { value: 'rating', label: 'Classificação' },
  { value: 'grid', label: 'Grade de múltipla escolha' },
  { value: 'checkgrid', label: 'Grade de caixas de seleção' },
  { value: 'file', label: 'Arquivo' },
  { value: 'section', label: 'Título de seção' },
];

export interface FormField {
  /** Estável dentro do modelo (as respostas apontam para ele). */
  id: string;
  type: FormFieldType;
  label: string;
  /** Texto de ajuda abaixo do campo (na seção, o parágrafo). */
  help: string;
  required: boolean;
  /** Opções de `choice` e `multi`; nas grades, as colunas. */
  options: string[];
  /** Grades (`grid`, `checkgrid`): as linhas. */
  rows?: string[];
  /** Escala linear (`min` a `max`, com rótulos nas pontas) e classificação (estrelas de 1 a `max`). */
  scale?: FormScale;
}

export interface FormScale {
  /** Escala: 0 ou 1. Classificação: sempre 1. */
  min: number;
  /** Escala: 2 a 10. Classificação: 3 a 10. */
  max: number;
  /** Rótulos das pontas (só na escala). */
  minLabel: string;
  maxLabel: string;
}

export const DEFAULT_SCALE: FormScale = { min: 1, max: 5, minLabel: '', maxLabel: '' };

/** Tipos com lista de opções (nas grades, as colunas). */
export const hasFormOptions = (type: FormFieldType) => type === 'choice' || type === 'multi' || type === 'grid' || type === 'checkgrid';
export const isGridField = (type: FormFieldType) => type === 'grid' || type === 'checkgrid';

/** Cor de destaque do formulário (nomes de cores do tema do app; `brand` = roxo da Spiriton). */
export const FORM_COLORS = ['brand', 'indigo', 'blue', 'cyan', 'teal', 'green', 'orange', 'red', 'pink', 'dark'] as const;
export type FormColor = (typeof FORM_COLORS)[number];

export interface FormTheme {
  color: FormColor;
  /** `tint`: fundo da página levemente colorido; `neutral`: fundo cinza neutro. */
  background: 'neutral' | 'tint';
}

export const DEFAULT_FORM_THEME: FormTheme = { color: 'brand', background: 'neutral' };

/** Capa: data URL de imagem (PNG/WebP/JPEG), reduzida no navegador para caber numa célula da planilha. */
export const FORM_COVER_MAX_CHARS = 45_000;
export const FORM_COVER_PATTERN = '^data:image/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$';

export interface FormTemplateInput {
  name: string;
  description: string;
  fields: FormField[];
  theme: FormTheme;
  /** Imagem do topo (data URL) ou null. */
  cover: string | null;
}

/** Um formulário da organização (no código, "template": o CRM também o usa como modelo dos links individuais). */
export interface FormTemplate extends FormTemplateInput {
  id: string;
  organizationId: string;
  /** Link aberto recebendo respostas. */
  acceptingResponses: boolean;
  /** Link aberto (qualquer pessoa com ele responde, várias vezes). */
  publicUrl: string;
  responseCount: number;
  createdBy: string;
  createdByName: string;
  /** Quem criou ou quem gerencia a org. */
  canDelete: boolean;
  updatedAt: string;
  updatedByName: string;
}

export type DealFormStatus = 'OPEN' | 'ANSWERED' | 'CANCELED' | 'EXPIRED';

export interface FormAnswerFile {
  id: string;
  name: string;
  size: number;
}

export interface FormAnswer {
  fieldId: string;
  label: string;
  type: FormFieldType;
  /** Texto da resposta (múltipla escolha e arquivos: itens separados por vírgula). */
  value: string;
  /** Pergunta de arquivo: os anexos (baixados com downloadAttachment). */
  files?: FormAnswerFile[];
  /** Grades: o que foi marcado em cada linha (para o resumo). */
  grid?: { row: string; values: string[] }[];
}

/** Uma resposta, vinda do link aberto ou de um link individual do CRM. */
export interface FormResponse {
  id: string;
  formId: string;
  submittedAt: string;
  /** Link individual do CRM: a oportunidade (null = link aberto). */
  deal: { id: string; title: string } | null;
  answers: FormAnswer[];
}

/** Link de formulário enviado para uma oportunidade. */
export interface DealFormLink {
  id: string;
  dealId: string;
  templateName: string;
  /** Link público (só aparece para quem vê a oportunidade). */
  url: string;
  status: DealFormStatus;
  expiresAt: string;
  createdAt: string;
  createdByName: string;
  answeredAt: string;
  answers: FormAnswer[];
}

/** O que o cliente vê. Nada da oportunidade além do nome e do logo da organização. */
export interface PublicForm {
  organizationName: string;
  organizationLogo: string | null;
  title: string;
  description: string;
  fields: FormField[];
  /** CLOSED: o link aberto parou de aceitar respostas. */
  status: DealFormStatus | 'CLOSED';
  /** Link individual: validade. Link aberto: vazio. */
  expiresAt: string;
  /** Link aberto: dá para mandar outra resposta. */
  reusable: boolean;
  theme: FormTheme;
  cover: string | null;
}

/**
 * Respostas por id do campo: texto (escala e classificação: o número), lista (múltipla escolha, ids dos arquivos
 * enviados; grade de múltipla escolha: a coluna de cada linha, '' = sem resposta) ou lista de listas (grade de
 * caixas: as colunas de cada linha).
 */
export type PublicFormAnswer = string | string[] | string[][];
export type PublicFormAnswers = Record<string, PublicFormAnswer>;

export type PublicFormUpload = Omit<AttachmentUpload, 'owner' | 'recordId'> & { fieldId: string };

export interface PublicFormFile {
  id: string;
  name: string;
  size: number;
}

export const FORM_LIMITS = {
  name: 80,
  description: 2_000,
  fields: 40,
  label: 200,
  help: 1_000,
  options: 30,
  option: 100,
  /** Linhas e colunas das grades. */
  gridRows: 20,
  gridColumns: 10,
  scaleLabel: 40,
  /** Resposta de texto. */
  answer: 5_000,
  /** Arquivos por resposta. */
  files: 10,
  /** Arquivos por hora no link aberto de um formulário (contra abuso, já que é anônimo). */
  openUploadsPerHour: 60,
  maxDays: 90,
  defaultDays: 30,
} as const;

/** Tokens dos links: 32+ caracteres de [A-Za-z0-9_-]. */
export const FORM_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,64}$/;

const id = (n: number) => `c${n}`;
const field = (n: number, type: FormFieldType, label: string, extra: Partial<FormField> = {}): FormField => ({
  id: id(n),
  type,
  label,
  help: '',
  required: false,
  options: [],
  ...extra,
});

/** Formulários que toda organização ganha ao abrir o app pela primeira vez (dá para editar ou excluir). */
export const DEFAULT_FORM_TEMPLATES: readonly Omit<FormTemplateInput, 'theme' | 'cover'>[] = [
  {
    name: 'Demonstração',
    description: 'Conte um pouco sobre você e sua empresa para prepararmos uma demonstração do jeito certo.',
    fields: [
      field(1, 'short', 'Seu nome', { required: true }),
      field(2, 'short', 'Empresa', { required: true }),
      field(3, 'email', 'E-mail', { required: true }),
      field(4, 'phone', 'WhatsApp', { required: true }),
      field(5, 'choice', 'Quantas pessoas vão usar?', { options: ['Só eu', '2 a 5', '6 a 20', 'Mais de 20'] }),
      field(6, 'long', 'O que você espera ver na demonstração?'),
      field(7, 'multi', 'Melhores períodos', { options: ['Manhã', 'Tarde', 'Noite'] }),
    ],
  },
  {
    name: 'Contrato',
    description: 'Dados para emitirmos o contrato. Se tiver dúvida em algum campo, fale com a gente.',
    fields: [
      field(1, 'section', 'Empresa'),
      field(2, 'short', 'Razão social', { required: true }),
      field(3, 'document', 'CNPJ', { required: true }),
      field(4, 'short', 'Endereço completo', { required: true, help: 'Rua, número, bairro, cidade, UF e CEP.' }),
      field(5, 'section', 'Responsável legal'),
      field(6, 'short', 'Nome completo', { required: true }),
      field(7, 'document', 'CPF', { required: true }),
      field(8, 'email', 'E-mail', { required: true }),
      field(9, 'phone', 'Telefone', { required: true }),
      field(10, 'section', 'Financeiro'),
      field(11, 'email', 'E-mail para notas e boletos', { required: true }),
      field(12, 'choice', 'Dia de vencimento', { options: ['5', '10', '15', '20'] }),
      field(13, 'file', 'Contrato social ou cartão CNPJ', { help: 'PDF ou imagem, até 10 MB.' }),
    ],
  },
];
