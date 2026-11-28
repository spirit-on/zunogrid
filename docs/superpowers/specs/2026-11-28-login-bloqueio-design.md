# Login com bloqueio escalonado

Data: 2026-11-28. Primeiro de quatro projetos (depois: usuários por organização, papéis por módulo, convidados).

## Por quê

Hoje o login é feito direto entre o navegador e o Firebase Auth (`auth.loginWithPassword`): o servidor nunca vê uma
senha errada e não há como aplicar um limite próprio. Queremos que senhas seguidas erradas bloqueiem a conta por
tempos crescentes e, no fim, de vez — e que trocar de IP não ajude quem ataca.

## Objetivos

- Toda conferência de senha passa pela nossa Function, com bloqueio escalonado por conta e limite por rede.
- Destravar: pela própria pessoa (redefinir a senha pelo código por e-mail) ou por um OWNER/ADMIN em Usuários.
- Não revelar quais e-mails têm conta.

## Fora do escopo

- Usuários por organização, papéis por módulo, convidados (projetos seguintes).
- CAPTCHA, 2FA, login social.

## Antiobjetivos

- Deixar algum caminho que confira senha sem passar pelo bloqueio (ex.: o login do Firebase ligado).
- Permitir que alguém tranque a conta de outro sem que o dono consiga destravar sozinho.
- Mensagem ou tempo de resposta que diferencie e-mail cadastrado de não cadastrado.

## Abordagens consideradas

| | Como | Troca |
|---|---|---|
| A | Function confere a senha no Firebase (REST) e devolve token | O Firebase continua aceitando senha direto com a chave pública: dá para descobrir a senha por fora do nosso bloqueio. |
| **B (escolhida)** | Senha em hash (scrypt) no nosso banco; login do Firebase por e-mail/senha **desligado**; a Function confere e devolve um *custom token* | Único caminho para testar senha é o nosso. Custa: todos redefinem a senha e a Function precisa da permissão de criar token. |
| C | Funções de bloqueio do Identity Platform | Descartada: só rodam depois de a senha ser aceita; não veem erros. |

Migração escolhida: **todo mundo redefine** no dia da virada (o time é pequeno; fecha o furo na hora).

## Como funciona

### Login

1. Front chama `loginWithPassword(email, senha)` (função **pública**, pela Function `api`).
2. Servidor:
   1. confere o limite da rede (abaixo); bloqueada → erro "Muitas tentativas…".
   2. lê o estado de bloqueio do e-mail; bloqueado → "Conta bloqueada. Tente de novo em X min." (ou, no total,
      "Conta bloqueada. Redefina sua senha pelo 'Esqueci a senha'."). **Não confere a senha** durante o bloqueio,
      nem a certa.
   3. confere a senha contra o hash. E-mail sem cadastro ativo ou sem senha gravada: confere contra um hash fixo
      (mesmo tempo) e conta como erro.
   4. erro → registra (conta e rede) e responde "E-mail ou senha incorretos." (ou a mensagem do bloqueio que acabou
      de começar).
   5. acerto → zera a escala, acha/cria a conta no Firebase Auth (uid), devolve `{ customToken }`.
3. Front faz `signInWithCustomToken` e segue como hoje (`restoreSession` → `getSession`).

Cadastro inativo conta como erro (mesma resposta), igual a e-mail inexistente.

### Escala por conta (chave: e-mail em minúsculas, exista ou não)

- Erros seguidos 1–4: nada.
- 5º erro: bloqueio de **1 min**.
- Cada erro depois que um bloqueio vence sobe um degrau: **3 → 6 → 9 → 12 min**; o erro seguinte ao de 12 min
  → **bloqueio total** (sem prazo).
- Zera com login certo, com redefinição de senha, com "Destravar", ou após **24 h** sem erro. O bloqueio total só
  sai por redefinição de senha ou "Destravar" (as 24 h não valem para ele, e o login certo nem é conferido).
- Tentativa durante bloqueio não conta (nem é conferida).

### Limite por rede

