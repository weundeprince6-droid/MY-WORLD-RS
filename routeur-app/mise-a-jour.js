// Mises à jour : la nouvelle version est récupérée sur la publication « mon-routeur » du dépôt My World RS.
// Rien n'est téléchargé sans accord (la connexion du routeur consomme des données mobiles).
const { app, dialog } = require("electron");
const { autoUpdater } = require("electron-updater");

module.exports = function activerMisesAJour(lireFenetre) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableDifferentialDownload = true;
  let manuel = false;      // recherche demandée par le menu : on annonce aussi « à jour » et les erreurs
  let enCours = false;     // une proposition ou un téléchargement est déjà en cours
  let prete = null;

  function boite(options) {
    const fenetre = lireFenetre();
    const contenu = { title: "Mon Routeur", ...options };
    return fenetre ? dialog.showMessageBox(fenetre, contenu) : dialog.showMessageBox(contenu);
  }
  const barre = (valeur) => lireFenetre()?.setProgressBar(valeur);

  async function proposerInstallation() {
    const { response } = await boite({
      type: "question", buttons: ["Redémarrer maintenant", "Plus tard"], defaultId: 0, cancelId: 1,
      message: `La version ${prete} est prête.`,
      detail: "« Plus tard » : elle sera installée quand vous fermerez l'application.",
    });
    if (response === 0) autoUpdater.quitAndInstall(true, true);
  }

  autoUpdater.on("update-available", async (info) => {
    manuel = false;
    if (enCours) return;
    enCours = true;
    const octets = info.files?.[0]?.size;
    const { response } = await boite({
      type: "question", buttons: ["Télécharger", "Plus tard"], defaultId: 0, cancelId: 1,
      message: `Une nouvelle version est disponible (${info.version}).`,
      detail: octets ? `Téléchargement d'environ ${Math.round(octets / 1048576)} Mo.` : "",
    });
    if (response !== 0) { enCours = false; return; }
    autoUpdater.downloadUpdate().catch(() => {}); // l'erreur est signalée par l'événement « error »
  });
  autoUpdater.on("download-progress", (p) => barre(p.percent / 100));
  autoUpdater.on("update-downloaded", (info) => { barre(-1); prete = info.version; proposerInstallation(); });
  autoUpdater.on("update-not-available", () => {
    if (!manuel) return;
    manuel = false;
    boite({ message: `Vous avez déjà la dernière version (${app.getVersion()}).` });
  });
  autoUpdater.on("error", (erreur) => {
    console.error("Mise à jour :", erreur?.message || erreur);
    barre(-1);
    if (manuel || enCours) boite({ type: "warning", message: "La mise à jour n'a pas pu être faite.", detail: "Vérifiez la connexion internet puis réessayez." });
    manuel = enCours = false;
  });

  function verifier(demandee) {
    if (prete) return proposerInstallation();
    if (!app.isPackaged) return;
    manuel = demandee;
    autoUpdater.checkForUpdates().catch(() => {});
  }
  setTimeout(() => verifier(false), 5000);
  setInterval(() => { if (!prete) verifier(false); }, 6 * 3600 * 1000);
  return { verifier };
};
