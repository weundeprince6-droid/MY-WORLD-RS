// « Abonnements TV » : les abonnés de Lecteur Pro, gérés avec le même serveur que la page d'administration
import { abJour, lienWhatsApp } from "./abonnements.js";

export const LP_URL = "https://lecteur-pro-licences.weundeprince6.workers.dev/";
const LP_PAGE_ABONNE = "https://weundeprince6-droid.github.io/MY-WORLD-RS/lecteur-pro-abonne.html";
// Mêmes formules que le serveur (cloudflare-licences/worker.js), qui reste seul juge des prix.
export const LP_FORMULES = { monthly: "Premium mensuel · 3 000 FC · 30 jours", annual: "Premium annuel · 30 000 FC · 365 jours", lifetime: "Licence à vie · 60 000 FC" };
const LP_OPERATEURS = { mpesa: "M-Pesa", airtel: "Airtel Money", orange: "Orange Money" };

/** « suspendu », « expire », « bientot » (3 jours au plus) ou « actif ». Sans date de fin : à vie. */
export function statutLP(x, maintenant = new Date()) {
  if (x.status === "suspended") return "suspendu";
  if (!x.expiresAt) return "actif";
  const reste = new Date(x.expiresAt).getTime() - maintenant.getTime();
  if (!(reste > 0)) return "expire";
  return reste <= 3 * 86400000 ? "bientot" : "actif";
}

export function calculerLP({ abonnes = [], commandes = [], licences = [] } = {}, maintenant = new Date()) {
  const n = { actif: 0, bientot: 0, expire: 0, suspendu: 0 };
  for (const x of abonnes) n[statutLP(x, maintenant)]++;
  const mois = abJour(maintenant).slice(0, 7);
  const duMois = (quand) => { const d = new Date(quand); return !Number.isNaN(d.getTime()) && abJour(d).startsWith(mois); };
  // Paiements des abonnés et licences vendues par e-mail (commandes validées comprises) : deux listes distinctes.
  const paiements = [...abonnes.flatMap((x) => (x.payments || []).filter((p) => duMois(p.at))), ...licences.filter((l) => l.status !== "revoked" && duMois(l.createdAt))];
  const encaisseMois = {};
  for (const p of paiements) {
    const devise = p.currency === "CDF" || !p.currency ? "FC" : p.currency;
    encaisseMois[devise] = (encaisseMois[devise] || 0) + Number(p.amount || 0);
  }
  return { actifs: n.actif + n.bientot, bientot: n.bientot, expires: n.expire, suspendus: n.suspendu, aValider: commandes.filter((c) => c.status === "pending").length, encaisseMois };
}

