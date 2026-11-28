import {
  BRAZIL_STATES,
  INSTAGRAM_PATTERN,
  cleanInstagram,
  CONTACT_LIMITS as L,
  ENTITY_LOGO_MAX_CHARS,
  ENTITY_LOGO_PATTERN,
  documentError,
  isTagColor,
  onlyDigits,
  type ContactInput,
  type ContactPhone,
  type ServerImpl,
  type TagColor,
} from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as contacts from '../contacts/service';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

/** Texto opcional: aparado, espaços colapsados, com limite de tamanho. */
function text(value: unknown, label: string, max: number = L.short): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new PublicError(`${label} inválido(a).`);
  const clean = value.trim().replace(/[ \t]+/g, ' ');
  if (clean.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return clean;
}

export function parseContactInput(value: unknown): ContactInput {
  const data = requireObject(value);
  if (data.kind !== 'PERSON' && data.kind !== 'COMPANY') throw new PublicError('Escolha Pessoa ou Empresa.');
  const kind = data.kind;

  const name = text(data.name, 'Nome', L.name);
  if (name.length < L.nameMin) throw new PublicError(`O nome precisa ter pelo menos ${L.nameMin} caracteres.`);

  const email = text(data.email, 'E-mail', L.email).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PublicError('E-mail inválido.');

  const document = onlyDigits(text(data.document, 'CPF/CNPJ', 30));
  const docError = documentError(kind, document);
  if (docError) throw new PublicError(docError);

  const zip = onlyDigits(text(data.zip, 'CEP', 12));
  if (zip && zip.length !== 8) throw new PublicError('CEP deve ter 8 dígitos.');

  const state = text(data.state, 'UF', 2).toUpperCase();
  if (state && !(BRAZIL_STATES as readonly string[]).includes(state)) throw new PublicError('UF inválida.');

  let website = text(data.website, 'Site', 200);
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;

  if (!Array.isArray(data.tags) || data.tags.length > L.tagsPerContact) throw new PublicError('Marcadores inválidos.');
  const tags: string[] = [];
  for (const tag of data.tags) {
    const clean = text(tag, 'Marcador', L.tagName);
    if (clean && !tags.some((t) => t.toLowerCase() === clean.toLowerCase())) tags.push(clean);
  }

  let photo: string | null = null;
  if (data.photo !== null && data.photo !== undefined && data.photo !== '') {
    if (typeof data.photo !== 'string' || data.photo.length > ENTITY_LOGO_MAX_CHARS) throw new PublicError('A foto é grande demais.');
    if (!new RegExp(ENTITY_LOGO_PATTERN).test(data.photo)) throw new PublicError('Formato de foto não suportado. Use PNG, JPEG ou WebP.');
    photo = data.photo;
  }

  const companyId = data.companyId === null || data.companyId === undefined || data.companyId === '' ? null : text(data.companyId, 'Empresa', 100);

  return {
    kind,
    name,
    email,
    phone: text(data.phone, 'Telefone', L.phone),
    extraPhones: parsePhones(data.extraPhones),
    instagram: parseInstagram(data.instagram),
    followers: parseFollowers(data.followers),
    companyId: kind === 'PERSON' ? companyId : null,
    jobTitle: text(data.jobTitle, 'Cargo'),
    document,
    stateRegistration: text(data.stateRegistration, 'Inscrição estadual', 30),
    municipalRegistration: text(data.municipalRegistration, 'Inscrição municipal', 30),
    website,
    zip,
    street: text(data.street, 'Endereço'),
    number: text(data.number, 'Número', 20),
    complement: text(data.complement, 'Complemento'),
    district: text(data.district, 'Bairro'),
    city: text(data.city, 'Cidade'),
    state,
    country: text(data.country, 'País', 60),
    tags,
    notes: notes(data.notes),
    photo,
  };
}

function parsePhones(value: unknown): ContactPhone[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > L.extraPhones) throw new PublicError(`No máximo ${L.extraPhones} telefones extras.`);
  return value
    .map((item) => {
      const phone = requireObject(item);
      return { label: text(phone.label, 'Rótulo do telefone', L.phoneLabel), number: text(phone.number, 'Telefone', L.phone) };
    })
    .filter((phone) => phone.number);
}

function parseInstagram(value: unknown): string {
  const handle = cleanInstagram(text(value, 'Instagram', 200));
  if (handle && !INSTAGRAM_PATTERN.test(handle)) throw new PublicError('Instagram inválido. Use só o nome de usuário.');
  return handle;
}

function parseFollowers(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2_000_000_000) {
    throw new PublicError('Número de seguidores inválido.');
  }
  return value;
}

function notes(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new PublicError('Notas inválidas.');
  const clean = value.trim();
  if (clean.length > L.notes) throw new PublicError(`As notas podem ter no máximo ${L.notes} caracteres.`);
  return clean;
}

function parseTagInput(value: unknown): { name: string; color: TagColor } {
  const data = requireObject(value);
  const name = text(data.name, 'Marcador', L.tagName);
  if (!name) throw new PublicError('Dê um nome ao marcador.');
  if (!isTagColor(data.color)) throw new PublicError('Cor inválida.');
  return { name, color: data.color };
}

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado.`, 100);

type ContactsApi = Pick<
  ServerImpl,
  'listContacts' | 'getContact' | 'createContact' | 'updateContact' | 'deleteContact' | 'listContactTags' | 'updateContactTag' | 'deleteContactTag'
>;

export const contactsApi: ContactsApi = {
  listContacts: expose('listContacts', async (token, orgId) => contacts.listContacts((await requireSession(token)), id(orgId, 'Organização'))),
  getContact: expose('getContact', async (token, contactId) => contacts.getContact((await requireSession(token)), id(contactId, 'Contato'))),
  createContact: expose('createContact', async (token, orgId, input) => {
    const session = await requireSession(token);
    return contacts.createContact(session, id(orgId, 'Organização'), parseContactInput(input));
  }),
  updateContact: expose('updateContact', async (token, contactId, input) => {
    const session = await requireSession(token);
    return contacts.updateContact(session, id(contactId, 'Contato'), parseContactInput(input));
  }),
  deleteContact: expose('deleteContact', async (token, contactId) => contacts.deleteContact((await requireSession(token)), id(contactId, 'Contato'))),
  listContactTags: expose('listContactTags', async (token, orgId) => contacts.listContactTags((await requireSession(token)), id(orgId, 'Organização'))),
  updateContactTag: expose('updateContactTag', async (token, tagId, input) =>
    contacts.updateContactTag((await requireSession(token)), id(tagId, 'Marcador'), parseTagInput(input)),
  ),
  deleteContactTag: expose('deleteContactTag', async (token, tagId) => contacts.deleteContactTag((await requireSession(token)), id(tagId, 'Marcador'))),
};
