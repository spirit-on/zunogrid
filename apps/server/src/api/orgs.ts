import { isAppId, type AppId, type OrgMemberInput, type ServerImpl } from '@smarthub/shared';
import { requireRole, requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as orgs from '../orgs/service';
import { parseEntityInput } from './entity-input';
import { expose } from './expose';
import { requireEmail, requireObject, requireString } from './validate';

const GLOBAL_MANAGERS = ['OWNER', 'ADMIN'] as const;
const requireId = (value: unknown, what: string) => requireString(value, `${what} não encontrado(a).`, 100);

function parseMemberInput(value: unknown): OrgMemberInput {
  const data = requireObject(value);
  if (data.role !== 'ADMIN' && data.role !== 'MEMBER') throw new PublicError('Papel inválido.');
  return { email: requireEmail(data.email), role: data.role };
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
  | 'setOrgApps'
  | 'listOrgMembers'
  | 'setOrgMember'
  | 'removeOrgMember'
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

  setOrgApps: expose('setOrgApps', async (token, orgId, apps) =>
    orgs.setOrgApps((await requireSession(token)), requireId(orgId, 'Organização'), parseApps(apps)),
  ),

  listOrgMembers: expose('listOrgMembers', async (token, orgId) =>
    orgs.listOrgMembers((await requireSession(token)), requireId(orgId, 'Organização')),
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
