import { purgeDeletedOrg } from './purge';
import {
  APP_REMOVAL_DAYS,
  APP_REQUIRES,
  APPS,
  isGlobalManager,
  ACCESS_PROFILE_LIMITS,
  type AccessProfile,
  type AccessProfileInput,
  type AppId,
  type AuthSession,
  type EntityInput,
  type OrgMember,
  type OrgMemberInput,
  type OrgRole,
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
  insertUser,
  accessProfiles,
  type AccessProfileRow,
  type MemberRow,
  type OrgRow,
  type ProjectRow,
  type UserRow,
} from '../db';
import { cacheGet, cacheIncrement, cachePut } from '../lib/cache';
import { sha256Hex } from '../lib/crypto';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { ensureBootstrapOwner } from '../auth/session';
import { sendOrgInviteEmail } from '../mail';
import { withScriptLock } from '../lib/lock';
import {
  accessFor,
  accessWith,
  appRemovals,
  enabledApps,
  exceptionsToDb,
  levelToDb,
  memberAppExceptions,
  profileAccessOf,
  orgRoleOf,
  requireOrgAccess,
  requireAppRole,
  requireOrgManager,
  roleToDb,
  type OrgAccess,
} from './access';

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pt-BR');
const now = () => new Date().toISOString();

/* ------------------------------------------------------------ Organizações */

function toOrganization({ org, role, canManage, appRoles, blockedApps }: OrgAccess): Organization {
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
    appRemovals: appRemovals(org),
    appRoles,
    // Só os instalados interessam ao menu.
    blockedApps: blockedApps.filter((app) => enabledApps(org).includes(app)),
  };
}

/**
 * Instala/desinstala (admin da org ou OWNER/ADMIN global). Grava sempre no modelo novo (instalados). Quem sai agora
 * ganha prazo de remoção (APP_REMOVAL_DAYS); quem volta perde o prazo e reencontra os dados. App com prazo vencido está
 * sendo apagado (orgs/purge.ts): só volta quando a limpeza terminar. App já desligado no modelo antigo não ganha prazo
 * (na época, os dados ficavam).
 */
