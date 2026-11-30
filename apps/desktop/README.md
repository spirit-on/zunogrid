# Zunogrid para desktop

App de Windows, macOS e Linux (Electron, como o Discord) que abre o Zunogrid publicado
(`https://zunogrid.web.app`, ou `ZUNOGRID_URL`). O app é o mesmo site, com o que o navegador não dá:

- **Bandeja**: fechar a janela só esconde (continua recebendo os avisos); sair pelo menu da bandeja.
- **Notificações do sistema**: o Electron não recebe Web Push, então os avisos chegam pelo canal da pessoa
  (`live/notif.<chave>`, campo `ultimo`) enquanto o app estiver aberto, mesmo só na bandeja. Com a janela em foco, não
  aparece (o sino já conta).
- **Contador** no dock (macOS), na barra de tarefas (Windows, bolinha vermelha) e no Unity/KDE (Linux).
- **Iniciar com o sistema, ligado por padrão**: na primeira abertura (instalado), o app se registra para abrir
  escondido na bandeja quando o computador liga (Windows/macOS pelo Electron; Linux em `~/.config/autostart`). É isso
  que faz os avisos chegarem "com o app fechado", como no Discord e no Slack: o processo nunca para. Desliga no menu
  da bandeja. Na primeira vez que a janela é fechada, uma notificação explica que ele continua na bandeja.
- Escondido, o site não é freado pelo Chromium (`backgroundThrottling: false`), e ao voltar de suspensão/hibernação
  ele recarrega para reabrir a conexão ao vivo.
- **Links `zunogrid://o/ACME/...`**, uma instância só.
- **Compartilhar a tela** nas chamadas: escolhe a tela ou a janela (com o som do sistema no Windows).
- **Atualização automática** pelo site de downloads (`https://zunogrid-downloads.web.app/latest*.yml`, `electron-updater`). No `.deb` não há
  atualização automática (baixe de novo); no macOS ela exige o app assinado.

## Comandos

```sh
pnpm desktop                                     # abre apontando para o site publicado
ZUNOGRID_URL=http://localhost:5173 pnpm desktop  # contra o pnpm dev
pnpm desktop:dist                                # instaladores do sistema atual, juntados em dist/downloads
```

O jeito normal de lançar é pela tag `desktop-v<versão>` (workflow `.github/workflows/desktop.yml`), que gera os três
sistemas e publica no site de downloads (alvo `downloads` do Firebase Hosting, separado do Zunogrid para o deploy do
site não apagar os instaladores). Os ícones (`build/`) saem do desenho do `apps/web/public/icons/icon.svg`.
