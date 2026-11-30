# Zunogrid

Web app interno no **Firebase**: Hosting (front), Cloud Functions (back), Firestore (banco), Firebase Auth (login) e
Cloud Storage (anexos). Projeto `zunogrid`, região `southamerica-east1` (São Paulo). Até a branch `apps-script-final`
era Google Apps Script com planilhas; os dados não foram migrados (o Firebase começou vazio).

**Nome:** o produto se chama **Zunogrid** (antes, Smarthub). O nome antigo continua só por dentro, onde trocar
quebraria algo: pasta do repositório, pacotes `@smarthub/*` e chaves `smarthub.*` do `localStorage`.

## Stack

Monorepo com **pnpm** workspaces (`pnpm-workspace.yaml`). Não use npm/yarn.

| Pacote             | O que é                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `apps/web`         | React + Vite + TypeScript + Mantine. Build em `dist/web` (site do Hosting).              |
| `apps/server`      | Cloud Functions em TypeScript (Node 22). esbuild → `dist/functions/` (código + package.json). |
| `packages/shared`  | Tipos usados pelo front e pelo back (consumido direto do código-fonte `.ts`, sem build). |
| `apps/desktop`     | App de desktop (Electron) para Windows, macOS e Linux, que abre o site. Ver `apps/desktop/README.md`. |

Configuração do Firebase na raiz: `firebase.json`, `.firebaserc` e `firebase/` (regras do Firestore e do Storage).

## Comandos

- `pnpm dev` — front local no Vite, com respostas falsas de `apps/web/src/api/mock.ts` (`VITE_FIREBASE=1` usa o
  Firebase de verdade).
- `pnpm typecheck` — `tsc` em todos os workspaces.
- `pnpm test` — testes do servidor (bundle real + plataforma em memória).
- `pnpm build` — limpa `dist/`, builda web e server.
- `pnpm desktop` — abre o app de desktop (Electron) apontando para o site (`ZUNOGRID_URL` para outro);
  `pnpm desktop:dist` gera os instaladores do sistema atual em `dist/downloads`. Versões saem pela tag
  `desktop-v<versão>` (`.github/workflows/desktop.yml`: Windows, macOS e Linux, publica no **site de downloads**,
  `https://zunogrid-downloads.web.app`, alvo `downloads` do Hosting, de onde a página `#/app` e o atualizador
  automático leem). O Hosting tem dois alvos (`.firebaserc`): `app` (o Zunogrid) e `downloads`; os deploys do site
  usam sempre `hosting:app` (um deploy substitui o site inteiro: `--only hosting` apagaria os instaladores).
- `pnpm run deploy` — build + deploy de tudo pelo `scripts/firebase-deploy.mjs` (força IPv4: no WSL o IPv6 quebrado
  derrubava o upload do Hosting; e tenta de novo, reenviando só o que faltou). O GitHub Actions (`deploy.yml`) publica
  o site a cada push na `main` quando o segredo `FIREBASE_SERVICE_ACCOUNT` existe. `deploy:web`, `deploy:functions` e `deploy:rules` fazem uma
  parte só. Use `pnpm run deploy` (`pnpm deploy` é um comando nativo do pnpm).

## Regras de arquitetura (obrigatórias)

1. **Só `apps/server/src/platform` conhece o Firebase Admin SDK** (`firebase.ts`; `memory.ts` é a versão dos testes).
   O resto do server usa as interfaces de `platform/types.ts` por `platform()` (`platform/context.ts`). Banco: só
   `apps/server/src/db` (coleções via `defineTable`/`orgRepository`); arquivos: só `apps/server/src/storage`.
2. **O front fala com o back apenas por `apps/web/src/api`.** Componentes e hooks nunca usam o SDK do Firebase
   diretamente; chamam `api.<função>()` (Promise), `auth.*` (login) ou `watchVersion` (ao vivo). O SDK fica em
   `api/firebase.ts` (a configuração web do Firebase é pública; quem protege são as regras e o servidor).
3. **Uma Cloud Function para o front, `api`** (`apps/server/src/functions.ts`, callable), mais as agendadas `purgeApps`
   (de hora em hora; ver "Loja de aplicativos"), `chatTasks` (a cada 10 min; e-mails e limpeza do app Conversas) e
   `flowTick` (a cada minuto; envios do app Flow), não chamáveis de fora, e as HTTP `meetLink` (só a página do link
   `/r/<código>` das Reuniões, com a prévia og) e `flowHook` (`/hook/**`: webhook da uazapi e descadastro do e-mail do Flow). O front manda `{ name, args }` e a `api`
   chama `handlers[name]` (`apps/server/src/index.ts`). A identidade vem do token do Firebase Auth (só e-mail
   verificado), posta no contexto da chamada (`runCall`); o 1º argumento "token" das funções sobrou do Apps Script e
   é ignorado. **Qualquer visitante pode chamar qualquer nome**: toda função passa por `expose()` (`api/expose.ts`),
   valida as entradas (`api/validate.ts`) e exige sessão (`requireSession`) quando for dado protegido.
4. **O contrato front↔back vive em `packages/shared`** (`ServerApi`; o servidor implementa `ServerImpl`, a mesma
   coisa com Promises). Para expor uma função nova:
   1. declare a assinatura em `ServerApi` (`packages/shared/src/index.ts`);
   2. implemente no server e inclua no objeto `handlers` de `apps/server/src/index.ts` (tipado, então o compilador
      acusa se faltar);
   3. adicione o método em `apps/web/src/api/index.ts` e o mock em `apps/web/src/api/mock.ts`.
5. **Só dados serializáveis** cruzam a Function: primitivos, arrays e objetos simples. Datas viajam como string ISO;
   nada de `Date`, classes, `Map`/`Set` ou funções.
6. **Tudo é assíncrono no servidor.** Toda chamada ao banco, ao Storage, ao Auth ou a e-mail leva `await`: sem ele a
   Function pode terminar antes da gravação. Os testes acusam ("operação sem await").

## Mobile first (obrigatório)

O Zunogrid precisa funcionar bem no celular. Toda tela nasce para o celular e depois se amplia para telas maiores.

1. **Projete para 360px primeiro.** O estilo base é o do celular; telas maiores entram com breakpoints *min-width*
   (`{ base: ..., sm: ... }` nas style props do Mantine, `visibleFrom`/`hiddenFrom`, `@media (min-width: ...)` no
   CSS). Nunca escreva o desktop primeiro e "conserte" o celular com `max-width`.
2. **Nada de rolagem horizontal** de 320px para cima. Tabelas largas viram cartões/lista no celular ou ficam dentro de
   `Table.ScrollContainer`.
3. **Campos com fonte ≥ 16px** (abaixo disso o Safari do iOS dá zoom ao focar). O tema já põe `size: 'md'` como padrão
   em inputs e botões — não reduza para `sm`/`xs` em campos de formulário.
4. **Alvos de toque ≥ 44px** em telas de toque. Botões e inputs `md` (42px) atendem; ícones, links soltos, avatar e
   burger usam a classe utilitária `touch-target` (`apps/web/src/styles/global.css`), que só age em
   `pointer: coarse` e não muda o desktop.
5. **Nada que dependa de hover.** Toda ação precisa ser acessível por toque (tooltip é complemento, não a única forma
   de descobrir algo).
6. **Navegação:** no celular o `AppShell.Navbar` fica recolhido atrás do `Burger` (`collapsed: { mobile: !opened }`).
7. **Altura:** use `100dvh` (não `100vh`, que ignora a barra do navegador no celular).
8. **Verifique em 320px, 360px e 768px** além do desktop antes de dar uma tela por pronta: sem rolagem horizontal,
   campos ≥ 16px, alvos ≥ 44px (40px para o olho do `PasswordInput`, que fica dentro do campo).

O `viewport` é definido em `apps/web/index.html`.

## Front: UI

- Mantine é a biblioteca de UI; tema em `apps/web/src/theme.ts` (paleta `brand` = roxo da Spiriton, `cursorType:
  'pointer'` porque o Mantine 7+ não põe cursor de mãozinha por padrão).
- Fonte: **IBM Plex Sans** (400/500/600/700, subconjunto latin), embutida no `index.html` via
  `styles/fonts.css` (`@fontsource/ibm-plex-sans`, só woff2), servida com o app. Não use Google Fonts.
- Marca: `brand/zunogrid/` (logo escrito e isotipo; ver `brand/README.md`). No app: `Logo` e `Isotype`
  (`components/Isotype.tsx`). Fundo das páginas liso e neutro (`--zg-page-bg` em `styles/global.css`); nada de
  brilho/degradê roxo.
- Telas de login (`pages/auth/AuthLayout`): no celular só o formulário; a partir de 62em, painel da marca à
  esquerda (roxo profundo, frases que se escrevem — `Typewriter`, respeita "reduzir movimento") e formulário à
  direita.
- **Rodapé em toda tela** (`components/legal/AppFooter`): "Empowered by Spiriton" (link para o site) · Privacidade ·
  Termos de uso, discreto e no fim da página (não fixo). Já está em `GridPage`, `AuthLayout`, `PublicFormPage`,
  editor de formulário e Kanban (pela `GridPage`); layout novo com `AppShell` próprio precisa incluí-lo. Política e Termos
  abrem num modal (não trocam de rota: não perde formulário preenchido e funciona no iframe). Textos em
  `components/legal/texts.tsx` — **rascunho, falta revisão jurídica**; ao mudar o que o sistema coleta ou com quem
  compartilha, atualize os textos e `LEGAL_UPDATED_AT`. O quadro do CRM (`BoardViewport`) desconta o rodapé e a margem de baixo
  do conteúdo ao calcular a altura (não use "o que sobra abaixo no documento": a `GridPage` estica o conteúdo).
- Ícones: `@tabler/icons-react` (o padrão do Mantine). Não desenhe SVG de ícone à mão.
- **Layout quadrado e em largura total** (preferência do time): `defaultRadius: 'xs'` no tema; cards, modais e
  popovers com `radius="sm"` (não use `md`/`lg`/`xl` em blocos; círculo só em avatar e bolinhas). Telas ocupam a
  largura toda: `GridPage` é sempre `fluid` (sem `size`), nada de `maw` limitando a página; grades ganham colunas
  em telas largas (`xl`). Exceção: a página pública do formulário fica estreita (leitura).
- Tema claro é o padrão; o usuário alterna com `ColorSchemeToggle` e a escolha fica em `localStorage`
  (`smarthub.color-scheme`). O script inline em `apps/web/index.html` aplica o tema salvo antes do React montar —
  se mudar a chave, mude nos dois lugares.

## Front: rotas e autenticação

- Roteamento com `createHashRouter` (react-router) em `apps/web/src/router.tsx`: as rotas vivem no fragmento
  (`#/login`, `#/organizacoes`, `#/o/ACME/projetos/SHV`), herança do Apps Script mantida para os links já enviados.
- **Rota padrão é `#/login`.** `GuestOnly` manda quem já está logado para `#/organizacoes`; `RequireAuth` manda anônimos
  para `#/login`.
- Telas de auth (`apps/web/src/pages/auth/`): login (só e-mail e senha, **conferidos pelo servidor**:
  `auth.loginWithPassword` chama `signInWithPassword`, que devolve um custom token, e entra no Firebase Auth com
  `signInWithCustomToken`; o login com Google foi retirado de propósito; aviso fixo da mudança até
  `LOGIN_NOTICE_UNTIL`), `esqueci-senha` (pede código de 6 dígitos por e-mail) e `redefinir-senha` (código + nova
  senha; o servidor confere o código e grava a senha).
  Não há cadastro aberto: usuários são cadastrados na tela **Usuários** (`#/usuarios`, OWNER/ADMIN global, pelo menu
  do avatar) ou por quem gerencia uma org, em Membros (convite por e-mail), e o **primeiro acesso** usa o mesmo fluxo de redefinição (`?primeiro-acesso=1`), que cria a conta no Auth.
