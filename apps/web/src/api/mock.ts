import {
  APP_IDS,
  APP_REMOVAL_DAYS,
  APPS,
  TAG_COLORS,
  documentError,
  onlyDigits,
  cleanInstagram,
  type Contact,
  type ContactInput,
  type ContactTag,
  ENTITY_KEY_PATTERN,
  SESSION_EXPIRED_MESSAGE,
  isGlobalManager,
  type AuthSession,
  type CurrentUser,
  type ManagedUser,
  type PasswordLoginInput,
  type EntityInput,
  type OrgMember,
  type OrgRole,
  type AccessProfile,
  type AppAccessLevel,
  type AppId,
  type AppRole,
  type AppRoleExceptions,
  type Organization,
  type Project,
  type ServerApi,
  type UserRole,
} from '@smarthub/shared';
import { createCrmMock, type MockContext } from './mock-crm';
import { createWheelsMock } from './mock-wheels';
import { createChatMock } from './mock-chat';
import { createMeetMock } from './mock-meet';
import { createKanbanMock } from './mock-kanban';
import { createOkrsMock } from './mock-okrs';
import { createHrMock } from './mock-hr';
import { createProfileMock } from './mock-profile';
import { createPerformanceMock } from './mock-performance';
import { createNotificationsMock } from './mock-notifications';
import { createAgendaMock } from './mock-agenda';
import { createFlowMock } from './mock-flow';
import { createDocsMock } from './mock-docs';
import { createRetroMock } from './mock-retro';
import { createPokerMock } from './mock-poker';
import { mockCheckPassword, mockLockOf, mockUnlock } from './mock-login';
import { createLiveMock } from './mock-live';
import { createQuizMock } from './mock-quiz';

/**
 * Servidor falso usado no `pnpm dev` (sem Firebase). Estado em localStorage.
 *
 * Credenciais de teste:
 *   - e-mail: qualquer um   senha: senha1234
 *   - papel global pelo e-mail: contém "membro" → MEMBER; contém "admin" → ADMIN; senão → OWNER
 *   - código de redefinição: 123456
 *   - qualquer e-mail pode ser adicionado como membro de organização
 *
 * Imita as regras do servidor real, mas a fonte da verdade são os testes de apps/server/test — se divergir,
 * o servidor manda.
 */
const MOCK_PASSWORD = 'senha1234';
const MOCK_RESET_CODE = '123456';
const SESSION_HOURS = 8;
const KEYS = {
  sessions: 'smarthub.mock.sessions',
  orgs: 'smarthub.mock.orgs',
  members: 'smarthub.mock.members',
  projects: 'smarthub.mock.projects',
  contacts: 'smarthub.mock.contacts',
  tags: 'smarthub.mock.contact-tags',
  users: 'smarthub.mock.users',
};

type StoredContact = Omit<Contact, 'companyName'>;

/** `appsOn` = modelo novo (org nasce sem apps); sem ele, o antigo (`appsOff`, as orgs de exemplo). `removals`: app → quando apagar. */
type StoredOrg = Omit<Organization, 'myRole' | 'canManage' | 'apps' | 'appRoles' | 'appRemovals' | 'blockedApps'> & {
  appsOff?: string[];
  appsOn?: string[];
  removals?: Partial<Record<AppId, string>>;
};

const installedOf = (org: StoredOrg) =>
  APPS.filter((a) => (org.appsOn ? org.appsOn.includes(a.id) : !(org.appsOff ?? []).includes(a.id))).map((a) => a.id);
type StoredMember = { orgId: string; email: string; role: OrgRole | 'MEMBER'; apps?: AppRoleExceptions; profileId?: string | null };
type StoredProfile = Omit<AccessProfile, 'members'> & { orgId: string };
const PROFILES_KEY = 'smarthub.mock.access-profiles';

/** Vínculo da pessoa na org. E-mail com "leitor" é Leitor em toda org (para ver as telas sem botões no dev). */
function memberOf(orgId: string, email: string): { role: OrgRole; apps: AppRoleExceptions; profileId: string | null } | null {
  const m = load<StoredMember[]>(KEYS.members, []).find((x) => x.orgId === orgId && x.email === email);
  if (m) return { role: m.role === 'MEMBER' ? 'EDITOR' : m.role, apps: m.apps ?? {}, profileId: m.profileId ?? null };
  return email.includes('leitor') ? { role: 'VIEWER', apps: {}, profileId: null } : null;
}

