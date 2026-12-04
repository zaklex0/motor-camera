const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("kadr", {
  info: () => ipcRenderer.invoke("app:info"),
  network: address => ipcRenderer.invoke("app:network", address),
  cameraStart: format => ipcRenderer.invoke("camera:start", format),
  cameraFrame: data => ipcRenderer.invoke("camera:frame", data),
  cameraStop: () => ipcRenderer.invoke("camera:stop"),
  recordingStart: extension => ipcRenderer.invoke("record:start", extension),
  recordingChunk: data => ipcRenderer.invoke("record:chunk", data),
  recordingStop: () => ipcRenderer.invoke("record:stop"),
  updateStatus: () => ipcRenderer.invoke("update:status"),
  updateDownload: () => ipcRenderer.invoke("update:download"),
  updateCheck: () => ipcRenderer.invoke("update:check"),
  updateInstall: () => ipcRenderer.invoke("update:install"),
  onUpdate: callback => ipcRenderer.on("update:status", (_event, data) => callback(data))
});
