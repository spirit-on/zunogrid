import {
  APP_IDS,
  APPS,
  atLeast,
  isAppId,
  isGlobalManager,
  type AppId,
  type AppAccessLevel,
  type AppRole,
  type AppRoleExceptions,
  type AuthSession,
  type OrgRole,
} from '@smarthub/shared';
import { accessProfiles, findMember, findOrgById, findUserByEmail, isUserActive, listOrgMembers, listUserRows, userRole, type AccessProfileRow, type MemberRow, type OrgRow } from '../db';
import { PublicError } from '../lib/errors';
import { setLockScope } from '../platform/context';

/** Papel no banco (ADMIN/EDITOR/LEITOR) → no código. Vazio ou desconhecido = EDITOR (vínculos antigos). */
const fromDb = (value: string | undefined): AppRole | null => {
  const v = (value ?? '').trim().toUpperCase();
  return v === 'ADMIN' ? 'ADMIN' : v === 'LEITOR' ? 'VIEWER' : v === 'EDITOR' ? 'EDITOR' : null;
};
export const roleToDb = (role: AppRole) => (role === 'VIEWER' ? 'LEITOR' : role);
/** Nível de acesso (papel ou sem acesso) no banco/código. */
const levelFromDb = (value: string | undefined): AppAccessLevel | null => ((value ?? '').trim().toUpperCase() === 'NENHUM' ? 'NONE' : fromDb(value));
export const levelToDb = (level: AppAccessLevel) => (level === 'NONE' ? 'NENHUM' : roleToDb(level));

/** Papel padrão do vínculo. */
export const orgRoleOf = (row: MemberRow): OrgRole => fromDb(row.data.papel) ?? 'EDITOR';

/** Exceções por app do vínculo (ids e papéis desconhecidos ficam de fora). */
export function memberAppExceptions(row: MemberRow): AppRoleExceptions {
  return appLevelsFromDb(row.data.apps);
}

/** JSON `{app: papel}` do banco (vínculo ou perfil) → exceções (ids e valores desconhecidos ficam de fora). */
export function appLevelsFromDb(json: string): AppRoleExceptions {
  let raw: unknown;
  try {
    raw = JSON.parse(json || '{}');
  } catch {
    return {};
  }
  const out: AppRoleExceptions = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [app, value] of Object.entries(raw as Record<string, unknown>)) {
    const level = typeof value === 'string' ? levelFromDb(value) : null;
    if (isAppId(app) && level) out[app] = level;
  }
  return out;
}

export const exceptionsToDb = (apps: AppRoleExceptions) =>
  JSON.stringify(Object.fromEntries(Object.entries(apps).map(([app, level]) => [app, levelToDb(level!)])));

/** Perfil de acesso do vínculo, já lido. */
export interface ProfileAccess {
  defaultAccess: AppAccessLevel;
  apps: AppRoleExceptions;
}
export const profileAccessOf = (row: AccessProfileRow): ProfileAccess => ({ defaultAccess: levelFromDb(row.data.padrao) ?? 'EDITOR', apps: appLevelsFromDb(row.data.apps) });

async function profileFor(orgId: string, member: MemberRow | null): Promise<ProfileAccess | null> {
  if (!member?.data.perfil_id) return null;
  const row = await accessProfiles.byId(member.data.perfil_id);
  return row && row.data.org_id === orgId ? profileAccessOf(row) : null;
}

export interface OrgAccess {
  org: OrgRow;
  /** Papel padrão do usuário na organização; null se só enxerga por ser OWNER/ADMIN global. */
  role: OrgRole | null;
  /** Gerencia a organização (membros, loja de apps): admin da org ou OWNER/ADMIN global. Não vale para os apps. */
  canManage: boolean;
  /** Papel efetivo em cada app. */
  appRoles: Record<AppId, AppRole>;
  /** Apps que o usuário não acessa (perfil ou exceção "sem acesso"). */
  blockedApps: AppId[];
}

export interface AppAccess extends OrgAccess {
  /** Papel efetivo no app pedido. */
  appRole: AppRole;
}

const FORBIDDEN = 'Você não tem permissão para fazer isso.';

/** Exige pelo menos este papel no app. */
export function requireAppRole(access: { appRole: AppRole }, min: AppRole, message = FORBIDDEN): void {
  if (!atLeast(access.appRole, min)) throw new PublicError(message);
}

/**
 * Acesso efetivo: admin da org ou OWNER/ADMIN global → ADMIN em tudo. Senão, por app: a exceção do membro, a exceção do
 * perfil, o padrão do perfil e, sem perfil, o papel padrão do membro. `NONE` = sem acesso (o papel fica Leitor, mas o
 * app está bloqueado).
 */
