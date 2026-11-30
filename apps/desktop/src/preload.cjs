/*
 * Ponte entre o site e o app de desktop: `window.zunogridDesktop` (ver apps/web/src/lib/desktop.ts). Só o necessário
 * e sem acesso ao Node: contador, notificação do sistema e navegação pedida pelo app.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zunogridDesktop', {
  version: String(ipcRenderer.sendSync('zunogrid:version') || ''),
  platform: process.platform,
  setBadge: (count) => ipcRenderer.send('zunogrid:badge', Number(count) || 0),
  notify: (n) => ipcRenderer.send('zunogrid:notify', { title: String(n?.title ?? ''), body: String(n?.body ?? ''), path: String(n?.path ?? ''), tag: String(n?.tag ?? '') }),
  onNavigate: (cb) => {
    const listener = (_e, path) => cb(String(path));
    ipcRenderer.on('zunogrid:navigate', listener);
    return () => ipcRenderer.removeListener('zunogrid:navigate', listener);
  },
});
