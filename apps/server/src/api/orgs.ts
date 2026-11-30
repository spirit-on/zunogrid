import { isAppAccessLevel, isAppId, isAppRole, type AccessProfileInput, type AppId, type AppRoleExceptions, type OrgMemberInput, type ServerImpl } from '@smarthub/shared';
import { requireRole, requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as orgs from '../orgs/service';
import { parseEntityInput } from './entity-input';
import { expose } from './expose';
import { requireEmail, requireObject, requireString } from './validate';

const GLOBAL_MANAGERS = ['OWNER', 'ADMIN'] as const;
const requireId = (value: unknown, what: string) => requireString(value, `${what} não encontrado(a).`, 100);

function parseAppRoles(value: unknown): AppRoleExceptions {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new PublicError('Lista de apps inválida.');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 50 || !entries.every(([app, role]) => isAppId(app) && isAppAccessLevel(role))) throw new PublicError('Lista de apps inválida.');
  return Object.fromEntries(entries) as AppRoleExceptions;
}

function parseMemberInput(value: unknown): OrgMemberInput {
  const data = requireObject(value);
  // 'MEMBER' é o papel de antes (front antigo em cache): vale como Editor.
  const role = data.role === 'MEMBER' ? 'EDITOR' : data.role;
  if (!isAppRole(role)) throw new PublicError('Papel inválido.');
  if (data.name !== undefined && data.name !== null && (typeof data.name !== 'string' || data.name.length > 80)) throw new PublicError('Nome inválido.');
  const name = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g, ' ') : '';
  const profileId = data.profileId === undefined || data.profileId === null || data.profileId === '' ? null : requireId(data.profileId, 'Perfil');
  return { email: requireEmail(data.email), name, role, apps: parseAppRoles(data.apps), profileId };
}

function parseProfile(value: unknown): AccessProfileInput {
  const data = requireObject(value);
  const text = (v: unknown, max: number) => {
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string' || v.length > max) throw new PublicError('Requisição inválida.');
    return v;
  };
  if (!isAppAccessLevel(data.defaultAccess)) throw new PublicError('Acesso padrão inválido.');
  return { id: data.id ? requireId(data.id, 'Perfil') : null, name: text(data.name, 500), description: text(data.description, 2000), defaultAccess: data.defaultAccess, apps: parseAppRoles(data.apps) };
}

function parseApps(value: unknown): AppId[] {
  if (!Array.isArray(value) || value.length > 50 || !value.every(isAppId)) throw new PublicError('Lista de apps inválida.');
  return [...new Set(value)];
}

type OrgsApi = Pick<
  ServerImpl,
  | 'listOrganizations'
  | 'createOrganization'
  | 'updateOrganization'
  | 'deleteOrganization'
  | 'setOrgApps'
  | 'listOrgMembers'
  | 'setOrgMember'
  | 'removeOrgMember'
  | 'reinviteOrgMember'
  | 'listAccessProfiles'
  | 'saveAccessProfile'
  | 'deleteAccessProfile'
  | 'listProjects'
  | 'createProject'
  | 'updateProject'
>;

/** Regras de acesso: ver apps/server/src/orgs/access.ts. */
export const orgsApi: OrgsApi = {
  listOrganizations: expose('listOrganizations', async (token) => orgs.listOrganizations((await requireSession(token)))),

  createOrganization: expose('createOrganization', async (token, input) => {
    const session = await requireSession(token);
    requireRole(session, GLOBAL_MANAGERS);
    return orgs.createOrganization(session, parseEntityInput(input));
  }),

  updateOrganization: expose('updateOrganization', async (token, orgId, input) => {
    const session = await requireSession(token);
    requireRole(session, GLOBAL_MANAGERS);
    return orgs.updateOrganization(session, requireId(orgId, 'Organização'), parseEntityInput(input));
  }),

  deleteOrganization: expose('deleteOrganization', async (token, orgId, confirmKey) => {
    if (typeof confirmKey !== 'string' || confirmKey.length > 20) throw new PublicError('Requisição inválida.');
    return orgs.deleteOrganization(await requireSession(token), requireId(orgId, 'Organização'), confirmKey);
  }),

  setOrgApps: expose('setOrgApps', async (token, orgId, apps) =>
    orgs.setOrgApps((await requireSession(token)), requireId(orgId, 'Organização'), parseApps(apps)),
  ),

  listOrgMembers: expose('listOrgMembers', async (token, orgId) =>
    orgs.listOrgMembers((await requireSession(token)), requireId(orgId, 'Organização')),
  ),

  listAccessProfiles: expose('listAccessProfiles', async (token, orgId) => orgs.listAccessProfiles(await requireSession(token), requireId(orgId, 'Organização'))),
  saveAccessProfile: expose('saveAccessProfile', async (token, orgId, input) => orgs.saveAccessProfile(await requireSession(token), requireId(orgId, 'Organização'), parseProfile(input))),
  deleteAccessProfile: expose('deleteAccessProfile', async (token, orgId, profileId) =>
    orgs.deleteAccessProfile(await requireSession(token), requireId(orgId, 'Organização'), requireId(profileId, 'Perfil')),
  ),
  reinviteOrgMember: expose('reinviteOrgMember', async (token, orgId, email) =>
    orgs.reinviteOrgMember((await requireSession(token)), requireId(orgId, 'Organização'), requireEmail(email)),
  ),

  setOrgMember: expose('setOrgMember', async (token, orgId, input) =>
    orgs.setOrgMember((await requireSession(token)), requireId(orgId, 'Organização'), parseMemberInput(input)),
  ),

  removeOrgMember: expose('removeOrgMember', async (token, orgId, email) =>
    orgs.removeOrgMember((await requireSession(token)), requireId(orgId, 'Organização'), requireEmail(email)),
  ),

  listProjects: expose('listProjects', async (token, orgId) =>
    orgs.listProjects((await requireSession(token)), requireId(orgId, 'Organização')),
  ),

  createProject: expose('createProject', async (token, orgId, input) =>
    orgs.createProject((await requireSession(token)), requireId(orgId, 'Organização'), parseEntityInput(input)),
  ),

  updateProject: expose('updateProject', async (token, projectId, input) =>
    orgs.updateProject((await requireSession(token)), requireId(projectId, 'Projeto'), parseEntityInput(input)),
  ),
};
