import {
  TAG_COLORS,
  isTagColor,
  type AppRole,
  type AuthSession,
  type Contact,
  type ContactInput,
  type ContactPhone,
  type ContactSummary,
  type ContactTag,
  type TagColor,
} from '@smarthub/shared';
import {
  deleteContactRows,
  deleteContactTagRows,
  findContactById,
  findContactTagById,
  insertContact,
  insertContactTag,
  listContactRows,
  listContactTagRows,
  updateContactRow,
  updateContactTagRow,
  type ContactColumn,
  type ContactRow,
  type ContactTagRow,
} from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { requireAppRole, requireOrgApp } from '../orgs/access';

const APP = 'contatos';
const now = () => new Date().toISOString();
const NOT_FOUND = 'Contato não encontrado.';

/* ---------------------------------------------------------------- Leitura */

const splitIds = (value: string) =>
  value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

function parsePhones(value: string): ContactPhone[] {
  if (!value) return [];
  try {
    const list = JSON.parse(value) as unknown;
    return Array.isArray(list)
      ? list
          .filter((p): p is ContactPhone => !!p && typeof p.number === 'string')
          .map((p) => ({ label: String(p.label ?? ''), number: p.number }))
      : [];
  } catch {
    return []; // editado à mão na planilha
  }
}

function toContact(row: ContactRow, companies: Map<string, string>): Contact {
  const d = row.data;
  return {
    id: d.id,
    organizationId: d.org_id,
    kind: d.tipo.toUpperCase() === 'EMPRESA' ? 'COMPANY' : 'PERSON',
    name: d.nome,
    email: d.email,
    phone: d.telefone,
    extraPhones: parsePhones(d.telefones),
    instagram: d.instagram,
    followers: d.seguidores && /^\d+$/.test(d.seguidores) ? Number(d.seguidores) : null,
    companyId: d.empresa_id || null,
    companyName: (d.empresa_id && companies.get(d.empresa_id)) || null,
    jobTitle: d.cargo,
    document: d.documento,
    stateRegistration: d.ie,
    municipalRegistration: d.im,
    website: d.site,
    zip: d.cep,
    street: d.logradouro,
    number: d.numero,
    complement: d.complemento,
    district: d.bairro,
    city: d.cidade,
    state: d.uf.toUpperCase(),
    country: d.pais,
    tagIds: splitIds(d.marcadores),
    notes: d.notas,
    photo: d.foto || null,
    createdAt: d.criado_em,
    updatedAt: d.atualizado_em || d.criado_em,
  };
}

/** id → nome das empresas da organização (para mostrar o nome da empresa de cada pessoa). */
const companyNames = (rows: ContactRow[]) =>
  new Map(rows.filter((r) => r.data.tipo.toUpperCase() === 'EMPRESA').map((r) => [r.data.id, r.data.nome] as const));

