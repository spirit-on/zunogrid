/**
 * App Documentos (Zuno Docs): árvore de páginas da org (Organização/Privado) e conteúdo em Yjs, editado por várias
 * pessoas ao mesmo tempo. O servidor guarda o estado compactado e as atualizações numeradas (`seq`); a tela é avisada
 * pelo canal `live/docs.<id>` (versão = último `seq`, mais os cursores).
 */

/** Tipo de item da árvore. A fase 1 só tem páginas de texto; pastas, arquivos, Show e Sheet entram depois. */
export type DocItemType = 'DOC';

export interface DocItem {
  id: string;
  organizationId: string;
  type: DocItemType;
  /** null = raiz da seção. */
  parentId: string | null;
  /** Ordenação entre irmãos (texto comparado com `<`). */
  order: string;
  title: string;
  /** Emoji (vazio = sem ícone). */
  icon: string;
  /** Privada: só quem criou vê. */
  private: boolean;
  createdBy: string;
  createdByName: string;
  updatedAt: string;
  updatedByName: string;
  canEdit: boolean;
  canDelete: boolean;
}

export interface DocItemInput {
  parentId: string | null;
  private: boolean;
  title?: string;
  icon?: string;
}

export interface DocItemPatch {
  title?: string;
  icon?: string;
}

/** Atualização Yjs em base64, com o número de ordem dado pelo servidor. */
export interface DocUpdate {
  seq: number;
  data: string;
}

/**
 * O que falta para a tela alcançar o servidor. `state` != null: aplique o estado inteiro (quem ficou para trás da
 * compactação) e depois `updates`. `seq`: o último número que a tela passa a conhecer.
 */
export interface DocSync {
  seq: number;
  state: string | null;
  updates: DocUpdate[];
}

export interface DocOpen {
  item: DocItem;
  sync: DocSync;
}

/** Cursor de outra pessoa (do canal ao vivo). `cursor`: JSON opaco montado pelo front. */
export interface DocCursor {
  key: string;
  name: string;
  cursor: string;
}

export const DOCS_LIMITS = {
  title: 120,
  icon: 16,
  /** Base64 de uma atualização (≈ 256 KB). */
  update: 350_000,
  /** Base64 do estado compactado (o Firestore guarda até 1 MB por documento). */
  state: 900_000,
  /** Atualizações soltas antes de compactar. */
  compactAfter: 100,
  cursor: 2_000,
  items: 2_000,
} as const;

export const DOC_TOO_BIG_MESSAGE = 'Esta página ficou grande demais. Divida o conteúdo em subpáginas.';
export const DOC_UNTITLED = 'Sem título';
