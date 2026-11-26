// Mon Routeur : tableau de bord personnel du routeur ; la page d'origine reste disponible en secours.
const { app, BrowserWindow, Menu, session, ipcMain, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const activerConnexion = require("./connexion");
const activerMisesAJour = require("./mise-a-jour");
const suivreRouteur = require("./donnees");

const ADRESSE_PAR_DEFAUT = "http://192.168.1.1/index.html#";
const PROTOCOLE = "monrouteur"; // permet au bouton de My World RS d'ouvrir l'application
let fenetre = null; // tableau de bord
let origine = null; // page d'origine du routeur (cachée par défaut)
let suivi = null;
let quitte = false;
let adresse = ADRESSE_PAR_DEFAUT;

// routeur.txt permet de changer l'adresse : %APPDATA%\Mon Routeur\routeur.txt
// (l'emplacement de la première version est encore lu).
function lireAdresse() {
  const fichiers = [path.join(app.getPath("userData"), "routeur.txt")];
  if (process.env.LOCALAPPDATA) fichiers.push(path.join(process.env.LOCALAPPDATA, "Programs", "Mon Routeur", "routeur.txt"));
  for (const f of fichiers) {
    try {
      let s = fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "").trim();
      if (!s) continue;
      if (!s.includes("://")) s = "http://" + s;
      if (["http:", "https:"].includes(new URL(s).protocol)) return s;
    } catch { /* fichier absent ou adresse invalide : on continue */ }
  }
  return ADRESSE_PAR_DEFAUT;
}

// Seules les adresses du routeur et du réseau local peuvent s'ouvrir dans l'application.
function adresseLocale(url) {
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) return false;
    const h = u.hostname;
    if (h === new URL(adresse).hostname) return true;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
    return !h.includes(".") || /\.(home|lan|local)$/.test(h);
  } catch { return false; }
}

const accueil = () => origine?.loadURL(adresse).catch(() => {}); // l'échec est traité par did-fail-load

function montrer(f) {
  if (!f) return;
  if (f.isMinimized()) f.restore();
  f.show();
  f.focus();
}

async function creerOrigine() {
  origine = new BrowserWindow({
    width: 1100, height: 750, show: false, title: "Page d'origine du routeur",
    icon: path.join(__dirname, "icone.ico"),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, "preload.js") },
  });
  origine.webContents.on("did-fail-load", (_e, code, _desc, _url, cadrePrincipal) => {
    if (!cadrePrincipal || code === -3) return; // -3 : chargement simplement interrompu
    origine.loadFile(path.join(__dirname, "erreur.html"), { query: { adresse } });
  });
  // Fermer cette fenêtre la masque seulement : le tableau de bord en a besoin pour lire le routeur.
  origine.on("close", (e) => { if (!quitte) { e.preventDefault(); origine.hide(); } });
  await origine.loadURL("about:blank");
  suivi = suivreRouteur(origine.webContents, adresseLocale);
  await suivi.activer();
  accueil();
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1180, height: 780, title: "Mon Routeur", backgroundColor: "#0c1512",
    icon: path.join(__dirname, "icone.ico"),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, "tableau-preload.js") },
  });
  fenetre.loadFile(path.join(__dirname, "tableau.html"));
  let dernierEssai = Date.now();
  const envoi = setInterval(() => {
    if (!fenetre || !suivi || !origine || origine.isDestroyed()) return;
    const pageOuverte = adresseLocale(origine.webContents.getURL());
    // Routeur introuvable : nouvel essai toutes les 15 secondes, tant que la page d'origine est cachée.
    if (!pageOuverte && !origine.isVisible() && Date.now() - dernierEssai > 15000) { dernierEssai = Date.now(); accueil(); }
    fenetre.webContents.send("tableau:donnees", { ...suivi.lire(), pageOuverte });
  }, 1000);
  fenetre.on("closed", () => { clearInterval(envoi); fenetre = null; app.quit(); });
  creerOrigine().catch(() => accueil()); // sans lecture des données, la page d'origine reste utilisable
}