function load<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

const roleFor = (email: string): UserRole =>
  email.includes('membro') || email.includes('leitor') ? 'MEMBER' : email.includes('admin') ? 'ADMIN' : 'OWNER';

const nameFromEmail = (email: string) => {
  const local = email.split('@')[0] ?? email;
  return local.charAt(0).toUpperCase() + local.slice(1);
};

function openSession(user: Omit<CurrentUser, 'role'>): AuthSession {
  const session: AuthSession = {
    token: `mock-${crypto.randomUUID()}`,
    user: { ...user, role: roleFor(user.email) },
    expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString(),
  };
  save(KEYS.sessions, { ...load<Record<string, AuthSession>>(KEYS.sessions, {}), [session.token]: session });
  return session;
}

function findSession(token: string): AuthSession | null {
  const session = load<Record<string, AuthSession>>(KEYS.sessions, {})[token];
  if (!session || Date.parse(session.expiresAt) < Date.now()) return null;
  // Sessões salvas antes dos papéis existirem não têm `role`.
  return { ...session, user: { ...session.user, role: roleFor(session.user.email) } };
}

function requireSession(token: string): AuthSession {
  const session = findSession(token);
  if (!session) throw new Error(SESSION_EXPIRED_MESSAGE);
  return session;
}

const DENIED = 'Você não tem permissão para fazer isso.';
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pt-BR');

function view(session: AuthSession, org: StoredOrg): Organization | null {
  const member = memberOf(org.id, session.user.email);
  const global = isGlobalManager(session.user.role);
  if (!member && !global) return null;
  const { appsOff: _off, appsOn: _on, removals = {}, ...data } = org;
  void _off;
  void _on;
  const all = global || member?.role === 'ADMIN';
  // Como o servidor: exceção do membro > exceção do perfil > padrão do perfil > papel do membro.
  const profile = member?.profileId ? load<StoredProfile[]>(PROFILES_KEY, []).find((p) => p.id === member.profileId) : undefined;
  const levelOf = (id: AppId): AppAccessLevel => (all ? 'ADMIN' : (member!.apps[id] ?? profile?.apps[id] ?? profile?.defaultAccess ?? member!.role));
  const installed = installedOf(org);
  return {
    ...data,
    myRole: member?.role ?? null,
    canManage: all,
    apps: installed,
    appRemovals: removals,
    appRoles: Object.fromEntries(APP_IDS.map((id) => [id, levelOf(id) === 'NONE' ? 'VIEWER' : levelOf(id)])) as Record<AppId, AppRole>,
    blockedApps: installed.filter((id) => levelOf(id) === 'NONE'),
  };
}

function requireOrg(token: string, orgId: string, manage = false): { session: AuthSession; org: Organization } {
  const session = requireSession(token);
  const stored = load<StoredOrg[]>(KEYS.orgs, []).find((o) => o.id === orgId);
  const org = stored && view(session, stored);
  if (!org) throw new Error('Organização não encontrada.');
  if (manage && !org.canManage) throw new Error(DENIED);
  return { session, org };
}

function checkKey(taken: { id: string; key: string }[], key: string, what: string, exceptId?: string) {
  if (!new RegExp(ENTITY_KEY_PATTERN).test(key)) {
    throw new Error('A chave deve começar com letra e ter de 2 a 10 letras ou números, sem espaços.');
  }
  if (taken.some((t) => t.key === key && t.id !== exceptId)) throw new Error(`Já existe ${what} com a chave ${key}. Escolha outra.`);
}

const clean = (input: EntityInput) => ({ name: input.name.trim().replace(/\s+/g, ' '), key: input.key.trim().toUpperCase(), logo: input.logo });

function requireContactsApp(token: string, orgId: string, manage = false) {
  const access = requireOrg(token, orgId, manage);
  if (!access.org.apps.includes('contatos')) throw new Error('O app Contatos não está instalado nesta organização.');
  return access;
}

