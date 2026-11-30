/**
 * Camada de dados (coleções do Firestore, ver table.ts). Só `db/` e `platform/` falam com o banco.
 */
export { defineTable, declaredTables, type Table, type TableRow } from './table';
export * from './users';
export * from './resetCodes';
export * from './projects';
export * from './organizations';
export * from './access-profiles';
export * from './contacts';
export * from './crm';
export * from './kanban';
export * from './okrs';
export * from './hr';
export * from './performance';
export * from './agenda';
export * from './flow';
export * from './profiles';
export * from './notifications';
export * from './forms';
export * from './attachments';
export * from './wheels';
export * from './docs';
export * from './chat';
export * from './meet';
export * from './retro';
export * from './poker';
export * from './quiz';
export * from './live';
export * from './credentials';
export * from './login-locks';
export * from './purge';
