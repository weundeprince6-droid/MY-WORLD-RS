// « Abonnements internet » : affichage et enregistrement (données privées du compte, comme le porte-monnaie)
import { AB_MODES, abMontant, abJour, normaliserForfait, normaliserClient, dureeTexte, finAbonnement, debutRenouvellement, statutAbonnement, resteDu, calculerAbonnements, genererCodes, csvTickets, lienWhatsApp } from "./abonnements.js";

/** Profil d'un client : coordonnées, état, historique des abonnements et des encaissements, totaux par devise. */
export function profilClientInternet(clientId, { clients = [], abonnements = [], paiements = [] } = {}, maintenant = new Date()) {
  const client = clients.find((c) => c.id === clientId);
  if (!client) return null;
  const dev = (x) => (x === "USD" ? "USD" : "FC");
  const arrondi = (n) => Math.round(n * 100) / 100;
  const liste = abonnements.filter((a) => a.clientId === clientId).sort((a, b) => String(b.end).localeCompare(String(a.end)));
  const lignes = liste.map((a) => ({ abonnement: a, statut: statutAbonnement(a, maintenant), reste: resteDu(a, paiements) }));
  const ids = new Set(liste.map((a) => a.id));
  const encaissements = paiements.filter((p) => ids.has(p.subscriptionId)).sort((a, b) => String((b.date || "") + (b.createdAt || "")).localeCompare(String((a.date || "") + (a.createdAt || ""))));
  const paye = { FC: 0, USD: 0 }, du = { FC: 0, USD: 0 };
  for (const p of encaissements) paye[dev(p.currency)] = arrondi(paye[dev(p.currency)] + Number(p.amount || 0));
  for (const l of lignes) if (l.reste > 0) du[dev(l.abonnement.currency)] = arrondi(du[dev(l.abonnement.currency)] + l.reste);
  const statuts = lignes.map((l) => l.statut), aVenir = statuts.includes("avenir");
  let statut = "aucun";
  if (statuts.some((x) => x === "actif" || x === "bientot")) statut = statuts.includes("actif") || aVenir ? "actif" : "bientot";
  else if (aVenir) statut = "avenir";
  else if (statuts.length) statut = "expire";
  const depuis = [client.createdAt, ...liste.map((a) => a.start)].filter(Boolean).sort()[0] || "";
  return { client, statut, lignes, encaissements, paye, du, nombre: lignes.length, depuis, dernier: liste[0] || null };
}

const CSS_PROFIL = `#ab-profil{width:min(720px,94vw);max-height:90vh;overflow:auto;border:1px solid rgba(128,128,128,.4);border-radius:14px;padding:18px}
#ab-profil::backdrop{background:rgba(0,0,0,.55)}
.abp-tete{display:flex;gap:12px;align-items:flex-start}.abp-tete>div:first-child{flex:1;min-width:0}.abp-tete h3{margin:0 0 4px}
.abp-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:14px 0}
.abp-kpi article{border:1px solid rgba(128,128,128,.35);border-radius:10px;padding:10px}.abp-kpi span{display:block;font-size:12px;opacity:.75}.abp-kpi strong{display:block;margin-top:4px;font-size:15px}
.abp-actions{display:flex;flex-wrap:wrap;gap:8px}
.abp-form{display:grid;gap:8px;margin:12px 0}.abp-form[hidden]{display:none}.abp-form input{padding:8px;border-radius:8px;border:1px solid rgba(128,128,128,.5)}
#ab-profil h4{margin:16px 0 6px}
.ab-nom{background:none;border:0;padding:0;font:inherit;font-weight:700;color:inherit;text-decoration:underline;cursor:pointer;text-align:left}`;