function withCompany(contact: StoredContact): Contact {
  const company = contact.companyId ? load<StoredContact[]>(KEYS.contacts, []).find((c) => c.id === contact.companyId) : undefined;
  return { ...contact, companyName: company?.name ?? null };
}

/** Mesma normalização/validação do servidor (o essencial). */
function cleanContact(orgId: string, input: ContactInput): Omit<StoredContact, 'id' | 'organizationId' | 'createdAt' | 'updatedAt'> {
  const name = input.name.trim();
  if (name.length < 2) throw new Error('O nome precisa ter pelo menos 2 caracteres.');
  const email = input.email.trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('E-mail inválido.');
  const document = onlyDigits(input.document);
  const docError = documentError(input.kind, document);
  if (docError) throw new Error(docError);
  const zip = onlyDigits(input.zip);
  if (zip && zip.length !== 8) throw new Error('CEP deve ter 8 dígitos.');
  const tags = load<ContactTag[]>(KEYS.tags, []);
  const tagIds: string[] = [];
  for (const raw of input.tags) {
    const tagName = raw.trim();
    if (!tagName) continue;
    let tag = tags.find((t) => t.organizationId === orgId && t.name.toLowerCase() === tagName.toLowerCase());
    if (!tag) {
      tag = { id: crypto.randomUUID(), organizationId: orgId, name: tagName, color: TAG_COLORS[tags.length % (TAG_COLORS.length - 1)]! };
      tags.push(tag);
    }
    if (!tagIds.includes(tag.id)) tagIds.push(tag.id);
  }
  save(KEYS.tags, tags);
  const person = input.kind === 'PERSON';
  let website = input.website.trim();
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  return {
    kind: input.kind,
    name,
    email,
    phone: input.phone.trim(),
    extraPhones: (input.extraPhones ?? []).map((p) => ({ label: p.label.trim(), number: p.number.trim() })).filter((p) => p.number),
    instagram: cleanInstagram(input.instagram ?? ''),
    followers: input.followers ?? null,
    companyId: person ? input.companyId : null,
    jobTitle: person ? input.jobTitle.trim() : '',
    document,
    stateRegistration: person ? '' : input.stateRegistration.trim(),
    municipalRegistration: person ? '' : input.municipalRegistration.trim(),
    website,
    zip,
    street: input.street.trim(),
    number: input.number.trim(),
    complement: input.complement.trim(),
    district: input.district.trim(),
    city: input.city.trim(),
    state: input.state.trim().toUpperCase(),
    country: input.country.trim(),
    tagIds,
    notes: input.notes.trim(),
    photo: input.photo,
  };
}

function findStoredContact(token: string, id: string, manage = false): StoredContact {
  const contact = load<StoredContact[]>(KEYS.contacts, []).find((c) => c.id === id);
  if (!contact) throw new Error('Contato não encontrado.');
  requireContactsApp(token, contact.organizationId, manage);
  return contact;
}

const mockContext: MockContext = {
  load,
  save,
  requireOrg,
  nameFromEmail,
  orgInfo: (orgId) => {
    const org = load<StoredOrg[]>(KEYS.orgs, []).find((o) => o.id === orgId);
    return org ? { name: org.name, logo: org.logo } : null;
  },
  memberEmails: (orgId) => load<StoredMember[]>(KEYS.members, []).filter((m) => m.orgId === orgId).map((m) => m.email),
  contactNames: (orgId) => new Map(load<StoredContact[]>(KEYS.contacts, []).filter((c) => c.organizationId === orgId).map((c) => [c.id, c.name] as const)),
};
const crmMock = createCrmMock(mockContext);
const wheelsMock = createWheelsMock(mockContext);
export const docsMock = createDocsMock(mockContext);
export const chatMock = createChatMock(mockContext);
const meetMock = createMeetMock(mockContext);
const kanbanMock = createKanbanMock(mockContext);
const okrsMock = createOkrsMock(mockContext);
const hrMock = createHrMock(mockContext);
const profileMock = createProfileMock(mockContext);
const performanceMock = createPerformanceMock(mockContext);
const notificationsMock = createNotificationsMock(mockContext);
const agendaMock = createAgendaMock(mockContext);
const flowMock = createFlowMock(mockContext, () => mockServer);
const retroMock = createRetroMock(mockContext);
const pokerMock = createPokerMock(mockContext);
const liveMock = createLiveMock(mockContext);
const quizMock = createQuizMock(mockContext, liveMock);

