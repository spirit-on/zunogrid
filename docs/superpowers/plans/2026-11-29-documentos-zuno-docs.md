# Documentos — fase 1: Zuno Docs com edição simultânea — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** app Documentos com árvore de páginas (Organização/Privado) e editor por blocos com edição simultânea por Yjs
sobre a Function `api` + Firestore.

**Architecture:** o servidor guarda a árvore (`docs_itens`), o estado Yjs compactado (`docs_conteudo`) e as
atualizações soltas numeradas (`docs_atualizacoes`); avisa as telas pelo `live/docs.<item>` (versão = último `seq`,
mais os cursores). O front usa BlockNote com um provedor Yjs próprio (`DocSyncProvider`) que envia/recebe pela `api`.

**Tech Stack:** BlockNote 0.57 (`@blocknote/core|react|mantine`, versão exata), `yjs` 13.6, `y-protocols` 1.0
(awareness no front), Mantine 9, Firebase Functions/Firestore.

**Spec:** `docs/superpowers/specs/2026-11-29-documentos-zuno-docs-design.md`

## Global Constraints

- Regras do CLAUDE.md: Admin SDK só em `platform/`, banco só em `db/`, arquivos só em `storage/`, tudo com `await`;
  front fala só por `apps/web/src/api`; mobile first (360px, campos ≥ 16px, toque ≥ 44px, sem rolagem horizontal);
  UI quadrada, largura total, rodapé `AppFooter`.
- App id `documentos`, nome "Documentos", descrição "Documentos do time no estilo Notion, com edição simultânea.",
  `status: 'ready'`.
- Limites (`DOCS_LIMITS` no shared): `title: 120`, `update: 350_000` (base64 ≈ 256 KB), `state: 900_000` (base64),
  `compactAfter: 100`, `cursor: 2_000` (JSON), `items: 2_000` por org.
- Mensagem de página grande: "Esta página ficou grande demais. Divida o conteúdo em subpáginas."
- Travas: árvore `docs.arvore.<orgId>`; conteúdo `docs.<itemId>`. Canal ao vivo: `live/docs.<itemId>`.
- Privado = só quem criou (nem Administrador do app nem OWNER global). Leitor não cria nem edita.
- Envio do front agrupado a cada ~400 ms, uma chamada por vez; cursor no máximo 1×/s; presença some após 25 s.

## Review Focus

1. Página privada de outro nunca aparece: nem em `listDocItems`, nem em `openDocPage`/`pull`, nem por anexo, nem
   listando `live/` (regra vira `allow get`). Teste: Task 2 e Task 3.
2. Duas pessoas enviando ao mesmo tempo não perdem atualização nem repetem `seq`; quem ficou para trás da
   compactação recebe o estado inteiro. Teste: Task 3 (`Promise.all` de envios; pull com `since` antigo).
3. Mover para dentro de um descendente, ou levar ao Privado subárvore com página de outro, é recusado. Teste: Task 2.
4. Atualização malformada ou grande demais é recusada sem gravar; compactação que falha não grava estado. Teste: Task 3.
5. Desinstalar/limpar apaga itens, conteúdo, atualizações, anexos, arquivos e `live/docs.*` só daquela org. Teste: Task 4.

---

### Task 1: Contrato, catálogo e tabelas

**Files:**
- Create: `packages/shared/src/docs.ts` (exportado em `packages/shared/src/index.ts`), `apps/server/src/db/docs.ts`
- Modify: `packages/shared/src/index.ts` (`ServerApi`, catálogo `documentos`), `packages/shared/src/attachments.ts`
  (`AttachmentOwner` + `'documentos'`), `apps/server/src/db/index.ts`, `apps/server/src/db/purge.ts` (declarar as
  coleções novas, se a lista for fechada), `apps/server/package.json` (`yjs` exato), `apps/web/package.json`
  (`@blocknote/core`, `@blocknote/react`, `@blocknote/mantine` 0.57.0 exatos, `yjs`, `y-protocols`)

**Interfaces (Produces):**

