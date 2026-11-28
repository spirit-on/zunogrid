# Usuários por organização e papéis por app

Data: 2026-11-28. Projetos 2 e 3 de quatro (o 1, login com bloqueio, já está no ar; o 4, convidados, vem depois).

## Por quê

Hoje, para pôr alguém numa org, um OWNER/ADMIN global precisa antes cadastrar a pessoa em **Usuários**; só depois o
admin da org consegue adicioná-la em Membros (`setOrgMember` recusa e-mail fora de `usuarios`). A gestão de gente
é, na prática, da org. E dentro dos apps não há nuance: todo membro cria e edita quase tudo, e "quem gerencia a
org" faz o resto. Queremos que o admin da org cuide do próprio time e que cada app tenha **Administrador, Editor e
Leitor**.

## Objetivos

- O admin da org adiciona alguém só pelo e-mail, exista a pessoa no Zunogrid ou não.
- Cada membro tem um **papel padrão** na org e, quando preciso, **exceções por app**.
- O servidor confere o papel do app em toda ação; o front só esconde botões.
- Ninguém perde o que pode fazer hoje na virada (membro comum vira Editor, que é o "membro" de hoje).

## Fora do escopo

- Convidados/anônimos (projeto 4). Poker e Retro no modelo ao vivo novo.
- Papéis dentro de um registro (ex.: "editor só deste formulário").
- Mudar a tela Usuários global além do necessário.

## Antiobjetivos

- Admin de uma org mexer na conta de alguém fora da org dele (desativar, senha, papel global, outra org).
- Um Leitor conseguir gravar algo que não seja participar de sessão ao vivo.
- Uma leitura a mais no banco por chamada só para descobrir o papel.
- Virar caminho de spam: qualquer admin de org mandando e-mail sem limite em nome do Zunogrid.

## Abordagens consideradas

**Papel:** (A, escolhida) padrão da org + exceções por app; (B) matriz pessoa × 13 apps — mais explícita, mas
trabalhosa a cada pessoa nova num time pequeno.

**Onde guardar:** no vínculo `membros_organizacao` que `requireOrgAccess` já lê (custo zero). Coleção separada
custaria leituras; não houve escolha real.

**Como o servidor confere:** (A, escolhida) `requireOrgApp` devolve o papel do app e cada ação confere o que precisa,
substituindo os ~70 `canManage` dos apps — as regras de "quem criou" e "participa sem criar" ficam junto da ação.
(B) tabela central função → papel mínimo — mais rápida, mas as regras de autor continuariam espalhadas (dois lugares
para olhar).

## Como funciona

### Papéis

| Papel | O que faz no app |
|---|---|
| **Administrador** | Tudo no app: o que hoje é "quem gerencia a org" dentro dele (excluir de outros, configurar funil e marcadores, ver/excluir respostas, conduzir ou excluir qualquer sessão, convidar de fora). |
| **Editor** | O "membro" de hoje: cria e edita o que é compartilhado, exclui o que ele criou onde hoje "quem criou" pode. |
| **Leitor** | Vê tudo do app. Não cria, não edita, não exclui. **Exceção ao vivo:** participa como qualquer um que não conduz (ver tabela por app). |

- **Admin da org** (`papel = ADMIN` no vínculo): gerencia membros e apps da org e é **Administrador em todos os
  apps**; exceções não se aplicam a ele.
- **OWNER/ADMIN global** sem vínculo: Administrador em tudo (como hoje).
- Papel padrão possível para membro: Editor ou Leitor (o Admin da org é o terceiro "padrão").
- Exceção por app: Administrador, Editor ou Leitor; pode subir ou descer em relação ao padrão (ex.: Leitor em tudo,
  Administrador no CRM). App sem exceção usa o padrão.
- App desinstalado continua guardando a exceção (reinstalar volta como estava).

### Regras por app

| App | Leitor | Editor | Administrador |
|---|---|---|---|
| Projetos | vê | vê | cria e edita projetos (hoje: quem gerencia a org) |
| Contatos | vê lista e ficha | cria e edita contatos | + exclui contato, renomeia/exclui marcador |
| CRM | vê quadro, ficha, histórico, tarefas | cria, edita, move, anota, anexa, tarefas, links de formulário; exclui a própria nota/tarefa | + funil, marcadores, exclui oportunidade e nota/tarefa alheia |
| Formulários | vê formulários e respostas | cria e edita, liga/desliga link aberto; exclui os seus | + exclui qualquer formulário e respostas |
| Roleta | vê e gira (o resultado **não** é salvo) | cria e edita; exclui as suas | + exclui qualquer |
| Retro | participa: cartões (escreve, edita os seus), votos, agrupar, ações, marcar ação feita | + cria retro e conduz as suas | + conduz/exclui qualquer |
| Poker | participa: vota | + cria sala e conduz as suas | + conduz/exclui qualquer |
| Quiz | participa: joga | + cria quiz, edita os seus, começa partida e conduz | + edita qualquer quiz, vê respostas, exclui |
| Anexos | vê/baixa | envia; exclui o que enviou | + exclui qualquer (segue o app do registro) |

