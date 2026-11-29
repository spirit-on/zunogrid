import {
  DEFAULT_KANBAN_CONFIG,
  KANBAN_PRIORITIES,
  kanbanKey,
  kanbanNumberOf,
  type AttachmentInfo,
  type AttachmentUpload,
  type KanbanComment,
  type KanbanConfig,
  type KanbanHistoryEntry,
  type KanbanItem,
  type KanbanItemSummary,
  type Project,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';

/** App Kanban no servidor falso do `pnpm dev` (localStorage). Mesmas regras do servidor, simplificadas. */
const KEY = 'smarthub.mock.kanban';
/** Conteúdo dos anexos só na memória da aba (o localStorage não comporta arquivos). */
const fileData = new Map<string, string>();

interface StoredItem extends Omit<KanbanItemSummary, 'key' | 'subtasks'> {
  description: string;
  createdBy: string;
}

interface State {
  config: Record<string, KanbanConfig>;
  seq: Record<string, number>;
  items: StoredItem[];
  comments: (KanbanComment & { itemId: string })[];
  history: (KanbanHistoryEntry & { itemId: string })[];
  files?: (AttachmentInfo & { itemId: string })[];
}

type KanbanMock = Pick<
  ServerApi,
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
> & {
  ownsAttachment(id: string): boolean;
  uploadFile(token: string, input: AttachmentUpload): AttachmentInfo;
  downloadFile(token: string, id: string): { name: string; mimeType: string; data: string };
  deleteFile(token: string, id: string): void;
};

export function createKanbanMock(ctx: MockContext): KanbanMock {
  const load = () => ctx.load<State>(KEY, { config: {}, seq: {}, items: [], comments: [], history: [] });
  const save = (state: State) => ctx.save(KEY, state);
  const now = () => new Date().toISOString();

  function project(token: string, projectId: string, min: 'VIEWER' | 'EDITOR' | 'ADMIN' = 'VIEWER') {
    const p = ctx.load<Project[]>('smarthub.mock.projects', []).find((x) => x.id === projectId);
    if (!p) throw new Error('Projeto não encontrado.');
    const { session, org } = ctx.requireOrg(token, p.organizationId);
    if (!org.apps.includes('projetos')) throw new Error('Projeto não encontrado.');
    const role = org.appRoles.projetos;
    const rank = { VIEWER: 0, EDITOR: 1, ADMIN: 2 };
    if (rank[role] < rank[min]) throw new Error(min === 'ADMIN' ? 'Só o Administrador do app pode fazer isso.' : 'Você não tem permissão para fazer isso.');
    const state = load();
    const config = state.config[p.id] ?? DEFAULT_KANBAN_CONFIG;
    return { p, org, role, me: session.user.email.toLowerCase(), state, config };
  }

  function summary(state: State, p: Project, config: KanbanConfig, item: StoredItem): KanbanItemSummary {
    const subs = state.items.filter((i) => i.parentId === item.id);
    const done = (statusId: string) => config.statuses.find((s) => s.id === statusId)?.category === 'DONE';
    return { ...item, key: kanbanKey(p.key, item.number), subtasks: { total: subs.length, done: subs.filter((s) => done(s.statusId)).length } };
  }

  function full(token: string, itemId: string): KanbanItem {
    const item = load().items.find((i) => i.id === itemId);
    if (!item) throw new Error('Item não encontrado.');
    const { p, state, config, role, me } = project(token, item.projectId);
    return {
      ...summary(state, p, config, item),
      description: item.description,
      createdBy: item.createdBy,
      subtaskItems: state.items.filter((i) => i.parentId === item.id).map((i) => summary(state, p, config, i)),
      commentList: state.comments.filter((c) => c.itemId === item.id),
      history: state.history.filter((h) => h.itemId === item.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      canDelete: role === 'ADMIN' || (role === 'EDITOR' && item.createdBy === me),
      attachments: (state.files ?? []).filter((f) => f.itemId === item.id).map(({ itemId: _i, ...info }) => info),
    };
  }

  function log(state: State, itemId: string, kind: KanbanHistoryEntry['kind'], text: string, me: string) {
    state.history.push({ id: crypto.randomUUID(), itemId, kind, text, author: me, authorName: ctx.nameFromEmail(me), createdAt: now() });
  }

  function itemOf(token: string, itemId: string, min: 'VIEWER' | 'EDITOR' | 'ADMIN' = 'EDITOR') {
    const found = load().items.find((i) => i.id === itemId);
    if (!found) throw new Error('Item não encontrado.');
    const access = project(token, found.projectId, min);
    const item = access.state.items.find((i) => i.id === itemId)!;
    return { ...access, item };
  }

  return {
    ownsAttachment: (id) => (load().files ?? []).some((f) => f.id === id),
    uploadFile(token, input) {
      const { state, me } = itemOf(token, input.recordId);
      if (input.data.length > 14_000_000) throw new Error('O arquivo passa de 10 MB.');
      const info: AttachmentInfo = {
        id: crypto.randomUUID(),
        name: input.name,
        mimeType: input.mimeType,
        size: Math.floor((input.data.length * 3) / 4),
        uploadedBy: me,
        uploadedByName: ctx.nameFromEmail(me),
        uploadedAt: now(),
      };
      fileData.set(info.id, input.data);
      state.files = [...(state.files ?? []), { ...info, itemId: input.recordId }];
      log(state, input.recordId, 'ATTACHMENT', `Anexou ${input.name}.`, me);
      save(state);
      return info;
    },
    downloadFile(token, id) {
      const file = (load().files ?? []).find((f) => f.id === id);
      if (!file) throw new Error('Anexo não encontrado.');
      itemOf(token, file.itemId, 'VIEWER');
      const data = fileData.get(id);
      if (!data) throw new Error('No modo de teste, o anexo só abre na aba que enviou.');
      return { name: file.name, mimeType: file.mimeType, data };
    },
    deleteFile(token, id) {
      const file = (load().files ?? []).find((f) => f.id === id);
      if (!file) throw new Error('Anexo não encontrado.');
      const { state, me, role } = itemOf(token, file.itemId);
      if (file.uploadedBy !== me && role !== 'ADMIN') throw new Error('Só quem enviou ou o Administrador do app pode excluir.');
      state.files = (state.files ?? []).filter((f) => f.id !== id);
      log(state, file.itemId, 'ATTACHMENT', `Excluiu o anexo ${file.name}.`, me);
      save(state);
    },
    getKanbanBoard(token, projectId) {
      const { p, state, config, org, me } = project(token, projectId);
      const items = state.items.filter((i) => i.projectId === p.id).map((i) => summary(state, p, config, i));
      const emails = new Set([...ctx.memberEmails(org.id), me]);
      return {
        projectId: p.id,
        projectKey: p.key,
        projectName: p.name,
        config,
        items,
        people: [...emails].map((email) => ({ email, name: ctx.nameFromEmail(email) })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      };
    },
    getKanbanItem(token, projectId, itemKey) {
      const { p, state } = project(token, projectId);
      const n = kanbanNumberOf(p.key, itemKey);
      const item = state.items.find((i) => i.projectId === p.id && i.number === n);
      if (!item) throw new Error('Item não encontrado.');
      return full(token, item.id);
    },
    createKanbanItem(token, projectId, input) {
      const { p, state, config, me } = project(token, projectId, 'EDITOR');
      const type = config.types.find((t) => t.id === input.typeId);
      if (!type) throw new Error('Tipo não encontrado.');
      if (!input.title.trim()) throw new Error('Dê um título ao item.');
      if (type.level === 'SUBTASK' && !input.parentId) throw new Error('Subtarefa precisa de um item pai deste projeto.');
      const status = config.statuses.find((s) => s.id === input.statusId) ?? config.statuses.find((s) => s.category === 'TODO') ?? config.statuses[0]!;
      const number = (state.seq[p.id] ?? 0) + 1;
      state.seq[p.id] = number;
      const at = now();
      const item: StoredItem = {
        id: crypto.randomUUID(),
        number,
        projectId: p.id,
        typeId: type.id,
        statusId: status.id,
        title: input.title.trim(),
        description: input.description?.trim() ?? '',
        priority: input.priority ?? 'MEDIUM',
        assignee: input.assignee || null,
        reporter: me,
        labels: input.labels ?? [],
        epicId: type.level === 'STANDARD' ? (input.epicId ?? null) : null,
        parentId: type.level === 'SUBTASK' ? (input.parentId ?? null) : null,
        points: input.points ?? null,
        dueDate: input.dueDate ?? null,
        order: Date.now(),
        createdAt: at,
        updatedAt: at,
        doneAt: status.category === 'DONE' ? at : null,
        createdBy: me,
      };
      state.items.push(item);
      log(state, item.id, 'CREATED', `Criou o item (${type.name}).`, me);
      save(state);
      return full(token, item.id);
    },
    updateKanbanItem(token, itemId, patch) {
      const { state, item, config, me } = itemOf(token, itemId);
      const label = (v: string) => KANBAN_PRIORITIES.find((x) => x.value === v)?.label ?? v;
      if (patch.priority && patch.priority !== item.priority) log(state, itemId, 'FIELD', `Prioridade: ${label(item.priority)} → ${label(patch.priority)}`, me);
      if (patch.assignee !== undefined && (patch.assignee || null) !== item.assignee)
        log(state, itemId, 'ASSIGNEE', `Responsável: ${item.assignee ? ctx.nameFromEmail(item.assignee) : 'ninguém'} → ${patch.assignee ? ctx.nameFromEmail(patch.assignee) : 'ninguém'}`, me);
      if (patch.typeId && patch.typeId !== item.typeId) {
        const from = config.types.find((t) => t.id === item.typeId);
        const to = config.types.find((t) => t.id === patch.typeId);
        if (!to || to.level !== from?.level) throw new Error('Troque só por um tipo do mesmo nível (épico, item ou subtarefa).');
      }
      Object.assign(item, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), { updatedAt: now() });
      if (patch.assignee === '') item.assignee = null;
      save(state);
      return full(token, itemId);
    },
    moveKanbanItem(token, itemId, input) {
      const { p, state, item, config, me } = itemOf(token, itemId);
      const status = config.statuses.find((s) => s.id === input.statusId);
      if (!status) throw new Error('Coluna não encontrada.');
      const column = state.items.filter((i) => i.projectId === item.projectId && i.statusId === status.id && i.id !== itemId).sort((a, b) => a.order - b.order);
      const at = input.beforeId ? column.findIndex((i) => i.id === input.beforeId) : -1;
      item.order = at < 0 ? (column.length ? column[column.length - 1]!.order + 1000 : Date.now()) : ((at > 0 ? column[at - 1]!.order : column[at]!.order - 2000) + column[at]!.order) / 2;
      if (item.statusId !== status.id) log(state, itemId, 'STATUS', `${config.statuses.find((s) => s.id === item.statusId)?.name ?? '—'} → ${status.name}`, me);
      const wasDone = config.statuses.find((s) => s.id === item.statusId)?.category === 'DONE';
      item.statusId = status.id;
      item.doneAt = status.category === 'DONE' ? (wasDone ? item.doneAt : now()) : null;
      item.updatedAt = now();
      save(state);
      return summary(state, p, config, item);
    },
    deleteKanbanItem(token, itemId) {
      const { state, item, role, me } = itemOf(token, itemId);
      if (role !== 'ADMIN' && item.createdBy !== me) throw new Error('Só quem criou o item ou o Administrador do app pode excluí-lo.');
      const gone = new Set([itemId, ...state.items.filter((i) => i.parentId === itemId).map((i) => i.id)]);
      state.items = state.items.filter((i) => !gone.has(i.id)).map((i) => (i.epicId === itemId ? { ...i, epicId: null } : i));
      state.comments = state.comments.filter((c) => !gone.has(c.itemId));
      state.history = state.history.filter((h) => !gone.has(h.itemId));
      save(state);
    },
    addKanbanComment(token, itemId, text, mentions) {
      const { state, item, me } = itemOf(token, itemId);
      if (!text.trim()) throw new Error('Escreva o comentário.');
      state.comments.push({ id: crypto.randomUUID(), itemId, author: me, authorName: ctx.nameFromEmail(me), text: text.trim(), mentions, createdAt: now(), editedAt: '' });
      item.updatedAt = now();
      save(state);
      return full(token, itemId);
    },
    updateKanbanComment(token, commentId, text) {
      const state = load();
      const comment = state.comments.find((c) => c.id === commentId);
      if (!comment) throw new Error('Comentário não encontrado.');
      const { me } = itemOf(token, comment.itemId);
      if (comment.author !== me) throw new Error('Só quem escreveu pode editar o comentário.');
      const fresh = load();
      Object.assign(fresh.comments.find((c) => c.id === commentId)!, { text: text.trim(), editedAt: now() });
      save(fresh);
      return full(token, comment.itemId);
    },
    deleteKanbanComment(token, commentId) {
      const state = load();
      const comment = state.comments.find((c) => c.id === commentId);
      if (!comment) throw new Error('Comentário não encontrado.');
      const { me, role } = itemOf(token, comment.itemId);
      if (comment.author !== me && role !== 'ADMIN') throw new Error('Só quem escreveu ou o Administrador do app pode excluir o comentário.');
      state.comments = state.comments.filter((c) => c.id !== commentId);
      save(state);
      return full(token, comment.itemId);
    },
    saveKanbanConfig(token, projectId, input) {
      const { p, state, config } = project(token, projectId, 'ADMIN');
      const fill = <T extends { id: string }>(list: T[]) => list.map((x) => ({ ...x, id: x.id || crypto.randomUUID().slice(0, 8) }));
      const next: KanbanConfig = { statuses: fill(input.statuses), types: fill(input.types), labels: fill(input.labels) };
      if (!next.statuses.some((s) => s.category === 'DONE')) throw new Error('Tenha pelo menos uma coluna de "Concluído".');
      for (const s of config.statuses) {
        if (!next.statuses.some((x) => x.id === s.id) && state.items.some((i) => i.projectId === p.id && i.statusId === s.id)) throw new Error(`Mova os itens da coluna "${s.name}" antes de excluí-la.`);
      }
      const keep = new Set(next.labels.map((l) => l.id));
      for (const i of state.items) if (i.projectId === p.id) i.labels = i.labels.filter((id) => keep.has(id));
      state.config[p.id] = next;
      save(state);
      return next;
    },
  };
}
