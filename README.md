<p align="center">
  <img src="brand/zunogrid/logo.svg" alt="Zunogrid" width="260">
</p>

<p align="center">
  <b>CRM, contatos, formulários e dinâmicas de time num só lugar: feito para o celular, aberto para todos.</b><br>
  <sub>An open-source, mobile-first business suite (CRM, contacts, forms and team rituals) built on Firebase. Docs in Portuguese.</sub>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licença AGPL-3.0" src="https://img.shields.io/badge/licen%C3%A7a-AGPL--3.0-6a2bbd"></a>
  <img alt="React + Mantine" src="https://img.shields.io/badge/front-React%20%2B%20Mantine-6a2bbd">
  <img alt="Firebase" src="https://img.shields.io/badge/back-Firebase-ffc21a">
  <img alt="Mobile first" src="https://img.shields.io/badge/mobile-first-2f0f5c">
</p>

<p align="center">
  <img src="docs/screenshots/crm.png" alt="Funil de vendas do CRM" width="900">
</p>

---

O **Zunogrid** organiza o trabalho de pequenas empresas e times em **organizações** com **apps** que se instalam
conforme a necessidade, no estilo de uma suíte de negócios. Tudo nasce para a tela de 360px e se amplia para o
computador; nada depende de passar o mouse por cima.

## O que vem dentro

| App | Para quê |
| --- | --- |
| **CRM** | Funil de vendas em quadro (arrastar no computador, uma etapa por vez no celular), receita prevista, prioridade em estrelas, tarefas com roteiro por etapa, histórico, menções por e-mail, anexos e formulários enviados ao cliente. |
| **Contatos** | Pessoas e empresas, com CPF/CNPJ validados, CEP que preenche o endereço, marcadores, telefones extras e Instagram. |
| **Formulários** | Editor no estilo Google Forms: 15 tipos de pergunta (inclusive arquivo, grades e estrelas), tema e capa, link aberto ou individual, respostas com resumo e exportação em CSV. |
| **Retrospectiva** | Quadro ao vivo com etapas (escrever → votar → discutir), cartões ocultos, votos, grupos, cronômetro e ações que acompanham as próximas retros. |
| **Planning Poker** | Salas com baralhos (Fibonacci, camisetas…), votos ocultos até revelar, média e consenso. |
| **Quiz** | Perguntas ao vivo com tempo e ranking, no relógio do servidor. |
| **Roleta** | Sorteio de nomes com animação, som e confete, para dinâmicas e reuniões. |
| **Projetos** | Projetos da organização. |

Em breve: Produtos, Financeiro, RH, Documentos e Assinar (já aparecem na loja de apps).

## Telas

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/apps.png" alt="Lançador de apps da organização"><br><sub>Lançador de apps da organização</sub></td>
    <td width="50%"><img src="docs/screenshots/loja.png" alt="Loja de aplicativos"><br><sub>Loja de aplicativos: instale só o que usa</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/contatos.png" alt="Contatos"><br><sub>Contatos: pessoas e empresas</sub></td>
    <td><img src="docs/screenshots/formularios.png" alt="Editor de formulários"><br><sub>Editor de formulários</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/retro.png" alt="Retrospectiva ao vivo"><br><sub>Retrospectiva ao vivo</sub></td>
    <td><img src="docs/screenshots/roleta.png" alt="Roleta de nomes"><br><sub>Roleta de nomes</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/login.png" alt="Login"><br><sub>Login</sub></td>
    <td><img src="docs/screenshots/organizacoes.png" alt="Organizações"><br><sub>Várias organizações na mesma conta</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/mobile-apps.png" alt="Apps no celular" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-crm.png" alt="CRM no celular" width="260">
  <br><sub>No celular: uma etapa do funil por vez, alvos de toque de 44px e campos que não dão zoom no iPhone.</sub>
</p>

## Como funciona

```
apps/web         React + Vite + TypeScript + Mantine  →  Firebase Hosting
apps/server      Cloud Function "api" (Node 22)       →  Firestore · Auth · Storage · Resend
packages/shared  Contrato front ↔ back (tipos TypeScript)
```

- **Uma Cloud Function só** (`api`, callable): o front manda `{ name, args }` e o servidor chama a função certa.
  Toda função valida as entradas e confere o acesso, **sempre no servidor**.
