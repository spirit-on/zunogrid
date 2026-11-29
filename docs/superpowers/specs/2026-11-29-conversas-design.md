# Conversas — design

**Data:** 2026-11-29 · **Status:** aprovado na conversa (a pessoa pediu para seguir sem novas perguntas; as decisões
marcadas "nossa decisão" foram tomadas por nós).

## Por quê

O time (10 pessoas hoje, até ~15) precisa de comunicação interna dentro do Zunogrid: canais, conversas diretas e
status de presença, no estilo do Discuss do Odoo. É a primeira parte de um módulo maior de comunicação; Feed/mural,
Reuniões (LiveKit na VPS) e Calendário vêm depois, cada um com seu design.

**Objetivo de custo:** caber na cota gratuita do Firebase (50 mil leituras e 20 mil gravações/dia no Firestore, 2
milhões de chamadas/mês nas Functions). O que custa de verdade são as mídias (download do Storage, ~US$ 0,12/GB).

## Metas

- App **Conversas** (id `conversas`) na loja da org, categoria Produtividade.
- **Canais** públicos (qualquer membro do app vê e entra) e privados (só convidados); **conversas diretas** com 1
  pessoa ou um grupo pequeno (até 8 pessoas).
- **Mensagens**: texto com formatação leve (`*negrito*`, `_itálico_`, `` `código` ``, links clicáveis), emoji,
  **responder citando**, **reações**, editar/apagar a própria, **@menção**, **fixar**.
- **Mídias**: fotos (na conversa, toque abre grande), **vídeos** (tocam na conversa), **áudio** (arquivo ou mensagem de
  voz gravada pelo microfone) e **documentos** (cartão com nome e tamanho). Até **100 MB** por arquivo.
- **Não lidas**: contadores por conversa, linha "novas", total no título da aba e no lançador da org.
- **Status**: online/ausente automáticos, **não perturbe** e frase de status.
- **Avisos**: **notificação push** (o Zunogrid vira app instalável: manifesto + service worker) para mensagem direta,
  @menção e canais em "avisar tudo"; **e-mail** depois de ~15 min sem ler para quem não tem push ativo; "não
  perturbe" segura os avisos.

## Fora (por enquanto)

Threads em painel, busca em todas as mensagens, chamadas/reuniões, mensagens agendadas, Feed, Calendário, mídias na
VPS, pré-visualização de links (embed), confirmação de leitura por mensagem.

## Abordagens consideradas

1. **Modelo "ao vivo" do Zunogrid, enxuto (escolhido pela pessoa).** Canal leve `live/chat.<conversa>` com o número
   do último evento; a tela escuta e busca pela Function só a conversa aberta. Quem lê o quê é decidido no servidor
   (testado). ~0,5–1 s para a mensagem aparecer.
2. Tela escuta as mensagens direto no Firestore: mais rápido e menos chamadas, mas a permissão de ler conversas
   privadas iria para as regras do Firestore, que não têm testes. Rejeitado.
3. WebSocket + Redis na VPS: segundo back-end para manter, não compensa para 15 pessoas. Rejeitado.

Mídias: **envio e reprodução direto pelo Storage por link assinado de uso curto** (escolhido), em vez de base64 pela
Function (limite de 10 MB, vídeo não toca enquanto baixa).

## Como funciona

### Dados (Firestore; campos de texto, como o resto do app)

- `chat_conversas`: `tipo` (`CANAL` | `DIRETA`), `nome`, `descricao`, `privado` (`SIM`/`NAO`; direta é sempre
  privada), `chave_direta` (e-mails ordenados, para achar a direta existente), `criado_por`, `criado_em`, `seq`
  (último evento), `total` (mensagens), `ultima_em`, `ultima_previa`, `ultimo_autor`, `fixadas` (JSON de seqs),
  `arquivada`.
- `chat_membros` (id `<conversa>_<chave do e-mail>`): `conversa_id`, `email`, `lida_seq`, `lida_total`, `avisar`
  (`TUDO` | `MENCOES` | `NADA`; padrão TUDO na direta, MENCOES no canal), `vendo_em` (última leitura com a conversa
  aberta), `entrou_em`.
- `chat_mensagens` (id `<conversa>_<seq 9 dígitos>`): `conversa_id`, `seq`, `pagina` (= ⌊seq/50⌋), `tipo` (`MSG` |
  `ATUALIZA`), `alvo` (seq da mensagem que um `ATUALIZA` muda), `autor`, `texto`, `resposta_a` (seq), `anexos`
  (JSON), `reacoes` (JSON `{emoji: [e-mails]}`), `mencoes` (JSON de e-mails), `editada_em`, `apagada`, `criado_em`.
- `chat_envios` (temporário): link de envio emitido e ainda não usado numa mensagem (caminho, quem, conversa, tipo,
  tamanho declarado, vence).
- `chat_push`: inscrições de push (id = hash do endpoint; e-mail, endpoint, chaves).
- `chat_avisos`: e-mails pendentes (pessoa, conversa, vence) para o resumo de ~15 min.
- `chat_status` (id `<org>_<chave do e-mail>`): status manual (`NAO_PERTURBE` ou vazio) e frase.

**Por que páginas:** o `Store` só filtra por igualdade (sem índice composto). "Mensagens depois do seq N" vira
"páginas ⌊N/50⌋ em diante" (filtro `conversa_id` + `pagina`), e o histórico é página a página para trás.

