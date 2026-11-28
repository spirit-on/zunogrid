# Usuários por organização e papéis por app — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O admin da org adiciona gente só pelo e-mail, e cada membro tem papel padrão (Admin/Editor/Leitor) com exceções por app, conferido pelo servidor em toda ação.

**Architecture:** O papel mora no vínculo `membros_organizacao` (`papel` + JSON `apps`), que `requireOrgAccess` já lê. `OrgAccess` ganha `appRoles`; `requireOrgApp` devolve `appRole`; cada serviço de app troca `canManage` por conferências de papel do app. O front recebe `Organization.appRoles` e esconde botões; as flags por registro (`canDelete`, `canFacilitate`…) já vêm do servidor.

**Tech Stack:** TypeScript, Cloud Functions (plataforma em memória nos testes, `node:test`), React + Mantine.

**Spec:** `docs/superpowers/specs/2026-11-28-usuarios-org-papeis-design.md`

## Global Constraints

- Papéis no código: `AppRole = 'ADMIN' | 'EDITOR' | 'VIEWER'`; `OrgRole = 'ADMIN' | 'EDITOR' | 'VIEWER'` (papel padrão). No banco: `ADMIN`, `EDITOR`, `LEITOR`; `papel` vazio (vínculo antigo) = `EDITOR`.
- `membros_organizacao.apps`: JSON `{ "<appId>": "ADMIN"|"EDITOR"|"LEITOR" }`, só exceções; ids desconhecidos ignorados na leitura, recusados na gravação.
- Admin da org → `ADMIN` em todos os apps (exceções ignoradas). OWNER/ADMIN global → `ADMIN` em tudo, mesmo com vínculo de Leitor.
- `canManage` = gerencia a org (membros, loja, editar a org). **Nenhum serviço de app usa `canManage` ao final.**
- Recusa padrão: `Você não tem permissão para fazer isso.`; mensagens que citavam "quem gerencia a organização" passam a "administradores deste app".
- Direitos de "quem criou" exigem pelo menos `EDITOR`. Leitor só grava ao participar ao vivo (Retro: cartões/votos/agrupar/ações/marcar feita; Poker: votar; Quiz: jogar).
- Cadastro novo pela org: no máximo **20 por dia por org** (`_temporarios`, chave `novos-usuarios:<orgId>`, 86400 s).
- O parser de entrada aceita `role: 'MEMBER'` como `EDITOR` (front antigo em cache durante o deploy e testes existentes).
- Mobile first (CLAUDE.md): 360px primeiro, campos `md`, alvos ≥ 44px, nada só em hover.
- Toda mudança de autorização tem teste em `apps/server/test/`.

## Review Focus

- Global com vínculo de Leitor numa org: precisa sair `ADMIN` em todos os apps (teste na Task 1).
- Exceção gravada para app desinstalado e reinstalado: volta igual (teste na Task 1).
- Admin de org A tentando editar vínculo/convidar para org B: "Organização não encontrada." (teste na Task 2).
- Rebaixar o último Admin da org a si mesmo ou removê-lo: recusado; global continua podendo (teste na Task 2).
- Ao vivo: Leitor participa mas `startQuizGame`/`createRetro`/`createPokerRoom`/`setLiveShare` recusam (testes nas Tasks 6 e 7).

---

### Task 1: Papel efetivo (shared + access + dados)

**Files:**
- Modify: `packages/shared/src/index.ts` (tipos), `apps/server/src/db/organizations.ts` (coluna `apps`), `apps/server/src/orgs/access.ts`, `apps/server/src/orgs/service.ts` (`toOrganization`, `listOrganizations`)
- Test: `apps/server/test/orgs.test.mjs`