- Sessão: o Firebase Auth guarda o login no navegador; ao abrir, `auth.restoreSession` espera o Auth e chama
  `getSession` (cadastro ativo em `usuarios`). Sem cadastro ativo, desloga.
- Mock do dev (`src/api/mock.ts`): senha `senha1234` para qualquer e-mail, código `123456`; a mesma escala de
  bloqueio do servidor (`api/mock-login.ts`).
  Papel global pelo e-mail: contém `membro` ou `leitor` → MEMBER, contém `admin` → ADMIN, senão OWNER; e-mail com
  `leitor` é Leitor em toda org (para ver as telas sem botões).
- Funções protegidas recebem um "token" como 1º argumento (ignorado pelo servidor). Se o servidor responder `SESSION_EXPIRED_MESSAGE`
  (`packages/shared`), o wrapper de `src/api` avisa o `AuthProvider` (`onSessionExpired`), que desloga e volta ao login.

## Organizações > Apps (estilo Odoo)

- Hierarquia: **Organização > Apps** (Kanban, Contatos, CRM, Flow, Formulários, Roleta, Retrospectiva, Planning Poker, Quiz, Produtos, Financeiro, RH, Desempenho, Agenda, Documentos, Conversas, Reuniões, OKRs, Assinar).
  Fluxo: `#/organizacoes` → `#/o/:orgKey` (lançador de apps da org) → `#/o/:orgKey/<app>`. O app Kanban (id
  `projetos`) lista os projetos (`#/o/:orgKey/projetos`) e abre o quadro de cada um em `#/o/:orgKey/projetos/:projectKey`;
  criar e editar projetos é do Administrador do app.
  `#/o/:orgKey/membros` gerencia quem participa; `#/o/:orgKey/aplicativos` é a loja de apps. Quem só está em uma org (e não é OWNER/ADMIN global) pula direto
  para ela.
- **Catálogo de apps** em `packages/shared` (`APPS`: id, nome, descrição, categoria (`APP_CATEGORIES`), texto e
  lista do "Saiba mais", `status: 'ready' | 'soon'`). App `soon` aparece no lançador e abre `apps/ComingSoonPage`.
  **Org nova nasce sem nenhum app**: a org guarda os **instalados** (`apps_instalados`, com `apps_modelo = 2`). Orgs de
  antes desta regra (sem `apps_modelo`) seguem pelo modelo antigo, `apps_desligados` (app novo aparecia instalado),
  até a primeira gravação na loja, que migra mantendo os mesmos apps (`enabledApps`, `orgs/access.ts`).
- **Loja de aplicativos** (`#/o/:orgKey/aplicativos`, `apps/AppStorePage`): categorias e filtro instalados/não
  instalados na barra lateral (selects no celular), busca, cards com Instalar/Abrir, "Saiba mais" e ⋮ → Desinstalar.
  Todo membro vê a loja; instalar/desinstalar (`setOrgApps`, trava `apps.<org>`) é de quem gerencia a org.
  **Desinstalar agenda a remoção dos dados** em `APP_REMOVAL_DAYS` (30) dias (`apps_remocao`, JSON `{app: ISO}`;
  `Organization.appRemovals`): no prazo o app some do menu, ninguém acessa os dados e **reinstalar devolve tudo**;
  vencido o prazo, a Function agendada `purgeApps` (`orgs/purge.ts`, `runPurge`) apaga em lotes os documentos, os
  anexos (`anexos/<org>/<app>/` inteiro) e os canais ao vivo daquele app naquela org, retomando na rodada seguinte se
  o tempo acabar; ao terminar, tira a remoção e a exceção de papel do app nos vínculos. Reinstalar com o prazo
  vencido é recusado até a limpeza acabar. App que já estava desligado no modelo antigo não entra em remoção (os
  dados tinham ficado prometidos). A confirmação da loja mostra a data e o que será apagado (`APP_DATA_SUMMARY`,
  `APP_DEPENDENTS` no shared). Telas de app passam pelo `AppGate` (inexistente ou não instalado → aviso). Todo
  membro vê todos os apps instalados; o que faz em cada um vem do papel (abaixo). Lançador vazio: quem gerencia vê
  o atalho para a loja.
- **Nas regras dos apps abaixo**, "qualquer membro cria/edita" quer dizer **Editor** (o Leitor só vê, salvo ao vivo) e
  "quem gerencia" quer dizer **Administrador do app**.
- **App Kanban** (id `projetos`, o "Jira" do Zunogrid; `apps/web/src/apps/kanban`, `apps/server/src/kanban`,
  `packages/shared/src/kanban.ts`; design em `docs/superpowers/specs/2026-11-29-kanban-design.md`; coleções
  `kanban_itens`, `kanban_comentarios`, `kanban_historico`): cada projeto é um quadro com itens `<CHAVE>-<n>` (número
  sob a trava `kanban.<projeto>`; a chave do item sai da chave atual do projeto). **Configuração no próprio projeto**
  (`projetos.kanban_colunas`/`kanban_tipos`/`kanban_marcadores`, JSON; padrão gravado na 1ª abertura): colunas com
  categoria `TODO | DOING | DONE`, tipos com nível `EPIC | STANDARD | SUBTASK` (Épico, História, Tarefa, Bug, Subtarefa)
  e marcadores. Só o nível STANDARD vai para as colunas; épicos têm a aba própria (progresso) e subtarefas aparecem no
  cartão do pai (contador) e na ficha. Item: tipo (troca só no mesmo nível), status (só muda por `moveKanbanItem`, que
  põe `ordem` = média dos vizinhos e grava `concluido_em` ao entrar em DONE), prioridade, responsável/relator,
  marcadores, épico, pai (só subtarefa; subtarefa não tem subtarefa), pontos, prazo, descrição; histórico das mudanças;
  comentários com `@menção` (e-mail, como no CRM); anexos com dono `projetos`. Telas: quadro (arrastar no desktop com
  o `useBoardDrag`/`BoardViewport` do CRM — soltar põe no fim da coluna; "Mover" no menu do cartão; uma coluna por vez
  no celular; concluídos há mais de 14 dias saem do quadro), lista com filtros e ordenação, épicos, ficha em
  `…/itens/<CHAVE-n>` (campos à direita a partir de 62em) e `…/configuracoes`. Papéis: Leitor vê; Editor cria, edita,
  move, comenta e exclui o item que criou; Administrador configura e exclui qualquer item; coluna com itens e tipo em uso
  não saem da configuração (marcador sai dos itens). Desinstalar apaga itens, comentários, histórico, anexos e projetos.
- **App OKRs** (`apps/web/src/apps/okrs`, `apps/server/src/okrs`, `packages/shared/src/okrs.ts`; design em
  `docs/superpowers/specs/2026-11-29-okrs-design.md`; coleções `okr_ciclos`, `okr_objetivos`, `okr_krs`,
  `okr_checkins`; id do app `okrs`): roadmap executivo. **Ciclos** (nome, início e fim; Administrador do app cria e
  edita, exclui só vazio). **Objetivos** por ciclo, com nível `COMPANY | TEAM | PERSONAL` (time em texto), dono,
  **alinhamento** (`pai_id`: objetivo de nível acima, de qualquer ciclo; sem ciclos na cadeia) e **iniciativas** (lista
  de tarefas, JSON). **Resultados-chave** (até 10 por objetivo): medida `NUMBER | PERCENT | CURRENCY | MILESTONE`,
  inicial → meta (meta abaixo do inicial = reduzir), atual, unidade, dono, confiança. **Check-in** (qualquer Editor):
  valor, confiança (`ON_TRACK | AT_RISK | OFF_TRACK`) e nota; o KR guarda o último. Progresso (`krProgress`,
  `objectiveProgress`, `cycleElapsed` no shared, iguais no front e no servidor): KR entre 0 e 1, objetivo = média, e a
  barra mostra o "esperado" (fração do ciclo já passada). Editar/excluir objetivo e KR: quem criou, o dono do objetivo
  ou o Administrador. Telas: `#/o/:org/okrs` (ciclo atual pela data, lembrado em `smarthub.okrs.cycle.<org>`; abas
  Objetivos, em árvore pelo alinhamento, e Roadmap, os ciclos lado a lado a partir de 62em) e `#/o/:org/okrs/:id`.
- **App RH** (`apps/web/src/apps/hr`, `apps/server/src/hr`, `packages/shared/src/hr.ts`; coleções `rh_pessoas`,
  `rh_ausencias`, `rh_catalogo`; id do app `rh`; rotas `rh` (Pessoas), `rh/organograma`, `rh/projetos`,
  `rh/ausencias`, `rh/estrutura` (só Administrador), e a ficha em página inteira `rh/pessoas/:id` e
  `rh/pessoas/novo` / `…/:id/editar`): **Pessoas** (diretório: cargo, departamento e filial do catálogo — `area` em
  texto sobrou das fichas antigas —, gestor, admissão, aniversário **só MM-DD**, telefone, local, contrato — contrato só
  para o Administrador do app; e-mail de login liga a ficha ao usuário: "eu" e o gestor que aprova; desligados com
  data). **Estrutura** (`rh_catalogo`, `tipo` DEPARTMENT com `pai_id`/`lider_id`, BRANCH, SKILL = sugestões): em uso não
  sai. **Perfil profissional** (JSON `perfil`: resumo, skills com nível 1–4, formação, experiência, links só `https://`;
  todos veem) e **dados pessoais** (JSON `pessoal`: e-mail/telefone pessoais, endereço com CEP pela ViaCEP, contato de
  emergência; só a pessoa e o Administrador): a própria pessoa edita os dois (`saveHrSelf`, até Leitor); o Administrador
  edita tudo em `saveHrPerson`. **Currículo e documentos**: anexos com dono `rh` (registro = pessoa); veem a pessoa, quem
  está acima dela no organograma e o Administrador; enviam e apagam a pessoa e o Administrador. **Projetos** (JSON
  `alocacoes`: projeto do Kanban, papel, dedicação %): aba com o time de cada projeto (FTE) e quem passa de 100%.
  **Organograma** em mapa mental (esquerda → direita, linhas em CSS, ramos recolhem, busca abre o caminho, zoom pelo
  `zoom` do CSS lembrado em `smarthub.rh.chart.zoom`) pelo `gestor_id` (sem ciclo), aniversariantes e tempo de
  casa do mês, e **Ausências** (Férias, Folga, Atestado, Licença, Outro): a pessoa pede as próprias (qualquer membro com
  ficha, até Leitor), o **gestor dela** (pela ficha) ou o Administrador aprova/recusa; lançada pelo Administrador já
  entra aprovada; quem pediu (ou o Administrador) cancela até terminar. Aprovadas aparecem para todos; pendentes e
  recusadas só para a pessoa, quem pediu e quem decide; **motivo sensível** (atestado, licença) vira `AUSENTE` sem nota
  para os outros. Busca por ano (`ano_inicio`/`ano_fim`, igualdade no Firestore). Textos legais citam o que o RH guarda.
