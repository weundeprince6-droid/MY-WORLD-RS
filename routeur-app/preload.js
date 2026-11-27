// Connexion automatique : repère la fenêtre « Se connecter » du routeur, la remplit avec le mot de passe
// enregistré, ou mémorise ce que l'utilisateur saisit. La page du routeur n'a accès à rien de tout cela.
const { ipcRenderer } = require("electron");

const CHAMPS = 'input:not([type]), input[type="text"], input[type="password"], input[type="tel"], input[type="number"]';
const LIBELLE = /^(ok|connexion|se connecter|log ?in|valider)$/i;
// Formulaires à ne jamais remplir (réglages Wi-Fi, changement de mot de passe, code PIN…).
const INTERDIT = /ssid|wi-?fi|\bapn\b|\bpin\b|\bpuk\b|nouveau|actuel|confirm|new password/i;

const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
const libelle = (el) => (el.tagName === "INPUT" ? el.value : el.textContent).replace(/\s+/g, " ").trim();

function boutonDe(zone) {
  const tous = [...zone.querySelectorAll('button, input[type="button"], input[type="submit"], a, [role="button"], div, span')]
    .filter((el) => visible(el) && LIBELLE.test(libelle(el)));
  const ok = tous.filter((el) => /^ok$/i.test(libelle(el)));
  if (ok.length) return ok[ok.length - 1]; // l'élément le plus intérieur
  return tous.find((el) => !["DIV", "SPAN"].includes(el.tagName)); // évite de prendre un titre pour un bouton
}

function formulaire() {
  for (const champ of document.querySelectorAll(CHAMPS)) {
    if (!visible(champ)) continue;
    for (let zone = champ.parentElement; zone && zone !== document.documentElement; zone = zone.parentElement) {
      const champs = [...zone.querySelectorAll(CHAMPS)].filter(visible);
      const texte = zone.innerText || "";
      if (champs.length > 2 || INTERDIT.test(texte)) break;
      const bouton = boutonDe(zone);
      if (bouton && /mot de passe|password/i.test(texte) && /se connecter|administrat|log ?in|sign in/i.test(texte)) {
        return { champs, bouton };
      }
    }
  }
  return null;
}

function remplir(champ, valeur) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(champ, valeur);
  for (const type of ["input", "change", "keyup"]) champ.dispatchEvent(new Event(type, { bubbles: true }));
}

// Ce que l'utilisateur saisit lui-même (les clics automatiques ne comptent pas).
function noter(f) {
  const valeurs = f.champs.map((c) => c.value);
  if (valeurs.every(Boolean)) ipcRenderer.send("connexion:saisie", valeurs);
}
window.addEventListener("click", (e) => {
  const f = e.isTrusted && formulaire();
  if (f && f.bouton.contains(e.target)) noter(f);
}, true);
window.addEventListener("keydown", (e) => {
  const f = e.isTrusted && e.key === "Enter" && formulaire();
  if (f && f.champs.includes(e.target)) noter(f);
}, true);

ipcRenderer.on("connexion:verifier", () => ipcRenderer.send("connexion:etat", Boolean(formulaire())));

// Bouton « Se connecter en tant qu'administrateur » de la page d'origine.
const ADMINISTRATEUR = /^(se connecter|connexion) en tant qu.?\s*administrateur$/i;
function boutonAdministrateur() {
  return [...document.querySelectorAll('button, input[type="button"], a, [role="button"], div, span')]
    .filter((el) => visible(el) && ADMINISTRATEUR.test(libelle(el))).pop();
}
let presente = false;
let ouvert = false;
// Demande venant de l'application : ouvrir la fenêtre de connexion, ou reprendre celle déjà affichée.
ipcRenderer.on("connexion:ouvrir", () => {
  if (formulaire()) presente = false;
  else boutonAdministrateur()?.click();
});
async function surveiller() {
  const f = formulaire();
  if (!f) {
    presente = false;
    // Avec un mot de passe enregistré, la fenêtre de connexion est ouverte une fois, sans rien demander.
    const bouton = !ouvert && boutonAdministrateur();
    if (bouton) {
      ouvert = true;
      if (await ipcRenderer.invoke("connexion:existe")) bouton.click();
    }
    return;
  }
  if (presente) return; // déjà traitée
  presente = true;
  const valeurs = await ipcRenderer.invoke("connexion:demander", f.champs.length);
  if (!valeurs) return;
  f.champs.forEach((champ, i) => remplir(champ, valeurs[i]));
  setTimeout(() => f.bouton.click(), 300);
}
window.addEventListener("DOMContentLoaded", () => setInterval(surveiller, 700));
