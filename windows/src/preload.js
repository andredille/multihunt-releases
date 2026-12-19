const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadConfig: () => ipcRenderer.invoke('config:load'),
  saveConfig: (cfg) => ipcRenderer.invoke('config:save', cfg),
  clearSession: (partition) => ipcRenderer.invoke('session:clear', partition),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  copyText: (text) => ipcRenderer.invoke('clip:write', text),
  focusWindow: () => ipcRenderer.invoke('win:focus'),
  getData: () => ipcRenderer.invoke('data:get'),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (_e, key) => cb(key)),
  appInfo: () => ipcRenderer.invoke('app:info'),
  memoryStats: () => ipcRenderer.invoke('memory:stats'),
  remote: {
    enable: (options) => ipcRenderer.invoke('remote:enable', options),
    stored: () => ipcRenderer.invoke('remote:stored'),
    save: (value) => ipcRenderer.invoke('remote:save', value),
    frame: (accountId, thumbnail = false) => ipcRenderer.invoke('remote:frame', accountId, !!thumbnail),
    input: (accountId, input) => ipcRenderer.invoke('remote:input', accountId, input)
  },
  reportError: (r) => ipcRenderer.send('err:report', r),
  setErrorReports: (on) => ipcRenderer.send('err:enabled', !!on),
  lic: {
    state: () => ipcRenderer.invoke('lic:state'),
    start: () => ipcRenderer.invoke('lic:start'),
    login: (p) => ipcRenderer.invoke('lic:login', p),
    signup: (p) => ipcRenderer.invoke('lic:signup', p),
    logout: () => ipcRenderer.invoke('lic:logout'),
    premium: () => ipcRenderer.invoke('lic:premium'),
    huntSamples: (list) => ipcRenderer.invoke('lic:huntSamples', list),
    huntStats: () => ipcRenderer.invoke('lic:huntStats'),
    backup: (data) => ipcRenderer.invoke('lic:backup', data),
    restore: () => ipcRenderer.invoke('lic:restore'),
    auction: (action, extra) => ipcRenderer.invoke('lic:auction', action, extra),
    drops: (action, extra) => ipcRenderer.invoke('lic:drops', action, extra),
    rareDrops: (rows) => ipcRenderer.invoke('lic:rareDrops', rows),
    library: (action, extra) => ipcRenderer.invoke('lic:library', action, extra),
    syncStatus: (chars) => ipcRenderer.invoke('lic:syncStatus', chars),
    syncCatalog: (action, extra) => ipcRenderer.invoke('lic:syncCatalog', action, extra),
    autoHuntLog: (events) => ipcRenderer.invoke('lic:autoHuntLog', events),
    telegram: (action, extra) => ipcRenderer.invoke('lic:telegram', action, extra),
    referrals: () => ipcRenderer.invoke('lic:referrals'),
    onChange: (cb) => ipcRenderer.on('lic:changed', (_e, st) => cb(st))
  }
});