- "Convidar" (link/PIN ao vivo): quem conduz ou Administrador do app.
- Apps `soon` só guardam o papel; nada a conferir.
- Mensagem de recusa única: "Você não tem permissão para fazer isso." (as mensagens atuais que citam "quem gerencia
  a organização" passam a dizer "administradores deste app").

### Dados

- `membros_organizacao.papel`: `ADMIN` | `EDITOR` | `LEITOR`. Vazio (vínculos antigos) = `EDITOR` — sem migração
  de dados.
- Campo novo `membros_organizacao.apps`: JSON `{ "<appId>": "ADMIN" | "EDITOR" | "LEITOR" }`, só as exceções; vazio
  = nenhuma. Ids desconhecidos são ignorados na leitura e recusados na gravação.

### Servidor

- `OrgAccess` ganha `appRoles` (papel efetivo em cada app); `requireOrgApp(session, orgId, app)` devolve também
  `appRole`. `canManage` continua significando "gerencia a org" (membros, loja, editar a org) e **sai dos apps**.
- Ajudantes em `orgs/access.ts`: `atLeast(role, min)` e `requireAppRole(access, min)` (lança a recusa).
- `Formulários` passa a usar `requireOrgApp` (hoje usa `requireOrgAccess`); `listFormTemplates` continua sem exigir o
  app instalado (o CRM usa), mas exige ser da org.
- Anexos: o papel vem do app do dono (`crm`, `contatos`, `formularios`).
- Ao vivo (`live/participants`, `live/share`): `canManage` vira "Administrador do app".

### Adicionar pela org

- `setOrgMember(token, orgId, { email, name?, role, apps })` (quem gerencia a org):
  - E-mail fora de `usuarios`: cria o cadastro (ativo, sem papel global, `nome` = o informado ou a parte antes do @,
    `criado_por` = quem adicionou) e manda **convite de primeiro acesso**: "<Fulano> adicionou você à organização
    <Org> no Zunogrid", botão para `#/redefinir-senha?primeiro-acesso=1` (o fluxo de código atual).
  - Já cadastrado e ativo: entra e recebe e-mail curto "Você foi adicionado à organização <Org>" com o link do app.
  - Cadastrado e **inativo**: recusa ("Este usuário está desativado. Fale com o administrador do Zunogrid.").
  - Falha no envio do e-mail não desfaz nada (log), como as menções do CRM.
  - Limite: no máximo **20 cadastros novos por dia por org** (contador em `_temporarios`); passou, recusa com
    mensagem clara. Membros já cadastrados não contam.
- Editar o vínculo (papel padrão, exceções) usa a mesma função; tirar da org (`removeOrgMember`) só apaga o vínculo.
- Quem gerencia a org não se rebaixa nem se tira se for o **último Admin** da org (evita org sem dono; OWNER/ADMIN
  global continua podendo tudo).
- `reinviteOrgMember(token, orgId, email)`: reenvia o convite a quem ainda não definiu senha (mesmo limite do
  `requestReset`: 30 s e 5/hora).
- `listOrgMembers` traz, além do que já traz: `apps` (exceções) e `pending` (ainda sem senha definida).
- A tela Usuários global continua: só OWNER/ADMIN global; desativar conta, papel global, Destravar.

### Front

- `Organization` ganha `appRoles: Record<AppId, AppRole>` (vem de `listOrganizations`, já calculado). Um hook
  `useAppRole(app)` dá o papel na tela; botões de criar/editar/excluir somem conforme a tabela acima.
- **Membros** (`#/o/:orgKey/membros`), mobile first:
  - Adicionar: e-mail, nome (opcional, para quem é novo) e papel padrão (Editor/Leitor/Admin).
  - Lista em cartões no celular, tabela a partir de `sm`: nome, e-mail, papel padrão, selo "N exceções",
    selo "Convite pendente" com "Reenviar".
  - Tocar no membro abre um painel (modal) com o papel padrão e a lista dos apps instalados, cada um com um
    `Select` "Padrão (Editor) / Administrador / Editor / Leitor". Admin da org: lista desabilitada com a explicação.
- Mock (`api/mock.ts`): mesmas regras; e-mail com `leitor` → padrão Leitor.

### Testes (servidor)

- Papel efetivo: padrão, exceção que sobe, exceção que desce, Admin da org ignora exceção, global sem vínculo,
  vínculo antigo vazio = Editor.
- Por app, pelo menos: Leitor recusado ao criar/editar/excluir; Editor exclui o seu e não o alheio; Administrador
  do app (sem ser admin da org) faz o que hoje é de quem gerencia; Leitor participa ao vivo (Quiz joga, Poker vota,
  Retro escreve/vota) e não cria sessão.
- Adicionar: cria cadastro + e-mail de convite, já cadastrado recebe aviso, inativo recusa, limite de 20/dia, último
  Admin não se rebaixa, membro comum não adiciona ninguém, admin de uma org não mexe em outra.

## Decidido na conversa

- Papel padrão com exceções por app (A).
- Leitor participa nos apps ao vivo, mas não cria nem conduz.
- Conferência dentro de cada app (A).

## Chamadas minhas (para conferir)

- Projetos: criar/editar fica com o Administrador do app (mantém o de hoje: membro comum não cria projeto).
- Roleta: Leitor gira, mas o resultado não é salvo (`saveWheel` grava nomes e resultados juntos).
- Leitor vê as respostas dos formulários (como membro comum vê hoje).
- Limite de 20 cadastros novos por dia por org; último Admin da org não se rebaixa.
- Já cadastrado também recebe e-mail ao ser adicionado.
- OWNER/ADMIN global é Administrador em tudo mesmo que tenha vínculo de Leitor numa org (o global vence).
- Direitos de "quem criou" (editar o próprio quiz, conduzir a própria retro/sala, excluir o próprio formulário)
  exigem ser pelo menos Editor: quem é rebaixado a Leitor perde isso, mas segue participando.
- Responsáveis do CRM e menções continuam aceitando qualquer membro da org, inclusive Leitor.

## Deixado para o builder

- Ordem de troca dos ~70 pontos (app por app, com teste de cada um).
- Texto final dos e-mails (no estilo dos atuais de `mail.ts`).