```ts
// packages/shared/src/docs.ts
export type DocItemType = 'DOC';
export interface DocItem {
  id: string; organizationId: string; type: DocItemType;
  parentId: string | null; order: string; title: string; icon: string; private: boolean;
  createdBy: string; createdByName: string; updatedAt: string; updatedByName: string;
  canEdit: boolean; canDelete: boolean;
}
export interface DocItemInput { parentId: string | null; private: boolean; title?: string; icon?: string }
export interface DocItemPatch { title?: string; icon?: string }
export interface DocUpdate { seq: number; data: string }        // atualização Yjs em base64
export interface DocSync { seq: number; state: string | null; updates: DocUpdate[] } // state != null: aplique o estado inteiro
export interface DocOpen { item: DocItem; sync: DocSync }
export interface DocCursor { key: string; name: string; cursor: string } // cursor: JSON opaco do front
export const DOCS_LIMITS = { title: 120, update: 350_000, state: 900_000, compactAfter: 100, cursor: 2_000, items: 2_000 } as const;
```

`ServerApi` (todas com `token` primeiro): `listDocItems(orgId): DocItem[]`, `createDocItem(orgId, input:
DocItemInput): DocItem`, `updateDocItem(itemId, patch: DocItemPatch): DocItem`, `moveDocItem(itemId, parentId:
string | null, beforeId: string | null, private: boolean): DocItem[]` (devolve a árvore),
`deleteDocItem(itemId): string[]` (ids apagados), `openDocPage(itemId): DocOpen`, `pushDocUpdate(itemId, data:
string, since: number): DocSync`, `pullDocUpdates(itemId, since: number): DocSync`, `setDocCursor(itemId, cursor:
string | null): void`.

Tabelas (`db/docs.ts`, `orgRepository`): `docItems` = `docs_itens` [`tipo`, `pai_id`, `ordem`, `titulo`, `icone`,
`privado`, `criado_por`, `criado_em`, `editado_por`, `editado_em`]; `docContents` = `docs_conteudo` (id = id do item)
[`estado`, `seq`, `ultimo`]; `docUpdates` = `docs_atualizacoes` (id `<item>_<seq com 9 dígitos>`) [`item_id`,
`seq`, `dados`, `autor`, `criado_em`].

- [ ] **Step 1:** adicionar os tipos, `DOCS_LIMITS`, as assinaturas em `ServerApi`, o catálogo e o dono de anexo.
- [ ] **Step 2:** `pnpm install` com as versões exatas; `db/docs.ts` + export.
- [ ] **Step 3:** `pnpm typecheck` — Expected: falha só em `handlers` (server) e `api`/`mock` (web) faltando os
  métodos novos. Isso guia as Tasks 2, 3 e 5; não commitar quebrado: seguir para a Task 2 e commitar 1+2 juntos.

### Task 2: Árvore e acesso (servidor)

**Files:**
- Create: `apps/server/src/docs/service.ts` (árvore + `requireDocItem`), `apps/server/src/api/docs.ts`,
  `apps/server/test/docs.test.mjs`
- Modify: `apps/server/src/index.ts` (`handlers`), `apps/server/src/attachments/service.ts` (`OWNERS.documentos`),
  `apps/server/test/helpers.mjs` (`READY_APPS` + `documentos`)

**Interfaces (Produces):** `requireDocItem(session, itemId): Promise<{ row: DocItemRow; who: Access }>` (não achou,
não é da org, ou privado de outro → `PublicError('Página não encontrada.')`); `canEditItem(row, who)`,
`canDeleteItem(row, who)`; `docsLock(orgId) = \`docs.arvore.${orgId}\``.

Regras: listar = itens da org com `privado` vazio + os do próprio; criar/mover/editar exige `EDITOR` (privado: só
quem criou); excluir: quem criou (≥ Editor) ou `ADMIN`, nunca privado alheio; `parentId` precisa existir, ser da org
e da mesma seção (a subpágina herda `privado` do pai); levar ao Privado exige ter criado toda a subárvore; trazer
do Privado, ter criado a raiz; mover para si mesmo/descendente → "Não dá para mover a página para dentro dela
mesma."; `order` gerado para cair antes de `beforeId` (ou no fim). Título aparado, uma linha, até `title`; vazio =
"Sem título" só na exibição (grava vazio). Ícone: até 16 caracteres. Até `items` itens por org. Excluir apaga a
subárvore, os anexos (`dono=documentos`) e arquivos de cada página, conteúdo, atualizações e `live/docs.<id>`.

