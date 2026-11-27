// Lit les données du routeur à travers sa page d'origine, chargée dans une fenêtre cachée.
// L'application réutilise les en-têtes que cette page envoie elle-même : aucune clé n'est écrite dans le code.
const { forme } = require("./diagnostic");

const LIBRES = ["GetSystemStatus"];
const RESERVEES = ["GetConnectionState", "GetNetworkInfo", "GetUsageRecord", "GetConnectedDeviceList", "GetWlanSettings"];
const PERIME = 45000;
const SECRET = /Login(?!State)|Password|Passwd/; // réponses jamais transmises à l'interface
const sansJeton = (v) => Array.isArray(v) ? v.map(sansJeton)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => !/token/i.test(k)).map(([k, x]) => [k, sansJeton(x)])) : v;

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
        envoi: envoi?.params ? forme(envoi.params) : undefined,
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
  function appeler(methode, params = {}) {
    const envoi = JSON.stringify({ jsonrpc: "2.0", method: methode, params, id: "12" });
    return contenu.executeJavaScript(
      `fetch("/jrd/webapi",{method:"POST",headers:${JSON.stringify(entetes)},body:${JSON.stringify(envoi)}}).then(r=>r.json()).catch(()=>null)`,
    ).catch(() => null);
  }

  const connecte = () => Object.keys(entetes).some((k) => /token|authorization/i.test(k));
  let tour = 0;
  const minuterie = setInterval(() => {
    if (contenu.isDestroyed()) return clearInterval(minuterie);
    if (!apiPresente || !adresseLocale(contenu.getURL())) return;
    for (const m of tour++ % 2 === 0 && connecte() ? [...LIBRES, ...RESERVEES] : LIBRES) appeler(m);
  }, 5000);
  contenu.once("destroyed", () => clearInterval(minuterie));

  return {
    activer,
    appeler,
    lire() {
      const resultatsRecents = {};
      for (const [m, r] of resultats) if (!SECRET.test(m) && Date.now() - r.quand < PERIME) resultatsRecents[m] = sansJeton(r.valeur);
      return { recu: Object.keys(resultatsRecents).length > 0, connecte: connecte(), resultats: resultatsRecents };
    },
    diagnostic: () => JSON.stringify({ interfaceJson: apiPresente, requetes: Object.fromEntries(catalogue) }, null, 2),
  };
};
