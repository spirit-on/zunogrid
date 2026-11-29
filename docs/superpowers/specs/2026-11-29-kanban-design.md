# Kanban (antigo app Projetos) — design

**Objetivo:** o "Jira" do Zunogrid. Cada projeto da org vira um quadro Kanban com itens (`SHV-12`), épicos, histórias,
tipos configuráveis, subtarefas, comentários com menção, anexos, marcadores, histórico.

## Decisões

- **O id do app continua `projetos`** (orgs guardam os apps instalados pelo id; links `#/o/ACME/projetos/SHV` já
  foram enviados). Muda só o nome no catálogo: **Kanban**. "Projeto" continua sendo o quadro (nome, chave, logo).
- **Configuração do quadro no próprio documento do projeto** (`projetos`), em JSON: `kanban_colunas` (status:
  id, nome, categoria `TODO | DOING | DONE`), `kanban_tipos` (id, nome, cor, nível `EPIC | STANDARD | SUBTASK`),
  `kanban_marcadores` (id, nome, cor) e `kanban_seq` (último número). Pequeno e lido junto do quadro; nasce com o
  padrão na primeira abertura (A fazer / Em andamento / Em revisão / Concluído; Épico, História, Tarefa, Bug,
  Subtarefa).
- **Coleções**: `kanban_itens`, `kanban_comentarios`, `kanban_historico` (todas com `org_id` e `projeto_id`).
  Anexos: dono `projetos` (registro = id do item), no mesmo `AttachmentsPanel` do CRM.
- **Item**: `numero` (chave = `<PROJ>-<n>`, sob a trava `kanban.<projeto>`), tipo, status, título, descrição
  (texto com quebras, até 20 mil), prioridade (`HIGHEST..LOWEST`), responsável e relator (membros da org), marcadores,
  épico (`epico_id`, item de nível EPIC), pai (`pai_id`, só para SUBTASK; subtarefa não tem subtarefa), pontos,
  prazo (AAAA-MM-DD), `ordem` (número; mover entre vizinhos = média), `concluido_em` (entrou numa coluna DONE).
- **Quadro**: itens de nível EPIC e SUBTASK ficam fora das colunas (épicos têm a aba própria; subtarefas aparecem no
  cartão do pai como contador). Concluídos há mais de 14 dias somem do quadro (seguem na lista).
- **Papéis** (`AppRole` do app `projetos`): Leitor vê; Editor cria, edita, move e comenta, exclui o item que criou;
  Administrador configura colunas/tipos/marcadores e exclui qualquer item. Comentário: quem escreveu edita/exclui;
  Administrador exclui. Criar/editar projetos segue do Administrador do app.
- **Menções** nos comentários como no CRM: `@Nome`, o servidor confere que são da org e avisa por e-mail (sem desfazer
  o comentário se o e-mail falhar).
- **Histórico**: criar, mudar status, responsável, tipo, épico, prioridade, prazo e pontos viram linhas no histórico.
- **Purge** (desinstalar o app): histórico → comentários → itens (filhos antes dos pais), anexos de `projetos`.
  Projetos (o quadro) continuam como hoje.

## Telas

- `#/o/:org/projetos` — lista de projetos (como hoje), com o nome do app "Kanban".
- `#/o/:org/projetos/:KEY` — **quadro**: colunas por status, arrastar no desktop (`useBoardDrag` do CRM), uma coluna
  por vez no celular, menu "Mover" em todo cartão. Filtros: busca, tipo, responsável ("só meus"), épico, marcador.
  "Criar" rápido (título + tipo) no topo de cada coluna.
- `…/:KEY/lista` — backlog: todos os itens (tabela no desktop, cartões no celular), filtros e ordenação.
- `…/:KEY/epicos` — épicos com progresso (itens concluídos / total) e criação.
- `…/:KEY/itens/:ITEMKEY` — ficha em página inteira: título, descrição, campos ao lado (≥ 62em; embaixo no celular),
  subtarefas (criar e concluir ali), comentários, anexos e histórico.
- `…/:KEY/configuracoes` — Administrador: colunas, tipos e marcadores.
