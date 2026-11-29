# App Documentos — fase 1: Zuno Docs com edição simultânea — design

## Intenção

O app **Documentos** vira o "Drive" da organização: um lugar onde nascem e moram os documentos do time. A família
terá três tipos — **Zuno Docs** (texto), **Zuno Show** (slides) e **Zuno Sheet** (planilha). Começamos pelo
**Zuno Docs**: páginas no estilo Notion (árvore de páginas à esquerda, página com ícone, título e editor por blocos
à direita) com **edição simultânea** desde o início — várias pessoas na mesma página veem o texto e o cursor umas
das outras.

É relevante para o time: documentação interna (FAQ, playbooks, guias) e documentos escritos a várias mãos.

## Metas

1. Árvore de páginas por org, com subpáginas sem limite prático de profundidade, reordenar e mover (arrastar no
   desktop; menu "Mover para…" no toque).
2. Duas seções: **Organização** (todos os membros veem) e **Privado** (só quem criou vê).
3. Editor por blocos: `/` para inserir; títulos 1–3, parágrafo, listas (marcadores, numerada, checklist),
   citação, código, divisória, tabela, imagem, arrastar blocos; negrito/itálico/sublinhado/tachado/código/link/cor.
4. Ícone (emoji) e título da página; bloco **Sumário** que lista os títulos da página e leva até eles (como na
   imagem de referência).
5. **Edição simultânea**: o que um escreve aparece para os outros em até ~1 s; quem está na página aparece no topo
   e o cursor/seleção dos outros aparece com o nome e a cor da pessoa (atualizado com o mesmo atraso).
6. Salva sozinho; sem botão Salvar. Queda de rede não perde texto: o que não foi enviado sai quando a rede voltar
   (e a aba avisa antes de fechar com algo pendente).
7. Mobile first como o resto: árvore atrás do menu no celular, editor na largura toda.
8. Desinstalar o app apaga tudo pelo mecanismo existente (`PURGE` + `APP_DATA_SUMMARY`).

## Não metas (fase 1)

- Zuno Show e Zuno Sheet; envio de arquivos soltos (PDF, planilhas do Excel) e pastas de arquivos — fases seguintes.
- Histórico de versões, lixeira, comentários, menções, busca no texto (a busca da fase 1 é pelo título), modelos de
  página, exportar (PDF/Word), compartilhar página com pessoas específicas ou por link público.
- Edição offline prolongada (só a queda curta da meta 6).

## Anti-metas

- Texto de um sumir ou voltar atrás porque outro editou ao mesmo tempo.
- Página privada aparecer, de qualquer forma (título, árvore, cursores), para outra pessoa.
- Leitor conseguir alterar uma página.
- Custo fixo mensal novo ou fornecedor novo com o texto dos documentos.

## Abordagens consideradas (escolhida: A)

- **A — Yjs pelo nosso Firebase** (escolhida pelo usuário): as edições vão pela Function `api`, ficam no Firestore e
  as outras telas são avisadas pelo canal `live/` que Poker e Retro já usam. Sem fornecedor nem custo fixo; atraso
  de ~0,5–1 s; uma chamada à Function a cada rajada de digitação.
- B — Serviço pronto (Liveblocks, Tiptap Cloud): instantâneo, menos código; mensalidade em dólar e o texto num
  serviço de fora.
- C — Servidor de tempo real próprio no Cloud Run (Hocuspocus): instantâneo, dados no Google; servidor ligado o tempo
  todo e infraestrutura nova.

Com Yjs, trocar A por C depois muda só o transporte: editor e documentos gravados ficam iguais.

## Decisões

### Bibliotecas

- **BlockNote** (`@blocknote/core`, `@blocknote/react`, `@blocknote/mantine`, 0.57, MPL-2.0; a versão Mantine aceita
  Mantine 9). Só os pacotes MPL; os de exportação (`xl-*`) têm outra licença e ficam fora.
