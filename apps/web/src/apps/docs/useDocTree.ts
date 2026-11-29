import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { DocItem, DocItemInput, DocItemPatch } from '@smarthub/shared';
import { api, errorMessage } from '../../api';
import { useSession } from '../../auth/useAuth';
import { useOrg } from '../../orgs/OrgLayout';

export type TreeState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; items: DocItem[] };

export interface DocTree {
  state: TreeState;
  reload(): void;
  create(input: DocItemInput): Promise<DocItem>;
  update(itemId: string, patch: DocItemPatch): Promise<DocItem>;
  /** Troca o item na árvore sem chamar o servidor (ex.: o título digitado, antes de salvar). */
  patchLocal(itemId: string, patch: Partial<DocItem>): void;
  move(itemId: string, parentId: string | null, beforeId: string | null, isPrivate: boolean): Promise<void>;
  remove(itemId: string): Promise<string[]>;
}

export const DocTreeContext = createContext<DocTree | null>(null);

export function useDocTree(): DocTree {
  const tree = useContext(DocTreeContext);
  if (!tree) throw new Error('useDocTree fora do DocsLayout.');
  return tree;
}

/** Carrega a árvore da org e guarda as mudanças (as respostas do servidor substituem o que a tela tinha). */
export function useDocTreeState(): DocTree {
  const { token } = useSession();
  const { org } = useOrg();
  const [state, setState] = useState<TreeState>({ status: 'loading' });
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let alive = true;
    api.listDocItems(token, org.id).then(
      (items) => alive && setState({ status: 'ready', items }),
      (err) => alive && setState({ status: 'error', message: errorMessage(err) }),
    );
    return () => {
      alive = false;
    };
  }, [token, org.id, generation]);

  const withItems = useCallback((fn: (items: DocItem[]) => DocItem[]) => {
    setState((s) => (s.status === 'ready' ? { status: 'ready', items: fn(s.items) } : s));
  }, []);
  const upsert = useCallback((item: DocItem) => withItems((items) => (items.some((i) => i.id === item.id) ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item])), [withItems]);

  return useMemo<DocTree>(
    () => ({
      state,
      reload: () => setGeneration((g) => g + 1),
      async create(input) {
        const item = await api.createDocItem(token, org.id, input);
        upsert(item);
        return item;
      },
      async update(itemId, patch) {
        const item = await api.updateDocItem(token, itemId, patch);
        upsert(item);
        return item;
      },
      patchLocal: (itemId, patch) => withItems((items) => items.map((i) => (i.id === itemId ? { ...i, ...patch } : i))),
      async move(itemId, parentId, beforeId, isPrivate) {
        const items = await api.moveDocItem(token, itemId, parentId, beforeId, isPrivate);
        setState({ status: 'ready', items });
      },
      async remove(itemId) {
        const ids = await api.deleteDocItem(token, itemId);
        withItems((items) => items.filter((i) => !ids.includes(i.id)));
        return ids;
      },
    }),
    [state, token, org.id, upsert, withItems],
  );
}

/** Filhos de cada página (e as raízes de cada seção), na ordem. */
export function childrenMap(items: DocItem[]): Map<string, DocItem[]> {
  const map = new Map<string, DocItem[]>();
  for (const item of items) {
    const key = item.parentId ?? (item.private ? 'root:private' : 'root:org');
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  for (const list of map.values()) list.sort((a, b) => a.order.localeCompare(b.order));
  return map;
}

/** Ids da página e de todas as descendentes. */
export function descendantIds(items: DocItem[], rootId: string): Set<string> {
  const out = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of items) {
      if (item.parentId && out.has(item.parentId) && !out.has(item.id)) {
        out.add(item.id);
        grew = true;
      }
    }
  }
  return out;
}
