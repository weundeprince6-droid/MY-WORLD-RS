// Test sur Windows : node connexion.e2e.js "<chemin de Mon Routeur.exe>"
const { _electron: electron } = require("playwright-core");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const demarrer = require("./faux-routeur");

const dossier = path.join(process.env.APPDATA, "Mon Routeur");
const secret = path.join(dossier, "connexion.bin");
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

const reglageInterface = path.join(dossier, "interface.txt");

async function ouvrir() {
  const appli = await electron.launch({ executablePath: process.argv[2] });
  // Remplace les boîtes de dialogue Windows : on répond par le premier bouton et on les compte.
  await appli.evaluate(({ dialog }) => {
    global.messages = [];
    dialog.showMessageBox = async (_f, o) => { global.messages.push(o.message); return { response: 0 }; };
  });
  // Fenêtres : le tableau de bord, la page d'origine (cachée) et, à la demande, l'écran de connexion.
  const trouver = async (convient) => {
    for (let i = 0; i < 80; i++) {
      const p = appli.windows().find((w) => convient(w.url()));
      if (p) return p;
      await attendre(500);
    }
    throw new Error("fenêtre absente ; ouvertes : " + appli.windows().map((w) => w.url()).join(" | "));
  };
  const tableau = await trouver((u) => u.includes("tableau.html"));
  const page = await trouver((u) => u.includes("8099/index.html"));
  return { appli, page, tableau, trouver, messages: () => appli.evaluate(() => global.messages) };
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
  fs.writeFileSync(reglageInterface, "http://127.0.0.1:8099/interface/");
  fs.rmSync(secret, { force: true });
  const { serveur, essais, operations } = await demarrer(8099);

  // 1. Interface chargée « en ligne », données publiques, puis connexion depuis l'écran de l'application.
  let a = await ouvrir();
  assert.ok(a.tableau.url().startsWith("http://127.0.0.1:8099/interface/"), a.tableau.url());
  await contient(a.tableau, "reseau", "4G");
  await contient(a.tableau, "batterie", "8 %");
  await contient(a.tableau, "operateur", "Orange");
  await contient(a.tableau, "versions", "en ligne");
  console.log("Interface en ligne et tableau de bord : OK");

  await a.tableau.click("#connexionRequise button");
  const ecran = await a.trouver((u) => u.endsWith("connexion.html"));
  await ecran.fill("#identifiant", "admin");
  await ecran.fill("#passe", "mauvais");
  await ecran.click("#valider");
  await contient(ecran, "message", "refusé");
  assert.ok(!fs.existsSync(secret), "mot de passe refusé enregistré");
  await ecran.fill("#passe", "secret-test");
  await ecran.click("#valider");
  await contient(a.tableau, "liste", "PC-essai");
  for (let i = 0; i < 40 && !fs.existsSync(secret); i++) await attendre(500);
  assert.deepStrictEqual(essais, ["admin|mauvais", "admin|secret-test"]);
  assert.ok(fs.existsSync(secret), "mot de passe non enregistré");
  assert.ok(!fs.readFileSync(secret).includes("secret-test"), "mot de passe en clair");
  console.log("Écran de connexion et enregistrement chiffré : OK");

  // Modifications : confirmées par l'application ; les opérations sensibles sont refusées.
  const redemarrage = await a.tableau.evaluate(() => window.routeur.appeler("SetDeviceReboot"));
  assert.ok(redemarrage.result, JSON.stringify(redemarrage));
  const remise = await a.tableau.evaluate(() => window.routeur.appeler("SetDeviceReset"));
  assert.ok(remise.error, JSON.stringify(remise));
  assert.deepStrictEqual(operations, ["SetDeviceReboot"]);
  assert.ok((await a.messages()).includes("Redémarrer le routeur ?"));
  await a.appli.close();
  console.log("Modifications contrôlées : OK");

  // 2. Réouverture : connexion et liste des appareils sans rien toucher.
  essais.length = 0;
  a = await ouvrir();
  await contient(a.tableau, "liste", "PC-essai");
  await attendre(10000);
  assert.deepStrictEqual(essais, ["admin|secret-test"]);
  assert.deepStrictEqual(await a.messages(), []);
  await a.appli.close();
  console.log("Connexion automatique : OK");

  // 3. Interface en ligne injoignable : la copie intégrée prend le relais.
  fs.writeFileSync(reglageInterface, "http://127.0.0.1:8098/interface/");
  a = await ouvrir();
  const copie = await a.trouver((u) => u.startsWith("file:") && u.includes("tableau.html"));
  await contient(copie, "reseau", "4G");
  await contient(copie, "versions", "hors ligne");
  await contient(copie, "liste", "PC-essai");
  await a.appli.close();
  console.log("Copie hors ligne : OK");

  fs.rmSync(reglageInterface, { force: true });
  serveur.close();
})().catch((e) => { console.error(e); process.exit(1); });
