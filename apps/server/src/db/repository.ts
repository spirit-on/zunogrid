import { defineTable, type TableRow } from './table';

/**
 * Coleção de registros de uma organização (com campos `id` e `org_id`): o CRUD que todo app repete.
 * Declare no topo de um módulo de db/. O id do documento é o `id` do registro.
 */
export function orgRepository<C extends string>(name: string, columns: readonly (C | 'id' | 'org_id')[]) {
  type Col = C | 'id' | 'org_id';
  const table = defineTable<Col>(name, columns);
  return {
    list: async (orgId: string, predicate: (row: Record<Col, string>) => boolean = () => true): Promise<TableRow<Col>[]> =>
      (await table().where('org_id', orgId)).filter((row) => row.data.id && predicate(row.data)),
    byId: async (id: string): Promise<TableRow<Col> | null> => (id ? table().byDocId(id) : null),
    /** Primeiro registro (de qualquer organização) com `field` igual a `value` (consulta indexada). */
    findBy: async (field: Col, value: string): Promise<TableRow<Col> | null> => (value ? ((await table().where(field, value))[0] ?? null) : null),
    insert: (data: Record<Col, string>) => table().insert(data),
    update: (row: TableRow<Col>, patch: Partial<Record<Col, string>>) => table().update(row, patch),
    remove: async (rows: TableRow<Col>[]) => {
      if (rows.length) await table().deleteRows(rows);
    },
  };
}
