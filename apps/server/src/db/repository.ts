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
    /**
     * Registros da org com estes campos (ex.: `{ oportunidade_id }`): o filtro vai para o Firestore, que lê só o que
     * bate (bem mais barato que `list` com predicado quando a org cresce). O `org_id` continua no filtro.
     */
    listWhere: async (orgId: string, filters: Partial<Record<C, string>>): Promise<TableRow<Col>[]> =>
      (await table().whereAll({ ...filters, org_id: orgId } as Partial<Record<Col, string>>)).filter((row) => row.data.id),
    /** Quantos registros da org têm estes campos (contagem no Firestore, sem ler os registros). */
    countWhere: (orgId: string, filters: Partial<Record<C, string>>): Promise<number> =>
      table().count({ ...filters, org_id: orgId } as Partial<Record<Col, string>>),
    byId: async (id: string): Promise<TableRow<Col> | null> => (id ? table().byDocId(id) : null),
    /** Primeiro registro (de qualquer organização) com `field` igual a `value` (consulta indexada). */
    findBy: async (field: Col, value: string): Promise<TableRow<Col> | null> => (value ? ((await table().where(field, value))[0] ?? null) : null),
    insert: (data: Record<Col, string>) => table().insert(data),
    /** Só se ainda não existir (null se já existia): uma vez por chave sem precisar de trava. */
    create: (data: Record<Col, string>) => table().create(data),
    update: (row: TableRow<Col>, patch: Partial<Record<Col, string>>) => table().update(row, patch),
    remove: async (rows: TableRow<Col>[]) => {
      if (rows.length) await table().deleteRows(rows);
    },
  };
}
