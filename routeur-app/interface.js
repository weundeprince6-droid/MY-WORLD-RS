// L'interface (écrans) vient de My World RS en ligne, comme Lecteur Pro : ses améliorations arrivent sans réinstaller.
// Hors ligne, la copie intégrée à l'application est utilisée.
const { app } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL, fileURLToPath } = require("url");

const EN_LIGNE = "https://weundeprince6-droid.github.io/MY-WORLD-RS/routeur/";
const COPIE = path.join(__dirname, "interface");
const DELAI = 12000;

// Pour les tests seulement : userData/interface.txt peut désigner un serveur sur ce PC.
function base() {
  try {
    const autre = fs.readFileSync(path.join(app.getPath("userData"), "interface.txt"), "utf8").replace(/^﻿/, "").trim();
    if (/^http:\/\/127\.0\.0\.1:\d+\//.test(autre)) return autre;
  } catch { /* cas normal : pas de fichier */ }
  return EN_LIGNE;
}

function creer() {
  const enLigne = base();
  const dansLaCopie = (url) => {
    try { return url.startsWith("file:") && path.resolve(fileURLToPath(url)).toLowerCase().startsWith((COPIE + path.sep).toLowerCase()); }
    catch { return false; }
  };
  // Seules ces deux provenances peuvent parler à l'application.
  const autorisee = (url) => url.startsWith(enLigne) || dansLaCopie(url);
  let source = "chargement";
  let minuterie = null;
  let fenetre = null;

  function copie() {
    clearTimeout(minuterie);
    if (!fenetre || fenetre.isDestroyed() || source === "copie") return;
    source = "copie";
    fenetre.loadURL(pathToFileURL(path.join(COPIE, "tableau.html")).href).catch(() => {});
  }

  function charger() {
    if (!fenetre || fenetre.isDestroyed()) return;
    clearTimeout(minuterie);
    source = "chargement";
    minuterie = setTimeout(copie, DELAI);
    fenetre.loadURL(`${enLigne}tableau.html?app=${encodeURIComponent(app.getVersion())}&t=${Date.now()}`, { extraHeaders: "Cache-Control: no-cache\r\nPragma: no-cache\r\n" }).catch(() => {});
  }

  return {
    autorisee,
    charger,
    etat: () => source,
    // La page signale qu'elle fonctionne.
    prete(url) {
      clearTimeout(minuterie);
      source = url.startsWith(enLigne) ? "enligne" : "copie";
    },
    attacher(f) {
      fenetre = f;
      const contenu = f.webContents;
      // La page ne peut rien contacter d'autre que ses propres fichiers.
      contenu.session.webRequest.onBeforeRequest((d, repondre) => repondre({ cancel: !(autorisee(d.url) || d.url.startsWith("devtools:")) }));
      contenu.session.setPermissionRequestHandler((_c, _p, repondre) => repondre(false));
      contenu.on("will-navigate", (e) => e.preventDefault());
      contenu.setWindowOpenHandler(() => ({ action: "deny" }));
      contenu.on("did-fail-load", (_e, code, _d, url, principal) => { if (principal && code !== -3 && !url.startsWith("file:")) copie(); });
      contenu.on("did-navigate", (_e, url, statut) => { if (!url.startsWith("file:") && statut >= 400) copie(); });
      f.on("closed", () => { clearTimeout(minuterie); fenetre = null; });
      charger();
    },
  };
}

module.exports = creer;