- **App Desempenho** (`apps/web/src/apps/performance`, `apps/server/src/performance`, `packages/shared/src/performance.ts`;
  coleções `desempenho_ciclos`, `desempenho_avaliacoes`, `desempenho_feedbacks`, `desempenho_pedidos`; id do app
  `desempenho`; **precisa do RH**: as pessoas e os gestores vêm das fichas, e sem o RH a tela avisa e o servidor
  recusa). **Ciclos 180°** (Administrador do app cria e muda a etapa: DRAFT → GOALS → REVIEW → CLOSED; sair do rascunho
  cria a avaliação de cada pessoa ativa, id `<ciclo>_<pessoa>`, e avisa por push; não volta a rascunho; pilares não
  mudam a partir da avaliação). Escala de 4 conceitos (`PERF_RATINGS`: Supera, Atende, Abaixo do esperado,
  Insatisfatório) nos **pilares** do ciclo e nas **metas** que a própria pessoa define na etapa de metas (até 6; o
  gestor ajusta). Autoavaliação (a pessoa) e avaliação do gestor (o gestor direto pela ficha; sem gestor, o
  Administrador), com rascunho e "Enviar" (não muda mais; exige todos os conceitos e o geral). **Sigilo** (no
  servidor, `toReview`): a autoavaliação aparece para os outros só depois de enviada; a do gestor aparece para a
  pessoa só com o ciclo encerrado; quem vê a avaliação: a pessoa, os gestores acima dela e o Administrador.
  **Feedback** (qualquer membro, até Leitor; não para si): elogio, ponto de melhoria (sempre privado) e **Client
  input** (a partir de Editor; nome e empresa do cliente); privado = a pessoa, quem escreveu, os gestores acima e o
  Administrador; público = todos, na ficha. **Pedidos de feedback** (até 10 pessoas com login; quem foi convidado
  responde uma vez ou dispensa). Telas: `desempenho` (o que falta fazer, pedidos para mim), `desempenho/ciclos`,
  `…/ciclos/:id` (etapas, andamento, distribuição dos conceitos), `…/avaliacoes/:id`, `…/feedbacks`; e a aba
  Desempenho na ficha do RH (`getPerfPerson`).
- **App Flow** (`apps/web/src/apps/flow`, `apps/server/src/flow`, `packages/shared/src/flow.ts`; coleções `flow_canais`,
  `flow_fluxos`, `flow_leads`, `flow_bloqueios`; id do app `flow`): automações por canais; hoje, **prospecção ativa**.
  **Canais** (só o Administrador do app): WhatsApp **não oficial pela uazapi** (`flow/uazapi.ts`, interface
  `WhatsAppProvider` para outros provedores; servidor `https://…` sem endereço interno, `cleanServerUrl`, e o token
  da instância, que fica só no servidor — a tela vê `…1234`) ou **e-mail** (Resend; o canal guarda `remetente` (nome no "De", padrão o da org; `Email.fromName`, o
  endereço segue o de `MAIL_FROM`), `responder_para` (padrão quem criou o fluxo), `assinatura` e o visual: `layout` SIMPLE (como escrito
  por uma pessoa) ou BRAND (logo PNG/JPEG em `logo`, servido em `/hook/logo/<canal>/<versão>` porque o Gmail não mostra
  data URL; `cor`; `rodape`) e a imagem da assinatura (`assinatura_img`, cartão até 1200 px, em `/hook/assinatura/…`; sem
  assinatura em texto, não entra a padrão), montado por `flowEmailHtml` no shared (mesmo HTML na prévia do canal e no envio); nos
  textos `**negrito**`, `[texto](url)` e `[botão: Texto](url)`; link e `List-Unsubscribe` de descadastro assinados por HMAC). Salvar/"Conferir conexão" lê `/instance/status` e
  aponta o webhook da instância (`/webhook`, eventos `messages`, sem `wasSentByApi` nem grupos) para
  `<APP_URL>/hook/flow/<canal>/<segredo>`. HTTP de fora pela plataforma (`platform().http`; nos testes,
  `env.state.http.handler` faz a uazapi falsa). **Fluxo**: jornada (`etapas`: 1ª mensagem + follow-ups com
  `waitDays`, até 5 variações sorteadas, `{{nome}}`/`{{primeiro_nome}}`/`{{empresa}}` e `{a|b}`, inclusive com campo dentro da opção; nome igual ao da empresa = sem `{{primeiro_nome}}`; `renderFlowText`),
  ritmo (`ritmo`: pessoas novas por dia, intervalo em minutos ±20%, dias e horas de Brasília, dias para encerrar sem
  resposta) e quem mais é avisado. **Público** (`addFlowLeads`): lista colada (`parseFlowList`; telefone sem DDI vira
  +55), Contatos por marcador ou CRM por etapa/marcador (o contato da oportunidade); sem repetir no fluxo e sem quem
  está no "Não contatar". **Envio** (`flowTick`, `runFlowTick`, trava `flow.<id>`): por rodada, no máximo uma mensagem
  por fluxo: o follow-up vencido mais antigo ou a próxima da fila, sorteados entre si (com 3+ follow-ups vencidos, eles primeiro); no WhatsApp o intervalo e o limite do dia valem por número (`flow_canais.proximo_envio`, `limite_dia` com padrão `FLOW_CHANNEL_DAILY`, `enviados_dia`), somando os fluxos, e a **rotina de gente** (`humanRoutine`, `flowHumanDay`/`inHumanRoutine`: início e fim sorteados por dia, almoço, pausa longa 1 em 7) é sorteada pelo canal e pela data (a fila anda por número, `fila_pos`, id
  `<fluxo>_<ordem>`; `proximo_seguimento` evita ler as pessoas à toa); na 1ª mensagem confere o número
  (`/chat/check`, guarda o `wa` que o WhatsApp devolveu) — sem WhatsApp = "Falhou". **Parecer gente** (Ritmo, só WhatsApp): "digitando…" pelo tamanho do texto (`typingMs`, 4–15 s: abaixo do aluguel de 30 s da trava), `saveToPhone` salva na agenda (`/contact/add`, "nome · empresa") antes da 1ª mensagem e `waLabels` põe a etiqueta do Business "Prospecção" e, na resposta, "Respondeu" (`FLOW_WA_LABELS`, criadas se faltarem; número comum segue sem); melhor esforço, nunca impede o envio. O `flowTick` roda os canais em paralelo (fluxos do mesmo canal em fila). Canal desconectado (401) pausa o
  fluxo e avisa quem criou; fora do ar/429 tenta em 5 min; `FLOW_LIMITS.failPause` (3) envios seguidos com erro (sem contar
  "sem WhatsApp") pausam o fluxo e devolvem essas pessoas (`falhas`, `pauseOnFailures`: conta restrita por spam não queima a lista). **Resposta** (webhook): quem está em andamento naquele canal
  vira "Respondeu" (sai da jornada), avisa (`notify`, tipo `flow`) quem criou e a lista do fluxo e, se veio do CRM,
  vira nota na oportunidade; "sair"/"parar" (`FLOW_OPT_OUT`) → `flow_bloqueios` da org. Papéis: Leitor vê; Editor
  cria fluxos e mexe nos seus; Administrador mexe em todos, nos canais e no "Não contatar". "Enviar teste" manda a 1ª
  mensagem para um número/e-mail sem mexer no fluxo. Mock: `api/mock-flow.ts` (não manda nada; iniciar "envia" na hora;
  o teste avisa que é demonstração — para testar de verdade: Functions publicadas e `VITE_FIREBASE=1 pnpm dev`).
  **Contatos e CRM** (`crm` do fluxo, `FlowCrmSettings`; aba "CRM e Contatos"): `saveContacts` liga cada pessoa a um
  contato (`automationUpsertContacts` em `contacts/service.ts`: acha pelo telefone com DDI ou e-mail, senão cria, com a
  empresa como contato EMPRESA) com o marcador `Flow: <nome>` (`flowContactTag`); o resultado põe "Flow: respondeu",
  "Flow: sem resposta" ou "Flow: não contatar" (`FLOW_RESULT_TAGS`). `replyStageId`: ao responder, cria a oportunidade
  nessa etapa (`automationCreateDeal` em `crm/service.ts`: contato, responsável = quem criou o fluxo, origem
  `Flow: <nome>`, meio WhatsApp/E-mail, roteiro da etapa) ou move a que a pessoa já tem (`automationMoveDeal`; fechada
  não reabre), com a resposta como nota; fluxo novo já vem com a 1ª etapa em andamento. `finishAction`: sem resposta no
  fim, a oportunidade vai para os Adormecidos (padrão), vira perdida ou fica (fluxo antigo com `finishLost` = perdida). Lead guarda `contato_id`/`oportunidade_id`; o bloco "Flow" na ficha do contato e
  da oportunidade vem de `getFlowActivity` (`apps/flow/FlowActivityCard`).
- **App Agenda** (`apps/web/src/apps/agenda`, `apps/server/src/agenda`, `packages/shared/src/agenda.ts`; coleções
  `agenda_eventos` e `agenda_convites`; id do app `agenda`): eventos com horário (ISO) ou dia inteiro (AAAA-MM-DD, fim
  inclusivo), local, descrição, lembrete (`AGENDA_REMINDERS`), privado e, opcional, uma sala das Reuniões criada junto
  (`withMeeting`, avulsa). **Participantes** (JSON `participantes`): da org (pelo cadastro) ou **de fora** (e-mail),
  cada um **obrigatório ou opcional**, com resposta (`PENDING | ACCEPTED | TENTATIVE | DECLINED`), recado e
  **sugestão de horário** (`proposeAgendaTime`; quem organiza aplica com "Usar este horário"). Mudar o horário volta as
  respostas para "sem resposta" e soma `sequencia` (o `SEQUENCE` do .ics). **Índice** `agenda_convites` (id
  `<evento>_<chave>_<mês>`): uma linha por pessoa da org (quem organiza e convidados) por mês que o evento toca, para
  achar a agenda de alguém só por igualdade (`org_id`, `email`, `mes`), refeito a cada gravação; a linha do 1º mês leva
  o `lembrete` (janela de 10 min em UTC) e a `chatTasks` manda o push (`runAgendaReminders`, tipo `agenda`; quem
  recusou não recebe). **Conflito**: `checkAgendaConflicts` antes de salvar (eu + convidados da org; quem recusou não
  conta); a tela mostra e deixa "Marcar mesmo assim". **Ver a agenda de outra pessoa** da org (seletor "Agenda de");
  privado aparece como "Ocupado" (`busyOnly`, sem detalhes) para quem não participa (o Administrador do app vê).
  Avisos: convite, mudança de horário e cancelamento para os convidados da org (central + push); respostas e
  sugestões para quem organiza; convite, mudança e cancelamento também por **e-mail com o `.ics` anexado** (externos
  sempre; quem é da org, com o botão "Responder no Zunogrid", salvo se desligou "Convites da Agenda" em `#/notificacoes`:
  `NotificationPrefs.agendaEmail`, coluna `email_agenda` de `notificacoes_prefs`) (`method=REQUEST`/`CANCEL`,
  `buildIcs` no shared; anexos do e-mail em `Email.attachments`). Na tela: "Baixar .ics" (PUBLISH) e link do Google
  Agenda (`googleCalendarUrl`). Papéis: Leitor vê e responde aos convites; Editor cria; quem organiza ou o
  Administrador do app edita e cancela. Telas: semana (≥ 62em), mês e lista (padrão no celular); `?evento=<id>` abre o
  evento (link das notificações).
