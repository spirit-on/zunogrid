import {
  APPS,
  isGlobalManager,
  type AppId,
  type AuthSession,
  type EntityInput,
  type OrgMember,
  type OrgMemberInput,
  type Organization,
  type Project,
} from '@smarthub/shared';
import {
  deleteMemberRows,
  findMember,
  findOrgById,
  findOrgByKey,
  findProjectById,
  findProjectByKey,
  findUserByEmail,
  insertMember,
  insertOrg,
  insertProject,
  isUserActive,
  listMembershipsOf,
  listOrgMembers as listOrgMemberRows,
  listOrgRows,
  listProjectRows,
  listUserRows,
  updateMemberRow,
  updateOrgRow,
  updateProjectRow,
  type OrgRow,
  type ProjectRow,
} from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import {
  accessFor,
  appRolesFor,
  enabledApps,
  exceptionsToDb,
  memberAppExceptions,
  orgRoleOf,
  requireOrgAccess,
  requireOrgManager,
  roleToDb,
  type OrgAccess,
} from './access';

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pt-BR');
const now = () => new Date().toISOString();

/* ------------------------------------------------------------ Organizações */

function toOrganization({ org, role, canManage, appRoles }: OrgAccess): Organization {
  return {
    id: org.data.id,
    key: org.data.chave.toUpperCase(),
    name: org.data.nome,
    logo: org.data.logo || null,
    createdAt: org.data.criado_em,
    updatedAt: org.data.atualizado_em || org.data.criado_em,
    myRole: role,
    canManage,
    apps: enabledApps(org),
    appRoles,
  };
}

/** Admin da org ou OWNER/ADMIN global. Guarda os desligados, para app novo nascer ligado. */
export async function setOrgApps(session: AuthSession, orgId: string, apps: AppId[]): Promise<Organization> {
  const access = await requireOrgManager(session, orgId);
  const on = new Set(apps);
  await updateOrgRow(access.org, {
    apps_desligados: APPS.filter((app) => !on.has(app.id))
      .map((app) => app.id)
      .join(','),
    atualizado_em: now(),
    atualizado_por: session.user.email,
  });
  return toOrganization(access);
}

const isComplete = (row: OrgRow | ProjectRow) => !!(row.data.id && row.data.nome && row.data.chave);

export async function listOrganizations(session: AuthSession): Promise<Organization[]> {
  const global = isGlobalManager(session.user.role);
  const mine = new Map((await listMembershipsOf(session.user.email)).map((m) => [m.data.org_id, m] as const));
  let rows: OrgRow[];
  if (global) rows = await listOrgRows();
  else rows = (await Promise.all([...mine.keys()].map((id) => findOrgById(id)))).filter((o): o is OrgRow => !!o);
  return rows
    .filter(isComplete)
    .map((org) => {
      const member = mine.get(org.data.id) ?? null;
      const role = member ? orgRoleOf(member) : null;
      return toOrganization({ org, role, canManage: global || role === 'ADMIN', appRoles: appRolesFor(member, global) });
    })
    .sort(byName);
}

/** Chaves de organização são únicas no Zunogrid todo: trava própria, não a da org (ver lib/lock). */
const ORGS_LOCK = 'organizacoes';

const duplicateOrgKey = (key: string) => new PublicError(`Já existe uma organização com a chave ${key}. Escolha outra.`);

/** Só OWNER/ADMIN global (checado na camada api). */
export async function createOrganization(session: AuthSession, input: EntityInput): Promise<Organization> {
  return withScriptLock(async () => {
    if (await findOrgByKey(input.key)) throw duplicateOrgKey(input.key);
    const id = uuid();
    const at = now();
    await insertOrg({
      id,
      chave: input.key,
      nome: input.name,
      logo: input.logo ?? '',
      criado_em: at,
      criado_por: session.user.email,
      atualizado_em: at,
      atualizado_por: session.user.email,
      apps_desligados: '',
    });
    return toOrganization((await accessFor(session, (await findOrgById(id))!))!);
  }, ORGS_LOCK);
}

export async function updateOrganization(session: AuthSession, id: string, input: EntityInput): Promise<Organization> {
  return withScriptLock(async () => {
    const org = await findOrgById(id);
    if (!org) throw new PublicError('Organização não encontrada.');
    const sameKey = await findOrgByKey(input.key);
    if (sameKey && sameKey.data.id !== id) throw duplicateOrgKey(input.key);
    await updateOrgRow(org, {
      chave: input.key,
      nome: input.name,
      logo: input.logo ?? '',
      atualizado_em: now(),
      atualizado_por: session.user.email,
    });
    return toOrganization((await accessFor(session, org))!);
  }, ORGS_LOCK);
}

