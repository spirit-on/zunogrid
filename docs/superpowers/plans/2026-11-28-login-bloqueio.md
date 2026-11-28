# Login com bloqueio escalonado — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** toda conferência de senha passa pela Function `api`, com bloqueio escalonado por conta (1/3/6/9/12 min →
total) e limite por rede; o Firebase Auth fica só com a sessão (custom token).

**Architecture:** senha em scrypt na coleção `credenciais`; estado de bloqueio em `bloqueios_login`; função pública
`signInWithPassword` confere e devolve um custom token; o front faz `signInWithCustomToken`. A Function só aceita
tokens de `sign_in_provider: 'custom'`. Destravar por redefinição de senha ou por `unlockUser` (tela Usuários).

**Tech Stack:** Node 22 `crypto.scrypt`, Firebase Admin `createCustomToken`, Firebase JS `signInWithCustomToken`,
React/Mantine.

**Spec:** `docs/superpowers/specs/2026-11-28-login-bloqueio-design.md`

## Global Constraints

- Regras do `CLAUDE.md`: Firebase Admin só em `platform/`; banco só em `db/`; front só por `src/api`; contrato em
  `packages/shared` (`ServerApi`) + `handlers` + `api/index.ts` + mock; toda chamada ao banco com `await`.
- Escala: 5º erro seguido → 1 min; cada erro após um bloqueio vencer → 3, 6, 9, 12 min; erro após o de 12 → total.
- Zera: login certo, redefinição de senha, `unlockUser`, ou 24 h sem erro (as 24 h não tiram o total).
- Durante bloqueio: a senha **não** é conferida e a tentativa **não** conta.
- Rede: /24 (IPv4) ou /64 (IPv6) do `callerIp()`; 30 erros em 10 min → rede bloqueada 10 min.
- E-mail inexistente, inativo ou sem `credenciais`: mesmo caminho e mesma resposta de senha errada (confere contra um
  hash fixo, para gastar o mesmo tempo).
- scrypt: N=16384, r=8, p=1, salt 16 bytes, 64 bytes de saída; formato `scrypt$16384$8$1$<salt b64>$<hash b64>`;
  comparação com `timingSafeEqual`.
- Textos (exatos):
  - `E-mail ou senha incorretos.`
  - `Conta bloqueada. Tente de novo em ${n} min.` (n = minutos restantes, arredondado para cima, mínimo 1)
  - `Conta bloqueada. Redefina sua senha pelo "Esqueci a senha".`
  - `Muitas tentativas desta rede. Tente de novo em alguns minutos.`
  - Aviso da tela de login: `Mudamos o login. Se é seu primeiro acesso depois da atualização, use "Esqueci a senha".`
- Mobile first (CLAUDE.md): botão Destravar ≥ 44px de toque, nada por hover.

## Review Focus

1. **Duas tentativas ao mesmo tempo no mesmo e-mail** (corrida): a escala não pode pular nem perder erro → o registro
   do erro roda sob `withScriptLock(…, 'login.<email>')`. Teste: 6 tentativas em `Promise.all` → bloqueio de 1 min
   aplicado e `erros` coerente (Task 2).
2. **E-mail com maiúsculas/espaços** (`Ana@X.com `) tem de cair no mesmo contador e na mesma credencial → normalizar
   (trim + minúsculas) na entrada. Teste: erros alternando caixa somam (Task 2).
3. **Senha certa durante o bloqueio** não entra, e **o 1º erro depois de vencer** sobe o degrau (não reinicia em 1).
   Teste na escala completa (Task 2).
4. **Sessão aberta pelo login antigo** (token `password`) depois da virada: não identifica ninguém (cai no login),
   nem para `getSession`. Teste em `identityOf` (Task 3).
5. **OWNER bloqueado destravado por ADMIN global** → recusado; ninguém destrava sem ser OWNER/ADMIN global. Teste
   (Task 4).

---

### Task 1: Senha guardada por nós

**Files:**
- Create: `apps/server/src/lib/password.ts`
- Create: `apps/server/src/db/credentials.ts` (exportar em `db/index.ts`)
- Modify: `apps/server/src/auth/password-reset.ts` (`resetWithCode`)
- Test: `apps/server/test/auth.test.mjs`