**Edições como eventos:** editar, apagar, reagir e fixar atualizam a mensagem original **e** gravam um evento
`ATUALIZA` (novo seq) com o estado completo dela. Quem está com a conversa aberta recebe o evento na busca seguinte;
quem abre depois já lê a original atualizada (o evento é repetido e inofensivo). Como o histórico carrega do mais novo
para o mais velho, os eventos sempre chegam antes das originais.

### Ao vivo (Firestore `live/`, só leitura pelo id)

- `live/chat.<conversa>`: `org`, `seq`, `total`, `publico` (canal público) ou `membros` (lista de e-mails). A regra só
  deixa ler quem está na lista (ou membro da org, se público). **Fechado sem esses campos** (como o `dono` do
  Documentos).
- `live/chatu.<org>.<chave do e-mail>`: `dono` + `versao` — muda quando a pessoa entra/sai de conversas (nova direta,
  convite para canal). Só o dono lê.
- `live/chatp.<org>`: presença da org (`{chave: {s: estado, t: quando, m: frase}}`), lida por membros da org.
  Regravada só quando o estado muda ou a cada **4 min** (online = marca de menos de 5 min). Custo: ~1,5 mil
  gravações/dia para 15 pessoas.

A tela escuta o próprio `chatu`, o `chatp` e o `chat.<id>` de cada conversa em que está. Não lidas = `total` do
canal − `lida_total` do membro, **sem chamar a Function**; só a conversa aberta chama `pullChat`.

### Mídias

1. `startChatUpload(conversa, {nome, tipo, tamanho})` confere acesso e limite (100 MB) e devolve um **link PUT
   assinado** (15 min, preso ao tipo do arquivo) para `anexos/<org>/conversas/<conversa>/<uuid>-<nome>`.
2. O navegador envia direto ao Storage (fotos reduzidas antes, até 2560 px, menos GIF).
3. `sendChatMessage` recebe os ids de envio; o servidor confere que o arquivo existe e o tamanho real (≤ limite) e
   grava os anexos na mensagem (tipo `image` | `video` | `audio` | `file`, nome, tamanho, duração/dimensões
   informadas).
4. `getChatMediaUrl(conversa, seq, índice)` devolve um **link GET assinado** (6 h), com download forçado para o que não
   é mídia. O Storage continua fechado para quem não passa pela Function.

O CORS do bucket (PUT/GET a partir do `APP_URL`) é configurado pela própria Function na primeira emissão de link
(nossa decisão: dispensa passo manual no console).

### Avisos

- **Push** (Web Push padrão, VAPID; as chaves são geradas pelo servidor e guardadas em `_config/push`, sem passo
  manual). Quem recebe: membros da conversa, menos o autor, conforme `avisar` (direta: tudo; canal: menções ou tudo),
  menos quem está em "não perturbe" e quem leu a conversa nos últimos 90 s (está nela). Inscrição expirada (404/410) é
  apagada.
- **E-mail**: para os mesmos casos, quem **não tem push ativo** ganha um aviso pendente; a Function agendada
  `chatTasks` (a cada 10 min) manda um e-mail por pessoa com o que continua sem ler há ≥ 15 min (no máximo 1 por hora
  por pessoa) e apaga envios de mídia vencidos e não usados.
- O app instalável: `manifest.webmanifest`, ícones do isotipo, `sw.js` (mostra a notificação, ao tocar abre a
  conversa). No iPhone, só com o Zunogrid na tela inicial (a tela explica).

### Papéis (nossa decisão)

- Conversa é participação ao vivo: **Leitor** manda mensagens e conversa direto, mas não cria canal.
- **Editor** cria canais; quem criou o canal ou o **Administrador do app** edita nome/descrição, convida e remove
  membros de canal privado, arquiva. Qualquer membro de um canal privado convida outros membros da org.
- Apagar mensagem: o autor; o Administrador do app apaga qualquer uma em canal.
- Direta: não se sai nem se arquiva; some da lista ao "ocultar" (volta com mensagem nova) — **nossa decisão:
  fica para depois**; nesta entrega a direta fica na lista.

### Telas

Desktop (≥ 62em): barra da esquerda com as conversas (filtros Todas/Não lidas, busca, "+ Canal", "+ Conversa"),
centro com a conversa (cabeçalho com nome, descrição, fixadas, membros), direita com membros (online/ausente/offline;
recolhível). Celular: uma coluna por vez (lista → conversa → membros), voltar pelo cabeçalho. Rotas
`#/o/:orgKey/conversas` e `#/o/:orgKey/conversas/:conversaId`.

Campo de mensagem: Enter envia (Shift+Enter quebra linha; no celular, botão), clipe para anexos, microfone para voz,
emoji, `@` abre a lista de pessoas. Mensagens agrupadas por autor e dia, divisória "novas", reações embaixo, menu da
mensagem (responder, reagir, editar, apagar, fixar) acessível por toque.

### Limites (`CHAT_LIMITS`)

Mensagem 4.000 caracteres; 10 anexos por mensagem; arquivo 100 MB; nome de canal 2–60; descrição 300; direta até 8
pessoas; 50 fixadas; frase de status 80; página 50.

## Desinstalar

`PURGE.conversas`: mensagens, membros, envios, avisos, conversas, status da org, canais ao vivo (`chat.*`, `chatu.*` da
org, `chatp.<org>`) e os arquivos `anexos/<org>/conversas/`. Inscrições de push são da pessoa, não da org: ficam.

## O que fica com quem constrói

Detalhes de layout, ícone do app, textos, o parser de formatação, a gravação de voz (MediaRecorder: webm/opus ou mp4
no Safari) e o mock do `pnpm dev` (tudo no navegador, abas conversando por `BroadcastChannel`, mídias como `blob:`).
