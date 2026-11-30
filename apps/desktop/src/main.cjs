/*
 * Zunogrid para desktop (Windows, macOS, Linux). Casca do site (https://zunogrid.web.app): o app é o mesmo do
 * navegador, com o que o navegador não dá: fica na bandeja ao fechar, notificação do sistema (Electron não recebe Web
 * Push; os avisos chegam pelo canal da pessoa enquanto o app está aberto), contador no ícone, iniciar com o sistema,
 * links zunogrid://, escolher a tela para compartilhar nas chamadas e atualização automática.
 */
const { app, BrowserWindow, Menu, Notification, Tray, desktopCapturer, ipcMain, nativeImage, powerMonitor, session, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_URL = (process.env.ZUNOGRID_URL || 'https://zunogrid.web.app').replace(/\/$/, '');
const ORIGIN = new URL(APP_URL).origin;
const PROTOCOL = 'zunogrid';
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, '..', 'build', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png');

app.setAppUserModelId('br.com.spiriton.zunogrid'); // notificações no Windows
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
if (process.defaultApp && process.argv[1]) app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient(PROTOCOL);

/** @type {BrowserWindow | null} */
let win = null;
/** @type {Tray | null} */
let tray = null;
let quitting = false;
let unread = 0;
let pendingPath = null;

/* ------------------------------------------------------------------------------------ ajustes guardados */

const SETTINGS = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8'));
  } catch {
    return {};
  }
}
function writeSettings(patch) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true });
    fs.writeFileSync(SETTINGS(), JSON.stringify({ ...readSettings(), ...patch }));
  } catch {
    // sem disco: só não lembra
  }
}

/* ------------------------------------------------------------------------------- iniciar com o sistema */

/**
 * Abrir escondido (só na bandeja) quando o computador liga: é assim que os avisos chegam "com o app fechado".
 * Windows e macOS pelo próprio Electron; no Linux, o arquivo de autostart do XDG (~/.config/autostart).
 */
const LINUX_AUTOSTART = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'zunogrid.desktop');

function getAutostart() {
  if (process.platform === 'linux') return fs.existsSync(LINUX_AUTOSTART);
  return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
}

function setAutostart(on) {
  if (process.platform === 'linux') {
    try {
      if (!on) return fs.rmSync(LINUX_AUTOSTART, { force: true });
      // AppImage: o caminho do arquivo .AppImage (o executável de dentro muda a cada abertura).
      const exec = process.env.APPIMAGE || process.execPath;
      fs.mkdirSync(path.dirname(LINUX_AUTOSTART), { recursive: true });
      fs.writeFileSync(
        LINUX_AUTOSTART,
        `[Desktop Entry]\nType=Application\nName=Zunogrid\nComment=Zunogrid na bandeja\nExec="${exec}" --hidden\nIcon=zunogrid\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`,
      );
    } catch {
      // sem permissão: fica como estava
    }
    return;
  }
  app.setLoginItemSettings({ openAtLogin: on, openAsHidden: on, args: ['--hidden'] });
}

const sameOrigin = (url) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

/** zunogrid://o/ACME/conversas → /o/ACME/conversas */
function pathFromDeepLink(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== `${PROTOCOL}:`) return null;
    const p = `/${u.host}${u.pathname}`.replace(/\/+$/, '') || '/';
    return /^\/[\w\-/.%]*$/.test(p) ? p : null;
  } catch {
    return null;
  }
}

