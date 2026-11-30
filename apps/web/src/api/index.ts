/**
 * ÚNICO ponto de contato do front com o back.
 *
 * Embrulha a Cloud Function `api` (Firebase) em Promises tipadas a partir de ServerApi (packages/shared). No
 * `pnpm dev` usa os mocks (src/api/mock.ts); com VITE_FIREBASE=1 o dev fala com o Firebase de verdade.
 */
import { signInWithCustomToken, signOut, onAuthStateChanged } from 'firebase/auth';
import {
  SESSION_EXPIRED_MESSAGE,
  type AuthSession,
  type PasswordLoginInput,
  type ServerApi,
  type ServerFunctionName,
  type DocCursor,
  type ChatUploadTicket,
} from '@smarthub/shared';
import { callFunction, firebaseAuth, watchLive } from './firebase';
import { chatMock, docsMock, mockServer } from './mock';
import { watchMockPublic } from './mock-live';
import { watchMockMeet } from './mock-meet';

type AsyncApi = {
  [K in ServerFunctionName]: (
    ...args: Parameters<ServerApi[K]>
  ) => Promise<Awaited<ReturnType<ServerApi[K]>>>;
};

type Result<K extends ServerFunctionName> = Awaited<ReturnType<ServerApi[K]>>;

/** Mocks no `pnpm dev` (a menos que VITE_FIREBASE=1); Firebase no build. */
export const useMocks = import.meta.env.DEV && import.meta.env.VITE_FIREBASE !== '1';

const MOCK_LATENCY_MS = 400;

/* Sessão expirada: qualquer chamada protegida que receber SESSION_EXPIRED_MESSAGE avisa os ouvintes
   (o AuthProvider desloga e volta ao login). */
const sessionExpiredListeners = new Set<() => void>();
export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

function call<K extends ServerFunctionName>(name: K, ...args: Parameters<ServerApi[K]>): Promise<Result<K>> {
  return rawCall(name, ...args).catch((error: unknown) => {
    if (error instanceof Error && error.message === SESSION_EXPIRED_MESSAGE) {
      sessionExpiredListeners.forEach((listener) => listener());
    }
    throw error;
  });
}

function mockCall<T>(fn: () => T): Promise<T> {
  return new Promise((resolve, reject) =>
    setTimeout(() => {
      try {
        resolve(fn());
      } catch (error) {
        reject(error);
      }
    }, MOCK_LATENCY_MS),
  );
}

/** Erro da Function → Error com a mensagem para a pessoa (o SDK põe o texto em `message`). */
function friendlyError(error: unknown): Error {
  const e = error as { code?: string; message?: string };
  if (e?.code === 'functions/unavailable' || e?.code === 'functions/deadline-exceeded') {
    return new Error('Sem conexão com o servidor. Confira sua internet e tente de novo.');
  }
  if (e?.code === 'functions/not-found') return new Error('O app está desatualizado. Recarregue a página.');
  return new Error(e?.message || 'Algo deu errado. Tente novamente.');
}

async function rawCall<K extends ServerFunctionName>(name: K, ...args: Parameters<ServerApi[K]>): Promise<Result<K>> {
  if (useMocks) {
    const fn = mockServer[name] as (...a: unknown[]) => Result<K>;
    return mockCall(() => fn(...args));
  }
  try {
    return (await callFunction(name, args)) as Result<K>;
  } catch (error) {
    throw friendlyError(error);
  }
}

/** Mensagens do Firebase Auth em português. */
function authError(error: unknown): Error {
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found' || code === 'auth/invalid-email') {
    return new Error('E-mail ou senha inválidos.');
  }
  if (code === 'auth/too-many-requests') return new Error('Muitas tentativas. Espere alguns minutos ou redefina a senha.');
  if (code === 'auth/user-disabled') return new Error('Este acesso foi desativado. Fale com quem administra o Zunogrid.');
  if (code === 'auth/network-request-failed') return new Error('Sem conexão. Confira sua internet e tente de novo.');
  return new Error('Não foi possível entrar agora. Tente de novo.');
}

const NO_ACCESS = 'Este e-mail não tem acesso ao Zunogrid. Fale com quem administra o sistema.';

