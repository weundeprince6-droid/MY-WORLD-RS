const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("routeur", {
  surDonnees: (afficher) => ipcRenderer.on("tableau:donnees", (_e, d) => afficher(d)),
  action: (nom) => ipcRenderer.send("tableau:action", String(nom)),
});
