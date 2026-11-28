import {
  DEFAULT_CRM_STAGES,
  DEFAULT_FORM_TEMPLATES,
  DEFAULT_FORM_THEME,
  isGridField,
  type FormTheme,
  FORM_TOKEN_PATTERN,
  type DealFormLink,
  type DealFormStatus,
  type FormAnswer,
  type FormField,
  type FormResponse,
  type FormTemplate,
  type FormTemplateInput,
  type PublicForm,
  addDays,
  todayInBrazil,
  type CrmTaskItem,
  type DealTask,
  type DealTaskInput,
  TAG_COLORS,
  attachmentExtension,
  formatBytes,
  isAllowedAttachment,
  ATTACHMENT_MAX_BASE64,
  type AttachmentInfo,
  type AuthSession,
  type CrmStage,
  type CrmTag,
  type Deal,
  type DealHistoryEntry,
  type DealHistoryKind,
  type DealInput,
  type DealSummary,
  type Organization,
  type ServerApi,
} from '@smarthub/shared';

/** Imitação do CRM e dos anexos no `pnpm dev`. A fonte da verdade são os testes do servidor. */

type StoredDeal = Omit<
  Deal,
  'contactName' | 'referredByName' | 'probability' | 'probabilityIsManual' | 'history' | 'attachments' | 'tasks' | 'forms' | 'openTasks' | 'doneTasks' | 'nextTaskDue'
> & {
  manualProbability: number | null;
};
type StoredStage = CrmStage & { orgId: string };
type StoredHistory = Omit<DealHistoryEntry, 'authorName'> & { dealId: string; orgId: string };
type StoredLink = {
  id: string;
  orgId: string;
  formId: string;
  dealId: string;
  templateName: string;
  description: string;
  fields: FormField[];
  token: string;
  expiresAt: string;
  status: 'OPEN' | 'ANSWERED' | 'CANCELED';
  createdAt: string;
  createdBy: string;
  answeredAt: string;
  answers: FormAnswer[];
  files: { id: string; fieldId: string; name: string }[];
};
type StoredTask = Omit<DealTask, 'assigneeName'> & { orgId: string };
/** `formId`: arquivo enviado pelo link aberto de um formulário (sem oportunidade). */
type StoredAttachment = Omit<AttachmentInfo, 'uploadedByName'> & { orgId: string; dealId: string; formId?: string };
/** `theme`/`cover` opcionais: dados salvos antes de existirem. */
type StoredForm = Omit<FormTemplateInput, 'theme' | 'cover'> & {
  theme?: FormTheme;
  cover?: string | null;
  id: string;
  organizationId: string;
  accepting: boolean;
  token: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
};
type StoredResponse = { id: string; orgId: string; formId: string; linkId: string; dealId: string; answers: FormAnswer[]; submittedAt: string };

const KEYS = {
  stages: 'smarthub.mock.crm-stages',
  deals: 'smarthub.mock.crm-deals',
  history: 'smarthub.mock.crm-history',
  tags: 'smarthub.mock.crm-tags',
  attachments: 'smarthub.mock.attachments',
  tasks: 'smarthub.mock.crm-tasks',
  forms: 'smarthub.mock.forms',
  formLinks: 'smarthub.mock.form-links',
  formResponses: 'smarthub.mock.form-responses',
};

/** Conteúdo dos anexos só em memória (10 MB não cabem no localStorage): some ao recarregar a página. */
const fileData = new Map<string, string>();

export interface MockContext {
  load<T>(key: string, fallback: T): T;
  save(key: string, value: unknown): void;
  requireOrg(token: string, orgId: string, manage?: boolean): { session: AuthSession; org: Organization };
  nameFromEmail(email: string): string;
  orgInfo(orgId: string): { name: string; logo: string | null } | null;
  memberEmails(orgId: string): string[];
  contactNames(orgId: string): Map<string, string>;
}

type CrmMock = Pick<
  ServerApi,
  | 'getCrmBoard'
  | 'getDeal'
  | 'createDeal'
  | 'updateDeal'
  | 'moveDeal'
  | 'setDealPriority'
  | 'deleteDeal'
  | 'addDealTask'
  | 'updateDealTask'
  | 'setDealTaskDone'
  | 'deleteDealTask'
  | 'listCrmTasks'
  | 'listFormTemplates'
  | 'saveFormTemplate'
  | 'deleteFormTemplate'
  | 'setFormAccepting'
  | 'listFormResponses'
  | 'deleteFormResponse'
  | 'createDealFormLink'
  | 'cancelDealFormLink'
  | 'getPublicForm'
  | 'uploadPublicFormFile'
  | 'submitPublicForm'
  | 'addDealNote'
  | 'deleteDealNote'
  | 'saveCrmStages'
  | 'updateCrmTag'
  | 'deleteCrmTag'
  | 'uploadAttachment'
  | 'downloadAttachment'
  | 'deleteAttachment'
>;

