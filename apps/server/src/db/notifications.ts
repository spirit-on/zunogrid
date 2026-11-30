import { defineTable, type TableRow } from './table';

/**
 * Central de notificações (não é de uma org só: cada linha é de uma pessoa).
 * - `notificacoes`: `email`, `org_id`, `tipo` (NotifyKind), `titulo`, `corpo`, `caminho` (`/o/...`), `lida` SIM ou vazio,
 *   `mes` (AAAA-MM do criado_em: a busca e a limpeza são por mês, o Firestore só filtra por igualdade).
 * - `notificacoes_prefs` (id = e-mail): `push` (JSON `{tipo: boolean}`), `email_agenda` (`NAO` = sem e-mail dos
 *   convites da Agenda).
 */
const NOTIFICATION_COLUMNS = ['id', 'email', 'org_id', 'tipo', 'titulo', 'corpo', 'caminho', 'lida', 'mes', 'criado_em'] as const;
export type NotificationRow = TableRow<(typeof NOTIFICATION_COLUMNS)[number]>;
export const notificationsTable = defineTable('notificacoes', NOTIFICATION_COLUMNS);

const PREF_COLUMNS = ['email', 'push', 'email_agenda', 'atualizado_em'] as const;
export const notificationPrefsTable = defineTable('notificacoes_prefs', PREF_COLUMNS, (d) => d.email.toLowerCase());
