import {
  CRM_LIMITS as L,
  CONTACT_LIMITS,
  DEAL_MAX_PRIORITY,
  DEAL_TASK_KINDS,
  type DealTaskInput,
  type DealTaskKind,
  type StageTaskTemplate,
  isTagColor,
  type CrmStageInput,
  type CrmStageKind,
  type DealInput,
  type DealMoveInput,
  type ServerImpl,
  type TagColor,
} from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as crm from '../crm/service';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

function text(value: unknown, label: string, max: number = L.short): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new PublicError(`${label} inválido(a).`);
  const clean = value.trim().replace(/[ \t]+/g, ' ');
  if (clean.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return clean;
}

function longText(value: unknown, label: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new PublicError(`${label} inválido(a).`);
  const clean = value.trim();
  if (clean.length > max) throw new PublicError(`${label} pode ter no máximo ${max} caracteres.`);
  return clean;
}

const optionalId = (value: unknown, what: string) =>
  value === null || value === undefined || value === '' ? null : requireString(value, `${what} não encontrado.`, 100);

function percent(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new PublicError(`${label} deve ser um número inteiro de 0 a 100.`);
  }
  return value;
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseDealInput(value: unknown): DealInput {
  const data = requireObject(value);
  const title = text(data.title, 'Nome da oportunidade', L.title);
  if (title.length < 2) throw new PublicError('Dê um nome à oportunidade.');

  let expectedRevenue: number | null = null;
  if (data.expectedRevenue !== null && data.expectedRevenue !== undefined) {
    const r = data.expectedRevenue;
    if (typeof r !== 'number' || !Number.isInteger(r) || r < 0 || r > L.maxRevenue) throw new PublicError('Receita esperada inválida.');
    expectedRevenue = r;
  }

  const probability = data.probability === null || data.probability === undefined ? null : percent(data.probability, 'Probabilidade');

  if (!Array.isArray(data.owners) || data.owners.length > L.owners) throw new PublicError(`No máximo ${L.owners} responsáveis.`);
  const owners: string[] = [];
  for (const email of data.owners) {
    const clean = text(email, 'Responsável', 254).toLowerCase();
    if (clean && !owners.includes(clean)) owners.push(clean);
  }

  const expectedClose = text(data.expectedClose, 'Fechamento esperado', 10);
  if (expectedClose && !isValidDate(expectedClose)) throw new PublicError('Data de fechamento inválida.');

  if (!Array.isArray(data.tags) || data.tags.length > L.tags) throw new PublicError('Marcadores inválidos.');
  const tags: string[] = [];
  for (const tag of data.tags) {
    const clean = text(tag, 'Marcador', CONTACT_LIMITS.tagName);
    if (clean && !tags.some((t) => t.toLowerCase() === clean.toLowerCase())) tags.push(clean);
  }

  return {
    title,
    priority: data.priority === undefined || data.priority === null ? 0 : parsePriority(data.priority),
    stageId: requireString(data.stageId, 'Escolha a etapa.', 100),
    contactId: optionalId(data.contactId, 'Contato'),
    expectedRevenue,
    probability,
    owners,
    expectedClose,
    tags,
    description: longText(data.description, 'Descrição', L.description),
    campaign: text(data.campaign, 'Campanha'),
    medium: text(data.medium, 'Meio'),
    source: text(data.source, 'Origem'),
    referredById: optionalId(data.referredById, 'Contato que indicou'),
  };
}

function parsePriority(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > DEAL_MAX_PRIORITY) {
    throw new PublicError(`Prioridade deve ser de 0 a ${DEAL_MAX_PRIORITY}.`);
  }
  return value;
}

function parseMove(value: unknown): DealMoveInput {
  const data = requireObject(value);
  return {
    stageId: requireString(data.stageId, 'Escolha a etapa.', 100),
    lostReason: text(data.lostReason, 'Motivo', 200) || undefined,
  };
}

const KINDS: CrmStageKind[] = ['SLEEPING', 'OPEN', 'WON', 'LOST'];

function parseStages(value: unknown): CrmStageInput[] {
  if (!Array.isArray(value) || value.length < 3 || value.length > L.stages) {
    throw new PublicError(`O funil precisa ter de 3 a ${L.stages} etapas.`);
  }
  return value.map((item) => {
    const data = requireObject(item);
    const name = text(data.name, 'Nome da etapa', L.stageName);
    if (!name) throw new PublicError('Toda etapa precisa de um nome.');
    if (!KINDS.includes(data.kind as CrmStageKind)) throw new PublicError('Tipo de etapa inválido.');
    return {
      id: optionalId(data.id, 'Etapa'),
      name,
      kind: data.kind as CrmStageKind,
      probability: percent(data.probability, 'Probabilidade'),
      tasks: parseTemplates(data.tasks, name),
    };
  });
}

const TASK_KINDS = DEAL_TASK_KINDS.map((k) => k.value);

function taskKind(value: unknown): DealTaskKind {
  if (value === undefined || value === null || value === '') return 'TODO';
  if (!TASK_KINDS.includes(value as DealTaskKind)) throw new PublicError('Tipo de tarefa inválido.');
  return value as DealTaskKind;
}

function taskTitle(value: unknown): string {
  const title = text(value, 'Tarefa', L.taskTitle);
  if (!title) throw new PublicError('Descreva a tarefa.');
  return title;
}