- **App Contatos** (`apps/web/src/apps/contacts`, `apps/server/src/contacts`): pessoas e empresas da org (coleções
  `contatos` e `marcadores_contato`). Qualquer membro lê, cria e edita; excluir contato e renomear/excluir marcador
  é de quem gerencia. A listagem não traz foto nem notas (pesam); a ficha busca o contato completo
  (`getContact`). CPF/CNPJ são validados (dígitos verificadores) no front e no servidor e guardados só com dígitos.
  Marcadores vão como **nomes** no `ContactInput`; o servidor reaproveita (sem diferenciar maiúsculas) ou cria.
  O CEP preenche o endereço pela ViaCEP, chamada direto do navegador; se falhar, a pessoa preenche à mão.
  Lista: tabela com colunas escolhidas (`smarthub.contacts.columns`) no desktop, cards no celular.
  Além do telefone principal: `extraPhones` (até 5, com rótulo; coluna `telefones` em JSON), `instagram` (só o
  usuário, sem @) e `followers`.
- **App CRM** (`apps/web/src/apps/crm`, `apps/server/src/crm`; fases em `docs/roadmap-crm.md`): oportunidades
  ("deals" no código) num funil de etapas por org (coleções `crm_etapas`, `crm_oportunidades`, `crm_historico`,
  `crm_marcadores`, `crm_tarefas`). O funil padrão nasce na primeira abertura (`getCrmBoard`, que traz etapas, oportunidades,
  marcadores e pessoas numa chamada só). Tipos de etapa: `SLEEPING` (adormecidos, fora do total), `OPEN`, `WON` e
  `LOST` (fixos, no fim). Receita em **centavos** (inteiro). Probabilidade vazia = a da etapa. A etapa só muda por
  `moveDeal` (registra no histórico; perder exige motivo); `updateDeal` ignora `stageId`. Responsáveis: membros da
  org e quem está usando. Qualquer membro cria, edita, move e anexa; excluir oportunidade, configurar o funil e
  mexer em marcadores é de quem gerencia. Quadro: colunas com arrastar no desktop (≥ 62em; `useBoardDrag`, por eventos de ponteiro, não o
  arrastar nativo: cartão flutuante inclinado, coluna de destino destacada, espaço onde o cartão vai cair e rolagem
  automática do quadro e da coluna perto das bordas; Esc cancela), uma etapa por
  vez no celular; todo card tem o menu "Mover" (toque/teclado). Prioridade em estrelas (0–3, `setDealPriority` direto do
  card). Ficha em página inteira: barra de controle presa no topo (caminho, Salvar, Ganha/Perdida, etapas em setas
  — `StageBar`), campos com rótulo ao lado (`components/FieldRow`) e o Histórico numa coluna à direita (≥ 75em). No desktop o quadro (`BoardViewport`) ocupa a tela até o rodapé, cada coluna rola
  por dentro e há um mini-mapa (estilo Jira) quando as colunas passam da largura. Barras de rolagem discretas: classe
  `soft-scroll` (`styles/global.css`).
  **Tarefas** (fase 2): título, tipo, responsável e prazo (AAAA-MM-DD, "hoje" no fuso do Brasil: `todayInBrazil`).
  Qualquer membro cria, edita e conclui; excluir é de quem criou ou de quem gerencia; concluir vai para o histórico.
  **Roteiro**: cada etapa guarda tarefas-modelo (coluna `tarefas` em JSON de `crm_etapas`); ao entrar na etapa
  (criar ou mover), a oportunidade ganha as que ainda não tem em aberto, com o primeiro responsável e prazo "+N
  dias". Mover com tarefa aberta só avisa (`OpenTasksModal`), não bloqueia. No quadro, o contador de tarefas do cartão abre as tarefas em aberto como sub-cartões (`CardTasks`), com
  concluir ali mesmo; quais cartões estão abertos fica em `smarthub.crm.expanded.<org>`, e as tarefas vêm de
  `listCrmTasks` numa chamada só, quando o primeiro cartão abre (rebusca só se o nº de abertas de um cartão mudar).
  `#/o/:orgKey/crm/tarefas` lista as
  tarefas em aberto da org (Minhas/Todas, por prazo). **Menções**: `@Nome` na nota (`apps/crm/mentions.tsx`); o
  front manda os e-mails citados em `addDealNote` e o servidor confere que são da org e avisa cada um por e-mail
  (`sendEmail`), sem desfazer a nota se o envio falhar.
  **Formulários na oportunidade**: aba Formulários da ficha gera um **link individual** de um formulário do app
  Formulários (abaixo): guarda **cópia** dele, vale de 1 a 90 dias, é respondido uma vez; os arquivos viram anexos
  da oportunidade e os responsáveis recebem e-mail.
- **App Formulários** (`apps/web/src/apps/forms`, `apps/server/src/forms`, `packages/shared/src/forms.ts`; coleções
  `formularios`, `formularios_links`, `formularios_respostas`), estilo Google Forms: lista, editor em cartões
  (pergunta ativa abre os controles; 15 tipos, inclusive CPF/CNPJ, arquivo, escala linear, classificação em
  estrelas e as duas grades: linhas em `rows`, colunas em `options`; a resposta da grade vai com `grid` por linha),
  **tema** (cor de destaque de `FORM_COLORS` e fundo neutro ou na cor; `themeVars` troca a cor principal do Mantine
  só dentro do formulário) e **capa** (imagem 4:1 reduzida no navegador até 45 mil caracteres, coluna `capa`; o
  link individual do CRM usa o tema e a capa do formulário de origem), Visualizar, Compartilhar e aba
  Respostas (resumo com barras, uma a uma, CSV com `;` e BOM). Qualquer membro cria e edita; excluir formulário é
  de quem criou ou de quem gerencia; excluir resposta é de quem gerencia. Formulários padrão (Demonstração,
  Contrato) nascem na primeira listagem. Cada formulário tem um **link aberto** (desligado ao nascer;
  `setFormAccepting`), com várias respostas. Respostas dos links individuais do CRM também entram em
  `formularios_respostas` (com `oportunidade_id`). `listFormTemplates` exige o app instalado, inclusive para o CRM: sem
  Formulários, a aba da oportunidade mostra os links já enviados mas não envia novos; sem Contatos, o CRM não lista
  nem grava contato (o que estava gravado fica).
  **Links públicos**: `<APP_URL>/#/formulario/<token>` (64 hex), do link aberto (`formularios.token`) ou individual
  (`formularios_links.token`); links antigos `?formulario=<token>` viram `#/formulario/<token>` (`PublicFormPage`,
  fora dos guardas de login; campos em `apps/forms/FormFields`, também usados na
  pré-visualização). Rodapé da página pública (`FormChrome`/`FormFooter`, no
  espírito do Google Forms): aviso para não enviar senhas, quem criou, "Denunciar" (e-mail para o atendimento da
  Spiriton) e a marca. `getPublicForm`, `uploadPublicFormFile` e `submitPublicForm` são **públicas** (sem sessão):
  só o token dá acesso, e a página não recebe nada além do formulário e do nome/logo da org. Tokens ficam em texto
  puro (o link precisa poder ser copiado de novo). Arquivos do link aberto: anexos com dono `formularios`
  (registro = id do formulário), no máximo 60 por hora por formulário (contador em `_temporarios`), cada um usável em uma
  resposta só; saem com a resposta ou o formulário (ninguém exclui solto). Arquivo enviado e nunca usado numa
  resposta fica no Storage (órfão).
- **App Documentos** (`apps/web/src/apps/docs`, `apps/server/src/docs`, `packages/shared/src/docs.ts`; coleções
  `docs_itens`, `docs_conteudo`, `docs_atualizacoes`; id do app `documentos`): o "Drive" da org; a fase 1 é o
  **Zuno Docs** (páginas no estilo Notion, editor por blocos **BlockNote** 0.57, versão exata). Árvore de páginas
  com subpáginas (`docs_itens`, `tipo` DOC; Show/Sheet/pastas entram depois como outros tipos) em duas seções:
  **Organização** e **Privado** (`privado = SIM`: só quem criou vê, nem Administrador do app nem OWNER global;
  "não é sua" = "não existe"). Subpágina fica na seção do pai; levar ao Privado exige ter criado a subárvore toda;
  Editor exclui só se a subárvore for toda sua (Administrador do app exclui qualquer uma da org). Ordem entre irmãos
  em `ordem` (texto com zeros, renumerado ao mover). Mudanças na árvore sob a trava `docs.arvore.<org>`.
  **Edição simultânea por Yjs sem WebSocket** (`docs/sync.ts`, `apps/docs/docSync.ts`): o front junta as mudanças a
  cada ~400 ms e manda `pushDocUpdate` (uma chamada por vez, com novas tentativas); o servidor confere o formato
  (`Y.decodeUpdate`), dá o `seq` sob a trava `docs.<item>`, grava em `docs_atualizacoes` e troca a versão do canal
  `live/docs.<item>` (versão = último `seq`); a tela escuta o canal (`watchDocChannel`) e chama `pullDocUpdates`.
  Passando de 100 soltas (ou do tamanho), junta tudo em `docs_conteudo.estado` (`Y.mergeUpdates`); quem ficou para
  trás recebe o estado inteiro. Limites em `DOCS_LIMITS` (estado até 900 mil caracteres em base64: página maior é
  recusada com aviso para dividir em subpáginas). Cursores: o awareness local vai por `setDocCursor` (no máximo
  1×/s) para `cursores` do mesmo canal (nome e posição, sem texto; somem em 25 s; o canal leva `dono`, gravado só ao criar/mover a página, sob a trava da árvore, ou ao abri-la se faltar; vazio = página da org, preenchido = só o dono lê; a regra fecha o canal `docs.*` sem esse campo) e o front os põe como estados
  remotos do awareness. Título e ícone ficam fora do Yjs (`updateDocItem`, último a gravar vence). Imagens são
  anexos com dono `documentos` (`zuno-file:<id>` no bloco, `resolveFileUrl` baixa pela Function); só blocos de
  imagem (arquivo/áudio/vídeo fora do esquema). Bloco **Sumário** (`tocBlock.tsx`, no menu `/`). Mock: tudo no
  `localStorage` e as abas do mesmo navegador conversam por `BroadcastChannel` (abra a mesma página em duas abas).
