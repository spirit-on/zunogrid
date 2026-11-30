import { type ChatChannelInput, type ChatInbox, type ChatNotify, type ChatPresenceState, type ChatSendInput, type FeedKudosType, type ServerImpl } from '@smarthub/shared';
import { requireSession } from '../auth/guard';
import * as service from '../chat/service';
import * as messages from '../chat/messages';
import * as media from '../chat/media';
import * as notify from '../chat/notify';
import * as presence from '../chat/presence';
import * as call from '../chat/call';
import * as feed from '../chat/feed';
import { chatInboxKey, chatPresenceKey } from '../chat/keys';
import { PublicError } from '../lib/errors';
import { expose } from './expose';
import { requireObject, requireString } from './validate';

const id = (value: unknown, what = 'Conversa') => requireString(value, `${what} não encontrada.`, 100);
const orgId = (value: unknown) => id(value, 'Organização');
const int = (value: unknown, min = -1) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > 1e9) throw new PublicError('Requisição inválida.');
  return value;
};
const str = (value: unknown, max: number) => {
  if (typeof value !== 'string' || value.length > max) throw new PublicError('Requisição inválida.');
  return value;
};
const emails = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 200) throw new PublicError('Requisição inválida.');
  return value.map((e) => str(e, 254));
};
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

function parseSend(value: unknown): ChatSendInput {
  const data = requireObject(value);
  const attachments = data.attachments === undefined ? [] : data.attachments;
  if (!Array.isArray(attachments) || attachments.length > 20) throw new PublicError('Requisição inválida.');
  return {
    text: str(data.text ?? '', 20_000),
    replyTo: data.replyTo === null || data.replyTo === undefined ? null : int(data.replyTo, 0),
    mentions: data.mentions === undefined ? [] : emails(data.mentions),
    attachments: attachments.map((a) => {
      const item = requireObject(a);
      return { uploadId: id(item.uploadId, 'Envio'), width: num(item.width), height: num(item.height), duration: num(item.duration), waveform: typeof item.waveform === 'string' ? item.waveform.slice(0, 100) : undefined, transcript: typeof item.transcript === 'string' ? item.transcript.slice(0, 20_000) : undefined };
    }),
  };
}

function parseChannel(value: unknown): ChatChannelInput {
  const data = requireObject(value);
  return { name: str(data.name, 200), description: str(data.description ?? '', 2000), private: data.private === true, members: data.members === undefined ? [] : emails(data.members), voice: data.voice === true };
}

const NOTIFY: ChatNotify[] = ['ALL', 'MENTIONS', 'NONE'];
const STATES: ChatPresenceState[] = ['online', 'away', 'offline'];

