import type { KanbanConfig, KanbanItemInput, KanbanItemPatch, ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import { PublicError } from '../lib/errors';
import * as kanban from '../kanban/service';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const projectId = (value: unknown) => requireString(value, 'Projeto não encontrado.', 100);
const itemId = (value: unknown) => requireString(value, 'Item não encontrado.', 100);
const commentId = (value: unknown) => requireString(value, 'Comentário não encontrado.', 100);
const text = (value: unknown, max: number) => {
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const optText = (value: unknown, max: number) => (value === undefined ? undefined : text(value, max));
const optNullable = (value: unknown, max: number) => (value === undefined ? undefined : value === null ? null : text(value, max));
const optNumber = (value: unknown) => {
  if (value === undefined || value === null) return value as undefined | null;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new PublicError('Requisição inválida.');
  return value;
};
const stringList = (value: unknown, max = 100) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > max) throw new PublicError('Requisição inválida.');
  return value.map((v) => text(v, 254));
};

function parsePatch(value: unknown): KanbanItemPatch {
  const d = requireObject(value);
  return {
    typeId: optText(d.typeId, 40),
    title: optText(d.title, 1000),
    description: optText(d.description, 30_000),
    priority: optText(d.priority, 20) as KanbanItemPatch['priority'],
    assignee: optNullable(d.assignee, 254),
    labels: stringList(d.labels),
    epicId: optNullable(d.epicId, 100),
    points: optNumber(d.points),
    dueDate: optNullable(d.dueDate, 10),
  };
}

function parseInput(value: unknown): KanbanItemInput {
  const d = requireObject(value);
  return { ...parsePatch(value), typeId: text(d.typeId, 40), title: text(d.title, 1000), statusId: optText(d.statusId, 40), parentId: optNullable(d.parentId, 100) } as KanbanItemInput;
}

function parseConfig(value: unknown): KanbanConfig {
  const d = requireObject(value);
  const list = (v: unknown) => {
    if (!Array.isArray(v) || v.length > 100) throw new PublicError('Configuração inválida.');
    return v.map((x) => requireObject(x));
  };
  return {
    statuses: list(d.statuses).map((s) => ({ id: String(s.id ?? '').slice(0, 40), name: text(s.name, 200), category: text(s.category, 10) })) as KanbanConfig['statuses'],
    types: list(d.types).map((t) => ({ id: String(t.id ?? '').slice(0, 40), name: text(t.name, 200), color: text(t.color, 20), level: text(t.level, 10) })) as KanbanConfig['types'],
    labels: list(d.labels).map((l) => ({ id: String(l.id ?? '').slice(0, 40), name: text(l.name, 200), color: text(l.color, 20) })) as KanbanConfig['labels'],
  };
}

type KanbanApi = Pick<
  ServerImpl,
  | 'getKanbanBoard'
  | 'getKanbanItem'
  | 'createKanbanItem'
  | 'updateKanbanItem'
  | 'moveKanbanItem'
  | 'deleteKanbanItem'
  | 'addKanbanComment'
  | 'updateKanbanComment'
  | 'deleteKanbanComment'
  | 'saveKanbanConfig'
>;

/** App Kanban (id `projetos`). */
export const kanbanApi: KanbanApi = {
  getKanbanBoard: expose('getKanbanBoard', async (token, pid) => kanban.getKanbanBoard(await requireSession(token), projectId(pid))),
  getKanbanItem: expose('getKanbanItem', async (token, pid, key) => kanban.getKanbanItem(await requireSession(token), projectId(pid), text(key, 30))),
  createKanbanItem: expose('createKanbanItem', async (token, pid, input) => kanban.createKanbanItem(await requireSession(token), projectId(pid), parseInput(input))),
  updateKanbanItem: expose('updateKanbanItem', async (token, iid, patch) => kanban.updateKanbanItem(await requireSession(token), itemId(iid), parsePatch(patch))),
  moveKanbanItem: expose('moveKanbanItem', async (token, iid, input) => {
    const d = requireObject(input);
    return kanban.moveKanbanItem(await requireSession(token), itemId(iid), { statusId: text(d.statusId, 40), beforeId: d.beforeId === null || d.beforeId === undefined ? null : itemId(d.beforeId) });
  }),
  deleteKanbanItem: expose('deleteKanbanItem', async (token, iid) => kanban.deleteKanbanItem(await requireSession(token), itemId(iid))),
  addKanbanComment: expose('addKanbanComment', async (token, iid, body, mentions) =>
    kanban.addKanbanComment(await requireSession(token), itemId(iid), text(body, 20_000), stringList(mentions, 50) ?? []),
  ),
  updateKanbanComment: expose('updateKanbanComment', async (token, cid, body) => kanban.updateKanbanComment(await requireSession(token), commentId(cid), text(body, 20_000))),
  deleteKanbanComment: expose('deleteKanbanComment', async (token, cid) => kanban.deleteKanbanComment(await requireSession(token), commentId(cid))),
  saveKanbanConfig: expose('saveKanbanConfig', async (token, pid, config) => kanban.saveKanbanConfig(await requireSession(token), projectId(pid), parseConfig(config))),
};
