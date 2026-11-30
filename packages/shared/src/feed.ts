import type { ChatAttachment, ChatSendAttachment } from './chat';

/**
 * Feed das Conversas: publicações da org para todos (texto, fotos e vídeos), reações, comentários e @menção.
 * Os posts são buscados por mês (`mes` = AAAA-MM; o Firestore só filtra por igualdade), do mais novo para trás; os
 * fixados vêm sempre. Ao vivo: `live/chatf.<org>` troca de versão a cada mudança.
 */

export const FEED_REACTIONS = ['👍', '❤️', '😂', '🎉', '👏', '😮'] as const;

/** Kudos (reconhecimento): o tipo vira um cartão animado no post. */
export type FeedKudosType = 'mandou-bem' | 'equipe' | 'obrigado' | 'cliente' | 'ideia' | 'superou' | 'ensinou' | 'garra';
export const FEED_KUDOS: { value: FeedKudosType; label: string; emoji: string; from: string; to: string }[] = [
  { value: 'mandou-bem', label: 'Mandou bem', emoji: '🚀', from: '#7b2ff7', to: '#f107a3' },
  { value: 'equipe', label: 'Trabalho em equipe', emoji: '🤝', from: '#1e88e5', to: '#26c6da' },
  { value: 'obrigado', label: 'Obrigado!', emoji: '🙏', from: '#00b09b', to: '#96c93d' },
  { value: 'cliente', label: 'Cliente feliz', emoji: '😍', from: '#ff5f6d', to: '#ffc371' },
  { value: 'ideia', label: 'Ideia brilhante', emoji: '💡', from: '#f7971e', to: '#ffd200' },
  { value: 'superou', label: 'Superou expectativas', emoji: '🏆', from: '#6a2bbd', to: '#ffc21a' },
  { value: 'ensinou', label: 'Ensinou muito', emoji: '📚', from: '#3a1c71', to: '#d76d77' },
  { value: 'garra', label: 'Garra', emoji: '💪', from: '#cb2d3e', to: '#ef473a' },
];

export interface FeedKudos {
  type: FeedKudosType;
  /** Quem recebe (e-mails da org). */
  to: string[];
}

export const FEED_LIMITS = {
  text: 5000,
  comment: 2000,
  media: 4,
  /** Posts por carga (soma meses até chegar nisso, olhando no máximo `monthsPerLoad` meses). */
  pageSize: 15,
  monthsPerLoad: 6,
} as const;

/** Menção a toda a org no Feed (`@todos`): avisa todos os membros. Leitor não usa. */
export const FEED_ALL = '@todos';

export interface FeedComment {
  id: string;
  author: string;
  authorName: string;
  text: string;
  mentions: string[];
  /** Resposta a outro comentário (sempre o de cima: um nível só). */
  parentId: string | null;
  /** Quem curtiu (e-mails). */
  likes: string[];
  createdAt: string;
}

/** Vídeos do YouTube citados no texto (ids, na ordem, sem repetir). O front mostra o player. */
export function youtubeIds(text: string): string[] {
  const re = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g;
  return [...new Set([...text.matchAll(re)].map((m) => m[1]!))];
}

export interface FeedPost {
  id: string;
  author: string;
  authorName: string;
  text: string;
  mentions: string[];
  /** Mencionou `@todos`. */
  mentionAll: boolean;
  /** Post de reconhecimento (cartão animado). */
  kudos: FeedKudos | null;
  media: ChatAttachment[];
  /** emoji → e-mails. */
  reactions: Record<string, string[]>;
  pinned: boolean;
  commentCount: number;
  /** Os últimos comentários (até 3 de primeiro nível, com as respostas); o resto vem por `getFeedComments`. */
  comments: FeedComment[];
  createdAt: string;
  editedAt: string;
  /** Quem escreveu (ou o Administrador do app) apaga; só quem escreveu edita. */
  canDelete: boolean;
  canEdit: boolean;
}

export interface FeedPage {
  posts: FeedPost[];
  /** Fixados (sempre no topo; só na primeira carga). */
  pinned: FeedPost[];
  /** Mês para a próxima carga (`AAAA-MM`), ou null se acabou. */
  before: string | null;
  /** Canal ao vivo do feed. */
  liveKey: string;
  /** Fixa e apaga de qualquer um. */
  canModerate: boolean;
}

export interface FeedPostInput {
  text: string;
  mentions: string[];
  mentionAll: boolean;
  media: ChatSendAttachment[];
  kudos: FeedKudos | null;
}

/** "2026-11" → "2026-10". */
export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
