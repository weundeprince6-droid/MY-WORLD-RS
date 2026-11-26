// Faux routeur pour les tests : reproduit la fenêtre « Connexion » (identifiant, mot de passe, OK).
const http = require("http");

const PAGE = `<!doctype html><meta charset="utf-8"><title>Airbox</title>
<div id="fond"><h2>Réseaux wifi</h2><div>Connexion</div></div>
<div id="modale"><h3>Connexion</h3><p>Fonctionnalité disponible uniquement à l'administrateur.</p>
  <div><label>Se connecter</label><input id="u" type="text">
  <label>Mot de passe: pour le mot de passe par défaut, veuillez lire les étiquettes du produit.</label><input id="m" type="password">
  <div id="ok" style="border:1px solid;display:inline-block;padding:8px">OK</div></div></div>
<script>
  document.getElementById("ok").onclick = async () => {
    const r = await fetch("/login", { method: "POST", body: u.value + "|" + m.value });
    if (r.ok) modale.style.display = "none"; else m.value = "";
  };
</script>`;

module.exports = function demarrer(port) {
  const essais = [];
  const serveur = http.createServer((req, res) => {
    if (req.method === "POST") {
      let corps = "";
      req.on("data", (d) => (corps += d));
      req.on("end", () => { essais.push(corps); res.statusCode = corps === "admin|secret-test" ? 200 : 403; res.end(); });
      return;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(PAGE);
  });
  return new Promise((ok) => serveur.listen(port, "127.0.0.1", () => ok({ serveur, essais })));
};