export async function listContacts(session: AuthSession, orgId: string): Promise<ContactSummary[]> {
  await requireOrgApp(session, orgId, APP);
  const rows = (await listContactRows(orgId)).filter((r) => r.data.nome);
  const companies = companyNames(rows);
  return rows
    .map((row) => {
      const { photo, notes, ...summary } = toContact(row, companies);
      void notes;
      return { ...summary, hasPhoto: !!photo };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Acha o contato e confere o acesso à org dele ("não é seu" = "não existe"). */
async function requireContact(session: AuthSession, id: string): Promise<{ row: ContactRow; orgId: string; appRole: AppRole }> {
  const row = await findContactById(id);
  if (!row) throw new PublicError(NOT_FOUND);
  try {
    const access = await requireOrgApp(session, row.data.org_id, APP);
    return { row, orgId: row.data.org_id, appRole: access.appRole };
  } catch (error) {
    if (error instanceof PublicError && error.message === 'Organização não encontrada.') throw new PublicError(NOT_FOUND);
    throw error;
  }
}

export async function getContact(session: AuthSession, id: string): Promise<Contact> {
  const { row, orgId } = await requireContact(session, id);
  return toContact(row, companyNames(await listContactRows(orgId)));
}

/* ---------------------------------------------------------------- Escrita */

/** Resolve nomes de marcador em ids, criando os que faltam (sem diferenciar maiúsculas). Dentro do lock. */
async function resolveTags(orgId: string, names: string[]): Promise<string[]> {
  const existing = await listContactTagRows(orgId);
  const byName = new Map(existing.map((t) => [t.data.nome.toLowerCase(), t.data.id] as const));
  const ids: string[] = [];
  for (const name of names) {
    let id = byName.get(name.toLowerCase());
    if (!id) {
      id = uuid();
      const color = TAG_COLORS[(existing.length + ids.length) % (TAG_COLORS.length - 1)]!; // sem o cinza
      await insertContactTag({ id, org_id: orgId, nome: name, cor: color });
      byName.set(name.toLowerCase(), id);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Empresa precisa ser um contato EMPRESA da mesma organização (e não o próprio contato). */
async function checkCompany(orgId: string, input: ContactInput, selfId?: string): Promise<string> {
  if (input.kind === 'COMPANY' || !input.companyId) return '';
  const company = await findContactById(input.companyId);
  if (!company || company.data.org_id !== orgId || company.data.tipo.toUpperCase() !== 'EMPRESA' || company.data.id === selfId) {
    throw new PublicError('Empresa não encontrada. Escolha outra.');
  }
  return company.data.id;
}

async function toColumns(orgId: string, input: ContactInput, selfId?: string): Promise<Partial<Record<ContactColumn, string>>> {
  const person = input.kind === 'PERSON';
  return {
    tipo: person ? 'PESSOA' : 'EMPRESA',
    nome: input.name,
    email: input.email,
    telefone: input.phone,
    telefones: input.extraPhones.length ? JSON.stringify(input.extraPhones) : '',
    instagram: input.instagram,
    seguidores: input.followers === null ? '' : String(input.followers),
    empresa_id: await checkCompany(orgId, input, selfId),
    cargo: person ? input.jobTitle : '',
    documento: input.document,
    ie: person ? '' : input.stateRegistration,
    im: person ? '' : input.municipalRegistration,
    site: input.website,
    cep: input.zip,
    logradouro: input.street,
    numero: input.number,
    complemento: input.complement,
    bairro: input.district,
    cidade: input.city,
    uf: input.state,
    pais: input.country,
    marcadores: (await resolveTags(orgId, input.tags)).join(','),
    notas: input.notes,
    foto: input.photo ?? '',
  };
}

export async function createContact(session: AuthSession, orgId: string, input: ContactInput): Promise<Contact> {
  requireAppRole(await requireOrgApp(session, orgId, APP), 'EDITOR');
  return withScriptLock(async () => {
    const id = uuid();
    const at = now();
    await insertContact({
      ...((await toColumns(orgId, input)) as Record<ContactColumn, string>),
      id,
      org_id: orgId,
      criado_em: at,
      criado_por: session.user.email,
      atualizado_em: at,
      atualizado_por: session.user.email,
    });
    return toContact((await findContactById(id))!, companyNames(await listContactRows(orgId)));
  });
}

export async function updateContact(session: AuthSession, id: string, input: ContactInput): Promise<Contact> {
  const { orgId, appRole } = await requireContact(session, id);
  requireAppRole({ appRole }, 'EDITOR');
  return withScriptLock(async () => {
    const row = await findContactById(id);
    if (!row) throw new PublicError(NOT_FOUND);
    // Virar pessoa uma empresa que tem pessoas ligadas deixaria essas pessoas órfãs.
    if (input.kind === 'PERSON' && row.data.tipo.toUpperCase() === 'EMPRESA') {
      const people = (await listContactRows(orgId)).filter((r) => r.data.empresa_id === id);
      if (people.length) {
        throw new PublicError(`Esta empresa tem ${people.length} pessoa(s) ligada(s). Desvincule-as antes de mudar o tipo.`);
      }
    }
    await updateContactRow(row, { ...await toColumns(orgId, input, id), atualizado_em: now(), atualizado_por: session.user.email });
    return toContact(row, companyNames(await listContactRows(orgId)));
  });
}

export async function deleteContact(session: AuthSession, id: string): Promise<void> {
  const { orgId, appRole } = await requireContact(session, id);
  requireAppRole({ appRole }, 'ADMIN', 'Só administradores deste app podem excluir contatos.');
  await withScriptLock(async () => {
    const rows = await listContactRows(orgId);
    for (const person of rows.filter((r) => r.data.empresa_id === id)) {
      await updateContactRow(person, { empresa_id: '', atualizado_em: now(), atualizado_por: session.user.email });
    }
    const target = await findContactById(id);
    if (target) (await deleteContactRows([target]));
  });
}

/* ------------------------------------------------------------- Marcadores */

function toTag(row: ContactTagRow): ContactTag {
  return {
    id: row.data.id,
    organizationId: row.data.org_id,
    name: row.data.nome,
    color: isTagColor(row.data.cor) ? row.data.cor : 'gray',
  };
}

export async function listContactTags(session: AuthSession, orgId: string): Promise<ContactTag[]> {
  await requireOrgApp(session, orgId, APP);
  return (await listContactTagRows(orgId))
    .filter((t) => t.data.nome)
    .map(toTag)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

async function requireTagManager(session: AuthSession, id: string): Promise<ContactTagRow> {
  const row = await findContactTagById(id);
  const notFound = new PublicError('Marcador não encontrado.');
  if (!row) throw notFound;
  let appRole: AppRole;
  try {
    appRole = (await requireOrgApp(session, row.data.org_id, APP)).appRole;
  } catch (error) {
    if (error instanceof PublicError && error.message === 'Organização não encontrada.') throw notFound;
    throw error;
  }
  requireAppRole({ appRole }, 'ADMIN', 'Só administradores deste app podem mudar marcadores.');
  return row;
}

export async function updateContactTag(session: AuthSession, id: string, input: { name: string; color: TagColor }): Promise<ContactTag> {
  const row = await requireTagManager(session, id);
  return withScriptLock(async () => {
    const clash = (await listContactTagRows(row.data.org_id)).find(
      (t) => t.data.id !== id && t.data.nome.toLowerCase() === input.name.toLowerCase(),
    );
    if (clash) throw new PublicError(`Já existe um marcador chamado "${clash.data.nome}".`);
    await updateContactTagRow(row, { nome: input.name, cor: input.color });
    return toTag(row);
  });
}

export async function deleteContactTag(session: AuthSession, id: string): Promise<void> {
  const row = await requireTagManager(session, id);
  await withScriptLock(async () => {
    for (const contact of (await listContactRows(row.data.org_id))) {
      const ids = splitIds(contact.data.marcadores);
      if (ids.includes(id)) (await updateContactRow(contact, { marcadores: ids.filter((t) => t !== id).join(',') }));
    }
    await deleteContactTagRows([row]);
  });
}