/**
 * Login: o servidor confere e-mail e senha (com bloqueio escalonado) e devolve um token; com ele, o Firebase Auth
 * guarda a sessão. Depois, a sessão do Zunogrid (cadastro ativo).
 */
async function loginWithPassword(input: PasswordLoginInput): Promise<AuthSession> {
  if (useMocks) return mockCall(() => mockServer.loginWithPassword(input));
  const { customToken } = await call('signInWithPassword', input);
  try {
    await signInWithCustomToken(firebaseAuth(), customToken);
  } catch (error) {
    throw authError(error);
  }
  const session = await call('getSession', '');
  if (!session) {
    await signOut(firebaseAuth());
    throw new Error(NO_ACCESS);
  }
  return session;
}

/** Espera o Firebase Auth ler o login guardado no navegador (rápido: não vai à rede). */
async function authReady() {
  const auth = firebaseAuth();
  await new Promise<void>((resolve) => {
    const stop = onAuthStateChanged(auth, () => {
      stop();
      resolve();
    });
  });
  return auth;
}

/**
 * E-mail de quem está logado neste navegador, sem consultar o servidor (para mostrar a última sessão conhecida
 * enquanto `restoreSession` confere). No mock, não há atalho.
 */
async function localUserEmail(): Promise<string | null> {
  if (useMocks) return null;
  return (await authReady()).currentUser?.email?.toLowerCase() ?? null;
}

/** Sessão salva no navegador ao abrir o app (null = precisa entrar). */
async function restoreSession(token: string | null): Promise<AuthSession | null> {
  if (useMocks) return token ? mockCall(() => mockServer.getSession(token)) : null;
  const auth = await authReady();
  if (!auth.currentUser) return null;
  const session = await call('getSession', '');
  if (!session) await signOut(auth);
  return session;
}

async function logout(token: string): Promise<void> {
  if (useMocks) return mockCall(() => mockServer.logout(token));
  await signOut(firebaseAuth());
}

/**
 * Canal "ao vivo" (Retrospectiva, Planning Poker, Quiz): avisa quando a versão do documento live/{key} muda.
 * No mock não há canal (a tela segue consultando de tempos em tempos).
 */
export function watchVersion(key: string, onVersion: (version: string) => void, onError: () => void): () => void {
  if (useMocks) return () => undefined;
  return watchLive(
    key,
    (data) => {
      const version = data?.versao;
      if (typeof version === 'string') onVersion(version);
    },
    onError,
  );
}

/**
 * Visão pública de uma sessão ao vivo (documento live_pub/{liveId}, ver shared/live.ts): chama `onData` a cada
 * mudança. No mock, um armazenamento em memória com o mesmo comportamento (mock-live.ts).
 */
export function watchPublic(liveId: string, onData: (data: Record<string, unknown> | null) => void, onError: () => void): () => void {
  if (useMocks) return watchMockPublic(liveId, onData);
  return watchLive(liveId, onData, onError, 'live_pub');
}

/**
 * Canal de uma página do Documentos (live/docs.<id>): versão (último `seq`) e cursores de quem está nela (marcas com
 * mais de 25 s ficam de fora). No mock, as abas do mesmo navegador conversam por BroadcastChannel.
 */
export function watchDocChannel(itemId: string, onData: (data: { version: string; cursors: DocCursor[] }) => void, onError: () => void): () => void {
  if (useMocks) return docsMock.watch(itemId, onData);
  return watchLive(
    `docs.${itemId}`,
    (data) => {
      const at = Date.now();
      const marks = (data?.cursores ?? {}) as Record<string, { n?: string; c?: string; t?: number }>;
      onData({
        version: typeof data?.versao === 'string' ? data.versao : '0',
        cursors: Object.entries(marks)
          .filter(([, m]) => m && typeof m.c === 'string' && typeof m.t === 'number' && at - m.t < 25_000)
          .map(([key, m]) => ({ key, name: m.n ?? '', cursor: m.c! })),
      });
    },
    onError,
  );
}

/**
 * Canais do Conversas (`live/chat.<id>`, `live/chatu.<org>.<pessoa>`, `live/chatp.<org>`): entrega o documento inteiro a
 * cada mudança. No mock, as abas do mesmo navegador conversam por BroadcastChannel.
 */