**Interfaces:**
- Produces: `hashPassword(plain: string): Promise<string>`, `verifyPassword(plain: string, stored: string | null):
  Promise<boolean>` (com `stored` null confere contra um hash fixo e devolve false);
  `credentialsTable()` = `defineTable('credenciais', ['email','hash','atualizado_em'], d => d.email)`;
  `findCredential(email)`, `saveCredential(email, hash)`.

- [ ] **Step 1: testes** — em `auth.test.mjs`:
  - `redefinir grava o hash em credenciais, não a senha`: depois de `resetPassword`, `records('credenciais')` tem 1
    doc com id = e-mail, `hash` começa com `scrypt$16384$8$1$` e não contém a senha.
  - atualizar a lista de coleções declaradas do teste com `credenciais` (ordem alfabética).
- [ ] **Step 2:** `pnpm test` → falha (coleção não existe).
- [ ] **Step 3:** implementar `lib/password.ts` (`scrypt` promisificado), a tabela e, em `resetWithCode`, trocar
  `auth.setPassword` por `saveCredential(email, await hashPassword(newPassword))`. Mantém criar a conta no Auth se
  faltar, reativar, marcar e-mail verificado, `revokeSessions` e `sessoes_validas_apos`.
- [ ] **Step 4:** `pnpm test` → passa; `pnpm typecheck` limpo.
- [ ] **Step 5:** commit `Senha guardada em scrypt (credenciais) na redefinição`.

### Task 2: `signInWithPassword` com bloqueio escalonado

**Files:**
- Create: `apps/server/src/lib/ip.ts` (mover `networkOf` de `live/share.ts`; `share.ts` passa a importar)
- Create: `apps/server/src/db/login-locks.ts` (exportar em `db/index.ts`)
- Create: `apps/server/src/auth/login.ts`
- Create: `apps/server/src/api/login.ts` (expose, validação) e incluir em `handlers` (`src/index.ts`)
- Modify: `apps/server/src/platform/types.ts`, `firebase.ts`, `memory.ts` (`AuthAdmin.createCustomToken`)
- Modify: `packages/shared/src/index.ts` (`ServerApi.signInWithPassword`)
- Test: `apps/server/test/login.test.mjs` (novo)

**Interfaces:**
- Consumes: Task 1 (`findCredential`, `verifyPassword`).
- Produces:
  - `ServerApi.signInWithPassword(input: PasswordLoginInput): { customToken: string }` (pública, sem sessão).
  - `AuthAdmin.createCustomToken(uid: string): Promise<string>` (memória: `custom:<uid>`).
  - `loginLocksTable()` = `defineTable('bloqueios_login', ['email','erros','degrau','ate','total','ultimo_erro'],
    d => d.email)`.
  - `lockOf(email): Promise<{ until: string | null; total: boolean } | null>` e `clearLock(email): Promise<void>`
    em `auth/login.ts` (usados pela Task 4 e por `resetWithCode`).
  - `networkOf(ip: string): string` em `lib/ip.ts`.

Algoritmo da escala (o resto o builder decide):

```
STEPS_MIN = [1, 3, 6, 9, 12]
no erro (sob trava 'login.<email>', relendo o estado):
  se ultimo_erro há > 24 h e não total: zera (erros=0, degrau=-1)
  erros += 1
  se degrau == -1 e erros >= 5: degrau = 0, ate = agora + 1 min
  senão se degrau >= 0:            # o bloqueio anterior já venceu (senão nem chegaria aqui)
    degrau += 1
    se degrau >= 5: total = SIM, ate = ''   (e manda o e-mail, fora da trava)
    senão ate = agora + STEPS_MIN[degrau] min
```

