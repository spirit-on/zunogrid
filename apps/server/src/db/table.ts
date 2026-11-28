import { randomUUID } from 'node:crypto';
import { clearCache, context, platform } from '../platform/context';

/**
 * Uma coleção do Firestore tratada como tabela: cada documento é um registro de campos de texto (o mesmo formato
 * das antigas abas da planilha). Só `db/` usa isto.
 *
 * - O id do documento é o campo `id` (quando a tabela tem) ou `idOf(data)` (quando declarado) ou um UUID.
 * - Leituras ficam em cache durante a chamada (ver platform/context); gravar numa coleção limpa o cache dela.
 */
export interface TableRow<C extends string> {
  /** Id do documento. */
  docId: string;
  data: Record<C, string>;
}

export interface Table<C extends string> {
  all(): Promise<TableRow<C>[]>;
  /** Igualdade num campo (consulta no Firestore; não lê a coleção inteira). */
  where(field: C, value: string): Promise<TableRow<C>[]>;
  find(predicate: (row: Record<C, string>) => boolean): Promise<TableRow<C> | null>;
  byDocId(id: string): Promise<TableRow<C> | null>;
  insert(data: Partial<Record<C, string>>): Promise<TableRow<C>>;
  update(row: TableRow<C>, patch: Partial<Record<C, string>>): Promise<void>;
  deleteRows(rows: TableRow<C>[]): Promise<void>;
}

/** Nomes das coleções declaradas (documentação e testes). */
export const declaredTables = new Map<string, readonly string[]>();

export function defineTable<C extends string>(name: string, columns: readonly C[], idOf?: (data: Record<C, string>) => string): () => Table<C> {
  declaredTables.set(name, columns);
  return () => openTable(name, columns, idOf);
}

function openTable<C extends string>(name: string, columns: readonly C[], idOf?: (data: Record<C, string>) => string): Table<C> {
  const store = () => platform().store;
  const normalize = (data: Partial<Record<string, string>>) => Object.fromEntries(columns.map((c) => [c, (data[c] ?? '').trim()])) as Record<C, string>;
  const toRow = (doc: { id: string; data: Record<string, string> }): TableRow<C> => ({ docId: doc.id, data: normalize(doc.data) });
  const cached = (key: string, load: () => Promise<{ id: string; data: Record<string, string> }[]>) => {
    const { cache } = context();
    let hit = cache.get(key);
    if (!hit) cache.set(key, (hit = load()));
    // Cópias: quem altera `row.data` não mexe no cache.
    return hit.then((docs) => docs.map(toRow));
  };

  const all = () => cached(name, () => store().all(name));
  return {
    all,
    where: (field, value) => cached(`${name}|${field}=${value}`, () => store().where(name, field, value)),
    find: async (predicate) => (await all()).find((row) => predicate(row.data)) ?? null,
    async byDocId(id) {
      if (!id || id.includes('/')) return null;
      const doc = await store().get(name, id);
      return doc ? toRow(doc) : null;
    },
    async insert(data) {
      const record = normalize(data);
      const id = idOf?.(record) || ((columns as readonly string[]).includes('id') && (record as Record<string, string>).id) || randomUUID();
      await store().set(name, id, record);
      clearCache(name);
      return { docId: id, data: record };
    },
    async update(row, patch) {
      const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => (columns as readonly string[]).includes(k) && v !== undefined)) as Record<string, string>;
      await store().update(name, row.docId, clean);
      Object.assign(row.data, clean);
      clearCache(name);
    },
    async deleteRows(rows) {
      if (!rows.length) return;
      await store().remove(name, rows.map((r) => r.docId));
      clearCache(name);
    },
  };
}
