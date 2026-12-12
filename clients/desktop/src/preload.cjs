const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("client", {
  command: (name, value) => ipcRenderer.invoke("command", name, value),
  onState: (receive) =>
    ipcRenderer.on("state", (_event, state) => receive(state)),
  onNotice: (receive) =>
    ipcRenderer.on("notice", (_event, text) => receive(text)),
});
