const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  onSources: (cb) => ipcRenderer.on('zunogrid:sources', (_e, list) => cb(list)),
  pick: (id) => ipcRenderer.send('zunogrid:picked', id),
});
