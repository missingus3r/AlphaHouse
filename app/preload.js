const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getData: () => ipcRenderer.invoke('data:get'),
  removePin: (id) => ipcRenderer.invoke('pins:remove', id),
  pinsVistos: (ids) => ipcRenderer.invoke('pins:visto', ids),
  reactivarPin: (id) => ipcRenderer.invoke('pins:reactivar', id),
  revisarPin: (id) => ipcRenderer.invoke('pins:revisar', id),
  onPins: (cb) => ipcRenderer.on('pins:update', (_e, pins) => cb(pins)),
  barrido: {
    iniciar: (zona) => ipcRenderer.invoke('barrido:iniciar', zona),
    cancelar: () => ipcRenderer.send('barrido:cancelar'),
    estado: () => ipcRenderer.invoke('barrido:estado'),
    onEstado: (cb) => ipcRenderer.on('barrido:estado', (_e, s) => cb(s))
  },
  setMarcados: (m) => ipcRenderer.invoke('marcados:set', m),
  onMarcados: (cb) => ipcRenderer.on('marcados:update', (_e, m) => cb(m)),
  setFuentes: (list) => ipcRenderer.invoke('fuentes:set', list),
  onFuentes: (cb) => ipcRenderer.on('fuentes:update', (_e, list) => cb(list)),
  uiState: (state) => ipcRenderer.send('ui:state', state),
  openExternal: (url) => ipcRenderer.send('open:external', url),
  codigo: {
    estado: () => ipcRenderer.invoke('codigo:estado'),
    onEstado: (cb) => ipcRenderer.on('codigo:estado', (_e, s) => cb(s))
  },
  version: {
    status: () => ipcRenderer.invoke('version:status'),
    onStatus: (cb) => ipcRenderer.on('version:status', (_e, s) => cb(s)),
    retry: (version) => ipcRenderer.send('version:retry', version)
  },
  pty: {
    start: (size) => ipcRenderer.invoke('pty:start', size),
    write: (data) => ipcRenderer.send('pty:input', data),
    resize: (size) => ipcRenderer.send('pty:resize', size),
    onData: (cb) => ipcRenderer.on('pty:data', (_e, d) => cb(d)),
    onExit: (cb) => ipcRenderer.on('pty:exit', (_e, code) => cb(code))
  }
});
