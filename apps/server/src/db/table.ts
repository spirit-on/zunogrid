import { randomUUID } from 'node:crypto';
import { clearCache, context, platform } from '../platform/context';

/**
 * Uma coleção do Firestore tratada como tabela: cada documento é um registro de campos de texto (o mesmo formato
 * das antigas abas da planilha). Só `db/` usa isto.
 *
 * - O id do documento é o campo `id` (quando a tabela tem) ou `idOf(data)` (quando declarado) ou um UUID.
 * - Leituras (inclusive por id) ficam em cache durante a chamada (ver platform/context); gravar numa coleção limpa o
 *   cache dela.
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
  /** Quantos registros têm estes campos (sem ler os registros). */
  count(filters: Partial<Record<C, string>>): Promise<number>;
  /** Igualdade em vários campos ao mesmo tempo (o Firestore só devolve o que bate em todos). */
  whereAll(filters: Partial<Record<C, string>>): Promise<TableRow<C>[]>;
  find(predicate: (row: Record<C, string>) => boolean): Promise<TableRow<C> | null>;
  byDocId(id: string): Promise<TableRow<C> | null>;
  insert(data: Partial<Record<C, string>>): Promise<TableRow<C>>;
  /** Como `insert`, mas só se o documento ainda não existir (null se já existia). Atômico no Firestore. */
  create(data: Partial<Record<C, string>>): Promise<TableRow<C> | null>;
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
    where: (field, value) => cached(`${name}|${field}=${value}`, () => store().where(name, { [field]: value })),
    count: (filters) => store().count(name, filters as Record<string, string>),
    whereAll: (filters) => {
      const clean = Object.fromEntries(Object.entries(filters).sort(([a], [b]) => a.localeCompare(b))) as Record<string, string>;
      const key = Object.entries(clean).map(([f, v]) => `${f}=${v}`).join('&');
      return cached(`${name}|${key}`, () => store().where(name, clean));
    },
    find: async (predicate) => (await all()).find((row) => predicate(row.data)) ?? null,
    async byDocId(id) {
      if (!id || id.includes('/')) return null;
      // Mesmo cache da chamada (a sessão, o acesso e o serviço costumam reler o mesmo documento).
      const [doc] = await cached(`${name}|#${id}`, async () => {
        const found = await store().get(name, id);
        return found ? [found] : [];
      });
      return doc ?? null;
    },
    async insert(data) {
      const record = normalize(data);
      const id = idOf?.(record) || ((columns as readonly string[]).includes('id') && (record as Record<string, string>).id) || randomUUID();
      await store().set(name, id, record);
      clearCache(name);
      return { docId: id, data: record };
    },
    async create(data) {
      const record = normalize(data);
      const id = idOf?.(record) || ((columns as readonly string[]).includes('id') && (record as Record<string, string>).id) || randomUUID();
      const created = await store().create(name, id, record);
      clearCache(name);
      return created ? { docId: id, data: record } : null;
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
