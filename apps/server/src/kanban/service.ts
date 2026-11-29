import {
  DEFAULT_KANBAN_CONFIG,
  KANBAN_CATEGORIES,
  KANBAN_LIMITS,
  KANBAN_PRIORITIES,
  isKanbanPriority,
  isTagColor,
  kanbanKey,
  kanbanNumberOf,
  type AppRole,
  type AuthSession,
  type KanbanBoard,
  type KanbanComment,
  type KanbanConfig,
  type KanbanHistoryEntry,
  type KanbanHistoryKind,
  type KanbanItem,
  type KanbanItemInput,
  type KanbanItemPatch,
  type KanbanItemSummary,
  type KanbanLabel,
  type KanbanMoveInput,
  type KanbanPerson,
  type KanbanPriority,
  type KanbanStatus,
  type KanbanType,
} from '@smarthub/shared';
import { listAttachmentInfos, removeAllAttachments } from '../attachments/store';
import {
  findProjectById,
  kanbanComments,
  kanbanHistory,
  kanbanItems,
  listOrgMembers,
  updateProjectRow,
  userNames,
  type KanbanCommentRow,
  type KanbanItemRow,
  type ProjectRow,
} from '../db';
import { PublicError } from '../lib/errors';
import { uuid } from '../lib/ids';
import { withScriptLock } from '../lib/lock';
import { appUrl, emailHtml, sendEmail } from '../mail';
import { notify } from '../notifications/service';
import { requireAppRole, requireOrgApp, type AppAccess } from '../orgs/access';

/**
 * App Kanban (id `projetos`). Ver docs/superpowers/specs/2026-11-29-kanban-design.md. A configuração do quadro fica no
 * projeto (JSON); o número dos itens sai sob a trava `kanban.<projeto>`, que também protege a configuração.
 */

const APP = 'projetos';
const PROJECT_NOT_FOUND = 'Projeto não encontrado.';
const ITEM_NOT_FOUND = 'Item não encontrado.';
const now = () => new Date().toISOString();
const num = (value: string) => Number(value) || 0;
const projectLock = (projectId: string) => `kanban.${projectId}`;