export function createCrmMock(ctx: MockContext): CrmMock {
  const { load, save } = ctx;
  const now = () => new Date().toISOString();

  function requireCrm(token: string, orgId: string, manage = false) {
    const access = ctx.requireOrg(token, orgId, manage);
    if (!access.org.apps.includes('crm')) throw new Error('O app CRM não está instalado nesta organização.');
    return access;
  }

  function stagesOf(orgId: string): CrmStage[] {
    let all = load<StoredStage[]>(KEYS.stages, []);
    if (!all.some((s) => s.orgId === orgId)) {
      all = [...all, ...DEFAULT_CRM_STAGES.map((s) => ({ ...s, tasks: [], id: crypto.randomUUID(), orgId }))];
      save(KEYS.stages, all);
    }
    return all.filter((s) => s.orgId === orgId).map(({ orgId: _o, ...s }) => (void _o, { ...s, tasks: s.tasks ?? [] }));
  }

  const tasksOf = (dealId: string) => load<StoredTask[]>(KEYS.tasks, []).filter((t) => t.dealId === dealId);
  const toTask = ({ orgId: _o, ...t }: StoredTask): DealTask => (void _o, { ...t, assigneeName: t.assignee ? ctx.nameFromEmail(t.assignee) : null });
  function sortTasks<T extends DealTask>(list: T[]): T[] {
    return list.sort((a, b) => {
      if (!a.doneAt !== !b.doneAt) return a.doneAt ? 1 : -1;
      if (a.doneAt) return b.doneAt.localeCompare(a.doneAt);
      return (a.due || '9999').localeCompare(b.due || '9999') || a.createdAt.localeCompare(b.createdAt);
    });
  }

  function applyStageTasks(deal: StoredDeal, stage: CrmStage, session: AuthSession) {
    if (!stage.tasks.length || stage.kind === 'WON' || stage.kind === 'LOST') return;
    const all = load<StoredTask[]>(KEYS.tasks, []);
    const open = new Set(all.filter((t) => t.dealId === deal.id && t.stageId === stage.id && !t.doneAt).map((t) => t.title.toLowerCase()));
    const today = todayInBrazil();
    for (const template of stage.tasks) {
      if (open.has(template.title.toLowerCase())) continue;
      all.push({
        id: crypto.randomUUID(),
        orgId: deal.organizationId,
        dealId: deal.id,
        title: template.title,
        kind: template.kind,
        assignee: deal.owners[0] ?? session.user.email,
        due: addDays(today, template.days),
        stageId: stage.id,
        doneAt: '',
        doneBy: '',
        createdAt: now(),
        createdBy: session.user.email,
      });
    }
    save(KEYS.tasks, all);
  }

  function findTask(token: string, taskId: string) {
    const task = load<StoredTask[]>(KEYS.tasks, []).find((t) => t.id === taskId);
    if (!task) throw new Error('Tarefa não encontrada.');
    return { task, ...findDeal(token, task.dealId) };
  }

  function cleanTask(orgId: string, session: AuthSession, deal: StoredDeal, input: DealTaskInput, current = '') {
    const title = input.title.trim();
    if (!title) throw new Error('Descreva a tarefa.');
    const allowed = new Set([...ctx.memberEmails(orgId), session.user.email, ...deal.owners, current]);
    if (input.assignee && !allowed.has(input.assignee)) throw new Error(`${input.assignee} não é membro da organização.`);
    return { title, kind: input.kind, assignee: input.assignee || null, due: input.due };
  }

  function saveTask(task: StoredTask | null, id?: string) {
    const rest = load<StoredTask[]>(KEYS.tasks, []).filter((t) => t.id !== (task?.id ?? id));
    save(KEYS.tasks, task ? [...rest, task] : rest);
  }

  function people(orgId: string, extra: string[]) {
    const emails = new Set([...ctx.memberEmails(orgId), ...extra]);
    return [...emails].map((email) => ({ email, name: ctx.nameFromEmail(email) })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  function summary(d: StoredDeal): DealSummary {
    const stage = stagesOf(d.organizationId).find((s) => s.id === d.stageId);
    const names = ctx.contactNames(d.organizationId);
    const { manualProbability, description: _d, campaign: _c, medium: _m, source: _s, referredById: _r, ...rest } = d;
    void _d, _c, _m, _s, _r;
    return {
      ...rest,
      contactId: d.contactId && names.has(d.contactId) ? d.contactId : null,
      contactName: (d.contactId && names.get(d.contactId)) || null,
      probability: manualProbability ?? stage?.probability ?? 0,
      probabilityIsManual: manualProbability !== null,
      openTasks: tasksOf(d.id).filter((t) => !t.doneAt).length,
      doneTasks: tasksOf(d.id).filter((t) => t.doneAt).length,
      nextTaskDue:
        tasksOf(d.id)
          .filter((t) => !t.doneAt && t.due)
          .map((t) => t.due)
          .sort()[0] ?? '',
    };
  }

  function full(d: StoredDeal): Deal {
    const names = ctx.contactNames(d.organizationId);
    return {
      ...summary(d),
      description: d.description,
      campaign: d.campaign,
      medium: d.medium,
      source: d.source,
      referredById: d.referredById && names.has(d.referredById) ? d.referredById : null,
      referredByName: (d.referredById && names.get(d.referredById)) || null,
      history: load<StoredHistory[]>(KEYS.history, [])
        .filter((h) => h.dealId === d.id)
        .map((h) => ({ ...h, authorName: h.authorEmail.includes('@') ? ctx.nameFromEmail(h.authorEmail) : h.authorEmail }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      attachments: load<StoredAttachment[]>(KEYS.attachments, [])
        .filter((a) => a.dealId === d.id)
        .map((a) => ({ ...a, uploadedByName: a.uploadedBy.includes('@') ? ctx.nameFromEmail(a.uploadedBy) : a.uploadedBy }))
        .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
      tasks: sortTasks(tasksOf(d.id).map(toTask)),
      forms: load<StoredLink[]>(KEYS.formLinks, [])
        .filter((l) => l.dealId === d.id)
        .map(toLink)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const linkStatus = (l: StoredLink): DealFormStatus => (l.status === 'OPEN' && l.expiresAt < now() ? 'EXPIRED' : l.status);
  const toLink = (l: StoredLink): DealFormLink => ({
    id: l.id,
    dealId: l.dealId,
    templateName: l.templateName,
    url: `${location.origin}${location.pathname}?formulario=${l.token}`,
    status: linkStatus(l),
    expiresAt: l.expiresAt,
    createdAt: l.createdAt,
    createdByName: ctx.nameFromEmail(l.createdBy),
    answeredAt: l.answeredAt,
    answers: l.answers,
  });
  const saveLink = (link: StoredLink) => save(KEYS.formLinks, [...load<StoredLink[]>(KEYS.formLinks, []).filter((l) => l.id !== link.id), link]);

  const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const formUrl = (token: string) => `${location.origin}${location.pathname}?formulario=${token}`;

  function formsOf(orgId: string): StoredForm[] {
    let all = load<StoredForm[]>(KEYS.forms, []);
    if (!all.some((t) => t.organizationId === orgId)) {
      const at = now();
      const seeded = DEFAULT_FORM_TEMPLATES.map((t) => ({
        ...t,
        fields: [...t.fields],
        id: crypto.randomUUID(),
        organizationId: orgId,
        accepting: false,
        token: randomToken(),
        createdAt: at,
        createdBy: '',
        updatedAt: at,
        updatedBy: '',
      }));
      all = [...all, ...seeded];
      save(KEYS.forms, all);
    }
    return all.filter((t) => t.organizationId === orgId).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  const saveForm = (form: StoredForm) => save(KEYS.forms, [...load<StoredForm[]>(KEYS.forms, []).filter((f) => f.id !== form.id), form]);
  const responsesOf = (formId: string) => load<StoredResponse[]>(KEYS.formResponses, []).filter((r) => r.formId === formId);

  function toForm(f: StoredForm, email: string, canManage: boolean): FormTemplate {
    return {
      id: f.id,
      organizationId: f.organizationId,
      name: f.name,
      description: f.description,
      fields: f.fields,
      theme: f.theme ?? DEFAULT_FORM_THEME,
      cover: f.cover ?? null,
      acceptingResponses: f.accepting,
      publicUrl: formUrl(f.token),
      responseCount: responsesOf(f.id).length,
      createdBy: f.createdBy,
      createdByName: f.createdBy ? ctx.nameFromEmail(f.createdBy) : 'Zunogrid',
      canDelete: canManage || f.createdBy === email,
      updatedAt: f.updatedAt,
      updatedByName: f.updatedBy ? ctx.nameFromEmail(f.updatedBy) : '',
    };
  }

  function findForm(token: string, id: string) {
    const form = load<StoredForm[]>(KEYS.forms, []).find((f) => f.id === id);
    if (!form) throw new Error('Formulário não encontrado.');
    const { session, org } = ctx.requireOrg(token, form.organizationId);
    return { form, session, org, info: () => toForm(form, session.user.email, org.canManage) };
  }

  type Target = { kind: 'link'; link: StoredLink } | { kind: 'form'; form: StoredForm };
  function findTarget(token: string): Target {
    const notFound = new Error('Formulário não encontrado. Confira o link com quem enviou.');
    if (!FORM_TOKEN_PATTERN.test(token)) throw notFound;
    const link = load<StoredLink[]>(KEYS.formLinks, []).find((l) => l.token === token);
    if (link) return { kind: 'link', link };
    const form = load<StoredForm[]>(KEYS.forms, []).find((f) => f.token === token);
    if (form) return { kind: 'form', form };
    throw notFound;
  }
  const targetStatus = (t: Target): PublicForm['status'] => (t.kind === 'link' ? linkStatus(t.link) : t.form.accepting ? 'OPEN' : 'CLOSED');
  function openTarget(token: string): Target {
    const target = findTarget(token);
    const status = targetStatus(target);
    if (status === 'ANSWERED') throw new Error('Este formulário já foi respondido. Obrigado!');
    if (status === 'CANCELED') throw new Error('Este link foi cancelado. Peça um novo a quem enviou.');
    if (status === 'EXPIRED') throw new Error('Este link expirou. Peça um novo a quem enviou.');
    if (status === 'CLOSED') throw new Error('Este formulário não está mais aceitando respostas.');
    return target;
  }

  function findDeal(token: string, id: string, manage = false) {
    const deal = load<StoredDeal[]>(KEYS.deals, []).find((d) => d.id === id);
    if (!deal) throw new Error('Oportunidade não encontrada.');
    try {
      return { deal, ...requireCrm(token, deal.organizationId, manage) };
    } catch (error) {
      if (error instanceof Error && error.message === 'Organização não encontrada.') throw new Error('Oportunidade não encontrada.');
      throw error;
    }
  }

  function saveDeal(deal: StoredDeal) {
    save(KEYS.deals, [...load<StoredDeal[]>(KEYS.deals, []).filter((d) => d.id !== deal.id), deal]);
  }

  function log(orgId: string, dealId: string, kind: DealHistoryKind, text: string, author: string): StoredHistory {
    const entry: StoredHistory = { id: crypto.randomUUID(), orgId, dealId, kind, text, authorEmail: author, createdAt: now() };
    save(KEYS.history, [...load<StoredHistory[]>(KEYS.history, []), entry]);
    return entry;
  }

  function resolveTags(orgId: string, names: string[]): string[] {
    const tags = load<CrmTag[]>(KEYS.tags, []);
    const ids: string[] = [];
    for (const raw of names) {
      const name = raw.trim();
      if (!name) continue;
      let tag = tags.find((t) => t.organizationId === orgId && t.name.toLowerCase() === name.toLowerCase());
      if (!tag) {
        tag = { id: crypto.randomUUID(), organizationId: orgId, name, color: TAG_COLORS[tags.length % (TAG_COLORS.length - 1)]! };
        tags.push(tag);
      }
      if (!ids.includes(tag.id)) ids.push(tag.id);
    }
    save(KEYS.tags, tags);
    return ids;
  }

  function clean(orgId: string, session: AuthSession, input: DealInput, current: string[] = []) {
    const title = input.title.trim();
    if (title.length < 2) throw new Error('Dê um nome à oportunidade.');
    const allowed = new Set([...ctx.memberEmails(orgId), session.user.email, ...current]);
    const stranger = input.owners.find((o) => !allowed.has(o));
    if (stranger) throw new Error(`${stranger} não é membro da organização.`);
    return {
      title,
      priority: input.priority ?? 0,
      contactId: input.contactId,
      expectedRevenue: input.expectedRevenue,
      manualProbability: input.probability,
      owners: input.owners,
      expectedClose: input.expectedClose,
      tagIds: resolveTags(orgId, input.tags),
      description: input.description.trim(),
      campaign: input.campaign.trim(),
      medium: input.medium.trim(),
      source: input.source.trim(),
      referredById: input.referredById,
    };
  }

  const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  return {
    getCrmBoard(token, orgId) {
      const { session } = requireCrm(token, orgId);
      const deals = load<StoredDeal[]>(KEYS.deals, []).filter((d) => d.organizationId === orgId);
      return {
        stages: stagesOf(orgId),
        deals: deals.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        tags: load<CrmTag[]>(KEYS.tags, [])
          .filter((t) => t.organizationId === orgId)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        people: people(orgId, [session.user.email, ...deals.flatMap((d) => d.owners)]),
        campaigns: distinct(deals.map((d) => d.campaign)),
        sources: distinct(deals.map((d) => d.source)),
      };
    },
    getDeal(token, id) {
      return full(findDeal(token, id).deal);
    },
    createDeal(token, orgId, input) {
      const { session } = requireCrm(token, orgId);
      const stage = stagesOf(orgId).find((s) => s.id === input.stageId);
      if (!stage) throw new Error('Etapa não encontrada. Recarregue a página.');
      if (stage.kind === 'WON' || stage.kind === 'LOST') throw new Error('Crie a oportunidade numa etapa em andamento.');
      const at = now();
      const deal: StoredDeal = {
        ...clean(orgId, session, input),
        id: crypto.randomUUID(),
        organizationId: orgId,
        stageId: stage.id,
        lostReason: '',
        stageSince: at,
        createdAt: at,
        updatedAt: at,
      };
      saveDeal(deal);
      log(orgId, deal.id, 'CREATED', `Criou a oportunidade em ${stage.name}.`, session.user.email);
      applyStageTasks(deal, stage, session);
      return full(deal);
    },
    updateDeal(token, id, input) {
      const { deal, session } = findDeal(token, id);
      const updated: StoredDeal = { ...deal, ...clean(deal.organizationId, session, input, deal.owners), updatedAt: now() };
      saveDeal(updated);
      return full(updated);
    },
    setDealPriority(token, id, priority) {
      const { deal } = findDeal(token, id);
      if (!Number.isInteger(priority) || priority < 0 || priority > 3) throw new Error('Prioridade deve ser de 0 a 3.');
      const updated = { ...deal, priority, updatedAt: now() };
      saveDeal(updated);
      return summary(updated);
    },
    moveDeal(token, id, { stageId, lostReason }) {
      const { deal, session } = findDeal(token, id);
      const stages = stagesOf(deal.organizationId);
      const target = stages.find((s) => s.id === stageId);
      if (!target) throw new Error('Etapa não encontrada. Recarregue a página.');
      const reason = (lostReason ?? '').trim();
      if (target.kind === 'LOST' && !reason) throw new Error('Informe o motivo da perda.');
      const from = stages.find((s) => s.id === deal.stageId);
      if (from?.id === target.id && target.kind !== 'LOST') return summary(deal);
      const at = now();
      const updated: StoredDeal = {
        ...deal,
        stageId: target.id,
        stageSince: from?.id === target.id ? deal.stageSince : at,
        lostReason: target.kind === 'LOST' ? reason : '',
        updatedAt: at,
      };
      saveDeal(updated);
      const closed = from?.kind === 'WON' || from?.kind === 'LOST';
      if (target.kind === 'WON') log(deal.organizationId, id, 'WON', 'Marcou como ganha.', session.user.email);
      else if (target.kind === 'LOST') log(deal.organizationId, id, 'LOST', `Marcou como perdida. Motivo: ${reason}`, session.user.email);
      else if (closed) log(deal.organizationId, id, 'REOPENED', `Reabriu em ${target.name}.`, session.user.email);
      else log(deal.organizationId, id, 'STAGE', `Moveu de ${from?.name ?? '—'} para ${target.name}.`, session.user.email);
      if (from?.id !== target.id) applyStageTasks(updated, target, session);
      return summary(updated);
    },
    deleteDeal(token, id) {
      findDeal(token, id, true);
      save(KEYS.deals, load<StoredDeal[]>(KEYS.deals, []).filter((d) => d.id !== id));
      save(KEYS.history, load<StoredHistory[]>(KEYS.history, []).filter((h) => h.dealId !== id));
      save(KEYS.attachments, load<StoredAttachment[]>(KEYS.attachments, []).filter((a) => a.dealId !== id));
      save(KEYS.tasks, load<StoredTask[]>(KEYS.tasks, []).filter((t) => t.dealId !== id));
    },
    addDealTask(token, dealId, input) {
      const { deal, session } = findDeal(token, dealId);
      saveTask({
        ...cleanTask(deal.organizationId, session, deal, input),
        id: crypto.randomUUID(),
        orgId: deal.organizationId,
        dealId,
        stageId: null,
        doneAt: '',
        doneBy: '',
        createdAt: now(),
        createdBy: session.user.email,
      });
      saveDeal({ ...deal, updatedAt: now() });
      return full({ ...deal, updatedAt: now() });
    },
    updateDealTask(token, taskId, input) {
      const { task, deal, session } = findTask(token, taskId);
      saveTask({ ...task, ...cleanTask(deal.organizationId, session, deal, input, task.assignee ?? '') });
      return full(deal);
    },
    setDealTaskDone(token, taskId, done) {
      const { task, deal, session } = findTask(token, taskId);
      if (!!task.doneAt !== done) {
        saveTask({ ...task, doneAt: done ? now() : '', doneBy: done ? session.user.email : '' });
        if (done) log(deal.organizationId, deal.id, 'TASK', `Concluiu a tarefa: ${task.title}`, session.user.email);
      }
      return full(deal);
    },
    deleteDealTask(token, taskId) {
      const { task, deal, session, org } = findTask(token, taskId);
      if (task.createdBy !== session.user.email && !org.canManage) {
        throw new Error('Só quem criou a tarefa (ou quem gerencia a organização) pode excluí-la.');
      }
      saveTask(null, taskId);
      return full(deal);
    },
    listFormTemplates(token, orgId) {
      const { session, org } = ctx.requireOrg(token, orgId);
      return formsOf(orgId).map((f) => toForm(f, session.user.email, org.canManage));
    },
    saveFormTemplate(token, orgId, templateId, input) {
      const { session, org } = ctx.requireOrg(token, orgId);
      const all = formsOf(orgId);
      const clash = all.find((t) => t.id !== templateId && t.name.toLowerCase() === input.name.trim().toLowerCase());
      if (clash) throw new Error(`Já existe um formulário chamado "${clash.name}".`);
      if (input.name.trim().length < 2) throw new Error('Dê um título ao formulário.');
      if (!input.fields.some((f) => f.type !== 'section')) throw new Error('O formulário precisa de pelo menos uma pergunta.');
      const bad = input.fields.find((f) => (f.type === 'choice' || f.type === 'multi') && f.options.filter((o) => o.trim()).length < 2);
      if (bad) throw new Error(`"${bad.label}" precisa de pelo menos 2 opções.`);
      const before = all.find((t) => t.id === templateId);
      if (templateId && !before) throw new Error('Formulário não encontrado.');
      const at = now();
      const saved: StoredForm = {
        ...(before ?? { id: crypto.randomUUID(), organizationId: orgId, accepting: false, token: randomToken(), createdAt: at, createdBy: session.user.email }),
        name: input.name.trim(),
        description: input.description.trim(),
        theme: input.theme,
        cover: input.cover,
        fields: input.fields.map((f) => ({ ...f, label: f.label.trim(), options: f.options.map((o) => o.trim()).filter(Boolean) })),
        updatedAt: at,
        updatedBy: session.user.email,
      };
      saveForm(saved);
      return toForm(saved, session.user.email, org.canManage);
    },
    deleteFormTemplate(token, templateId) {
      const { form, session, org } = findForm(token, templateId);
      if (!org.canManage && form.createdBy !== session.user.email) {
        throw new Error('Só quem criou o formulário (ou quem gerencia a organização) pode excluí-lo.');
      }
      save(KEYS.forms, load<StoredForm[]>(KEYS.forms, []).filter((f) => f.id !== templateId));
      save(KEYS.formResponses, load<StoredResponse[]>(KEYS.formResponses, []).filter((r) => r.formId !== templateId));
      save(KEYS.attachments, load<StoredAttachment[]>(KEYS.attachments, []).filter((a) => a.formId !== templateId));
    },
    setFormAccepting(token, templateId, accepting) {
      const { form, session, org } = findForm(token, templateId);
      const next = { ...form, accepting };
      saveForm(next);
      return toForm(next, session.user.email, org.canManage);
    },
    listFormResponses(token, templateId) {
      const { form } = findForm(token, templateId);
      const deals = new Map(load<StoredDeal[]>(KEYS.deals, []).filter((d) => d.organizationId === form.organizationId).map((d) => [d.id, d.title] as const));
      return responsesOf(templateId)
        .map((r): FormResponse => ({
          id: r.id,
          formId: r.formId,
          submittedAt: r.submittedAt,
          deal: r.dealId ? { id: r.dealId, title: deals.get(r.dealId) ?? 'Oportunidade excluída' } : null,
          answers: r.answers,
        }))
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    },
    deleteFormResponse(token, responseId) {
      const all = load<StoredResponse[]>(KEYS.formResponses, []);
      const response = all.find((r) => r.id === responseId);
      if (!response) throw new Error('Resposta não encontrada.');
      const { org } = findForm(token, response.formId);
      if (!org.canManage) throw new Error('Só quem gerencia a organização pode excluir respostas.');
      const ids = new Set(response.linkId ? [] : response.answers.flatMap((a) => (a.files ?? []).map((f) => f.id)));
      save(KEYS.attachments, load<StoredAttachment[]>(KEYS.attachments, []).filter((a) => !ids.has(a.id)));
      save(KEYS.formResponses, all.filter((r) => r.id !== responseId));
    },
    createDealFormLink(token, dealId, templateId, days) {
      const { deal, session } = findDeal(token, dealId);
      const template = formsOf(deal.organizationId).find((t) => t.id === templateId);
      if (!template) throw new Error('Formulário não encontrado.');
      saveLink({
        id: crypto.randomUUID(),
        orgId: deal.organizationId,
        formId: template.id,
        dealId,
        templateName: template.name,
        description: template.description,
        fields: template.fields,
        token: randomToken(),
        expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
        status: 'OPEN',
        createdAt: now(),
        createdBy: session.user.email,
        answeredAt: '',
        answers: [],
        files: [],
      });
      log(deal.organizationId, dealId, 'FORM', `Gerou o link do formulário ${template.name} (vale ${days} dias).`, session.user.email);
      return full(deal);
    },
    cancelDealFormLink(token, linkId) {
      const link = load<StoredLink[]>(KEYS.formLinks, []).find((l) => l.id === linkId);
      if (!link) throw new Error('Link não encontrado.');
      const { deal, session } = findDeal(token, link.dealId);
      if (linkStatus(link) === 'OPEN') {
        saveLink({ ...link, status: 'CANCELED' });
        log(deal.organizationId, deal.id, 'FORM', `Cancelou o link do formulário ${link.templateName}.`, session.user.email);
      }
      return full(deal);
    },
    getPublicForm(token) {
      const target = findTarget(token);
      const org = ctx.orgInfo(target.kind === 'link' ? target.link.orgId : target.form.organizationId);
      if (!org) throw new Error('Formulário não encontrado. Confira o link com quem enviou.');
      const status = targetStatus(target);
      const themed = target.kind === 'form' ? target.form : load<StoredForm[]>(KEYS.forms, []).find((f) => f.id === target.link.formId);
      const source = target.kind === 'link' ? { title: target.link.templateName, description: target.link.description, fields: target.link.fields } : target.form;
      return {
        organizationName: org.name,
        organizationLogo: org.logo,
        title: 'title' in source ? source.title : source.name,
        description: source.description,
        fields: status === 'OPEN' ? source.fields : [],
        status,
        expiresAt: target.kind === 'link' ? target.link.expiresAt : '',
        reusable: target.kind === 'form',
        theme: themed?.theme ?? DEFAULT_FORM_THEME,
        cover: themed?.cover ?? null,
      };
    },
    uploadPublicFormFile(token, upload) {
      const target = openTarget(token);
      const fields = target.kind === 'link' ? target.link.fields : target.form.fields;
      if (!fields.some((f) => f.id === upload.fieldId && f.type === 'file')) throw new Error('Campo de arquivo não encontrado.');
      if (!isAllowedAttachment(upload.name)) throw new Error(`Tipo de arquivo não aceito (.${attachmentExtension(upload.name)}).`);
      if (upload.data.length > ATTACHMENT_MAX_BASE64) throw new Error('O arquivo passa de 10 MB.');
      const size = Math.floor((upload.data.length * 3) / 4);
      const stored: StoredAttachment = {
        id: crypto.randomUUID(),
        orgId: target.kind === 'link' ? target.link.orgId : target.form.organizationId,
        dealId: target.kind === 'link' ? target.link.dealId : '',
        ...(target.kind === 'form' ? { formId: target.form.id } : {}),
        name: upload.name,
        mimeType: upload.mimeType,
        size,
        uploadedBy: 'Cliente (formulário)',
        uploadedAt: now(),
      };
      fileData.set(stored.id, upload.data);
      save(KEYS.attachments, [...load<StoredAttachment[]>(KEYS.attachments, []), stored]);
      if (target.kind === 'link') {
        const link = target.link;
        saveLink({ ...link, files: [...link.files, { id: stored.id, fieldId: upload.fieldId, name: upload.name }] });
        log(link.orgId, link.dealId, 'ATTACHMENT', `Enviou ${upload.name} (${formatBytes(size)}) pelo formulário ${link.templateName}.`, 'Cliente (formulário)');
      }
      return { id: stored.id, name: upload.name, size };
    },
    submitPublicForm(token, answers) {
      const target = openTarget(token);
      const fields = target.kind === 'link' ? target.link.fields : target.form.fields;
      const attachments = load<StoredAttachment[]>(KEYS.attachments, []);
      const result: FormAnswer[] = fields
        .filter((f) => f.type !== 'section')
        .map((f) => {
          const raw = answers[f.id];
          if (isGridField(f.type)) {
            const list = Array.isArray(raw) ? raw : [];
            const grid = (f.rows ?? []).map((row, i) => {
              const item = list[i];
              return { row, values: item === undefined || item === '' ? [] : Array.isArray(item) ? item : [item] };
            });
            if (f.required && grid.some((g) => !g.values.length)) throw new Error(`Responda todas as linhas de "${f.label}".`);
            const answered = grid.filter((g) => g.values.length);
            const value = answered.map((g) => `${g.row}: ${g.values.join(', ')}`).join('; ');
            return { fieldId: f.id, label: f.label, type: f.type, value, ...(answered.length ? { grid: answered } : {}) };
          }
          const flat = raw as string | string[] | undefined;
          const files = f.type === 'file' && Array.isArray(flat) ? flat.map((id) => attachments.find((a) => a.id === id)).filter((a) => !!a) : [];
          const value = Array.isArray(flat) ? (f.type === 'file' ? files.map((a) => a.name).join(', ') : flat.join(', ')) : (flat ?? '').trim();
          if (f.required && !value) throw new Error(`Preencha "${f.label}".`);
          return { fieldId: f.id, label: f.label, type: f.type, value, ...(f.type === 'file' ? { files: files.map((a) => ({ id: a.id, name: a.name, size: a.size })) } : {}) };
        });
      const at = now();
      const response = (extra: Pick<StoredResponse, 'orgId' | 'formId' | 'linkId' | 'dealId'>): StoredResponse => ({ id: crypto.randomUUID(), answers: result, submittedAt: at, ...extra });
      if (target.kind === 'form') {
        save(KEYS.formResponses, [...load<StoredResponse[]>(KEYS.formResponses, []), response({ orgId: target.form.organizationId, formId: target.form.id, linkId: '', dealId: '' })]);
        return;
      }
      const link = target.link;
      saveLink({ ...link, status: 'ANSWERED', answeredAt: at, answers: result });
      if (load<StoredForm[]>(KEYS.forms, []).some((f) => f.id === link.formId)) {
        save(KEYS.formResponses, [...load<StoredResponse[]>(KEYS.formResponses, []), response({ orgId: link.orgId, formId: link.formId, linkId: link.id, dealId: link.dealId })]);
      }
      log(link.orgId, link.dealId, 'FORM', `Respondeu o formulário ${link.templateName}.`, 'Cliente (formulário)');
    },
    listCrmTasks(token, orgId) {
      requireCrm(token, orgId);
      const deals = new Map(load<StoredDeal[]>(KEYS.deals, []).filter((d) => d.organizationId === orgId).map((d) => [d.id, d] as const));
      const items: CrmTaskItem[] = load<StoredTask[]>(KEYS.tasks, [])
        .filter((t) => t.orgId === orgId && !t.doneAt && deals.has(t.dealId))
        .map((t) => ({ ...toTask(t), dealTitle: deals.get(t.dealId)!.title, dealStageId: deals.get(t.dealId)!.stageId }));
      return sortTasks(items);
    },
    addDealNote(token, id, text, mentions = []) {
      const { deal, session } = findDeal(token, id);
      const note = text.trim();
      if (!note) throw new Error('Escreva a nota.');
      const allowed = new Set([...ctx.memberEmails(deal.organizationId), session.user.email, ...deal.owners]);
      const stranger = mentions.find((m) => !allowed.has(m));
      if (stranger) throw new Error(`${stranger} não é membro da organização.`);
      for (const email of mentions.filter((m) => m !== session.user.email)) {
        console.info(`[mock] e-mail de menção para ${email}: ${note}`);
      }
      const entry = log(deal.organizationId, id, 'NOTE', note, session.user.email);
      saveDeal({ ...deal, updatedAt: now() });
      return { ...entry, authorName: ctx.nameFromEmail(entry.authorEmail) };
    },
    deleteDealNote(token, dealId, entryId) {
      const { session, org } = findDeal(token, dealId);
      const all = load<StoredHistory[]>(KEYS.history, []);
      const entry = all.find((h) => h.id === entryId && h.dealId === dealId && h.kind === 'NOTE');
      if (!entry) throw new Error('Nota não encontrada.');
      if (entry.authorEmail !== session.user.email && !org.canManage) {
        throw new Error('Só quem escreveu a nota (ou quem gerencia a organização) pode apagá-la.');
      }
      save(KEYS.history, all.filter((h) => h.id !== entryId));
    },
    saveCrmStages(token, orgId, input) {
      requireCrm(token, orgId, true);
      const current = stagesOf(orgId);
      const keep = new Set(input.map((s) => s.id));
      const deals = load<StoredDeal[]>(KEYS.deals, []);
      for (const stage of current.filter((s) => !keep.has(s.id))) {
        const n = deals.filter((d) => d.stageId === stage.id).length;
        if (n) throw new Error(`A etapa "${stage.name}" tem ${n} oportunidade(s). Mova-as antes de excluir.`);
      }
      if (input.filter((s) => s.kind === 'WON').length !== 1 || input.filter((s) => s.kind === 'LOST').length !== 1) {
        throw new Error('O funil precisa de uma etapa de ganho e uma de perda.');
      }
      const next: StoredStage[] = input.map((s) => ({
        id: s.id ?? crypto.randomUUID(),
        name: s.name.trim(),
        kind: s.kind,
        probability: s.probability,
        tasks: s.tasks ?? [],
        orgId,
      }));
      save(KEYS.stages, [...load<StoredStage[]>(KEYS.stages, []).filter((s) => s.orgId !== orgId), ...next]);
      return stagesOf(orgId);
    },
    updateCrmTag(token, tagId, { name, color }) {
      const tags = load<CrmTag[]>(KEYS.tags, []);
      const tag = tags.find((t) => t.id === tagId);
      if (!tag) throw new Error('Marcador não encontrado.');
      requireCrm(token, tag.organizationId, true);
      const clash = tags.find((t) => t.organizationId === tag.organizationId && t.id !== tagId && t.name.toLowerCase() === name.trim().toLowerCase());
      if (clash) throw new Error(`Já existe um marcador chamado "${clash.name}".`);
      const updated = { ...tag, name: name.trim(), color };
      save(KEYS.tags, tags.map((t) => (t.id === tagId ? updated : t)));
      return updated;
    },
    deleteCrmTag(token, tagId) {
      const tags = load<CrmTag[]>(KEYS.tags, []);
      const tag = tags.find((t) => t.id === tagId);
      if (!tag) throw new Error('Marcador não encontrado.');
      requireCrm(token, tag.organizationId, true);
      save(KEYS.tags, tags.filter((t) => t.id !== tagId));
      save(KEYS.deals, load<StoredDeal[]>(KEYS.deals, []).map((d) => ({ ...d, tagIds: d.tagIds.filter((t) => t !== tagId) })));
    },

    uploadAttachment(token, input) {
      const { deal, session } = findDeal(token, input.recordId);
      if (!isAllowedAttachment(input.name)) throw new Error(`Tipo de arquivo não aceito (.${attachmentExtension(input.name)}).`);
      if (input.data.length > ATTACHMENT_MAX_BASE64) throw new Error('O arquivo passa de 10 MB.');
      const size = Math.floor((input.data.length * 3) / 4) - (input.data.endsWith('==') ? 2 : input.data.endsWith('=') ? 1 : 0);
      const stored: StoredAttachment = {
        id: crypto.randomUUID(),
        orgId: deal.organizationId,
        dealId: deal.id,
        name: input.name,
        mimeType: input.mimeType,
        size,
        uploadedBy: session.user.email,
        uploadedAt: now(),
      };
      fileData.set(stored.id, input.data);
      save(KEYS.attachments, [...load<StoredAttachment[]>(KEYS.attachments, []), stored]);
      log(deal.organizationId, deal.id, 'ATTACHMENT', `Anexou ${input.name} (${formatBytes(size)}).`, session.user.email);
      const { orgId: _o, dealId: _d, ...info } = stored;
      void _o, _d;
      return { ...info, uploadedByName: ctx.nameFromEmail(info.uploadedBy) };
    },
    downloadAttachment(token, id) {
      const stored = load<StoredAttachment[]>(KEYS.attachments, []).find((a) => a.id === id);
      if (!stored) throw new Error('Anexo não encontrado.');
      if (stored.formId) findForm(token, stored.formId);
      else findDeal(token, stored.dealId);
      const data = fileData.get(id);
      if (!data) throw new Error('No modo de desenvolvimento, o conteúdo do anexo some ao recarregar a página.');
      return { name: stored.name, mimeType: stored.mimeType, data };
    },
    deleteAttachment(token, id) {
      const all = load<StoredAttachment[]>(KEYS.attachments, []);
      const stored = all.find((a) => a.id === id);
      if (!stored || stored.formId) throw new Error('Anexo não encontrado.');
      const { session, org } = findDeal(token, stored.dealId);
      if (stored.uploadedBy !== session.user.email && !org.canManage) {
        throw new Error('Só quem enviou o arquivo (ou quem gerencia a organização) pode excluí-lo.');
      }
      save(KEYS.attachments, all.filter((a) => a.id !== id));
      fileData.delete(id);
      log(stored.orgId, stored.dealId, 'ATTACHMENT', `Excluiu o anexo ${stored.name}.`, session.user.email);
    },
  };
}
