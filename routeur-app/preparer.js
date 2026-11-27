// Copie l'interface publiée (public/routeur) dans l'application : elle sert quand le PC est hors ligne.
const fs = require("fs");
const path = require("path");
const source = path.join(__dirname, "..", "public", "routeur");
const cible = path.join(__dirname, "interface");
fs.mkdirSync(cible, { recursive: true });
for (const f of fs.readdirSync(source)) fs.copyFileSync(path.join(source, f), path.join(cible, f));
