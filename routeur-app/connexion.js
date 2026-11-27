// Mot de passe du routeur : chiffré par Windows, conservé uniquement sur ce PC.
const { app, ipcMain, dialog, safeStorage, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const DELAI_VERIFICATION = 8000;

module.exports = function activerConnexion(adresseLocale, fenetrePrincipale) {
  const fichier = () => path.join(app.getPath("userData"), "connexion.bin");
  let saisie = null;   // saisie manuelle en attente de vérification
  let essai = null;    // connexion automatique en attente de vérification
  let bloque = false;  // vrai après un échec, pour ne pas bloquer le routeur à force d'essais
  let recents = [];
  let demande = null;  // connexion demandée depuis l'écran de l'application

  function lire() {
    try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(fichier()))); } catch { return null; }
  }
  function hote(e) {
    const url = e.senderFrame?.url || "";
    return adresseLocale(url) ? new URL(url).host : null;
  }
  // La page d'origine est souvent cachée : le message s'affiche alors sur le tableau de bord.
  const message = (contenu, options) => {
    const f = BrowserWindow.fromWebContents(contenu);
    return dialog.showMessageBox(f?.isVisible() ? f : fenetrePrincipale(), options);
  };
  function verifierPlusTard(contenu) {
    setTimeout(() => { if (!contenu.isDestroyed()) contenu.send("connexion:verifier"); }, DELAI_VERIFICATION);
  }

  const essaisRecents = () => (recents = recents.filter((t) => Date.now() - t < 5 * 60000));
  function enregistrer(h, valeurs) {
    fs.writeFileSync(fichier(), safeStorage.encryptString(JSON.stringify({ hote: h, valeurs })));
  }
  function terminer(resultat) {
    if (!demande) return;
    const { minuterie, repondre } = demande;
    clearTimeout(minuterie);
    demande = null;
    repondre(resultat);
  }

  ipcMain.handle("connexion:demander", (e, nombre) => {
    const maintenant = Date.now();
    essaisRecents();
    if (demande && demande.id === e.sender.id) {
      const h = hote(e);
      if (demande.hote || !h || (nombre !== 1 && nombre !== 2)) return null;
      clearTimeout(demande.minuterie);
      demande.hote = h;
      demande.rempli = maintenant;
      demande.valeurs = nombre === 2 ? demande.valeurs : [demande.valeurs[1]];
      demande.minuterie = setTimeout(() => terminer({ ok: false, message: "Le routeur n'a pas répondu. Réessayez." }), DELAI_VERIFICATION + 10000);
      recents.push(maintenant);
      verifierPlusTard(e.sender);
      return demande.valeurs;
    }
    const c = lire();
    if (!c || bloque || essai || recents.length >= 5) return null;
    if (c.hote !== hote(e) || c.valeurs.length !== nombre) return null;
    recents.push(maintenant);
    essai = { id: e.sender.id };
    verifierPlusTard(e.sender);
    return c.valeurs;
  });

  ipcMain.handle("connexion:existe", (e) => {
    const c = lire();
    return Boolean(c && !bloque && c.hote === hote(e));
  });

  ipcMain.on("connexion:saisie", (e, valeurs) => {
    const h = hote(e);
    const valable = Array.isArray(valeurs) && valeurs.length >= 1 && valeurs.length <= 2 &&
      valeurs.every((v) => typeof v === "string" && v.length > 0 && v.length <= 200);
    if (!h || !valable) return;
    essai = null;
    saisie = { id: e.sender.id, hote: h, valeurs };
    verifierPlusTard(e.sender);
  });

  ipcMain.on("connexion:etat", async (e, toujoursAffichee) => {
    if (demande?.hote && demande.id === e.sender.id) {
      if (Date.now() - demande.rempli < DELAI_VERIFICATION - 500) return; // vérification d'un essai précédent
      if (toujoursAffichee) return terminer({ ok: false, message: "Identifiant ou mot de passe refusé." });
      bloque = false;
      if (demande.memoriser && safeStorage.isEncryptionAvailable()) enregistrer(demande.hote, demande.valeurs);
      else fs.rmSync(fichier(), { force: true });
      return terminer({ ok: true });
    }
    if (essai?.id === e.sender.id) {
      essai = null;
      if (toujoursAffichee) {
        bloque = true;
        await message(e.sender, { type: "warning", title: "Mon Routeur", message: "Le mot de passe enregistré n'a pas fonctionné.", detail: "Saisissez-le : l'application vous proposera de le remplacer." });
      }
      return;
    }
    if (saisie?.id !== e.sender.id) return;
    const nouvelle = saisie;
    saisie = null;
    if (toujoursAffichee || !safeStorage.isEncryptionAvailable()) return; // connexion refusée : on ne garde rien
    bloque = false;
    const ancienne = lire();
    if (ancienne && ancienne.hote === nouvelle.hote && JSON.stringify(ancienne.valeurs) === JSON.stringify(nouvelle.valeurs)) return;
    const { response } = await message(e.sender, {
      type: "question", title: "Mon Routeur", buttons: ["Oui", "Non"], defaultId: 0, cancelId: 1,
      message: "Se connecter automatiquement la prochaine fois ?",
      detail: "Le mot de passe sera chiffré et gardé sur ce PC. Toute personne utilisant votre session Windows pourra ouvrir les réglages du routeur.",
    });
    if (response === 0) {
      enregistrer(nouvelle.hote, nouvelle.valeurs);
    }
  });

  return {
    // Remplit la fenêtre de connexion de la page d'origine (cachée) avec ce que l'utilisateur a saisi dans l'application.
    essayer(contenu, valeurs, memoriser) {
      if (demande) return Promise.resolve({ ok: false, message: "Un essai est déjà en cours." });
      if (essaisRecents().length >= 5) return Promise.resolve({ ok: false, message: "Trop d'essais. Patientez cinq minutes." });
      return new Promise((repondre) => {
        saisie = essai = null;
        demande = { id: contenu.id, valeurs, memoriser, repondre, hote: null };
        demande.minuterie = setTimeout(() => terminer({ ok: false, message: "La connexion du routeur n'a pas pu être ouverte. Utilisez la page d'origine." }), 15000);
        contenu.send("connexion:ouvrir");
      });
    },
    oublier(fenetre) {
      fs.rmSync(fichier(), { force: true });
      saisie = essai = null;
      dialog.showMessageBox(fenetre, { title: "Mon Routeur", message: "Le mot de passe enregistré a été effacé de ce PC." });
    },
  };
};