export async function setOrgApps(session: AuthSession, orgId: string, apps: AppId[]): Promise<Organization> {
  await requireOrgManager(session, orgId);
  return withScriptLock(async () => {
    const access = await requireOrgManager(session, orgId);
    const org = access.org;
    const before = new Set(enabledApps(org));
    const on = new Set(apps);
    // App que chega agora leva junto o que ele precisa (ex.: Desempenho → RH).
    for (const id of [...on]) if (!before.has(id)) for (const need of APP_REQUIRES[id] ?? []) on.add(need);
    const removals = appRemovals(org);
    const at = Date.now();
    for (const app of APPS) {
      if (on.has(app.id)) {
        const due = removals[app.id];
        if (due && Date.parse(due) <= at) throw new PublicError('Os dados deste app estão sendo apagados. Tente de novo em alguns minutos.');
        delete removals[app.id];
      } else if (before.has(app.id)) {
        removals[app.id] = new Date(at + APP_REMOVAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
      }
    }
    await updateOrgRow(org, {
      apps_modelo: '2',
      apps_instalados: APPS.filter((app) => on.has(app.id)).map((app) => app.id).join(','),
      apps_remocao: JSON.stringify(removals),
      atualizado_em: now(),
      atualizado_por: session.user.email,
    });
    return toOrganization(access);
  }, appsLock(orgId));
}

/** Trava dos apps da org: instalar/desinstalar e a limpeza (orgs/purge.ts) não se cruzam. */
export const appsLock = (orgId: string) => `apps.${orgId}`;

const isComplete = (row: OrgRow | ProjectRow) => !!(row.data.id && row.data.nome && row.data.chave);

export async function listOrganizations(session: AuthSession): Promise<Organization[]> {
  const global = isGlobalManager(session.user.role);
  const mine = new Map((await listMembershipsOf(session.user.email)).map((m) => [m.data.org_id, m] as const));
  let rows: OrgRow[];
  if (global) rows = await listOrgRows();
  else rows = (await Promise.all([...mine.keys()].map((id) => findOrgById(id)))).filter((o): o is OrgRow => !!o);
  // Perfis de acesso dos meus vínculos (um por org, no máximo).
  const profileIds = [...new Set([...mine.values()].map((m) => m.data.perfil_id).filter(Boolean))];
  const profiles = new Map((await Promise.all(profileIds.map((id) => accessProfiles.byId(id)))).filter((p): p is AccessProfileRow => !!p).map((p) => [p.data.id, p] as const));
  return rows
    .filter((org) => isComplete(org) && !org.data.excluida_em)
    .map((org) => {
      const member = mine.get(org.data.id) ?? null;
      const profile = member?.data.perfil_id ? profiles.get(member.data.perfil_id) : undefined;
      return accessWith(session, org, member, profile && profile.data.org_id === org.data.id ? profileAccessOf(profile) : null);
    })
    .filter((access): access is OrgAccess => !!access)
    .map(toOrganization)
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
      apps_modelo: '2', // org nova nasce sem apps: instala na loja o que for usar
      apps_instalados: '',
      apps_remocao: '',
      excluida_em: '',
      excluida_por: '',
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

/**
 * Exclui a organização inteira (quem gerencia a org). Some para todos na hora; os dados (todos os apps, membros,
 * anexos e arquivos, canais ao vivo, notificações) são apagados em seguida e, o que não der tempo, pela limpeza
 * agendada (`purgeApps`). Sem volta. `confirmKey`: a chave da org digitada pela pessoa.
 */
export async function deleteOrganization(session: AuthSession, orgId: string, confirmKey: string): Promise<void> {
  const access = await requireOrgManager(session, orgId);
  if (confirmKey.trim().toUpperCase() !== access.org.data.chave.toUpperCase()) {
    throw new PublicError(`Para confirmar, digite a chave da organização (${access.org.data.chave}).`);
  }
  await withScriptLock(async () => {
    const org = await findOrgById(orgId);
    if (!org || org.data.excluida_em) return;
    await updateOrgRow(org, { excluida_em: now(), excluida_por: session.user.email });
  }, appsLock(orgId));
  // Começa a apagar já (orgs pequenas somem de uma vez); o resto fica para a rodada agendada.
  await purgeDeletedOrg(orgId, { budgetMs: 20_000 }).catch((error) => console.warn('[deleteOrganization] limpeza continua depois', error));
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
        name: memberName(user ?? null, email),
        role: orgRoleOf(m),
        apps: memberAppExceptions(m),
        profileId: m.data.perfil_id || null,
        active: !!user && isUserActive(user),
        pending: !!user && user.data.senha_definida !== 'SIM',
      };
    })
    .sort(byName);
}

/** Cadastros novos (gente que ainda não estava no Zunogrid) por org por dia. */
const NEW_USERS_PER_DAY = 20;
const NEW_USERS_WINDOW_S = 86_400;
/** Avisos de convite por destinatário: mesmos limites do "Esqueci a senha". */
const INVITE_COOLDOWN_S = 30;
const INVITES_PER_HOUR = 5;

const memberName = (user: UserRow | null, email: string) => user?.data.nome || email.split('@')[0]!;

/**
 * Avisa por e-mail quem entrou na org (com o primeiro acesso, se ainda não tem senha). Por destinatário: 30 s entre
 * avisos e 5 por hora (acima disso não manda, em silêncio). Falha no envio só vai para o log: o vínculo fica.
 */
async function notifyMember(session: AuthSession, org: OrgRow, user: UserRow): Promise<void> {
  const id = sha256Hex(user.data.email.toLowerCase());
  const cooldown = `convite-org:${id}`;
  const hourly = `convite-org-hora:${id}`;
  if (await cacheGet(cooldown)) return;
  if (Number((await cacheGet(hourly)) ?? '0') >= INVITES_PER_HOUR) return;
  await cachePut(cooldown, '1', INVITE_COOLDOWN_S);
  await cacheIncrement(hourly, 3600);
  try {
    await sendOrgInviteEmail({
      to: user.data.email,
      name: user.data.nome,
      orgName: org.data.nome,
      invitedBy: session.user.name || session.user.email,
      firstAccess: user.data.senha_definida !== 'SIM',
    });
  } catch (error) {
    console.error('[setOrgMember] falha ao avisar por e-mail', error);
  }
}