function parse<T>(json: string, fallback: T): T {
  try {
    return (JSON.parse(json || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/* ----------------------------------------------------------------------------------------- configuração */

function configOf(project: ProjectRow): KanbanConfig {
  const statuses = parse<KanbanStatus[]>(project.data.kanban_colunas, []);
  const types = parse<KanbanType[]>(project.data.kanban_tipos, []);
  const labels = parse<KanbanLabel[]>(project.data.kanban_marcadores, []);
  return {
    statuses: statuses.length ? statuses : DEFAULT_KANBAN_CONFIG.statuses,
    types: types.length ? types : DEFAULT_KANBAN_CONFIG.types,
    labels,
  };
}

const shortId = () => uuid().slice(0, 8);

function cleanName(value: unknown, what: string): string {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new PublicError(`Dê um nome a cada ${what}.`);
  if (name.length > KANBAN_LIMITS.name) throw new PublicError(`Nome de ${what} com no máximo ${KANBAN_LIMITS.name} caracteres.`);
  return name;
}

/** Confere a configuração enviada e dá id a quem chegou sem (novos). */
function cleanConfig(input: KanbanConfig): KanbanConfig {
  if (!input || !Array.isArray(input.statuses) || !Array.isArray(input.types) || !Array.isArray(input.labels)) throw new PublicError('Configuração inválida.');
  const ids = (list: { id: string }[]) => {
    const seen = new Set<string>();
    for (const item of list) {
      if (!item.id || !/^[a-z0-9-]{1,40}$/.test(item.id) || seen.has(item.id)) item.id = shortId();
      seen.add(item.id);
    }
  };
  const statuses = input.statuses.map((s) => ({
    id: String(s?.id ?? ''),
    name: cleanName(s?.name, 'coluna'),
    category: KANBAN_CATEGORIES.some((c) => c.value === s?.category) ? s.category : 'TODO',
  }));
  const types = input.types.map((t) => ({
    id: String(t?.id ?? ''),
    name: cleanName(t?.name, 'tipo'),
    color: isTagColor(t?.color) ? t.color : 'gray',
    level: t?.level === 'EPIC' || t?.level === 'SUBTASK' ? t.level : ('STANDARD' as const),
  }));
  const labels = input.labels.map((l) => ({ id: String(l?.id ?? ''), name: cleanName(l?.name, 'marcador'), color: isTagColor(l?.color) ? l.color : 'gray' }));
  if (!statuses.length || statuses.length > KANBAN_LIMITS.statuses) throw new PublicError(`O quadro precisa de 1 a ${KANBAN_LIMITS.statuses} colunas.`);
  if (!statuses.some((s) => s.category === 'DONE')) throw new PublicError('Tenha pelo menos uma coluna de "Concluído".');
  if (!types.length || types.length > KANBAN_LIMITS.types) throw new PublicError(`De 1 a ${KANBAN_LIMITS.types} tipos.`);
  if (!types.some((t) => t.level === 'STANDARD')) throw new PublicError('Tenha pelo menos um tipo que vá para o quadro (nível "Item").');
  if (labels.length > KANBAN_LIMITS.labels) throw new PublicError(`No máximo ${KANBAN_LIMITS.labels} marcadores.`);
  ids(statuses);
  ids(types);
  ids(labels);
  return { statuses, types, labels };
}

/* --------------------------------------------------------------------------------------------- acesso */

interface ProjectContext {
  project: ProjectRow;
  access: AppAccess;
  config: KanbanConfig;
  email: string;
}

/** Acha o projeto e confere o acesso ("não é sua" = "não existe") e o papel mínimo no app. */
async function requireProject(session: AuthSession, projectId: string, min: AppRole = 'VIEWER'): Promise<ProjectContext> {
  const project = await findProjectById(projectId);
  if (!project || !project.data.org_id) throw new PublicError(PROJECT_NOT_FOUND);
  let access: AppAccess;
  try {
    access = await requireOrgApp(session, project.data.org_id, APP);
  } catch (error) {
    if (error instanceof PublicError && /não encontrad/.test(error.message)) throw new PublicError(PROJECT_NOT_FOUND);
    throw error;
  }
  requireAppRole(access, min);
  return { project, access, config: configOf(project), email: session.user.email.toLowerCase() };
}

interface ItemContext extends ProjectContext {
  item: KanbanItemRow;
}

/** Acha o item (e o projeto dele). Usado também pelos anexos. */
export async function requireKanbanItem(session: AuthSession, itemId: string, min: AppRole = 'VIEWER'): Promise<ItemContext> {
  const item = await kanbanItems.byId(itemId);
  if (!item) throw new PublicError(ITEM_NOT_FOUND);
  try {
    return { ...(await requireProject(session, item.data.projeto_id, min)), item };
  } catch (error) {
    if (error instanceof PublicError && error.message === PROJECT_NOT_FOUND) throw new PublicError(ITEM_NOT_FOUND);
    throw error;
  }
}

async function people(orgId: string, extra: string[] = []): Promise<KanbanPerson[]> {
  const [names, members] = await Promise.all([userNames(), listOrgMembers(orgId)]);
  const emails = new Set([...members.map((m) => m.data.email.toLowerCase()), ...extra.filter(Boolean).map((e) => e.toLowerCase())]);
  return [...emails].map((email) => ({ email, name: names.get(email) || email.split('@')[0]! })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/* ------------------------------------------------------------------------------------------- conversão */

const typeOf = (config: KanbanConfig, id: string) => config.types.find((t) => t.id === id);
const statusOf = (config: KanbanConfig, id: string) => config.statuses.find((s) => s.id === id);
const isDone = (config: KanbanConfig, statusId: string) => statusOf(config, statusId)?.category === 'DONE';

function toSummary(row: KanbanItemRow, ctx: ProjectContext, children: KanbanItemRow[]): KanbanItemSummary {
  const d = row.data;
  const labels = parse<string[]>(d.marcadores, []).filter((id) => ctx.config.labels.some((l) => l.id === id));
  const mine = children.filter((c) => c.data.pai_id === d.id);
  return {
    id: d.id,
    key: kanbanKey(ctx.project.data.chave, num(d.numero)),
    number: num(d.numero),
    projectId: d.projeto_id,
    typeId: d.tipo_id,
    statusId: statusOf(ctx.config, d.status_id) ? d.status_id : ctx.config.statuses[0]!.id,
    title: d.titulo,
    priority: isKanbanPriority(d.prioridade) ? d.prioridade : 'MEDIUM',
    assignee: d.responsavel || null,
    reporter: d.relator,
    labels,
    epicId: d.epico_id || null,
    parentId: d.pai_id || null,
    points: d.pontos === '' ? null : num(d.pontos),
    dueDate: d.prazo || null,
    order: Number(d.ordem) || 0,
    createdAt: d.criado_em,
    updatedAt: d.atualizado_em || d.criado_em,
    doneAt: d.concluido_em || null,
    subtasks: { total: mine.length, done: mine.filter((c) => isDone(ctx.config, c.data.status_id)).length },
  };
}

function toComment(row: KanbanCommentRow, names: Map<string, string>): KanbanComment {
  const d = row.data;
  return { id: d.id, author: d.autor, authorName: names.get(d.autor) || d.autor.split('@')[0] || '', text: d.texto, mentions: parse<string[]>(d.mencoes, []), createdAt: d.criado_em, editedAt: d.editado_em };
}

async function fullItem(ctx: ItemContext): Promise<KanbanItem> {
  const orgId = ctx.project.data.org_id;
  const id = ctx.item.data.id;
  const [subtasks, comments, history, names, attachments] = await Promise.all([
    kanbanItems.listWhere(orgId, { pai_id: id }),
    kanbanComments.listWhere(orgId, { item_id: id }),
    kanbanHistory.listWhere(orgId, { item_id: id }),
    userNames(),
    listAttachmentInfos(orgId, APP, id),
  ]);
  const role = ctx.access.appRole;
  return {
    ...toSummary(ctx.item, ctx, subtasks),
    description: ctx.item.data.descricao,
    createdBy: ctx.item.data.criado_por,
    subtaskItems: subtasks.map((s) => toSummary(s, ctx, [])).sort((a, b) => a.number - b.number),
    commentList: comments.map((c) => toComment(c, names)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    history: history
      .map(
        (h): KanbanHistoryEntry => ({
          id: h.data.id,
          kind: h.data.tipo as KanbanHistoryKind,
          text: h.data.texto,
          author: h.data.autor,
          authorName: names.get(h.data.autor) || h.data.autor.split('@')[0] || '',
          createdAt: h.data.criado_em,
        }),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    canDelete: role === 'ADMIN' || (role === 'EDITOR' && ctx.item.data.criado_por === ctx.email),
    attachments,
  };
}

export async function addKanbanHistory(orgId: string, item: KanbanItemRow, kind: KanbanHistoryKind, text: string, author: string): Promise<void> {
  await kanbanHistory.insert({ id: uuid(), org_id: orgId, projeto_id: item.data.projeto_id, item_id: item.data.id, tipo: kind, texto: text, autor: author, criado_em: now() });
}

/* --------------------------------------------------------------------------------------------- leitura */

export async function getKanbanBoard(session: AuthSession, projectId: string): Promise<KanbanBoard> {
  const ctx = await requireProject(session, projectId);
  // Primeira abertura: grava o padrão (o resto do quadro passa a ler o mesmo, mesmo que o padrão mude depois).
  if (!ctx.project.data.kanban_colunas && ctx.access.appRole !== 'VIEWER') {
    await withScriptLock(async () => {
      const fresh = (await findProjectById(projectId))!;
      if (!fresh.data.kanban_colunas) {
        await updateProjectRow(fresh, {
          kanban_colunas: JSON.stringify(DEFAULT_KANBAN_CONFIG.statuses),
          kanban_tipos: JSON.stringify(DEFAULT_KANBAN_CONFIG.types),
          kanban_marcadores: '[]',
        });
      }
    }, projectLock(projectId));
  }
  const orgId = ctx.project.data.org_id;
  const rows = await kanbanItems.listWhere(orgId, { projeto_id: projectId });
  const items = rows.map((row) => toSummary(row, ctx, rows));
  return {
    projectId,
    projectKey: ctx.project.data.chave,
    projectName: ctx.project.data.nome,
    config: ctx.config,
    items,
    people: await people(orgId, [ctx.email, ...items.flatMap((i) => [i.assignee ?? '', i.reporter])]),
  };
}

export async function getKanbanItem(session: AuthSession, projectId: string, itemKey: string): Promise<KanbanItem> {
  const ctx = await requireProject(session, projectId);
  const n = kanbanNumberOf(ctx.project.data.chave, itemKey);
  const item = n === null ? null : (await kanbanItems.listWhere(ctx.project.data.org_id, { projeto_id: projectId, numero: String(n) }))[0];
  if (!item) throw new PublicError(ITEM_NOT_FOUND);
  return fullItem({ ...ctx, item });
}

/* -------------------------------------------------------------------------------------------- validação */

function cleanTitle(value: unknown): string {
  const title = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!title) throw new PublicError('Dê um título ao item.');
  if (title.length > KANBAN_LIMITS.title) throw new PublicError(`Título com no máximo ${KANBAN_LIMITS.title} caracteres.`);
  return title;
}

function cleanDescription(value: unknown): string {
  const text = String(value ?? '').replace(/\r\n/g, '\n');
  if (text.length > KANBAN_LIMITS.description) throw new PublicError(`Descrição com no máximo ${KANBAN_LIMITS.description} caracteres.`);
  return text.trim();
}

function cleanPoints(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > KANBAN_LIMITS.points) throw new PublicError(`Pontos de 0 a ${KANBAN_LIMITS.points}.`);
  return String(Math.round(n * 10) / 10);
}

function cleanDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T12:00:00Z`))) throw new PublicError('Prazo inválido.');
  return text;
}

async function cleanAssignee(ctx: ProjectContext, value: unknown, current = ''): Promise<string> {
  if (value === null || value === undefined || value === '') return '';
  const email = String(value).toLowerCase();
  if (email === current || email === ctx.email) return email;
  if (!(await people(ctx.project.data.org_id)).some((p) => p.email === email)) throw new PublicError(`${email} não é membro da organização.`);
  return email;
}

function cleanLabels(ctx: ProjectContext, value: unknown): string {
  if (!Array.isArray(value)) return '[]';
  const ids = [...new Set(value.map(String))];
  const unknown = ids.find((id) => !ctx.config.labels.some((l) => l.id === id));
  if (unknown) throw new PublicError('Marcador não encontrado (talvez tenha sido excluído).');
  return JSON.stringify(ids);
}

async function cleanEpic(ctx: ProjectContext, value: unknown, level: string): Promise<string> {
  if (value === null || value === undefined || value === '') return '';
  if (level !== 'STANDARD') throw new PublicError('Só itens do quadro ficam dentro de um épico.');
  const epic = await kanbanItems.byId(String(value));
  if (!epic || epic.data.projeto_id !== ctx.project.data.id || typeOf(ctx.config, epic.data.tipo_id)?.level !== 'EPIC') throw new PublicError('Épico não encontrado.');
  return epic.data.id;
}

const priorityLabel = (p: string) => KANBAN_PRIORITIES.find((x) => x.value === p)?.label ?? p;

/* ---------------------------------------------------------------------------------------------- itens */

export async function createKanbanItem(session: AuthSession, projectId: string, input: KanbanItemInput): Promise<KanbanItem> {
  const ctx = await requireProject(session, projectId, 'EDITOR');
  const type = typeOf(ctx.config, String(input?.typeId ?? ''));
  if (!type) throw new PublicError('Tipo não encontrado.');
  const title = cleanTitle(input.title);
  let parentId = '';
  let epicId = '';
  if (type.level === 'SUBTASK') {
    const parent = input.parentId ? await kanbanItems.byId(String(input.parentId)) : null;
    if (!parent || parent.data.projeto_id !== projectId) throw new PublicError('Subtarefa precisa de um item pai deste projeto.');
    if (typeOf(ctx.config, parent.data.tipo_id)?.level === 'SUBTASK') throw new PublicError('Subtarefa não tem subtarefa.');
    parentId = parent.data.id;
  } else {
    if (input.parentId) throw new PublicError('Só subtarefas têm item pai.');
    epicId = await cleanEpic(ctx, input.epicId, type.level);
  }
  const status = input.statusId ? statusOf(ctx.config, String(input.statusId)) : (ctx.config.statuses.find((s) => s.category === 'TODO') ?? ctx.config.statuses[0]);
  if (!status) throw new PublicError('Coluna não encontrada.');
  const priority: KanbanPriority = isKanbanPriority(input.priority) ? input.priority : 'MEDIUM';
  const assignee = await cleanAssignee(ctx, input.assignee);
  const labels = cleanLabels(ctx, input.labels ?? []);
  const points = cleanPoints(input.points);
  const dueDate = cleanDate(input.dueDate);
  const description = cleanDescription(input.description);
  const orgId = ctx.project.data.org_id;

  const id = await withScriptLock(async () => {
    const project = (await findProjectById(projectId))!;
    const number = num(project.data.kanban_seq) + 1;
    await updateProjectRow(project, { kanban_seq: String(number) });
    const id = uuid();
    const at = now();
    await kanbanItems.insert({
      id,
      org_id: orgId,
      projeto_id: projectId,
      numero: String(number),
      tipo_id: type.id,
      status_id: status.id,
      titulo: title,
      descricao: description,
      prioridade: priority,
      responsavel: assignee,
      relator: ctx.email,
      marcadores: labels,
      epico_id: epicId,
      pai_id: parentId,
      pontos: points,
      prazo: dueDate,
      // Entra no fim da coluna (o relógio só cresce; mover depois usa a média dos vizinhos).
      ordem: String(Date.now()),
      concluido_em: status.category === 'DONE' ? at : '',
      criado_em: at,
      criado_por: ctx.email,
      atualizado_em: at,
      atualizado_por: ctx.email,
    });
    return id;
  }, projectLock(projectId));
  const item = (await kanbanItems.byId(id))!;
  await addKanbanHistory(orgId, item, 'CREATED', `Criou o item (${type.name}).`, ctx.email);
  if (assignee) await notifyItem(ctx, item, [assignee], `${session.user.name} atribuiu um item a você`);
  return fullItem({ ...ctx, item });
}

/** Aviso (central e push) sobre um item, sem avisar quem fez a ação. */
async function notifyItem(ctx: ItemContext | ProjectContext, item: KanbanItemRow, emails: string[], title: string, body?: string): Promise<void> {
  const key = kanbanKey(ctx.project.data.chave, num(item.data.numero));
  await notify(
    ctx.project.data.org_id,
    emails,
    { kind: 'projetos', title, body: body?.slice(0, 160) || `${key} ${item.data.titulo}`, path: `/o/${ctx.access.org.data.chave}/projetos/${ctx.project.data.chave}/itens/${key}`, tag: `kanban.${item.data.id}` },
    ctx.email,
  );
}

export async function updateKanbanItem(session: AuthSession, itemId: string, patch: KanbanItemPatch): Promise<KanbanItem> {
  const ctx = await requireKanbanItem(session, itemId, 'EDITOR');
  const d = ctx.item.data;
  const orgId = ctx.project.data.org_id;
  const currentType = typeOf(ctx.config, d.tipo_id);
  const level = currentType?.level ?? 'STANDARD';
  const changes: Partial<Record<keyof typeof d, string>> = {};
  const notes: { kind: KanbanHistoryKind; text: string }[] = [];
  const names = await userNames();
  const nameOf = (email: string) => (email ? names.get(email) || email.split('@')[0]! : 'ninguém');

  if (patch.title !== undefined) changes.titulo = cleanTitle(patch.title);
  if (patch.description !== undefined) changes.descricao = cleanDescription(patch.description);
  if (patch.typeId !== undefined && patch.typeId !== d.tipo_id) {
    const type = typeOf(ctx.config, String(patch.typeId));
    if (!type) throw new PublicError('Tipo não encontrado.');
    if (type.level !== level) throw new PublicError('Troque só por um tipo do mesmo nível (épico, item ou subtarefa).');
    changes.tipo_id = type.id;
    notes.push({ kind: 'FIELD', text: `Tipo: ${currentType?.name ?? '—'} → ${type.name}` });
  }
  if (patch.priority !== undefined && patch.priority !== d.prioridade) {
    if (!isKanbanPriority(patch.priority)) throw new PublicError('Prioridade inválida.');
    changes.prioridade = patch.priority;
    notes.push({ kind: 'FIELD', text: `Prioridade: ${priorityLabel(d.prioridade)} → ${priorityLabel(patch.priority)}` });
  }
  if (patch.assignee !== undefined) {
    const assignee = await cleanAssignee(ctx, patch.assignee, d.responsavel);
    if (assignee !== d.responsavel) {
      changes.responsavel = assignee;
      notes.push({ kind: 'ASSIGNEE', text: `Responsável: ${nameOf(d.responsavel)} → ${nameOf(assignee)}` });
    }
  }
  if (patch.labels !== undefined) changes.marcadores = cleanLabels(ctx, patch.labels);
  if (patch.epicId !== undefined) {
    const epic = await cleanEpic(ctx, patch.epicId, level);
    if (epic !== d.epico_id) {
      changes.epico_id = epic;
      const epicRow = epic ? await kanbanItems.byId(epic) : null;
      notes.push({ kind: 'FIELD', text: epicRow ? `Épico: ${kanbanKey(ctx.project.data.chave, num(epicRow.data.numero))} ${epicRow.data.titulo}` : 'Saiu do épico' });
    }
  }
  if (patch.points !== undefined) {
    const points = cleanPoints(patch.points);
    if (points !== d.pontos) {
      changes.pontos = points;
      notes.push({ kind: 'FIELD', text: `Pontos: ${d.pontos || '—'} → ${points || '—'}` });
    }
  }
  if (patch.dueDate !== undefined) {
    const due = cleanDate(patch.dueDate);
    if (due !== d.prazo) {
      changes.prazo = due;
      notes.push({ kind: 'FIELD', text: `Prazo: ${d.prazo || '—'} → ${due || '—'}` });
    }
  }
  if (Object.keys(changes).length) {
    await kanbanItems.update(ctx.item, { ...changes, atualizado_em: now(), atualizado_por: ctx.email });
    for (const note of notes) await addKanbanHistory(orgId, ctx.item, note.kind, note.text, ctx.email);
    if (changes.responsavel) await notifyItem(ctx, ctx.item, [changes.responsavel], `${session.user.name} atribuiu um item a você`);
  }
  return fullItem({ ...ctx, item: (await kanbanItems.byId(itemId))! });
}

export async function moveKanbanItem(session: AuthSession, itemId: string, input: KanbanMoveInput): Promise<KanbanItemSummary> {
  const ctx = await requireKanbanItem(session, itemId, 'EDITOR');
  const status = statusOf(ctx.config, String(input?.statusId ?? ''));
  if (!status) throw new PublicError('Coluna não encontrada.');
  const projectId = ctx.project.data.id;
  const orgId = ctx.project.data.org_id;
  const from = ctx.item.data.status_id;
  await withScriptLock(async () => {
    const item = (await kanbanItems.byId(itemId))!;
    const column = (await kanbanItems.listWhere(orgId, { projeto_id: projectId, status_id: status.id }))
      .filter((r) => r.data.id !== itemId)
      .sort((a, b) => Number(a.data.ordem) - Number(b.data.ordem));
    let order: number;
    const beforeIndex = input.beforeId ? column.findIndex((r) => r.data.id === input.beforeId) : -1;
    if (beforeIndex < 0) order = column.length ? Number(column[column.length - 1]!.data.ordem) + 1000 : Date.now();
    else {
      const next = Number(column[beforeIndex]!.data.ordem);
      const prev = beforeIndex > 0 ? Number(column[beforeIndex - 1]!.data.ordem) : next - 2000;
      order = (prev + next) / 2;
    }
    const wasDone = isDone(ctx.config, item.data.status_id);
    const done = status.category === 'DONE';
    await kanbanItems.update(item, {
      status_id: status.id,
      ordem: String(order),
      concluido_em: done ? (wasDone && item.data.concluido_em ? item.data.concluido_em : now()) : '',
      atualizado_em: now(),
      atualizado_por: ctx.email,
    });
  }, projectLock(projectId));
  const item = (await kanbanItems.byId(itemId))!;
  if (from !== status.id) await addKanbanHistory(orgId, item, 'STATUS', `${statusOf(ctx.config, from)?.name ?? '—'} → ${status.name}`, ctx.email);
  const children = await kanbanItems.listWhere(orgId, { pai_id: itemId });
  return toSummary(item, ctx, children);
}

async function removeItemTree(orgId: string, item: KanbanItemRow): Promise<void> {
  const children = await kanbanItems.listWhere(orgId, { pai_id: item.data.id });
  for (const child of children) await removeItemTree(orgId, child);
  const [comments, history] = await Promise.all([kanbanComments.listWhere(orgId, { item_id: item.data.id }), kanbanHistory.listWhere(orgId, { item_id: item.data.id })]);
  await kanbanComments.remove(comments);
  await kanbanHistory.remove(history);
  await removeAllAttachments(orgId, APP, item.data.id);
  const again = await kanbanItems.byId(item.data.id);
  if (again) await kanbanItems.remove([again]);
}

export async function deleteKanbanItem(session: AuthSession, itemId: string): Promise<void> {
  const ctx = await requireKanbanItem(session, itemId, 'EDITOR');
  if (ctx.access.appRole !== 'ADMIN' && ctx.item.data.criado_por !== ctx.email) throw new PublicError('Só quem criou o item ou o Administrador do app pode excluí-lo.');
  const orgId = ctx.project.data.org_id;
  await withScriptLock(async () => {
    // Épico: os itens dele ficam, sem épico.
    for (const child of await kanbanItems.listWhere(orgId, { epico_id: itemId })) await kanbanItems.update(child, { epico_id: '' });
    await removeItemTree(orgId, ctx.item);
  }, projectLock(ctx.project.data.id));
}

/* ---------------------------------------------------------------------------------------- comentários */

function cleanComment(value: unknown): string {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new PublicError('Escreva o comentário.');
  if (text.length > KANBAN_LIMITS.comment) throw new PublicError(`Comentário com no máximo ${KANBAN_LIMITS.comment} caracteres.`);
  return text;
}

export async function addKanbanComment(session: AuthSession, itemId: string, text: string, mentions: string[] = []): Promise<KanbanItem> {
  const ctx = await requireKanbanItem(session, itemId, 'EDITOR');
  const clean = cleanComment(text);
  const orgId = ctx.project.data.org_id;
  const known = new Map((await people(orgId, [ctx.email])).map((p) => [p.email, p.name] as const));
  const cited = [...new Set(mentions.map((e) => String(e).toLowerCase()))];
  const unknown = cited.find((email) => !known.has(email));
  if (unknown) throw new PublicError(`${unknown} não é membro da organização.`);
  await kanbanComments.insert({
    id: uuid(),
    org_id: orgId,
    projeto_id: ctx.item.data.projeto_id,
    item_id: itemId,
    autor: ctx.email,
    texto: clean,
    mencoes: JSON.stringify(cited),
    criado_em: now(),
    editado_em: '',
  });
  await kanbanItems.update(ctx.item, { atualizado_em: now(), atualizado_por: ctx.email });

  // Central/push: quem foi citado, e o responsável e o relator do item (se não foram citados).
  const author0 = known.get(ctx.email) || ctx.email.split('@')[0]!;
  await notifyItem(ctx, ctx.item, cited, `${author0} mencionou você num comentário`, clean);
  await notifyItem(ctx, ctx.item, [ctx.item.data.responsavel, ctx.item.data.relator].filter((e) => e && !cited.includes(e)), `${author0} comentou um item seu`, clean);
  // Falha de e-mail não desfaz o comentário (vai para o log).
  const key = kanbanKey(ctx.project.data.chave, num(ctx.item.data.numero));
  const url = `${appUrl()}/#/o/${ctx.access.org.data.chave}/projetos/${ctx.project.data.chave}/itens/${key}`;
  const author = known.get(ctx.email) || ctx.email.split('@')[0]!;
  await Promise.all(
    cited
      .filter((email) => email !== ctx.email)
      .map(async (email) => {
        const name = known.get(email) ?? '';
        try {
          await sendEmail({
            to: email,
            subject: `${author} mencionou você em ${key}`,
            text: `Olá${name ? `, ${name.split(' ')[0]}` : ''}!\n\n${author} mencionou você num comentário de ${key} "${ctx.item.data.titulo}":\n\n${clean}\n\nAbrir: ${url}`,
            html: emailHtml({
              title: `${author} mencionou você`,
              paragraphs: [`Em ${key} "${ctx.item.data.titulo}" (${ctx.project.data.nome}, ${ctx.access.org.data.nome}):`, clean],
              action: { label: 'Abrir o item', url },
              footer: 'Você recebeu este e-mail porque alguém mencionou você no Kanban do Zunogrid.',
            }),
          });
        } catch (error) {
          console.error(`Falha ao avisar ${email} da menção: ${error}`);
        }
      }),
  );
  return fullItem({ ...ctx, item: (await kanbanItems.byId(itemId))! });
}

async function requireComment(session: AuthSession, commentId: string): Promise<ItemContext & { comment: KanbanCommentRow }> {
  const comment = await kanbanComments.byId(commentId);
  if (!comment) throw new PublicError('Comentário não encontrado.');
  return { ...(await requireKanbanItem(session, comment.data.item_id, 'EDITOR')), comment };
}

export async function updateKanbanComment(session: AuthSession, commentId: string, text: string): Promise<KanbanItem> {
  const ctx = await requireComment(session, commentId);
  if (ctx.comment.data.autor !== ctx.email) throw new PublicError('Só quem escreveu pode editar o comentário.');
  await kanbanComments.update(ctx.comment, { texto: cleanComment(text), editado_em: now() });
  return fullItem(ctx);
}

export async function deleteKanbanComment(session: AuthSession, commentId: string): Promise<KanbanItem> {
  const ctx = await requireComment(session, commentId);
  if (ctx.comment.data.autor !== ctx.email && ctx.access.appRole !== 'ADMIN') throw new PublicError('Só quem escreveu ou o Administrador do app pode excluir o comentário.');
  await kanbanComments.remove([ctx.comment]);
  return fullItem(ctx);
}

/* ------------------------------------------------------------------------------------------ configurar */

export async function saveKanbanConfig(session: AuthSession, projectId: string, input: KanbanConfig): Promise<KanbanConfig> {
  const ctx = await requireProject(session, projectId, 'ADMIN');
  const config = cleanConfig(structuredClone(input));
  const orgId = ctx.project.data.org_id;
  await withScriptLock(async () => {
    const items = await kanbanItems.listWhere(orgId, { projeto_id: projectId });
    const old = configOf((await findProjectById(projectId))!);
    for (const status of old.statuses) {
      if (config.statuses.some((s) => s.id === status.id)) continue;
      if (items.some((i) => i.data.status_id === status.id)) throw new PublicError(`Mova os itens da coluna "${status.name}" antes de excluí-la.`);
    }
    for (const type of old.types) {
      const next = config.types.find((t) => t.id === type.id);
      const used = items.some((i) => i.data.tipo_id === type.id);
      if (!next && used) throw new PublicError(`Há itens do tipo "${type.name}": troque o tipo deles antes de excluí-lo.`);
      if (next && used && next.level !== type.level) throw new PublicError(`Há itens do tipo "${type.name}": o nível dele não pode mudar.`);
    }
    // Marcador excluído sai dos itens.
    const keep = new Set(config.labels.map((l) => l.id));
    for (const item of items) {
      const labels = parse<string[]>(item.data.marcadores, []);
      if (labels.some((id) => !keep.has(id))) await kanbanItems.update(item, { marcadores: JSON.stringify(labels.filter((id) => keep.has(id))) });
    }
    await updateProjectRow((await findProjectById(projectId))!, {
      kanban_colunas: JSON.stringify(config.statuses),
      kanban_tipos: JSON.stringify(config.types),
      kanban_marcadores: JSON.stringify(config.labels),
    });
  }, projectLock(projectId));
  return config;
}