- **App Conversas** (`apps/web/src/apps/chat`, `apps/server/src/chat`, `packages/shared/src/chat.ts`; design em
  `docs/superpowers/specs/2026-11-29-conversas-design.md`; coleções `chat_conversas`, `chat_membros`,
  `chat_mensagens`, `chat_envios`, `chat_avisos`, `chat_status`, `chat_push`; id do app `conversas`): canais públicos
  (qualquer membro vê e entra) e privados, e conversas diretas (1 pessoa ou grupo até 8; a mesma combinação reaproveita
  a direta pela `chave_direta`). Mensagens com `*negrito*`, `_itálico_`, `` `código` ``, links, emoji, @menção,
  responder citando, reações, editar/apagar a própria (Administrador do app apaga qualquer uma em canal) e fixar.
  **Eventos numerados**: cada conversa tem `seq` (sob a trava `chat.<id>`); editar/apagar/reagir/fixar muda a
  original **e** grava um evento `ATUALIZA` com o estado completo (`alvo` = seq da original). Como o Store só filtra
  por igualdade, as mensagens têm `pagina` = ⌊seq/10⌋ e se buscam por página (`CHAT_LIMITS.page`, 5 por carga).
  **Ao vivo** (só leitura pelo id, fechado sem os campos): `live/chat.<id>` (`publico` ou `membros`, `seq`, `total` e
  a última mensagem — a lista e as não lidas saem daí, sem chamar a Function; `total − lida_total`), `live/chatu.<org>.<chave
  do e-mail>` (`dono`; muda quando entro/saio de conversas) e `live/chatp.<org>` (presença: online/ausente pela
  aba visível, regravada só ao mudar ou a cada 4 min; mais velha que 5 min = offline; não perturbe e frase vêm de
  `chat_status`). Só a conversa aberta chama `pullChat` (e uma busca de reserva a cada 20 s). **Envio na hora**: a mensagem entra na tela como "enviando"
  (`useRoom.outbox`, uma por vez e na ordem; falhou = "Tentar de novo"/"Descartar") e o servidor monta a resposta enquanto
  os avisos saem, todos em paralelo (`notifyMessage`; em fila, cada push somava 100–500 ms ao envio). Quem participa sem
  vínculo na org (OWNER/ADMIN global) entra em `people` pelo cadastro.
  **Mídias** até 100 MB, **direto no Storage por link assinado**: `startChatUpload` dá um PUT de 15 min preso ao tipo
  (`anexos/<org>/conversas/<conversa>/…`), o envio fica 1 h em `chat_envios`; `sendChatMessage` confere o arquivo
  (existe, tamanho e tipo) e o consome; `getChatMediaUrl` dá um GET de 6 h (download forçado para documento). O CORS do
  bucket é posto pela própria Function (`ensureCors`). Fotos reduzidas no navegador (2560 px); voz gravada pelo
  `MediaRecorder` (`apps/chat/voice.ts`): parar já envia, e para sozinha em 2 min (`CHAT_LIMITS.voiceSeconds`); o player (`AudioPlayer`) mostra a forma de onda calculada
  antes do envio (`waveform`, até 64 níveis hex) e só busca o link ao tocar. **Transcrição** pela Web Speech API
  durante a gravação (ela só ouve o microfone ao vivo, não arquivos; Chrome usa o Google, Safari a Apple, Firefox não
  tem): vai no anexo (`transcript`, só áudio, até 4.000; na conversa fica fechada em "Ver transcrição") e na prévia ("🎤 …"); falhou = áudio sem texto. Ligada por
  padrão, desliga no menu do status (`smarthub.chat.transcribe`).
  **Avisos**: Web Push (VAPID gerado pelo servidor em `_config/push`; só hosts de push conhecidos, `isPushEndpoint`)
  para direta, menção e canais em "todas"; não vai para o autor, para "não perturbe", para quem leu há < 90 s nem
  para quem saiu da org. Sem push ativo: `chat_avisos` → `chatTasks` manda e-mail do que segue sem ler há 15 min (1/h
  por pessoa). O app é instalável (`public/manifest.webmanifest`, `public/sw.js`, servido sem cache); no iPhone só
  pela tela de início (a tela explica). Papéis: Leitor conversa e abre direta; Editor cria canal; quem criou o canal
  ou o Administrador do app edita, arquiva e remove membros; conversa privada não aparece nem para o Administrador.
  Mock: `api/mock-chat.ts` (localStorage + `BroadcastChannel`; abra duas abas com e-mails diferentes).
- **App Reuniões** (`apps/web/src/apps/meet`, `apps/server/src/meet`, `packages/shared/src/meet.ts`; design em
  `docs/superpowers/specs/2026-11-29-reunioes-design.md`; coleções `reunioes_salas`, `reunioes_espera`; id do app
  `reunioes`): chamadas de voz e vídeo pelo **LiveKit** da Spiriton (VPS na Contabo, Europa, publicada pelo Coolify em
  `wss://livekit.spiriton.com.br`). O servidor do Zunogrid só decide quem entra e assina o token (JWT HS256, 60 s só para conectar: quem foi tirado não volta com o antigo;
  `platform/livekit.ts`, sem SDK); mídia vai direto entre o navegador e o LiveKit. Sala no LiveKit `zg_<id>` (criada
  com `CreateRoom`, até 16 pessoas); identidade **opaca** (membro: `m` + HMAC do e-mail por sala, convidado:
  `g<id>`): e-mail nunca vai para o LiveKit. Salas fixas e "Reunião agora" (avulsa). Leitor entra; Editor cria; quem
  criou ou o Administrador do app renomeia, liga o link, troca a sala de espera e exclui; qualquer membro na chamada
  aceita/recusa/tira **convidados**; tirar **membro** é de quem gerencia a sala. **Encerrar para todos** (`endMeeting`;
nas Conversas `endChatCall`: direta = quem está nela, canal = quem gerencia; `MeetingJoin.canEnd`): `DeleteRoom` no
LiveKit, cada tela cai com "a reunião terminou"; na tela, o botão vermelho vira menu Sair / Encerrar para todos.
**Qualidade**: câmera 720p até 2,5 Mbps (camadas 180p/360p), tela 1080p/15 qps até 4 Mbps com `contentHint: 'detail'`
e `maintain-resolution`, `adaptiveStream` com `pixelDensity: 2` (`useCall`).
  **Convidados**: link `<APP_URL>/r/<código>` (10 letras, `convite` de 64 hex por trás; desligar e religar troca os
  dois e tira quem estava). O Hosting reescreve `/r/**` para a Function `meetLink` (`meet/link.ts`): HTML com
  `og:*`/`twitter:*` (imagem fixa `public/og/reuniao.png`), texto escapado, código inválido = página genérica, e
  `location.replace('/#/r/<código>')`. Na tela (`pages/meet/MeetGuestPage`, fora dos guardas), quem é da org vai
  para a sala (`resolveMeetingCode`); os outros (inclusive com conta) entram só com o nome (`joinMeetingAsGuest`,
  credencial em `convidados` tipo `meet`, 100 entradas/h por código e 40/h por IP) e passam pela **sala de espera**
  (padrão): `live/meet.<sala>` (`org`, `espera` `{chave: {n, t}}`, lido pelos membros) e o status do convidado em
  `live_pub/<id>` (`{status}`); `getGuestMeetingToken` só com status aceito.
  **Fundo** (desfoque leve/forte, imagens de `public/meet-bg` ou uma da pessoa, reduzida e guardada só no navegador:
  `smarthub.meet.background*`): `@livekit/track-processors` 0.8.3 + `livekit-client` 2.24.1 (versões exatas), no
  aparelho. Wasm do MediaPipe servido pelo próprio site em `/mediapipe/wasm/` (plugin `mediapipeWasm` no
  `vite.config.ts`, do `node_modules`, fora do git) e modelo em `public/mediapipe/`. Tela: prévia (câmera, microfone,
  aparelhos, fundo) → chamada em tela cheia (`useCall`): grade ou "quem fala" em destaque (`smarthub.meet.layout`),
  fixar qualquer quadro (📌), esconder quem está sem câmera, tela compartilhada em destaque e **com som** (aba; sistema
  inteiro no Chrome/Edge do Windows), barrinhas de voz em quem fala, virar câmera no celular. **Entre as telas** (dados
  do LiveKit, tópico `MEET_TOPIC`, tipos `MeetSignal`; não passam pela Function): chat da chamada (não guardado, quem
  entra depois não vê), reações (`MEET_REACTIONS`, emoji subindo + som em `sounds.ts`: aplauso (👏), risada (😂 e 🎉) e alerta (📢, sirene) são
  mp3 do Pixabay em `public/meet-sounds/` (origem em `CREDITOS.txt`), baixados ao entrar na chamada e cortados no
  código; ❤️, 👍 e 😮 não têm som; o alerta é alto e limitado a um por pessoa a cada 8 s; quem reage pode mandar sem
  som para todos (`silent` no sinal, `smarthub.meet.react-silent`) e cada um desliga os sons para si em
  `smarthub.meet.sounds`) e mão levantada (fila por ordem; reenviada a quem entra). **Tempo decorrido** fixo no topo (`CallElapsed`), desde que a sala começou no LiveKit
  (`ensureRoom` devolve o `creation_time`; `MeetingJoin.startedAt` e `serverNow` corrigem o relógio do aparelho;
  sem início, a entrada mais antiga entre os presentes). **Cronômetro para todos** (`CallTimer.tsx`, `timer.ts`, sinal `timer`): contar o
  tempo ou temporizador regressivo (aviso sonoro e selo piscando ao zerar), no topo da tela de todos; pausar, continuar,
  recomeçar e tirar. Só membros controlam (a tela ignora `timer` vindo de convidado; `guest` é assinado no token);
  viaja o tempo já corrido, não um horário (relógios dos aparelhos podem divergir), e é reenviado a quem entra. "Abaixar a mão" de outra pessoa
  só vale vindo de quem tem `host` nos metadados, que o servidor assina no token (quem gerencia a sala); o token
  **não** dá `canUpdateOwnMetadata`, senão qualquer um trocaria o próprio nome ou se diria `host`. Mock: tokens assinados no navegador para um LiveKit local
  (`podman run --rm -p 7880:7880 -p 7881:7881 -p 7882:7882/udp livekit/livekit-server --dev --bind 0.0.0.0 --node-ip 127.0.0.1`;
  `VITE_LIVEKIT_URL` para outro); salas e espera no `localStorage` (teste o convidado no mesmo navegador com um
  e-mail `membro.…` de fora da org).
  **Chamadas pelas Conversas** (`chat/call.ts`, `apps/chat/ChatCallPage`, rota `conversas/:id/chamada`): sala própria
  da conversa no LiveKit (`chatCallRoomName` = `zg_chat_<id>`), **sem registro nas Reuniões** (não aparece na lista,
  sem link de convidado nem sala de espera); só quem está na conversa entra (identidade = HMAC do e-mail por
  `chat:<id>`; `host` = quem gerencia o canal). Exige o app Reuniões instalado e o LiveKit configurado: sem isso o
  botão some (`getChatCall.available`) e `joinChatCall` recusa. Entrar com a sala vazia grava a mensagem "📞 iniciou
  uma chamada" (coluna `chamada` em `chat_mensagens`, cartão com "Entrar"; push como mensagem; uma vez a cada 2 min).
  **Chamada ativa acima das telas, como no Discord** (`apps/chat/activeCall.tsx`, montado no `router.tsx` acima das orgs:
perfil, notificações e outra org não derrubam a chamada; vale também
  para as **Reuniões**: `MeetRoomPage` entra por ela, `callId` = `chat:<id>` ou `meet:<id>`, com `screenPath` e
  `homePath`; a chamada das Conversas não mostra o chat próprio da chamada, `hideChat`; sons de entrar/sair no
  `sounds.ts`, `join`/`leave`): a conexão
  (`useCall`) vive no `CallHost` (carregado só com chamada; os controles saem por um store externo,
  `useCallControls`), então voltar para a conversa, abrir outra ou ir para outro app não derruba a voz. Painel "Voz
  conectada" (`VoiceDock`: microfone, câmera, abrir, sair) no pé da lista das Conversas (≥ 36em) e flutuando fora delas
  (no celular, dentro das Conversas, acima do campo de mensagem). A tela da chamada (`CallScreen`, a mesma das
  Reuniões sobre a conexão já aberta) tem "Minimizar", que abre o **Picture-in-Picture** (`apps/chat/CallPip.tsx`):
  no Chrome/Edge a Document PiP (janelinha com o vídeo em destaque, microfone, câmera, voltar e sair; também abre
  sozinha ao trocar de aba, `mediaSession` `enterpictureinpicture`), nos outros o PiP de um `<video>`; voltar à tela da
  chamada fecha. Celular deitado: topo e botões compactos, tela compartilhada ao lado da fila (`meet.module.css`). Canais de voz entram **direto** ("Entrar na voz" na barra do
  canal ou o fone na lista: só microfone, sem prévia; a câmera liga depois, `toggleCam` cria a faixa). A lista separa
  Canais de texto, **Canais de voz** (com quem está na sala embaixo) e Mensagens diretas. Uma chamada por vez: entrar
  em outra sai da anterior. **Excluir canal** (`deleteChatChannel`, quem criou ou o Administrador do app): mensagens,
  vínculos, envios, avisos, arquivos e o canal ao vivo.
  O cabeçalho tem voz e vídeo (`?video=1` na rota: a prévia começa com a câmera ligada) e, com gente na chamada, o
  botão verde de entrar. **Ligação direta**: em conversa direta, quem entra com a sala vazia faz **tocar** para os outros
  (campo `toque` do canal `live/chatu.<org>.<chave>`, `ChatRing`, vale `CHAT_RING_SECONDS`; o aviso `IncomingCall`
  aparece em qualquer tela das Conversas, com toque do Web Audio: Recusar / Atender / Atender com vídeo); recusar
  (`declineChatCall`) apaga o toque e grava `recusa` no canal de quem ligou (a tela da chamada mostra). Fora das
  Conversas, o aviso é o push da mensagem "iniciou uma chamada". **Canal de voz** (`voz` = SIM em `chat_conversas`,
  `ChatConversation.voice`, opção ao criar o canal): faixa no topo com quem está na sala e "Entrar na voz".
  `listChatCalls` (a cada 20 s com a aba visível, só com Reuniões instalado) dá quem está em cada chamada das minhas
  conversas e dos canais de voz públicos (uma `ListRooms` para contar e `ListParticipants` nas que têm gente); a lista
  mostra 📞 e os nomes no lugar da última mensagem.
  **Em qualquer app da org** (`apps/chat/OrgChat.tsx`, no `OrgLayout`): o estado das Conversas (lista, não lidas,
  presença, ligação tocando — `IncomingCall` agora aparece em qualquer tela) é da org; a tela das Conversas usa o mesmo.
  Atalhos do topo (`components/HeaderShortcuts`): Conversas com as não lidas e as recentes (no computador abre a
  **janelinha de chat** no canto, `MiniChat`, que lê e responde sem sair do app; no celular abre a conversa) e
  **Agenda** (`apps/agenda/AgendaShortcut`, com o app: resumo de hoje e amanhã, "Novo evento" = `agenda?novo=1`, busca só
  ao abrir) e "Reunião agora" (cria a sala avulsa e abre a prévia). O "(n)" do título soma Conversas e central
  (`lib/titleBadge`).
  **Feed** (`chat/feed.ts`, `apps/chat/FeedPage`, rota `conversas/feed`, item fixo no topo da lista; `packages/shared/src/feed.ts`;
  coleções `chat_feed`, `chat_feed_comentarios`): publicações para a org toda (texto com @menção e até 4 fotos/vídeos
  pelo mesmo envio assinado das mensagens, escopo `feed`: `issueUpload`/`consumeUploadsFor` em `chat/media.ts`),
  reações, comentários com **respostas** (um nível: `resposta_a` aponta o de cima; resposta de resposta sobe) e
  **curtidas** (`curtidas`, `likeFeedComment`; o post traz os 3 últimos de primeiro nível com as respostas;
  `getFeedComments` dá todos; apagar um comentário leva as respostas). **`@todos`** (`FEED_ALL`, pseudo-pessoa da
  lista de menções; coluna `todos`): avisa por push todo membro ativo, só a partir de Editor. Link do YouTube no texto
  vira player (`youtubeIds` no shared; miniatura do `i.ytimg.com` até tocar, depois `youtube-nocookie.com`). Tela
  cheia (sem a lista de conversas, `sideHidden`), estilo rede social: a partir de 75em, meu perfil à esquerda e
  "Online agora" à direita; avatar e nome abrem o perfil (`ProfileCard`). Busca **por mês** (`mes` = AAAA-MM, o
  Firestore só filtra por igualdade): soma meses para trás até 15 posts ou 6 meses; fixados vêm à parte. Todo membro
  com o app publica, comenta e reage; quem escreveu edita/apaga; o Administrador do app fixa e apaga qualquer um.
  **Kudos** (`FEED_KUDOS`, 8 tipos; coluna `kudos` JSON `{type, to}`): post de reconhecimento com cartão animado
  (`apps/chat/Kudos.tsx`: gradiente do tipo, emoji pulando e confete, sem animação com "reduzir movimento"), texto
  opcional, GIF pelo mesmo envio de fotos; quem recebe é avisado; filtro "Só kudos". Menção e comentário no meu post vão por push (`pushPeople`, sem e-mail). Ao vivo: `live/chatf.<org>` (`versao`).