- [ ] **Step 1: testes que falham** em `docs.test.mjs` (setup com OWNER, Admin do app, Editor, Leitor via
  `role: 'VIEWER'`, outro Editor, alguém de fora; org com `withApps`):
  - `cria e lista páginas da org e subpáginas` (ordem entre irmãos respeita `beforeId`).
  - `privada só aparece para quem criou` — outra pessoa, Admin do app e OWNER: ausente em `listDocItems`;
    `openDocPage`/`updateDocItem`/`deleteDocItem` → "Página não encontrada."; `uploadAttachment` com
    `owner: 'documentos'` na página privada alheia → recusa.
  - `leitor vê e não mexe` — lista as da org; `createDocItem`/`updateDocItem`/`moveDocItem` recusam.
  - `mover para descendente é recusado` e `levar ao Privado com página de outro é recusado`; mover a raiz ao Privado
    leva as subpáginas (todas `private: true`).
  - `excluir leva subpáginas, conteúdo e anexos` — retorna os ids; anexo some (`downloadAttachment` recusa).
  - `editor exclui o que criou; admin do app exclui de outros; editor não exclui de outro`.
  - `app não instalado recusa`.
- [ ] **Step 2:** `pnpm --filter @smarthub/server test` — Expected: os novos falham (funções inexistentes).
- [ ] **Step 3:** implementar `docs/service.ts`, `api/docs.ts` (validação com `requireString`/`requireObject`,
  ids até 100), `OWNERS.documentos` (`canDeleteAny` = `ADMIN`), `handlers`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` (typecheck do web ainda acusa api/mock — aceito até a Task 5).
  Expected: server verde.
- [ ] **Step 5:** commit "Documentos: árvore de páginas com Organização e Privado".

### Task 3: Sincronização Yjs (servidor) e regra do `live/`

**Files:**
- Create: `apps/server/src/docs/sync.ts`, `apps/server/test/docs-sync.test.mjs`
- Modify: `apps/server/src/api/docs.ts`, `apps/server/src/index.ts`, `firebase/firestore.rules`

**Interfaces (Consumes):** `requireDocItem`, `canEditItem` (Task 2). **Produces:** `openDocPage`, `pushDocUpdate`,
`pullDocUpdates`, `setDocCursor` conforme Task 1; documento `live/docs.<id>` = `{ org, versao: String(ultimo),
cursores: { [chave]: { n, c, t } } }` (`chave` = e-mail em base64url, `c` = cursor JSON).

Comportamento:
- `openDocPage`: `{ item, sync }` com `state` = `estado` (ou null se vazio), `seq` = `ultimo`, `updates` = soltas.
- `pushDocUpdate`: exige editar; `data` base64 até `update`; `Y.decodeUpdate` não pode lançar (senão "Edição
  inválida."); sob `docs.<id>`: `ultimo + 1`, grava atualização, `ultimo`, troca a versão; se as soltas passarem de
  `compactAfter`, junta (`Y.mergeUpdates([estado, ...soltas])`), e se o resultado passar de `state` recusa a
  atualização nova (não grava nada; mensagem de página grande) — se o merge lançar, loga e não compacta. Devolve
  `pull(since)`.
- `pullDocUpdates(since)`: se `since < seq` compactado → `{ state, seq: ultimo, updates: soltas }`; senão só as
  soltas com `seq > since`.
- `setDocCursor`: Leitor pode (só vê-lo); `cursor` até `cursor` caracteres ou null (apaga); mescla em `cursores`,
  apaga marcas com mais de 25 s, sem regravar a própria se mudou nada há menos de 1 s.
- Regra: `match /live/{key}` passa de `allow read` para `allow get` (conferir com `grep -rn "collection(.*live"`
  em `apps/web/src` que ninguém lista).

- [ ] **Step 1: testes que falham** (`docs-sync.test.mjs`, com `import * as Y from 'yjs'` para gerar atualizações
  reais de dois `Y.Doc`):
  - `duas pessoas editam e as duas versões convergem` — A e B empurram em paralelo (`Promise.all`); `seq` 1 e 2
    sem repetir; `pull(0)` aplicado num `Y.Doc` novo tem os dois textos.
  - `compacta depois de 100 e quem ficou para trás recebe o estado` — 101 envios; `docs_atualizacoes` da página
    tem ≤ 1; `pull(0)` traz `state` não nulo e o texto completo.
  - `leitor recebe mas não envia`; `privada alheia: open/pull/push → Página não encontrada.`
  - `atualização malformada e grande demais são recusadas` — base64 de lixo → "Edição inválida."; `update` acima do
    limite → recusa; nada gravado (`pull(0).updates.length` igual ao antes).
  - `página grande demais recusa a edição` — com `DOCS_LIMITS.state` atingido (gerar texto grande) → mensagem.
  - `cursor aparece no canal e some depois de 25 s` (`env.state.clockOffset`), e a versão do canal = último `seq`.
- [ ] **Step 2:** rodar — Expected: falham.
- [ ] **Step 3:** implementar `docs/sync.ts`, expor em `api/docs.ts`, regra do Firestore.
- [ ] **Step 4:** `pnpm --filter @smarthub/server test` — Expected: verde.
- [ ] **Step 5:** commit "Documentos: edição simultânea por Yjs (envio, recebimento, compactação, cursores)".

### Task 4: Limpeza ao desinstalar

**Files:** Modify `apps/server/src/orgs/purge.ts`, `packages/shared/src/index.ts` (`APP_DATA_SUMMARY.documentos`
= "todas as páginas, inclusive as privadas, e as imagens delas"), `apps/server/test/purge.test.mjs`.

`PURGE.documentos = [attachmentRows('documentos'), plain('docs_atualizacoes'), plain('docs_conteudo'),
parent('docs_itens', async (_org, item) => removeLiveDocs([\`docs.${item.docId}\`])), attachmentFiles('documentos')]`.

- [ ] **Step 1:** no teste de limpeza existente, criar em cada org páginas (uma privada), conteúdo, cursor e imagem;
  conferir que após o prazo tudo de `documentos` da org A some (inclusive `live/docs.*` e arquivos) e a org B fica.
- [ ] **Step 2:** rodar — Expected: falha (passos não declarados).
- [ ] **Step 3:** declarar os passos e o resumo.
- [ ] **Step 4:** `pnpm test` — Expected: verde.
- [ ] **Step 5:** commit "Documentos: limpeza ao desinstalar".

### Task 5: Front — api e mock

**Files:**
- Modify: `apps/web/src/api/index.ts` (métodos + `watchDocChannel`), `apps/web/src/api/mock.ts`
- Create: `apps/web/src/api/mock-docs.ts`

**Interfaces (Produces):** `watchDocChannel(itemId, onData: (d: { version: string; cursors: DocCursor[] }) =>
void, onError: () => void): () => void` (lê `live/docs.<id>` por `watchLive`; no mock, pelo canal do mock).

Mock: itens e atualizações guardados em `localStorage` (`smarthub.mock.docs`), avisos entre abas por
`BroadcastChannel('smarthub-mock-docs')`, mesmas regras de privado/Leitor; sem compactação (devolve tudo).

- [ ] **Step 1:** implementar; `pnpm typecheck` — Expected: verde em todos os workspaces.
- [ ] **Step 2:** commit "Documentos: api e mock do front".

### Task 6: Front — layout e árvore

**Files:**
- Create: `apps/web/src/apps/docs/DocsLayout.tsx`, `DocsTree.tsx`, `DocsHomePage.tsx`, `docs.module.css`,
  `useDocTree.ts`
- Modify: `apps/web/src/router.tsx` (`o/:orgKey/documentos` com filhos index e `:itemId`, antes de `:appId`,
  `<AppGate app="documentos">`)

Layout: no celular a árvore fica num `Drawer` aberto por botão "Páginas" no topo; a partir de `sm`, coluna fixa à
esquerda (largura ~280px) e a página à direita. Seções "Organização" e "Privado" com "+" (só ≥ Editor; Privado
vazio mostra "Você não tem páginas privadas."), busca por título no topo, setas de expandir (estado em
`smarthub.docs.expanded.<org>`), menu ⋮ por item: Nova subpágina, Mover para… (modal com a árvore), Excluir
(confirmação com nº de subpáginas). Arrastar no desktop (≥ 62em) para reordenar/aninhar; toque usa só o menu.
`DocsHomePage`: atalho para a primeira página, ou estado vazio com "Criar a primeira página".

- [ ] **Step 1:** implementar; `pnpm typecheck && pnpm --filter @smarthub/web build` — Expected: verde.
- [ ] **Step 2:** no `pnpm dev`, conferir em 320/360/768 px e desktop: sem rolagem horizontal, toque ≥ 44px; árvore
  cria, renomeia (pela página), move e exclui.
- [ ] **Step 3:** commit "Documentos: árvore de páginas no front".

### Task 7: Front — editor com edição simultânea

**Files:**
- Create: `apps/web/src/apps/docs/DocPage.tsx`, `ZunoEditor.tsx`, `docSync.ts`, `tocBlock.tsx`, `IconPicker.tsx`

**Interfaces:** `class DocSyncProvider { constructor(itemId: string, token: string, me: { name: string }); doc:
Y.Doc; awareness: Awareness; readonly pending: boolean; start(): Promise<DocItem>; destroy(): void }` — aplica
`openDocPage`; escuta `doc.on('update')` vindo do editor (origem ≠ provedor) e junta em `Y.mergeUpdates` a cada
400 ms, uma `pushDocUpdate` por vez, com novas tentativas (1 s, 2 s, 5 s…) e aviso "Sem conexão — suas edições
serão enviadas quando a rede voltar"; aplica `DocSync` recebido com origem = provedor (estado inteiro também); escuta
`watchDocChannel`: versão > `seq` conhecido → `pullDocUpdates`; cursores → estados remotos do `awareness` (cor pela
chave, nome do servidor); o próprio cursor vai por `setDocCursor` no máximo 1×/s; reserva de pull a cada 12 s com a
aba visível; `beforeunload` avisa com `pending`.

Página: topo com ícone (emoji, `IconPicker` com ~60 emojis em grade, sem desenhar ícone) e título grande (campo sem
borda, salva com ~1 s de espera por `updateDocItem`), pessoas na página (avatares pelos cursores), e o editor
BlockNote (`@blocknote/mantine`, tema claro/escuro seguindo o Mantine, `collaboration: { provider, fragment:
doc.getXmlFragment('blocks'), user: { name, color } }`, `editable` = `item.canEdit`). Imagens: `uploadFile` →
`uploadAttachment({ owner: 'documentos', recordId: itemId, ... })` → `zuno-file:<attachmentId>`;
`resolveFileUrl` → `downloadAttachment` → `blob:` (cache por id na tela). Só imagens no seletor do bloco de imagem.
Bloco **Sumário** (`tocBlock.tsx`, item "Sumário" no menu `/`): lista os títulos do documento, recuados por nível;
clicar rola até o título.

- [ ] **Step 1:** implementar; `pnpm typecheck && pnpm --filter @smarthub/web build` — Expected: verde, e o editor
  num pedaço carregado sob demanda (conferir no relatório do build que o pacote inicial não cresceu de forma notável).
- [ ] **Step 2:** no `pnpm dev`, duas abas na mesma página: texto e cursor de uma aparecem na outra; Leitor (e-mail
  com `leitor`) vê sem editar; imagem envia e aparece; Sumário lista os títulos. Conferir 360px e desktop.
- [ ] **Step 3:** commit "Documentos: editor por blocos com edição simultânea".

### Task 8: Textos e documentação

**Files:** `apps/web/src/components/legal/texts.tsx` (conteúdo dos documentos e imagens guardados no Firebase,
junto dos dados dos apps; `LEGAL_UPDATED_AT`), `CLAUDE.md` (parágrafo "App Documentos" na lista de apps: coleções,
sincronização, travas, privado, limites, mock; nota de que `live/` é `allow get`).

- [ ] **Step 1:** escrever; `pnpm typecheck && pnpm test && pnpm build` — Expected: tudo verde.
- [ ] **Step 2:** commit "Docs: app Documentos (Zuno Docs)".
