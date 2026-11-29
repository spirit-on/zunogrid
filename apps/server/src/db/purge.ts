import { platform } from '../platform/context';
import { declaredTables, type TableRow } from './table';

/**
 * Limpeza dos dados de um app (ver orgs/purge.ts): leitura em lotes, sem o cache da chamada, e remoção direta.
 * Só coleções declaradas, e todo filtro precisa prender a org (`org_id`) ou um recurso (`*_id` / `recurso_id`), para
 * um engano nunca virar "apagar a coleção inteira".
 */
function check(collection: string, filters: Record<string, string>) {
  const columns = declaredTables.get(collection);
  if (!columns) throw new Error(`Coleção não declarada: ${collection}`);
  const keys = Object.keys(filters);
  if (!keys.every((k) => columns.includes(k))) throw new Error(`Filtro com coluna inexistente em ${collection}: ${keys.join(',')}`);
  if (!keys.some((k) => (k === 'org_id' || k.endsWith('_id')) && filters[k])) throw new Error(`Filtro sem org/recurso em ${collection}`);
}

export async function takeDocs(collection: string, filters: Record<string, string>, limit?: number): Promise<TableRow<string>[]> {
  check(collection, filters);
  const docs = await platform().store.where(collection, filters, limit);
  return docs.map((d) => ({ docId: d.id, data: d.data }));
}

export async function deleteDocs(collection: string, ids: string[]): Promise<void> {
  if (!declaredTables.has(collection)) throw new Error(`Coleção não declarada: ${collection}`);
  if (ids.length) await platform().store.remove(collection, ids);
}

export async function removeLiveDocs(keys: string[]): Promise<void> {
  if (keys.length) await platform().store.removeLive(keys);
}

export async function markPublicGone(liveId: string): Promise<void> {
  if (liveId) await platform().store.replacePublic(liveId, { gone: true });
}