- **Notificações** (`apps/server/src/notifications`, `packages/shared/src/notifications.ts`, `lib/notifications.tsx`,
  `components/NotificationBell`, `#/notificacoes`; coleções `notificacoes` e `notificacoes_prefs`): **central** (sino no
  `AppHeader`, em toda tela logada; todas as orgs da pessoa) e **push** (Web Push, inscrição por aparelho em
  `chat_push`, vale para tudo; ligar, testar e desligar em `#/notificacoes`, que também tem as preferências de push por
  tipo, `NOTIFY_KINDS`). Os apps avisam com `notify(orgId, emails, { kind, title, body, path, tag }, quemFez)`:
  grava na central (`mes` = AAAA-MM; a busca e a limpeza são por mês, mais de 3 meses saem na `chatTasks`), troca a
  versão de `live/notif.<sha256 do e-mail>` (`dono`: só ele lê, regra própria sem org) e manda o push se a pessoa quer
  aquele tipo e não está em "não perturbe" do Conversas naquela org; melhor esforço (nunca derruba a ação). Quem
  avisa: Kanban (item atribuído, comentário para responsável/relator, menção), CRM (entrar como responsável, tarefa
  atribuída, menção em nota, formulário respondido), RH (pedido de ausência → gestor; decisão → pessoa), Desempenho,
  Feed, OKRs (check-in → donos do objetivo e do KR) e Formulários (resposta no link aberto → quem criou). Mensagens do
  Conversas **não** entram na central (o chat já mostra as não lidas), mas respeitam a preferência de push. O título
  da aba mostra "(n)" com as não lidas, e o ícone do app instalado também (Badging API; no desktop, `setBadge`).
  **Desktop**: Electron não recebe Web Push; o canal da pessoa leva o último aviso (`ultimo`: título, texto, caminho;
  gravado só quando ela quer o push daquele tipo, inclusive mensagens do Conversas) e o app mostra a notificação do
  sistema (`lib/desktop.ts` ↔ `apps/desktop/src/preload.cjs`).
- **Instalar** (`#/app`, "Instalar o app" no menu do avatar): PWA (`manifest.webmanifest` com ícones 192/512 e
  maskable, atalhos; o aviso `beforeinstallprompt` é guardado desde o início em `lib/install.ts` para o botão
  "Instalar agora"; instruções para iPhone e Safari). O app de desktop **não aparece mais na tela** (sem assinatura
  digital, o Controle Inteligente de Aplicativos do Windows 11 bloqueia o instalador); o código e o site de downloads
  continuam, para voltar quando houver certificado.
- **Perfil** (`#/perfil`, "Meu perfil" no menu do avatar; `users/profile.ts`, `packages/shared/src/profile.ts`;
  coleções `perfis` e `perfis_pronuncia`, id = e-mail): nome público (é o `nome` de `usuarios`, então vale em todo o
  Zunogrid e na sessão), foto (data URL quadrada reduzida no navegador por `prepareLogo`, até 60 mil caracteres),
  pronome, bio e a **pronúncia do nome** (gravada pelo `MediaRecorder`, até 8 s, data URL à parte para a lista de
  fotos não ler o áudio). Cada um edita o próprio; ver o de outra pessoa exige a mesma org (`getUserProfile`,
  `getPronunciation`). Fotos: `getOrgAvatars` ao abrir a org (`lib/avatars.ts`, guardadas na última resposta) e
  `useAvatar(email)`/`UserAvatar` em todo avatar de pessoa; `ProfileCard` mostra o perfil num modal.
- **App Roleta** (`apps/web/src/apps/wheel`, `apps/server/src/wheels`, `packages/shared/src/wheels.ts`; coleção `roletas`;
  categoria "Dinâmicas de time" da loja): listas de nomes salvas por org, sorteadas numa roleta. **O giro é todo no
  navegador** (o vencedor sai de `crypto.getRandomValues` antes da animação e a roleta para dentro da fatia dele); o
  servidor só guarda nomes (`itens`, com `out` = já saiu), opções (`removeWinner`, `duration`) e os últimos 50
  resultados. A tela salva sozinha (~1 s depois da última mudança, uma chamada por vez). Roleta nova já nasce com os
  membros ativos da org (`listWheels` devolve os nomes). Com "tirar quem sair", o nome só sai quando o resultado
  fecha (até lá o marcador aponta para ele). Canvas desenhado uma vez e girado por CSS; som pelo Web Audio
  (`smarthub.roleta.sound`), confete em canvas; "reduzir movimento" encurta o giro e tira o confete. Tela cheia é
  um overlay fixo (a Fullscreen API não é garantida em todo celular). Qualquer membro cria e edita; excluir é
  de quem criou ou de quem gerencia.
- **App Retrospectiva** (`apps/web/src/apps/retro`, `apps/server/src/retro`, `packages/shared/src/retro.ts`; coleções
  `retros`, `retro_cartoes`, `retro_acoes`; id do app `retro`): quadro com colunas (modelos em `RETRO_TEMPLATES`;
  colunas fixas depois de criada) e etapas escrever → votar → discutir → concluída. **Ao vivo**: cada quadro tem o
  documento `live/retro.<id>` no Firestore (versão, org e quem está na tela; nada sigiloso), trocado a cada alteração
  (`lib/live.ts`). A tela escuta esse documento (`useLive` → `watchVersion`; a regra do Firestore só deixa membros da
  org lerem) e, quando a versão muda, chama `pollRetro`, que só manda o quadro se a versão mudou. Busca de reserva a
  cada 12 s (3 s se o canal falhar). Presença ("no quadro agora"): marcas no mesmo documento, últimos 25 s,
  regravadas no máximo a cada 8 s. Toda alteração devolve o quadro novo, e
  consultas que começaram antes dela são descartadas. **O servidor aplica o sigilo**: na escrita com "esconder", o
  texto alheio não sai do servidor; votos totais só aparecem depois da votação; anônima não manda autor (o e-mail
  fica gravado para dar direito a editar). Votos limitados por pessoa, relidos sob lock. Quem conduz (quem criou ou
  quem gerencia) muda etapa, cronômetro (`cronometro_fim`) e opções e exclui; cartão: quem escreveu edita
  (até concluir), quem escreveu ou quem conduz exclui; ações (texto, responsável membro da org, prazo, cartão de
  origem) a partir da etapa "discutir", excluir é de quem criou ou de quem conduz. Cada busca custa algumas
  leituras no Firestore: pensado para um time (até ~15 pessoas), não para plateias.
  **Grupos**: cartão com `grupo` = id do cartão que encabeça (mesma coluna; agrupar com um membro vai para quem
  encabeça, e os do grupo de quem entra vão junto). Pelo menu "Agrupar com…" (toque, sem arrastar), a partir da
  votação (ou já na escrita, se não esconde). Grupo vota como um só (`voteRetroCard` põe o voto em quem encabeça e
  tira de onde houver voto seu); excluir quem encabeça promove o mais antigo do grupo.
  **Ações entre retros**: ficam na retro de origem (não são copiadas). O quadro traz `previousActions`: as das retros
  mais antigas da org em aberto ou feitas desde que esta começou (`feita_em`), para revisar no topo. `#/o/:orgKey/retro/acoes`
  lista as de todas (`listRetroActions`); `setRetroActionDone` marca de qualquer lugar (qualquer membro) e troca a
  versão das retros mais novas, para quem está nelas ver.