export function creerAbonnements({ lire, creer, modifier, supprimer, nouvelId, echapper, compte }) {
  const el = (id) => document.getElementById(id);
  const COL = { forfaits: "netForfaits", clients: "netClients", abonnements: "netAbonnements", paiements: "netEncaissements", tickets: "netTickets" };
  const LIBELLES = { actif: "Actif", bientot: "Expire bientôt", expire: "Expiré", avenir: "À venir", aucun: "Sans abonnement" };
  const d = { forfaits: [], clients: [], abonnements: [], paiements: [], tickets: [] };
  let charge = false, occupe = false, forfaitModifie = "", proprietaire = "", profilOuvert = "";

  const argent = (n, devise) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(n)} ${devise === "USD" ? "$" : "FC"}`;
  const deux = (v) => `${argent(v.FC, "FC")} · ${argent(v.USD, "USD")}`;
  const quand = (iso) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const pourChamp = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const dire = (message) => { const s = el("ab-status"); if (s) s.textContent = message; const p = el("abp-status"); if (p) p.textContent = message; };
  const vide = (texte) => `<p class="meta">${texte}</p>`;
  const bouton = (action, id, texte) => `<button type="button" class="btn btn-quiet" data-ab-action="${action}" data-id="${echapper(id)}">${texte}</button>`;
  const ligne = (titre, detail, droite, actions = "") => `<div class="ab-ligne"><div><strong>${titre}</strong><small>${detail}</small></div><div>${droite}</div><div class="ab-actions">${actions}</div></div>`;
  const nomClient = (id, texte) => `<button type="button" class="ab-nom" data-ab-action="profil" data-id="${echapper(id)}">${echapper(texte)}</button>`;
  const badge = (s) => `<span class="ab-badge ab-${s}">${LIBELLES[s]}</span>`;

  // Un autre compte (ou une déconnexion) : rien de l'ancien ne reste en mémoire ni à l'écran.
  function oublier() {
    Object.keys(COL).forEach((k) => { d[k] = []; });
    charge = false; forfaitModifie = ""; proprietaire = ""; profilOuvert = "";
    if (el("ab-profil")?.open) el("ab-profil").close();
    document.querySelectorAll("#abo-internet form").forEach((f) => f.reset());
    if (el("ab-client")) el("ab-client").value = "";
    dire("");
    rendre();
  }

  async function charger() {
    const demandeur = compte();
    if (demandeur !== proprietaire) oublier();
    proprietaire = demandeur;
    dire("Chargement…");
    try {
      const listes = await Promise.all(Object.values(COL).map((c) => lire(c)));
      if (compte() !== demandeur) return;
      Object.keys(COL).forEach((k, i) => { d[k] = listes[i]; });
      charge = true;
      dire("");
    } catch (e) { dire("Chargement des abonnements impossible : " + e.message); }
    rendre();
  }

  // Une seule opération à la fois : évite les doubles enregistrements.
  async function operation(f) {
    if (occupe) return;
    if (!charge || compte() !== proprietaire) return dire("Les données ne sont pas encore chargées. Actualisez puis réessayez.");
    occupe = true;
    el("pane-abonnements").classList.add("ab-occupe");
    try { await f(); } catch (e) { dire("Enregistrement impossible : " + e.message); }
    occupe = false;
    el("pane-abonnements").classList.remove("ab-occupe");
    rendre();
  }
  async function ajouter(nom, objet, id = nouvelId()) {
    const complet = { ...objet, createdAt: new Date().toISOString() };
    await creer(COL[nom], id, complet);
    d[nom].push({ ...complet, id });
    return id;
  }
  async function retirer(nom, id) {
    await supprimer(COL[nom], id);
    d[nom] = d[nom].filter((x) => x.id !== id);
  }
  async function changer(nom, id, champs) {
    await modifier(COL[nom], id, champs);
    Object.assign(d[nom].find((x) => x.id === id) || {}, champs);
  }

  function options(id, elements, premier) {
    const s = el(id); if (!s) return;
    const avant = s.value;
    s.innerHTML = (premier !== undefined ? `<option value="">${premier}</option>` : "") + elements.map(([v, t]) => `<option value="${echapper(v)}">${echapper(t)}</option>`).join("");
    if ([...s.options].some((o) => o.value === avant)) s.value = avant;
  }

  function rendre() {
    if (!el("ab-resume")) return;
    const r = calculerAbonnements(d);
    const parNom = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), "fr");
    const forfaits = d.forfaits.slice().sort(parNom);
    const choixForfaits = forfaits.map((f) => [f.id, `${f.name} · ${argent(f.price, f.currency)} · ${dureeTexte(f)}`]);
    el("ab-resume").innerHTML = [["Clients actifs", r.actifs], ["Expirent bientôt", r.bientot.length], ["Expirés", r.expires.length], ["Encaissé ce mois", deux(r.encaisseMois)], ["Reste à encaisser", deux(r.aEncaisser)], ["Tickets disponibles", r.ticketsDisponibles]]
      .map(([t, v]) => `<article><span>${t}</span><strong>${v}</strong></article>`).join("");

    const rappel = (c, a) => {
      const lien = lienWhatsApp(c.phone, `Bonjour ${c.name}, votre abonnement internet « ${a.planName} » se termine le ${quand(a.end)}.`);
      return lien ? `<a class="btn btn-quiet" href="${echapper(lien)}" target="_blank" rel="noopener noreferrer">Rappel WhatsApp</a>` : "";
    };
    const aSuivre = [...r.bientot.map((x) => ({ ...x, s: "bientot" })), ...r.expires.map((x) => ({ ...x, s: "expire" }))];
    el("ab-suivi").innerHTML = aSuivre.length ? aSuivre.slice(0, 60).map(({ client: c, abonnement: a, s }) =>
      ligne(nomClient(c.id, c.name), `${echapper(a.planName)} · fin : ${quand(a.end)}`, badge(s), bouton("renouveler", a.id, "Renouveler") + rappel(c, a))).join("") : vide("Aucun abonnement à relancer.");
    el("ab-impayes").innerHTML = r.impayes.length ? r.impayes.slice(0, 60).map(({ abonnement: a, reste }) =>
      ligne(nomClient(a.clientId, a.clientName), echapper(a.planName), argent(reste, a.currency), bouton("encaisser", a.id, "Encaisser") + bouton("supprimer-abonnement", a.id, "Annuler l'abonnement"))).join("") : vide("Aucun impayé.");

    options("ab-client", d.clients.slice().sort(parNom).map((c) => [c.id, c.phone ? `${c.name} · ${c.phone}` : c.name]), "Nouveau client");
    options("ab-forfait", choixForfaits, forfaits.length ? "Choisir un forfait" : "Créez d'abord un forfait");
    options("ab-ticket-forfait", choixForfaits, forfaits.length ? "Choisir un forfait" : "Créez d'abord un forfait");
    options("ab-du", r.impayes.map(({ abonnement: a, reste }) => [a.id, `${a.clientName} · ${a.planName} · reste ${argent(reste, a.currency)}`]), r.impayes.length ? "Choisir" : "Aucun impayé");
    el("ab-nouveau-client").hidden = Boolean(el("ab-client").value);

    const recherche = (el("ab-recherche").value || "").trim().toLowerCase();
    const fiches = r.fiches.filter(({ client: c }) => !recherche || `${c.name} ${c.phone} ${c.area}`.toLowerCase().includes(recherche)).sort((a, b) => parNom(a.client, b.client));
    el("ab-clients").innerHTML = fiches.length ? fiches.slice(0, 100).map(({ client: c, dernier: a, statut }) =>
      ligne(nomClient(c.id, c.name), [c.phone, c.area].filter(Boolean).map(echapper).join(" · ") + (a ? `<br>${echapper(a.planName)} · du ${quand(a.start)} au ${quand(a.end)}` : ""), badge(statut),
        bouton("profil", c.id, "Profil") + (a ? bouton("renouveler", a.id, "Renouveler") + bouton("supprimer-abonnement", a.id, "Annuler l'abonnement") : "") + bouton("supprimer-client", c.id, "Supprimer le client"))).join("") : vide("Aucun client.");

    el("ab-forfaits").innerHTML = forfaits.length ? forfaits.map((f) =>
      ligne(echapper(f.name), `${dureeTexte(f)} · ${f.dataGo ? echapper(f.dataGo) + " Go" : "données illimitées"}${f.speed ? " · " + echapper(f.speed) : ""}`, argent(f.price, f.currency),
        bouton("modifier-forfait", f.id, "Modifier") + bouton("supprimer-forfait", f.id, "Supprimer"))).join("") : vide("Aucun forfait. Exemple : « Journée », 24 heures.");

    const filtre = el("ab-ticket-filtre").value;
    const tickets = d.tickets.filter((t) => filtre === "tous" || t.status === filtre).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    el("ab-tickets").innerHTML = tickets.length ? tickets.slice(0, 150).map((t) =>
      ligne(`<code>${echapper(t.code)}</code>`, `${echapper(t.planName)} · ${argent(t.price, t.currency)}`, t.status === "vendu" ? "Vendu" : "Disponible",
        t.status === "disponible" ? bouton("vendre", t.id, "Vendre") + bouton("supprimer-ticket", t.id, "Supprimer") : "")).join("") : vide("Aucun ticket.");

    const paiements = d.paiements.slice().sort((a, b) => String(b.date + b.createdAt).localeCompare(String(a.date + a.createdAt)));
    el("ab-paiements").innerHTML = paiements.length ? paiements.slice(0, 100).map((p) =>
      ligne(echapper(p.label), `${echapper(p.date)} · ${echapper(p.method)}${p.reference ? " · réf. " + echapper(p.reference) : ""}`, argent(p.amount, p.currency), bouton("supprimer-paiement", p.id, "Supprimer"))).join("") : vide("Aucun encaissement.");
    rendreProfil();
  }


  const jour = (iso) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

  function preparerProfil() {
    const pane = el("pane-abonnements");
    if (!pane || el("ab-profil")) return;
    if (!document.getElementById("ab-profil-style")) { const st = document.createElement("style"); st.id = "ab-profil-style"; st.textContent = CSS_PROFIL; document.head.appendChild(st); }
    const dlg = document.createElement("dialog");
    dlg.id = "ab-profil";
    dlg.setAttribute("aria-label", "Profil du client");
    dlg.innerHTML = `<div class="abp-tete"><div><h3 id="abp-nom"></h3><small id="abp-coord"></small></div><div id="abp-badge"></div><button type="button" class="btn btn-quiet" data-ab-fermer aria-label="Fermer">✕</button></div>