async function redemarrer() {
  const { response } = await dialog.showMessageBox(fenetre, {
    type: "question", title: "Mon Routeur", buttons: ["Redémarrer", "Annuler"], defaultId: 1, cancelId: 1,
    message: "Redémarrer le routeur ?", detail: "La connexion sera coupée pendant environ une minute.",
  });
  if (response !== 0) return;
  const reponse = await suivi?.appeler("SetDeviceReboot");
  dialog.showMessageBox(fenetre, {
    title: "Mon Routeur",
    message: reponse?.result ? "Le routeur redémarre." : "Le redémarrage n'a pas été accepté.",
    detail: reponse?.result ? "" : "Connectez-vous en administrateur puis réessayez, ou utilisez la page d'origine.",
  });
}

function diagnostic() {
  const fichier = path.join(app.getPath("desktop"), "Mon-Routeur-diagnostic.txt");
  try {
    fs.writeFileSync(fichier, `Mon Routeur ${app.getVersion()}\n${suivi?.diagnostic() ?? "indisponible"}\n`);
    dialog.showMessageBox(fenetre, { title: "Mon Routeur", message: "Diagnostic enregistré sur le bureau.", detail: `${fichier}\n\nIl contient les noms des données du routeur, sans mot de passe ni noms d'appareils.` });
  } catch {
    dialog.showMessageBox(fenetre, { title: "Mon Routeur", message: "Impossible d'enregistrer le diagnostic." });
  }
}

const ACTIONS = {
  origine: () => montrer(origine),
  connexion: () => { montrer(origine); origine?.webContents.send("connexion:ouvrir"); },
  actualiser: () => accueil(),
  redemarrer,
  diagnostic,
};
ipcMain.on("tableau:action", (e, nom) => {
  if (e.sender === fenetre?.webContents && Object.prototype.hasOwnProperty.call(ACTIONS, nom)) ACTIONS[nom]();
});
app.on("before-quit", () => { quitte = true; });

app.on("web-contents-created", (_e, contenu) => {
  contenu.on("will-navigate", (e, url) => { if (!adresseLocale(url)) e.preventDefault(); });
  contenu.setWindowOpenHandler(({ url }) => ({ action: adresseLocale(url) ? "allow" : "deny" }));
});

// Les routeurs en https utilisent un certificat auto-signé : accepté uniquement pour l'adresse du routeur.
app.on("certificate-error", (e, _contenu, url, _erreur, _certificat, repondre) => {
  if (new URL(url).hostname !== new URL(adresse).hostname) return repondre(false);
  e.preventDefault();
  repondre(true);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => montrer(fenetre));
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOLE);
    adresse = lireAdresse();
    session.defaultSession.setPermissionRequestHandler((_c, _p, repondre) => repondre(false));
    const connexion = activerConnexion(adresseLocale, () => fenetre);
    const misesAJour = activerMisesAJour(() => fenetre);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "Tableau de bord", click: () => montrer(fenetre) },
      { label: "Page d'origine", submenu: [
        { label: "Ouvrir", click: () => montrer(origine) },
        { label: "Retour", accelerator: "Alt+Left", click: () => origine?.webContents.goBack() },
        { label: "Recharger", click: accueil },
      ] },
      { label: "Actualiser", accelerator: "F5", click: accueil },
      { label: "Affichage", submenu: [
        { role: "zoomIn", label: "Agrandir" }, { role: "zoomOut", label: "Réduire" },
        { role: "resetZoom", label: "Taille normale" }, { role: "togglefullscreen", label: "Plein écran" },
      ] },
      { label: "Diagnostic", click: diagnostic },
      { label: "Oublier le mot de passe", click: () => connexion.oublier(BrowserWindow.getFocusedWindow() || fenetre) },
      { label: `Mise à jour (v${app.getVersion()})`, click: () => misesAJour.verifier(true) },
      { role: "quit", label: "Quitter" },
    ]));
    creerFenetre();
  });
  app.on("window-all-closed", () => app.quit());
}
