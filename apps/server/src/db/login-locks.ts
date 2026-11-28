import { defineTable, type TableRow } from './table';

/**
 * Bloqueio de login por e-mail (id = e-mail em minúsculas, exista a conta ou não; ver auth/login.ts). `erros`: erros
 * seguidos; `degrau`: -1 sem bloqueio, 0–4 = 1/3/6/9/12 min; `ate`: ISO do fim do bloqueio atual; `total`: `SIM` =
 * só destrava redefinindo a senha ou por quem administra; `ultimo_erro`: ISO.
 */
const LOGIN_LOCK_COLUMNS = ['email', 'erros', 'degrau', 'ate', 'total', 'ultimo_erro'] as const;
export type LoginLockColumn = (typeof LOGIN_LOCK_COLUMNS)[number];
export type LoginLockRow = TableRow<LoginLockColumn>;
export const loginLocksTable = defineTable('bloqueios_login', LOGIN_LOCK_COLUMNS, (d) => d.email);
