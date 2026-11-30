/**
 * O que o servidor precisa da plataforma (Firebase), em interfaces pequenas. Produção usa `firebase.ts`; os testes,
 * `memory.ts`. Só `platform/` conhece o Firebase Admin SDK.
 */

/** Registro de uma coleção: campos de texto, como as antigas abas da planilha. */
export interface StoredDoc {
  id: string;
  data: Record<string, string>;
}

export interface Store {
  all(collection: string): Promise<StoredDoc[]>;
  /**
   * Igualdade em um ou mais campos (`{ org_id, oportunidade_id }`). Só igualdades: o Firestore resolve com os índices
   * simples automáticos, sem índice composto.
   */
  where(collection: string, filters: Record<string, string>, limit?: number): Promise<StoredDoc[]>;
  /** Quantos documentos batem (contagem no Firestore: 1 leitura a cada 1000, sem trazer os documentos). */
  count(collection: string, filters: Record<string, string>): Promise<number>;
  get(collection: string, id: string): Promise<StoredDoc | null>;
  /** Cria só se não existir; devolve false se já existia (sem trava: o Firestore garante). */
  create(collection: string, id: string, data: Record<string, string>): Promise<boolean>;
  /** Cria ou substitui. */
  set(collection: string, id: string, data: Record<string, string>): Promise<void>;
  update(collection: string, id: string, patch: Record<string, string>): Promise<void>;
  remove(collection: string, ids: string[]): Promise<void>;
  /**
   * Trava com prazo (aluguel): grava `holder` se a trava estiver livre ou vencida, numa transação.
   * Devolve false se outra pessoa a tem.
   */
  tryLock(key: string, holder: string, ttlMs: number): Promise<boolean>;
  unlock(key: string, holder: string): Promise<void>;
  /** Canal "ao vivo" (doc `live/{key}`, lido pelo navegador): mescla campos (mapas se mesclam; null num mapa apaga). */
  mergeLive(key: string, data: Record<string, unknown>): Promise<void>;
  getLive(key: string): Promise<Record<string, unknown> | null>;
  /** Apaga documentos do canal ao vivo (`live/{key}`), ao apagar os dados de um app. */
  removeLive(keys: string[]): Promise<void>;
  /**
   * Visão pública de uma sessão ao vivo (doc `live_pub/{id}`, lido direto pelo navegador de quem tem o id; ver
   * shared/live.ts). Mapas se mesclam (campos ausentes ficam); null grava null (não apaga), então um mapa que precisa
   * ser trocado inteiro passa antes por null.
   */
  mergePublic(id: string, data: Record<string, unknown>): Promise<void>;
  /** Troca o documento inteiro (ao apagar/desligar: não sobra nada da sessão no endereço antigo). */
  replacePublic(id: string, data: Record<string, unknown>): Promise<void>;
  getPublic(id: string): Promise<Record<string, unknown> | null>;
}

export interface AuthUserRecord {
  uid: string;
  email: string;
  disabled: boolean;
}

/** Contas do Firebase Auth (só o que o servidor usa). */
export interface AuthAdmin {
  getUserByEmail(email: string): Promise<AuthUserRecord | null>;
  createUser(email: string, displayName: string): Promise<AuthUserRecord>;
  setDisabled(uid: string, disabled: boolean): Promise<void>;
  setDisplayName(uid: string, displayName: string): Promise<void>;
  setPassword(uid: string, password: string): Promise<void>;
  /** Derruba as sessões abertas (os tokens deixam de renovar). */
  revokeSessions(uid: string): Promise<void>;
  /** Token para o navegador entrar (`signInWithCustomToken`) depois que o nosso login conferiu a senha. */
  createCustomToken(uid: string): Promise<string>;
}

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Anexos (conteúdo em base64), ex.: o convite .ics da Agenda. */
  attachments?: { filename: string; content: string; contentType?: string }[];
  /** Responder para (padrão: MAIL_REPLY_TO). */
  replyTo?: string;
  /** Nome do remetente (o endereço continua o de MAIL_FROM, do domínio verificado no Resend). */
  fromName?: string;
  /** Cabeçalhos extras (ex.: List-Unsubscribe do Flow). */
  headers?: Record<string, string>;
}

