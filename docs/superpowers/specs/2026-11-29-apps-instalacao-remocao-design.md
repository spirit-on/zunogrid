# Apps desinstalados por padrão e remoção de dados com prazo de arrependimento

## Intenção

Hoje todo app nasce instalado em todas as orgs, e desinstalar só tira o app do menu: os dados ficam para sempre. O
dono do Zunogrid quer o contrário: **a org só tem o que decidiu instalar**, e **desinstalar apaga os dados do app**.
Como apagar é irreversível e um clique errado do admin da org perderia, por exemplo, o CRM inteiro, há um **prazo de
arrependimento de 30 dias**: reinstalar nesse prazo devolve tudo. Vencido o prazo, a limpeza roda sozinha, em segundo
plano.

## Objetivos

1. Org nova nasce **sem nenhum app instalado**; app novo no catálogo também não aparece instalado em ninguém.
2. Desinstalar marca o app como "em remoção" com data de apagar = agora + 30 dias. Durante o prazo os dados ficam
   guardados, mas **ninguém acessa** (o app está desinstalado: `requireOrgApp` recusa, como hoje).
3. Reinstalar dentro do prazo cancela a remoção e devolve tudo como estava.
4. Vencido o prazo, uma **limpeza agendada** apaga os documentos do Firestore e os arquivos do Storage do app naquela
   org, em lotes, e continua na rodada seguinte se não terminar.
5. A loja mostra o estado: "Desinstalado · dados apagados em DD/MM · Reinstalar recupera tudo".

## Não-objetivos

- "Apagar agora" (pular o prazo). Fica para depois, se alguém pedir (LGPD, por exemplo).
- E-mail avisando antes de apagar. A loja já mostra a data; dá para acrescentar depois.
- Exportar os dados antes de apagar.
- Upstash ou qualquer fila de fora do Firebase.

## Anti-objetivos (seria fracasso mesmo funcionando)

- Apagar dado de **outro** app ou de **outra** org.
- Apagar algo antes do prazo, ou apagar um app que foi reinstalado.
- Um app que já estava desinstalado antes desta mudança ter os dados apagados sem ninguém ter pedido.
- Uma org que já usa o Zunogrid perder apps do menu por causa da migração.

## Abordagens consideradas

- **A. Limpeza agendada (escolhida pelo dono).** Uma Function nova (`onSchedule`, de hora em hora) procura remoções
  vencidas e apaga um lote por rodada, retomando na próxima. Simples, sem fornecedor novo; o Cloud Scheduler tem 3
  tarefas grátis por conta. Um app grande pode levar algumas horas para sumir, o que não importa depois de 30 dias.
- **B. Fila de tarefas (Cloud Tasks, `onTaskDispatched`).** Mais rápida, com novas tentativas prontas, mas são mais
  peças e configuração para um ganho de velocidade que o prazo torna irrelevante.
- **C. Upstash QStash.** Descartada: mais um fornecedor, mais um segredo, e um endpoint público para proteger.

## Decisões do dono

- Apps nascem desinstalados; instalar só quando alguém quiser.
- Desinstalar apaga os dados, **com prazo de arrependimento**.
- Processo assíncrono pela abordagem A.

## Desenho

### Estado na org

- A org passa a guardar os **instalados** (nova coluna, por exemplo `apps_instalados`, ids separados por vírgula) e as
  **remoções pendentes** (nova coluna, por exemplo `apps_remocao`, JSON `{ "crm": "<ISO de quando apagar>" }`).
- `enabledApps(org)` lê `apps_instalados`. Org nova grava vazio.
- **Migração preguiçosa** das orgs que já existem: enquanto a org estiver no modelo antigo (marcador para distinguir
  "migrada e sem apps" de "não migrada"; o construtor escolhe a forma), os instalados são os `ready` que não estão em
  `apps_desligados` — exatamente o que ela vê hoje. A primeira gravação (`setOrgApps`) já grava no modelo novo.
- **Apps que já estavam desinstalados antes desta mudança não entram em remoção** (foi prometido que os dados
  ficavam). Para apagar, o admin reinstala e desinstala de novo. *(Escolha minha: é a opção que não apaga nada sem
  pedido.)*

### Instalar e desinstalar (`setOrgApps`, quem gerencia a org)

- Desinstalar: tira de `apps_instalados` e grava `apps_remocao[app] = agora + 30 dias`. Reinstalar e desinstalar de
  novo recomeça os 30 dias (é um pedido novo).
- Instalar: põe em `apps_instalados` e apaga `apps_remocao[app]` — cancela a remoção, dados intactos.
- Instalar um app cuja limpeza **já começou** (prazo vencido) é recusado com "Os dados deste app estão sendo
  apagados. Tente de novo em alguns minutos." — evita reinstalar sobre dados pela metade. A recusa e a limpeza usam a
  mesma trava `apps.<org>`.
- `Organization` ganha as datas de remoção pendentes (para a loja mostrar).
- O desinstalar na tela vira uma confirmação explícita: nome do app, "os dados serão apagados em DD/MM", e o que o app
  guarda (ex.: "oportunidades, tarefas, histórico e anexos do CRM").

### Limpeza agendada

- Nova Function `purgeApps` em `functions.ts`: `onSchedule` de hora em hora, `southamerica-east1`, com tempo-limite
  maior que a `api` (ex.: 540 s) e um orçamento de tempo interno para parar com folga.
