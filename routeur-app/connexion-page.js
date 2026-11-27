const $ = (id) => document.getElementById(id);

$("formulaire").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("valider").disabled = true;
  $("message").textContent = "Connexion en cours (environ 10 secondes)…";
  const r = await window.connexion.essayer($("identifiant").value, $("passe").value, $("memoriser").checked);
  $("valider").disabled = false;
  $("message").textContent = r.ok ? "Connecté." : r.message;
  if (!r.ok) { $("passe").value = ""; $("passe").focus(); }
});
$("origine").addEventListener("click", () => window.connexion.pageOrigine());
$("passe").focus();
