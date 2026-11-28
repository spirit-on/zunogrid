/* ---------------------------------------------------------------- Contatos */

export type ContactKind = 'PERSON' | 'COMPANY';

/** Campos editáveis de um contato (o que o front envia ao salvar). */
export interface ContactInput {
  kind: ContactKind;
  name: string;
  email: string;
  /** Telefone principal. */
  phone: string;
  /** Outros telefones, com rótulo (ex.: "WhatsApp", "Fixo", "Financeiro"). */
  extraPhones: ContactPhone[];
  /** Usuário do Instagram, sem o @. */
  instagram: string;
  /** Seguidores no Instagram (null = não informado). */
  followers: number | null;
  /** Empresa da pessoa (id de outro contato do tipo COMPANY da mesma organização). */
  companyId: string | null;
  jobTitle: string;
  /** CPF (pessoa) ou CNPJ (empresa), só dígitos. */
  document: string;
  /** Inscrição estadual e municipal (empresa). */
  stateRegistration: string;
  municipalRegistration: string;
  website: string;
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  /** UF, ex.: "PE". */
  state: string;
  country: string;
  /** Nomes dos marcadores; os que não existirem são criados na organização. */
  tags: string[];
  notes: string;
  /** Foto/logo quadrada como data URL (png/webp/jpeg), ou null. */
  photo: string | null;
}

export interface ContactPhone {
  label: string;
  number: string;
}

export interface Contact extends Omit<ContactInput, 'tags'> {
  id: string;
  organizationId: string;
  companyName: string | null;
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** Contato na listagem: sem foto e notas (pesam), com `hasPhoto`. */
export interface ContactSummary extends Omit<Contact, 'photo' | 'notes'> {
  hasPhoto: boolean;
}

export interface ContactTag {
  id: string;
  organizationId: string;
  name: string;
  color: TagColor;
}

/** Cores de marcador (nomes de cor do Mantine), em ordem de contraste: marcadores novos usam a próxima da fila. */
export const TAG_COLORS = ['brand', 'teal', 'orange', 'blue', 'pink', 'green', 'yellow', 'cyan', 'red', 'indigo', 'lime', 'grape', 'gray'] as const;
export type TagColor = (typeof TAG_COLORS)[number];
export const isTagColor = (value: unknown): value is TagColor => typeof value === 'string' && (TAG_COLORS as readonly string[]).includes(value);

export const CONTACT_LIMITS = {
  nameMin: 2,
  name: 120,
  email: 254,
  phone: 30,
  short: 120,
  state: 2,
  notes: 5000,
  tagName: 40,
  tagsPerContact: 20,
  extraPhones: 5,
  phoneLabel: 30,
  instagram: 30,
} as const;

/** "@Fulano " ou "instagram.com/fulano/" → "fulano". */
export function cleanInstagram(value: string): string {
  return value
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '')
    .toLowerCase();
}

export const INSTAGRAM_PATTERN = /^[a-z0-9._]{1,30}$/;

/** UFs do Brasil, na ordem alfabética da sigla. */
export const BRAZIL_STATES = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ',
  'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const;

export const onlyDigits = (value: string) => value.replace(/\D/g, '');

export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}

export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const check = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(d[12]) && check(13) === Number(d[13]);
}

/** 12345678909 → 123.456.789-09; 11222333000181 → 11.222.333/0001-81; outros ficam como estão. */
export function formatDocument(value: string): string {
  const d = onlyDigits(value);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return value;
}

export function formatCep(value: string): string {
  const d = onlyDigits(value);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : value;
}

/** Mensagem de erro do documento, ou null se estiver ok (vazio é ok: o campo é opcional). */
export function documentError(kind: ContactKind, value: string): string | null {
  const d = onlyDigits(value);
  if (!d) return null;
  if (kind === 'PERSON') return isValidCpf(d) ? null : 'CPF inválido.';
  return isValidCnpj(d) ? null : 'CNPJ inválido.';
}
