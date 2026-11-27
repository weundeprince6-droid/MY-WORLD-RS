// Mon Routeur : tableau de bord personnel du routeur ; la page d'origine reste disponible en secours.
const { app, BrowserWindow, Menu, session, ipcMain, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const activerConnexion = require("./connexion");
const activerMisesAJour = require("./mise-a-jour");
const suivreRouteur = require("./donnees");
const creerInterface = require("./interface");
const appels = require("./appels");

const ADRESSE_PAR_DEFAUT = "http://192.168.1.1/index.html#";
const PROTOCOLE = "monrouteur"; // permet au bouton de My World RS d'ouvrir l'application
let fenetre = null; // tableau de bord
let origine = null; // page d'origine du routeur (cachée par défaut)
let suivi = null;
let ecrans = null;       // interface en ligne ou copie intégrée
let connexion = null;
let misesAJour = null;
let saisieConnexion = null; // écran de connexion
let confirmation = false;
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
    icon: path.join(__dirname, "icone.ico"), autoHideMenuBar: true,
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
    icon: path.join(__dirname, "icone.ico"), autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: "interface", preload: path.join(__dirname, "tableau-preload.js") },
  });
  ecrans = creerInterface();
  ecrans.attacher(fenetre);
  let dernierEssai = Date.now();
  const envoi = setInterval(() => {
    if (!fenetre || !suivi || !origine || origine.isDestroyed()) return;
    const pageOuverte = adresseLocale(origine.webContents.getURL());
    // Routeur introuvable : nouvel essai toutes les 15 secondes, tant que la page d'origine est cachée.
    if (!pageOuverte && !origine.isVisible() && Date.now() - dernierEssai > 15000) { dernierEssai = Date.now(); accueil(); }
    if (!ecrans.autorisee(fenetre.webContents.getURL())) return;
    fenetre.webContents.send("tableau:donnees", { ...suivi.lire(), pageOuverte, interface: ecrans.etat(), version: app.getVersion() });
  }, 1000);
  fenetre.on("closed", () => { clearInterval(envoi); fenetre = null; app.quit(); });
  creerOrigine().catch(() => accueil()); // sans lecture des données, la page d'origine reste utilisable
}

function ecranConnexion() {
  if (saisieConnexion) return montrer(saisieConnexion);
  saisieConnexion = new BrowserWindow({
    width: 470, height: 690, parent: fenetre, modal: true, title: "Mon Routeur : connexion", backgroundColor: "#0c1512",
    icon: path.join(__dirname, "icone.ico"), minimizable: false, maximizable: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, "connexion-preload.js") },
  });
  saisieConnexion.removeMenu();
  saisieConnexion.loadFile(path.join(__dirname, "connexion.html"));
  saisieConnexion.on("closed", () => { saisieConnexion = null; });
}

// Demandes de l'écran de connexion de l'application.
const depuisConnexion = (e) => saisieConnexion && e.sender === saisieConnexion.webContents;
ipcMain.handle("connexion-appli:essayer", async (e, d) => {
  const texte = (v) => typeof v === "string" && v.length > 0 && v.length <= 200;
  if (!depuisConnexion(e) || !origine || !texte(d?.identifiant) || !texte(d?.motDePasse)) return { ok: false, message: "Demande refusée." };
  const resultat = await connexion.essayer(origine.webContents, [d.identifiant, d.motDePasse], d.memoriser === true);
  if (resultat.ok) setTimeout(() => saisieConnexion?.close(), 800);
  return resultat;
});
ipcMain.on("connexion-appli:origine", (e) => {
  if (!depuisConnexion(e)) return;
  saisieConnexion.close();
  montrer(origine);
});

function diagnostic() {
  const fichier = path.join(app.getPath("desktop"), "Mon-Routeur-diagnostic.txt");
  try {
    fs.writeFileSync(fichier, `Mon Routeur ${app.getVersion()}\n${suivi?.diagnostic() ?? "indisponible"}\n`);
    dialog.showMessageBox(fenetre, { title: "Mon Routeur", message: "Diagnostic enregistré sur le bureau.", detail: `${fichier}\n\nIl contient les noms des données du routeur, sans mot de passe ni noms d'appareils.` });
  } catch {
    dialog.showMessageBox(fenetre, { title: "Mon Routeur", message: "Impossible d'enregistrer le diagnostic." });
  }
}

function actualiser() {
  accueil();
  if (ecrans?.etat() === "copie") ecrans.charger(); // nouvel essai de l'interface en ligne
}

const ACTIONS = {
  origine: () => montrer(origine),
  connexion: ecranConnexion,
  actualiser,
  diagnostic,
  oublier: () => connexion.oublier(fenetre),
  miseajour: () => misesAJour.verifier(true),
};
// Seule l'interface de l'application (en ligne ou intégrée) est écoutée.
const depuisInterface = (e) => fenetre && e.sender === fenetre.webContents && ecrans.autorisee(e.senderFrame?.url || "");
ipcMain.on("tableau:action", (e, nom) => {
  if (!depuisInterface(e)) return;
  if (nom === "pret") return ecrans.prete(e.senderFrame.url);
  if (Object.prototype.hasOwnProperty.call(ACTIONS, nom)) ACTIONS[nom]();
});
ipcMain.handle("tableau:appeler", async (e, methode, params) => {
  const refus = (message) => ({ error: { message } });
  if (!depuisInterface(e) || !suivi) return refus("Demande refusée.");
  const regle = appels.regle(methode, params);
  if (regle === "interdit") return refus("Opération non autorisée.");
  if (regle === "modification") {
    if (confirmation) return refus("Une confirmation est déjà affichée.");
    confirmation = true;
    const [message, detail] = appels.question(methode, params);
    const { response } = await dialog.showMessageBox(fenetre, { type: "question", title: "Mon Routeur", buttons: ["Confirmer", "Annuler"], defaultId: 1, cancelId: 1, message, detail });
    confirmation = false;
    if (response !== 0) return { annule: true };
  }
  return (await suivi.appeler(methode, params)) || refus("Le routeur n'a pas répondu.");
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
    connexion = activerConnexion(adresseLocale, () => fenetre);
    misesAJour = activerMisesAJour(() => fenetre);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "Tableau de bord", click: () => montrer(fenetre) },
      { label: "Actualiser", accelerator: "F5", click: actualiser },
      { label: "Affichage", submenu: [
        { role: "zoomIn", label: "Agrandir" }, { role: "zoomOut", label: "Réduire" },
        { role: "resetZoom", label: "Taille normale" }, { role: "togglefullscreen", label: "Plein écran" },
      ] },
      { label: "Dépannage", submenu: [
        { label: "Page d'origine", click: () => montrer(origine) },
        { label: "Retour (page d'origine)", accelerator: "Alt+Left", click: () => origine?.webContents.goBack() },
        { label: "Diagnostic", click: diagnostic },
        { label: "Oublier le mot de passe", click: () => connexion.oublier(BrowserWindow.getFocusedWindow() || fenetre) },
      ] },
      { label: `Mise à jour (v${app.getVersion()})`, click: () => misesAJour.verifier(true) },
      { role: "quit", label: "Quitter" },
    ]));
    creerFenetre();
  });
  app.on("window-all-closed", () => app.quit());
}