- [ ] **Step 1: testes** em `login.test.mjs` (usuário ativo com senha definida por `definePassword(env, email, senha)` de `helpers.mjs`;
  `env.state.clockOffset` para o tempo; `env.state.ip`):
  - `senha certa devolve customToken` → `{ customToken: 'custom:<uid>' }`, e zera erros anteriores.
  - `escala 1/3/6/9/12 e total`: 4 erros → `E-mail ou senha incorretos.`; 5º → mensagem `Tente de novo em 1 min`;
    senha certa durante → mesma mensagem de bloqueio; +61 s, erro → `3 min`; idem `6`, `9`, `12`; erro seguinte →
    `Redefina sua senha`; +2 dias, senha certa → ainda `Redefina sua senha`.
  - `24 h sem erro zera`: 4 erros, +25 h, 4 erros → ainda `incorretos` (não bloqueou).
  - `redefinir destrava o total` (leva ao total, `resetPassword`, login certo passa).
  - `e-mail inexistente e inativo bloqueiam igual`: 5 erros em `ninguem@x.com` → `1 min`; usuário inativo idem; sem
    `credenciais` idem.
  - `rede: 30 erros em 10 min bloqueiam /24 e /64`: 30 erros em e-mails diferentes com IPs `10.1.1.x` → 31º
    (`10.1.1.200`, senha certa de outro usuário) → `Muitas tentativas desta rede`; outro /24 entra; idem IPv6
    `2001:db8:a:b::x`; +11 min, entra.
  - Review Focus 1 e 2: `Promise.all` de 6 erros → bloqueado e `records('bloqueios_login')[0].erros === '5'` ou
    `'6'` sem pular degrau (degrau 0); erros com `Ana@Exemplo.com ` e `ana@exemplo.com` somam.
  - Total manda e-mail: `env.state.outbox` recebe 1 e-mail para o usuário ativo, com o
    link `/#/esqueci-senha`; para e-mail inexistente, nenhum.
- [ ] **Step 2:** `pnpm test` → falha (função não existe).
- [ ] **Step 3:** implementar. Ordem em `signInWithPassword`: normaliza e-mail → limite da rede (contador
  `login-rede:<rede>` em `lib/cache`, incrementado sob a trava `login-rede`) → bloqueio da conta →
  `verifyPassword(senha, cadastro ativo ? credencial?.hash : null)` → erro registra conta + rede; acerto →
  `clearLock`, conta no Auth (`getUserByEmail ?? createUser`), `createCustomToken(uid)`. `ultimo_login_em` continua
  sendo gravado onde já é (`getSession`). Validação no `api/login.ts`: e-mail string ≤ 254, senha string ≤ 200.
- [ ] **Step 4:** `pnpm test` e `pnpm typecheck` → passam (inclui os testes do PIN, agora com `lib/ip`).
- [ ] **Step 5:** commit `Login pela Function com bloqueio escalonado e limite por rede`.

### Task 3: só tokens do nosso login identificam

**Files:**
- Create: `apps/server/src/auth/token.ts`
- Modify: `apps/server/src/functions.ts` (usar `identityOf`)
- Modify: `apps/server/src/index.ts` (reexportar `identityOf` para os testes)
- Test: `apps/server/test/login.test.mjs`

**Interfaces:**
- Produces: `identityOf(token: { email?: string; email_verified?: boolean; firebase?: { sign_in_provider?: string }
  } | undefined): string | null` — e-mail só se verificado **e** `sign_in_provider === 'custom'`.

- [ ] **Step 1: teste** `token antigo não identifica`: `identityOf({ email:'a@x', email_verified:true,
  firebase:{ sign_in_provider:'password' } }) === null`; com `'custom'` → `'a@x'`; sem `email_verified` → null.
- [ ] **Step 2:** `pnpm test` → falha.
- [ ] **Step 3:** implementar e trocar a linha do `email` em `functions.ts`.
- [ ] **Step 4:** `pnpm test` → passa.
- [ ] **Step 5:** commit `Só o login pela Function identifica (custom token)`.

### Task 4: Destravar e estado na tela Usuários

