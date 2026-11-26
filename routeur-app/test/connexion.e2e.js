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
  const page = await appli.firstWindow();
  return { appli, page, messages: () => appli.evaluate(() => global.messages) };
}

(async () => {
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, "routeur.txt"), "http://127.0.0.1:8099/index.html");
  fs.rmSync(secret, { force: true });
  const { serveur, essais } = await demarrer(8099);

  // 1. Première connexion : saisie à la main, puis enregistrement.
  let a = await ouvrir();
  await a.page.fill("#u", "admin");
  await a.page.fill("#m", "secret-test");
  await a.page.click("#ok");
  await attendre(11000);
  assert.deepStrictEqual(essais, ["admin|secret-test"]);
  assert.ok(fs.existsSync(secret), "mot de passe non enregistré");
  assert.ok(!fs.readFileSync(secret).includes("secret-test"), "mot de passe en clair");
  await a.appli.close();
  console.log("Enregistrement chiffré : OK");

  // 2. Réouverture : connexion sans rien saisir.
  essais.length = 0;
  a = await ouvrir();
  await a.page.waitForSelector("#modale", { state: "hidden", timeout: 20000 });
  await attendre(10000);
  assert.ok(essais.length >= 1 && essais.every((e) => e === "admin|secret-test"), JSON.stringify(essais));
  assert.deepStrictEqual(await a.messages(), []);
  await a.appli.close();
  console.log("Connexion automatique : OK");
  serveur.close();
})().catch((e) => { console.error(e); process.exit(1); });