**Interfaces:**
- Produces (shared): `type AppRole = 'ADMIN'|'EDITOR'|'VIEWER'`; `type OrgRole = AppRole`; `APP_ROLE_LABELS: Record<AppRole,string>` = `{ADMIN:'Administrador', EDITOR:'Editor', VIEWER:'Leitor'}`; `atLeast(role: AppRole, min: AppRole): boolean`; `Organization.appRoles: Record<AppId, AppRole>`; `OrgMember` = `{ email, name, role: OrgRole, apps: Partial<Record<AppId,AppRole>>, active, pending: boolean }`; `OrgMemberInput` = `{ email, name?: string, role: OrgRole, apps: Partial<Record<AppId,AppRole>> }`.
- Produces (server, `orgs/access.ts`): `OrgAccess` ganha `appRoles: Record<AppId, AppRole>`; `AppAccess = OrgAccess & { appRole: AppRole }`; `requireOrgApp(...)` → `Promise<AppAccess>`; `requireAppRole(access: AppAccess, min: AppRole): void` (lança a recusa padrão); `memberDefaultRole(row): OrgRole`; `memberAppExceptions(row): Partial<Record<AppId,AppRole>>`.

- [ ] **Step 1: Testes que falham** em `orgs.test.mjs`, `describe('papéis por app')`. Monte a org via `setOrgMember` com `{ email, role, apps }` e leia com `listOrganizations(tok).find(o => o.id===org.id).appRoles`:
  - `padrão EDITOR vale em todo app` → `appRoles.crm === 'EDITOR'`, `appRoles.quiz === 'EDITOR'`.
  - `exceção sobe e desce` → padrão `VIEWER`, `apps: {crm:'ADMIN', quiz:'VIEWER'}` → `crm==='ADMIN'`, `contatos==='VIEWER'`.
  - `admin da org é ADMIN em tudo, ignora exceção` → `role:'ADMIN', apps:{crm:'VIEWER'}` → `crm==='ADMIN'`.
  - `global com vínculo de Leitor é ADMIN em tudo` → OWNER com `role:'VIEWER'` → todos `'ADMIN'`.
  - `vínculo antigo (papel vazio) é EDITOR` → grave o doc direto em `env.mem.collections.get('membros_organizacao')` com `papel:''` e sem `apps` → `'EDITOR'`; com `papel:'ADMIN'` → `myRole==='ADMIN'`.
  - `exceção de app desinstalado volta ao reinstalar` → `apps:{crm:'VIEWER'}`, `setOrgApps` sem crm, depois com crm → `crm==='VIEWER'`.
  - `role 'MEMBER' antigo vira EDITOR` → `setOrgMember(..., {email, role:'MEMBER'})` → `myRole==='EDITOR'`.
  - `apps com id desconhecido ou papel inválido é recusado` → rejeita `/Papel inválido|apps inválid/`.
- [ ] **Step 2:** `pnpm test 2>&1 | tail -30` — Expected: FAIL nos testes novos (`appRoles` undefined).
- [ ] **Step 3: Implementar.** Coluna `apps` em `MEMBER_COLUMNS`. Mapeamento banco↔código: `LEITOR`↔`VIEWER`. `accessWith` calcula `appRoles` para `APP_IDS` (global ou ADMIN da org → todos `ADMIN`; senão exceção ?? padrão). `toOrganization` devolve `appRoles` e `myRole` (padrão do vínculo ou null). `parseMemberInput` (api/orgs.ts) aceita `MEMBER`→`EDITOR`, valida `apps` (objeto, chaves `isAppId`, valores `AppRole`, ≤ 50) e `name` opcional (≤ 80). Por ora `setOrgMember` grava `papel`/`apps` e mantém o resto como está (Task 2 cuida do cadastro). Atualize os usos de `'MEMBER'` no servidor e em `orgs.test.mjs` onde o teste conferia `role === 'MEMBER'` (agora `'EDITOR'`).
- [ ] **Step 4:** `pnpm typecheck && pnpm test 2>&1 | tail -30` — Expected: tudo PASS (o front pode quebrar no typecheck por `OrgRole`; ajuste mínimo em `OrgMembersPage` `ROLE_OPTIONS` = EDITOR/VIEWER/ADMIN e no mock para compilar).
- [ ] **Step 5:** commit `Papéis por app: papel padrão do vínculo com exceções por app`.