function show(pathToOpen) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (pathToOpen) win.webContents.send('zunogrid:navigate', pathToOpen);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 360,
    minHeight: 520,
    title: 'Zunogrid',
    icon: ICON,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    show: !process.argv.includes('--hidden'),
    // Escondido na bandeja o site continua ativo (o Chromium economiza em aba oculta; aqui não pode: os avisos param).
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: true, backgroundThrottling: false },
  });
  win.loadURL(`${APP_URL}/#${pendingPath || '/organizacoes'}`);
  pendingPath = null;

  // Fechar a janela só esconde (fica na bandeja, recebendo os avisos). Sair: menu da bandeja.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    // Na primeira vez, explica que continua rodando (senão a pessoa acha que fechou e estranha os avisos).
    if (!readSettings().closeHintShown && Notification.isSupported()) {
      writeSettings({ closeHintShown: true });
      new Notification({ title: 'O Zunogrid continua aberto', body: 'Ele fica na bandeja para avisar de mensagens e notificações. Para sair, use o menu do ícone na bandeja.', icon: ICON }).show();
    }
  });
  win.on('focus', () => win.flashFrame(false));

  // Links de fora abrem no navegador; os do Zunogrid ficam no app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:') || url.startsWith('data:')) return { action: 'allow' };
    if (sameOrigin(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:|^mailto:|^tel:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (sameOrigin(url)) return;
    e.preventDefault();
    if (/^https?:|^mailto:|^tel:/.test(url)) shell.openExternal(url);
  });

  // Menu do botão direito: copiar/colar e sugestões do corretor.
  win.webContents.on('context-menu', (_e, params) => {
    const items = [];
    for (const s of params.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (items.length) items.push({ type: 'separator' });
    if (params.isEditable) items.push({ role: 'cut', label: 'Recortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Colar' }, { role: 'selectAll', label: 'Selecionar tudo' });
    else if (params.selectionText) items.push({ role: 'copy', label: 'Copiar' });
    if (params.linkURL) items.push({ label: 'Copiar link', click: () => require('electron').clipboard.writeText(params.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: unread ? `Abrir o Zunogrid (${unread} não lidas)` : 'Abrir o Zunogrid', click: () => show() },
    { label: 'Notificações', click: () => show('/notificacoes') },
    { type: 'separator' },
    {
      label: 'Iniciar com o sistema (na bandeja)',
      type: 'checkbox',
      checked: getAutostart(),
      click: (item) => {
        setAutostart(item.checked);
        writeSettings({ autostartChosen: true });
      },
    },
    { label: 'Procurar atualização', click: () => checkUpdates(true), enabled: app.isPackaged },
    { type: 'separator' },
    { label: 'Sair', click: () => ((quitting = true), app.quit()) },
  ]);
}

function createTray() {
  const image = nativeImage.createFromPath(TRAY_ICON);
  tray = new Tray(image.isEmpty() ? nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }) : image);
  tray.setToolTip('Zunogrid');
  tray.setContextMenu(trayMenu());
  tray.on('click', () => (win && win.isVisible() && win.isFocused() ? win.hide() : show()));
}

/** Contador: dock (macOS), Unity/KDE (Linux), sobreposição na barra de tarefas (Windows) e bandeja. */
function setBadge(count) {
  unread = Math.max(0, Math.floor(Number(count) || 0));
  app.setBadgeCount(unread);
  if (process.platform === 'win32' && win) win.setOverlayIcon(unread ? overlayIcon(unread) : null, unread ? `${unread} não lidas` : '');
  if (tray) {
    tray.setToolTip(unread ? `Zunogrid: ${unread} não lidas` : 'Zunogrid');
    tray.setContextMenu(trayMenu());
  }
}

/** Bolinha vermelha com o número (Windows), desenhada em SVG. */
function overlayIcon(count) {
  const text = count > 99 ? '99+' : String(count);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="15" fill="#e03131"/><text x="16" y="21" font-family="Segoe UI, Arial" font-size="${text.length > 2 ? 11 : 15}" font-weight="700" fill="#fff" text-anchor="middle">${text}</text></svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

const recent = new Map(); // tag → horário: não repetir o mesmo aviso em sequência
function notify({ title, body, path: target, tag }) {
  if (!Notification.isSupported()) return;
  // Com a janela em foco, a pessoa já está vendo (o sino conta).
  if (win && win.isVisible() && win.isFocused()) return;
  const key = `${tag}|${title}|${body}`;
  if (Date.now() - (recent.get(key) || 0) < 3000) return;
  recent.set(key, Date.now());
  const n = new Notification({ title: String(title || 'Zunogrid').slice(0, 200), body: String(body || '').slice(0, 500), icon: ICON, silent: false });
  n.on('click', () => show(typeof target === 'string' && target.startsWith('/') ? target : undefined));
  n.show();
  if (win && !win.isFocused()) win.flashFrame(true);
}

/* --------------------------------------------------------------------------------- compartilhar tela */

/** Janela para escolher a tela ou a janela (o getDisplayMedia do Electron não tem seletor próprio fora do macOS). */
function pickSource(sources) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      width: 720,
      height: 520,
      parent: win || undefined,
      modal: !!win,
      title: 'Compartilhar a tela',
      autoHideMenuBar: true,
      resizable: true,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.cjs'), contextIsolation: true, sandbox: true },
    });
    let done = false;
    const finish = (id) => {
      if (done) return;
      done = true;
      ipcMain.removeAllListeners('zunogrid:picked');
      if (!picker.isDestroyed()) picker.close();
      resolve(sources.find((s) => s.id === id) || null);
    };
    ipcMain.once('zunogrid:picked', (_e, id) => finish(id));
    picker.on('closed', () => finish(null));
    picker.loadFile(path.join(__dirname, 'picker.html'));
    picker.webContents.once('did-finish-load', () =>
      picker.webContents.send(
        'zunogrid:sources',
        sources.map((s) => ({ id: s.id, name: s.name, thumbnail: s.thumbnail.toDataURL(), screen: s.id.startsWith('screen:') })),
      ),
    );
  });
}