- **Firestore** guarda os dados; as regras negam o acesso direto do navegador (a única exceção é um documento
  pequeno de "versão" que as telas ao vivo escutam).
- **Login** com e-mail e senha no Firebase Auth, sem cadastro aberto: quem administra cadastra as pessoas, e cada
  uma define a senha no primeiro acesso por um código de 6 dígitos enviado por e-mail.
- **Anexos** no Cloud Storage, sem link público: envio e download passam pelo servidor.
- **Telas ao vivo** (Retrospectiva, Poker, Quiz) escutam a versão do quadro no Firestore e buscam os dados só quando
  algo muda. O sigilo (cartões ocultos, votos antes de revelar, resposta certa do quiz) é aplicado no servidor.

O [`CLAUDE.md`](CLAUDE.md) é o guia completo da arquitetura e das regras do projeto, de cada app e das decisões de
design. Vale para pessoas e para agentes de IA.

## Rodando no seu computador

Precisa de **Node 22+** e **pnpm**.

```bash
pnpm install
pnpm dev
```

Abra http://localhost:5173. No `pnpm dev` o front usa um **servidor falso** (dados no `localStorage`), sem
precisar de Firebase:

- senha `senha1234` para qualquer e-mail, código `123456`;
- e-mail com `admin` entra como ADMIN, com `membro` como MEMBER; os demais, como OWNER.

Outros comandos:

| Comando | O que faz |
| --- | --- |
| `pnpm typecheck` | Confere os tipos de todos os pacotes. |
| `pnpm test` | Testes do servidor: o bundle real rodando sobre uma versão em memória do Firebase. |
| `pnpm build` | Gera `dist/web` (site) e `dist/functions` (Function). |
| `VITE_FIREBASE=1 pnpm dev` | Front local falando com o seu Firebase de verdade. |

## Publicando no seu Firebase

1. Crie um projeto no [console do Firebase](https://console.firebase.google.com) e troque o id em `.firebaserc`
   e a configuração web em `apps/web/src/api/firebase.ts` (essa configuração é pública; quem protege os dados
   são as regras e o servidor).
2. No console: plano **Blaze** (com alerta de orçamento), **Firestore** (modo produção), **Authentication** com
   "E-mail/senha" e o **cadastro pelo navegador desligado**, e **Storage**. A região usada é `southamerica-east1`;
   para outra, ajuste `apps/server/src/functions.ts`, `apps/web/src/api/firebase.ts` e `firebase.json`.
3. Login e segredo do e-mail ([Resend](https://resend.com), com o seu domínio verificado):
   ```bash
   pnpm exec firebase login
   pnpm exec firebase functions:secrets:set RESEND_API_KEY
   ```
4. Copie `apps/server/.env.example` para `apps/server/.env.<id-do-projeto>` e preencha `OWNER_EMAILS` (quem entra
   como dono no primeiro acesso), `APP_URL`, `MAIL_FROM` e `MAIL_REPLY_TO`.
5. Publique:
   ```bash
   pnpm run deploy
   ```
6. Abra o site, use **"Primeiro acesso? Defina sua senha"** com o e-mail de `OWNER_EMAILS` e cadastre o time em
   **Usuários** (menu do avatar).

Custos: no plano Blaze se paga por uso; para um time pequeno o consumo costuma ficar na faixa gratuita.

## Contribuindo

Issues e pull requests são bem-vindos. Antes de abrir um PR:

- rode `pnpm typecheck` e `pnpm test`;
- siga as regras do [`CLAUDE.md`](CLAUDE.md), em especial **mobile first** (teste em 320, 360 e 768px), o
  contrato front ↔ back em `packages/shared` e o acesso conferido no servidor;
- mudanças em autenticação precisam de teste em `apps/server/test/`.

Encontrou uma falha de segurança? Não abra issue pública: escreva para **atendimento@spiriton.com.br**.

## Licença

Código sob a [**GNU AGPL-3.0**](LICENSE): use, estude, modifique e distribua à vontade. Se você oferecer uma versão
modificada como serviço na web, precisa disponibilizar o código dela para os usuários.

Os nomes e logos **Zunogrid** e **Spiriton** (pasta `brand/`) não fazem parte da licença do código: num fork
publicado, use outro nome e outra marca.

<p align="center"><sub>Empowered by <a href="https://www.spiriton.com.br">Spiriton</a></sub></p>