- Não é chamável de fora (não é `onCall`/HTTP público). A regra 3 do CLAUDE.md muda para: "uma Function para o front
  (`api`) e uma agendada (`purgeApps`)".
- A cada rodada: lê as orgs (são poucas), pega as remoções com prazo vencido e, para cada uma, sob a trava
  `apps.<org>`, apaga um lote. Quando o app daquela org fica vazio, tira a entrada de `apps_remocao` e limpa a
  exceção de papel daquele app nos vínculos (`membros_organizacao.apps`).
- Idempotente: se a rodada morrer no meio, a próxima recomeça do que sobrou. Sempre filtra por `org_id`.
- O que apagar fica num **registro por app** no servidor (um lugar só, para app novo declarar o seu):

  | App | Firestore | Storage / outros |
  |---|---|---|
  | `projetos` | `projetos` | — |
  | `contatos` | `contatos`, `marcadores_contato` | — |
  | `crm` | `crm_etapas`, `crm_oportunidades`, `crm_historico`, `crm_tarefas`, `crm_marcadores`; `formularios_links` e `formularios_respostas` com `oportunidade_id` | anexos com dono `crm` (linhas em `anexos` + arquivos) |
  | `formularios` | `formularios`; `formularios_respostas` sem `oportunidade_id` | anexos com dono `formularios` + o prefixo `anexos/<org>/formularios/` (pega os órfãos) |
  | `roleta` | `roletas` | — |
  | `retro` | `retros`, `retro_cartoes`, `retro_acoes` | documentos `live/retro.<id>` |
  | `poker` | `poker_salas`, `poker_itens` | documentos `live/poker.<id>` |
  | `quiz` | `quizzes`, `quiz_partidas`, `quiz_jogadores`, `quiz_respostas` | `live_pub/<liveId>` das partidas, convites (`convidados`, `convites_pin`) das partidas |

  Apps `soon` não têm dados; o registro só precisa cobrir os `ready`. Os ids do catálogo são a fonte; o construtor
  confere os nomes exatos das coleções e colunas no código.
- A plataforma (`platform/types.ts`, `firebase.ts`, `memory.ts`) ganha só o que faltar: consulta por igualdade **com
  limite** (para apagar em lotes sem ler a org inteira), remover documentos de `live/` e `live_pub/`, e remover
  arquivos por prefixo no Storage.

### Ligações entre apps

- **CRM × Contatos:** com Contatos desinstalado (ou apagado), o CRM esconde o campo Contato e não aceita gravar um;
  oportunidades antigas só perdem o vínculo (o CRM já ignora contato que não existe).
- **CRM × Formulários:** a aba Formulários da oportunidade passa a exigir o app Formulários instalado
  (`listFormTemplates` deixa de abrir exceção). Sem ele, a aba mostra "Instale o app Formulários". Os links já
  gerados e as respostas recebidas pertencem ao CRM (são apagados com o CRM, não com Formulários). *(Escolha minha:
  com apps nascendo desinstalados, deixar o CRM ler modelos de um app desinstalado e em remoção seria acessar dado
  "guardado".)*
- Desinstalar um app de que outro depende não é bloqueado; a confirmação avisa ("o CRM deixa de mostrar o
  contato das oportunidades").

### Front

- **Loja:** card com três estados — Instalado (Abrir · ⋮ Desinstalar), Disponível (Instalar), Em remoção
  ("Dados apagados em DD/MM" + Reinstalar). O filtro "não instalados" inclui os em remoção.
- **Lançador vazio** (org nova): para quem gerencia, "Nenhum app instalado ainda" + botão para a loja; para os
  outros, "Nenhum app instalado. Peça a um administrador da organização."
- Mobile first como o resto (confirmação em modal, tela cheia no celular se precisar).
- Mock do dev (`api/mock.ts`) acompanha: org nova sem apps, desinstalar com data, reinstalar.

### Textos e documentação

- Política de privacidade (`components/legal/texts.tsx`): dizer que os dados de um app são apagados 30 dias depois de
  desinstalado; atualizar `LEGAL_UPDATED_AT`.
- CLAUDE.md: loja e catálogo (instalados, remoção), regra das Functions, registro de limpeza ("para construir um app:
  declare o que apagar").

## Testes (servidor, plataforma em memória)

- Org nova sem apps; app sem instalar recusa (`requireOrgApp`).
- Org antiga (modelo antigo) continua com os mesmos apps; o primeiro `setOrgApps` migra sem perder nenhum.
- Desinstalar grava o prazo; reinstalar no prazo devolve os dados intactos.
- Limpeza antes do prazo não apaga nada; depois do prazo apaga só aquele app daquela org (outra org com o mesmo app e
  outro app da mesma org ficam intactos), inclusive anexos e arquivos.
- Limpeza em lotes: com mais dados que um lote, termina em várias rodadas; rodada interrompida retoma.
- Reinstalar durante a limpeza é recusado; depois que termina, instala vazio.
- App desinstalado no modelo antigo não é apagado.
- CRM sem Contatos/Formulários: campo e aba indisponíveis no servidor.
- O relógio dos testes já avança com `env.state.clockOffset`.

## O que fica para o construtor

- Nome exato das colunas novas e do marcador de migração.
- Tamanho do lote e orçamento de tempo da rodada.
- Como expor a limpeza aos testes (ex.: uma função `runPurge(now)` que a Function agendada chama).
- Ordem de apagar dentro de um app (filhos antes dos pais é o mais seguro para retomar).
