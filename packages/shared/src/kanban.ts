import type { AttachmentInfo } from './attachments';
import type { TagColor } from './contacts';

/**
 * App Kanban (id `projetos`): cada projeto da org é um quadro com itens `<CHAVE>-<n>`. Configuração do quadro
 * (colunas, tipos, marcadores) no próprio projeto; itens, comentários e histórico em coleções `kanban_*`.
 * Ver docs/superpowers/specs/2026-11-29-kanban-design.md.
 */

export type KanbanCategory = 'TODO' | 'DOING' | 'DONE';
export const KANBAN_CATEGORIES: { value: KanbanCategory; label: string }[] = [
  { value: 'TODO', label: 'A fazer' },
  { value: 'DOING', label: 'Em andamento' },
  { value: 'DONE', label: 'Concluído' },
];

/** Nível do tipo: épico (agrupa), padrão (vai para o quadro) ou subtarefa (pertence a um item). */
export type KanbanLevel = 'EPIC' | 'STANDARD' | 'SUBTASK';

export interface KanbanStatus {
  id: string;
  name: string;
  category: KanbanCategory;
}

export interface KanbanType {
  id: string;
  name: string;
  color: TagColor;
  level: KanbanLevel;
}

export interface KanbanLabel {
  id: string;
  name: string;
  color: TagColor;
}

export interface KanbanConfig {
  statuses: KanbanStatus[];
  types: KanbanType[];
  labels: KanbanLabel[];
}

export type KanbanPriority = 'HIGHEST' | 'HIGH' | 'MEDIUM' | 'LOW' | 'LOWEST';
export const KANBAN_PRIORITIES: { value: KanbanPriority; label: string; color: string }[] = [
  { value: 'HIGHEST', label: 'Altíssima', color: 'red' },
  { value: 'HIGH', label: 'Alta', color: 'orange' },
  { value: 'MEDIUM', label: 'Média', color: 'yellow' },
  { value: 'LOW', label: 'Baixa', color: 'teal' },
  { value: 'LOWEST', label: 'Baixíssima', color: 'gray' },
];
export const isKanbanPriority = (v: unknown): v is KanbanPriority => KANBAN_PRIORITIES.some((p) => p.value === v);

export const KANBAN_LIMITS = {
  title: 255,
  description: 20_000,
  comment: 10_000,
  statuses: 12,
  types: 12,
  labels: 60,
  name: 40,
  points: 999,
  /** Concluídos há mais que isso saem do quadro (continuam na lista). */
  boardDoneDays: 14,
} as const;

export interface KanbanPerson {
  email: string;
  name: string;
}

/** Item como aparece no quadro e na lista. */
export interface KanbanItemSummary {
  id: string;
  key: string;
  number: number;
  projectId: string;
  typeId: string;
  statusId: string;
  title: string;
  priority: KanbanPriority;
  assignee: string | null;
  reporter: string;
  labels: string[];
  epicId: string | null;
  parentId: string | null;
  points: number | null;
  dueDate: string | null;
  order: number;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  /** Subtarefas: total e concluídas (só nos itens que têm). */
  subtasks: { total: number; done: number };
}

export interface KanbanComment {
  id: string;
  author: string;
  authorName: string;
  text: string;
  mentions: string[];
  createdAt: string;
  editedAt: string;
}

export type KanbanHistoryKind = 'CREATED' | 'STATUS' | 'ASSIGNEE' | 'FIELD' | 'ATTACHMENT';

export interface KanbanHistoryEntry {
  id: string;
  kind: KanbanHistoryKind;
  text: string;
  author: string;
  authorName: string;
  createdAt: string;
}

export interface KanbanItem extends KanbanItemSummary {
  description: string;
  createdBy: string;
  subtaskItems: KanbanItemSummary[];
  commentList: KanbanComment[];
  history: KanbanHistoryEntry[];
  attachments: AttachmentInfo[];
  /** Pode excluir (quem criou, sendo Editor; ou Administrador). */
  canDelete: boolean;
}

export interface KanbanBoard {
  projectId: string;
  projectKey: string;
  projectName: string;
  config: KanbanConfig;
  /** Todos os itens do projeto (épicos e subtarefas inclusive); a tela separa por nível. */
  items: KanbanItemSummary[];
  people: KanbanPerson[];
}

export interface KanbanItemInput {
  typeId: string;
  statusId?: string;
  title: string;
  description?: string;
  priority?: KanbanPriority;
  assignee?: string | null;
  labels?: string[];
  epicId?: string | null;
  parentId?: string | null;
  points?: number | null;
  dueDate?: string | null;
}

/** Só os campos enviados mudam. */
export type KanbanItemPatch = Partial<Omit<KanbanItemInput, 'parentId' | 'statusId'>>;

export interface KanbanMoveInput {
  statusId: string;
  /** Item que fica logo depois (null = fim da coluna). */
  beforeId: string | null;
}

export const kanbanKey = (projectKey: string, number: number) => `${projectKey}-${number}`;

/** "SHV-12" → 12 (outra chave ou formato: null). */
export function kanbanNumberOf(projectKey: string, itemKey: string): number | null {
  const m = /^([A-Z][A-Z0-9]{1,9})-(\d{1,7})$/.exec(itemKey.toUpperCase());
  return m && m[1] === projectKey.toUpperCase() ? Number(m[2]) : null;
}

export const DEFAULT_KANBAN_CONFIG: KanbanConfig = {
  statuses: [
    { id: 'todo', name: 'A fazer', category: 'TODO' },
    { id: 'doing', name: 'Em andamento', category: 'DOING' },
    { id: 'review', name: 'Em revisão', category: 'DOING' },
    { id: 'done', name: 'Concluído', category: 'DONE' },
  ],
  types: [
    { id: 'epic', name: 'Épico', color: 'grape', level: 'EPIC' },
    { id: 'story', name: 'História', color: 'green', level: 'STANDARD' },
    { id: 'task', name: 'Tarefa', color: 'blue', level: 'STANDARD' },
    { id: 'bug', name: 'Bug', color: 'red', level: 'STANDARD' },
    { id: 'subtask', name: 'Subtarefa', color: 'cyan', level: 'SUBTASK' },
  ],
  labels: [],
};