export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Arquivos (anexos), no Cloud Storage. */
export interface FileStore {
  save(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  read(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
  /** Apaga todos os arquivos que começam com `prefix` (limpeza dos dados de um app). */
  removePrefix(prefix: string): Promise<void>;
  /** Link PUT assinado (o navegador envia direto), preso ao `contentType`. */
  signUpload(path: string, contentType: string, ttlMs: number): Promise<string>;
  /** Link GET assinado; `downloadName` força baixar com esse nome (senão o navegador mostra/toca). */
  signRead(path: string, ttlMs: number, downloadName: string | null): Promise<string>;
  /** Tamanho e tipo do arquivo (null se não existe). */
  stat(path: string): Promise<{ size: number; contentType: string } | null>;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Notificações Web Push (padrão VAPID; serve para Chrome, Firefox, Edge e Safari). */
export interface Pusher {
  /** 'gone': a inscrição não vale mais (apague). */
  send(target: PushTarget, payload: string, keys: VapidKeys, subject: string): Promise<'ok' | 'gone'>;
}

/** Permissões de um token de sala (entrar, publicar e receber áudio/vídeo/dados). */
export interface MeetGrant {
  room: string;
  identity: string;
  name: string;
  /** JSON visível a todos na sala. */
  metadata: string;
  ttlSeconds: number;
}

/** Servidor de chamadas (LiveKit, na VPS da Spiriton). */
export interface MeetServer {
  /** Endereço `wss://` para o navegador (null = não configurado). */
  url(): string | null;
  token(grant: MeetGrant): Promise<string>;
  /**
   * Cria a sala se não existir (limite de pessoas; some 5 min depois de vazia). Devolve quando a sala começou (ms; a
   * mesma enquanto ela existir) ou null se o LiveKit não informar.
   */
  ensureRoom(room: string, maxParticipants: number): Promise<{ startedAt: number | null }>;
  /** Pessoas agora em cada sala (as que não existem ficam de fora). */
  countParticipants(rooms: string[]): Promise<Record<string, number>>;
  /** Quem está na sala agora (nome como entrou; sala que não existe: vazia). */
  listParticipants(room: string): Promise<{ identity: string; name: string }[]>;
  /** Tira alguém da sala (já fora: nada acontece). */
  removeParticipant(room: string, identity: string): Promise<void>;
  /** Encerra a sala para todos (cada um cai com "a reunião terminou"; já encerrada: nada acontece). */
  deleteRoom(room: string): Promise<void>;
}

export interface HttpRequest {
  method: 'GET' | 'POST' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

/** Chamadas HTTP para serviços de fora (ex.: a uazapi do app Flow). Erro de rede ou tempo esgotado lança. */
export interface HttpClient {
  request(url: string, init: HttpRequest): Promise<{ status: number; body: string }>;
}

export interface Platform {
  store: Store;
  http: HttpClient;
  auth: AuthAdmin;
  mailer: Mailer;
  files: FileStore;
  push: Pusher;
  meet: MeetServer;
  /** Configuração (variáveis de ambiente / segredos das Functions). */
  config(key: ConfigKey): string | null;
}

/**
 * | Chave          | Uso                                                                        |
 * | -------------- | -------------------------------------------------------------------------- |
 * | APP_URL        | endereço do app (links nos e-mails e dos formulários públicos)              |
 * | OWNER_EMAILS   | e-mails (separados por vírgula) que viram OWNER no primeiro acesso          |
 * | RESEND_API_KEY | segredo: envio de e-mails pelo Resend                                       |
 * | MAIL_FROM      | remetente; padrão Zunogrid <no-reply@notifications.spiriton.com.br>         |
 * | MAIL_REPLY_TO  | resposta; padrão atendimento@spiriton.com.br                                |
 * | LIVEKIT_URL    | `wss://` do servidor de chamadas (Reuniões)                                 |
 * | LIVEKIT_API_KEY / LIVEKIT_API_SECRET | segredos: assinar tokens e usar a API de salas do LiveKit |
 */
export type ConfigKey = 'APP_URL' | 'OWNER_EMAILS' | 'RESEND_API_KEY' | 'MAIL_FROM' | 'MAIL_REPLY_TO' | 'LIVEKIT_URL' | 'LIVEKIT_API_KEY' | 'LIVEKIT_API_SECRET';