### Task 2: Membros pela org (cadastro, convite, limites)

**Files:**
- Modify: `apps/server/src/orgs/service.ts` (`setOrgMember`, `removeOrgMember`, `listOrgMembers`, novo `reinviteOrgMember`), `apps/server/src/mail.ts` (`sendOrgInviteEmail`), `apps/server/src/api/orgs.ts`, `packages/shared/src/index.ts` (`ServerApi.reinviteOrgMember(token, orgId, email): void`), `apps/server/src/index.ts` (handlers), `apps/server/src/auth/password-reset.ts` (exportar o envio de código reutilizável, se preciso)
- Test: `apps/server/test/orgs.test.mjs`

**Interfaces:**
- Consumes: Task 1 (`OrgMemberInput`, `memberDefaultRole`).
- Produces: `sendOrgInviteEmail({ to, name, orgName, invitedBy, firstAccess }): Promise<void>`; `reinviteOrgMember(session, orgId, email): Promise<void>`.

- [ ] **Step 1: Testes que falham** (`describe('membros pela org')`):
  - `admin da org adiciona e-mail novo: cria cadastro e manda convite` → `setOrgMember(tokAdminOrg, org.id, {email:'novo@exemplo.com', name:'Novo', role:'EDITOR', apps:{}})`; `records('usuarios')` tem `novo@exemplo.com` com `ativo:'SIM'`, `papel:''`, `nome:'Novo'`, `criado_por` = admin; último e-mail do `outbox` tem `to:'novo@exemplo.com'`, assunto contém `Acme`, texto contém `#/redefinir-senha?primeiro-acesso=1`; `listOrgMembers` mostra `pending:true`.
  - `sem nome, usa a parte antes do @` → `nome==='novo'`.
  - `já cadastrado recebe aviso, sem convite de senha` → e-mail para o membro com texto contendo `APP_URL` e sem `primeiro-acesso`.
  - `inativo é recusado` → `/Este usuário está desativado/`; nada no outbox.
  - `falha no e-mail não desfaz` → faça `env.mem.platform.mailer.send` lançar; o vínculo existe.
  - `limite de 20 cadastros novos por dia por org` → 20 passam, o 21º rejeita `/20 pessoas novas por dia/`; adicionar alguém já cadastrado ainda passa; depois de `later(25h)` passa.
  - `último Admin da org não se rebaixa nem sai` → único admin da org: `setOrgMember(self, role:'EDITOR')` e `removeOrgMember(self)` rejeitam `/último administrador/`; com outro admin, passa; OWNER global consegue rebaixar o último.
  - `admin de outra org não mexe aqui` → `/Organização não encontrada/`.
  - `membro comum não adiciona` → `/não tem permissão/`.
  - `reenviar convite` → manda novo e-mail a quem está `pending`; 2º reenvio em < 30 s não manda (silencioso); para quem já tem senha rejeita `/já definiu a senha/`.
  - `remover tira só o vínculo` → `records('usuarios')` ainda tem a pessoa.
- [ ] **Step 2:** `pnpm test 2>&1 | tail -30` — Expected: FAIL nos novos.
- [ ] **Step 3: Implementar.** Cadastro novo sob `withScriptLock(..., 'usuarios')` (chave explícita, dado fora da org). Contador `novos-usuarios:<orgId>` com `cacheIncrement(key, 86400)`; mensagem: `Esta organização já cadastrou 20 pessoas novas hoje. Tente amanhã ou fale com o administrador do Zunogrid.` E-mail: título `Você foi adicionado à <Org>`, texto `<Fulano> adicionou você à organização <Org> no Zunogrid.`; com `firstAccess`, botão "Criar minha senha" → `${appUrl()}/#/redefinir-senha?primeiro-acesso=1`; senão botão "Abrir o Zunogrid" → `appUrl()`. Envio em `try/catch` com log. `pending` = `senha_definida !== 'SIM'`. Reenvio: cooldown 30 s e 5/hora com chaves `convite-org:<sha256(email)>` (mesmos valores do `requestReset`). Último admin: conte vínculos `ADMIN` da org (`listOrgMembers` já lê a org) antes de rebaixar/remover um ADMIN, exceto quando quem chama é global.
- [ ] **Step 4:** `pnpm typecheck && pnpm test 2>&1 | tail -30` — Expected: PASS.
- [ ] **Step 5:** commit `Membros: admin da org cadastra pelo e-mail, com convite e limites`.

