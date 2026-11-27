// Faux routeur pour les tests : interface JSON (/jrd/webapi) et fenêtre « Connexion » comme sur la page d'origine.
// Il sert aussi l'interface de l'application sous /interface/, à la place de My World RS en ligne.
const http = require("http");
const fs = require("fs");
const path = require("path");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

const PAGE = `<!doctype html><meta charset="utf-8"><title>Airbox</title>
<div id="fond"><h2>Réseaux wifi</h2><div id="admin" style="border:1px solid;display:inline-block;padding:8px">Se connecter en tant qu'administrateur</div></div>
<div id="modale" style="display:none"><h3>Connexion</h3><p>Fonctionnalité disponible uniquement à l'administrateur.</p>
  <div><label>Se connecter</label><input id="u" type="text">
  <label>Mot de passe: pour le mot de passe par défaut, veuillez lire les étiquettes du produit.</label><input id="m" type="password">
  <div id="ok" style="border:1px solid;display:inline-block;padding:8px">OK</div></div></div>
<script>
  const entetes = { "_TclRequestVerificationKey": "cle-essai" };
  const appel = (method) => fetch("/jrd/webapi", { method: "POST", headers: entetes, body: JSON.stringify({ jsonrpc: "2.0", method, params: {}, id: "1" }) }).then((r) => r.json());
  setInterval(() => appel("GetSystemStatus"), 2000);
  document.getElementById("admin").onclick = () => { modale.style.display = "block"; };
  document.getElementById("ok").onclick = async () => {
    const r = await fetch("/login", { method: "POST", body: u.value + "|" + m.value });
    if (!r.ok) { m.value = ""; return; }
    modale.style.display = "none"; fond.querySelector("#admin").style.display = "none";
    entetes["_TclRequestVerificationToken"] = "jeton-essai";
    appel("GetConnectedDeviceList");
  };
</script>`;

const REPONSES = {
  GetSystemStatus: { NetworkType: 8, NetworkName: "Orange", SignalStrength: 4, ConnectionStatus: 2, TotalConnNum: 1, bat_cap: 8 },
  SetDeviceReboot: {},
  GetConnectedDeviceList: { ConnectedList: [{ DeviceName: "PC-essai", IPAddress: "192.168.1.2" }] },
};

module.exports = function demarrer(port) {
  const essais = [];
  const operations = []; // modifications reçues
  const serveur = http.createServer((req, res) => {
    if (req.method !== "POST") {
      const chemin = new URL(req.url, "http://x").pathname;
      if (chemin.startsWith("/interface/")) {
        const fichier = path.join(__dirname, "../../public/routeur", path.basename(chemin));
        if (!fs.existsSync(fichier)) { res.statusCode = 404; return res.end(); }
        res.setHeader("Content-Type", TYPES[path.extname(fichier)] || "application/octet-stream");
        return res.end(fs.readFileSync(fichier));
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(PAGE);
    }
    let corps = "";
    req.on("data", (d) => (corps += d));
    req.on("end", () => {
      if (req.url === "/login") { essais.push(corps); res.statusCode = corps === "admin|secret-test" ? 200 : 403; return res.end(); }
      const { method } = JSON.parse(corps);
      const autorise = req.headers["_tclrequestverificationkey"] === "cle-essai" &&
        (method === "GetSystemStatus" || req.headers["_tclrequestverificationtoken"] === "jeton-essai");
      if (!method.startsWith("Get")) operations.push(method);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(autorise && REPONSES[method] ? { jsonrpc: "2.0", result: REPONSES[method], id: "1" } : { jsonrpc: "2.0", error: { code: "-32699", message: "Request need login" }, id: "1" }));
    });
  });
  return new Promise((ok) => serveur.listen(port, "127.0.0.1", () => ok({ serveur, essais, operations })));
};