- **Yjs** (`yjs`, MIT) no front e no servidor (o servidor só junta e confere atualizações; não entende o conteúdo).
- A tela do Documentos é carregada sob demanda (`lazy`), como as outras: o editor não pesa no pacote inicial.

### Dados (coleções novas)

- `docs_itens`: um item da árvore. `id`, `org_id`, `tipo` (`DOC` na fase 1; depois `PASTA`, `ARQUIVO`, `SHOW`,
  `SHEET` — o Drive cresce sem migrar), `pai_id` (vazio = raiz), `ordem` (texto de ordenação entre irmãos),
  `titulo`, `icone` (emoji), `privado` (`SIM`/vazio), `criado_por`, `criado_em`, `editado_por`, `editado_em`.
  Subpágina herda o `privado` da raiz; mover entre Organização e Privado move a subárvore inteira. Levar para o
  Privado só pode quem criou todas as páginas da subárvore (ninguém "some" com a página de outro); trazer do
  Privado para a Organização, quem a criou.
- `docs_conteudo` (id = id do item): `estado` (atualização Yjs completa, base64), `seq` (última atualização já
  incluída), `org_id`.
- `docs_atualizacoes`: `id` = `<item>_<seq com zeros>`, `item_id`, `org_id`, `seq`, `dados` (atualização Yjs,
  base64), `autor`, `criado_em`.

O título fica fora do Yjs (campo do item, gravado com ~1 s de espera, último a gravar vence): a árvore e a busca
leem só `docs_itens`.

### Sincronização (abordagem A)

- **Abrir** (`openDocPage`): devolve o item, `estado` + `seq` do conteúdo e as atualizações depois desse `seq`, e a
  presença.
- **Enviar** (`pushDocUpdate(itemId, dados, desde)`): o front junta as mudanças locais a cada ~400 ms numa
  atualização só (uma chamada por vez; o que chegar enquanto isso vai na próxima). O servidor confere acesso
  (Editor; página privada só de quem criou), confere que `dados` é uma atualização Yjs válida e menor que 256 KB,
  dá o próximo `seq` sob a trava `docs.<item>`, grava, troca a versão do `live/docs.<item>` e devolve as
  atualizações de outros depois de `desde` (poupa uma busca).
- **Receber**: a tela escuta `live/docs.<item>` (`watchVersion`); quando a versão muda, `pullDocUpdates(itemId,
  desde)` devolve as atualizações novas — ou, se elas já foram compactadas, o `estado` completo (aplicar o estado
  inteiro de novo é seguro no Yjs). Reserva a cada 12 s, como no `useLive`.