/* ----------------------------------------------------------------- Membros */

export async function listOrgMembers(session: AuthSession, orgId: string): Promise<OrgMember[]> {
  await requireOrgManager(session, orgId);
  const users = new Map((await listUserRows()).map((u) => [u.data.email.toLowerCase(), u] as const));
  return (await listOrgMemberRows(orgId))
    .map((m) => {
      const email = m.data.email.toLowerCase();
      const user = users.get(email);
      return {
        email,
        name: user?.data.nome || email.split('@')[0]!,
        role: orgRoleOf(m),
        apps: memberAppExceptions(m),
        active: !!user && isUserActive(user),
        pending: !!user && user.data.senha_definida !== 'SIM',
      };
    })
    .sort(byName);
}

export async function setOrgMember(session: AuthSession, orgId: string, input: OrgMemberInput): Promise<OrgMember> {
  await requireOrgManager(session, orgId);
  const user = await findUserByEmail(input.email);
  if (!user) throw new PublicError('Este e-mail não está cadastrado no Zunogrid. Peça ao administrador para cadastrá-lo.');
  const papel = roleToDb(input.role);
  const apps = exceptionsToDb(input.apps);
  const existing = await findMember(orgId, input.email);
  if (existing) await updateMemberRow(existing, { papel, apps });
  else await insertMember({ org_id: orgId, email: input.email, papel, apps, adicionado_em: now(), adicionado_por: session.user.email });
  return {
    email: input.email,
    name: user.data.nome || input.email.split('@')[0]!,
    role: input.role,
    apps: input.apps,
    active: isUserActive(user),
    pending: user.data.senha_definida !== 'SIM',
  };
}

export async function removeOrgMember(session: AuthSession, orgId: string, email: string): Promise<void> {
  await requireOrgManager(session, orgId);
  const member = await findMember(orgId, email);
  if (member) await deleteMemberRows([member]);
}

/* ---------------------------------------------------------------- Projetos */

function toProject(row: ProjectRow): Project {
  return {
    id: row.data.id,
    organizationId: row.data.org_id,
    key: row.data.chave.toUpperCase(),
    name: row.data.nome,
    logo: row.data.logo || null,
    createdAt: row.data.criado_em,
    updatedAt: row.data.atualizado_em || row.data.criado_em,
  };
}

export async function listProjects(session: AuthSession, orgId: string): Promise<Project[]> {
  await requireOrgAccess(session, orgId);
  return (await listProjectRows(orgId)).filter(isComplete).map(toProject).sort(byName);
}

const duplicateProjectKey = (key: string) => new PublicError(`Já existe um projeto com a chave ${key} nesta organização. Escolha outra.`);

export async function createProject(session: AuthSession, orgId: string, input: EntityInput): Promise<Project> {
  await requireOrgManager(session, orgId);
  return withScriptLock(async () => {
    if (await findProjectByKey(orgId, input.key)) throw duplicateProjectKey(input.key);
    const id = uuid();
    const at = now();
    await insertProject({
      id,
      org_id: orgId,
      chave: input.key,
      nome: input.name,
      logo: input.logo ?? '',
      criado_em: at,
      criado_por: session.user.email,
      atualizado_em: at,
      atualizado_por: session.user.email,
    });
    return toProject((await findProjectById(id))!);
  });
}

export async function updateProject(session: AuthSession, id: string, input: EntityInput): Promise<Project> {
  // Projeto de organização que a pessoa não enxerga: mesma resposta de "não existe".
  const found = await findProjectById(id);
  const org = found && (await findOrgById(found.data.org_id));
  const access = org && (await accessFor(session, org));
  if (!found || !access) throw new PublicError('Projeto não encontrado.');
  if (!access.canManage) throw new PublicError('Você não tem permissão para fazer isso.');
  const orgId = found.data.org_id;
  return withScriptLock(async () => {
    const row = (await findProjectById(id))!;
    const sameKey = await findProjectByKey(orgId, input.key);
    if (sameKey && sameKey.data.id !== id) throw duplicateProjectKey(input.key);
    await updateProjectRow(row, {
      chave: input.key,
      nome: input.name,
      logo: input.logo ?? '',
      atualizado_em: now(),
      atualizado_por: session.user.email,
    });
    return toProject(row);
  });
}
