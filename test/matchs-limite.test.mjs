import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare-matchs/worker.js";

// Simule la limite Cloudflare de 50 appels par demande, avec des sites qui redirigent en boucle.
function simuler() {
  let appels = 0;
  const compter = () => { if (++appels > 50) throw new Error("Too many subrequests."); };
  globalThis.caches = { default: { match: async () => { compter(); }, put: async () => { compter(); } } };
  globalThis.fetch = async (url, opts = {}) => {
    for (let saut = 0; saut < 20; saut++) {
      compter();
      if (String(url).includes("kooralive.la")) return new Response("<html></html>");
      if (opts.redirect === "manual") return new Response(null, { status: 302, headers: { Location: String(url) } });
    }
    throw new Error("redirections");
  };
  return () => appels;
}
const env = { LICENCES: { fetch: async () => { return Response.json({ active: true }); } } };
const demande = new Request("https://x/matches?day=today", { headers: { Authorization: "Bearer " + "a".repeat(30) } });

test("la liste des matchs reste disponible quand des sources redirigent", async () => {
  const appels = simuler();
  const r = await worker.fetch(demande, env);
  assert.equal(r.status, 200);
  assert.ok(appels() <= 49, "appels : " + appels());
});
