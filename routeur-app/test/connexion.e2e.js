// Test sur Windows : node connexion.e2e.js "<chemin de Mon Routeur.exe>"
const { _electron: electron } = require("playwright-core");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const demarrer = require("./faux-routeur");

const dossier = path.join(process.env.APPDATA, "Mon Routeur");
const secret = path.join(dossier, "connexion.bin");
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function ouvrir() {
  const appli = await electron.launch({ executablePath: process.argv[2] });
  // Remplace les boîtes de dialogue Windows : on répond « Oui » et on les compte.
  await appli.evaluate(({ dialog }) => {
    global.messages = [];
    dialog.showMessageBox = async (_f, o) => { global.messages.push(o.message); return { response: 0 }; };
  });
  // Deux fenêtres : le tableau de bord et la page d'origine (cachée).
  const trouver = async (motif) => {
    for (let i = 0; i < 60; i++) {
      const p = appli.windows().find((w) => w.url().includes(motif));
      if (p) return p;
      await attendre(500);
    }
    throw new Error("fenêtre absente : " + motif);
  };
  const tableau = await trouver("tableau.html");
  const page = await trouver("127.0.0.1:8099");
  return { appli, page, tableau, messages: () => appli.evaluate(() => global.messages) };
}

// Le tableau de bord interdit l'évaluation de texte : on relit l'élément jusqu'à ce qu'il convienne.
async function contient(tableau, id, attendu) {
  for (let i = 0; i < 60; i++) {
    if ((await tableau.textContent("#" + id)).includes(attendu)) return;
    await attendre(500);
  }
  throw new Error(`« ${attendu} » absent de l'élément ${id}`);
}

(async () => {
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, "routeur.txt"), "http://127.0.0.1:8099/index.html");
  fs.rmSync(secret, { force: true });
  const { serveur, essais } = await demarrer(8099);

  // 1. Le tableau de bord lit les données publiques, puis première connexion à la main.
  let a = await ouvrir();
  await contient(a.tableau, "reseau", "4G");
  await contient(a.tableau, "batterie", "8 %");
  await contient(a.tableau, "operateur", "Orange");
  console.log("Tableau de bord : OK");
  await a.tableau.click('[data-action="connexion"]');
  await a.page.waitForSelector("#modale", { state: "visible" });
  await a.page.fill("#u", "admin");
  await a.page.fill("#m", "secret-test");
  await a.page.click("#ok");
  await contient(a.tableau, "liste", "PC-essai");
  await attendre(11000);
  assert.deepStrictEqual(essais, ["admin|secret-test"]);
  assert.ok(fs.existsSync(secret), "mot de passe non enregistré");
  assert.ok(!fs.readFileSync(secret).includes("secret-test"), "mot de passe en clair");
  await a.appli.close();
  console.log("Enregistrement chiffré : OK");

  // 2. Réouverture : connexion et liste des appareils sans rien toucher.
  essais.length = 0;
  a = await ouvrir();
  await contient(a.tableau, "liste", "PC-essai");
  await attendre(10000);
  assert.deepStrictEqual(essais, ["admin|secret-test"]);
  assert.deepStrictEqual(await a.messages(), []);
  await a.appli.close();
  console.log("Connexion automatique : OK");
  serveur.close();
})().catch((e) => { console.error(e); process.exit(1); });
