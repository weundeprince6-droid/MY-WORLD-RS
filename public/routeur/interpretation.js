// Traduit les réponses du routeur (interface JSON des routeurs Alcatel/TCL) pour le tableau de bord.
const RESEAUX = { 0: "Aucun service", 1: "2G", 2: "2G", 3: "3G", 4: "3G", 5: "3G", 6: "3G+", 7: "3G+", 8: "4G", 9: "4G+", 10: "3G", 11: "2G", 16: "5G" };

const premier = (...v) => v.find((x) => x !== undefined && x !== null && x !== "");
const nombre = (v, min, max) => (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max ? Number(v) : null);

// Cherche tous les noms de réseaux Wi-Fi, quelle que soit la forme de la réponse.
function nomsWifi(objet, trouves = new Set()) {
  if (objet && typeof objet === "object") {
    for (const [cle, valeur] of Object.entries(objet)) {
      if (/^ssid$/i.test(cle) && typeof valeur === "string" && valeur) trouves.add(valeur);
      else nomsWifi(valeur, trouves);
    }
  }
  return [...trouves];
}

function interpreter(r) {
  const etat = r.GetSystemStatus || {};
  const connexion = r.GetConnectionState || {};
  const reseau = r.GetNetworkInfo || {};
  const usage = r.GetUsageRecord || {};
  const liste = r.GetConnectedDeviceList?.ConnectedList;
  const statut = nombre(premier(connexion.ConnectionStatus, etat.ConnectionStatus), 0, 3);
  const session = connexion.DlBytes !== undefined || connexion.UlBytes !== undefined;
  return {
    recu: Object.keys(r).length > 0,
    connecte: statut === null ? null : statut === 2,
    operateur: premier(reseau.NetworkName, etat.NetworkName) ?? null,
    reseau: RESEAUX[premier(etat.NetworkType, reseau.NetworkType)] ?? null,
    signal: nombre(premier(etat.SignalStrength, reseau.SignalStrength), 0, 5),
    batterie: nombre(etat.bat_cap, 0, 100),
    duree: nombre(premier(connexion.ConnectionTime, usage.CurrConnTimes), 0, 1e10),
    octets: session ? nombre(Number(connexion.DlBytes || 0) + Number(connexion.UlBytes || 0), 0, 1e16) : nombre(usage.HUseData, 0, 1e16),
    portee: session ? "Session en cours" : "Total relevé par le routeur",
    appareils: nombre(premier(etat.TotalConnNum, Array.isArray(liste) ? liste.length : undefined), 0, 1000),
    liste: Array.isArray(liste) ? liste.map((a) => ({ nom: String(a.DeviceName || "Appareil"), adresse: String(a.IPAddress || "") })) : null,
    wifi: nomsWifi(r.GetWlanSettings),
  };
}

if (typeof module !== "undefined") module.exports = { interpreter };
