const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("connexion", {
  essayer: (identifiant, motDePasse, memoriser) => ipcRenderer.invoke("connexion-appli:essayer", { identifiant, motDePasse, memoriser }),
  pageOrigine: () => ipcRenderer.send("connexion-appli:origine"),
});
