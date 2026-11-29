/**
 * App Conversas: canais (públicos/privados) e conversas diretas da org. O servidor numera os eventos de cada conversa
 * (`seq`: mensagem nova ou atualização de uma mensagem) e avisa pelo canal `live/chat.<id>` (`seq` e `total` de
 * mensagens); a tela calcula as não lidas sem chamar a Function e só busca (`pullChat`) a conversa aberta.
 * Mídias vão e vêm direto do Storage por links assinados de uso curto (`startChatUpload`, `getChatMediaUrl`).
 */

export const CHAT_LIMITS = {
  text: 4000,
  attachments: 10,
  /** Bytes por arquivo. */
  file: 100 * 1024 * 1024,
  name: 60,
  description: 300,
  /** Pessoas numa conversa direta (contando quem abre). */
  directMax: 8,
  pinned: 50,
  statusText: 80,
  /** Mensagens por página no banco (o filtro do Firestore é por página). */
  page: 10,
  /** Páginas trazidas ao abrir ou ao pedir o histórico. */
  pagesPerLoad: 5,
  /** Emojis de reação diferentes por mensagem. */
  reactions: 20,
  /** Caracteres da transcrição de um áudio. */
  transcript: 4000,
  /** Mensagem de voz gravada no app: para e envia sozinha neste tempo. */
  voiceSeconds: 120,
} as const;

/** Presença: regrava a marca a cada 4 min; mais velha que 5 min = offline. */
export const CHAT_PRESENCE = { refreshMs: 4 * 60_000, onlineMs: 5 * 60_000 } as const;

export type ChatKind = 'CHANNEL' | 'DIRECT';
export type ChatNotify = 'ALL' | 'MENTIONS' | 'NONE';
export type ChatAttachmentKind = 'image' | 'video' | 'audio' | 'file';
/** Estado que a tela manda; "não perturbe" é separado (vale com qualquer estado). */
export type ChatPresenceState = 'online' | 'away' | 'offline';

export function chatKindOf(mimeType: string): ChatAttachmentKind {
  const type = mimeType.toLowerCase();
  if (/^image\/(png|jpeg|gif|webp)$/.test(type)) return 'image';
  if (/^video\/(mp4|webm|quicktime|ogg)$/.test(type)) return 'video';
  if (/^audio\/(mpeg|mp4|aac|ogg|webm|wav|x-wav|x-m4a|m4a)$/.test(type)) return 'audio';
  return 'file';
}

export interface ChatAttachment {
  kind: ChatAttachmentKind;
  name: string;
  mimeType: string;
  size: number;
  /** Imagem/vídeo (informado por quem enviou; só para reservar o espaço). */
  width?: number;
  height?: number;
  /** Áudio/vídeo, em segundos. */
  duration?: number;
  /** Áudio: forma de onda calculada por quem enviou (um nível 0–f por coluna, até 64). */
  waveform?: string;
  /** Áudio gravado: o que o navegador de quem gravou transcreveu (pode ter erros). */
  transcript?: string;
}

export const CHAT_WAVEFORM = /^[0-9a-f]{1,64}$/;

export interface ChatConversation {
  id: string;
  organizationId: string;
  kind: ChatKind;
  /** Canal: o nome; direta: vazio (a tela mostra as pessoas). */
  name: string;
  description: string;
  private: boolean;
  /** E-mails de quem está na conversa (canal público: quem entrou). */
  members: string[];
  createdBy: string;
  /** Estou na conversa (canal público em que não entrei: false). */
  joined: boolean;
  seq: number;
  total: number;
  readSeq: number;
  readTotal: number;
  notify: ChatNotify;
  lastAt: string;
  lastPreview: string;
  lastAuthor: string;
  pinned: number[];
  archived: boolean;
  /** Edita nome/descrição, remove membros, arquiva: quem criou o canal ou o Administrador do app. */
  canManage: boolean;
  /** Canal ao vivo (`live/<liveKey>`). */
  liveKey: string;
  /** Canal de voz: a sala de voz fica sempre aberta e é a ação principal (o texto continua). */
  voice: boolean;
}

export interface ChatPerson {
  email: string;
  name: string;
}

export interface ChatInbox {
  me: string;
  conversations: ChatConversation[];
  /** Membros ativos da org (para diretas, convites e menções). */
  people: ChatPerson[];
  /** `live/<inboxKey>`: muda quando entro/saio de conversas. */
  inboxKey: string;
  /** `live/<presenceKey>`: presença da org. */
  presenceKey: string;
  canCreateChannel: boolean;
  /** Meu status manual. */
  dnd: boolean;
  statusText: string;
  pushKey: string;
}

