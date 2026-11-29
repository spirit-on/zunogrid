# Reuniões — design

**Data:** 2026-11-29 · **Status:** aprovado na conversa (as escolhas marcadas "nossa decisão" foram tomadas por nós; a
pessoa pediu para seguir sem mais perguntas).

## Por quê

Chamadas de voz e vídeo para o time (10–15 pessoas) e para gente de fora (clientes), com o servidor **LiveKit** na VPS
da Spiriton (Contabo, Europa; `wss://livekit.spiriton.com.br`, publicado pelo Coolify, mídia direto pelo IP: 7881/tcp,
7882/udp, TURN 3478/udp). Segunda parte do módulo de comunicação, depois das Conversas.

## Metas (parte 1)

- App **Reuniões** (id `reunioes`, categoria Produtividade) instalado pela loja.
- **Salas** da org: fixas (nome) e **"Reunião agora"** (sala avulsa criada na hora).
- **Chamada**: prévia antes de entrar (câmera, microfone, escolha de aparelho, fundo), grade de pessoas, destaque para
  tela compartilhada, borda em quem fala, microfone/câmera/virar câmera/compartilhar tela/fundo/sair. Até 16 pessoas.
- **Fundo desde o começo**: desfoque (leve/forte) e imagem (prontas, desenhadas por nós, ou a da pessoa, que fica só
  no navegador). Processamento no navegador (`@livekit/track-processors`, MediaPipe), arquivos servidos pelo próprio
  Zunogrid (sem CDN de terceiros).
- **Link para quem é de fora**: quem gerencia a sala liga/desliga; convidado entra com o nome; **sala de espera** ligada
  por padrão (qualquer membro da org na chamada aceita/recusa); a sala pode trocar para "entrar direto".
- **Prévia do link** (WhatsApp, Slack, Teams): link em caminho real `https://zunogrid.web.app/r/<código>`, servido por
  uma Function HTTP que devolve HTML com `og:*` e leva para a tela de entrar.

## Fora (por enquanto)

Ligar pelas Conversas (toque, push "está ligando", chamada perdida) — **parte 2**; gravação; imagem de prévia por sala;
agendamento (Calendário); chat dentro da chamada; silenciar os outros.

## Abordagens consideradas

1. **Tela própria com `livekit-client` (escolhida).** Mantine, cara do Zunogrid, carregada só ao abrir uma reunião.
2. `@livekit/components-react`: pronto, mas com o próprio CSS e visual; brigaria com o tema. Rejeitada.
3. Webhook do LiveKit para saber quem está na sala: exige endpoint público novo e segredo de webhook; consultar a API de
   salas do LiveKit (`ListRooms`) quando a lista abre basta. Rejeitada.

Para o link: `#/...` não serve (WhatsApp e afins não leem o fragmento), daí a rota `/r/<código>` reescrita para a
Function `meetLink` no Hosting.

## Como funciona

### Dados

- `reunioes_salas`: `org_id`, `nome`, `avulsa` (SIM/NAO), `espera` (SIM/NAO, padrão SIM), `convite` (64 hex, vazio =
  link desligado), `codigo` (10 letras minúsculas, o do link; vazio = desligado), `criado_por`, `criado_em`,
  `usada_em`.
- `reunioes_espera` (id = id do convidado): `org_id`, `sala_id`, `nome`, `status` (`ESPERA` | `ACEITO` | `RECUSADO` |
  `REMOVIDO`), `pub_id` (documento público do convidado), `criado_em`.
- Convidados: o registro de credencial dos apps ao vivo (`convidados`, tipo `meet`, segredo em SHA-256).

### Ao vivo

- `live/meet.<sala>` (membros da org, regra padrão): `org`, `espera` `{chave: {n: nome, t: ms}}`, `v`. Quem está na
  chamada vê "Fulano quer entrar".
- `live_pub/<pub_id>` (só o convidado conhece o id): `{ status }`. A tela de espera escuta e entra quando vira
  `admitted`.

### LiveKit

- Sala no LiveKit: `zg_<id da sala>`. Antes do token, `CreateRoom` (máx. 16, `empty_timeout` 300 s).
- **Token** (JWT HS256 assinado pela Function, 60 s para entrar; o LiveKit renova o de quem está na chamada): `video: {roomJoin, room, canPublish,
  canSubscribe, canPublishData}`; identidade **opaca** (membro: `m` + HMAC do e-mail por sala; convidado: `g<id>`),
  nome e metadados `{"guest": bool}`. E-mails nunca vão para o LiveKit nem para os outros participantes.
- Quem está na sala: `ListRooms` (uma chamada para a lista toda). Remover alguém: `RemoveParticipant` (convidado: o
  status vira `REMOVIDO` e não ganha token de novo).
- Plataforma: `Platform.meet` (token, salas, remover); memória nos testes. Segredos `LIVEKIT_API_KEY` e
  `LIVEKIT_API_SECRET`; `LIVEKIT_URL` em `.env.zunogrid`. Sem configuração: "Reuniões ainda não configuradas".

### Papéis (nossa decisão)

Leitor entra nas reuniões (é ao vivo); Editor cria salas e "Reunião agora"; quem criou ou o Administrador do app
edita, liga o link, troca a sala de espera e exclui; qualquer membro na chamada aceita/recusa/remove **convidados**;
remover **membro** é de quem gerencia a sala.

### Link público

- `getMeetingInvite(código)` (público): nome da sala, nome e logo da org, se há sala de espera.
- `joinMeetingAsGuest(código, nome)` (público): limites por código (100/h) e por IP (40/h); cria a credencial e, com
  espera, a entrada em `reunioes_espera` + `live_pub`. Sem espera: já aceito.
- `getGuestMeetingToken(credencial)`: só com status aceito.
- Quem tem conta e abre o link: `resolveMeetingCode` leva para a sala dentro da org (se for membro).
- `meetLink` (HTTP, `/r/**`): HTML com `og:title` "<sala> · <org>", `og:description`, `og:image`
  (`/og/reuniao.png`, 1200×630, fixa, nossa), `twitter:card`, e redireciona para `/#/r/<código>`. Código
  inexistente: a mesma página genérica (não revela o que existe).

### Telas

`#/o/:org/reunioes` (salas: em andamento com nº de pessoas, Entrar, Copiar link, ⋮), `#/o/:org/reunioes/:id` (prévia
→ chamada), `#/r/:código` (convidado: nome → espera → chamada; com conta: "entrar com minha conta"). Celular primeiro.

## Desinstalar

`PURGE.reunioes`: espera, convidados `meet` da org, salas e os `live/meet.*`.

## O que fica com quem constrói

Layout da grade, imagens de fundo e da prévia, ícone, textos, sons.
