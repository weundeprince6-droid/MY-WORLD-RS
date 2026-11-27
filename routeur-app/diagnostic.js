// Diagnostic : noms des champs et types uniquement ; quelques nombres d'état sont conservés.
// Un nom de champ qui ressemble à une adresse ou à un numéro est masqué.
const PERSONNEL = /([0-9a-f]{2}[:-]){5}[0-9a-f]{2}|\d+\.\d+\.\d+\.\d+|\d{6,}/i;
const ETAT = /^(SignalStrength|bat_cap|bat_level|chg_state|NetworkType|ConnectionStatus|TotalConnNum)$/i;

function forme(valeur, cle = "", niveau = 0) {
  if (niveau > 6) return "…";
  if (Array.isArray(valeur)) return valeur.length ? [forme(valeur[0], cle, niveau + 1)] : [];
  if (valeur && typeof valeur === "object") return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [PERSONNEL.test(k) ? "(masqué)" : k, forme(v, k, niveau + 1)]));
  if (typeof valeur === "number" && ETAT.test(cle)) return valeur;
  return valeur === null ? "vide" : typeof valeur === "number" ? "nombre" : typeof valeur === "boolean" ? "oui/non" : "texte";
}

module.exports = { forme };