export interface ChatMessage {
  seq: number;
  author: string;
  authorName: string;
  text: string;
  replyTo: number | null;
  attachments: ChatAttachment[];
  /** emoji → e-mails. */
  reactions: Record<string, string[]>;
  mentions: string[];
  editedAt: string;
  deleted: boolean;
  createdAt: string;
  /** Aviso de chamada ("iniciou uma chamada"; o cartão tem o botão de entrar). */
  call: boolean;
}

/** Chamada da conversa: `available` = Reuniões instalado e LiveKit configurado; `people` = quem está nela agora. */
export interface ChatCallStatus {
  available: boolean;
  people: number;
  /** Nomes de quem está na chamada (como aparecem no LiveKit). */
  names: string[];
}

/**
 * Chamada tocando para mim (campo `toque` do meu canal `live/chatu.<org>.<chave>`): numa conversa direta, quem liga
 * com a sala vazia faz tocar para os outros. Vale `CHAT_RING_SECONDS` a partir de `at` (horário do servidor).
 */
export interface ChatRing {
  id: string;
  conversationId: string;
  from: string;
  fromName: string;
  video: boolean;
  at: string;
}

/** Recusa que chega a quem ligou (campo `recusa` do canal dele). */
export interface ChatRingDecline {
  conversationId: string;
  byName: string;
  at: string;
}

export const CHAT_RING_SECONDS = 40;

/** Sala no LiveKit da chamada de uma conversa (as das Reuniões são `zg_<id>`). */
export const chatCallRoomName = (conversationId: string) => `zg_chat_${conversationId}`;

export interface ChatSync {
  /** Último evento incluído (a próxima busca vai com este `since`). */
  seq: number;
  /** Mensagens novas ou mudadas, no estado atual (a tela troca pela `seq`). */
  messages: ChatMessage[];
  conversation: ChatConversation;
  /** Página mais velha trazida até aqui (para pedir o histórico antes dela); 0 = não há mais. */
  oldestPage: number;
}

export interface ChatHistory {
  messages: ChatMessage[];
  oldestPage: number;
}

export interface ChatSendAttachment {
  uploadId: string;
  width?: number;
  height?: number;
  duration?: number;
  waveform?: string;
  transcript?: string;
}

export interface ChatSendInput {
  text: string;
  replyTo: number | null;
  attachments: ChatSendAttachment[];
  /** E-mails citados com @ (o servidor fica só com os membros da conversa). */
  mentions: string[];
}

export interface ChatChannelInput {
  name: string;
  description: string;
  private: boolean;
  /** Convidados (além de quem cria). */
  members: string[];
  /** Canal de voz. */
  voice?: boolean;
}

export interface ChatUploadRequest {
  name: string;
  mimeType: string;
  size: number;
}

export interface ChatUploadTicket {
  uploadId: string;
  /** PUT direto no Storage, com o `Content-Type` abaixo. */
  url: string;
  contentType: string;
}

export interface ChatPushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Marca de presença no canal `live/chatp.<org>` (chave = e-mail em base64url). */
export interface ChatPresenceMark {
  /** e-mail */
  e: string;
  s: ChatPresenceState;
  /** não perturbe */
  d: boolean;
  /** frase de status */
  m: string;
  /** quando (ms) */
  t: number;
}

/** Estado efetivo de uma marca agora. */
export function presenceOf(mark: ChatPresenceMark | undefined, now = Date.now()): ChatPresenceState {
  if (!mark || now - mark.t >= CHAT_PRESENCE.onlineMs) return 'offline';
  return mark.s;
}

/** Chave de mapa/canal a partir do e-mail (Firestore não aceita "." nem "/" em chave de mapa). */
export function chatPersonKey(email: string): string {
  const bytes = new TextEncoder().encode(email.toLowerCase());
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Prévia de uma mensagem (lista de conversas e notificações). */
export function chatPreview(text: string, attachments: { kind: ChatAttachmentKind; transcript?: string }[]): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean) return clean.slice(0, 120);
  const kind = attachments[0]?.kind;
  if (!kind) return '';
  const said = attachments[0]?.transcript?.replace(/\s+/g, ' ').trim();
  if (kind === 'audio' && said) return `🎤 ${said}`.slice(0, 120);
  return { image: '📷 Foto', video: '🎬 Vídeo', audio: '🎤 Áudio', file: '📎 Arquivo' }[kind];
}

/** Extensões de mídia aceitas além das de anexos (vídeo e áudio gravado no navegador). */
export const CHAT_MEDIA_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav'] as const;
