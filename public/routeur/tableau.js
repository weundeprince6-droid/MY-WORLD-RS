// Affichage du tableau de bord. Les textes venant du routeur sont toujours insérés comme du texte simple.
const $ = (id) => document.getElementById(id);
const texte = (id, valeur) => { $(id).textContent = valeur ?? "—"; };

function duree(s) {
  if (s === null) return "—";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m} min`;
}
function taille(o) {
  if (o === null) return "—";
  const go = o / 1073741824;
  return go >= 1 ? `${go.toFixed(2).replace(".", ",")} Go` : `${Math.round(o / 1048576)} Mo`;
}
function lignes(id, elements) {
  $(id).replaceChildren(...elements.map(([a, b]) => {
    const li = document.createElement("li");
    for (const v of [a, b]) { const s = document.createElement("span"); s.textContent = v; li.append(s); }
    return li;
  }));
}

let debut = Date.now();
let dejaRecu = false;
function afficher(donnees) {
  const d = { ...interpreter(donnees.resultats), pageOuverte: donnees.pageOuverte };
  texte("versions", `Application ${donnees.version} · Interface ${donnees.interface === "copie" ? "intégrée (hors ligne)" : "en ligne, à jour"}`);
  $("absent").hidden = d.recu || Date.now() - debut < 20000;
  dejaRecu ||= d.recu;
  texte("motif", !d.pageOuverte ? "Routeur introuvable. Vérifiez que ce PC est connecté à son Wi-Fi."
    : dejaRecu ? "Le routeur ne répond plus. Vérifiez le Wi-Fi puis réessayez."
    : "Les données de ce routeur ne sont pas encore reconnues. Enregistrez un diagnostic et envoyez-le.");
  texte("sousTitre", d.recu ? (d.wifi[0] || "Votre routeur") : "Recherche du routeur…");
  texte("etat", d.connecte === null ? "En attente" : d.connecte ? "Connecté à Internet" : "Non connecté à Internet");
  $("point").className = "point" + (d.connecte === null ? "" : d.connecte ? " ok" : " non");
  texte("operateur", d.operateur ?? "");
  texte("reseau", d.reseau);
  [...$("signal").children].forEach((b, i) => b.classList.toggle("pleine", d.signal !== null && i < d.signal));
  $("signal").setAttribute("aria-label", d.signal === null ? "Signal inconnu" : `Signal : ${d.signal} barres sur 5`);
  texte("duree", duree(d.duree));
  texte("octets", taille(d.octets));
  texte("portee", d.octets === null ? "" : d.portee);
  texte("batterie", d.batterie === null ? "—" : `${d.batterie} %`);
  $("jauge").style.width = `${d.batterie ?? 0}%`;
  const faible = d.batterie !== null && d.batterie <= 20;
  $("carteBatterie").classList.toggle("faible", faible);
  $("batterieFaible").hidden = !faible;
  if (faible) texte("batterieFaible", `Batterie faible (${d.batterie} %) : branchez le routeur.`);
  texte("appareils", d.appareils);
  $("connexionRequise").hidden = d.liste !== null;
  lignes("liste", (d.liste || []).map((a) => [a.nom, a.adresse]));
  lignes("reseaux", d.wifi.map((n) => [n, ""]));
}

function annoncer(message) {
  texte("annonce", message);
  $("annonce").hidden = false;
  setTimeout(() => { $("annonce").hidden = true; }, 15000);
}

$("redemarrer").addEventListener("click", async () => {
  if (!window.routeur) return;
  const r = await window.routeur.appeler("SetDeviceReboot");
  if (r.annule) return;
  annoncer(r.result ? "Le routeur redémarre." : "Le redémarrage n'a pas été accepté. Connectez-vous en administrateur puis réessayez.");
});

document.addEventListener("click", (e) => {
  const lien = e.target.closest("nav a");
  if (lien) for (const a of document.querySelectorAll("nav a")) a.classList.toggle("actif", a === lien);
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  if (action === "actualiser") debut = Date.now();
  window.routeur?.action(action);
});

if (window.routeur) {
  window.routeur.surDonnees(afficher);
  window.routeur.action("pret");
} else {
  $("navigateur").hidden = false;
}
