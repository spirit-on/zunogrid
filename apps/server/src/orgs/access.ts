import { APPS, isGlobalManager, type AppId, type AuthSession, type OrgRole } from '@smarthub/shared';
import { findMember, findOrgById, isUserActive, listOrgMembers, listUserRows, type MemberRow, type OrgRow } from '../db';
import { PublicError } from '../lib/errors';
import { setLockScope } from '../platform/context';

export const orgRoleOf = (row: MemberRow): OrgRole => (row.data.papel.trim().toUpperCase() === 'ADMIN' ? 'ADMIN' : 'MEMBER');

export interface OrgAccess {
  org: OrgRow;
  /** Papel do usuário na organização; null se só enxerga por ser OWNER/ADMIN global. */
  role: OrgRole | null;
  canManage: boolean;
}

/** Mesma mensagem para "não existe" e "não é seu": não revela quais organizações existem. */
const NOT_FOUND = 'Organização não encontrada.';

export async function accessFor(session: AuthSession, org: OrgRow): Promise<OrgAccess | null> {
  return accessWith(session, org, await findMember(org.data.id, session.user.email));
}

function accessWith(session: AuthSession, org: OrgRow, member: MemberRow | null): OrgAccess | null {
  const role = member ? orgRoleOf(member) : null;
  const global = isGlobalManager(session.user.role);
  if (!role && !global) return null;
  setLockScope(org.data.id);
  return { org, role, canManage: global || role === 'ADMIN' };
}

/** Exige que o usuário enxergue a organização (membro ou OWNER/ADMIN global). */
export async function requireOrgAccess(session: AuthSession, orgId: string): Promise<OrgAccess> {
  // As duas leituras juntas: o id do vínculo já sai do id da org pedida.
  const [org, member] = await Promise.all([findOrgById(orgId), findMember(orgId, session.user.email)]);
  const access = org && accessWith(session, org, member);
  if (!access) throw new PublicError(NOT_FOUND);
  return access;
}

/** Exige poder gerenciar a organização (admin dela ou OWNER/ADMIN global). */
export async function requireOrgManager(session: AuthSession, orgId: string): Promise<OrgAccess> {
  const access = await requireOrgAccess(session, orgId);
  if (!access.canManage) throw new PublicError('Você não tem permissão para fazer isso.');
  return access;
}

/** Apps ligados (a org guarda só os desligados, então app novo nasce ligado). */
export function enabledApps(org: OrgRow): AppId[] {
  const off = new Set(org.data.apps_desligados.split(',').map((id) => id.trim().toLowerCase()));
  return APPS.filter((app) => !off.has(app.id)).map((app) => app.id);
}

/** Exige acesso à organização e que o app esteja ligado nela. */
export async function requireOrgApp(session: AuthSession, orgId: string, app: AppId): Promise<OrgAccess> {
  const access = await requireOrgAccess(session, orgId);
  if (!enabledApps(access.org).includes(app)) {
    const name = APPS.find((a) => a.id === app)!.name;
    throw new PublicError(`O app ${name} não está instalado nesta organização.`);
  }
  return access;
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