### Task 3: Projetos e Contatos

**Files:** Modify `apps/server/src/orgs/service.ts` (projetos), `apps/server/src/contacts/service.ts`; Test `apps/server/test/orgs.test.mjs`, `apps/server/test/contacts.test.mjs`

**Interfaces:** Consumes `requireOrgApp` → `AppAccess`, `requireAppRole`.

- [ ] **Step 1: Testes que falham:**
  - orgs: `Administrador do app Projetos (sem ser admin da org) cria projeto; Editor e Leitor não` → membro com `apps:{projetos:'ADMIN'}` cria; Editor rejeita `/não tem permissão/`; todos listam.
  - contacts: `Leitor vê e não grava` → `listContacts`/`getContact` ok; `saveContact` (criar e editar) rejeita `/não tem permissão/`.
  - contacts: `Administrador do app exclui contato e mexe em marcador; Editor não` → membro com `apps:{contatos:'ADMIN'}` exclui; Editor rejeita `/administradores deste app/`.
- [ ] **Step 2:** `pnpm test 2>&1 | tail -30` — Expected: FAIL.
- [ ] **Step 3:** Projetos: `createProject`/`updateProject` usam `requireOrgApp(session, orgId, 'projetos')` + `requireAppRole(a,'ADMIN')`; `listProjects` segue com `requireOrgAccess`. Contatos: criar/editar exigem `EDITOR`; excluir e marcadores exigem `ADMIN`; troque `canManage` por `appRole`.
- [ ] **Step 4:** `pnpm test 2>&1 | tail -30` — Expected: PASS.
- [ ] **Step 5:** commit `Papéis: Projetos e Contatos`.

### Task 4: CRM

**Files:** Modify `apps/server/src/crm/service.ts`; Test `apps/server/test/crm.test.mjs`

- [ ] **Step 1: Testes que falham:**
  - `Leitor vê quadro, ficha e tarefas, e não grava` → `getCrmBoard`, `getDeal`, `listCrmTasks` ok; `createDeal`, `updateDeal`, `moveDeal`, `addDealNote`, `saveCrmTask`, `setDealPriority`, `createDealFormLink` rejeitam `/não tem permissão/`.
  - `Administrador do app (não admin da org) configura funil, marcadores e exclui oportunidade; Editor não`.
  - `Editor exclui a própria nota/tarefa, não a alheia; Administrador do app exclui a alheia`.
  - `Leitor pode ser responsável e mencionado` → Editor cria deal com `owners:[LEITOR]` e nota mencionando o Leitor: passa e o Leitor recebe o e-mail.
- [ ] **Step 2:** FAIL. **Step 3:** cada função grava → `requireAppRole(a,'EDITOR')`; funil/marcadores/excluir → `'ADMIN'`; autor-ou-admin → `email===autor && atLeast(appRole,'EDITOR') || appRole==='ADMIN'`. **Step 4:** PASS. **Step 5:** commit `Papéis: CRM`.

### Task 5: Formulários e Anexos

**Files:** Modify `apps/server/src/forms/service.ts`, `apps/server/src/attachments/service.ts`; Test `apps/server/test/forms.test.mjs`, `apps/server/test/crm.test.mjs` (anexos)