/** Recusa tirar o último admin da org (quem é OWNER/ADMIN global pode: continua enxergando tudo). Chame sob membersLock. */
async function keepOneAdmin(session: AuthSession, orgId: string, member: MemberRow | null, nextRole: OrgRole | null): Promise<void> {
  if (isGlobalManager(session.user.role) || !member || orgRoleOf(member) !== 'ADMIN' || nextRole === 'ADMIN') return;
  // Só conta admin que consegue entrar: desativado não segura a org.
  const [rows, users] = await Promise.all([listOrgMemberRows(orgId), listUserRows()]);
  const active = new Set(users.filter(isUserActive).map((u) => u.data.email.toLowerCase()));
  const others = rows.filter((m) => orgRoleOf(m) === 'ADMIN' && m.data.email !== member.data.email && active.has(m.data.email.toLowerCase()));
  if (!others.length) throw new PublicError('Não dá para tirar o último administrador da organização. Promova outra pessoa antes.');
}

/** Trava dos vínculos da org: a conta de admins e a gravação andam juntas. */
const membersLock = (orgId: string) => `membros.${orgId}`;

/** Cadastro no Zunogrid para quem ainda não tem (até 20 por org por dia). Dado de fora da org: trava própria. */
async function createUserFor(session: AuthSession, orgId: string, input: OrgMemberInput): Promise<UserRow> {
  return withScriptLock(async () => {
    await ensureBootstrapOwner(input.email); // e-mail de OWNER_EMAILS nasce OWNER, mesmo cadastrado pela org
    const again = await findUserByEmail(input.email);
    if (again) return again;
    const key = `novos-usuarios:${orgId}`;
    if (Number((await cacheGet(key)) ?? '0') >= NEW_USERS_PER_DAY) {
      throw new PublicError(`Esta organização já cadastrou ${NEW_USERS_PER_DAY} pessoas novas hoje. Tente amanhã ou fale com o administrador do Zunogrid.`);
    }
    await cacheIncrement(key, NEW_USERS_WINDOW_S);
    const at = now();
    return insertUser({
      email: input.email,
      nome: input.name || input.email.split('@')[0]!,
      papel: '',
      ativo: 'SIM',
      criado_em: at,
      criado_por: session.user.email,
      atualizado_em: at,
    });
  }, 'usuarios');
}

/**
 * Põe (ou atualiza) alguém na org. E-mail que ainda não está no Zunogrid ganha cadastro e convite de primeiro acesso
 * (até 20 por org por dia); quem já existe recebe um aviso. Desativado não entra.
 */
export async function setOrgMember(session: AuthSession, orgId: string, input: OrgMemberInput): Promise<OrgMember> {
  const { org } = await requireOrgManager(session, orgId);
  const papel = roleToDb(input.role);
  const apps = exceptionsToDb(input.apps);
  if (input.profileId) {
    const profile = await accessProfiles.byId(input.profileId);
    if (!profile || profile.data.org_id !== orgId) throw new PublicError('Perfil de acesso não encontrado.');
  }
  const perfil_id = input.profileId ?? '';
  const known = await findUserByEmail(input.email);
  if (known && !isUserActive(known)) throw new PublicError('Este usuário está desativado. Fale com o administrador do Zunogrid.');
  const { user, added } = await withScriptLock(async () => {
    const existing = await findMember(orgId, input.email);
    await keepOneAdmin(session, orgId, existing, input.role);
    const row = known ?? (await createUserFor(session, orgId, input));
    if (existing) await updateMemberRow(existing, { papel, apps, perfil_id });
    else await insertMember({ org_id: orgId, email: input.email, papel, apps, perfil_id, adicionado_em: now(), adicionado_por: session.user.email });
    return { user: row, added: !existing };
  }, membersLock(orgId));
  if (added) await notifyMember(session, org, user);
  return {
    email: input.email,
    name: memberName(user, input.email),
    role: input.role,
    apps: input.apps,
    profileId: input.profileId,
    active: true,
    pending: user.data.senha_definida !== 'SIM',
  };
}

export async function removeOrgMember(session: AuthSession, orgId: string, email: string): Promise<void> {
  await requireOrgManager(session, orgId);
  await withScriptLock(async () => {
    const member = await findMember(orgId, email);
    await keepOneAdmin(session, orgId, member, null);
    if (member) await deleteMemberRows([member]);
  }, membersLock(orgId));
}