async function listChat(token: unknown, org: unknown): Promise<ChatInbox> {
  const session = await requireSession(token);
  const { who, conversations, people } = await service.listChat(session, orgId(org));
  const [status, keys] = await Promise.all([presence.myChatStatus(who.org.data.id, who.email), notify.vapidKeys()]);
  return {
    me: who.email,
    conversations,
    people: [...people].map(([email, name]) => ({ email, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    inboxKey: chatInboxKey(who.org.data.id, who.email),
    presenceKey: chatPresenceKey(who.org.data.id),
    canCreateChannel: who.appRole !== 'VIEWER',
    dnd: status.dnd,
    statusText: status.text,
    pushKey: keys.publicKey,
  };
}

type ChatApi = Pick<
  ServerImpl,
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
>;

export const chatApi: ChatApi = {
  listChat: expose('listChat', listChat),
  createChatChannel: expose('createChatChannel', async (token, org, input) => service.createChatChannel(await requireSession(token), orgId(org), parseChannel(input))),
  openDirectChat: expose('openDirectChat', async (token, org, list) => service.openDirectChat(await requireSession(token), orgId(org), emails(list))),
  updateChatChannel: expose('updateChatChannel', async (token, cid, patch) => {
    const data = requireObject(patch);
    return service.updateChatChannel(await requireSession(token), id(cid), {
      name: data.name === undefined ? undefined : str(data.name, 200),
      description: data.description === undefined ? undefined : str(data.description, 2000),
    });
  }),
  joinChatChannel: expose('joinChatChannel', async (token, cid) => service.joinChatChannel(await requireSession(token), id(cid))),
  leaveChatChannel: expose('leaveChatChannel', async (token, cid) => service.leaveChatChannel(await requireSession(token), id(cid))),
  addChatMembers: expose('addChatMembers', async (token, cid, list) => service.addChatMembers(await requireSession(token), id(cid), emails(list))),
  removeChatMember: expose('removeChatMember', async (token, cid, email) => service.removeChatMember(await requireSession(token), id(cid), str(email, 254))),
  deleteChatChannel: expose('deleteChatChannel', async (token, cid) => service.deleteChatChannel(await requireSession(token), id(cid))),
  archiveChatChannel: expose('archiveChatChannel', async (token, cid, archived) => service.archiveChatChannel(await requireSession(token), id(cid), archived === true)),
  setChatNotify: expose('setChatNotify', async (token, cid, mode) => {
    if (!NOTIFY.includes(mode as ChatNotify)) throw new PublicError('Requisição inválida.');
    return service.setChatNotify(await requireSession(token), id(cid), mode as ChatNotify);
  }),
  pullChat: expose('pullChat', async (token, cid, since) => messages.pullChat(await requireSession(token), id(cid), int(since))),
  loadChatHistory: expose('loadChatHistory', async (token, cid, page) => messages.loadChatHistory(await requireSession(token), id(cid), int(page, 0))),
  sendChatMessage: expose('sendChatMessage', async (token, cid, input, since) => messages.sendChatMessage(await requireSession(token), id(cid), parseSend(input), int(since))),
  editChatMessage: expose('editChatMessage', async (token, cid, seq, text, since) =>
    messages.editChatMessage(await requireSession(token), id(cid), int(seq, 1), str(text, 20_000), int(since)),
  ),
  deleteChatMessage: expose('deleteChatMessage', async (token, cid, seq, since) => messages.deleteChatMessage(await requireSession(token), id(cid), int(seq, 1), int(since))),
  reactChatMessage: expose('reactChatMessage', async (token, cid, seq, emoji, since) =>
    messages.reactChatMessage(await requireSession(token), id(cid), int(seq, 1), str(emoji, 32), int(since)),
  ),
  pinChatMessage: expose('pinChatMessage', async (token, cid, seq, pinned, since) =>
    messages.pinChatMessage(await requireSession(token), id(cid), int(seq, 1), pinned === true, int(since)),
  ),
  markChatRead: expose('markChatRead', async (token, cid, seq) => messages.markChatRead(await requireSession(token), id(cid), int(seq, 0))),
  startChatUpload: expose('startChatUpload', async (token, cid, request) => {
    const data = requireObject(request);
    return media.startChatUpload(await requireSession(token), id(cid), { name: str(data.name, 300), mimeType: str(data.mimeType ?? '', 200), size: Number(data.size) });
  }),
  getChatCall: expose('getChatCall', async (token, cid) => call.getChatCall(await requireSession(token), id(cid))),
  joinChatCall: expose('joinChatCall', async (token, cid, video) => call.joinChatCall(await requireSession(token), id(cid), video === true)),
  listChatCalls: expose('listChatCalls', async (token, org) => call.listChatCalls(await requireSession(token), orgId(org))),
  getFeed: expose('getFeed', async (token, org, before) => feed.getFeed(await requireSession(token), orgId(org), before === null || before === undefined ? null : str(before, 7))),
  startFeedUpload: expose('startFeedUpload', async (token, org, request) => {
    const data = requireObject(request);
    return feed.startFeedUpload(await requireSession(token), orgId(org), { name: str(data.name, 300), mimeType: str(data.mimeType ?? '', 200), size: int(data.size, 1) });
  }),
  createFeedPost: expose('createFeedPost', async (token, org, input) => {
    const data = requireObject(input);
    const sent = parseSend({ text: data.text, mentions: data.mentions, attachments: data.media, replyTo: null });
    const k = data.kudos && typeof data.kudos === 'object' ? (data.kudos as Record<string, unknown>) : null;
    const kudos = k ? { type: str(k.type, 30) as FeedKudosType, to: emails(k.to ?? []) } : null;
    return feed.createFeedPost(await requireSession(token), orgId(org), { text: sent.text, mentions: sent.mentions, mentionAll: data.mentionAll === true, media: sent.attachments, kudos });
  }),
  updateFeedPost: expose('updateFeedPost', async (token, pid, text, mentions, all) => feed.updateFeedPost(await requireSession(token), id(pid, 'Publicação'), str(text, 20_000), emails(mentions ?? []), all === true)),
  deleteFeedPost: expose('deleteFeedPost', async (token, pid) => feed.deleteFeedPost(await requireSession(token), id(pid, 'Publicação'))),
  reactFeedPost: expose('reactFeedPost', async (token, pid, emoji) => feed.reactFeedPost(await requireSession(token), id(pid, 'Publicação'), str(emoji, 20))),
  pinFeedPost: expose('pinFeedPost', async (token, pid, pinned) => feed.pinFeedPost(await requireSession(token), id(pid, 'Publicação'), pinned === true)),
  getFeedComments: expose('getFeedComments', async (token, pid) => feed.getFeedComments(await requireSession(token), id(pid, 'Publicação'))),
  addFeedComment: expose('addFeedComment', async (token, pid, text, mentions, parent) =>
    feed.addFeedComment(await requireSession(token), id(pid, 'Publicação'), str(text, 20_000), emails(mentions ?? []), parent === null || parent === undefined || parent === '' ? null : id(parent, 'Comentário')),
  ),
  likeFeedComment: expose('likeFeedComment', async (token, cid) => feed.likeFeedComment(await requireSession(token), id(cid, 'Comentário'))),
  deleteFeedComment: expose('deleteFeedComment', async (token, cid) => feed.deleteFeedComment(await requireSession(token), id(cid, 'Comentário'))),
  getFeedMediaUrl: expose('getFeedMediaUrl', async (token, pid, index) => feed.getFeedMediaUrl(await requireSession(token), id(pid, 'Publicação'), int(index, 0))),
  declineChatCall: expose('declineChatCall', async (token, cid) => call.declineChatCall(await requireSession(token), id(cid))),
  endChatCall: expose('endChatCall', async (token, cid) => call.endChatCall(await requireSession(token), id(cid))),
  getChatMediaUrl: expose('getChatMediaUrl', async (token, cid, seq, index) => media.getChatMediaUrl(await requireSession(token), id(cid), int(seq, 1), int(index, 0))),
  setChatPresence: expose('setChatPresence', async (token, org, state) => {
    if (!STATES.includes(state as ChatPresenceState)) throw new PublicError('Requisição inválida.');
    return presence.setChatPresence(await requireSession(token), orgId(org), state as ChatPresenceState);
  }),
  setChatStatus: expose('setChatStatus', async (token, org, dnd, text) => presence.setChatStatus(await requireSession(token), orgId(org), dnd === true, str(text ?? '', 400))),
  savePushSubscription: expose('savePushSubscription', async (token, sub) => {
    const data = requireObject(sub);
    const keys = requireObject(data.keys);
    return notify.savePushSubscription(await requireSession(token), { endpoint: str(data.endpoint, 1000), keys: { p256dh: str(keys.p256dh, 200), auth: str(keys.auth, 100) } });
  }),
  removePushSubscription: expose('removePushSubscription', async (token, endpoint) => notify.removePushSubscription(await requireSession(token), str(endpoint, 1000))),
};
