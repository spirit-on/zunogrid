# Apps desinstalados por padrão e remoção com prazo — plano

> Execução inline (superpowers:executing-plans). Spec: `docs/superpowers/specs/2026-11-29-apps-instalacao-remocao-design.md`.

**Goal:** org nasce sem apps; desinstalar agenda a remoção dos dados em 30 dias; reinstalar no prazo devolve; uma
Function agendada apaga em lotes.

## Global Constraints

- Regras do CLAUDE.md: Firebase só em `platform/`, banco só em `db/`, arquivos só em `storage/`, tudo com `await`.
- `APP_REMOVAL_DAYS = 30` (shared). Trava `apps.<orgId>` para instalar/desinstalar e para a limpeza.
- Mensagem de reinstalar durante a limpeza: "Os dados deste app estão sendo apagados. Tente de novo em alguns minutos."

## Review Focus

1. Limpeza apaga só `org_id` daquela org e só as coleções daquele app (nunca `where` sem `org_id` ou sem recurso).
2. Org no modelo antigo não perde apps e app desligado no modelo antigo não entra em remoção.
3. Reinstalar no prazo cancela; reinstalar depois do prazo é recusado até a limpeza terminar.
4. Rodada interrompida/limitada retoma sem erro (idempotente).
5. CRM sem Contatos/Formulários: servidor recusa gravar contato e gerar link.

## Tasks

### Task 1: Plataforma e banco
- `Store.where(collection, filters, limit?)`, `Store.removeLive(keys)`, `FileStore.removePrefix(prefix)` em
  `types.ts`, `firebase.ts`, `memory.ts`.
- `db/purge.ts`: `takeDocs(collection, filters, limit)` (sem cache; só coleção declarada; filtro precisa ter `org_id`
  ou `recurso_id`/`partida_id`/...), `deleteDocs(collection, ids)`, `removeLiveDocs(keys)`.
- Colunas novas em `organizacoes`: `apps_modelo` ('2' = novo), `apps_instalados`, `apps_remocao` (JSON
  `{app: ISO}`).

### Task 2: Instalar/desinstalar (`orgs/apps.ts`)
- `enabledApps(org)`: modelo novo lê `apps_instalados`; antigo = `APPS` menos `apps_desligados`.
- `appRemovals(org)`; `Organization.appRemovals`.
- `setOrgApps` sob `apps.<org>`: grava modelo novo; desinstalados agora ganham prazo; instalados perdem prazo; recusa
  instalar com prazo vencido. Desligado no modelo antigo não ganha prazo.
- `createOrganization`: modelo novo, sem apps.
- Testes: org nova sem apps; migração; prazo; reinstalar no prazo; recusa após prazo.

### Task 3: Limpeza (`orgs/purge.ts` + `functions.ts`)
- Registro por app (tabela do spec). `runPurge({ batch, budgetMs })` exportado em `index.ts` (testes).
- `purgeApps` = `onSchedule('every 60 minutes')`, `southamerica-east1`, 540 s.
- Ao terminar: tira de `apps_remocao` e limpa exceção de papel do app nos vínculos.
- Testes: antes do prazo nada; depois apaga só aquele app/org (CRM com anexo e arquivo, formulário, retro com live,
  quiz com live_pub); lotes pequenos em várias rodadas; reinstalar após terminar instala vazio.

### Task 4: Ligações entre apps
- CRM: contato só com Contatos instalado (gravar recusa; quadro não lista contatos). Formulários: `listFormTemplates`
  e `createDealFormLink` exigem Formulários instalado.
- Testes.

### Task 5: Front + mock
- Loja: estados Instalado / Disponível / Em remoção (data + Reinstalar); confirmação de desinstalar com data e o que
  apaga (`APP_DATA_SUMMARY` no shared). Lançador vazio. CRM: campo Contato e aba Formulários conforme apps.
- Mock: org nova sem apps, prazo, reinstalar.

### Task 6: Textos e docs
- Política de privacidade + `LEGAL_UPDATED_AT`; CLAUDE.md (catálogo/loja, regra das Functions, "para construir um
  app: declare o que apagar em `orgs/purge.ts`").
