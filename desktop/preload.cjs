const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("quota", {
  progress: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on("progress", handler);
    return () => ipcRenderer.removeListener("progress", handler);
  },
  call: (cmd, args) => ipcRenderer.invoke("qm", cmd, args),
});
