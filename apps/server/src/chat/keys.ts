import { chatPersonKey } from '@smarthub/shared';
import type { TableRow } from '../db';

/** Canais ao vivo do Conversas (ver firebase/firestore.rules). */
export const chatLiveKey = (conversationId: string) => `chat.${conversationId}`;
/** "Minhas conversas" de uma pessoa numa org: muda quando ela entra/sai de conversas. Só ela lê (`dono`). */
export const chatInboxKey = (orgId: string, email: string) => `chatu.${orgId}.${chatPersonKey(email)}`;
/** Presença da org. */
export const chatPresenceKey = (orgId: string) => `chatp.${orgId}`;

/** E-mails da coluna `membros` (JSON). */
export function chatMembersOf(row: TableRow<string>): string[] {
  try {
    const list = JSON.parse(row.data.membros || '[]') as unknown;
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string') : [];
  } catch {
    return [];
  }
}
