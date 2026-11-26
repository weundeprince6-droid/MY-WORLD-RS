// Mon Routeur : affiche la page du routeur dans la fenêtre de l'application (aucun navigateur externe).
const { app, BrowserWindow, Menu, session } = require("electron");
const fs = require("fs");
const path = require("path");
const activerConnexion = require("./connexion");
const activerMisesAJour = require("./mise-a-jour");

const ADRESSE_PAR_DEFAUT = "http://192.168.1.1/index.html#";
const PROTOCOLE = "monrouteur"; // permet au bouton de My World RS d'ouvrir l'application
let fenetre = null;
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

const accueil = () => fenetre?.loadURL(adresse).catch(() => {}); // l'échec est traité par did-fail-load

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1100, height: 750, title: "Mon Routeur",
    icon: path.join(__dirname, "icone.ico"),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, "preload.js") },
  });
  fenetre.webContents.on("did-fail-load", (_e, code, _desc, _url, cadrePrincipal) => {
    if (!cadrePrincipal || code === -3) return; // -3 : chargement simplement interrompu
    fenetre.loadFile(path.join(__dirname, "erreur.html"), { query: { adresse } });
  });
  fenetre.on("closed", () => { fenetre = null; });
  accueil();
}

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
  app.on("second-instance", () => {
    if (!fenetre) return;
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.focus();
  });
  app.whenReady().then(() => {
    if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOLE);
    adresse = lireAdresse();
    session.defaultSession.setPermissionRequestHandler((_c, _p, repondre) => repondre(false));
    const connexion = activerConnexion(adresseLocale);
    const misesAJour = activerMisesAJour(() => fenetre);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "Accueil du routeur", click: accueil },
      { label: "Retour", accelerator: "Alt+Left", click: () => fenetre?.webContents.goBack() },
      { label: "Actualiser", accelerator: "F5", click: () => fenetre?.webContents.reload() },
      { label: "Affichage", submenu: [
        { role: "zoomIn", label: "Agrandir" }, { role: "zoomOut", label: "Réduire" },
        { role: "resetZoom", label: "Taille normale" }, { role: "togglefullscreen", label: "Plein écran" },
      ] },
      { label: "Oublier le mot de passe", click: () => fenetre && connexion.oublier(fenetre) },
      { label: `Mise à jour (v${app.getVersion()})`, click: () => misesAJour.verifier(true) },
      { role: "quit", label: "Quitter" },
    ]));
    creerFenetre();
  });
  app.on("window-all-closed", () => app.quit());
}