- **App Planning Poker** (`apps/web/src/apps/poker`, `apps/server/src/poker`, `packages/shared/src/poker.ts`; coleções
  `poker_salas`, `poker_itens`; id do app `poker`): salas com baralho (`POKER_DECKS`: Fibonacci, camisetas, potências
  de 2 ou "do meu jeito"; a sala guarda **cópia** das cartas) e lista de histórias. Uma história por vez em votação
  (`item_atual`); os votos da rodada ficam na história (`votos`, JSON `{email: carta}`). **O servidor aplica o
  sigilo**: antes de revelar, só sai quem votou (a carta de cada um, só a própria). Depois de revelar: média,
  distribuição, consenso e sugestão (`pokerStats`, compartilhado; "?" e "☕" ficam fora). Quem conduz (quem criou ou
  quem gerencia) mexe nas histórias, escolhe a atual, revela, pede outra rodada (apaga os votos) e fecha a
  estimativa ("Salvar e próxima" passa para a próxima sem estimativa). Sem história: "Rodada rápida" cria uma.
  **Ao vivo** igual à Retrospectiva: `live/poker.<id>` por `lib/live.ts` (`liveChannel`), no front
  `apps/live/useLive.ts` (escuta a versão; alterações devolvem a sala; buscas antigas são descartadas). A presença do Poker traz e-mail e nome (a mesa junta quem está na sala com quem votou).
- **App Quiz** (`apps/web/src/apps/quiz`, `apps/server/src/quiz`, `packages/shared/src/quiz.ts`; coleções `quizzes`,
  `quiz_partidas`, `quiz_jogadores` e `quiz_respostas`; id do app `quiz`): quizzes salvos (até 30 perguntas de 2–4
  alternativas, tempo 10/20/30/60 s) e partidas. A partida guarda **cópia** das perguntas; quem a começa conduz e não
  joga; os outros (membros **e convidados**) entram, inclusive no meio. Cada pergunta abre `QUIZ_GET_READY_MS` (4 s)
  depois do comando e o tempo vale pelo **relógio do servidor** (`inicio`/`fim`; a tela acerta a diferença com
  `serverNow`). **Ao vivo pelo documento público** (ver "Ao vivo + convidados" abaixo): entrar e responder **não usam
  trava** (documento por jogador `<partida>_<chave>` e por resposta `<partida>_<pergunta>_<chave>`, criados com
  `create`, que falha se já existir) e só mesclam um campo na visão pública; abrir/fechar pergunta e o pódio regravam a
  visão sob a trava `quiz.<id>`. A pergunta fecha quando todos respondem, quando quem conduz encerra ou pelo relógio:
  a tela pede `closeQuizQuestion` (quem conduz logo depois da tolerância, os jogadores um pouco depois) e o servidor
  confere o prazo. Ao fechar, soma os pontos no `placar` e publica a certa, a contagem e os pontos de cada um.
  Resposta aceita até 1,5 s depois do fim; pontos por acerto `quizPoints` (1000 na hora, até 500 no fim).
  `advanceQuizGame` recebe a etapa que a tela mostrava (`step`) e não faz nada se já mudou. Editar o quiz e ver as
  respostas é de quem criou ou de quem gerencia; qualquer membro começa uma partida. Alternativas por letra e cor
  (A–D), sem formas de outros produtos. Testes de prazo: `env.state.clockOffset` (`test/helpers.mjs`).
- **Ao vivo + convidados** (`packages/shared/src/live.ts`, `apps/server/src/live/`, `apps/web/src/apps/live/`,
  `pages/live/`; hoje só o Quiz usa — Poker e Retro ainda no modelo antigo de `live/` + `poll*`):
  - **Visão pública** em `live_pub/{liveId}` (Firestore, `allow get` para qualquer um, sem listar; o id é aleatório
    e só chega por quem abre a sessão pela Function). O servidor monta só o que todos podem ver (sem e-mails: cada
    participante tem uma **chave opaca**: `m…` = HMAC do e-mail com o segredo do servidor e o id da sessão, `g…` para
    convidado) e grava com `mergePublic` (mapas se
    mesclam; null grava null). `seq` cresce a cada regravação; `gone: true` = apagada ou convite desligado (a tela
    abre de novo). O que é só seu (`me`: chave, se conduz, suas respostas) vem nas respostas da Function.
  - No front, `useLiveView` abre (`open*`), escuta o documento (`watchPublic`) e só chama a Function para agir;
    `pending` dá o carregando dos botões. Sem canal (erro/mock), abre de novo a cada 4 s.
  - **Convite**: quem conduz (ou quem gerencia) liga em "Convidar" (`setLiveShare`): token de 64 hex (link
    `#/ao-vivo/<token>`, com QR) e **PIN de 6 dígitos** (`convites_pin`, id = PIN, vale 12 h; `#/entrar`, também
    linkado no login; 20 tentativas por IP a cada 10 min; com 300 erros no total, 3 por rede /24 ou /48 do IPv6; com 1000, o PIN pausa até a janela virar, e link e QR seguem). Convidado entra só com **apelido** (`joinAsGuest`, limites
    por convite e por IP) e recebe uma credencial (`convidados`, segredo só em SHA-256) guardada no navegador
    (`smarthub.live.guest.<convite>`), mandada no 1º argumento: `guest:<convite>:<id>:<segredo>` (`liveCaller` /
    `participantOf` no servidor). Desligar apaga PIN e convidados e troca o `liveId` (o documento antigo vira só `{ gone: true }`, com `replacePublic`). Apps registram como achar a
    sessão com `registerLiveKind`. `getLiveInvite`, `resolveLivePin` e `joinAsGuest` são públicas. O IP é o **último** do
    `X-Forwarded-For` (`callerIp`; os anteriores o cliente inventa).
  - A trava (`withScriptLock`) é **reentrante** dentro da mesma chamada (pedir a mesma chave de novo não espera).
- **Anexos** (`components/attachments/AttachmentsPanel`, `apps/server/src/attachments`, `storage/files.ts`): até
  10 MB por arquivo, extensões em `ATTACHMENT_EXTENSIONS`, no Cloud Storage em
  `anexos/<org>/<app>/<registro>/<uuid>-<nome>` (coleção `anexos` com o registro; campo `arquivo` = caminho). Sem
  link público nem acesso direto (as regras do Storage negam tudo): envio e download passam pela Function (base64).
  Excluir apaga de vez. Quem enxerga o registro enxerga os anexos; para outro app ter anexos, acrescente o dono em
  `AttachmentOwner` e em `OWNERS` (`attachments/service.ts`).
- **Para construir um app:** troque o `status` para `ready`, crie a rota `o/:orgKey/<id>` em `router.tsx` antes de
  `:appId`, envolva a página em `<AppGate app="<id>">` e use `useOrg()` para a org atual. **Declare o que apagar**
  quando o app for desinstalado: passos em `PURGE` (`apps/server/src/orgs/purge.ts`, filhos antes dos pais; todo
  filtro prende `org_id` ou um `*_id`) e o resumo em `APP_DATA_SUMMARY`.
- **Pacotes e dependências** (`APP_BUNDLES`, `APP_REQUIRES` no shared): a loja mostra os pacotes (Gestão de Pessoas,
  Comunicação, Comercial, Projetos e Agilidade, Dinâmicas de time) para quem gerencia a org, e "Instalar pacote"
  liga de uma vez os apps prontos que faltam. Instalar um app leva junto o que ele precisa (Desempenho → RH), no
  front e no servidor (`setOrgApps`, só para o app que chega agora). A loja também tem visão em lista
  (`smarthub.store.view`). O lançador da org tem busca (Enter abre o primeiro), favoritos
  (`smarthub.apps.fav.<org>`), "usados por último" (`smarthub.apps.recent.<org>`) e agrupa por categoria com mais
  de 8 apps.
- **Ícones dos apps** (`apps/AppIcon.tsx`): desenho próprio, 64×64, 2–3 formas chapadas sobrepostas, paleta da
  Spiriton. Não copie ícones de outros produtos (nem do Odoo).
- Cards ou ícones: toda grade (orgs, apps, projetos) tem o seletor de visão (`entities/view.tsx`); a escolha fica
  em `localStorage` (`smarthub.grid-view`), padrão cards.
- Organização e projeto têm a mesma forma (`EntityInput`: nome 2–60, chave `^[A-Z][A-Z0-9]{1,9}$` sugerida pelo
  nome com `suggestKey` até a pessoa editar, logo opcional) e usam os mesmos componentes: `entities/EntityGrid`
  (grade, busca, modo "Gerenciar" — tocar no bloco edita, nada depende de hover) e `entities/EntityFormModal`.
  Chave de org é única no Zunogrid; de projeto, única dentro da org. Vínculos usam o `id` (UUID), não a chave.
- **Quem vê e quem faz** (servidor em `apps/server/src/orgs/access.ts`, relendo o banco a cada chamada):

  | | Vê a org | Membros e loja de apps | Nos apps | Cria/edita orgs |
  |---|---|---|---|---|
  | OWNER/ADMIN global (`usuarios.papel`) | todas | todas | Administrador em tudo | sim |
  | Admin da org (`membros_organizacao.papel = ADMIN`) | a org | a org | Administrador em tudo | não |
  | Editor/Leitor (papel padrão) | a org | não | o padrão, ou a exceção do app | não |
  | fora da org | não ("não encontrada") | não | não | não |

  **Papéis por app** (`AppRole`: `ADMIN`/`EDITOR`/`VIEWER`; no banco `ADMIN`/`EDITOR`/`LEITOR`, vazio = `EDITOR`):
  o vínculo guarda o papel padrão e as exceções em `apps` (JSON `{"crm":"LEITOR"}`). **Administrador** do app faz o
  que é de administrador (excluir de outros, configurar, conduzir qualquer sessão); **Editor** cria e edita e exclui
  o que criou; **Leitor** só vê, mas **participa ao vivo** (joga o Quiz, vota no Poker, escreve/vota/agrupa e cria
  ações na Retro) sem criar nem conduzir sessão. Direitos de "quem criou" exigem ser pelo menos Editor. No servidor:
  `requireOrgApp` devolve `appRole`, e cada ação chama `requireAppRole(access, 'EDITOR' | 'ADMIN')`; `canManage` vale
  só para gerenciar a org (membros, loja, editar a org), nunca dentro dos apps. O front recebe
  `Organization.appRoles` (e `canManage`/`myRole`) já calculados e esconde botões com `useAppRole(app)`
  (`orgs/useAppRole.ts`); a ficha do Leitor fica com os campos num `<fieldset disabled className="read-only-set">`.
  Quem manda é o servidor. "Não existe" e "não é seu" dão a mesma mensagem (não revela quais orgs/projetos existem).
- **Perfis de acesso (cargos)** (`perfis_acesso`, `membros_organizacao.perfil_id`; seção na tela de Membros): cada perfil
  tem o acesso padrão aos apps (`AppAccessLevel`: NONE/VIEWER/EDITOR/ADMIN; no banco NENHUM/LEITOR/EDITOR/ADMIN) e
  exceções por app. Acesso efetivo (`appAccessFor`): admin da org/global = tudo; senão exceção do membro > exceção do
  perfil > padrão do perfil > papel do membro. `NONE` = o app some do menu (`Organization.blockedApps`, `canUseApp` no
  front, `AppGate` mostra "Sem acesso"), `requireOrgApp` recusa e `notify` não avisa. Excluir perfil tira ele de quem usava.
