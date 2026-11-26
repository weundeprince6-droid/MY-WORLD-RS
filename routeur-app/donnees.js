// Lit les données du routeur à travers sa page d'origine, chargée dans une fenêtre cachée.
// L'application réutilise les en-têtes que cette page envoie elle-même : aucune clé n'est écrite dans le code.
const { interpreter, forme } = require("./interpretation");

const LIBRES = ["GetSystemStatus"];
const RESERVEES = ["GetConnectionState", "GetNetworkInfo", "GetUsageRecord", "GetConnectedDeviceList", "GetWlanSettings"];
const PERIME = 45000;

module.exports = function suivreRouteur(contenu, adresseLocale) {
  const resultats = new Map();  // méthode -> { valeur, quand }
  const requetes = new Map();
  const catalogue = new Map();  // pour le diagnostic
  let entetes = {};
  let apiPresente = false;

  function noter(requete, corps) {
    let envoi = null, reponse = null;
    try { envoi = JSON.parse(requete.postData); } catch { /* pas du JSON */ }
    try { reponse = JSON.parse(corps); } catch { /* pas du JSON */ }
    const url = new URL(requete.url);
    const methode = typeof envoi?.method === "string" ? envoi.method : null;
    if (methode && reponse) {
      apiPresente = true;
      if (reponse.result && typeof reponse.result === "object") resultats.set(methode, { valeur: reponse.result, quand: Date.now() });
      else if (reponse.error) {
        resultats.delete(methode);
        // Session administrateur expirée : on oublie le jeton jusqu'à la prochaine connexion.
        if (methode === "GetConnectedDeviceList" && /login|token|auth/i.test(reponse.error.message || "")) for (const k of Object.keys(entetes)) if (/token|authorization/i.test(k)) delete entetes[k];
      }
    }
    const commandes = url.searchParams.get("cmd");
    const cle = `${requete.method} ${url.pathname}${commandes ? " cmd=" + commandes : ""}${methode ? " " + methode : ""}`;
    if (catalogue.size < 200 || catalogue.has(cle)) {
      catalogue.set(cle, {
        entetes: Object.keys(requete.headers),
        parametres: [...url.searchParams.keys()],
        reponse: reponse ? forme(reponse.result ?? reponse) : "non JSON",
        erreur: reponse?.error?.message,
      });
    }
  }

  contenu.debugger.attach("1.3");
  const activer = () => contenu.debugger.sendCommand("Network.enable").catch(() => {});
  contenu.on("did-start-navigation", activer);
  contenu.debugger.on("message", async (_e, type, p) => {
    if (type === "Network.requestWillBeSent") {
      if (!["XHR", "Fetch"].includes(p.type) || !adresseLocale(p.request.url)) return;
      requetes.set(p.requestId, p.request);
      for (const [k, v] of Object.entries(p.request.headers)) if (/^_tcl|^authorization$/i.test(k)) entetes[k] = v;
    } else if (type === "Network.loadingFinished" && requetes.has(p.requestId)) {
      const requete = requetes.get(p.requestId);
      requetes.delete(p.requestId);
      try {
        const { body } = await contenu.debugger.sendCommand("Network.getResponseBody", { requestId: p.requestId });
        noter(requete, body);
      } catch { /* réponse déjà libérée */ }
    } else if (type === "Network.loadingFailed") requetes.delete(p.requestId);
  });

  // Appel fait depuis la page du routeur elle-même (même origine).
  function appeler(methode) {
    const envoi = JSON.stringify({ jsonrpc: "2.0", method: methode, params: {}, id: "12" });
    return contenu.executeJavaScript(
      `fetch("/jrd/webapi",{method:"POST",headers:${JSON.stringify(entetes)},body:${JSON.stringify(envoi)}}).then(r=>r.json()).catch(()=>null)`,
    ).catch(() => null);
  }

  let tour = 0;
  const minuterie = setInterval(() => {
    if (contenu.isDestroyed()) return clearInterval(minuterie);
    if (!apiPresente || !adresseLocale(contenu.getURL())) return;
    const connecte = Object.keys(entetes).some((k) => /token|authorization/i.test(k));
    for (const m of tour++ % 2 === 0 && connecte ? [...LIBRES, ...RESERVEES] : LIBRES) appeler(m);
  }, 5000);
  contenu.once("destroyed", () => clearInterval(minuterie));

  return {
    activer,
    appeler,
    lire() {
      const recents = {};
      for (const [m, r] of resultats) if (Date.now() - r.quand < PERIME) recents[m] = r.valeur;
      return interpreter(recents);
    },
    diagnostic: () => JSON.stringify({ interfaceJson: apiPresente, requetes: Object.fromEntries(catalogue) }, null, 2),
  };
};