- [ ] **Step 1: Testes que falham:**
  - forms: `Leitor vê formulários e respostas, não cria nem edita nem liga link` (`saveFormTemplate`, `setFormAccepting` rejeitam).
  - forms: `Editor exclui o seu, não o alheio; Administrador do app exclui qualquer e exclui respostas`; `canDelete` na lista reflete isso.
  - forms: `formulários exigem o app instalado, menos listFormTemplates` → desinstale `formularios`: `saveFormTemplate` rejeita `/não está instalado/`; `listFormTemplates` passa.
  - anexos: `Leitor do CRM baixa e não envia; Editor exclui o que enviou; Administrador do app exclui o alheio`.
- [ ] **Step 2:** FAIL. **Step 3:** forms passa a `requireOrgApp(…, 'formularios')` (menos `listFormTemplates`, que mantém `requireOrgAccess`). Anexos: o dono (`crm`/`contatos`/`formularios`) dá o app; `canManage` → `appRole==='ADMIN'`; enviar exige `EDITOR`; o caminho do formulário público fica igual. **Step 4:** PASS. **Step 5:** commit `Papéis: Formulários e anexos`.

### Task 6: Roleta e Quiz

**Files:** Modify `apps/server/src/wheels/service.ts`, `apps/server/src/quiz/service.ts`; Test `wheels.test.mjs`, `quiz.test.mjs`

- [ ] **Step 1: Testes que falham:**
  - wheels: `Leitor lista e não salva` → `listWheels` ok; `saveWheel` (nova e existente) rejeita `/não tem permissão/`.
  - wheels: `Editor rebaixado a Leitor não exclui a própria roleta`; `Administrador do app exclui a alheia`.
  - quiz: `Leitor joga e não cria` → `joinQuizGame`/`answerQuiz` ok numa partida de um Editor; `saveQuiz` e `startQuizGame` rejeitam.
  - quiz: `Administrador do app edita quiz alheio e exclui partida; Editor não`; `canEdit` reflete.
- [ ] **Step 2:** FAIL. **Step 3:** `canEdit`/`canDelete` = `appRole==='ADMIN' || (autor && atLeast(appRole,'EDITOR'))`; criar/salvar/começar exigem `EDITOR`. **Step 4:** PASS. **Step 5:** commit `Papéis: Roleta e Quiz`.

### Task 7: Retro, Poker e convite ao vivo

**Files:** Modify `apps/server/src/retro/service.ts`, `apps/server/src/poker/service.ts`, `apps/server/src/live/participants.ts`, `apps/server/src/live/share.ts`; Test `retro.test.mjs`, `poker.test.mjs`, `quiz.test.mjs` (convite)

- [ ] **Step 1: Testes que falham:**
  - retro: `Leitor participa e não cria nem conduz` → `addRetroCard`, `updateRetroCard` (o seu), `voteRetroCard`, `groupRetroCard`, `saveRetroAction`, `setRetroActionDone` ok; `createRetro`, `setRetroPhase` rejeitam.
  - retro: `Administrador do app conduz retro alheia; Editor rebaixado a Leitor deixa de conduzir a sua` (`canFacilitate` false).
  - poker: `Leitor vota e não cria sala nem revela`; `Administrador do app conduz sala alheia`.
  - live: `Leitor não liga convite; quem conduz (Editor) e Administrador do app ligam` → `setLiveShare` numa partida de Quiz.
- [ ] **Step 2:** FAIL. **Step 3:** `canFacilitate` = `appRole==='ADMIN' || (criado_por===email && atLeast(appRole,'EDITOR'))`; criar retro/sala exige `EDITOR`; `ParticipantInfo.canManage` passa a ser "Administrador do app" (renomeie para `isAppAdmin`). **Step 4:** `pnpm typecheck && pnpm test` PASS e `grep -rn "canManage" apps/server/src --include='*.ts' | grep -v "src/orgs/"` — Expected: nenhuma linha. **Step 5:** commit `Papéis: Retro, Poker e convite ao vivo`.

### Task 8: Front — papel nas telas dos apps

**Files:** Modify `apps/web/src/api/index.ts`, `apps/web/src/api/mock.ts` (+ `mock-*.ts` que leem papel), novo `apps/web/src/orgs/useAppRole.ts`, telas em `apps/web/src/apps/**` e `pages/org/OrgProjectsPage.tsx`

