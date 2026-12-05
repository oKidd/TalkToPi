const { contextBridge, ipcRenderer, webUtils } = require('electron');
const allowed = new Set(['status','message','history','speech','level','activity','diagnostic','project-log','agent-log','dictation','confirm-close','tool-approval','tool-approval-resolved','app-update','call-dock:update','call-dock:visibility']);
contextBridge.exposeInMainWorld('talk', {
  invoke: (action, data) => ipcRenderer.invoke('talk:command', action, data),
  getPathForFile: file => webUtils.getPathForFile(file),
  on: (name, callback) => {
    if (!allowed.has(name)) throw Error('Evento no permitido');
    const listener = (_event, value) => callback(value);
    ipcRenderer.on(`talk:${name}`, listener);
    return () => ipcRenderer.removeListener(`talk:${name}`, listener);
  }
});
