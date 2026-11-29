import {
  HR_ABSENCE_TYPES,
  emptyHrPersonal,
  emptyHrProfessional,
  type AttachmentInfo,
  type AttachmentUpload,
  type HrAbsence,
  type HrCatalogItem,
  type HrPerson,
  type HrPersonal,
  type HrPersonDetail,
  type HrProfessional,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App RH no servidor falso do `pnpm dev` (localStorage). Mesmas regras do servidor, simplificadas. */
const KEY = 'smarthub.mock.hr';

type StoredPerson = Omit<HrPerson, 'contract' | 'skills'> & { orgId: string; contract: NonNullable<HrPerson['contract']>; personal?: HrPersonal; professional?: HrProfessional };
type StoredFile = AttachmentInfo & { personId: string; data: string };
type StoredAbsence = Omit<HrAbsence, 'canDecide' | 'canCancel'> & { orgId: string };
interface State {
  people: StoredPerson[];
  absences: StoredAbsence[];
  catalog?: (HrCatalogItem & { orgId: string })[];
  files?: StoredFile[];
}

type HrMock = Pick<
  ServerApi,
  'getHr' | 'saveHrPerson' | 'getHrPerson' | 'saveHrSelf' | 'saveHrCatalogItem' | 'deleteHrCatalogItem' | 'deleteHrPerson' | 'requestHrAbsence' | 'decideHrAbsence' | 'cancelHrAbsence'
> & {
  ownsFile(id: string): boolean;
  uploadFile(token: string, input: AttachmentUpload): AttachmentInfo;
  downloadFile(token: string, id: string): { name: string; mimeType: string; data: string };
  deleteFile(token: string, id: string): void;
};

export function createHrMock(ctx: MockContext): HrMock {
  const load = () => ctx.load<State>(KEY, { people: [], absences: [] });
  const save = (s: State) => ctx.save(KEY, s);
  const today = () => new Date().toISOString().slice(0, 10);

  function access(token: string, orgId: string) {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('rh')) throw new Error('Organização não encontrada.');
    return { admin: org.appRoles.rh === 'ADMIN', me: session.user.email.toLowerCase() };
  }
  const meOf = (s: State, orgId: string, email: string) => s.people.find((p) => p.orgId === orgId && p.email === email);
  const canDecide = (s: State, a: StoredAbsence, admin: boolean, me: string) => {
    if (admin) return true;
    const mine = meOf(s, a.orgId, me);
    return !!mine && s.people.find((p) => p.id === a.personId)?.managerId === mine.id;
  };
  const details = (s: State, a: StoredAbsence, admin: boolean, me: string) => meOf(s, a.orgId, me)?.id === a.personId || a.requestedBy === me || canDecide(s, a, admin, me);
  const view = (s: State, a: StoredAbsence, admin: boolean, me: string): HrAbsence => {
    const see = details(s, a, admin, me);
    const sensitive = HR_ABSENCE_TYPES.find((t) => t.value === a.type)?.sensitive;
    const { orgId: _o, ...rest } = a;
    return {
      ...rest,
      type: see || !sensitive ? a.type : 'AUSENTE',
      note: see ? a.note : '',
      decisionNote: see ? a.decisionNote : '',
      canDecide: a.status === 'PENDING' && canDecide(s, a, admin, me),
      canCancel: (a.status === 'PENDING' || a.status === 'APPROVED') && a.end >= today() && (a.requestedBy === me || admin),
    };
  };
  const personView = (p: StoredPerson, admin: boolean): HrPerson => {
    const { orgId: _o, personal: _p, professional, ...rest } = p;
    return { ...rest, departmentId: rest.departmentId ?? null, branchId: rest.branchId ?? null, allocations: rest.allocations ?? [], skills: (professional?.skills ?? []).map((k) => k.name), contract: admin ? p.contract : null };
  };
  function personOf(token: string, id: string) {
    const s = load();
    const p = s.people.find((x) => x.id === id);
    if (!p) throw new Error('Pessoa não encontrada.');
    const a = access(token, p.orgId);
    return { s, p, ...a, self: a.admin || (!!p.email && p.email === a.me) };
  }
  const isAbove = (s: State, p: StoredPerson, me: string) => {
    const mine = meOf(s, p.orgId, me);
    for (let m = p.managerId, hops = 0; mine && m && hops < 50; hops++) {
      if (m === mine.id) return true;
      m = s.people.find((x) => x.id === m)?.managerId ?? null;
    }
    return false;
  };
  const detail = (s: State, p: StoredPerson, admin: boolean, me: string, self: boolean): HrPersonDetail => ({
    ...personView(p, admin),
    professional: p.professional ?? emptyHrProfessional(),
    personal: self ? (p.personal ?? emptyHrPersonal()) : null,
    files: self || isAbove(s, p, me) ? (s.files ?? []).filter((f) => f.personId === p.id).map(({ personId: _x, data: _d, ...f }) => f) : null,
    canEditSelf: self,
    canManage: admin,
  });
  function absenceOf(token: string, id: string) {
    const s = load();
    const a = s.absences.find((x) => x.id === id);
    if (!a) throw new Error('Ausência não encontrada.');
    return { s, a, ...access(token, a.orgId) };
  }

  return {
    getHr(token, orgId, year) {
      const { admin, me } = access(token, orgId);
      const s = load();
      const y = String(year);
      return {
        people: s.people.filter((p) => p.orgId === orgId).map((p) => personView(p, admin)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        absences: s.absences
          .filter((a) => a.orgId === orgId && (a.start.startsWith(y) || a.end.startsWith(y)) && (a.status === 'APPROVED' || details(s, a, admin, me)))
          .map((a) => view(s, a, admin, me))
          .sort((a, b) => a.start.localeCompare(b.start)),
        year,
        meId: meOf(s, orgId, me)?.id ?? null,
        catalog: (s.catalog ?? []).filter((c) => c.orgId === orgId).map(({ orgId: _o, ...c }) => c).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        canManage: admin,
      };
    },
    saveHrPerson(token, orgId, input) {
      const { admin } = access(token, orgId);
      if (!admin) throw new Error('Você não tem permissão para fazer isso.');
      if (!input.name.trim()) throw new Error('Preencha o nome.');
      const s = load();
      const email = input.email?.trim().toLowerCase() || null;
      if (email && s.people.some((p) => p.orgId === orgId && p.email === email && p.id !== input.id)) throw new Error('Já existe uma ficha com esse e-mail.');
      const old = s.people.find((p) => p.id === input.id);
      const { personal, professional, ...fields } = input;
      const person: StoredPerson = {
        ...fields,
        id: input.id || crypto.randomUUID(),
        email,
        orgId,
        name: input.name.trim(),
        endDate: input.active ? null : input.endDate,
        personal: personal ?? old?.personal,
        professional: professional ?? old?.professional,
      };
      s.people = [...s.people.filter((p) => p.id !== person.id), person];
      save(s);
      return personView(person, true);
    },
    getHrPerson(token, personId) {
      const { s, p, admin, me, self } = personOf(token, personId);
      return detail(s, p, admin, me, self);
    },
    saveHrSelf(token, personId, input) {
      const { s, p, admin, me, self } = personOf(token, personId);
      if (!self) throw new Error('Só a própria pessoa ou o Administrador do app edita esta parte da ficha.');
      if (input.professional.links.some((l) => l.url && !/^https:\/\//i.test(l.url))) throw new Error('Links começam com https://');
      p.personal = input.personal;
      p.professional = { ...input.professional, skills: input.professional.skills.filter((k) => k.name.trim()) };
      save(s);
      return detail(s, p, admin, me, self);
    },
    saveHrCatalogItem(token, orgId, input) {
      const { admin } = access(token, orgId);
      if (!admin) throw new Error('Você não tem permissão para fazer isso.');
      if (!input.name.trim()) throw new Error('Preencha o nome.');
      const s = load();
      const list = s.catalog ?? [];
      if (list.some((c) => c.orgId === orgId && c.kind === input.kind && c.name.toLowerCase() === input.name.trim().toLowerCase() && c.id !== input.id)) throw new Error(`Já existe "${input.name.trim()}".`);
      const item = { ...input, id: input.id || crypto.randomUUID(), name: input.name.trim(), orgId };
      s.catalog = [...list.filter((c) => c.id !== item.id), item];
      save(s);
      const { orgId: _o, ...view } = item;
      return view;
    },
    deleteHrCatalogItem(token, itemId) {
      const s = load();
      const item = (s.catalog ?? []).find((c) => c.id === itemId);
      if (!item) throw new Error('Item não encontrado.');
      if (!access(token, item.orgId).admin) throw new Error('Você não tem permissão para fazer isso.');
      if (s.people.some((p) => p.departmentId === itemId || p.branchId === itemId) || (s.catalog ?? []).some((c) => c.parentId === itemId)) throw new Error('Em uso: mude as fichas antes.');
      s.catalog = (s.catalog ?? []).filter((c) => c.id !== itemId);
      save(s);
    },
    ownsFile: (id) => (load().files ?? []).some((f) => f.id === id),
    uploadFile(token, input) {
      const { s, self, me } = personOf(token, input.recordId);
      if (!self) throw new Error('Você não tem permissão para fazer isso.');
      const info: AttachmentInfo = { id: crypto.randomUUID(), name: input.name, mimeType: input.mimeType, size: Math.floor((input.data.length * 3) / 4), uploadedBy: me, uploadedByName: ctx.nameFromEmail(me), uploadedAt: new Date().toISOString() };
      s.files = [...(s.files ?? []), { ...info, personId: input.recordId, data: input.data }];
      save(s);
      return info;
    },
    downloadFile(token, id) {
      const f = (load().files ?? []).find((x) => x.id === id);
      if (!f) throw new Error('Anexo não encontrado.');
      const { s, p, me, self } = personOf(token, f.personId);
      if (!self && !isAbove(s, p, me)) throw new Error('Anexo não encontrado.');
      return { name: f.name, mimeType: f.mimeType, data: f.data };
    },
    deleteFile(token, id) {
      const f = (load().files ?? []).find((x) => x.id === id);
      if (!f) throw new Error('Anexo não encontrado.');
      const { s, self } = personOf(token, f.personId);
      if (!self) throw new Error('Você não tem permissão para fazer isso.');
      s.files = (s.files ?? []).filter((x) => x.id !== id);
      save(s);
    },
    deleteHrPerson(token, personId) {
      const s = load();
      const p = s.people.find((x) => x.id === personId);
      if (!p) throw new Error('Pessoa não encontrada.');
      if (!access(token, p.orgId).admin) throw new Error('Você não tem permissão para fazer isso.');
      s.people = s.people.filter((x) => x.id !== personId).map((x) => (x.managerId === personId ? { ...x, managerId: null } : x));
      s.absences = s.absences.filter((a) => a.personId !== personId);
      save(s);
    },
    requestHrAbsence(token, orgId, input) {
      const { admin, me } = access(token, orgId);
      const s = load();
      const mine = meOf(s, orgId, me);
      const personId = input.personId || mine?.id;
      if (!personId) throw new Error('Você ainda não tem ficha no RH. Peça ao Administrador do app para cadastrar o seu e-mail.');
      if (personId !== mine?.id && !admin) throw new Error('Só o Administrador do app lança ausência para outra pessoa.');
      if (!input.start || !input.end) throw new Error('Informe o início e o fim.');
      if (input.end < input.start) throw new Error('A ausência termina antes de começar.');
      const a: StoredAbsence = {
        id: crypto.randomUUID(),
        orgId,
        personId,
        type: input.type,
        start: input.start,
        end: input.end,
        status: admin ? 'APPROVED' : 'PENDING',
        note: input.note.trim(),
        decisionNote: '',
        requestedBy: me,
        decidedBy: admin ? me : '',
        createdAt: new Date().toISOString(),
      };
      s.absences.push(a);
      save(s);
      return view(s, a, admin, me);
    },
    decideHrAbsence(token, absenceId, approve, note) {
      const { s, a, admin, me } = absenceOf(token, absenceId);
      if (!canDecide(s, a, admin, me)) throw new Error('Só o gestor da pessoa ou o Administrador do app decide.');
      if (a.status !== 'PENDING') throw new Error('Essa ausência já foi decidida.');
      Object.assign(a, { status: approve ? 'APPROVED' : 'DENIED', decisionNote: note.trim(), decidedBy: me });
      save(s);
      return view(s, a, admin, me);
    },
    cancelHrAbsence(token, absenceId) {
      const { s, a, admin, me } = absenceOf(token, absenceId);
      if (!view(s, a, admin, me).canCancel) throw new Error('Essa ausência não pode mais ser cancelada.');
      a.status = 'CANCELED';
      save(s);
      return view(s, a, admin, me);
    },
  };
}
