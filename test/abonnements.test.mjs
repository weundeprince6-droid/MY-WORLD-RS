import assert from "node:assert/strict";
import { statutLP, calculerLP } from "../public/abonnements-tv.js";
import { normaliserForfait, normaliserClient, finAbonnement, debutRenouvellement, statutAbonnement, resteDu, calculerAbonnements, genererCodes, csvTickets, lienWhatsApp, abMontant } from "../public/abonnements.js";

assert.equal(abMontant("1 500,5"), 1500.5); assert.ok(Number.isNaN(abMontant(""))); assert.ok(Number.isNaN(abMontant("-1")));
const f = normaliserForfait({ name: " Semaine ", price: "10 000", currency: "FC", duration: "7", unit: "jours", dataGo: "" }).forfait;
assert.deepEqual(f, { name: "Semaine", price: 10000, currency: "FC", duration: 7, unit: "jours", dataGo: 0, speed: "" });
for (const faux of [{}, { name: "x", price: "0", duration: 1 }, { name: "x", price: 1, duration: "1.5" }, { name: "x", price: 1, duration: 0 }, { name: "x", price: 1, duration: 1, dataGo: "abc" }]) assert.ok(normaliserForfait(faux).erreur);
assert.ok(normaliserClient({ name: "" }).erreur); assert.ok(normaliserClient({ name: "A", phone: "abc" }).erreur); assert.equal(normaliserClient({ name: "A", phone: "+243 000 000 000" }).client.name, "A");

assert.equal(finAbonnement("2026-11-01T08:00:00.000Z", f), "2026-11-08T08:00:00.000Z");
assert.equal(finAbonnement("2026-11-01T08:00:00.000Z", { duration: 3, unit: "heures" }), "2026-11-01T11:00:00.000Z");
const t = new Date("2026-11-27T12:00:00.000Z");
const ab = (id, clientId, start, end, price = 100, currency = "FC") => ({ id, clientId, start, end, price, currency });
const A = [
  ab("a1", "c1", "2026-11-25T00:00:00Z", "2026-12-25T00:00:00Z", 100),
  ab("a2", "c2", "2026-11-21T00:00:00Z", "2026-11-28T00:00:00Z", 10, "USD"),
  ab("a3", "c3", "2026-11-01T00:00:00Z", "2026-11-08T00:00:00Z"),
  ab("a0", "c1", "2026-10-01T00:00:00Z", "2026-10-31T00:00:00Z", 0),
  ab("a4", "c4", "2026-12-01T00:00:00Z", "2026-12-08T00:00:00Z", 0),
  ab("a5", "c5", "2026-11-21T00:00:00Z", "2026-11-28T00:00:00Z", 0),
  ab("a6", "c5", "2026-11-28T00:00:00Z", "2026-12-05T00:00:00Z", 0),
];
assert.deepEqual(A.slice(0, 5).map((a) => statutAbonnement(a, t)), ["actif", "bientot", "expire", "expire", "avenir"]);
assert.equal(statutAbonnement(ab("h", "c", "2026-11-27T11:00:00Z", "2026-11-28T11:00:00Z"), t), "actif");
assert.equal(debutRenouvellement(A[1], t).toISOString(), "2026-11-28T00:00:00.000Z"); assert.equal(debutRenouvellement(A[2], t), t);
const P = [
  { subscriptionId: "a1", amount: 40, currency: "FC", date: "2026-11-25" },
  { subscriptionId: "a2", amount: 10, currency: "USD", date: "2026-11-21" },
  { subscriptionId: "a3", amount: 100, currency: "FC", date: "2026-10-30" },
  { ticketId: "X", amount: 0.1, currency: "USD", date: "2026-11-02" }, { ticketId: "Y", amount: 0.2, currency: "USD", date: "2026-11-02" },
];
assert.equal(resteDu(A[0], P), 60); assert.equal(resteDu(A[1], P), 0);
const r = calculerAbonnements({ clients: ["c1", "c2", "c3", "c4", "c5", "c6"].map((id) => ({ id, name: id })), abonnements: A, paiements: P, tickets: [{ status: "disponible" }, { status: "vendu" }] }, t);
assert.equal(r.actifs, 3); // c1, c2, c5
assert.deepEqual(r.bientot.map((x) => x.client.id), ["c2"]); // c5 a déjà renouvelé
assert.deepEqual(r.expires.map((x) => x.client.id), ["c3"]);
assert.deepEqual(r.fiches.map((x) => x.statut), ["actif", "bientot", "expire", "avenir", "actif", "aucun"]);
assert.deepEqual(r.impayes.map((x) => [x.abonnement.id, x.reste]), [["a1", 60]]);
assert.deepEqual(r.encaisseMois, { FC: 40, USD: 10.3 }); assert.deepEqual(r.aEncaisser, { FC: 60, USD: 0 });
assert.equal(r.ticketsDisponibles, 1);

const codes = genererCodes(200);
assert.equal(new Set(codes).size, 200); assert.ok(codes.every((c) => /^[A-HJ-NP-Z2-9]{8}$/.test(c)));
let n = 0; assert.deepEqual(genererCodes(1, ["AAAAAAAA"], (o) => o.fill(n++)), ["BBBBBBBB"]);
const csv = csvTickets([{ code: "ABC", planName: '=1+1 "x"', price: 5, currency: "USD", duration: 1, unit: "jours", status: "disponible" }]);
assert.ok(csv.startsWith("\uFEFF")); assert.ok(csv.includes('"\'=1+1 ""x""";"5";"USD";"1 jour"'));
assert.equal(lienWhatsApp("0990000000", "x"), ""); assert.ok(lienWhatsApp("+243 990-000-000", "a b").startsWith("https://wa.me/243990000000?text=a%20b"));
// Abonnés TV (Lecteur Pro)
const lp = (status, expiresAt, payments = []) => ({ status, expiresAt, payments });
assert.deepEqual([lp("suspended", null), lp("active", null), lp("active", "2026-11-27T11:00:00Z"), lp("active", "2026-11-29T12:00:00Z"), lp("active", "2026-12-20T00:00:00Z")].map((x) => statutLP(x, t)), ["suspendu", "actif", "expire", "bientot", "actif"]);
const s = calculerLP({
  abonnes: [lp("active", null, [{ amount: 60000, currency: "CDF", at: Date.parse("2026-11-03T10:00:00Z") }, { amount: 3000, currency: "CDF", at: Date.parse("2026-09-03T10:00:00Z") }]), lp("active", "2026-11-28T00:00:00Z"), lp("suspended", null)],
  commandes: [{ status: "pending" }, { status: "approved" }],
  licences: [{ status: "active", amount: 3000, currency: "CDF", createdAt: "2026-11-10T10:00:00Z" }, { status: "revoked", amount: 3000, currency: "CDF", createdAt: "2026-11-10T10:00:00Z" }],
}, t);
assert.deepEqual(s, { actifs: 2, bientot: 1, expires: 0, suspendus: 1, aValider: 1, encaisseMois: { FC: 63000 } });
console.log("abonnements : OK");