- Chave: rede do IP (/24 IPv4, /64 IPv6; mesmo cálculo do PIN, `networkOf`, a mover para um lugar comum) a partir do
  `callerIp()` (último `X-Forwarded-For`).
- 30 erros em 10 min → a rede fica bloqueada por 10 min para login.

### Bloqueio total

- E-mail para a pessoa (só se o cadastro existe e está ativo) avisando, com o link do "Esqueci a senha".
  Falha no envio não muda nada (só log).
- `resetWithCode` (redefinir/primeiro acesso) grava o hash novo e zera o bloqueio.
- Tela Usuários: coluna/estado "Bloqueada" (total ou com prazo, mostrando até quando) e ação **Destravar**
  (OWNER/ADMIN global; só OWNER destrava OWNER, como no resto da tela). `unlockUser(token, email)`.

### Senhas

- Coleção nova `credenciais` (id = e-mail; campos `hash`, `atualizado_em`), separada de `usuarios` para a listagem de
  usuários nunca carregar hash.
- Formato `scrypt$N$r$p$<salt b64>$<hash b64>` com `crypto.scrypt` do Node (N=16384, r=8, p=1, salt 16 bytes,
  64 bytes de saída), comparação com `timingSafeEqual`.
- Regras de senha (tamanho mínimo etc.) seguem as atuais do `resetWithCode`.

### Bloqueios

- Coleção nova `bloqueios_login` (id = e-mail): `erros`, `degrau`, `ate` (ISO ou vazio), `total` (`SIM`/vazio),
  `ultimo_erro`. Gravado sob a trava `login.<email>` (chave por conta).
- Rede: contador em `_temporarios` (`lib/cache`), como o PIN.

### Sessão

- `functions.ts` passa a aceitar só tokens com `firebase.sign_in_provider === 'custom'` (além do e-mail
  verificado). Quem tinha sessão aberta pelo login antigo cai no login e precisa redefinir a senha (é a virada).
- `AuthAdmin` ganha `createCustomToken(uid)` (Firebase: `getAuth().createCustomToken`; memória: algo verificável
  nos testes). Derrubar sessões, desativar e `sessoes_validas_apos` continuam como estão.

### Front

- `auth.loginWithPassword` chama a Function e depois `signInWithCustomToken`.
- Mensagens do servidor aparecem como estão. E-mail ativo sem `credenciais` recebe a mesma resposta de senha
  errada (ver "Pontos em aberto").
- Usuários: estado "Bloqueada" e botão Destravar (toque, sem hover).
- Mock (`api/mock.ts`): mesma escala com relógio real, senha `senha1234`, para dar para ver no `pnpm dev`.

### Virada (deploy)

1. Dar à conta de serviço da Function o papel **Service Account Token Creator** sobre ela mesma (necessário para
   `createCustomToken` sem chave privada). Feito junto com o usuário.
2. Deploy das Functions + site.
3. Desligar o provedor "E-mail/senha" no console do Firebase Auth (os custom tokens continuam funcionando).
4. Avisar o time: todos usam "Esqueci a senha".

## Testes (servidor)

Escala completa com `env.state.clockOffset` (1, 3, 6, 9, 12, total), zerar com acerto e após 24 h, total só sai
por redefinição ou Destravar, permissão do Destravar, e-mail inexistente e inativo bloqueiam igual, limite por rede
(IPv4/IPv6), token sem `sign_in_provider: custom` não identifica, redefinição grava hash e zera bloqueio.

## Decidido na revisão

- Quem tem cadastro ativo mas ainda não redefiniu (sem `credenciais`) recebe a mesma resposta de senha errada (não
  revela quem tem conta). A tela de login mostra por algumas semanas um aviso fixo, para todos: "Mudamos o login. Se
  é seu primeiro acesso depois da atualização, use 'Esqueci a senha'."

## Deixado para o builder

- Usuários: onde exatamente aparece o estado (coluna na tabela / selo no cartão do celular).
- Por quanto tempo o aviso fixo fica (uma constante com data de fim).
