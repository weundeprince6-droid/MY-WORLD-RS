// Ce que l'interface a le droit de demander au routeur.
// Lecture : libre. Modification : confirmée par une fenêtre de l'application. Le reste est refusé.
const SENSIBLE = /Login(?!State)|Logout|Password|Passwd|Reset|Restore|Upgrade|Fota|StartUpdate|Backup|Pin(?![a-z])|Puk|SimLock|Unlock/;
const MODIFICATION = /^(Set|Send|Delete|Save|Add|Remove|Modify|Edit|Cancel|Start|Stop|Block|Unblock|Connect|DisConnect)[A-Za-z0-9]{0,60}$/;

function regle(methode, params) {
  if (typeof methode !== "string" || !/^[A-Za-z][A-Za-z0-9]{2,60}$/.test(methode)) return "interdit";
  if (!params || typeof params !== "object" || Array.isArray(params) || JSON.stringify(params).length > 20000) return "interdit";
  if (methode.startsWith("Get")) return /Login(?!State)|Password|Passwd/.test(methode) ? "interdit" : "lecture";
  if (SENSIBLE.test(methode)) return "interdit";
  return MODIFICATION.test(methode) ? "modification" : "interdit";
}

// Texte de la confirmation : écrit par l'application, jamais par la page.
function question(methode, params) {
  const connues = {
    SetDeviceReboot: ["Redémarrer le routeur ?", "La connexion sera coupée pendant environ une minute."],
    Connect: ["Activer les données mobiles ?", ""],
    DisConnect: ["Couper les données mobiles ?", "La connexion à Internet sera interrompue."],
    SendSMS: ["Envoyer ce SMS ?", `Destinataire : ${String(params.PhoneNumber ?? "?").slice(0, 200)}\n\n${String(params.SMSContent ?? "").slice(0, 500)}`],
    DeleteSMS: ["Supprimer ce ou ces SMS ?", "Cette suppression est définitive."],
    SetWlanSettings: ["Modifier les réglages Wi-Fi ?", "Les appareils connectés pourront être déconnectés."],
  };
  return connues[methode] || ["Appliquer ce changement au routeur ?", `Opération demandée : ${methode}`];
}

module.exports = { regle, question };
