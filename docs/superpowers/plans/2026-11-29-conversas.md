# Conversas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Conversas (canais, diretas, mídias até 100 MB, presença, push e e-mail) no Zunogrid.

**Architecture:** Mesma arquitetura dos apps ao vivo: dados no Firestore só pelo servidor (`api` callable), canais
leves `live/chat.*` escutados pela tela, mídias por links assinados do Storage, push Web Push (VAPID) enviado pela
Function, Function agendada `chatTasks` para e-mails e limpeza.

**Tech Stack:** TypeScript, Firebase Functions v2, Firestore, Cloud Storage (signed URLs v4), `web-push` 3.6.7
(exato, empacotado pelo esbuild), React + Mantine, Service Worker.

**Spec:** `docs/superpowers/specs/2026-11-29-conversas-design.md`

## Global Constraints

- Regras do CLAUDE.md: Admin SDK só em `platform/`; banco só em `db/`; arquivos só em `storage/`; todo acesso com `await`.
- Mobile first: 360px primeiro, campos ≥ 16px, alvos ≥ 44px, nada só por hover, `100dvh`.
- `CHAT_LIMITS = { text: 4000, attachments: 10, file: 100 * 1024 * 1024, name: 60, description: 300, directMax: 8, pinned: 50, statusText: 80, page: 50 }`.
- Presença: regravar só ao mudar o estado ou a cada 4 min; online = marca < 5 min.
- Link de envio 15 min; link de leitura 6 h; e-mail depois de 15 min sem ler, no máximo 1/h por pessoa.
- Leitor manda mensagens; Editor cria canal; quem criou o canal ou Administrador do app gerencia.
- Textos da interface em português; Mantine, `@tabler/icons-react`, cantos `xs`/`sm`.

## Review Focus

- Pessoa fora de um canal privado/direta tentando ler (`pullChat`, `getChatMediaUrl`, canal ao vivo) → "não encontrada".
- Envio de mídia com id de envio de outra pessoa/conversa, já usado ou vencido → recusado.
- Arquivo enviado maior que o declarado/limite → recusado e apagado.
- Duas mensagens simultâneas na mesma conversa → seqs distintos e ordenados (trava `chat.<conversa>`).
- Direta repetida entre as mesmas pessoas → reaproveita a existente (chave ordenada).

---

### Task 1: Base — catálogo, tipos, plataforma (arquivos assinados, push), tabelas, limpeza

**Files:**
- Create: `packages/shared/src/chat.ts`; `apps/server/src/db/chat.ts`
- Modify: `packages/shared/src/index.ts` (APP_IDS + APPS `conversas` ready + `APP_DATA_SUMMARY` + ServerApi), `packages/shared/src/attachments.ts` não muda (mídias do chat não usam `anexos`)
- Modify: `apps/server/src/platform/types.ts`, `firebase.ts`, `memory.ts`; `apps/server/src/storage/files.ts`; `apps/server/src/db/index.ts`; `apps/server/src/orgs/purge.ts`; `apps/server/package.json` (`web-push` 3.6.7)
- Test: `apps/server/test/purge.test.mjs`, `auth.test.mjs` (coleções declaradas)

**Interfaces:**
- Produces: `FileStore.signUpload(path, contentType, ttlMs): Promise<string>`, `FileStore.signRead(path, ttlMs, downloadName: string | null): Promise<string>`, `FileStore.stat(path): Promise<{size:number; contentType:string} | null>`; `Platform.push: { send(sub: PushTarget, payload: string, vapid: VapidKeys): Promise<'ok'|'gone'>; generateKeys(): VapidKeys }`; memória: `pushes` (saída) e `signed` URLs `mem://put/<path>` / `mem://get/<path>`.
- Produces (shared): tipos `ChatConversation`, `ChatMessage`, `ChatAttachment`, `ChatAttachmentKind`, `ChatSync`, `ChatInbox`, `ChatPresence`, `ChatUploadTicket`, `ChatSendInput`, `CHAT_LIMITS`, `chatKindOf(mime)`.

- [ ] Steps: declarar tabelas (`chat_conversas`, `chat_membros`, `chat_mensagens`, `chat_envios`, `chat_push`, `chat_avisos`, `chat_status`); `PURGE.conversas`; testes de coleções declaradas e purge RED→GREEN; typecheck; commit.

### Task 2: Servidor — conversas, membros, canais ao vivo, regras

**Files:** Create `apps/server/src/chat/service.ts`, `apps/server/src/api/chat.ts`; modify `index.ts`, `firebase/firestore.rules`. Test `apps/server/test/chat.test.mjs`.

