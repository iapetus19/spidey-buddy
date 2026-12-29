const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, handler) {
  if (typeof handler !== 'function') return () => {};
  const listener = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('buddy', {
  ready: () => ipcRenderer.send('buddy:ready'),
  setInteractive: (active) => ipcRenderer.send('buddy:set-interactive', Boolean(active)),
  pick: (action, payload) => ipcRenderer.send('buddy:pick', String(action), payload ?? null),
  pomoAction: (action, payload) =>
    ipcRenderer.send('buddy:pomo-action', String(action), payload ?? null),
  shelfAction: (action, payload) =>
    ipcRenderer.send('buddy:shelf-action', String(action), payload ?? null),
  clipboardAction: (action, payload) =>
    ipcRenderer.send('buddy:clipboard-action', String(action), payload ?? null),
  presetAction: (name) => ipcRenderer.send('buddy:preset-action', String(name)),
  openExternal: (url) => ipcRenderer.send('buddy:open-external', String(url)),
  spotifyAction: (action) => ipcRenderer.send('buddy:spotify-action', String(action)),
  agentAction: (action, payload) =>
    ipcRenderer.send('buddy:agent-action', String(action), payload ?? null),
  aiAsk: (prompt, opts) => ipcRenderer.send('buddy:ai-ask', String(prompt), opts ?? null),
  aiConfirm: (id, approved) =>
    ipcRenderer.send('buddy:ai-confirm', String(id), Boolean(approved)),
  aiClose: () => ipcRenderer.send('buddy:ai-close'),
  startDrag: (id) => ipcRenderer.send('buddy:start-drag', String(id)),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  onState: (fn) => subscribe('buddy:state', fn),
  onEvent: (fn) => subscribe('buddy:event', fn),
  onMetrics: (fn) => subscribe('buddy:metrics', fn),
  onCursor: (fn) => subscribe('buddy:cursor', fn),
  onShelf: (fn) => subscribe('buddy:shelf', fn),
  onDrag: (fn) => subscribe('buddy:drag', fn),
  onAi: (fn) => subscribe('buddy:ai', fn),
  onWelcome: (fn) => subscribe('buddy:welcome', fn),
  onClipboardHistory: (fn) => subscribe('buddy:clipboard-history', fn),
  onCompressRequest: (fn) => subscribe('buddy:compress-request', fn),
});