**Interfaces:** Produces `useAppRole(app: AppId): AppRole` (lê `useOrg().org.appRoles`).

- [ ] **Step 1:** `useAppRole` e, no mock, `appRoles` por e-mail: contém `leitor` → padrão `VIEWER`; contém `admin` → ADMIN; senão EDITOR. `api.reinviteOrgMember` no wrapper e no mock.
- [ ] **Step 2:** Esconder para `VIEWER`: botões de criar (Contatos, CRM "Nova oportunidade"/"+ tarefa"/notas/mover, Formulários "Novo", Roleta "Nova"/edição de nomes, Retro "Nova retro", Poker "Nova sala", Quiz "Novo quiz"/"Começar"), edição de ficha (campos `readOnly` no Contato e na Oportunidade), envio de anexos. Configurar funil/marcadores/excluir: só `ADMIN` do app (troque `org.canManage` por `useAppRole(app)==='ADMIN'`). Projetos: criar/editar com `useAppRole('projetos')==='ADMIN'`. Roleta do Leitor: gira, mas não chama `saveWheel`.
- [ ] **Step 3:** `pnpm typecheck` — Expected: sem erros. `grep -rn "canManage" apps/web/src/apps` — Expected: só onde o assunto é gerenciar a org (loja/lançador).
- [ ] **Step 4:** No `pnpm dev` (já rodando), entrar como `leitor@exemplo.com`/`senha1234` e conferir CRM, Contatos e Quiz sem botões de criar; como `x@exemplo.com`, tudo aparece.
- [ ] **Step 5:** commit `Front: telas seguem o papel no app`.

### Task 9: Front — tela Membros

**Files:** Modify `apps/web/src/pages/org/OrgMembersPage.tsx`; novo `apps/web/src/pages/org/MemberRolesModal.tsx`

- [ ] **Step 1:** Formulário de adicionar: e-mail, nome (opcional), papel padrão (`Select`: Editor, Leitor, Admin da org; padrão Editor). Erros do servidor no `Alert`.
- [ ] **Step 2:** Lista: cartões no celular (`hiddenFrom="sm"`), tabela a partir de `sm`, com nome, e-mail, papel padrão, selo `N exceções`, selo `Convite pendente` + botão "Reenviar" (`reinviteOrgMember`, avisa "Convite reenviado"). Tocar/clicar no membro abre `MemberRolesModal`.
- [ ] **Step 3:** `MemberRolesModal` (`radius="sm"`, `fullScreen` no celular): papel padrão + um `Select` por app instalado (`org.apps`, nomes do `APPS`) com `Padrão (<papel>)`, Administrador, Editor, Leitor; Admin da org mostra a lista desabilitada com "Admin da org é Administrador em todos os apps."; Salvar chama `setOrgMember` e faz `upsert`; quem muda o próprio papel recarrega as orgs (como hoje). Remover continua com confirmação.
- [ ] **Step 4:** `pnpm typecheck`; conferir no `pnpm dev` em 320, 360 e 768px: sem rolagem horizontal, campos ≥ 16px, alvos ≥ 44px.
- [ ] **Step 5:** commit `Membros: papel padrão, exceções por app e convite pendente`.

### Task 10: Documentação

**Files:** Modify `CLAUDE.md`

- [ ] **Step 1:** Atualizar: tabela "Quem vê e quem faz" (papéis por app; `canManage` só para a org), "Membro só entra se…" (agora o admin da org cadastra, limite 20/dia, convite), regras de cada app ("qualquer membro" → Editor; "quem gerencia" → Administrador do app; Leitor participa ao vivo), mock (`leitor` no e-mail), Usuários global (só conta e papel global).
- [ ] **Step 2:** `pnpm typecheck && pnpm test` — Expected: PASS.
- [ ] **Step 3:** commit `Docs: usuários por org e papéis por app`.
