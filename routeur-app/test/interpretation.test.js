const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { forme } = require("../diagnostic");
const appels = require("../appels");

// Le fichier de l'interface est écrit pour le navigateur : on l'évalue comme tel.
const module_ = { exports: {} };
new Function("module", fs.readFileSync(path.join(__dirname, "../../public/routeur/interpretation.js"), "utf8"))(module_);
const { interpreter } = module_.exports;

const d = interpreter({
  GetSystemStatus: { NetworkType: 8, NetworkName: "Orange", SignalStrength: 4, ConnectionStatus: 2, TotalConnNum: 1, bat_cap: 8 },
  GetConnectionState: { ConnectionStatus: 2, ConnectionTime: 13954, DlBytes: 400000000, UlBytes: 80000000 },
  GetConnectedDeviceList: { ConnectedList: [{ DeviceName: "PC-essai", IPAddress: "192.168.1.2" }] },
  GetWlanSettings: { AP2G: { Ssid: "Airbox-5633" }, AP2G_guest: { Ssid: "WEB-SERVICES WIFI" } },
});
assert.deepStrictEqual([d.connecte, d.operateur, d.reseau, d.signal, d.batterie, d.appareils, d.duree, d.octets], [true, "Orange", "4G", 4, 8, 1, 13954, 480000000]);
assert.deepStrictEqual(d.liste, [{ nom: "PC-essai", adresse: "192.168.1.2" }]);
assert.deepStrictEqual(d.wifi, ["Airbox-5633", "WEB-SERVICES WIFI"]);

const vide = interpreter({});
assert.deepStrictEqual([vide.recu, vide.connecte, vide.batterie, vide.signal, vide.octets, vide.appareils, vide.liste], [false, null, null, null, null, null, null]);

const rapport = JSON.stringify(forme({ Ssid: "secret", WpaKey: "motdepasse", token: 123456, bat_cap: 8, liste: [{ DeviceName: "Nom", MacAddress: "aa:bb" }] }));
for (const interdit of ["secret", "motdepasse", "123456", "Nom\"", "aa:bb"]) assert.ok(!rapport.includes(`:"${interdit}`) && !rapport.includes(`:${interdit}`), interdit);
assert.ok(rapport.includes('"bat_cap":8'));
assert.ok(!JSON.stringify(forme({ "aa:bb:cc:dd:ee:ff": 1, "192.168.1.2": 2, "0612345678": 3 })).match(/aa:bb|192\.168|0612/));
for (const m of ["GetSystemStatus", "GetSMSContactList", "GetLoginState", "GetWlanSettings"]) assert.strictEqual(appels.regle(m, {}), "lecture", m);
for (const m of ["SetDeviceReboot", "SendSMS", "DeleteSMS", "Connect", "DisConnect", "SetWlanSettings", "SetPortMapping"]) assert.strictEqual(appels.regle(m, {}), "modification", m);
for (const m of ["Login", "Logout", "GetLoginPassword", "SetPassword", "ChangePassword", "SetDeviceReset", "SetDeviceRestore", "SetDeviceStartUpdate", "UnlockSim", "ChangePinCode", "SetDeviceBackup", "n'importe", ""]) assert.strictEqual(appels.regle(m, {}), "interdit", m);
for (const p of [null, [], "x", { t: "a".repeat(30000) }]) assert.strictEqual(appels.regle("SendSMS", p), "interdit");
console.log("Lecture des données et règles : OK");
