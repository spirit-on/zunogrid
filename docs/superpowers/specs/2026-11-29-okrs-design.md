# OKRs — design

**Objetivo:** app separado para o roadmap executivo: objetivos por ciclo, os resultados-chave (os critérios que dizem
se o objetivo foi atingido), check-ins de progresso e o desdobramento empresa → times → pessoas.

## Modelo

- **Ciclo** (`okr_ciclos`): nome ("2027 · 1º tri"), início e fim (AAAA-MM-DD). Administrador do app cria, edita e
  exclui (só ciclo vazio).
- **Objetivo** (`okr_objetivos`): ciclo, título, descrição, nível `COMPANY | TEAM | PERSONAL`, time (texto, no nível
  TEAM), dono (membro), **alinhado a** (`pai_id`: objetivo de outro nível, de qualquer ciclo — é o que monta o
  desdobramento), iniciativas (JSON: `[{id, title, done}]`, o "como" do objetivo).
- **Resultado-chave** (`okr_krs`): objetivo, título, tipo `NUMBER | PERCENT | CURRENCY | MILESTONE`, valor inicial,
  meta, atual, unidade, dono, confiança (`ON_TRACK | AT_RISK | OFF_TRACK`, a do último check-in).
- **Check-in** (`okr_checkins`): KR, valor, confiança, nota, autor, data. Muda o "atual" e a confiança do KR.
- **Progresso** (`packages/shared/src/okrs.ts`, igual no front e no servidor): KR = (atual − inicial) / (meta −
  inicial), entre 0 e 1 (meta menor que o inicial também vale: reduzir); marco = 0 ou 1. Objetivo = média dos KRs.
  "Esperado" = fração do ciclo já passada; a tela compara (atrás do esperado = alerta).

## Papéis (app `okrs`)

Leitor vê. Editor cria objetivos e KRs e faz check-in em qualquer KR da org (o time inteiro atualiza). Editar e excluir
objetivo/KR: quem criou, o dono do objetivo ou o Administrador. Ciclos: Administrador.

## Telas

- `#/o/:org/okrs` — seletor de ciclo (o atual pela data); abas **Objetivos** (árvore: os da empresa com os alinhados
  abaixo, cada um com barra de progresso, confiança e os KRs) e **Roadmap** (ciclos lado a lado em ordem, objetivos por
  nível com progresso; no celular, um ciclo depois do outro).
- `#/o/:org/okrs/:id` — objetivo: KRs com progresso e check-in (valor, confiança, nota), histórico de check-ins de cada
  KR, iniciativas (lista de tarefas), alinhamento (acima e abaixo).

Desinstalar apaga check-ins, KRs, objetivos e ciclos.