**Interfaces:**
- Produces: `listChat(org) → ChatInbox` (conversas em que estou + canais públicos onde não estou + membros da org + presença + minha chave ao vivo), `createChatChannel(org, {name, description, private, members})`, `openDirectChat(org, emails[])`, `updateChatChannel(id, {name?, description?})`, `joinChatChannel(id)`, `leaveChatChannel(id)`, `addChatMembers(id, emails[])`, `removeChatMember(id, email)`, `archiveChatChannel(id)`, `setChatNotify(id, 'TUDO'|'MENCOES'|'NADA')`.
- Live: `live/chat.<id>` `{org, seq, total, publico | membros}`; `live/chatu.<org>.<chave>` `{org, dono, versao}`.

- [ ] Tests (RED primeiro): canal público visível a todos e privado só aos membros; Leitor não cria canal mas abre direta; direta repetida reaproveita; nome duplicado recusado; fora da conversa = "Conversa não encontrada."; canal ao vivo com `membros`/`publico`; entrar/sair muda `chatu` dos afetados.

### Task 3: Servidor — mensagens, mídias, leitura

**Files:** Create `apps/server/src/chat/messages.ts`, `apps/server/src/chat/media.ts`; modify `api/chat.ts`. Test `apps/server/test/chat-messages.test.mjs`.

**Interfaces:**
- Produces: `sendChatMessage(id, {text, replyTo, attachments: uploadId[], meta}) → ChatSync`, `pullChat(id, since) → ChatSync` (since −1 = últimas 2 páginas), `loadChatHistory(id, beforePage) → ChatMessage[]`, `editChatMessage(id, seq, text)`, `deleteChatMessage(id, seq)`, `reactChatMessage(id, seq, emoji)`, `pinChatMessage(id, seq, pinned)`, `markChatRead(id, seq)`, `startChatUpload(id, {name, mimeType, size}) → ChatUploadTicket`, `getChatMediaUrl(id, seq, index) → string`.

- [ ] Tests: seqs em sequência e `ATUALIZA` com estado completo; editar/apagar só o autor (Admin apaga em canal); reação alterna; menções só de membros; envio de mídia: id de outro/vencido/usado recusado, arquivo maior que o limite recusado e apagado, sem arquivo recusado; link de leitura só para membro, com download forçado para `file`; não lidas = total − lida_total.

### Task 4: Servidor — presença, push, e-mail, Function agendada

**Files:** Create `apps/server/src/chat/presence.ts`, `apps/server/src/chat/notify.ts`; modify `functions.ts`, `index.ts` (export `runChatTasks`). Test `apps/server/test/chat-notify.test.mjs`.

**Interfaces:** `setChatPresence(org, 'online'|'away'|'offline')`, `setChatStatus(org, {dnd, text})`, `getPushKey() → string`, `savePushSubscription(sub)`, `removePushSubscription(endpoint)`, `runChatTasks({now})`.

- [ ] Tests: presença não regrava antes de 4 min sem mudança; push vai para direta e menção, não para o autor, não para "não perturbe", não para quem leu há < 90 s; inscrição `gone` apagada; sem push → aviso pendente → e-mail depois de 15 min se ainda não lida, não se lida, 1/h; envios vencidos apagados.

### Task 5: Front — api, mock, app instalável

**Files:** modify `apps/web/src/api/index.ts` (métodos + `watchChatChannel`, `watchChatInbox`, `watchChatPresence`), `apps/web/src/api/mock.ts` + create `mock-chat.ts`; create `apps/web/public/manifest.webmanifest`, `apps/web/public/sw.js`, ícones; `apps/web/index.html` (manifest), `firebase.json` (sw sem cache); create `apps/web/src/lib/push.ts`.

### Task 6: Front — telas

**Files:** create `apps/web/src/apps/chat/` (`ChatLayout.tsx`, `ChatList.tsx`, `ChatRoom.tsx`, `MessageItem.tsx`, `Composer.tsx`, `MembersPanel.tsx`, `NewChannelModal.tsx`, `NewDirectModal.tsx`, `useChat.ts` (inbox, canais ao vivo, presença), `useRoom.ts`, `format.tsx`, `media.tsx`, `voice.ts`, `chat.module.css`); modify `router.tsx`, `AppIcon.tsx`, lançador (badge).

- [ ] Verificar no navegador (mock, duas abas): mandar, reagir, editar, citar, anexar foto/áudio, gravar voz, presença; 320/360/768px.

### Task 7: Documentação e textos legais

CLAUDE.md (parágrafo do app, `live/chat*`, `chatTasks`), `components/legal/texts.tsx` (mensagens, mídias e push; `LEGAL_UPDATED_AT`), regras do Firestore conferidas no deploy.