- **Compactar**: quando passam de 100 atualizações soltas, o servidor (na mesma chamada do envio, sob a trava)
  junta `estado` + atualizações (`Y.mergeUpdates`), grava o novo `estado`/`seq` e apaga as soltas. Página com
  `estado` acima de ~700 KB recusa novas edições com aviso ("Esta página ficou grande demais; divida em
  subpáginas") — o Firestore guarda até 1 MB por documento.
- **Cursores e presença**: o front manda sua posição (awareness do Yjs, codificada) junto do envio ou, só movendo o
  cursor, no máximo a cada ~1 s (`setDocCursor`). Ficam no documento `live/docs.<item>` (mapa por pessoa: nome,
  cor, posição, horário; some depois de 25 s). Nada de texto da página nem título nesse documento.
- **Regra do Firestore**: hoje `live/{key}` tem `allow read` (inclui listar), então um membro poderia listar os
  canais da org e descobrir que existe uma página privada e quem está nela. Trocar para `allow get` (o front só
  escuta documento por id; conferir que nenhum código lista `live/`).
- **Leitor**: abre e recebe as edições ao vivo; o editor fica só leitura; o servidor recusa envio.

### Árvore e páginas

- `listDocItems(orgId)`: os itens da org mais os privados de quem pede (nunca os privados de outros), sem conteúdo.
- `createDocPage(orgId, { paiId?, privado, titulo?, icone? })`, `updateDocItem` (título, ícone), `moveDocItem(id,
  paiId, antesDe?)` (recusa mover para dentro de si mesmo/descendente), `deleteDocItem` (apaga o item, as
  subpáginas, conteúdo, atualizações, imagens e o `live/`; confirmação no front dizendo quantas subpáginas vão
  junto).
- Árvore no front: `docs_itens` da org cabem numa listagem (centenas de páginas); expandido/recolhido guardado em
  `smarthub.docs.expanded.<org>`.

### Imagens

- Envio pela Function, como anexos: `anexos/<org>/documentos/<item>/<uuid>-<nome>`, até 10 MB, só imagens
  (png, jpg, webp, gif). O bloco guarda `zuno-file:<caminho>`; o BlockNote resolve (`resolveFileUrl`) baixando pela
  Function e virando `blob:` (guardado em memória na tela). A leitura confere o acesso à página do caminho.
- Excluir a imagem do texto não apaga o arquivo na hora (outro pode desfazer); os arquivos saem com a página ou com
  o app.

### Permissões (papéis por app, como hoje)

| | Organização | Privado |
|---|---|---|
| Leitor | vê | — (não cria páginas) |
| Editor | vê, cria, edita, move; exclui o que criou | as próprias |
| Administrador do app | tudo, inclusive excluir de outros | as próprias |

Página privada é só de quem criou: nem Administrador do app nem OWNER global a veem. Ela vai embora com o app
desinstalado. Quem sai da org deixa de ver; as páginas privadas dela ficam guardadas (voltam se ela voltar).

### Catálogo, limpeza e textos

- Catálogo: o app continua `documentos` ("Documentos"), descrição nova: "Documentos do time no estilo Notion, com
  edição simultânea." Os tipos ganham os nomes Zuno Docs/Show/Sheet dentro do app. `status: 'ready'`.
- `PURGE.documentos`: atualizações → conteúdo → itens, arquivos `anexos/<org>/documentos/`, `live/docs.<id>`.
  `APP_DATA_SUMMARY.documentos`: "todas as páginas, inclusive as privadas, e as imagens delas".
- Política de privacidade: conteúdo dos documentos e imagens guardados no Firebase (mesma seção dos dados dos apps);
  atualizar `LEGAL_UPDATED_AT`.
- Mock (`api/mock.ts`): páginas em memória; a edição simultânea no mock é entre abas do mesmo navegador
  (`BroadcastChannel`) — o suficiente para ver os cursores no dev.

### Custo (estimativa)

Cinco pessoas digitando sem parar: ~12 chamadas/s ≈ 45 mil chamadas e ~130 mil gravações por hora — centavos de
dólar por hora de edição intensa. Página parada não custa nada.

## Para o construtor decidir

- Formato do campo `ordem` (ex.: fracionário em texto) e o algoritmo de reordenar.
- Paleta de cores dos cursores (da paleta do Mantine; não precisa ser fixa por pessoa).
- Como o bloco Sumário é feito (bloco personalizado do BlockNote que lê os títulos do documento).
- Detalhes visuais da árvore e do topo da página, dentro das regras de UI do CLAUDE.md (quadrado, largura total,
  rodapé, toque ≥ 44px).
- Testes do servidor: envio/recebimento com duas pessoas, compactação, recusa de Leitor e de página privada alheia,
  `estado` grande demais, mover para descendente, exclusão em cascata, limpeza do app.

## Riscos

- O BlockNote ainda é 0.x: travar a versão exata e testar a atualização antes de subir.
- O atraso de ~1 s nos cursores é perceptível; se incomodar, o caminho é a abordagem C (só transporte).
- Atualização Yjs malformada poderia quebrar a página: o envio confere o formato (`Y.decodeUpdate`) antes de
  gravar; se mesmo assim a compactação falhar, ela não grava estado novo, registra no log e deixa as atualizações
  soltas como estão.
