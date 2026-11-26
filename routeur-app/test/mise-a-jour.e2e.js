// Test sur Windows : l'application accepte le téléchargement, choisit « Plus tard », puis installe en se fermant.
const { _electron: electron } = require("playwright-core");

(async () => {
  const appli = await electron.launch({ executablePath: process.argv[2] });
  await appli.evaluate(({ dialog }) => {
    global.messages = [];
    dialog.showMessageBox = async (...args) => {
      const o = args[args.length - 1];
      global.messages.push(o.message);
      return { response: o.buttons?.[0] === "Télécharger" ? 0 : 1 };
    };
  });
  let messages = [];
  for (let i = 0; i < 180 && !messages.some((m) => m.includes("est prête")); i++) {
    await new Promise((ok) => setTimeout(ok, 1000));
    messages = await appli.evaluate(() => global.messages);
  }
  console.log(messages.join("\n"));
  await appli.close();
  if (!messages.some((m) => m.includes("9.9.9 est prête"))) throw new Error("mise à jour non téléchargée");
  console.log("Téléchargement de la mise à jour : OK");
})().catch((e) => { console.error(e); process.exit(1); });
