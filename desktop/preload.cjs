const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('freebuffDesktop', Object.freeze({
  initialize: input => ipcRenderer.invoke('freebuff:initialize', {
    email: String(input?.email || ''),
    password: String(input?.password || ''),
    confirmation: String(input?.confirmation || ''),
  }),
}))