**Files:**
- Modify: `packages/shared/src/index.ts` (`ManagedUser.lock`, `ServerApi.unlockUser`)
- Modify: `apps/server/src/users/service.ts` (`listUsers` preenche `lock`; `unlockUser`)
- Modify: `apps/server/src/api/*` onde `listUsers`/`saveUser` são expostos (+ `unlockUser`) e `handlers`
- Modify: `apps/web/src/api/index.ts`, `apps/web/src/api/mock.ts`
- Modify: `apps/web/src/pages/users/UsersPage.tsx`
- Test: `apps/server/test/login.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`lockOf`, `clearLock`).
- Produces: `ManagedUser.lock: { until: string | null; total: boolean } | null` (null = sem bloqueio vigente);
  `ServerApi.unlockUser(token: string, email: string): ManagedUser`.

- [ ] **Step 1: testes**: `listUsers` mostra `lock.total === true` depois do total e `lock.until` durante um
  bloqueio com prazo, `null` depois de vencer; `unlockUser` por OWNER zera e o login certo passa; ADMIN global
  destravando OWNER → recusado (mensagem da regra atual de `saveUser`); MEMBER → recusado.
- [ ] **Step 2:** `pnpm test` → falha.
- [ ] **Step 3:** implementar servidor (`listUsers` lê os bloqueios numa consulta só, não um por usuário) e front:
  selo "Bloqueada" (com "até HH:mm" quando há prazo) na linha da tabela e no cartão do celular, e ação "Destravar"
  no menu da linha (confirmação simples). Mock: `unlockUser` e `lock` coerentes com o mock do login (Task 5).
- [ ] **Step 4:** `pnpm test`, `pnpm typecheck`; abrir `#/usuarios` no `pnpm dev` em 360px e no desktop.
- [ ] **Step 5:** commit `Usuários: estado de bloqueio e Destravar`.

### Task 5: front do login e virada

**Files:**
- Modify: `apps/web/src/api/index.ts` (`loginWithPassword`)
- Modify: `apps/web/src/api/mock.ts` (`signInWithPassword` com a mesma escala)
- Modify: `apps/web/src/pages/auth/LoginPage.tsx` (aviso fixo)
- Modify: `CLAUDE.md` (seção de login/backend)

**Interfaces:**
- Consumes: Task 2 (`signInWithPassword`).

- [ ] **Step 1:** `loginWithPassword`: `const { customToken } = await call('signInWithPassword', input)`;
  `signInWithCustomToken(firebaseAuth(), customToken)`; segue igual (`getSession`, `NO_ACCESS`). Erros do servidor
  passam com a mensagem. Remover o uso de `signInWithEmailAndPassword`.
- [ ] **Step 2:** mock: mesma escala com relógio real (estado no `localStorage` do mock), senha `senha1234`.
- [ ] **Step 3:** `LoginPage`: `Alert` discreto com o texto exato do aviso, mostrado até `LOGIN_NOTICE_UNTIL =
  '2027-01-15'` (constante no arquivo).
- [ ] **Step 4:** `CLAUDE.md`: login pela Function (`signInWithPassword` + custom token), `credenciais` (scrypt),
  `bloqueios_login` e a escala, limite por rede, destravar, só `sign_in_provider: custom` identifica, provedor
  E-mail/senha **desligado** no console, papel Token Creator; mock com a escala.
- [ ] **Step 5:** `pnpm typecheck`, `pnpm test`, `pnpm build`; no `pnpm dev`: 5 erros → "1 min"; certo depois de
  vencer entra.
- [ ] **Step 6:** commit `Front do login pela Function e aviso da mudança`.

### Task 6: virada (com o usuário, cada passo aprovado)

- [ ] Dar `roles/iam.serviceAccountTokenCreator` à conta de serviço da Function sobre ela mesma
  (`gcloud iam service-accounts add-iam-policy-binding <SA> --member=serviceAccount:<SA>
  --role=roles/iam.serviceAccountTokenCreator`; a SA sai de `gcloud functions describe api --region
  southamerica-east1 --gen2`). Pedir ao usuário para rodar com `!` se não houver gcloud autenticado.
- [ ] `pnpm run deploy` (Functions + site).
- [ ] Usuário desliga o provedor "E-mail/senha" em Authentication → Método de login.
- [ ] Conferir em produção: "Esqueci a senha" → redefinir → login entra; 5 erros → "1 min".
- [ ] Push.
