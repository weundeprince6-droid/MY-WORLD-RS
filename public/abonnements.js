// « Abonnements internet » : forfaits, clients, abonnements, tickets et encaissements (calculs purs, sans réseau)
export const AB_MODES = ["Espèces", "Mobile money", "Virement", "Autre"];
export const AB_UNITES = { heures: 3600000, jours: 86400000 };
const AB_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sans 0/O ni 1/I, faciles à confondre

const abTexte = (v, max) => String(v ?? "").trim().slice(0, max);
const abDevise = (d) => (d === "USD" ? "USD" : "FC");
const abArrondi = (n) => Math.round(Number(n || 0) * 100) / 100;
export function abMontant(v) {
  const t = String(v ?? "").replace(/\s/g, "").replace(",", ".");
  const n = t === "" ? NaN : Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1e9 ? abArrondi(n) : NaN;
}
/** Jour local « AAAA-MM-JJ ». */
export function abJour(date = new Date()) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

export function normaliserForfait(f = {}) {
  const name = abTexte(f.name, 60), price = abMontant(f.price), duration = Number(String(f.duration ?? "").trim());
  const unit = f.unit === "heures" ? "heures" : "jours";
  const dataGo = String(f.dataGo ?? "").trim() === "" ? 0 : abMontant(f.dataGo);
  if (!name) return { erreur: "Donnez un nom au forfait." };
  if (!(price > 0)) return { erreur: "Indiquez un prix supérieur à zéro." };
  if (!Number.isInteger(duration) || duration < 1 || duration > (unit === "heures" ? 8760 : 3660)) return { erreur: "Indiquez une durée en nombre entier." };
  if (Number.isNaN(dataGo)) return { erreur: "Le volume de données doit être un nombre (vide = illimité)." };
  return { forfait: { name, price, currency: abDevise(f.currency), duration, unit, dataGo, speed: abTexte(f.speed, 30) } };
}

export function normaliserClient(c = {}) {
  const name = abTexte(c.name, 80), phone = abTexte(c.phone, 30);
  if (!name) return { erreur: "Indiquez le nom du client." };
  if (phone && !/^\+?[\d ().-]{6,30}$/.test(phone)) return { erreur: "Le numéro de téléphone n'est pas valide." };
  return { client: { name, phone, area: abTexte(c.area, 60), note: abTexte(c.note, 200) } };
}

export function dureeTexte(x) {
  const n = Number(x?.duration || 0);
  const mot = x?.unit === "heures" ? "heure" : "jour";
  return `${n} ${mot}${n > 1 ? "s" : ""}`;
}
export function finAbonnement(debut, forfait) {
  const d = new Date(debut);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() + Number(forfait.duration) * AB_UNITES[forfait.unit === "heures" ? "heures" : "jours"]).toISOString();
}
/** Un renouvellement commence à la fin de l'abonnement en cours, sinon maintenant. */
export function debutRenouvellement(abonnement, maintenant = new Date()) {
  const fin = new Date(abonnement?.end || 0);
  return fin > maintenant ? fin : maintenant;
}

/** « avenir », « actif », « bientot » (dernier quart, 3 jours au plus) ou « expire ». */
export function statutAbonnement(a, maintenant = new Date()) {
  const debut = new Date(a.start).getTime(), fin = new Date(a.end).getTime(), t = maintenant.getTime();
  if (!(fin > t)) return "expire";
  if (debut > t) return "avenir";
  return fin - t <= Math.min(3 * AB_UNITES.jours, (fin - debut) / 4) ? "bientot" : "actif";
}

export function resteDu(abonnement, paiements = []) {
  const paye = paiements.filter((p) => p.subscriptionId === abonnement.id).reduce((s, p) => s + Number(p.amount || 0), 0);
  return Math.max(0, abArrondi(Number(abonnement.price || 0) - paye));
}

export function calculerAbonnements({ clients = [], abonnements = [], paiements = [], tickets = [] } = {}, maintenant = new Date()) {
  const parClient = new Map();
  for (const a of abonnements) {
    if (!parClient.has(a.clientId)) parClient.set(a.clientId, []);
    parClient.get(a.clientId).push(a);
  }
  const fiches = [], bientot = [], expires = [];
  let actifs = 0;
  for (const c of clients) {
    const liste = (parClient.get(c.id) || []).slice().sort((a, b) => String(b.end).localeCompare(String(a.end)));
    const statuts = liste.map((a) => statutAbonnement(a, maintenant));
    const enCours = liste.filter((_, i) => statuts[i] === "actif" || statuts[i] === "bientot");
    const aVenir = statuts.includes("avenir");
    let statut = "aucun";
    if (enCours.length) statut = statuts.includes("actif") || aVenir ? "actif" : "bientot";
    else if (aVenir) statut = "avenir";
    else if (liste.length) statut = "expire";
    if (enCours.length) actifs++;
    const dernier = liste[0] || null;
    fiches.push({ client: c, dernier, statut });
    if (statut === "bientot") bientot.push({ client: c, abonnement: dernier });
    if (statut === "expire") expires.push({ client: c, abonnement: dernier });
  }
  const impayes = abonnements.map((a) => ({ abonnement: a, reste: resteDu(a, paiements) })).filter((x) => x.reste > 0);
  const mois = abJour(maintenant).slice(0, 7);
  const encaisseMois = { FC: 0, USD: 0 }, aEncaisser = { FC: 0, USD: 0 };
  for (const p of paiements) if (String(p.date || "").startsWith(mois)) encaisseMois[abDevise(p.currency)] = abArrondi(encaisseMois[abDevise(p.currency)] + Number(p.amount || 0));
  for (const x of impayes) aEncaisser[abDevise(x.abonnement.currency)] = abArrondi(aEncaisser[abDevise(x.abonnement.currency)] + x.reste);
  return {
    actifs, fiches,
    bientot: bientot.sort((a, b) => String(a.abonnement.end).localeCompare(String(b.abonnement.end))),
    expires: expires.sort((a, b) => String(b.abonnement.end).localeCompare(String(a.abonnement.end))),
    impayes, encaisseMois, aEncaisser,
    ticketsDisponibles: tickets.filter((t) => t.status === "disponible").length,
  };
}

/** Codes de tickets uniques, tirés au hasard (générateur du navigateur). */
export function genererCodes(nombre, existants = [], alea = (t) => crypto.getRandomValues(t)) {
  const pris = new Set(existants), codes = [];
  while (codes.length < nombre) {
    const octets = alea(new Uint8Array(8));
    const code = [...octets].map((o) => AB_ALPHABET[o % AB_ALPHABET.length]).join(""); // 32 signes : tirage équilibré
    if (!pris.has(code)) { pris.add(code); codes.push(code); }
  }
  return codes;
}

/** Tableur (séparateur « ; ») ; les cellules ne peuvent pas être prises pour des formules. */
export function csvTickets(tickets = []) {
  const cellule = (v) => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const lignes = [["Code", "Forfait", "Prix", "Devise", "Durée", "État"], ...tickets.map((t) => [t.code, t.planName, t.price, t.currency, dureeTexte(t), t.status])];
  return "\uFEFF" + lignes.map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}

/** Lien de rappel WhatsApp, seulement pour un numéro international (+243…). */
export function lienWhatsApp(telephone, texte) {
  const t = String(telephone || "").replace(/[ ().-]/g, "");
  return /^\+\d{8,15}$/.test(t) ? `https://wa.me/${t.slice(1)}?text=${encodeURIComponent(texte)}` : "";
}