/** Mock do servidor; `loginWithPassword` faz o papel do Firebase Auth. */
export const mockServer: ServerApi & { loginWithPassword(input: PasswordLoginInput): AuthSession } = {
  ...crmMock,
  ...wheelsMock,
  ...retroMock,
  ...pokerMock,
  ...quizMock,
  ...chatMock,
  ...meetMock,
  ...kanbanMock,
  ...okrsMock,
  ...hrMock,
  ...profileMock,
  ...performanceMock,
  ...notificationsMock,
  ...agendaMock,
  ...flowMock,
  ...liveMock.api,
  listDocItems: docsMock.listDocItems,
  createDocItem: docsMock.createDocItem,
  updateDocItem: docsMock.updateDocItem,
  moveDocItem: docsMock.moveDocItem,
  deleteDocItem: docsMock.deleteDocItem,
  openDocPage: docsMock.openDocPage,
  pushDocUpdate: docsMock.pushDocUpdate,
  pullDocUpdates: docsMock.pullDocUpdates,
  setDocCursor: docsMock.setDocCursor,
  // Imagens das páginas (dono documentos) ficam no mock do Documentos; o resto, no do CRM.
  uploadAttachment: (token, input) =>
    input.owner === 'documentos'
      ? docsMock.uploadImage(token, input)
      : input.owner === 'projetos'
        ? kanbanMock.uploadFile(token, input)
        : input.owner === 'rh'
          ? hrMock.uploadFile(token, input)
          : crmMock.uploadAttachment(token, input),
  downloadAttachment: (token, id) =>
    docsMock.ownsAttachment(id)
      ? docsMock.downloadImage(token, id)
      : kanbanMock.ownsAttachment(id)
        ? kanbanMock.downloadFile(token, id)
        : hrMock.ownsFile(id)
          ? hrMock.downloadFile(token, id)
          : crmMock.downloadAttachment(token, id),
  deleteAttachment: (token, id) => (kanbanMock.ownsAttachment(id) ? kanbanMock.deleteFile(token, id) : hrMock.ownsFile(id) ? hrMock.deleteFile(token, id) : crmMock.deleteAttachment(token, id)),
  listContacts(token, orgId) {
    requireContactsApp(token, orgId);
    return load<StoredContact[]>(KEYS.contacts, [])
      .filter((c) => c.organizationId === orgId)
      .map((c) => {
        const { photo, notes, ...rest } = withCompany(c);
        void notes;
        return { ...rest, hasPhoto: !!photo };
      })
      .sort(byName);
  },
  getContact(token, id) {
    return withCompany(findStoredContact(token, id));
  },
  createContact(token, orgId, input) {
    requireContactsApp(token, orgId);
    const now = new Date().toISOString();
    const contact: StoredContact = { id: crypto.randomUUID(), organizationId: orgId, ...cleanContact(orgId, input), createdAt: now, updatedAt: now };
    save(KEYS.contacts, [...load<StoredContact[]>(KEYS.contacts, []), contact]);
    return withCompany(contact);
  },
  updateContact(token, id, input) {
    const current = findStoredContact(token, id);
    const contacts = load<StoredContact[]>(KEYS.contacts, []);
    if (input.kind === 'PERSON' && current.kind === 'COMPANY') {
      const people = contacts.filter((c) => c.companyId === id).length;
      if (people) throw new Error(`Esta empresa tem ${people} pessoa(s) ligada(s). Desvincule-as antes de mudar o tipo.`);
    }
    const updated: StoredContact = { ...current, ...cleanContact(current.organizationId, input), updatedAt: new Date().toISOString() };
    save(KEYS.contacts, contacts.map((c) => (c.id === id ? updated : c)));
    return withCompany(updated);
  },
  deleteContact(token, id) {
    const current = findStoredContact(token, id);
    const { org } = requireOrg(token, current.organizationId);
    if (!org.canManage) throw new Error('Só administradores da organização podem excluir contatos.');
    save(
      KEYS.contacts,
      load<StoredContact[]>(KEYS.contacts, [])
        .filter((c) => c.id !== id)
        .map((c) => (c.companyId === id ? { ...c, companyId: null } : c)),
    );
  },
  listContactTags(token, orgId) {
    requireContactsApp(token, orgId);
    return load<ContactTag[]>(KEYS.tags, [])
      .filter((t) => t.organizationId === orgId)
      .sort(byName);
  },
  updateContactTag(token, tagId, { name, color }) {
    const tags = load<ContactTag[]>(KEYS.tags, []);
    const tag = tags.find((t) => t.id === tagId);
    if (!tag) throw new Error('Marcador não encontrado.');
    requireContactsApp(token, tag.organizationId, true);
    const clash = tags.find((t) => t.organizationId === tag.organizationId && t.id !== tagId && t.name.toLowerCase() === name.trim().toLowerCase());
    if (clash) throw new Error(`Já existe um marcador chamado "${clash.name}".`);
    const updated = { ...tag, name: name.trim(), color };
    save(KEYS.tags, tags.map((t) => (t.id === tagId ? updated : t)));
    return updated;
  },
  deleteContactTag(token, tagId) {
    const tags = load<ContactTag[]>(KEYS.tags, []);
    const tag = tags.find((t) => t.id === tagId);
    if (!tag) throw new Error('Marcador não encontrado.');
    requireContactsApp(token, tag.organizationId, true);
    save(KEYS.tags, tags.filter((t) => t.id !== tagId));
    save(KEYS.contacts, load<StoredContact[]>(KEYS.contacts, []).map((c) => ({ ...c, tagIds: c.tagIds.filter((t) => t !== tagId) })));
  },

  loginWithPassword({ email, password }) {
    mockCheckPassword(email, password === MOCK_PASSWORD);
    return openSession({ email: email.toLowerCase(), name: nameFromEmail(email) });
  },
  signInWithPassword({ email, password }) {
    mockCheckPassword(email, password === MOCK_PASSWORD);
    return { customToken: `mock:${email.trim().toLowerCase()}` };
  },
  requestPasswordReset() {
    // Silencioso de propósito, como o servidor real.
  },
  resetPassword({ code }) {
    if (code !== MOCK_RESET_CODE) throw new Error('Código inválido ou expirado.');
  },
  getSession(token) {
    return findSession(token);
  },
  logout(token) {
    const sessions = load<Record<string, AuthSession>>(KEYS.sessions, {});
    delete sessions[token];
    save(KEYS.sessions, sessions);
  },
  listUsers(token) {
    const session = requireSession(token);
    if (!isGlobalManager(session.user.role)) throw new Error(DENIED);
    const users = load<ManagedUser[]>(KEYS.users, []);
    const me: ManagedUser = { email: session.user.email, name: session.user.name, role: session.user.role, active: true, passwordSet: true, createdAt: '', lastLoginAt: new Date().toISOString(), lock: null };
    return [me, ...users.filter((u) => u.email !== me.email)].map((u) => ({ ...u, lock: mockLockOf(u.email) })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  },
  saveUser(token, input) {
    const session = requireSession(token);
    if (!isGlobalManager(session.user.role)) throw new Error(DENIED);
    if (input.email === session.user.email) throw new Error('Você não pode desativar nem trocar o próprio papel.');
    if (input.role === 'OWNER' && session.user.role !== 'OWNER') throw new Error('Só um OWNER pode dar o papel de OWNER.');
    const users = load<ManagedUser[]>(KEYS.users, []);
    const old = users.find((u) => u.email === input.email);
    const user: ManagedUser = { passwordSet: false, createdAt: new Date().toISOString(), lastLoginAt: '', ...old, ...input, name: input.name.trim(), lock: mockLockOf(input.email) };
    save(KEYS.users, [...users.filter((u) => u.email !== input.email), user]);
    return user;
  },
  unlockUser(token, email) {
    const session = requireSession(token);
    if (!isGlobalManager(session.user.role)) throw new Error(DENIED);
    const user = load<ManagedUser[]>(KEYS.users, []).find((u) => u.email === email);
    if (!user) throw new Error('Usuário não encontrado.');
    if (user.role === 'OWNER' && session.user.role !== 'OWNER') throw new Error('Só um OWNER pode alterar outro OWNER.');
    mockUnlock(email);
    return { ...user, lock: null };
  },

  listOrganizations(token) {
    const session = requireSession(token);
    return load<StoredOrg[]>(KEYS.orgs, [])
      .map((o) => view(session, o))
      .filter((o): o is Organization => !!o)
      .sort(byName);
  },
  createOrganization(token, input) {
    const session = requireSession(token);
    if (!isGlobalManager(session.user.role)) throw new Error(DENIED);
    const orgs = load<StoredOrg[]>(KEYS.orgs, []);
    const data = clean(input);
    checkKey(orgs, data.key, 'uma organização');
    const now = new Date().toISOString();
    const org: StoredOrg = { id: crypto.randomUUID(), ...data, createdAt: now, updatedAt: now, appsOn: [], removals: {} };
    save(KEYS.orgs, [...orgs, org]);
    return view(session, org)!;
  },
  updateOrganization(token, orgId, input) {
    const session = requireSession(token);
    if (!isGlobalManager(session.user.role)) throw new Error(DENIED);
    const orgs = load<StoredOrg[]>(KEYS.orgs, []);
    const current = orgs.find((o) => o.id === orgId);
    if (!current) throw new Error('Organização não encontrada.');
    const data = clean(input);
    checkKey(orgs, data.key, 'uma organização', orgId);
    const updated = { ...current, ...data, updatedAt: new Date().toISOString() };
    save(KEYS.orgs, orgs.map((o) => (o.id === orgId ? updated : o)));
    return view(session, updated)!;
  },

  deleteOrganization(token, orgId, confirmKey) {
    const { org } = requireOrg(token, orgId, true);
    if (confirmKey.trim().toUpperCase() !== org.key) throw new Error(`Para confirmar, digite a chave da organização (${org.key}).`);
    // No mock, tira a org e os vínculos (os dados dos apps ficam órfãos no localStorage, sem acesso).
    save(KEYS.orgs, load<StoredOrg[]>(KEYS.orgs, []).filter((o) => o.id !== orgId));
    save(KEYS.members, load<StoredMember[]>(KEYS.members, []).filter((m) => m.orgId !== orgId));
  },

  setOrgApps(token, orgId, apps) {
    const { session } = requireOrg(token, orgId, true);
    const orgs = load<StoredOrg[]>(KEYS.orgs, []);
    const current = orgs.find((o) => o.id === orgId)!;
    // Como o servidor: quem sai ganha prazo de remoção; quem volta perde (e reencontra os dados).
    const before = installedOf(current);
    const removals = { ...(current.removals ?? {}) };
    for (const a of APPS) {
      if (apps.includes(a.id)) {
        const due = removals[a.id];
        if (due && Date.parse(due) <= Date.now()) throw new Error('Os dados deste app estão sendo apagados. Tente de novo em alguns minutos.');
        delete removals[a.id];
      } else if (before.includes(a.id)) {
        removals[a.id] = new Date(Date.now() + APP_REMOVAL_DAYS * 86_400_000).toISOString();
      }
    }
    const updated: StoredOrg = { ...current, appsOn: APPS.filter((a) => apps.includes(a.id)).map((a) => a.id), removals };
    save(KEYS.orgs, orgs.map((o) => (o.id === orgId ? updated : o)));
    return view(session, updated)!;
  },

  listOrgMembers(token, orgId) {
    requireOrg(token, orgId, true);
    return load<StoredMember[]>(KEYS.members, [])
      .filter((m) => m.orgId === orgId)
      .map((m): OrgMember => ({
        email: m.email,
        name: nameFromEmail(m.email),
        role: m.role === 'MEMBER' ? 'EDITOR' : m.role,
        apps: m.apps ?? {},
        profileId: m.profileId ?? null,
        active: true,
        pending: m.email.includes('novo'),
      }))
      .sort(byName);
  },
  listAccessProfiles(token, orgId) {
    requireOrg(token, orgId, true);
    const members = load<StoredMember[]>(KEYS.members, []).filter((m) => m.orgId === orgId);
    return load<StoredProfile[]>(PROFILES_KEY, [])
      .filter((p) => p.orgId === orgId)
      .map(({ orgId: _o, ...p }) => ({ ...p, members: members.filter((m) => m.profileId === p.id).length }))
      .sort(byName);
  },
  saveAccessProfile(token, orgId, input) {
    requireOrg(token, orgId, true);
    const name = input.name.trim();
    if (name.length < 2) throw new Error('Nome do perfil de 2 a 60 caracteres.');
    const all = load<StoredProfile[]>(PROFILES_KEY, []);
    if (all.some((p) => p.orgId === orgId && p.name.toLowerCase() === name.toLowerCase() && p.id !== input.id)) throw new Error(`Já existe o perfil "${name}".`);
    const profile: StoredProfile = { id: input.id ?? crypto.randomUUID(), orgId, name, description: input.description.trim(), defaultAccess: input.defaultAccess, apps: input.apps };
    save(PROFILES_KEY, [...all.filter((p) => p.id !== profile.id), profile]);
    const { orgId: _o, ...view } = profile;
    return { ...view, members: load<StoredMember[]>(KEYS.members, []).filter((m) => m.profileId === profile.id).length };
  },
  deleteAccessProfile(token, orgId, profileId) {
    requireOrg(token, orgId, true);
    save(PROFILES_KEY, load<StoredProfile[]>(PROFILES_KEY, []).filter((p) => p.id !== profileId));
    save(KEYS.members, load<StoredMember[]>(KEYS.members, []).map((m) => (m.profileId === profileId ? { ...m, profileId: null } : m)));
  },
  setOrgMember(token, orgId, { email, role, apps, profileId }) {
    requireOrg(token, orgId, true);
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Informe um e-mail válido.');
    const others = load<StoredMember[]>(KEYS.members, []).filter((m) => !(m.orgId === orgId && m.email === normalized));
    save(KEYS.members, [...others, { orgId, email: normalized, role, apps, profileId }]);
    return { email: normalized, name: nameFromEmail(normalized), role, apps, profileId, active: true, pending: normalized.includes('novo') };
  },
  reinviteOrgMember(token, orgId) {
    requireOrg(token, orgId, true);
  },
  removeOrgMember(token, orgId, email) {
    requireOrg(token, orgId, true);
    save(KEYS.members, load<StoredMember[]>(KEYS.members, []).filter((m) => !(m.orgId === orgId && m.email === email)));
  },

  listProjects(token, orgId) {
    requireOrg(token, orgId);
    return load<Project[]>(KEYS.projects, [])
      .filter((p) => p.organizationId === orgId)
      .sort(byName);
  },
  createProject(token, orgId, input) {
    requireOrg(token, orgId, true);
    const projects = load<Project[]>(KEYS.projects, []);
    const data = clean(input);
    checkKey(projects.filter((p) => p.organizationId === orgId), data.key, 'um projeto');
    const now = new Date().toISOString();
    const project: Project = { id: crypto.randomUUID(), organizationId: orgId, ...data, createdAt: now, updatedAt: now };
    save(KEYS.projects, [...projects, project]);
    return project;
  },
  updateProject(token, projectId, input) {
    const projects = load<Project[]>(KEYS.projects, []);
    const current = projects.find((p) => p.id === projectId);
    if (!current) throw new Error('Projeto não encontrado.');
    requireOrg(token, current.organizationId, true);
    const data = clean(input);
    checkKey(projects.filter((p) => p.organizationId === current.organizationId), data.key, 'um projeto', projectId);
    const updated: Project = { ...current, ...data, updatedAt: new Date().toISOString() };
    save(KEYS.projects, projects.map((p) => (p.id === projectId ? updated : p)));
    return updated;
  },
};