- **Membros pela org** (`#/o/:orgKey/membros`, quem gerencia a org): adiciona pelo e-mail (e nome, se for novo). E-mail
  fora do Zunogrid ganha cadastro em `usuarios` (sem papel global) e convite de primeiro acesso por e-mail
  (`#/esqueci-senha?primeiro-acesso=1&email=…`); quem já existe recebe um aviso; desativado é recusado. Até **20
  cadastros novos por org por dia**; avisos por destinatário com 30 s de intervalo e 5 por hora (`reinviteOrgMember`
  usa o mesmo limite). E-mail de `OWNER_EMAILS` continua nascendo OWNER. A org não fica sem Admin (o último não se
  rebaixa nem sai; global pode), sob a trava `membros.<org>`. Tirar da org só apaga o vínculo; desativar a conta e
  papel global continuam na tela Usuários. Usuário desativado aparece como "Inativo"; quem não definiu a senha, como
  "Convite pendente".
- **Excluir organização** (`#/o/:orgKey/configuracoes`, "Configurações" no lançador, zona de perigo; quem gerencia a
  org; digitar a chave para confirmar; `deleteOrganization`): marca `excluida_em` (a org some na hora: `accessWith`
  devolve "não encontrada" e a lista ignora) e começa a apagar na própria chamada (~20 s); o resto sai na
  `purgeApps` (`purgeDeletedOrg`: os passos de todos os apps em PURGE, depois **qualquer** coleção declarada com
  `org_id`, os canais "minhas conversas", os arquivos de cada app em `anexos/<org>/<app>/` e, por último, o documento
  da org, liberando a chave). Sem volta. As contas das pessoas continuam no Zunogrid.
- Logo: o front recorta em quadrado e reduz no canvas (`entities/logo.ts`, WebP → PNG → JPEG, 256→96 px) e o
  servidor aceita só `data:image/(png|webp|jpeg);base64`, até 45 mil caracteres (fica no próprio documento).
- **Carregamento**: as telas dos apps são carregadas sob demanda (`lazy: page(...)` em `router.tsx`; login, orgs e o
  lançador ficam no pacote inicial) e o SDK do Firestore só baixa na primeira tela ao vivo (`api/firebase.ts`).
  **Última resposta guardada** (`lib/snapshot.ts`, `smarthub.cache.<email>.*`): sessão, orgs, projetos, contatos e
  quadro do CRM aparecem na hora ao abrir e são trocados pela resposta do servidor quando ela chega (`useList(...,
  cacheKey)`, `CrmLayout`). Ao abrir logado, a sessão guardada entra sem esperar o servidor e `getSession` confere
  por trás (desloga se o cadastro caiu). Sair ou sessão expirada apaga tudo. É só para mostrar: o acesso é do servidor.
- Estado no front: `OrganizationsProvider` carrega as orgs uma vez; `OrgLayout` acha a org pela chave da URL e
  carrega os projetos dela (`useOrg()`); `entities/useList` faz o carregar/`upsert`/`remove`.

### Backend (`apps/server`)

- **Login** (`auth/login.ts`): a senha é **nossa**, em scrypt na coleção `credenciais` (id = e-mail; separada de
  `usuarios`), e o provedor "E-mail/senha" do Firebase Auth fica **desligado** no console; o Firebase só guarda a
  sessão (custom token, assinado pelo IAM: a conta de serviço da Function tem o papel "Service Account Token Creator"
  sobre ela mesma). `signInWithPassword` (pública) reserva a tentativa antes de conferir (rajada em paralelo não
  confere mais senhas) e aplica o **bloqueio escalonado** por e-mail (`bloqueios_login`, exista a conta ou não): 5º
  erro seguido → 1 min; cada erro depois que um bloqueio vence → 3, 6, 9, 12 min; o seguinte → **total** (e-mail
  avisando). Durante o bloqueio a senha nem é conferida. Zera com login certo, redefinição de senha, **Destravar**
  (Usuários, `unlockUser`) ou 24 h sem erro (as 24 h não tiram o total). Por rede (/24, /48 no IPv6; `lib/ip`): 30
  erros em 10 min → 10 min sem login. E-mail inexistente, inativo ou sem senha: mesma resposta e mesmo tempo.
- **Usuários**: quem pode entrar é a coleção `usuarios` (id = e-mail):
  `nome`, `ativo` (`SIM`/`NAO`), `papel` (`OWNER`, `ADMIN` ou vazio), `senha_definida`, `ultimo_login_em`. Cadastro
  pela tela Usuários (`users/service.ts`, só OWNER/ADMIN global) ou por quem gerencia uma org, em Membros (acima): só OWNER mexe em OWNER; ninguém se desativa nem troca o próprio papel;
  desativar bloqueia a conta no Auth e derruba as sessões. Os e-mails do parâmetro `OWNER_EMAILS` viram OWNER no
  primeiro acesso (o banco começa vazio). O servidor relê o cadastro a cada chamada: desativar ou trocar o papel vale
  na hora.
- **Primeiro acesso / esqueci a senha** (`auth/password-reset.ts`): código de 6 dígitos por e-mail (HMAC em
  `codigos_redefinicao`, nunca o código; vale 15 min, máx. 5 tentativas, uso único; segredo em `_config/auth`). O
  servidor cria a conta no Auth se faltar, grava a senha em `credenciais` (no Auth fica uma aleatória), marca o
  e-mail como verificado, zera o bloqueio de login e derruba as outras sessões
  (revoga no Auth e grava `sessoes_validas_apos`: login com `auth_time` anterior deixa de valer na hora, sem esperar
  o token de 1 h vencer).
  `requestPasswordReset` nunca revela se o e-mail existe; reenvio com intervalo de 30 s e no máximo 5 e-mails/hora.
- **Só o nosso login identifica alguém** (`auth/token.ts`, `identityOf`: e-mail verificado **e**
  `sign_in_provider: 'custom'`), então uma conta ou sessão criada direto no Firebase não vale. Mesmo assim, deixe o cadastro pelo navegador desligado no console (Authentication → Configurações).
- **Banco** (`db/table.ts`): cada antiga aba virou uma coleção, com documentos de campos de texto. `defineTable`
  declara (id do documento = campo `id`, ou `idOf`, ou UUID); `orgRepository` dá o CRUD por `org_id` (consulta
  indexada). Membros: id `<org>_<email>`. Leituras (inclusive por id) ficam em cache durante a chamada; gravar limpa o
  cache da coleção. **Custo**: filtre no Firestore, não em memória. `listWhere(orgId, { oportunidade_id })` lê só o
  que bate (igualdades combinadas usam os índices simples automáticos, sem índice composto); `list(orgId,
  predicado)` lê a org inteira e só serve para coleções pequenas. Para contar, `countWhere` (agregação: 1 leitura a
  cada 1000). Leituras independentes vão juntas (`Promise.all`). O Firestore do servidor usa gRPC (canal reaproveitado;
  com `preferRest` cada operação levava ~350 ms em produção) e Auth/Storage do Admin SDK carregam só quando usados.
  Chamada acima de 1 s vai para o log com as operações no banco (`[api:nome] lenta: X ms (banco: N ops, Y ms, maior Z
  ms)`): `firebase functions:log --only api`.
  Coleções internas: `_travas`, `_temporarios` (contadores com prazo, `lib/cache.ts`), `_config`. As regras
  (`firebase/firestore.rules`) negam tudo ao navegador, menos ler um `live/*` pelo id (`allow get`: listar revelaria
  os canais de páginas privadas), com regra por prefixo: `docs.*` pelo `dono`, `chat.*` por `publico`/`membros`,
  `chatu.*` pelo `dono`.
- **Trava** (`lib/lock.ts`, `withScriptLock(fn, chave)`): aluguel num documento de `_travas`, por transação. Use uma
  chave por recurso quando der (`retro.<id>`, `poker.<id>`, `quiz.<id>`). Sem chave, é a trava **da organização da
  chamada** (`org.<id>`, marcada por `setLockScope` ao conferir o acesso em `orgs/access` e no formulário público);
  sem org conhecida (ou com duas), a global. Dado que não é de uma org só (usuários, chave única de organização) usa
  chave explícita (`organizacoes`) ou a global.
- **E-mails** (`mail.ts`): Resend, com a chave no segredo `RESEND_API_KEY` das Functions. Links usam `APP_URL`.
- Erros: lance `PublicError` para mensagens ao usuário; o resto vira mensagem genérica e vai para o log.
- **Configuração** (parâmetros das Functions; ver `platform/types.ts` e `functions.ts`): `APP_URL` (padrão
  `https://zunogrid.web.app`), `OWNER_EMAILS`, `MAIL_FROM`, `MAIL_REPLY_TO`, em `apps/server/.env.zunogrid` (fora do
  git, copiado pelo build), `LIVEKIT_URL` (`wss://…` do LiveKit; vazio = Reuniões "não configuradas"); segredos
  `RESEND_API_KEY`, `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` (`pnpm exec firebase functions:secrets:set <NOME>`; o
  par chave/segredo é o do `LIVEKIT_KEYS` do LiveKit no Coolify).

### Testes do servidor

`pnpm test` builda o servidor (`.test-build/server.mjs`) e o executa no Node com a plataforma em memória
(`src/platform/memory.ts`) no lugar do Firebase (`test/helpers.mjs`). `env.gs.<função>(token, ...)` chama como a
Function chamaria; o token dos testes é `tok:<email>`. Cada operação no banco em memória espera um ciclo, então uma
gravação sem `await` faz o teste falhar ("operação sem await"). Toda mudança em autenticação precisa de teste em
`apps/server/test/`. Não há emuladores do Firebase no projeto (precisariam de Java); as regras do Firestore não têm
teste automático.

## Observações

- O time usa **contas pessoais** (Gmail, Outlook etc., sem Google Workspace). Por isso a identidade é do próprio app
  (e-mail e senha no Firebase Auth), sem login com Google.
- Favicon: o Vite embute `brand/zunogrid/isotipo.svg` (e PNGs) como data URI no `index.html` (plugin em
  `apps/web/vite.config.ts`).
- Custos: plano Blaze (pago por uso). Cada chamada é uma invocação da Function e algumas leituras no Firestore; as
  telas ao vivo escutam um documento pequeno em vez de consultar a cada 3 s.

## Setup inicial

1. `pnpm install`
2. No console do Firebase (projeto `zunogrid`): plano Blaze (com alerta de orçamento); Firestore em
   `southamerica-east1`, modo produção; Authentication com o provedor "E-mail/senha" e o cadastro pelo navegador
   desligado; Storage com o bucket padrão.
3. `pnpm exec firebase login`
4. `pnpm exec firebase functions:secrets:set RESEND_API_KEY` (chave do Resend, com o domínio
   `notifications.spiriton.com.br` verificado lá).
5. `pnpm exec firebase functions:secrets:set LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` (o par do `LIVEKIT_KEYS` do
   servidor LiveKit; sem eles o deploy da `api` falha).
6. Crie `apps/server/.env.zunogrid` (fora do git; o build copia para `dist/functions`) a partir de
   `apps/server/.env.example`, com `OWNER_EMAILS` = o seu e-mail e `LIVEKIT_URL`.
7. `pnpm run deploy`.
8. Abra o app, use "Primeiro acesso? Defina sua senha" com o e-mail de `OWNER_EMAILS` e cadastre as outras pessoas
   em Usuários.
