import {
  CHAT_LIMITS,
  MEET_LIMITS,
  chatCallRoomName,
  chatKindOf,
  chatPersonKey,
  chatPreview,
  type ChatAttachment,
  type ChatConversation,
  type ChatMessage,
  type ChatPresenceMark,
  type ChatSync,
  type ChatRing,
  type FeedComment,
  type FeedPost,
  type ChatRingDecline,
  type MeetingJoin,
  type ServerApi,
} from '@smarthub/shared';
import type { MockContext } from './mock-crm';
import { LIVEKIT_URL, signToken } from './mock-meet';

/**
 * App Conversas no servidor falso do `pnpm dev`. Tudo no `localStorage` (vale entre abas do mesmo navegador) e um
 * `BroadcastChannel` faz o papel dos canais `live/`: abra duas abas logadas com e-mails diferentes para conversar.
 * Mídias ficam só na memória da aba que enviou (URL `blob:`); push e e-mail não existem no mock.
 */
const KEY = 'smarthub.mock.chat';

interface StoredMessage extends ChatMessage {
  /** Evento que mudou a mensagem por último (para `pullChat`). */
  rev: number;
  attachmentUrls: string[];
}

interface StoredConversation {
  id: string;
  orgId: string;
  voice?: boolean;
  kind: 'CHANNEL' | 'DIRECT';
  name: string;
  description: string;
  private: boolean;
  members: string[];
  createdBy: string;
  createdAt: string;
  seq: number;
  total: number;
  lastAt: string;
  lastPreview: string;
  lastAuthor: string;
  pinned: number[];
  archived: boolean;
  /** e-mail → leitura e avisos. */
  reads: Record<string, { seq: number; total: number; notify: 'ALL' | 'MENTIONS' | 'NONE' }>;
  messages: StoredMessage[];
}

interface State {
  conversations: StoredConversation[];
  presence: Record<string, Record<string, ChatPresenceMark>>;
  status: Record<string, { dnd: boolean; text: string }>;
  inbox: Record<string, number>;
  /** Canal "minhas conversas" → toque e recusa (como os campos do servidor). */
  rings?: Record<string, { toque: ChatRing | null; recusa: ChatRingDecline | null }>;
  feedVersion?: number;
  feed?: (Omit<FeedPost, 'canDelete' | 'canEdit' | 'comments' | 'commentCount' | 'mentionAll' | 'kudos'> & { orgId: string; mentionAll?: boolean; kudos?: FeedPost['kudos']; mediaUrls: string[]; commentList: (Omit<FeedComment, 'parentId' | 'likes'> & Partial<Pick<FeedComment, 'parentId' | 'likes'>>)[] })[];
}

type Listener = (data: Record<string, unknown> | null) => void;
const listeners = new Map<string, Set<Listener>>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('smarthub-mock-chat');
/** Envios desta aba: id → arquivo (a "subida" só registra a URL blob:). */
const uploads = new Map<string, { name: string; mimeType: string; size: number; url: string | null }>();

type ChatMock = Pick<
  ServerApi,
  | 'listChat'
  | 'createChatChannel'
  | 'openDirectChat'
  | 'updateChatChannel'
  | 'joinChatChannel'
  | 'leaveChatChannel'
  | 'addChatMembers'
  | 'removeChatMember'
  | 'archiveChatChannel'
  | 'deleteChatChannel'
  | 'setChatNotify'
  | 'pullChat'
  | 'loadChatHistory'
  | 'sendChatMessage'
  | 'editChatMessage'
  | 'deleteChatMessage'
  | 'reactChatMessage'
  | 'pinChatMessage'
  | 'markChatRead'
  | 'startChatUpload'
  | 'getChatMediaUrl'
  | 'getChatCall'
  | 'joinChatCall'
  | 'listChatCalls'
  | 'declineChatCall'
  | 'endChatCall'
  | 'getFeed'
  | 'startFeedUpload'
  | 'createFeedPost'
  | 'updateFeedPost'
  | 'deleteFeedPost'
  | 'reactFeedPost'
  | 'pinFeedPost'
  | 'getFeedComments'
  | 'addFeedComment'
  | 'deleteFeedComment'
  | 'likeFeedComment'
  | 'getFeedMediaUrl'
  | 'setChatPresence'
  | 'setChatStatus'
  | 'savePushSubscription'
  | 'removePushSubscription'