<div id="abp-kpi" class="abp-kpi"></div><div id="abp-actions" class="abp-actions"></div><p id="abp-status" class="meta" role="status"></p>
<form id="ab-form-profil" class="abp-form" hidden><input name="name" placeholder="Nom du client" maxlength="80" required><input name="phone" placeholder="Téléphone (+243…)" maxlength="30"><input name="area" placeholder="Quartier / zone" maxlength="60"><input name="note" placeholder="Note" maxlength="200"><div class="abp-actions"><button type="submit" class="btn">Enregistrer</button><button type="button" class="btn btn-quiet" data-ab-action="annuler-profil">Annuler</button></div></form>
<h4>Abonnements</h4><div id="abp-abonnements"></div><h4>Encaissements</h4><div id="abp-paiements"></div>`;
    pane.appendChild(dlg);
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => { profilOuvert = ""; });
  }

  function rendreProfil() {
    const dlg = el("ab-profil");
    if (!dlg || !dlg.open) return;
    const p = profilClientInternet(profilOuvert, d);
    if (!p) return dlg.close();
    const c = p.client;
    el("abp-nom").textContent = c.name;
    const coord = [c.phone, c.area].filter(Boolean).map(echapper).join(" · ") + (c.note ? `<br>${echapper(c.note)}` : "");
    el("abp-coord").innerHTML = coord || "Aucune coordonnée enregistrée";
    el("abp-badge").innerHTML = badge(p.statut);
    el("abp-kpi").innerHTML = [["Abonnements", p.nombre], ["Total encaissé", deux(p.paye)], ["Reste à payer", deux(p.du)], ["Client depuis", p.depuis ? jour(p.depuis) : "—"]]
      .map(([t, v]) => `<article><span>${t}</span><strong>${v}</strong></article>`).join("");
    const impaye = p.lignes.find((l) => l.reste > 0);
    const lien = lienWhatsApp(c.phone, p.dernier ? `Bonjour ${c.name}, votre abonnement internet « ${p.dernier.planName} » se termine le ${quand(p.dernier.end)}.` : `Bonjour ${c.name}, ici votre fournisseur internet.`);
    el("abp-actions").innerHTML = (p.dernier ? bouton("renouveler", p.dernier.id, "Renouveler") : bouton("abonner", c.id, "Nouvel abonnement")) +
      (impaye ? bouton("encaisser", impaye.abonnement.id, "Encaisser le reste") : "") +
      (lien ? `<a class="btn btn-quiet" href="${echapper(lien)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : "") +
      bouton("modifier-profil", c.id, "Modifier") + bouton("supprimer-client", c.id, "Supprimer le client");
    el("abp-abonnements").innerHTML = p.lignes.length ? p.lignes.map(({ abonnement: a, statut, reste }) =>
      ligne(echapper(a.planName), `du ${quand(a.start)} au ${quand(a.end)}`, badge(statut) + (reste > 0 ? ` · reste ${argent(reste, a.currency)}` : " · soldé"),
        (reste > 0 ? bouton("encaisser", a.id, "Encaisser") : "") + bouton("supprimer-abonnement", a.id, "Annuler"))).join("") : vide("Aucun abonnement pour ce client.");
    el("abp-paiements").innerHTML = p.encaissements.length ? p.encaissements.map((x) =>
      ligne(echapper(x.label), `${echapper(x.date)} · ${echapper(x.method)}${x.reference ? " · réf. " + echapper(x.reference) : ""}`, argent(x.amount, x.currency), bouton("supprimer-paiement", x.id, "Supprimer"))).join("") : vide("Aucun encaissement.");
  }

  preparerProfil();

  function montrerVue(nom) {
    document.querySelectorAll("[data-ab-pane]").forEach((p) => { p.hidden = p.dataset.abPane !== nom; });
    document.querySelectorAll("[data-ab-view]").forEach((b) => { const actif = b.dataset.abView === nom; b.classList.toggle("actif", actif); b.setAttribute("aria-pressed", actif ? "true" : "false"); });
  }

  const champs = (form) => Object.fromEntries(new FormData(form));
  const surEnvoi = (id, f) => el(id)?.addEventListener("submit", (ev) => { ev.preventDefault(); operation(() => f(ev.target, champs(ev.target))); });

  surEnvoi("ab-form-forfait", async (form, v) => {
    const r = normaliserForfait(v);
    if (r.erreur) return dire(r.erreur);
    if (forfaitModifie) await changer("forfaits", forfaitModifie, r.forfait); else await ajouter("forfaits", r.forfait);
    forfaitModifie = ""; form.reset();
    dire("Forfait enregistré.");
  });

  surEnvoi("ab-form-abonnement", async (form, v) => {
    const forfait = d.forfaits.find((f) => f.id === v.planId);
    if (!forfait) return dire("Choisissez un forfait.");
    const debut = new Date(v.start || Date.now());
    if (Number.isNaN(debut.getTime())) return dire("Indiquez une date de début valide.");
    const paye = String(v.paid).trim() === "" ? forfait.price : abMontant(v.paid);
    if (Number.isNaN(paye) || paye > forfait.price) return dire("Le montant encaissé doit être compris entre 0 et le prix du forfait.");
    let client = d.clients.find((c) => c.id === v.clientId);
    if (!client) {
      const r = normaliserClient(v);
      if (r.erreur) return dire(r.erreur);
      const id = await ajouter("clients", r.client);
      client = d.clients.find((c) => c.id === id);
      options("ab-client", [[id, client.name]]);
      el("ab-client").value = id; // en cas d'échec ensuite, le client n'est pas créé deux fois
    }
    const abonnement = { clientId: client.id, clientName: client.name, planId: forfait.id, planName: forfait.name, price: forfait.price, currency: forfait.currency, start: debut.toISOString(), end: finAbonnement(debut, forfait) };
    const id = await ajouter("abonnements", abonnement);
    if (paye > 0) await ajouter("paiements", { subscriptionId: id, label: `${client.name} · ${forfait.name}`, amount: paye, currency: forfait.currency, method: AB_MODES.includes(v.method) ? v.method : "Autre", reference: String(v.reference || "").trim().slice(0, 60), date: abJour() });
    form.reset(); el("ab-client").value = "";
    dire(`Abonnement enregistré, valable jusqu'au ${quand(abonnement.end)}.`);
  });

  surEnvoi("ab-form-profil", async (form, v) => {
    const c = d.clients.find((x) => x.id === profilOuvert);
    if (!c) return;
    const r = normaliserClient(v);
    if (r.erreur) return dire(r.erreur);
    await changer("clients", c.id, r.client);
    for (const a of d.abonnements.filter((x) => x.clientId === c.id && x.clientName !== r.client.name)) await changer("abonnements", a.id, { clientName: r.client.name });
    form.hidden = true;
    dire("Coordonnées enregistrées.");
  });

  surEnvoi("ab-form-paiement", async (form, v) => {
    const a = d.abonnements.find((x) => x.id === v.subscriptionId);
    if (!a) return dire("Choisissez l'abonnement à encaisser.");
    const reste = resteDu(a, d.paiements), montant = abMontant(v.amount);
    if (!(montant > 0) || montant > reste) return dire(`Indiquez un montant entre 0 et ${argent(reste, a.currency)}.`);
    await ajouter("paiements", { subscriptionId: a.id, label: `${a.clientName} · ${a.planName}`, amount: montant, currency: a.currency, method: AB_MODES.includes(v.method) ? v.method : "Autre", reference: String(v.reference || "").trim().slice(0, 60), date: abJour() });
    form.reset();
    dire("Encaissement enregistré.");
  });

  surEnvoi("ab-form-tickets", async (form, v) => {
    const forfait = d.forfaits.find((f) => f.id === v.planId), nombre = Number(v.count);
    if (!forfait) return dire("Choisissez un forfait.");
    if (!Number.isInteger(nombre) || nombre < 1 || nombre > 50) return dire("Créez entre 1 et 50 tickets à la fois.");
    dire("Création des tickets…");
    for (const code of genererCodes(nombre, d.tickets.map((t) => t.code))) {
      await ajouter("tickets", { code, planId: forfait.id, planName: forfait.name, price: forfait.price, currency: forfait.currency, duration: forfait.duration, unit: forfait.unit, status: "disponible" }, code);
    }
    dire(`${nombre} ticket${nombre > 1 ? "s créés" : " créé"}.`);
  });

  const ACTIONS = {
    profil(id) {
      if (!d.clients.some((x) => x.id === id)) return;
      const dlg = el("ab-profil"); if (!dlg) return;
      profilOuvert = id;
      el("ab-form-profil").hidden = true;
      dire("");
      if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); }
      rendreProfil();
    },
    "modifier-profil"(id) {
      const c = d.clients.find((x) => x.id === id); if (!c) return;
      const f = el("ab-form-profil");
      for (const k of ["name", "phone", "area", "note"]) f.elements.namedItem(k).value = c[k] ?? "";
      f.hidden = false;
      f.elements.namedItem("name").focus();
    },
    "annuler-profil"() { el("ab-form-profil").hidden = true; },
    abonner(id) {
      montrerVue("clients");
      el("ab-client").value = id;
      el("ab-nouveau-client").hidden = true;
      dire("Choisissez le forfait puis enregistrez.");
      el("ab-form-abonnement").scrollIntoView({ block: "center" });
    },
    renouveler(id) {
      const a = d.abonnements.find((x) => x.id === id); if (!a) return;
      montrerVue("clients");
      el("ab-client").value = a.clientId;
      el("ab-forfait").value = d.forfaits.some((f) => f.id === a.planId) ? a.planId : "";
      el("ab-form-abonnement").elements.namedItem("start").value = pourChamp(debutRenouvellement(a));
      el("ab-nouveau-client").hidden = true;
      dire(`Renouvellement de ${a.clientName} : vérifiez puis enregistrez.`);
      el("ab-form-abonnement").scrollIntoView({ block: "center" });
    },
    encaisser(id) {
      const a = d.abonnements.find((x) => x.id === id); if (!a) return;
      montrerVue("encaissements");
      el("ab-du").value = id;
      el("ab-form-paiement").elements.namedItem("amount").value = resteDu(a, d.paiements);
      el("ab-form-paiement").scrollIntoView({ block: "center" });
    },
    "modifier-forfait"(id) {
      const f = d.forfaits.find((x) => x.id === id); if (!f) return;
      forfaitModifie = id;
      for (const k of ["name", "price", "currency", "duration", "unit", "speed"]) el("ab-form-forfait").elements.namedItem(k).value = f[k] ?? "";
      el("ab-form-forfait").elements.namedItem("dataGo").value = f.dataGo || "";
      dire(`Modification du forfait « ${f.name} » : les abonnements déjà vendus gardent leur prix.`);
      el("ab-form-forfait").scrollIntoView({ block: "center" });
    },
    "supprimer-forfait": (id) => confirm("Supprimer ce forfait ? Les abonnements déjà vendus sont conservés.") && operation(async () => { await retirer("forfaits", id); if (forfaitModifie === id) forfaitModifie = ""; }),
    "supprimer-client": (id) => {
      const enCours = d.abonnements.some((a) => a.clientId === id && statutAbonnement(a) !== "expire");
      if (enCours) return dire("Ce client a un abonnement en cours : annulez-le d'abord.");
      if (d.abonnements.some((a) => a.clientId === id && resteDu(a, d.paiements) > 0)) return dire("Ce client doit encore de l'argent : encaissez ou annulez l'abonnement dans « Suivi ».");
      if (confirm("Supprimer ce client ? Ses encaissements restent dans l'historique.")) operation(() => retirer("clients", id));
    },
    "supprimer-abonnement": (id) => confirm("Annuler cet abonnement ? Ses encaissements seront aussi supprimés.") && operation(async () => {
      for (const p of d.paiements.filter((x) => x.subscriptionId === id)) await retirer("paiements", p.id);
      await retirer("abonnements", id);
      dire("Abonnement annulé.");
    }),
    "supprimer-paiement": (id) => confirm("Supprimer cet encaissement ?") && operation(async () => {
      const p = d.paiements.find((x) => x.id === id);
      await retirer("paiements", id);
      if (p?.ticketId && d.tickets.some((t) => t.id === p.ticketId)) await changer("tickets", p.ticketId, { status: "disponible" });
    }),
    vendre: (id) => {
      const t = d.tickets.find((x) => x.id === id), mode = el("ab-ticket-mode").value;
      if (!t || t.status !== "disponible" || !confirm(`Vendre le ticket ${t.code} (${argent(t.price, t.currency)}, ${mode}) ?`)) return;
      operation(async () => {
        // Après un essai interrompu, l'encaissement peut déjà exister : on ne le compte pas deux fois.
        if (!d.paiements.some((p) => p.id === "ticket-" + id)) await ajouter("paiements", { ticketId: id, label: `Ticket ${t.code} · ${t.planName}`, amount: t.price, currency: t.currency, method: mode, reference: "", date: abJour() }, "ticket-" + id);
        await changer("tickets", id, { status: "vendu" });
        dire(`Ticket ${t.code} vendu.`);
      });
    },
    "supprimer-ticket": (id) => confirm("Supprimer ce ticket ?") && operation(() => retirer("tickets", id)),
  };

  el("pane-abonnements")?.addEventListener("click", (ev) => {
    const vue = ev.target.closest("[data-ab-view]");
    if (vue) { dire(""); return montrerVue(vue.dataset.abView); }
    if (ev.target.closest("[data-ab-fermer]")) return el("ab-profil")?.close();
    const b = ev.target.closest("[data-ab-action]");
    if (!b) return;
    if (["renouveler", "encaisser", "abonner"].includes(b.dataset.abAction) && el("ab-profil")?.open) el("ab-profil").close();
    ACTIONS[b.dataset.abAction]?.(b.dataset.id);
  });
  el("ab-form-forfait")?.addEventListener("reset", () => { forfaitModifie = ""; });
  window.addEventListener("mwrs-compte", () => {
    if (compte() === proprietaire) return;
    oublier();
    if (compte() && el("pane-abonnements") && !el("pane-abonnements").hidden) charger();
  });
  el("ab-client")?.addEventListener("change", () => { el("ab-nouveau-client").hidden = Boolean(el("ab-client").value); });
  el("ab-recherche")?.addEventListener("input", rendre);
  el("ab-ticket-filtre")?.addEventListener("change", rendre);
  el("ab-actualiser")?.addEventListener("click", () => { if (!el("abo-internet").hidden) charger(); });
  el("ab-exporter")?.addEventListener("click", () => {
    const disponibles = d.tickets.filter((t) => t.status === "disponible");
    if (!disponibles.length) return dire("Aucun ticket disponible à exporter.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csvTickets(disponibles)], { type: "text/csv;charset=utf-8" }));
    a.download = `tickets-${abJour()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.querySelectorAll("#pane-abonnements select[name=method], #ab-ticket-mode").forEach((s) => { s.innerHTML = AB_MODES.map((m) => `<option>${m}</option>`).join(""); });

  return { ouvrir: () => (charge && compte() === proprietaire ? rendre() : charger()) };
}