export function appAccessFor(member: MemberRow | null, global: boolean, profile: ProfileAccess | null): { appRoles: Record<AppId, AppRole>; blockedApps: AppId[] } {
  const role = member ? orgRoleOf(member) : null;
  const all = global || role === 'ADMIN';
  const exceptions = member && !all ? memberAppExceptions(member) : {};
  const appRoles = {} as Record<AppId, AppRole>;
  const blockedApps: AppId[] = [];
  for (const app of APP_IDS) {
    const level: AppAccessLevel = all ? 'ADMIN' : (exceptions[app] ?? profile?.apps[app] ?? profile?.defaultAccess ?? role ?? 'VIEWER');
    if (level === 'NONE') blockedApps.push(app);
    appRoles[app] = level === 'NONE' ? 'VIEWER' : level;
  }
  return { appRoles, blockedApps };
}

/** Pode usar o app nesta org (avisos: quem está sem acesso não recebe notificação dele). */
export async function canUseApp(orgId: string, email: string, app: AppId): Promise<boolean> {
  const [user, member] = await Promise.all([findUserByEmail(email), findMember(orgId, email)]);
  if (user && userRole(user) !== 'MEMBER') return true;
  if (!member) return false;
  return !appAccessFor(member, false, await profileFor(orgId, member)).blockedApps.includes(app);
}

/** Mesma mensagem para "não existe" e "não é seu": não revela quais organizações existem. */
const NOT_FOUND = 'Organização não encontrada.';

export async function accessFor(session: AuthSession, org: OrgRow): Promise<OrgAccess | null> {
  const member = await findMember(org.data.id, session.user.email);
  return accessWith(session, org, member, await profileFor(org.data.id, member));
}

export function accessWith(session: AuthSession, org: OrgRow, member: MemberRow | null, profile: ProfileAccess | null): OrgAccess | null {
  // Excluída: "não existe" para todos (os dados estão sendo apagados).
  if (org.data.excluida_em) return null;
  const role = member ? orgRoleOf(member) : null;
  const global = isGlobalManager(session.user.role);
  if (!role && !global) return null;
  setLockScope(org.data.id);
  return { org, role, canManage: global || role === 'ADMIN', ...appAccessFor(member, global, profile) };
}

/** Exige que o usuário enxergue a organização (membro ou OWNER/ADMIN global). */
export async function requireOrgAccess(session: AuthSession, orgId: string): Promise<OrgAccess> {
  // As duas leituras juntas: o id do vínculo já sai do id da org pedida.
  const [org, member] = await Promise.all([findOrgById(orgId), findMember(orgId, session.user.email)]);
  const access = org && accessWith(session, org, member, await profileFor(orgId, member));
  if (!access) throw new PublicError(NOT_FOUND);
  return access;
}

/** Exige poder gerenciar a organização (admin dela ou OWNER/ADMIN global). */
export async function requireOrgManager(session: AuthSession, orgId: string): Promise<OrgAccess> {
  const access = await requireOrgAccess(session, orgId);
  if (!access.canManage) throw new PublicError(FORBIDDEN);
  return access;
}

const idList = (value: string) => new Set(value.split(',').map((id) => id.trim().toLowerCase()).filter(Boolean));

/**
 * Apps instalados, na ordem do catálogo. Modelo novo (`apps_modelo = 2`): a org guarda os instalados, então app novo
 * nasce desinstalado. Modelo antigo (orgs de antes): guardava só os desligados.
 */
export function enabledApps(org: OrgRow): AppId[] {
  if (org.data.apps_modelo === '2') {
    const on = idList(org.data.apps_instalados);
    return APPS.filter((app) => on.has(app.id)).map((app) => app.id);
  }
  const off = idList(org.data.apps_desligados);
  return APPS.filter((app) => !off.has(app.id)).map((app) => app.id);
}

/** Remoções pendentes (app desinstalado → quando os dados serão apagados). Só ids do catálogo e datas válidas. */
export function appRemovals(org: OrgRow): Partial<Record<AppId, string>> {
  let raw: unknown;
  try {
    raw = JSON.parse(org.data.apps_remocao || '{}');
  } catch {
    return {};
  }
  const out: Partial<Record<AppId, string>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const app of APPS) {
    const at = (raw as Record<string, unknown>)[app.id];
    if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) out[app.id] = at;
  }
  return out;
}

/** Exige acesso à organização e que o app esteja ligado nela. */
export async function requireOrgApp(session: AuthSession, orgId: string, app: AppId): Promise<AppAccess> {
  const access = await requireOrgAccess(session, orgId);
  const name = APPS.find((a) => a.id === app)!.name;
  if (!enabledApps(access.org).includes(app)) throw new PublicError(`O app ${name} não está instalado nesta organização.`);
  if (access.blockedApps.includes(app)) throw new PublicError(`Você não tem acesso ao app ${name} nesta organização.`);
  return { ...access, appRole: access.appRoles[app] };
}

/** Membros ativos da organização: e-mail → nome (para responsáveis, menções, roletas). */
export async function activeMemberNames(orgId: string): Promise<Map<string, string>> {
  const users = new Map((await listUserRows()).map((u) => [u.data.email.toLowerCase(), u] as const));
  const out = new Map<string, string>();
  for (const m of await listOrgMembers(orgId)) {
    const user = users.get(m.data.email.toLowerCase());
    if (user && isUserActive(user)) out.set(user.data.email, user.data.nome || user.data.email.split('@')[0]!);
  }
  return out;
}
