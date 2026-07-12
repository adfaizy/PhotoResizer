const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isDesktop: true,
  openFiles: () => ipcRenderer.invoke("open-files"),
  saveFile: (buffer, defaultName) => ipcRenderer.invoke("save-file", buffer, defaultName),
  saveAllFiles: (files) => ipcRenderer.invoke("save-all-files", files),
  saveZip: (buffer, defaultName) => ipcRenderer.invoke("save-zip", buffer, defaultName),
  onMenuOpenFiles: (callback) => {
    ipcRenderer.on("menu-open-files", callback);
    return () => ipcRenderer.removeListener("menu-open-files", callback);
  },
});
