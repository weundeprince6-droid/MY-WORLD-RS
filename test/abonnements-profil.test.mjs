import assert from "node:assert/strict";
import { profilClientInternet } from "../public/abonnements-ui.js";

const t = new Date("2026-11-27T12:00:00.000Z");
const clients = [{ id: "c1", name: "Awa", phone: "+243 990 000 000", createdAt: "2026-09-01T08:00:00.000Z" }, { id: "c2", name: "Neuf" }];
const abonnements = [
  { id: "a0", clientId: "c1", start: "2026-10-01T00:00:00Z", end: "2026-10-31T00:00:00Z", price: 50, currency: "FC", planName: "Mois" },
  { id: "a1", clientId: "c1", start: "2026-11-25T00:00:00Z", end: "2026-12-25T00:00:00Z", price: 100, currency: "FC", planName: "Mois" },
  { id: "a2", clientId: "c1", start: "2026-11-20T00:00:00Z", end: "2026-11-28T00:00:00Z", price: 10, currency: "USD", planName: "Semaine" },
  { id: "x", clientId: "autre", start: "2026-11-01T00:00:00Z", end: "2026-12-01T00:00:00Z", price: 999, currency: "FC", planName: "Autre" },
];
const paiements = [
  { id: "p1", subscriptionId: "a1", amount: 40, currency: "FC", date: "2026-11-25", createdAt: "b" },
  { id: "p0", subscriptionId: "a0", amount: 50, currency: "FC", date: "2026-10-01", createdAt: "a" },
  { id: "p2", subscriptionId: "a2", amount: 4, currency: "USD", date: "2026-11-20", createdAt: "c" },
  { id: "px", subscriptionId: "x", amount: 999, currency: "FC", date: "2026-11-01", createdAt: "d" },
  { id: "pt", ticketId: "T", amount: 1, currency: "FC", date: "2026-11-02", createdAt: "e" },
];
assert.equal(profilClientInternet("zzz", { clients }), null);
const p = profilClientInternet("c1", { clients, abonnements, paiements }, t);
assert.equal(p.nombre, 3);
assert.equal(p.dernier.id, "a1");
assert.deepEqual(p.lignes.map((l) => [l.abonnement.id, l.statut, l.reste]), [["a1", "actif", 60], ["a2", "bientot", 6], ["a0", "expire", 0]]);
assert.deepEqual(p.paye, { FC: 90, USD: 4 });
assert.deepEqual(p.du, { FC: 60, USD: 6 });
assert.deepEqual(p.encaissements.map((x) => x.id), ["p1", "p2", "p0"]);
assert.equal(p.statut, "actif");
assert.equal(p.depuis, "2026-09-01T08:00:00.000Z");
const n = profilClientInternet("c2", { clients, abonnements, paiements }, t);
assert.deepEqual([n.statut, n.nombre, n.dernier, n.depuis], ["aucun", 0, null, ""]);
assert.deepEqual(n.paye, { FC: 0, USD: 0 });
console.log("abonnements-profil : OK");