> & {
  watch(key: string, onData: Listener): () => void;
  putFile(uploadId: string, file: Blob): void;
};

export function createChatMock(ctx: MockContext): ChatMock {
  const load = () => ctx.load<State>(KEY, { conversations: [], presence: {}, status: {}, inbox: {} });
  const now = () => new Date().toISOString();

  function snapshot(key: string): Record<string, unknown> | null {
    const state = load();
    if (key.startsWith('chat.')) {
      const c = state.conversations.find((x) => x.id === key.slice(5));
      return c
        ? { org: c.orgId, seq: c.seq, total: c.total, publico: c.kind === 'CHANNEL' && !c.private, membros: c.members, ultima: { em: c.lastAt, previa: c.lastPreview, autor: c.lastAuthor } }
        : null;
    }
    if (key.startsWith('chatf.')) return { org: key.slice(6), versao: String((state.feed ?? []).length) + ':' + String(state.feedVersion ?? 0) };
    if (key.startsWith('chatp.')) return { org: key.slice(6), pessoas: state.presence[key.slice(6)] ?? {} };
    if (key.startsWith('chatu.')) return { versao: String(state.inbox[key] ?? 0), toque: state.rings?.[key]?.toque ?? null, recusa: state.rings?.[key]?.recusa ?? null };
    return null;
  }

  function emit(key: string) {
    const data = snapshot(key);
    listeners.get(key)?.forEach((fn) => fn(data));
  }

  function save(state: State, keys: string[]) {
    ctx.save(KEY, state);
    for (const key of keys) emit(key);
    channel?.postMessage(keys);
  }

  channel?.addEventListener('message', (event: MessageEvent<string[]>) => {
    for (const key of event.data) emit(key);
  });

  const inboxKey = (orgId: string, email: string) => `chatu.${orgId}.${chatPersonKey(email)}`;
  const bumpInbox = (state: State, orgId: string, emails: string[]) =>
    emails.map((e) => {
      const key = inboxKey(orgId, e);
      state.inbox[key] = (state.inbox[key] ?? 0) + 1;
      return key;
    });

  function people(orgId: string, me: string): string[] {
    return [...new Set([me, ...ctx.memberEmails(orgId)].map((e) => e.toLowerCase()))];
  }

  function toConversation(c: StoredConversation, me: string): ChatConversation {
    const read = c.reads[me];
    return {
      id: c.id,
      organizationId: c.orgId,
      kind: c.kind,
      name: c.name,
      description: c.description,
      private: c.private,
      members: c.members,
      createdBy: c.createdBy,
      joined: c.members.includes(me),
      seq: c.seq,
      total: c.total,
      readSeq: read?.seq ?? c.seq,
      readTotal: read?.total ?? c.total,
      notify: read?.notify ?? (c.kind === 'DIRECT' ? 'ALL' : 'MENTIONS'),
      lastAt: c.lastAt || c.createdAt,
      lastPreview: c.lastPreview,
      lastAuthor: c.lastAuthor,
      pinned: c.pinned,
      archived: c.archived,
      canManage: c.kind === 'CHANNEL' && c.createdBy === me,
      liveKey: `chat.${c.id}`,
      voice: c.kind === 'CHANNEL' && !!c.voice,
    };
  }

  function find(token: string, id: string) {
    const state = load();
    const c = state.conversations.find((x) => x.id === id);
    if (!c) throw new Error('Conversa não encontrada.');
    const { session } = ctx.requireOrg(token, c.orgId);
    const me = session.user.email.toLowerCase();
    if (c.private && !c.members.includes(me)) throw new Error('Conversa não encontrada.');
    return { state, c, me };
  }

  async function joinCall(token: string, id: string, video: boolean): Promise<MeetingJoin> {
    const { state, c, me } = find(token, id);
    const { session, org } = ctx.requireOrg(token, c.orgId);
    if (!c.members.includes(me)) throw new Error('Entre no canal para participar.');
    if (!org.apps.includes('reunioes')) throw new Error('Para fazer chamadas, instale o app Reuniões nesta organização.');
    // Sem LiveKit para contar quem está na sala: avisa se a última chamada foi há mais de 2 min.
    const last = [...c.messages].reverse().find((m) => m.call);
    if (!last || Date.now() - Date.parse(last.createdAt) > 120_000) {
      c.seq += 1;
      c.total += 1;
      const at = now();
      c.messages.push({ seq: c.seq, rev: c.seq, author: me, authorName: ctx.nameFromEmail(me), text: '', replyTo: null, attachments: [], attachmentUrls: [], reactions: {}, mentions: [], editedAt: '', deleted: false, createdAt: at, call: true });
      Object.assign(c, { lastAt: at, lastPreview: '📞 Chamada', lastAuthor: me });
      const keys = [`chat.${c.id}`];
      // Direta: toca para os outros (o mock não sabe se a sala está vazia; vale o mesmo intervalo do aviso).
      if (c.kind === 'DIRECT') {
        state.rings = state.rings ?? {};
        for (const other of c.members.filter((e) => e !== me)) {
          const key = inboxKey(c.orgId, other);
          state.rings[key] = { toque: { id: crypto.randomUUID(), conversationId: c.id, from: me, fromName: ctx.nameFromEmail(me), video, at }, recusa: state.rings[key]?.recusa ?? null };
          keys.push(key);
        }
      }
      save(state, keys);
    }
    const identity = `m${me.replace(/[^a-z0-9]/g, '').slice(0, 20)}`;
    const nowS = Math.floor(Date.now() / 1000);
    const jwt = await signToken({
      sub: identity,
      name: session.user.name,
      metadata: JSON.stringify({ guest: false, host: c.createdBy === me }),
      nbf: nowS - 10,
      exp: nowS + MEET_LIMITS.tokenSeconds,
      video: { room: chatCallRoomName(c.id), roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true },
    });
    const title = c.kind === 'CHANNEL' ? `#${c.name}` : c.members.filter((e) => e !== me).map(ctx.nameFromEmail).join(', ') || 'Chamada';
    return { url: LIVEKIT_URL, token: jwt, identity, name: session.user.name, meetingId: c.id, meetingName: title, orgName: org.name, member: true, canManage: false, canEnd: c.kind !== 'CHANNEL' || c.createdBy === me, liveKey: null, startedAt: null, serverNow: now() };
  }

  function feedAccess(token: string, orgId: string) {
    const { session, org } = ctx.requireOrg(token, orgId);
    if (!org.apps.includes('conversas')) throw new Error('Organização não encontrada.');
    return { me: session.user.email.toLowerCase(), role: org.appRoles.conversas };
  }
  function feedPost(token: string, postId: string) {
    const state = load();
    const post = (state.feed ?? []).find((p) => p.id === postId);
    if (!post) throw new Error('Publicação não encontrada.');
    return { state, post, ...feedAccess(token, post.orgId) };
  }
  function feedView(p: NonNullable<State['feed']>[number], me: string, role: string): FeedPost {
    const { orgId: _o, mediaUrls: _m, commentList, ...rest } = p;
    const list = commentList.map((c) => ({ ...c, parentId: c.parentId ?? null, likes: c.likes ?? [] }));
    const roots = new Set(list.filter((c) => !c.parentId).slice(-3).map((c) => c.id));
    return { ...rest, mentionAll: !!p.mentionAll, kudos: p.kudos ?? null, commentCount: list.length, comments: list.filter((c) => roots.has(c.id) || (c.parentId && roots.has(c.parentId))), canDelete: p.author === me || role === 'ADMIN', canEdit: p.author === me };
  }
  function saveFeed(state: State, orgId: string) {
    state.feedVersion = (state.feedVersion ?? 0) + 1;
    save(state, [`chatf.${orgId}`]);
  }

  const strip = (m: StoredMessage): ChatMessage => {
    const { rev: _rev, attachmentUrls: _urls, ...rest } = m;
    return rest;
  };

  function sync(c: StoredConversation, me: string, since: number): ChatSync {
    const messages = since < 0 ? c.messages.slice(-CHAT_LIMITS.page * CHAT_LIMITS.pagesPerLoad) : c.messages.filter((m) => m.rev > since);
    const first = messages[0]?.seq ?? 0;
    return {
      seq: c.seq,
      messages: messages.map(strip),
      conversation: toConversation(c, me),
      oldestPage: since < 0 ? (c.messages.some((m) => m.seq < first) ? Math.floor(first / CHAT_LIMITS.page) : 0) : -1,
    };
  }

  function change(token: string, id: string, seq: number, since: number, fn: (m: StoredMessage, me: string, c: StoredConversation) => void): ChatSync {
    const { state, c, me } = find(token, id);
    const m = c.messages.find((x) => x.seq === seq);
    if (!m || m.deleted) throw new Error('Mensagem não encontrada.');
    fn(m, me, c);
    c.seq += 1;
    m.rev = c.seq;
    save(state, [`chat.${c.id}`]);
    return sync(c, me, since);
  }

  function newConversation(orgId: string, me: string, fields: Partial<StoredConversation> & Pick<StoredConversation, 'kind' | 'members'>): StoredConversation {
    return {
      id: crypto.randomUUID(),
      orgId,
      name: '',
      description: '',
      private: true,
      createdBy: me,
      createdAt: now(),
      seq: 0,
      total: 0,
      lastAt: '',
      lastPreview: '',
      lastAuthor: '',
      pinned: [],
      archived: false,
      reads: Object.fromEntries(fields.members.map((e) => [e, { seq: 0, total: 0, notify: fields.kind === 'DIRECT' ? 'ALL' : 'MENTIONS' } as const])),
      messages: [],
      ...fields,
    };
  }

  return {
    watch(key, onData) {
      const set = listeners.get(key) ?? new Set<Listener>();
      set.add(onData);
      listeners.set(key, set);
      setTimeout(() => onData(snapshot(key)), 0);
      return () => set.delete(onData);
    },
    putFile(uploadId, file) {
      const upload = uploads.get(uploadId);
      if (upload) upload.url = URL.createObjectURL(file);
    },
    listChat(token, orgId) {
      const { session } = ctx.requireOrg(token, orgId);
      const me = session.user.email.toLowerCase();
      const state = load();
      const status = state.status[`${orgId}|${me}`] ?? { dnd: false, text: '' };
      const visible = state.conversations.filter((c) => c.orgId === orgId && (!c.private || c.members.includes(me)));
      const everyone = [...new Set([...people(orgId, me), ...visible.flatMap((c) => c.members)])];
      return {
        me,
        conversations: visible.map((c) => toConversation(c, me)),
        people: everyone.map((email) => ({ email, name: ctx.nameFromEmail(email) })),
        inboxKey: inboxKey(orgId, me),
        presenceKey: `chatp.${orgId}`,
        canCreateChannel: !me.includes('leitor'),
        dnd: status.dnd,
        statusText: status.text,
        pushKey: '',
      };
    },
    createChatChannel(token, orgId, input) {
      const { session } = ctx.requireOrg(token, orgId);
      const me = session.user.email.toLowerCase();
      if (me.includes('leitor')) throw new Error('Você não tem permissão para fazer isso.');
      const name = input.name.trim().replace(/^#/, '');
      if (name.length < 2) throw new Error('O nome do canal precisa ter de 2 a 60 caracteres.');
      const state = load();
      if (state.conversations.some((c) => c.orgId === orgId && c.kind === 'CHANNEL' && c.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe um canal com esse nome.');
      const members = [...new Set([me, ...input.members.map((e) => e.toLowerCase())])];
      const c = newConversation(orgId, me, { kind: 'CHANNEL', name, description: input.description.trim(), private: input.private, members, voice: !!input.voice });
      state.conversations.push(c);
      save(state, [...bumpInbox(state, orgId, input.private ? members : people(orgId, me)), `chat.${c.id}`]);
      return toConversation(c, me);
    },
    openDirectChat(token, orgId, emails) {
      const { session } = ctx.requireOrg(token, orgId);
      const me = session.user.email.toLowerCase();
      const members = [...new Set([me, ...emails.map((e) => e.toLowerCase())])].sort();
      if (members.length < 2) throw new Error('Escolha com quem conversar.');
      const state = load();
      const existing = state.conversations.find((c) => c.orgId === orgId && c.kind === 'DIRECT' && c.members.join(',') === members.join(','));
      if (existing) return toConversation(existing, me);
      const c = newConversation(orgId, me, { kind: 'DIRECT', members });
      state.conversations.push(c);
      save(state, bumpInbox(state, orgId, members));
      return toConversation(c, me);
    },
    updateChatChannel(token, id, patch) {
      const { state, c, me } = find(token, id);
      if (patch.name !== undefined) c.name = patch.name.trim().replace(/^#/, '');
      if (patch.description !== undefined) c.description = patch.description.trim();
      save(state, bumpInbox(state, c.orgId, c.members));
      return toConversation(c, me);
    },
    joinChatChannel(token, id) {
      const { state, c, me } = find(token, id);
      if (!c.members.includes(me)) {
        c.members.push(me);
        c.reads[me] = { seq: c.seq, total: c.total, notify: 'MENTIONS' };
      }
      save(state, [...bumpInbox(state, c.orgId, [me]), `chat.${c.id}`]);
      return toConversation(c, me);
    },
    leaveChatChannel(token, id) {
      const { state, c, me } = find(token, id);
      if (c.kind === 'DIRECT') throw new Error('Não dá para sair de uma conversa direta.');
      c.members = c.members.filter((e) => e !== me);
      save(state, [...bumpInbox(state, c.orgId, [me]), `chat.${c.id}`]);
    },
    addChatMembers(token, id, emails) {
      const { state, c, me } = find(token, id);
      const added = emails.map((e) => e.toLowerCase()).filter((e) => !c.members.includes(e));
      for (const e of added) {
        c.members.push(e);
        c.reads[e] = { seq: c.seq, total: c.total, notify: 'MENTIONS' };
      }
      save(state, [...bumpInbox(state, c.orgId, added), `chat.${c.id}`]);
      return toConversation(c, me);
    },
    removeChatMember(token, id, email) {
      const { state, c, me } = find(token, id);
      if (c.createdBy !== me) throw new Error('Você não tem permissão para fazer isso.');
      c.members = c.members.filter((e) => e !== email.toLowerCase());
      save(state, [...bumpInbox(state, c.orgId, [email.toLowerCase()]), `chat.${c.id}`]);
      return toConversation(c, me);
    },
    archiveChatChannel(token, id, archived) {
      const { state, c, me } = find(token, id);
      c.archived = archived;
      save(state, bumpInbox(state, c.orgId, c.members));
      return toConversation(c, me);
    },
    deleteChatChannel(token, id) {
      const { state, c, me } = find(token, id);
      if (c.kind !== 'CHANNEL') throw new Error('Isso só vale para canais.');
      if (c.createdBy !== me && ctx.requireOrg(token, c.orgId).org.appRoles.conversas !== 'ADMIN') throw new Error('Você não tem permissão para fazer isso.');
      state.conversations = state.conversations.filter((x) => x.id !== c.id);
      save(state, bumpInbox(state, c.orgId, c.members));
    },
    setChatNotify(token, id, notify) {
      const { state, c, me } = find(token, id);
      c.reads[me] = { ...(c.reads[me] ?? { seq: c.seq, total: c.total }), notify };
      save(state, []);
      return toConversation(c, me);
    },
    pullChat(token, id, since) {
      const { c, me } = find(token, id);
      return sync(c, me, since);
    },
    loadChatHistory(token, id, beforePage) {
      const { c } = find(token, id);
      const before = beforePage * CHAT_LIMITS.page;
      const first = Math.max(0, beforePage - CHAT_LIMITS.pagesPerLoad);
      return { messages: c.messages.filter((m) => m.seq < before && m.seq >= first * CHAT_LIMITS.page).map(strip), oldestPage: first };
    },
    sendChatMessage(token, id, input, since) {
      const { state, c, me } = find(token, id);
      if (!c.members.includes(me)) throw new Error('Entre no canal para participar.');
      const text = input.text.trim();
      if (!text && !input.attachments.length) throw new Error('Escreva uma mensagem.');
      const attachments: ChatAttachment[] = [];
      const urls: string[] = [];
      for (const a of input.attachments) {
        const upload = uploads.get(a.uploadId);
        if (!upload) throw new Error('Envio não encontrado.');
        const kind = chatKindOf(upload.mimeType);
        attachments.push({
          kind,
          name: upload.name,
          mimeType: upload.mimeType,
          size: upload.size,
          ...(a.width && a.height ? { width: a.width, height: a.height } : {}),
          ...(a.duration ? { duration: a.duration } : {}),
          ...(a.waveform && /^[0-9a-f]{1,64}$/.test(a.waveform) ? { waveform: a.waveform } : {}),
          ...(a.transcript?.trim() && kind === 'audio' ? { transcript: a.transcript.replace(/\s+/g, ' ').trim().slice(0, 4000) } : {}),
        });
        urls.push(upload.url ?? '');
        uploads.delete(a.uploadId);
      }
      c.seq += 1;
      c.total += 1;
      const at = now();
      c.messages.push({
        seq: c.seq,
        rev: c.seq,
        author: me,
        authorName: ctx.nameFromEmail(me),
        text,
        replyTo: input.replyTo,
        attachments,
        attachmentUrls: urls,
        reactions: {},
        mentions: input.mentions.filter((e) => c.members.includes(e) && e !== me),
        editedAt: '',
        deleted: false,
        createdAt: at,
        call: false,
      });
      Object.assign(c, { lastAt: at, lastPreview: chatPreview(text, attachments), lastAuthor: me });
      c.reads[me] = { ...(c.reads[me] ?? { notify: 'ALL' }), seq: c.seq, total: c.total };
      save(state, [`chat.${c.id}`]);
      return sync(c, me, since);
    },
    editChatMessage(token, id, seq, text, since) {
      return change(token, id, seq, since, (m, me) => {
        if (m.author !== me) throw new Error('Só quem escreveu pode mudar a mensagem.');
        m.text = text.trim();
        m.editedAt = now();
      });
    },
    deleteChatMessage(token, id, seq, since) {
      return change(token, id, seq, since, (m, me, c) => {
        if (m.author !== me) throw new Error('Só quem escreveu pode mudar a mensagem.');
        Object.assign(m, { deleted: true, text: '', attachments: [], attachmentUrls: [], reactions: {} });
        c.pinned = c.pinned.filter((n) => n !== seq);
      });
    },
    reactChatMessage(token, id, seq, emoji, since) {
      return change(token, id, seq, since, (m, me) => {
        const list = m.reactions[emoji] ?? [];
        if (list.includes(me)) {
          const rest = list.filter((e) => e !== me);
          if (rest.length) m.reactions[emoji] = rest;
          else delete m.reactions[emoji];
        } else m.reactions[emoji] = [...list, me];
      });
    },
    pinChatMessage(token, id, seq, pinned, since) {
      return change(token, id, seq, since, (_m, _me, c) => {
        c.pinned = c.pinned.filter((n) => n !== seq);
        if (pinned) c.pinned.push(seq);
      });
    },
    markChatRead(token, id, seq) {
      const { state, c, me } = find(token, id);
      if (!c.members.includes(me)) return;
      const total = c.messages.filter((m) => m.seq <= seq).length;
      const read = c.reads[me] ?? { seq: 0, total: 0, notify: 'ALL' };
      if (seq > read.seq) c.reads[me] = { ...read, seq: Math.min(seq, c.seq), total: Math.min(total, c.total) };
      save(state, [`chat.${c.id}`]);
    },
    startChatUpload(token, id, request) {
      find(token, id);
      if (request.size > CHAT_LIMITS.file) throw new Error('Arquivos de até 100 MB.');
      const uploadId = crypto.randomUUID();
      uploads.set(uploadId, { name: request.name, mimeType: request.mimeType || 'application/octet-stream', size: request.size, url: null });
      return { uploadId, url: `mock-upload:${uploadId}`, contentType: request.mimeType || 'application/octet-stream' };
    },
    getFeed(token, orgId) {
      const { me, role } = feedAccess(token, orgId);
      const state = load();
      const posts = (state.feed ?? []).filter((p) => p.orgId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => feedView(p, me, role));
      return { posts: posts.filter((p) => !p.pinned), pinned: posts.filter((p) => p.pinned), before: null, liveKey: `chatf.${orgId}`, canModerate: role === 'ADMIN' };
    },
    startFeedUpload(token, orgId, request) {
      feedAccess(token, orgId);
      if (!/^(image|video)\//.test(request.mimeType)) throw new Error('Tipo de arquivo não aceito.');
      const uploadId = crypto.randomUUID();
      uploads.set(uploadId, { name: request.name, mimeType: request.mimeType, size: request.size, url: null });
      return { uploadId, url: `mock-upload:${uploadId}`, contentType: request.mimeType };
    },
    createFeedPost(token, orgId, input) {
      const { me, role } = feedAccess(token, orgId);
      if (!input.text.trim() && !input.media.length && !input.kudos) throw new Error('Escreva alguma coisa.');
      const media: ChatAttachment[] = [];
      const urls: string[] = [];
      for (const m of input.media) {
        const up = uploads.get(m.uploadId);
        if (!up) throw new Error('Envio não encontrado.');
        media.push({ kind: chatKindOf(up.mimeType), name: up.name, mimeType: up.mimeType, size: up.size, ...(m.width && m.height ? { width: m.width, height: m.height } : {}) });
        urls.push(up.url ?? '');
        uploads.delete(m.uploadId);
      }
      const state = load();
      const post = { id: crypto.randomUUID(), orgId, author: me, authorName: ctx.nameFromEmail(me), text: input.text.trim(), mentions: input.mentions, mentionAll: input.mentionAll && role !== 'VIEWER', kudos: input.kudos, media, mediaUrls: urls, reactions: {}, pinned: false, createdAt: now(), editedAt: '', commentList: [] };
      state.feed = [...(state.feed ?? []), post];
      saveFeed(state, orgId);
      return feedView(post, me, role);
    },
    updateFeedPost(token, postId, text, mentions, all) {
      const { state, post, me, role } = feedPost(token, postId);
      if (post.author !== me) throw new Error('Só quem publicou pode editar.');
      Object.assign(post, { text: text.trim(), mentions, mentionAll: all, editedAt: now() });
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    deleteFeedPost(token, postId) {
      const { state, post, me, role } = feedPost(token, postId);
      if (post.author !== me && role !== 'ADMIN') throw new Error('Só quem publicou ou o Administrador do app pode apagar.');
      state.feed = (state.feed ?? []).filter((p) => p.id !== postId);
      saveFeed(state, post.orgId);
    },
    reactFeedPost(token, postId, emoji) {
      const { state, post, me, role } = feedPost(token, postId);
      const list = post.reactions[emoji] ?? [];
      post.reactions = { ...post.reactions, [emoji]: list.includes(me) ? list.filter((e) => e !== me) : [...list, me] };
      if (!post.reactions[emoji]!.length) delete post.reactions[emoji];
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    pinFeedPost(token, postId, pinned) {
      const { state, post, me, role } = feedPost(token, postId);
      if (role !== 'ADMIN') throw new Error('Só o Administrador do app fixa publicações.');
      post.pinned = pinned;
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    getFeedComments(token, postId) {
      return feedPost(token, postId).post.commentList.map((c) => ({ ...c, parentId: c.parentId ?? null, likes: c.likes ?? [] }));
    },
    addFeedComment(token, postId, text, mentions, parentId) {
      const { state, post, me, role } = feedPost(token, postId);
      if (!text.trim()) throw new Error('Escreva alguma coisa.');
      const parent = parentId ? post.commentList.find((c) => c.id === parentId) : null;
      const root = parent?.parentId ?? parent?.id ?? null;
      post.commentList.push({ id: crypto.randomUUID(), author: me, authorName: ctx.nameFromEmail(me), text: text.trim(), mentions, parentId: root, likes: [], createdAt: now() });
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    likeFeedComment(token, commentId) {
      const state = load();
      const post = (state.feed ?? []).find((p) => p.commentList.some((c) => c.id === commentId));
      if (!post) throw new Error('Comentário não encontrado.');
      const { me, role } = feedAccess(token, post.orgId);
      const c = post.commentList.find((x) => x.id === commentId)!;
      const likes = c.likes ?? [];
      c.likes = likes.includes(me) ? likes.filter((e) => e !== me) : [...likes, me];
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    deleteFeedComment(token, commentId) {
      const state = load();
      const post = (state.feed ?? []).find((p) => p.commentList.some((c) => c.id === commentId));
      if (!post) throw new Error('Comentário não encontrado.');
      const { me, role } = feedAccess(token, post.orgId);
      const comment = post.commentList.find((c) => c.id === commentId)!;
      if (comment.author !== me && role !== 'ADMIN') throw new Error('Só quem comentou ou o Administrador do app pode apagar.');
      post.commentList = post.commentList.filter((c) => c.id !== commentId && c.parentId !== commentId);
      saveFeed(state, post.orgId);
      return feedView(post, me, role);
    },
    getFeedMediaUrl(token, postId, index) {
      const url = feedPost(token, postId).post.mediaUrls[index];
      if (!url) throw new Error('No modo de teste, a mídia só abre na aba que enviou.');
      return url;
    },
    getChatCall(token, id) {
      const { c } = find(token, id);
      return { available: ctx.requireOrg(token, c.orgId).org.apps.includes('reunioes'), people: 0, names: [] };
    },
    // O mock assina o token no navegador (assíncrono); o wrapper do mock espera a Promise como nas outras.
    joinChatCall(token, id, video) {
      return joinCall(token, id, video) as unknown as MeetingJoin;
    },
    // Sem LiveKit para perguntar quem está nas salas: nenhuma chamada aparece na lista.
    listChatCalls: () => ({}),
    // Sem a API de salas do LiveKit no mock: só quem encerrou sai.
    endChatCall(token, id) {
      find(token, id);
    },
    declineChatCall(token, id) {
      const { state, c, me } = find(token, id);
      const mine = inboxKey(c.orgId, me);
      const ring = state.rings?.[mine]?.toque;
      state.rings = { ...state.rings, [mine]: { toque: null, recusa: state.rings?.[mine]?.recusa ?? null } };
      const keys = [mine];
      if (ring && ring.conversationId === id) {
        const theirs = inboxKey(c.orgId, ring.from);
        state.rings[theirs] = { toque: state.rings[theirs]?.toque ?? null, recusa: { conversationId: id, byName: ctx.nameFromEmail(me), at: now() } };
        keys.push(theirs);
      }
      save(state, keys);
    },
    getChatMediaUrl(token, id, seq, index) {
      const { c } = find(token, id);
      const url = c.messages.find((m) => m.seq === seq)?.attachmentUrls[index];
      if (!url) throw new Error('No modo de teste, a mídia só abre na aba que enviou.');
      return url;
    },
    setChatPresence(token, orgId, s) {
      const { session } = ctx.requireOrg(token, orgId);
      const me = session.user.email.toLowerCase();
      const state = load();
      const status = state.status[`${orgId}|${me}`] ?? { dnd: false, text: '' };
      state.presence[orgId] = { ...(state.presence[orgId] ?? {}), [chatPersonKey(me)]: { e: me, s, d: status.dnd, m: status.text, t: Date.now() } };
      save(state, [`chatp.${orgId}`]);
    },
    setChatStatus(token, orgId, dnd, text) {
      const { session } = ctx.requireOrg(token, orgId);
      const me = session.user.email.toLowerCase();
      const state = load();
      state.status[`${orgId}|${me}`] = { dnd, text: text.trim() };
      const prev = state.presence[orgId]?.[chatPersonKey(me)];
      state.presence[orgId] = { ...(state.presence[orgId] ?? {}), [chatPersonKey(me)]: { e: me, s: prev?.s ?? 'online', d: dnd, m: text.trim(), t: Date.now() } };
      save(state, [`chatp.${orgId}`]);
    },
    savePushSubscription() {},
    removePushSubscription() {},
  };
}
