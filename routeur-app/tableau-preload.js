// Pont entre l'interface et l'application. Chaque demande est vérifiée par l'application.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("routeur", {
  version: 1,
  surDonnees: (afficher) => ipcRenderer.on("tableau:donnees", (_e, d) => afficher(d)),
  action: (nom) => ipcRenderer.send("tableau:action", String(nom)),
  appeler: (methode, params = {}) => ipcRenderer.invoke("tableau:appeler", String(methode), params),
});