function setupPermissions() {
  const allowed = new Set(['media', 'notifications', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'display-capture', 'speaker-selection']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => cb(sameOrigin(details.requestingUrl || wc.getURL()) && allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => origin === ORIGIN && allowed.has(permission));
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } });
        const chosen = sources.length === 1 ? sources[0] : await pickSource(sources);
        if (!chosen) return callback({});
        // Som do sistema junto (Windows); nos outros, só a imagem.
        callback(process.platform === 'win32' ? { video: chosen, audio: 'loopback' } : { video: chosen });
      } catch {
        callback({});
      }
    },
    { useSystemPicker: true },
  );
}

/* ----------------------------------------------------------------------------------------- atualização */

let updater = null;
function checkUpdates(manual) {
  if (!app.isPackaged) return;
  try {
    updater ??= require('electron-updater').autoUpdater;
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    if (manual) {
      updater.once('update-not-available', () => new Notification({ title: 'Zunogrid', body: 'Você já está na versão mais nova.', icon: ICON }).show());
    }
    updater.once('update-downloaded', (info) => {
      const n = new Notification({ title: 'Atualização pronta', body: `Versão ${info.version}: clique para reiniciar e atualizar.`, icon: ICON });
      n.on('click', () => ((quitting = true), updater.quitAndInstall()));
      n.show();
    });
    updater.checkForUpdates().catch(() => undefined);
  } catch {
    // Sem atualizador (ex.: .deb): segue sem.
  }
}

/* -------------------------------------------------------------------------------------------- ciclo */

ipcMain.on('zunogrid:version', (e) => (e.returnValue = app.getVersion()));
ipcMain.on('zunogrid:badge', (_e, count) => setBadge(count));
ipcMain.on('zunogrid:notify', (e, payload) => {
  if (sameOrigin(e.senderFrame?.url || '')) notify(payload || {});
});

app.on('second-instance', (_e, argv) => {
  const link = argv.find((a) => a.startsWith(`${PROTOCOL}://`));
  show(link ? pathFromDeepLink(link) : undefined);
});
app.on('open-url', (e, url) => {
  e.preventDefault();
  const p = pathFromDeepLink(url);
  if (win) show(p);
  else pendingPath = p;
});
app.on('before-quit', () => (quitting = true));
app.on('activate', () => show());

app.whenReady().then(() => {
  const link = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`));
  if (link) pendingPath = pathFromDeepLink(link);
  if (process.platform === 'darwin') app.dock?.setIcon(ICON);
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }])
      : null,
  );
  setupPermissions();
  // Primeira vez (instalado): já liga o iniciar com o sistema; a pessoa desliga na bandeja se não quiser.
  if (app.isPackaged && !readSettings().autostartChosen) {
    setAutostart(true);
    writeSettings({ autostartChosen: true });
  }
  createWindow();
  createTray();
  // Depois de suspender/hibernar: a conexão ao vivo pode ter caído; escondido, recarrega para voltar a ouvir.
  powerMonitor.on('resume', () => {
    if (win && !win.isVisible()) setTimeout(() => win && !win.isVisible() && win.webContents.reload(), 5000);
  });
  checkUpdates(false);
  setInterval(() => checkUpdates(false), 6 * 60 * 60 * 1000);
});