/* --------------------------------------------------------- Perfis de acesso */

function toProfile(row: AccessProfileRow, members: MemberRow[]): AccessProfile {
  const access = profileAccessOf(row);
  return {
    id: row.data.id,
    name: row.data.nome,
    description: row.data.descricao,
    defaultAccess: access.defaultAccess,
    apps: access.apps,
    members: members.filter((m) => m.data.perfil_id === row.data.id).length,
  };
}

export async function listAccessProfiles(session: AuthSession, orgId: string): Promise<AccessProfile[]> {
  await requireOrgManager(session, orgId);
  const [rows, members] = await Promise.all([accessProfiles.list(orgId), listOrgMemberRows(orgId)]);
  return rows.map((r) => toProfile(r, members)).sort(byName);
}

export async function saveAccessProfile(session: AuthSession, orgId: string, input: AccessProfileInput): Promise<AccessProfile> {
  await requireOrgManager(session, orgId);
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > ACCESS_PROFILE_LIMITS.name) throw new PublicError(`Nome do perfil de 2 a ${ACCESS_PROFILE_LIMITS.name} caracteres.`);
  const description = input.description.trim();
  if (description.length > ACCESS_PROFILE_LIMITS.description) throw new PublicError(`Descrição com no máximo ${ACCESS_PROFILE_LIMITS.description} caracteres.`);
  const cols = { nome: name, descricao: description, padrao: levelToDb(input.defaultAccess), apps: exceptionsToDb(input.apps), atualizado_em: now() };
  const id = await withScriptLock(async () => {
    const rows = await accessProfiles.list(orgId);
    if (rows.some((r) => r.data.nome.toLowerCase() === name.toLowerCase() && r.data.id !== input.id)) throw new PublicError(`Já existe o perfil "${name}".`);
    if (input.id) {
      const row = rows.find((r) => r.data.id === input.id);
      if (!row) throw new PublicError('Perfil de acesso não encontrado.');
      await accessProfiles.update(row, cols);
      return row.data.id;
    }
    if (rows.length >= ACCESS_PROFILE_LIMITS.perOrg) throw new PublicError(`No máximo ${ACCESS_PROFILE_LIMITS.perOrg} perfis por organização.`);
    const newId = uuid();
    await accessProfiles.insert({ id: newId, org_id: orgId, ...cols, criado_em: now() });
    return newId;
  }, membersLock(orgId));
  return toProfile((await accessProfiles.byId(id))!, await listOrgMemberRows(orgId));
}

/** Excluir: quem usava fica sem perfil (volta ao papel padrão do vínculo). */
export async function deleteAccessProfile(session: AuthSession, orgId: string, profileId: string): Promise<void> {
  await requireOrgManager(session, orgId);
  await withScriptLock(async () => {
    const row = await accessProfiles.byId(profileId);
    if (!row || row.data.org_id !== orgId) throw new PublicError('Perfil de acesso não encontrado.');
    for (const m of (await listOrgMemberRows(orgId)).filter((m) => m.data.perfil_id === profileId)) await updateMemberRow(m, { perfil_id: '' });
    await accessProfiles.remove([row]);
  }, membersLock(orgId));
}

/** Reenvia o convite de primeiro acesso (mesmos limites do aviso: acima deles, ignora em silêncio). */
export async function reinviteOrgMember(session: AuthSession, orgId: string, email: string): Promise<void> {
  const { org } = await requireOrgManager(session, orgId);
  const [member, user] = await Promise.all([findMember(orgId, email), findUserByEmail(email)]);
  if (!member || !user) throw new PublicError('Esta pessoa não é membro da organização.');
  if (user.data.senha_definida === 'SIM') throw new PublicError('Esta pessoa já definiu a senha.');
  if (!isUserActive(user)) throw new PublicError('Este usuário está desativado. Fale com o administrador do Zunogrid.');
  await notifyMember(session, org, user);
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
  requireAppRole({ appRole: (await requireOrgAccess(session, orgId)).appRoles.projetos }, 'ADMIN');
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
      kanban_colunas: '',
      kanban_tipos: '',
      kanban_marcadores: '',
      kanban_seq: '0',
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
  requireAppRole({ appRole: access.appRoles.projetos }, 'ADMIN');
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