export function creerAbonnementsTV({ jeton, estAdmin, compte, echapper }) {
  const el = (id) => document.getElementById(id);
  const LIBELLES = { actif: ["actif", "Actif"], bientot: ["bientot", "Expire bientôt"], expire: ["expire", "Expiré"], suspendu: ["aucun", "Suspendu"] };
  const d = { abonnes: [], commandes: [], licences: [] };
  let proprietaire = "", charge = false, occupe = false, renouvellement = "";

  const argent = (n, devise) => `${new Intl.NumberFormat("fr-FR").format(Number(n || 0))} ${devise === "CDF" || !devise ? "FC" : echapper(devise)}`;
  const jour = (iso) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "à vie");
  const dire = (message) => { const s = el("lp-status"); if (s) s.textContent = message; };
  const vide = (texte) => `<p class="meta">${texte}</p>`;
  const bouton = (action, id, texte) => `<button type="button" class="btn btn-quiet" data-lp-action="${action}" data-id="${echapper(id)}">${texte}</button>`;
  const ligne = (titre, detail, droite, actions = "") => `<div class="ab-ligne"><div><strong>${titre}</strong><small>${detail}</small></div><div>${droite}</div><div class="ab-actions">${actions}</div></div>`;

  async function appeler(nom, donnees = {}) {
    const t = await jeton();
    let r;
    try { r = await fetch(LP_URL + nom, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify(donnees) }); }
    catch { throw new Error("le serveur des abonnés est injoignable. Vérifiez votre connexion."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "erreur du serveur (" + r.status + ")");
    return j;
  }

  // Identifiants et codes : affichés une fois, effacés au changement de compte ou à l'opération suivante.
  function montrer(id, titre, texte, aCopier) {
    const boite = el(id); if (!boite) return;
    boite.hidden = false;
    boite.textContent = "";
    const t = document.createElement("strong"); t.textContent = titre;
    const c = document.createElement("pre"); c.textContent = texte;
    const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-secondary"; b.textContent = "Copier pour l'envoyer";
    b.onclick = async () => { try { await navigator.clipboard.writeText(aCopier); b.textContent = "Copié ✓"; } catch { b.textContent = "Copiez à la main"; } };
    boite.append(t, c, b);
    boite.scrollIntoView({ block: "nearest" });
  }
  const cacherSecrets = () => ["lp-acces", "lp-code"].forEach((id) => { const b = el(id); if (b) { b.textContent = ""; b.hidden = true; } });
  const montrerAcces = (titre, x) => montrer("lp-acces", titre + " Notez-le : le mot de passe ne sera plus affiché.",
    `Identifiant : ${x.username}\nMot de passe : ${x.password}${x.transaction ? "\nN° de transaction : " + x.transaction : ""}`,
    `Lecteur Pro — votre accès\nIdentifiant : ${x.username}\nMot de passe : ${x.password}\nConnexion : ${LP_PAGE_ABONNE}`);

  function modeFormulaire(username = "") {
    renouvellement = username;
    if (!el("lp-form-abonne")) return;
    el("lp-titre-abonne").textContent = username ? `Renouveler ${username}` : "Nouvel abonné";
    el("lp-identite").hidden = Boolean(username);
    el("lp-envoyer").textContent = username ? "Enregistrer le renouvellement" : "Créer l'identifiant";
  }

  function oublier() {
    d.abonnes = []; d.commandes = []; d.licences = [];
    charge = false; proprietaire = "";
    document.querySelectorAll("#abo-tv form").forEach((f) => f.reset());
    modeFormulaire(); cacherSecrets(); dire(""); rendre();
  }

  function rendre() {
    if (!el("lp-resume")) return;
    const r = calculerLP(d);
    const encaisse = Object.entries(r.encaisseMois).map(([devise, n]) => argent(n, devise)).join(" · ") || "0 FC";
    el("lp-resume").innerHTML = !charge ? "" : [["Abonnés actifs", r.actifs], ["Expirent bientôt", r.bientot], ["Expirés", r.expires], ["Suspendus", r.suspendus], ["Commandes à valider", r.aValider], ["Encaissé ce mois", encaisse]]
      .map(([t, v]) => `<article><span>${t}</span><strong>${v}</strong></article>`).join("");

    el("lp-commandes").innerHTML = d.commandes.length ? d.commandes.slice(0, 100).map((c) =>
      ligne(echapper(c.buyerEmail), `${echapper(c.planLabel)} · ${echapper(LP_OPERATEURS[c.operator] || c.operator)} · payeur ${echapper(c.senderPhone)} · réf. ${echapper(c.reference)} · ${jour(c.createdAt)}${c.reason ? " · " + echapper(c.reason) : ""}`,
        argent(c.amount, c.currency),
        c.status === "pending" ? bouton("valider", c.id, "Valider") + bouton("refuser", c.id, "Refuser") : `<span class="meta">${c.status === "approved" ? "Validée" : "Refusée"}</span>`)).join("") : vide(charge ? "Aucune commande." : "Non chargé.");

    const recherche = (el("lp-recherche").value || "").trim().toLowerCase();
    const abonnes = d.abonnes.filter((x) => !recherche || `${x.username} ${x.name || ""} ${x.phone || ""}`.toLowerCase().includes(recherche));
    el("lp-abonnes").innerHTML = abonnes.length ? abonnes.map((x) => {
      const [classe, libelle] = LIBELLES[statutLP(x)];
      const lien = ["bientot", "expire"].includes(classe) ? lienWhatsApp(x.phone, `Bonjour ${x.name || ""}, votre abonnement Lecteur Pro (${x.username}) ${classe === "expire" ? "s'est terminé" : "se termine"} le ${jour(x.expiresAt)}.`) : "";
      return ligne(echapper(x.name ? `${x.name} · ${x.username}` : x.username),
        `${echapper(x.planLabel)} · fin : ${jour(x.expiresAt)}${x.phone ? " · " + echapper(x.phone) : ""}<br>Dernière connexion : ${x.lastLoginAt ? jour(x.lastLoginAt) : "jamais"}`,
        `<span class="ab-badge ab-${classe}">${libelle}</span>`,
        bouton("renouveler", x.username, "Renouveler") + bouton(x.status === "suspended" ? "reactiver" : "suspendre", x.username, x.status === "suspended" ? "Réactiver" : "Suspendre") + bouton("motdepasse", x.username, "Nouveau mot de passe")
        + (lien ? `<a class="btn btn-quiet" href="${echapper(lien)}" target="_blank" rel="noopener noreferrer">Rappel WhatsApp</a>` : ""));
    }).join("") : vide(charge ? "Aucun abonné." : "Non chargé.");

    el("lp-licences").innerHTML = d.licences.length ? d.licences.map((l) =>
      ligne(echapper(l.buyerEmail), `${echapper(l.planLabel)} · créée le ${jour(l.createdAt)} · fin : ${jour(l.expiresAt)}`, argent(l.amount, l.currency),
        l.status === "revoked" ? '<span class="meta">Désactivée</span>' : bouton("desactiver", l.id, "Désactiver"))).join("") : vide(charge ? "Aucune licence." : "Non chargé.");
  }

  async function lireTout() {
    const demandeur = compte();
    const sources = [["abonnes", "lecteurProListSubscribers", "subscribers"], ["commandes", "lecteurProListOrders", "orders"], ["licences", "lecteurProListLicenses", "licenses"]];
    const resultats = await Promise.allSettled(sources.map(([, route]) => appeler(route)));
    if (compte() !== demandeur) return null;
    let echec = "";
    resultats.forEach((r, i) => { const [cle, , champ] = sources[i]; if (r.status === "fulfilled") d[cle] = r.value[champ] || []; else echec = r.reason.message; });
    charge = resultats.every((r) => r.status === "fulfilled");
    return echec;
  }

  async function charger() {
    if (!estAdmin()) return;
    if (compte() !== proprietaire) oublier();
    proprietaire = compte();
    dire("Chargement…");
    const echec = await lireTout();
    if (echec === null) return;
    dire(echec ? "Chargement incomplet : " + echec : "");
    rendre();
  }

  // Une seule opération à la fois : un paiement n'est jamais enregistré deux fois par double clic.
  async function operation(f) {
    if (occupe || !estAdmin() || compte() !== proprietaire) return;
    occupe = true;
    el("abo-tv").classList.add("ab-occupe");
    dire("Enregistrement…");
    try {
      const message = await f();
      const echec = await lireTout();
      if (echec !== null) dire(echec ? `${message} La liste n'a pas pu être actualisée : ${echec}` : message);
    } catch (e) { dire("Opération impossible : " + e.message); }
    occupe = false;
    el("abo-tv").classList.remove("ab-occupe");
    rendre();
  }

  function surEnvoi(id, f) {
    el(id)?.addEventListener("submit", (ev) => { ev.preventDefault(); f(ev.target, Object.fromEntries(new FormData(ev.target))); });
  }
  surEnvoi("lp-form-abonne", (form, v) => {
    const note = String(v.paymentReference || "").trim(), cible = renouvellement;
    if (note && note.length < 4) return dire("La référence doit contenir au moins 4 caractères (ou laissez-la vide).");
    if (!confirm(`Confirmez-vous avoir reçu le paiement : ${LP_FORMULES[v.plan]} ?`)) return;
    operation(async () => {
      cacherSecrets();
      if (cible) {
        const r = await appeler("lecteurProRenewSubscriber", { username: cible, plan: v.plan, paymentReference: note });
        form.reset(); modeFormulaire();
        return `${cible} renouvelé (${r.planLabel}, fin : ${jour(r.expiresAt)}), transaction ${r.transaction}.`;
      }
      const r = await appeler("lecteurProCreateSubscriber", { plan: v.plan, name: v.name, phone: v.phone, paymentReference: note });
      form.reset();
      montrerAcces("Abonné créé.", r);
      return `Abonné ${r.username} créé.`;
    });
  });
  surEnvoi("lp-form-licence", (form, v) => {
    const email = String(v.buyerEmail || "").trim(), note = String(v.paymentReference || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return dire("L'adresse e-mail du client n'est pas valide.");
    if (note.length < 4) return dire("Ajoutez la référence du paiement vérifié (au moins 4 caractères).");
    if (!confirm(`Confirmez-vous avoir reçu le paiement : ${LP_FORMULES[v.plan]} ?`)) return;
    operation(async () => {
      cacherSecrets();
      const r = await appeler("lecteurProCreateLicense", { plan: v.plan, buyerEmail: email, paymentReference: note });
      form.reset();
      montrer("lp-code", "Licence créée. Transmettez ce code en privé : il ne sera plus affiché.", r.code, r.code);
      return "Licence créée.";
    });
  });

  const changerEtat = (username, status, question, fait) => confirm(question) && operation(async () => { await appeler("lecteurProSetSubscriberStatus", { username, status }); return fait; });
  const ACTIONS = {
    renouveler(username) {
      const x = d.abonnes.find((a) => a.username === username); if (!x) return;
      el("lp-form-abonne").reset();
      modeFormulaire(username);
      if (LP_FORMULES[x.plan]) el("lp-form-abonne").elements.namedItem("plan").value = x.plan;
      el("lp-form-abonne").scrollIntoView({ block: "center" });
    },
    suspendre: (u) => changerEtat(u, "suspended", `Suspendre ${u} ?`, `${u} suspendu.`),
    reactiver: (u) => changerEtat(u, "active", `Réactiver ${u} ?`, `${u} réactivé.`),
    motdepasse: (username) => confirm(`Générer un nouveau mot de passe pour ${username} ? L'ancien ne marchera plus.`) && operation(async () => {
      cacherSecrets();
      montrerAcces("Nouveau mot de passe.", await appeler("lecteurProResetSubscriberPassword", { username }));
      return `Nouveau mot de passe créé pour ${username}.`;
    }),
    valider: (id) => {
      const c = d.commandes.find((x) => x.id === id);
      if (c && confirm(`Confirmez-vous avoir reçu ${new Intl.NumberFormat("fr-FR").format(c.amount)} ${c.currency} avec la référence ${c.reference} ?`)) operation(async () => { await appeler("lecteurProApproveOrder", { id }); return "Commande validée : le Premium du client est activé."; });
    },
    refuser: (id) => {
      const reason = prompt("Raison du refus (visible par le client) :", "Paiement non retrouvé");
      if (reason !== null) operation(async () => { await appeler("lecteurProRejectOrder", { id, reason }); return "Commande refusée."; });
    },
    desactiver: (id) => confirm("Désactiver cette licence ?") && operation(async () => { await appeler("lecteurProRevokeLicense", { id }); return "Licence désactivée."; }),
  };

  // Choix Internet / TV : la partie TV n'existe que pour l'administrateur Lecteur Pro.
  function choisir(nom) {
    const tv = nom === "tv" && estAdmin();
    if (!el("abo-tv")) return;
    el("abo-tv").hidden = !tv;
    el("abo-internet").hidden = tv;
    document.querySelectorAll("[data-abo]").forEach((b) => { const actif = (b.dataset.abo === "tv") === tv; b.classList.toggle("actif", actif); b.setAttribute("aria-pressed", actif ? "true" : "false"); });
    if (tv) { if (charge && compte() === proprietaire) rendre(); else charger(); }
  }
  function majAcces() {
    if (!el("abo-choix")) return;
    el("abo-choix").hidden = !estAdmin();
    if (compte() !== proprietaire && proprietaire) oublier();
    if (!estAdmin()) choisir("internet");
    else if (!el("abo-tv").hidden && !charge) charger();
  }

  document.querySelectorAll("#lp-form-abonne select[name=plan], #lp-form-licence select[name=plan]").forEach((s) => { s.innerHTML = Object.entries(LP_FORMULES).map(([v, t]) => `<option value="${v}">${t}</option>`).join(""); });
  document.querySelectorAll("[data-abo]").forEach((b) => b.addEventListener("click", () => choisir(b.dataset.abo)));
  el("abo-tv")?.addEventListener("click", (ev) => { const b = ev.target.closest("[data-lp-action]"); if (b && !occupe) ACTIONS[b.dataset.lpAction]?.(b.dataset.id); });
  el("lp-form-abonne")?.addEventListener("reset", () => modeFormulaire());
  el("lp-recherche")?.addEventListener("input", rendre);
  el("ab-actualiser")?.addEventListener("click", () => { if (!el("abo-tv").hidden) charger(); });
  window.addEventListener("mwrs-compte", majAcces);

  return { ouvrir: () => { majAcces(); if (el("abo-tv") && !el("abo-tv").hidden) rendre(); } };
}