/** Roteiro da etapa. Etapas sem o campo (front antigo) ficam sem roteiro. */
function parseTemplates(value: unknown, stage: string): StageTaskTemplate[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > L.stageTasks) throw new PublicError(`No máximo ${L.stageTasks} tarefas no roteiro de "${stage}".`);
  return value.map((item) => {
    const data = requireObject(item);
    const days = data.days;
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 0 || days > L.taskDays) {
      throw new PublicError(`Prazo do roteiro deve ser de 0 a ${L.taskDays} dias.`);
    }
    return { title: taskTitle(data.title), kind: taskKind(data.kind), days };
  });
}

function parseTask(value: unknown): DealTaskInput {
  const data = requireObject(value);
  const due = text(data.due, 'Prazo', 10);
  if (due && !isValidDate(due)) throw new PublicError('Prazo inválido.');
  const assignee = text(data.assignee, 'Responsável', 254).toLowerCase();
  return { title: taskTitle(data.title), kind: taskKind(data.kind), assignee: assignee || null, due };
}

function parseMentions(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > L.mentions) throw new PublicError(`No máximo ${L.mentions} menções por nota.`);
  const emails: string[] = [];
  for (const item of value) {
    const email = text(item, 'Menção', 254).toLowerCase();
    if (email && !emails.includes(email)) emails.push(email);
  }
  return emails;
}

function parseDone(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new PublicError('Pedido inválido.');
  return value;
}

function parseTagInput(value: unknown): { name: string; color: TagColor } {
  const data = requireObject(value);
  const name = text(data.name, 'Marcador', CONTACT_LIMITS.tagName);
  if (!name) throw new PublicError('Dê um nome ao marcador.');
  if (!isTagColor(data.color)) throw new PublicError('Cor inválida.');
  return { name, color: data.color };
}

function parseNote(value: unknown): string {
  const note = longText(value, 'Nota', L.note);
  if (!note) throw new PublicError('Escreva a nota.');
  return note;
}

const id = (value: unknown, what: string) => requireString(value, `${what} não encontrado.`, 100);

type CrmApi = Pick<
  ServerImpl,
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
  | 'addDealNote'
  | 'deleteDealNote'
  | 'saveCrmStages'
  | 'updateCrmTag'
  | 'deleteCrmTag'
>;

export const crmApi: CrmApi = {
  getCrmBoard: expose('getCrmBoard', async (token, orgId) => crm.getCrmBoard((await requireSession(token)), id(orgId, 'Organização'))),
  getDeal: expose('getDeal', async (token, dealId) => crm.getDeal((await requireSession(token)), id(dealId, 'Oportunidade'))),
  createDeal: expose('createDeal', async (token, orgId, input) => {
    const session = await requireSession(token);
    return crm.createDeal(session, id(orgId, 'Organização'), parseDealInput(input));
  }),
  updateDeal: expose('updateDeal', async (token, dealId, input) => {
    const session = await requireSession(token);
    return crm.updateDeal(session, id(dealId, 'Oportunidade'), parseDealInput(input));
  }),
  setDealPriority: expose('setDealPriority', async (token, dealId, priority) =>
    crm.setDealPriority((await requireSession(token)), id(dealId, 'Oportunidade'), parsePriority(priority)),
  ),
  moveDeal: expose('moveDeal', async (token, dealId, input) => {
    const session = await requireSession(token);
    return crm.moveDeal(session, id(dealId, 'Oportunidade'), parseMove(input));
  }),
  deleteDeal: expose('deleteDeal', async (token, dealId) => crm.deleteDeal((await requireSession(token)), id(dealId, 'Oportunidade'))),
  addDealNote: expose('addDealNote', async (token, dealId, note, mentions) => {
    const session = await requireSession(token);
    return crm.addDealNote(session, id(dealId, 'Oportunidade'), parseNote(note), parseMentions(mentions));
  }),
  addDealTask: expose('addDealTask', async (token, dealId, input) => {
    const session = await requireSession(token);
    return crm.addDealTask(session, id(dealId, 'Oportunidade'), parseTask(input));
  }),
  updateDealTask: expose('updateDealTask', async (token, taskId, input) => {
    const session = await requireSession(token);
    return crm.updateDealTask(session, id(taskId, 'Tarefa'), parseTask(input));
  }),
  setDealTaskDone: expose('setDealTaskDone', async (token, taskId, done) =>
    crm.setDealTaskDone((await requireSession(token)), id(taskId, 'Tarefa'), parseDone(done)),
  ),
  deleteDealTask: expose('deleteDealTask', async (token, taskId) => crm.deleteDealTask((await requireSession(token)), id(taskId, 'Tarefa'))),
  listCrmTasks: expose('listCrmTasks', async (token, orgId) => crm.listCrmTasks((await requireSession(token)), id(orgId, 'Organização'))),
  deleteDealNote: expose('deleteDealNote', async (token, dealId, entryId) =>
    crm.deleteDealNote((await requireSession(token)), id(dealId, 'Oportunidade'), id(entryId, 'Nota')),
  ),
  saveCrmStages: expose('saveCrmStages', async (token, orgId, stages) => {
    const session = await requireSession(token);
    return crm.saveCrmStages(session, id(orgId, 'Organização'), parseStages(stages));
  }),
  updateCrmTag: expose('updateCrmTag', async (token, tagId, input) => crm.updateCrmTag((await requireSession(token)), id(tagId, 'Marcador'), parseTagInput(input))),
  deleteCrmTag: expose('deleteCrmTag', async (token, tagId) => crm.deleteCrmTag((await requireSession(token)), id(tagId, 'Marcador'))),
};