export function watchChat(key: string, onData: (data: Record<string, unknown> | null) => void, onError: () => void): () => void {
  if (useMocks) return chatMock.watch(key, onData);
  return watchLive(key, onData, onError);
}

/** Canal das minhas notificações (`live/notif.<chave>`, só eu leio): avisa quando a versão muda. No mock, nada. */
export function watchNotifications(key: string, onChange: (data: Record<string, unknown>) => void, onError: () => void): () => void {
  if (useMocks) return () => undefined;
  return watchLive(key, (data) => data && onChange(data), onError);
}

/** Canal da sala de espera das Reuniões (`live/meet.<id>`, só membros da org): o documento inteiro a cada mudança. */
export function watchMeet(key: string, onData: (data: Record<string, unknown> | null) => void, onError: () => void): () => void {
  if (useMocks) return watchMockMeet(key, onData);
  return watchLive(key, onData, onError);
}

/**
 * Envia o arquivo direto ao Storage pelo link assinado (`startChatUpload`), com progresso de 0 a 1. Rejeita com uma
 * mensagem legível se a rede cair ou o Storage recusar.
 */
export function uploadChatFile(ticket: ChatUploadTicket, file: Blob, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  if (useMocks) {
    chatMock.putFile(ticket.uploadId, file);
    onProgress?.(1);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', ticket.url);
    xhr.setRequestHeader('Content-Type', ticket.contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('O envio do arquivo foi recusado. Tente de novo.')));
    xhr.onerror = () => reject(new Error('Sem conexão: o arquivo não foi enviado.'));
    xhr.onabort = () => reject(new Error('Envio cancelado.'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}

/** Auth do lado do navegador (não passa pelo servidor). */
export const auth = { loginWithPassword, localUserEmail, restoreSession, logout };

export const api: AsyncApi = {
  signInWithPassword: (input) => call('signInWithPassword', input),
  requestPasswordReset: (input) => call('requestPasswordReset', input),
  resetPassword: (input) => call('resetPassword', input),
  getSession: (token) => call('getSession', token),
  logout: (token) => call('logout', token),
  listUsers: (token) => call('listUsers', token),
  saveUser: (token, input) => call('saveUser', token, input),
  unlockUser: (token, email) => call('unlockUser', token, email),
  listOrganizations: (token) => call('listOrganizations', token),
  createOrganization: (token, input) => call('createOrganization', token, input),
  updateOrganization: (token, organizationId, input) => call('updateOrganization', token, organizationId, input),
  listAccessProfiles: (token, orgId) => call('listAccessProfiles', token, orgId),
  saveAccessProfile: (token, orgId, input) => call('saveAccessProfile', token, orgId, input),
  deleteAccessProfile: (token, orgId, profileId) => call('deleteAccessProfile', token, orgId, profileId),
  deleteOrganization: (token, organizationId, confirmKey) => call('deleteOrganization', token, organizationId, confirmKey),
  setOrgApps: (token, organizationId, apps) => call('setOrgApps', token, organizationId, apps),
  listOrgMembers: (token, organizationId) => call('listOrgMembers', token, organizationId),
  setOrgMember: (token, organizationId, input) => call('setOrgMember', token, organizationId, input),
  removeOrgMember: (token, organizationId, email) => call('removeOrgMember', token, organizationId, email),
  reinviteOrgMember: (token, organizationId, email) => call('reinviteOrgMember', token, organizationId, email),
  listProjects: (token, organizationId) => call('listProjects', token, organizationId),
  createProject: (token, organizationId, input) => call('createProject', token, organizationId, input),
  updateProject: (token, projectId, input) => call('updateProject', token, projectId, input),
  listContacts: (token, organizationId) => call('listContacts', token, organizationId),
  getContact: (token, contactId) => call('getContact', token, contactId),
  createContact: (token, organizationId, input) => call('createContact', token, organizationId, input),
  updateContact: (token, contactId, input) => call('updateContact', token, contactId, input),
  deleteContact: (token, contactId) => call('deleteContact', token, contactId),
  listContactTags: (token, organizationId) => call('listContactTags', token, organizationId),
  updateContactTag: (token, tagId, input) => call('updateContactTag', token, tagId, input),
  deleteContactTag: (token, tagId) => call('deleteContactTag', token, tagId),
  getCrmBoard: (token, organizationId) => call('getCrmBoard', token, organizationId),
  getDeal: (token, dealId) => call('getDeal', token, dealId),
  createDeal: (token, organizationId, input) => call('createDeal', token, organizationId, input),
  updateDeal: (token, dealId, input) => call('updateDeal', token, dealId, input),
  moveDeal: (token, dealId, input) => call('moveDeal', token, dealId, input),
  setDealPriority: (token, dealId, priority) => call('setDealPriority', token, dealId, priority),
  addDealTask: (token, dealId, input) => call('addDealTask', token, dealId, input),
  updateDealTask: (token, taskId, input) => call('updateDealTask', token, taskId, input),
  setDealTaskDone: (token, taskId, done) => call('setDealTaskDone', token, taskId, done),
  deleteDealTask: (token, taskId) => call('deleteDealTask', token, taskId),
  listCrmTasks: (token, orgId) => call('listCrmTasks', token, orgId),
  deleteDeal: (token, dealId) => call('deleteDeal', token, dealId),
  addDealNote: (token, dealId, text, mentions) => call('addDealNote', token, dealId, text, mentions),
  deleteDealNote: (token, dealId, entryId) => call('deleteDealNote', token, dealId, entryId),
  saveCrmStages: (token, organizationId, stages) => call('saveCrmStages', token, organizationId, stages),
  updateCrmTag: (token, tagId, input) => call('updateCrmTag', token, tagId, input),
  deleteCrmTag: (token, tagId) => call('deleteCrmTag', token, tagId),
  listDocItems: (token, orgId) => call('listDocItems', token, orgId),
  createDocItem: (token, orgId, input) => call('createDocItem', token, orgId, input),
  updateDocItem: (token, itemId, patch) => call('updateDocItem', token, itemId, patch),
  moveDocItem: (token, itemId, parentId, beforeId, isPrivate) => call('moveDocItem', token, itemId, parentId, beforeId, isPrivate),
  deleteDocItem: (token, itemId) => call('deleteDocItem', token, itemId),
  openDocPage: (token, itemId) => call('openDocPage', token, itemId),
  pushDocUpdate: (token, itemId, data, since) => call('pushDocUpdate', token, itemId, data, since),
  pullDocUpdates: (token, itemId, since) => call('pullDocUpdates', token, itemId, since),
  setDocCursor: (token, itemId, cursor) => call('setDocCursor', token, itemId, cursor),
  uploadAttachment: (token, input) => call('uploadAttachment', token, input),
  downloadAttachment: (token, attachmentId) => call('downloadAttachment', token, attachmentId),
  deleteAttachment: (token, attachmentId) => call('deleteAttachment', token, attachmentId),
  listFormTemplates: (token, orgId) => call('listFormTemplates', token, orgId),
  saveFormTemplate: (token, orgId, templateId, input) => call('saveFormTemplate', token, orgId, templateId, input),
  deleteFormTemplate: (token, templateId) => call('deleteFormTemplate', token, templateId),
  setFormAccepting: (token, templateId, accepting) => call('setFormAccepting', token, templateId, accepting),
  listFormResponses: (token, templateId) => call('listFormResponses', token, templateId),
  deleteFormResponse: (token, responseId) => call('deleteFormResponse', token, responseId),
  createDealFormLink: (token, dealId, templateId, days) => call('createDealFormLink', token, dealId, templateId, days),
  cancelDealFormLink: (token, linkId) => call('cancelDealFormLink', token, linkId),
  getPublicForm: (formToken) => call('getPublicForm', formToken),
  uploadPublicFormFile: (formToken, upload) => call('uploadPublicFormFile', formToken, upload),
  submitPublicForm: (formToken, answers) => call('submitPublicForm', formToken, answers),
  listWheels: (token, orgId) => call('listWheels', token, orgId),
  saveWheel: (token, orgId, wheelId, input) => call('saveWheel', token, orgId, wheelId, input),
  deleteWheel: (token, wheelId) => call('deleteWheel', token, wheelId),
  listRetros: (token, orgId) => call('listRetros', token, orgId),
  createRetro: (token, orgId, input) => call('createRetro', token, orgId, input),
  pollRetro: (token, retroId, version) => call('pollRetro', token, retroId, version),
  updateRetro: (token, retroId, settings) => call('updateRetro', token, retroId, settings),
  setRetroPhase: (token, retroId, phase) => call('setRetroPhase', token, retroId, phase),
  setRetroTimer: (token, retroId, minutes) => call('setRetroTimer', token, retroId, minutes),
  deleteRetro: (token, retroId) => call('deleteRetro', token, retroId),
  addRetroCard: (token, retroId, columnId, text) => call('addRetroCard', token, retroId, columnId, text),
  updateRetroCard: (token, cardId, text) => call('updateRetroCard', token, cardId, text),
  deleteRetroCard: (token, cardId) => call('deleteRetroCard', token, cardId),
  voteRetroCard: (token, cardId, delta) => call('voteRetroCard', token, cardId, delta),
  saveRetroAction: (token, retroId, actionId, input) => call('saveRetroAction', token, retroId, actionId, input),
  deleteRetroAction: (token, actionId) => call('deleteRetroAction', token, actionId),
  groupRetroCard: (token, cardId, targetId) => call('groupRetroCard', token, cardId, targetId),
  listRetroActions: (token, orgId) => call('listRetroActions', token, orgId),
  setRetroActionDone: (token, actionId, done) => call('setRetroActionDone', token, actionId, done),
  listPokerRooms: (token, orgId) => call('listPokerRooms', token, orgId),
  createPokerRoom: (token, orgId, input, items) => call('createPokerRoom', token, orgId, input, items),
  pollPokerRoom: (token, roomId, version) => call('pollPokerRoom', token, roomId, version),
  updatePokerRoom: (token, roomId, input) => call('updatePokerRoom', token, roomId, input),
  deletePokerRoom: (token, roomId) => call('deletePokerRoom', token, roomId),
  addPokerItems: (token, roomId, titles) => call('addPokerItems', token, roomId, titles),
  updatePokerItem: (token, itemId, title, detail) => call('updatePokerItem', token, itemId, title, detail),
  deletePokerItem: (token, itemId) => call('deletePokerItem', token, itemId),
  selectPokerItem: (token, roomId, itemId) => call('selectPokerItem', token, roomId, itemId),
  votePoker: (token, itemId, value) => call('votePoker', token, itemId, value),
  revealPoker: (token, itemId) => call('revealPoker', token, itemId),
  resetPokerVotes: (token, itemId) => call('resetPokerVotes', token, itemId),
  setPokerEstimate: (token, itemId, value, advance) => call('setPokerEstimate', token, itemId, value, advance),
  listQuizzes: (token, orgId) => call('listQuizzes', token, orgId),
  getQuiz: (token, quizId) => call('getQuiz', token, quizId),
  saveQuiz: (token, orgId, quizId, input) => call('saveQuiz', token, orgId, quizId, input),
  deleteQuiz: (token, quizId) => call('deleteQuiz', token, quizId),
  startQuizGame: (token, quizId) => call('startQuizGame', token, quizId),
  openQuizGame: (token, gameId) => call('openQuizGame', token, gameId),
  joinQuizGame: (token, gameId) => call('joinQuizGame', token, gameId),
  answerQuiz: (token, gameId, index, option) => call('answerQuiz', token, gameId, index, option),
  closeQuizQuestion: (token, gameId, step) => call('closeQuizQuestion', token, gameId, step),
  advanceQuizGame: (token, gameId, step) => call('advanceQuizGame', token, gameId, step),
  deleteQuizGame: (token, gameId) => call('deleteQuizGame', token, gameId),
  getLiveInvite: (invite) => call('getLiveInvite', invite),
  resolveLivePin: (pin) => call('resolveLivePin', pin),
  joinAsGuest: (invite, nickname) => call('joinAsGuest', invite, nickname),
  setLiveShare: (token, kind, id, enabled) => call('setLiveShare', token, kind, id, enabled),
  getLiveShare: (token, kind, id) => call('getLiveShare', token, kind, id),
  listChat: (token, orgId) => call('listChat', token, orgId),
  createChatChannel: (token, orgId, input) => call('createChatChannel', token, orgId, input),
  openDirectChat: (token, orgId, emails) => call('openDirectChat', token, orgId, emails),
  updateChatChannel: (token, id, patch) => call('updateChatChannel', token, id, patch),
  joinChatChannel: (token, id) => call('joinChatChannel', token, id),
  leaveChatChannel: (token, id) => call('leaveChatChannel', token, id),
  addChatMembers: (token, id, emails) => call('addChatMembers', token, id, emails),
  removeChatMember: (token, id, email) => call('removeChatMember', token, id, email),
  archiveChatChannel: (token, id, archived) => call('archiveChatChannel', token, id, archived),
  deleteChatChannel: (token, id) => call('deleteChatChannel', token, id),
  setChatNotify: (token, id, notify) => call('setChatNotify', token, id, notify),
  pullChat: (token, id, since) => call('pullChat', token, id, since),
  loadChatHistory: (token, id, page) => call('loadChatHistory', token, id, page),
  sendChatMessage: (token, id, input, since) => call('sendChatMessage', token, id, input, since),
  editChatMessage: (token, id, seq, text, since) => call('editChatMessage', token, id, seq, text, since),
  deleteChatMessage: (token, id, seq, since) => call('deleteChatMessage', token, id, seq, since),
  reactChatMessage: (token, id, seq, emoji, since) => call('reactChatMessage', token, id, seq, emoji, since),
  pinChatMessage: (token, id, seq, pinned, since) => call('pinChatMessage', token, id, seq, pinned, since),
  markChatRead: (token, id, seq) => call('markChatRead', token, id, seq),
  startChatUpload: (token, id, request) => call('startChatUpload', token, id, request),
  getChatMediaUrl: (token, id, seq, index) => call('getChatMediaUrl', token, id, seq, index),
  getChatCall: (token, id) => call('getChatCall', token, id),
  getKanbanBoard: (token, projectId) => call('getKanbanBoard', token, projectId),
  getKanbanItem: (token, projectId, itemKey) => call('getKanbanItem', token, projectId, itemKey),
  createKanbanItem: (token, projectId, input) => call('createKanbanItem', token, projectId, input),
  updateKanbanItem: (token, itemId, patch) => call('updateKanbanItem', token, itemId, patch),
  moveKanbanItem: (token, itemId, input) => call('moveKanbanItem', token, itemId, input),
  deleteKanbanItem: (token, itemId) => call('deleteKanbanItem', token, itemId),
  addKanbanComment: (token, itemId, text, mentions) => call('addKanbanComment', token, itemId, text, mentions),
  updateKanbanComment: (token, commentId, text) => call('updateKanbanComment', token, commentId, text),
  deleteKanbanComment: (token, commentId) => call('deleteKanbanComment', token, commentId),
  saveKanbanConfig: (token, projectId, config) => call('saveKanbanConfig', token, projectId, config),
  getOkrs: (token, orgId) => call('getOkrs', token, orgId),
  getOkrObjective: (token, id) => call('getOkrObjective', token, id),
  saveOkrCycle: (token, orgId, cycle) => call('saveOkrCycle', token, orgId, cycle),
  deleteOkrCycle: (token, id) => call('deleteOkrCycle', token, id),
  createOkrObjective: (token, orgId, input) => call('createOkrObjective', token, orgId, input),
  updateOkrObjective: (token, id, input) => call('updateOkrObjective', token, id, input),
  deleteOkrObjective: (token, id) => call('deleteOkrObjective', token, id),
  saveOkrKeyResult: (token, objectiveId, krId, input) => call('saveOkrKeyResult', token, objectiveId, krId, input),
  deleteOkrKeyResult: (token, krId) => call('deleteOkrKeyResult', token, krId),
  checkInOkr: (token, krId, input) => call('checkInOkr', token, krId, input),
  getNotifications: (token, before) => call('getNotifications', token, before),
  markNotificationsRead: (token, ids) => call('markNotificationsRead', token, ids),
  setNotificationPrefs: (token, prefs) => call('setNotificationPrefs', token, prefs),
  sendTestNotification: (token) => call('sendTestNotification', token),
  getAgenda: (token, orgId, from, to, person) => call('getAgenda', token, orgId, from, to, person),
  getAgendaEvent: (token, id) => call('getAgendaEvent', token, id),
  checkAgendaConflicts: (token, orgId, input) => call('checkAgendaConflicts', token, orgId, input),
  saveAgendaEvent: (token, orgId, input) => call('saveAgendaEvent', token, orgId, input),
  cancelAgendaEvent: (token, id) => call('cancelAgendaEvent', token, id),
  respondAgendaEvent: (token, id, response, note) => call('respondAgendaEvent', token, id, response, note),
  proposeAgendaTime: (token, id, start, end, note) => call('proposeAgendaTime', token, id, start, end, note),
  getFlowHome: (token, orgId) => call('getFlowHome', token, orgId),
  getFlow: (token, id) => call('getFlow', token, id),
  saveFlow: (token, orgId, input) => call('saveFlow', token, orgId, input),
  deleteFlow: (token, id) => call('deleteFlow', token, id),
  setFlowStatus: (token, id, status) => call('setFlowStatus', token, id, status),
  sendFlowTest: (token, id, to) => call('sendFlowTest', token, id, to),
  listFlowLeads: (token, id, state) => call('listFlowLeads', token, id, state),
  getFlowSources: (token, orgId) => call('getFlowSources', token, orgId),
  addFlowLeads: (token, id, audience) => call('addFlowLeads', token, id, audience),
  removeFlowLead: (token, id) => call('removeFlowLead', token, id),
  saveFlowChannel: (token, orgId, input) => call('saveFlowChannel', token, orgId, input),
  checkFlowChannel: (token, id) => call('checkFlowChannel', token, id),
  deleteFlowChannel: (token, id) => call('deleteFlowChannel', token, id),
  listFlowBlocks: (token, orgId) => call('listFlowBlocks', token, orgId),
  removeFlowBlock: (token, orgId, id) => call('removeFlowBlock', token, orgId, id),
  getFlowActivity: (token, orgId, ref) => call('getFlowActivity', token, orgId, ref),
  getMyProfile: (token) => call('getMyProfile', token),
  saveMyProfile: (token, input) => call('saveMyProfile', token, input),
  setMyPronunciation: (token, audio) => call('setMyPronunciation', token, audio),
  getUserProfile: (token, orgId, email) => call('getUserProfile', token, orgId, email),
  getPronunciation: (token, orgId, email) => call('getPronunciation', token, orgId, email),
  getOrgAvatars: (token, orgId) => call('getOrgAvatars', token, orgId),
  getHr: (token, orgId, year) => call('getHr', token, orgId, year),
  getPerformance: (token, orgId) => call('getPerformance', token, orgId),
  savePerfCycle: (token, orgId, input) => call('savePerfCycle', token, orgId, input),
  setPerfCycleStatus: (token, cycleId, status) => call('setPerfCycleStatus', token, cycleId, status),
  deletePerfCycle: (token, cycleId) => call('deletePerfCycle', token, cycleId),
  getPerfCycle: (token, cycleId) => call('getPerfCycle', token, cycleId),
  getPerfReview: (token, reviewId) => call('getPerfReview', token, reviewId),
  savePerfGoals: (token, reviewId, goals) => call('savePerfGoals', token, reviewId, goals),
  savePerfEvaluation: (token, reviewId, as, evaluation, submit) => call('savePerfEvaluation', token, reviewId, as, evaluation, submit),
  getPerfPerson: (token, personId) => call('getPerfPerson', token, personId),
  givePerfFeedback: (token, orgId, input) => call('givePerfFeedback', token, orgId, input),
  deletePerfFeedback: (token, feedbackId) => call('deletePerfFeedback', token, feedbackId),
  requestPerfFeedback: (token, orgId, asked, question) => call('requestPerfFeedback', token, orgId, asked, question),
  dismissPerfRequest: (token, requestId) => call('dismissPerfRequest', token, requestId),
  saveHrPerson: (token, orgId, input) => call('saveHrPerson', token, orgId, input),
  getHrPerson: (token, personId) => call('getHrPerson', token, personId),
  saveHrSelf: (token, personId, input) => call('saveHrSelf', token, personId, input),
  saveHrCatalogItem: (token, orgId, input) => call('saveHrCatalogItem', token, orgId, input),
  deleteHrCatalogItem: (token, itemId) => call('deleteHrCatalogItem', token, itemId),
  deleteHrPerson: (token, personId) => call('deleteHrPerson', token, personId),
  requestHrAbsence: (token, orgId, input) => call('requestHrAbsence', token, orgId, input),
  decideHrAbsence: (token, absenceId, approve, note) => call('decideHrAbsence', token, absenceId, approve, note),
  cancelHrAbsence: (token, absenceId) => call('cancelHrAbsence', token, absenceId),
  joinChatCall: (token, id, video) => call('joinChatCall', token, id, video),
  listChatCalls: (token, orgId) => call('listChatCalls', token, orgId),
  declineChatCall: (token, id) => call('declineChatCall', token, id),
  endChatCall: (token, id) => call('endChatCall', token, id),
  getFeed: (token, orgId, before) => call('getFeed', token, orgId, before),
  startFeedUpload: (token, orgId, request) => call('startFeedUpload', token, orgId, request),
  createFeedPost: (token, orgId, input) => call('createFeedPost', token, orgId, input),
  updateFeedPost: (token, postId, text, mentions, all) => call('updateFeedPost', token, postId, text, mentions, all),
  deleteFeedPost: (token, postId) => call('deleteFeedPost', token, postId),
  reactFeedPost: (token, postId, emoji) => call('reactFeedPost', token, postId, emoji),
  pinFeedPost: (token, postId, pinned) => call('pinFeedPost', token, postId, pinned),
  getFeedComments: (token, postId) => call('getFeedComments', token, postId),
  addFeedComment: (token, postId, text, mentions, parentId) => call('addFeedComment', token, postId, text, mentions, parentId),
  likeFeedComment: (token, commentId) => call('likeFeedComment', token, commentId),
  deleteFeedComment: (token, commentId) => call('deleteFeedComment', token, commentId),
  getFeedMediaUrl: (token, postId, index) => call('getFeedMediaUrl', token, postId, index),
  setChatPresence: (token, orgId, state) => call('setChatPresence', token, orgId, state),
  setChatStatus: (token, orgId, dnd, text) => call('setChatStatus', token, orgId, dnd, text),
  savePushSubscription: (token, sub) => call('savePushSubscription', token, sub),
  removePushSubscription: (token, endpoint) => call('removePushSubscription', token, endpoint),
  listMeetings: (token, orgId) => call('listMeetings', token, orgId),
  createMeeting: (token, orgId, input) => call('createMeeting', token, orgId, input),
  updateMeeting: (token, id, patch) => call('updateMeeting', token, id, patch),
  setMeetingGuests: (token, id, enabled) => call('setMeetingGuests', token, id, enabled),
  deleteMeeting: (token, id) => call('deleteMeeting', token, id),
  joinMeeting: (token, id) => call('joinMeeting', token, id),
  admitMeetingGuest: (token, id, key, accept) => call('admitMeetingGuest', token, id, key, accept),
  removeMeetingParticipant: (token, id, identity) => call('removeMeetingParticipant', token, id, identity),
  endMeeting: (token, id) => call('endMeeting', token, id),
  resolveMeetingCode: (token, code) => call('resolveMeetingCode', token, code),
  getMeetingInvite: (code) => call('getMeetingInvite', code),
  joinMeetingAsGuest: (code, name) => call('joinMeetingAsGuest', code, name),
  getGuestMeetingToken: (token) => call('getGuestMeetingToken', token),
  leaveMeetingQueue: (token) => call('leaveMeetingQueue', token),
};

/** Token de formulário público num link antigo (?formulario=<token>); os novos já abrem em #/formulario/<token>. */
export function readPublicFormBoot(): string | null {
  return new URLSearchParams(window.location.search).get('formulario');
}

/** Mensagem legível de um erro vindo do servidor. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Algo deu errado. Tente novamente.';
}
