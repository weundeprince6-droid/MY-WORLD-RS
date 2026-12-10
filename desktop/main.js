// Lecteur Pro — application de bureau Windows (Electron 22, compatible Windows 7 / 8 / 8.1 / 10 / 11).
//  • Accès DIRECT aux dossiers de l'ordinateur : ils sont mémorisés d'une ouverture à l'autre, sans confirmation.
//  • Les directs YouTube (sport, franceinfo, RDC…) sont retrouvés ici, sans connexion Google.
//  • Téléchargement de vidéos YouTube en MP4 ou MP3 (usage personnel), avec yt-dlp et ffmpeg installés au premier usage.
const { app, BrowserWindow, session, shell, Menu, ipcMain, dialog, protocol, webFrameMain } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const TL = require('./telechargement.js');
const { planConversion, argsConversion, argsFinalisation } = require('./conversion.js');

const ORIGINE = 'https://weundeprince6-droid.github.io';
const URL_EN_LIGNE = ORIGINE + '/MY-WORLD-RS/television.html';
const COPIE_LOCALE = path.join(__dirname, 'television.html'); // utilisée si l'ordinateur est hors ligne

// Schéma interne qui sert les fichiers audio/vidéo/photo de l'ordinateur au lecteur (avec lecture par morceaux)
protocol.registerSchemesAsPrivileged([{ scheme: 'lecteurfile', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true } }]);

// Les vidéos et radios démarrent sans exiger un clic préalable
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (!app.requestSingleInstanceLock()) app.quit();

let fenetre = null;
let UA = '';

const estNotrePage = (url) => {
  try { const u = new URL(url); return u.origin === ORIGINE || u.protocol === 'file:'; } catch (e) { return false; }
};

// ---------- Dossiers autorisés (choisis par l'utilisateur), mémorisés dans le profil de l'application ----------
let racines = [];
const fichierRacines = () => path.join(app.getPath('userData'), 'dossiers.json');
function chargerRacines() { try { racines = JSON.parse(fs.readFileSync(fichierRacines(), 'utf8')).filter((x) => typeof x === 'string'); } catch (e) { racines = []; } }
function autoriser(p) {
  const r = path.resolve(p);
  if (!racines.some((x) => x.toLowerCase() === r.toLowerCase())) {
    racines.push(r);
    try { fs.writeFileSync(fichierRacines(), JSON.stringify(racines)); } catch (e) {}
  }
}
function estAutorise(p) {
  if (!p || typeof p !== 'string') return false;
  const r = path.resolve(p).toLowerCase();
  if (r.startsWith(path.join(app.getPath('userData'), 'conversions').toLowerCase() + path.sep)) return true; // fichiers convertis par le lecteur
  return racines.some((x) => { const y = x.toLowerCase(); return r === y || r.startsWith(y.endsWith(path.sep) ? y : y + path.sep); });
}

const MIMES = {
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', ogv: 'video/ogg', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', srt: 'text/plain; charset=utf-8', vtt: 'text/vtt; charset=utf-8'
};
const mimeDe = (p) => MIMES[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream';
const cheminDepuisUrl = (u) => {
  const seg = new URL(u).pathname.split('/')[1] || '';
  return Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
};

function servirFichier(req, cb) {
  try {
    const p = cheminDepuisUrl(req.url);
    if (!estAutorise(p)) return cb({ statusCode: 403 });
    const taille = fs.statSync(p).size;
    const entetes = { 'Content-Type': mimeDe(p), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (taille === 0) return cb({ statusCode: 200, headers: { ...entetes, 'Content-Length': '0' }, data: Buffer.alloc(0) });
    let debut = 0, fin = taille - 1, statut = 200;
    const plage = req.headers && (req.headers.Range || req.headers.range);
    const m = plage && /bytes=(\d*)-(\d*)/.exec(plage);
    if (m) {
      if (m[1] !== '') { debut = parseInt(m[1], 10); if (m[2] !== '') fin = Math.min(parseInt(m[2], 10), taille - 1); }
      else if (m[2] !== '') { debut = Math.max(0, taille - parseInt(m[2], 10)); }
      statut = 206; entetes['Content-Range'] = 'bytes ' + debut + '-' + fin + '/' + taille;
    }
    if (debut > fin || debut >= taille) return cb({ statusCode: 416, headers: { 'Content-Range': 'bytes */' + taille } });
    entetes['Content-Length'] = String(fin - debut + 1);
    cb({ statusCode: statut, headers: entetes, data: fs.createReadStream(p, { start: debut, end: fin }) });
  } catch (e) { cb({ statusCode: 404 }); }
}

// ---------- Pont entre la page du lecteur et l'ordinateur ----------
function configurerPont() {
  const sur = (e) => e.sender && estNotrePage(e.sender.getURL());
  ipcMain.handle('nat:pick-dir', async (e) => {
    if (!sur(e)) return null;
    const r = await dialog.showOpenDialog(fenetre, { title: 'Choisir un dossier', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    autoriser(r.filePaths[0]); return r.filePaths[0];
  });
  ipcMain.handle('nat:pick-files', async (e) => {
    if (!sur(e)) return [];
    const r = await dialog.showOpenDialog(fenetre, { title: 'Choisir des fichiers', properties: ['openFile', 'multiSelections'] });
    if (r.canceled) return [];
    r.filePaths.forEach(autoriser); return r.filePaths;
  });
  // Fichier ou dossier glissé dans la fenêtre : l'utilisateur vient de le désigner lui-même
  ipcMain.handle('nat:adopt', async (e, p) => {
    if (!sur(e) || typeof p !== 'string') return null;
    try { const st = fs.statSync(p); autoriser(p); return { isDir: st.isDirectory(), size: st.size, mtimeMs: st.mtimeMs }; } catch (err) { return null; }
  });
  // Mémoire partagée entre la version en ligne et la copie hors ligne : ce sont deux « origines » web, donc deux stockages séparés.
  // Sans cela, hors connexion, la copie intégrée ne verrait ni la bibliothèque, ni les dossiers, ni les réglages, ni l'abonnement.
  const fichierStock = () => path.join(app.getPath('userData'), 'stockage-partage.json');
  let stock = { ls: {}, idb: {} }, stockTimer = null;
  try { const j = JSON.parse(fs.readFileSync(fichierStock(), 'utf8')); if (j && typeof j === 'object') stock = { ls: j.ls || {}, idb: j.idb || {} }; } catch (e) {}
  const ecrireStock = () => {
    clearTimeout(stockTimer);
    stockTimer = setTimeout(() => { try { const f = fichierStock(); fs.writeFileSync(f + '.tmp', JSON.stringify(stock)); fs.renameSync(f + '.tmp', f); } catch (e) {} }, 300);
  };
  app.on('before-quit', () => { try { const f = fichierStock(); fs.writeFileSync(f + '.tmp', JSON.stringify(stock)); fs.renameSync(f + '.tmp', f); } catch (e) {} });
  ipcMain.on('nat:kv-tout', (e) => { e.returnValue = stock; });
  ipcMain.on('nat:kv-ls', (e, k, v) => { if (typeof k !== 'string') return; if (v == null) delete stock.ls[k]; else stock.ls[k] = String(v); ecrireStock(); });
  ipcMain.on('nat:kv-idb', (e, k, v) => { if (typeof k !== 'string') return; if (v === undefined) delete stock.idb[k]; else stock.idb[k] = v; ecrireStock(); });
  ipcMain.handle('nat:stat', async (e, p) => {
    if (!sur(e) || !estAutorise(p)) return null;
    try { const st = fs.statSync(p); return { isDir: st.isDirectory(), size: st.size, mtimeMs: st.mtimeMs }; } catch (err) { return null; }
  });
  ipcMain.handle('nat:list', async (e, dir) => {
    if (!sur(e) || !estAutorise(dir)) return [];
    const out = [];
    let noms; try { noms = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (err) { return []; }
    for (let i = 0; i < noms.length; i += 64) {
      await Promise.all(noms.slice(i, i + 64).map(async (d) => {
        try { const st = await fs.promises.stat(path.join(dir, d.name)); out.push({ name: d.name, isDir: st.isDirectory(), size: st.size, mtimeMs: st.mtimeMs }); } catch (err) {}
      }));
    }
    return out;
  });
  ipcMain.handle('nat:read', async (e, p, debut, fin) => {
    if (!sur(e) || !estAutorise(p)) return null;
    const n = Math.max(0, Math.min(fin - debut, 256 * 1024 * 1024));
    const fh = await fs.promises.open(p, 'r');
    try { const buf = Buffer.alloc(n); const { bytesRead } = await fh.read(buf, 0, n, debut); return buf.subarray(0, bytesRead); } finally { await fh.close(); }
  });
  // Direct YouTube d'une chaîne : recherche dans la liste « En direct » de YouTube, sans clé ni connexion Google
  ipcMain.handle('nat:yt-live', async (e, o) => {
    if (!sur(e) || !o || typeof o.q !== 'string') return null;
    try { return await ytDirect(o); } catch (err) { return null; }
  });

  // Téléchargement de vidéos YouTube (voir plus haut)
  ipcMain.handle('nat:dl-info', async (e) => (sur(e) ? { dossier: dossierDl(), outilsPrets: outilsPrets(), occupe: jobs.size, indisponible: choixDl().mode === 'indisponible' ? choixDl().message : '' } : null));
  ipcMain.handle('nat:dl-dossier', async (e) => {
    if (!sur(e)) return null;
    const r = await dialog.showOpenDialog(fenetre, { title: 'Dossier des téléchargements', defaultPath: dossierDl(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    autoriser(r.filePaths[0]); memoriserDossierDl(r.filePaths[0]); return r.filePaths[0];
  });
  ipcMain.handle('nat:dl-start', async (e, o) => {
    if (!sur(e) || !o) return { erreur: 'refusé' };
    const id = TL.idVideo(o.id);
    if (!id || !TL.FORMATS.includes(o.format)) return { erreur: 'Lien ou format invalide.' };
    if (jobs.size >= 2) return { erreur: 'Deux téléchargements sont déjà en cours : attendez la fin de l’un d’eux.' };
    const job = ++compteurJobs; jobs.set(job, { enfant: null, annule: false });
    const envoyer = (m) => { try { if (!e.sender.isDestroyed()) e.sender.send('nat:dl-event', { job, ...m }); } catch (err) {} };
    telecharger(job, id, o.format, envoyer);
    return { job };
  });
  ipcMain.handle('nat:dl-playlist', async (e, lien) => {
    if (!sur(e)) return { erreur: 'refusé' };
    const lid = TL.idPlaylist(lien); if (!lid) return { erreur: 'Ce lien n’est pas une playlist YouTube.' };
    if (choixDl().mode === 'indisponible') return { erreur: choixDl().message };
    try { await preparerOutils(() => {}); await majYtdlpSiVieux(false); } catch (err) { return { erreur: 'Installation des outils impossible : ' + (err && err.message ? err.message : 'erreur inconnue') + '. Vérifiez votre connexion Internet.' }; }
    return listerPlaylist(lid);
  });
  // Connexion Spotify : la fenêtre du lecteur n'a pas le droit d'aller sur un autre site ; on ouvre donc la page d'autorisation Spotify dans une fenêtre à part,
  // on intercepte le retour (adresse de redirection enregistrée chez Spotify) et on remet le code au lecteur, qui finit la connexion.
  ipcMain.handle('nat:spotify-auth', async (e, url) => {
    if (!sur(e) || typeof url !== 'string') return { erreur: 'refusé' };
    let u; try { u = new URL(url); } catch (err) { return { erreur: 'Adresse invalide.' }; }
    const retour = u.searchParams.get('redirect_uri') || '';
    if (u.origin !== 'https://accounts.spotify.com' || u.pathname !== '/authorize' || !/^https:\/\/[\w.-]+\.github\.io\//.test(retour)) return { erreur: 'Adresse de connexion refusée.' };
    return new Promise((resolve) => {
      let fini = false;
      const fin = (r) => { if (fini) return; fini = true; resolve(r); try { if (!w.isDestroyed()) w.close(); } catch (err) {} };
      const w = new BrowserWindow({ width: 500, height: 740, parent: fenetre, modal: true, autoHideMenuBar: true, title: 'Connexion à Spotify', backgroundColor: '#121212',
        webPreferences: { partition: 'persist:spotify', nodeIntegration: false, contextIsolation: true, sandbox: true } });
      w.setMenu(null); w.webContents.setUserAgent(UA);
      const surRetour = (ev, dest) => {
        if (!String(dest).startsWith(retour)) return;
        ev.preventDefault();
        let p; try { p = new URL(dest).searchParams; } catch (err) { return fin({ erreur: 'Réponse Spotify illisible.' }); }
        fin({ code: p.get('code') || '', state: p.get('state') || '', error: p.get('error') || '', description: p.get('error_description') || '' });
      };
      w.webContents.on('will-redirect', surRetour); w.webContents.on('will-navigate', surRetour);
      w.webContents.setWindowOpenHandler(({ url: x }) => { if (/^https:\/\/(accounts\.spotify\.com|accounts\.google\.com|www\.facebook\.com|appleid\.apple\.com)\//i.test(x)) w.loadURL(x); return { action: 'deny' }; });
      w.webContents.on('did-fail-load', (ev, code, desc, dest, principal) => { if (principal && code !== -3 && !String(dest).startsWith(retour)) fin({ erreur: 'Impossible de joindre Spotify (' + desc + '). Vérifiez votre connexion Internet.' }); });
      w.on('closed', () => fin({ erreur: 'Connexion annulée.' }));
      w.loadURL(url);
    });
  });
  ipcMain.handle('nat:dl-cancel', async (e, job) => { if (sur(e)) arreter(job); });
  // Lecture de tous les formats (comme VLC) : conversion par ffmpeg, mise en cache pour les lectures suivantes
  ipcMain.handle('nat:conv-info', async (e) => (sur(e) ? { pret: ffmpegPret(), indisponible: choixDl().ffmpegZip ? '' : 'Ce système ne permet pas la conversion automatique.' } : null));
  ipcMain.handle('nat:conv-lancer', async (e, o) => {
    if (!sur(e) || !o || typeof o.chemin !== 'string' || !estAutorise(o.chemin) || !fs.existsSync(o.chemin)) return { erreur: 'refusé' };
    const envoyer = (m) => { try { if (!e.sender.isDestroyed()) e.sender.send('nat:conv-event', { cle: o.chemin, ...m }); } catch (err) {} };
    convertirPourLecture(o.chemin, o.type === 'audio' ? 'audio' : 'video', !!o.force, envoyer);
    return { ok: true };
  });
  ipcMain.handle('nat:conv-installer', async (e) => {
    if (!sur(e)) return { erreur: 'refusé' };
    const envoyer = (m) => { try { if (!e.sender.isDestroyed()) e.sender.send('nat:conv-event', { cle: '__outils', ...m }); } catch (err) {} };
    try { await preparerFfmpegSeul(envoyer); envoyer({ etat: 'outils-fin' }); return { ok: true }; }
    catch (err) { const m = String((err && err.message) || err); envoyer({ etat: registreFf.annule ? 'annule' : 'erreur', texte: m }); return { erreur: m }; }
  });
  ipcMain.handle('nat:conv-annuler', async (e, chemin) => { if (!sur(e)) return; if (chemin === '__outils') arreterInstallFf(); else arreterConversion(chemin); });
  // Mise à jour : numéro de version installée (écrit à la fabrication) et installation automatique de la dernière version publiée
  ipcMain.handle('nat:maj-info', async (e) => {
    if (!sur(e)) return null;
    let numero = 0; try { numero = parseInt(JSON.parse(fs.readFileSync(path.join(__dirname, 'build.json'), 'utf8')).numero, 10) || 0; } catch (err) {}
    return { numero, arch: process.arch === 'x64' ? 'x64' : 'ia32' };
  });
  ipcMain.handle('nat:maj-installer', async (e, url) => {
    if (!sur(e)) return { erreur: 'refusé' };
    const arch = process.arch === 'x64' ? 'x64' : 'ia32';
    const attendu = new RegExp('^https://github\\.com/weundeprince6-droid/MY-WORLD-RS/releases/download/lecteur-pro-v\\d+/Lecteur-Pro-Installation-' + arch + '\\.exe$');
    if (typeof url !== 'string' || !attendu.test(url)) return { erreur: 'Adresse de mise à jour refusée.' };
    const emettre = (m) => { try { e.sender.send('nat:maj-event', m); } catch (err) {} };
    let etape = 'préparation';
    try {
      const dossier = path.join(os.tmpdir(), 'lecteur-pro-maj'); fs.mkdirSync(dossier, { recursive: true });
      const exe = path.join(dossier, 'Lecteur-Pro-Installation-' + arch + '.exe'), part = exe + '.part';
      supprimerSilencieux(part); supprimerSilencieux(exe);
      etape = 'téléchargement';
      let dernier = 0;
      await telechargerFichier(url, part, (recu, total) => { if (Date.now() - dernier > 250) { dernier = Date.now(); emettre({ etat: 'telechargement', recu, total }); } });
      const taille = fs.statSync(part).size;
      if (taille < 1e6) throw new Error('fichier incomplet (' + taille + ' octets)');
      const tete = Buffer.alloc(2); const fd = fs.openSync(part, 'r'); fs.readSync(fd, tete, 0, 2, 0); fs.closeSync(fd);
      if (tete.toString('latin1') !== 'MZ') throw new Error('le fichier téléchargé n’est pas un installateur Windows');
      fs.renameSync(part, exe);
      etape = 'lancement de l’installateur';
      emettre({ etat: 'installation' });
      // L'installateur ne doit démarrer qu'une fois le lecteur complètement fermé (sinon il refuse : « Lecteur Pro est en cours d'exécution »).
      // Une commande indépendante attend ~4 s puis le lance avec « start » (gère aussi la demande d'autorisation de Windows).
      if (process.platform === 'win32') {
        const relance = spawn('cmd.exe', ['/d', '/s', '/c', 'ping -n 5 127.0.0.1 >nul & start "" "' + exe + '"'], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
        relance.on('error', () => {}); relance.unref();
      } else { const r = await shell.openPath(exe); if (r) throw new Error(r); }
      setTimeout(() => app.quit(), 800);
      return { ok: true };
    } catch (err) {
      return { erreur: ('Échec (' + etape + ') : ' + String((err && err.message) || err)).slice(0, 220), dossier: path.join(os.tmpdir(), 'lecteur-pro-maj') };
    }
  });
  ipcMain.handle('nat:dl-show', async (e, p) => { if (sur(e) && estAutorise(p) && fs.existsSync(p)) shell.showItemInFolder(p); });
}

// ---------- Téléchargement de vidéos YouTube (usage personnel) ----------
// L'installateur reste léger : yt-dlp et ffmpeg sont téléchargés (et vérifiés) au premier usage, dans le profil de l'application.
const SORTIE_DEPOT = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
const SORTIE_FFMPEG = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/';
const dossierOutils = () => path.join(app.getPath('userData'), 'outils');
const choixDl = () => TL.choixOutils(process.arch, os.release());
const dossierPython = () => path.join(dossierOutils(), 'python');
// yt-dlp.exe (Windows 10/11) ou yt-dlp.pyz lancé par un Python intégré (Windows 8.1)
const cheminYtdlp = () => path.join(dossierOutils(), choixDl().mode === 'python' ? 'yt-dlp.pyz' : 'yt-dlp.exe');
const cheminPython = () => path.join(dossierPython(), 'python.exe');
const cheminFfmpeg = () => path.join(dossierOutils(), 'ffmpeg.exe');
const outilsPrets = () => fs.existsSync(cheminYtdlp()) && fs.existsSync(cheminFfmpeg()) && (choixDl().mode !== 'python' || fs.existsSync(cheminPython()));
const fichierReglagesDl = () => path.join(app.getPath('userData'), 'telechargements.json');
function dossierDl() {
  try { const d = JSON.parse(fs.readFileSync(fichierReglagesDl(), 'utf8')).dossier; if (typeof d === 'string' && d) return d; } catch (e) {}
  return path.join(app.getPath('downloads'), 'Lecteur Pro');
}
function memoriserDossierDl(d) { try { fs.writeFileSync(fichierReglagesDl(), JSON.stringify({ dossier: d })); } catch (e) {} }

// Téléchargement REPRENABLE : si une partie du fichier est déjà sur le disque (téléchargement interrompu), seul le reste est demandé
function telechargerFichier(url, dest, surProgres, redirections = 6, registre, reprise = false) {
  return new Promise((resolve, reject) => {
    let deja = 0;
    if (reprise) { try { deja = fs.statSync(dest).size; } catch (e) { deja = 0; } }
    const entetes = { 'User-Agent': 'LecteurPro' };
    if (deja > 0) entetes.Range = 'bytes=' + deja + '-';
    const req = https.get(url, { headers: entetes }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirections > 0) {
        res.resume(); return resolve(telechargerFichier(new URL(res.headers.location, url).toString(), dest, surProgres, redirections - 1, registre, reprise));
      }
      if (res.statusCode === 416 && deja > 0) { res.resume(); return resolve(); } // le fichier était déjà complet
      if (res.statusCode !== 200 && res.statusCode !== 206) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const suite = res.statusCode === 206 && deja > 0; // le serveur accepte la reprise
      const base = suite ? deja : 0;
      const total = (parseInt(res.headers['content-length'], 10) || 0) + base; let recu = base;
      if (surProgres) surProgres(recu, total);
      res.on('data', (c) => { recu += c.length; if (surProgres) surProgres(recu, total); });
      pipeline(res, fs.createWriteStream(dest, { flags: suite ? 'a' : 'w' })).then(resolve, reject);
    });
    if (registre) registre.req = req;
    req.on('error', reject); req.setTimeout(30000, () => req.destroy(new Error('délai dépassé')));
  });
}
const supprimerSilencieux = (p) => { try { fs.unlinkSync(p); } catch (e) {} };

// Télécharge yt-dlp (première installation ou mise à jour) ; l'ancien fichier n'est remplacé qu'une fois le nouveau vérifié
async function installerYtdlp(surProgres) {
  const nom = choixDl().ytdlp, tmp = cheminYtdlp() + '.tmp';
  fs.mkdirSync(dossierOutils(), { recursive: true });
  try {
    const sommes = TL.lireSommes(await httpGet(SORTIE_DEPOT + 'SHA2-256SUMS'));
    await telechargerFichier(SORTIE_DEPOT + nom, tmp, surProgres);
    await TL.verifierFichier(tmp, sommes, nom);
    fs.renameSync(tmp, cheminYtdlp());
  } finally { supprimerSilencieux(tmp); }
}
// Windows 8.1 : petit Python intégré (python.org), configuré pour trouver yt-dlp.pyz placé à côté de son dossier
async function installerPython(surProgres) {
  const { zip: nom, md5 } = choixDl().python, tmp = path.join(dossierOutils(), nom + '.tmp'), dest = dossierPython();
  fs.mkdirSync(dossierOutils(), { recursive: true });
  try {
    await telechargerFichier('https://www.python.org/ftp/python/3.12.10/' + nom, tmp, surProgres);
    await TL.verifierMd5(tmp, md5);
    fs.rmSync(dest, { recursive: true, force: true });
    await TL.extraireToutDuZip(tmp, dest);
    const pth = fs.readdirSync(dest).find((f) => /^python\d+\._pth$/i.test(f));
    if (!pth || !fs.existsSync(cheminPython())) throw new Error('Python intégré incomplet');
    fs.appendFileSync(path.join(dest, pth), '\r\n..\\yt-dlp.pyz\r\n');
  } catch (err) { fs.rmSync(dest, { recursive: true, force: true }); throw err; } finally { supprimerSilencieux(tmp); }
}
async function installerFfmpeg(surProgres, surExtraction, surVerification, registre) {
  const nom = choixDl().ffmpegZip, zip = path.join(dossierOutils(), nom + '.part');
  fs.mkdirSync(dossierOutils(), { recursive: true });
  let termine = false;
  try {
    // un téléchargement interrompu depuis plus de 7 jours est abandonné ; sinon on le reprend là où il s'était arrêté (aucune donnée gaspillée)
    try { if (Date.now() - fs.statSync(zip).mtimeMs > 7 * 864e5) supprimerSilencieux(zip); } catch (e) {}
    const sommes = TL.lireSommes(await httpGet(SORTIE_FFMPEG + 'checksums.sha256'));
    await telechargerFichier(SORTIE_FFMPEG + nom, zip, surProgres, 6, registre, true);
    if (surVerification) surVerification();
    try { await TL.verifierFichier(zip, sommes, nom); } catch (err) { supprimerSilencieux(zip); throw err; } // fichier corrompu : on repart de zéro
    surExtraction();
    for (const exe of ['ffprobe', 'ffmpeg']) { // ffmpeg en dernier : sa présence signale que tout est prêt
      const dest = path.join(dossierOutils(), exe + '.exe');
      await TL.extraireDuZip(zip, new RegExp('/bin/' + exe + '\\.exe$'), dest + '.tmp');
      fs.renameSync(dest + '.tmp', dest);
    }
    termine = true;
  } finally {
    if (termine) supprimerSilencieux(zip); // le zip n'est gardé que s'il reste à reprendre
    supprimerSilencieux(path.join(dossierOutils(), 'ffmpeg.exe.tmp')); supprimerSilencieux(path.join(dossierOutils(), 'ffprobe.exe.tmp'));
  }
}
let installation = null;
function preparerOutils(emettre) {
  if (outilsPrets()) return Promise.resolve();
  if (!installation) {
    installation = (async () => {
      emettre({ type: 'outils', pct: 0 });
      if (!fs.existsSync(cheminYtdlp())) await installerYtdlp((r, t) => t && emettre({ type: 'outils', pct: Math.round(r / t * 8) }));
      if (choixDl().mode === 'python' && !fs.existsSync(cheminPython())) await installerPython();
      if (!fs.existsSync(cheminFfmpeg())) await installerFfmpeg((r, t) => t && emettre({ type: 'outils', pct: 8 + Math.round(r / t * 86) }), () => emettre({ type: 'outils', pct: 95 }));
    })().finally(() => { installation = null; });
  }
  return installation;
}
let ytdlpMisAJour = false;
async function majYtdlpSiVieux(force) {
  if (ytdlpMisAJour) return;
  try {
    if (!force && Date.now() - fs.statSync(cheminYtdlp()).mtimeMs < 7 * 864e5) return;
    ytdlpMisAJour = true; await installerYtdlp();
  } catch (e) { /* on garde la version présente */ }
}

// ---------- Conversion pour la lecture (formats que le navigateur ne lit pas : AVI, WMV, FLV, MPG, HEVC, AC3, DTS…) ----------
const cheminFfprobe = () => path.join(dossierOutils(), 'ffprobe.exe');
const ffmpegPret = () => fs.existsSync(cheminFfmpeg()) && fs.existsSync(cheminFfprobe());
const dossierConv = () => path.join(app.getPath('userData'), 'conversions');
let installationFf = null;
const registreFf = { req: null, annule: false };
const messageReseau = (err) => {
  const t = String((err && (err.code || err.message)) || err);
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|délai dépassé|socket hang up|aborted/i.test(t)) return 'connexion internet impossible ou interrompue (' + t + ')';
  if (/HTTP 4|HTTP 5/.test(t)) return 'le serveur de téléchargement a répondu ' + t;
  if (/ENOSPC/.test(t)) return 'espace disque insuffisant';
  return t;
};
function arreterInstallFf() { registreFf.annule = true; try { if (registreFf.req) registreFf.req.destroy(new Error('annulé')); } catch (e) {} }
function preparerFfmpegSeul(emettre) {
  if (ffmpegPret()) return Promise.resolve();
  if (!choixDl().ffmpegZip) return Promise.reject(new Error('Conversion automatique indisponible sur ce système.'));
  if (!installationFf) {
    registreFf.annule = false; registreFf.req = null;
    installationFf = (async () => {
      emettre({ etat: 'outils', phase: 'telechargement', pct: 0, recu: 0, total: 0 });
      try {
        await installerFfmpeg(
          (r, t) => emettre({ etat: 'outils', phase: 'telechargement', pct: t ? Math.round(r / t * 100) : 0, recu: r, total: t }),
          () => emettre({ etat: 'outils', phase: 'extraction' }),
          () => emettre({ etat: 'outils', phase: 'verification' }),
          registreFf);
      } catch (err) { throw new Error(registreFf.annule ? 'annulé' : 'installation impossible : ' + messageReseau(err)); }
      if (!ffmpegPret()) throw new Error('installation incomplète : ffmpeg introuvable après extraction');
      emettre({ etat: 'outils', phase: 'pret', pct: 100 });
    })().finally(() => { installationFf = null; });
  }
  return installationFf;
}
const conversions = new Map(); // chemin -> { enfant, annule }
function arreterConversion(chemin) {
  const c = conversions.get(chemin); if (!c) return;
  c.annule = true; arreterInstallFf();
  if (c.enfant && c.enfant.pid) { if (process.platform === 'win32') execFile('taskkill', ['/pid', String(c.enfant.pid), '/T', '/F'], () => {}); else c.enfant.kill(); }
}
const sonder = (fichier) => new Promise((resolve, reject) => {
  execFile(cheminFfprobe(), ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', fichier], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 60000 }, (err, out) => {
    if (err) return reject(err);
    try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
  });
});
async function elaguerConversions(garder) {
  try {
    const dos = dossierConv(), fichiers = fs.readdirSync(dos).map((n) => { const p = path.join(dos, n), st = fs.statSync(p); return { p, n, t: st.mtimeMs, z: st.size }; });
    for (const f of fichiers) if (/\.partial\./.test(f.n) && !conversions.size) supprimerSilencieux(f.p);
    let total = fichiers.filter((f) => !/\.partial\./.test(f.n)).reduce((a, f) => a + f.z, 0);
    for (const f of fichiers.filter((x) => !/\.partial\./.test(x.n) && x.p !== garder).sort((a, b) => a.t - b.t)) { if (total <= 8 * 1024 ** 3) break; supprimerSilencieux(f.p); total -= f.z; }
  } catch (e) {}
}
async function convertirPourLecture(chemin, type, force, emettre) {
  if (conversions.has(chemin)) return;
  conversions.set(chemin, { enfant: null, annule: false });
  try {
    const st = fs.statSync(chemin), ext = path.extname(chemin).slice(1).toLowerCase();
    const sortieExt = type === 'audio' ? 'm4a' : 'mp4';
    const cle = crypto.createHash('sha1').update(['v1', chemin.toLowerCase(), st.size, Math.floor(st.mtimeMs), sortieExt].join('|')).digest('hex');
    fs.mkdirSync(dossierConv(), { recursive: true });
    const final = path.join(dossierConv(), cle + '.' + sortieExt);
    if (fs.existsSync(final)) { try { fs.utimesSync(final, new Date(), new Date()); } catch (e) {} emettre({ etat: 'fin', chemin: final, cache: true }); return; }
    await preparerFfmpegSeul(emettre);
    if (conversions.get(chemin).annule) return emettre({ etat: 'annule' });
    emettre({ etat: 'analyse' });
    const plan = planConversion(await sonder(chemin), ext, type);
    if (!force && plan.natif) return emettre({ etat: 'inutile' });
    if (plan.sortie === 'mp4' ? !plan.v : !plan.a) throw new Error('aucune piste lisible dans ce fichier');
    const partiel = path.join(dossierConv(), cle + '.partial.' + sortieExt);
    supprimerSilencieux(partiel);
    const progressif = plan.sortie === 'mp4'; // la vidéo peut être lue pendant qu'elle se convertit
    emettre({ etat: 'conversion', pct: 0, mode: plan.vOk && (plan.aOk || !plan.a) ? 'remux' : 'transcodage' });
    await new Promise((resolve, reject) => {
      const enfant = spawn(cheminFfmpeg(), argsConversion(plan, chemin, partiel, progressif), { windowsHide: true });
      conversions.get(chemin).enfant = enfant;
      let tampon = '', derniere = 0, journal = '';
      enfant.stdout.on('data', (d) => {
        tampon += d.toString(); const lignes = tampon.split(/\r?\n/); tampon = lignes.pop();
        for (const l of lignes) {
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(l);
          if (m && plan.duree && Date.now() - derniere > 400) {
            derniere = Date.now(); const sec = parseInt(m[1], 10) / 1e6;
            emettre({ etat: 'conversion', pct: Math.min(99, Math.round(sec / plan.duree * 100)), sec: Math.floor(sec), ...(progressif ? { partiel } : {}) });
          }
        }
      });
      enfant.stderr.on('data', (d) => { journal = (journal + d.toString()).slice(-2000); });
      enfant.on('error', reject);
      enfant.on('close', (code) => (code === 0 ? resolve() : reject(new Error(conversions.get(chemin).annule ? 'annulé' : (journal.split(/\r?\n/).filter((x) => /error|invalid|not supported|could not|unsupported/i.test(x)).pop() || 'ffmpeg code ' + code)))));
    });
    if (progressif) { // fichier fragmenté -> MP4 classique (copie rapide), le fragmenté reste lisible jusqu'au changement
      const fini = final + '.tmp.mp4';
      await new Promise((resolve, reject) => {
        const f = spawn(cheminFfmpeg(), argsFinalisation(partiel, fini), { windowsHide: true });
        conversions.get(chemin).enfant = f;
        f.on('error', reject); f.on('close', (code) => (code === 0 ? resolve() : reject(new Error('finalisation impossible'))));
      });
      fs.renameSync(fini, final);
      setTimeout(() => supprimerSilencieux(partiel), 60000);
    } else fs.renameSync(partiel, final);
    elaguerConversions(final);
    emettre({ etat: 'fin', chemin: final });
  } catch (err) {
    emettre(conversions.get(chemin) && conversions.get(chemin).annule ? { etat: 'annule' } : { etat: 'erreur', texte: String((err && err.message) || err).slice(0, 300) });
  } finally { conversions.delete(chemin); }
}

const jobs = new Map(); // identifiant -> { enfant, annule }
let compteurJobs = 0;
function arreter(job) {
  const j = jobs.get(job); if (!j) return;
  j.annule = true;
  if (j.enfant && j.enfant.pid) {
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(j.enfant.pid), '/T', '/F'], () => {}); // yt-dlp.exe lance un second processus
    else j.enfant.kill();
  }
}

function lancerYtdlp(job, id, format, dossier, emettre) {
  return new Promise((resolve) => {
    const fichierChemin = path.join(app.getPath('temp'), 'lecteurpro-dl-' + job + '.txt');
    supprimerSilencieux(fichierChemin);
    const args = TL.argsYtdlp({ id, format, dossier, ffmpeg: dossierOutils(), fichierChemin });
    const python = choixDl().mode === 'python';
    const enfant = spawn(python ? cheminPython() : cheminYtdlp(), python ? ['-c', 'import yt_dlp; yt_dlp.main()', ...args] : args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    jobs.get(job).enfant = enfant;
    let reste = '', journal = '';
    const lire = (morceau) => {
      journal = (journal + morceau).slice(-6000);
      reste += morceau; const lignes = reste.split(/\r?\n|\r/); reste = lignes.pop();
      for (const l of lignes) { const r = TL.lireLigne(l); if (r) emettre({ type: r.phase ? 'phase' : 'progres', ...r }); }
    };
    enfant.stdout.setEncoding('utf8'); enfant.stderr.setEncoding('utf8');
    enfant.stdout.on('data', lire); enfant.stderr.on('data', (c) => { journal = (journal + c).slice(-6000); });
    enfant.on('error', (err) => resolve({ code: -1, journal: String(err && err.message) }));
    enfant.on('close', (code) => {
      let chemin = '';
      try { chemin = fs.readFileSync(fichierChemin, 'utf8').split(/\r?\n/).filter(Boolean).pop() || ''; } catch (e) {}
      supprimerSilencieux(fichierChemin);
      resolve({ code, journal, chemin });
    });
  });
}

// Liste les vidéos d'une playlist (sans rien télécharger)
function listerPlaylist(listeId) {
  return new Promise((resolve) => {
    let args; try { args = TL.argsPlaylist(listeId); } catch (e) { return resolve({ erreur: 'Lien de playlist invalide.' }); }
    const python = choixDl().mode === 'python';
    const enfant = spawn(python ? cheminPython() : cheminYtdlp(), python ? ['-c', 'import yt_dlp; yt_dlp.main()', ...args] : args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let sortie = '', journal = '';
    const minuteur = setTimeout(() => { try { enfant.kill(); } catch (e) {} }, 90000);
    enfant.stdout.setEncoding('utf8'); enfant.stderr.setEncoding('utf8');
    enfant.stdout.on('data', (c) => { sortie += c; }); enfant.stderr.on('data', (c) => { journal = (journal + c).slice(-4000); });
    enfant.on('error', (err) => { clearTimeout(minuteur); resolve({ erreur: String(err && err.message) }); });
    enfant.on('close', () => {
      clearTimeout(minuteur);
      const videos = TL.lirePlaylist(sortie);
      resolve(videos.length ? { videos, tronquee: videos.length >= TL.MAX_PLAYLIST } : { erreur: /private|unavailable|does not exist|not exist/i.test(journal) ? 'Cette playlist est privée ou introuvable.' : 'Impossible de lire cette playlist. Vérifiez le lien et votre connexion.' });
    });
  });
}

async function telecharger(job, id, format, emettre) {
  try {
    if (choixDl().mode === 'indisponible') return emettre({ type: 'erreur', message: choixDl().message });
    await preparerOutils(emettre);
    await majYtdlpSiVieux(false);
    const dossier = dossierDl();
    fs.mkdirSync(dossier, { recursive: true }); autoriser(dossier);
    emettre({ type: 'progres', pct: 0 });
    let r = await lancerYtdlp(job, id, format, dossier, emettre);
    if (r.code !== 0 && !jobs.get(job).annule && !ytdlpMisAJour && TL.peutVenirDuVieuxOutil(r.journal)) {
      emettre({ type: 'maj' }); await majYtdlpSiVieux(true);
      r = await lancerYtdlp(job, id, format, dossier, emettre);
    }
    if (jobs.get(job).annule) return emettre({ type: 'annule' });
    if (r.code === 0 && r.chemin && fs.existsSync(r.chemin)) return emettre({ type: 'fini', chemin: r.chemin, nom: path.basename(r.chemin) });
    emettre({ type: 'erreur', message: TL.messageErreur(r.journal) });
  } catch (err) {
    emettre({ type: 'erreur', message: jobs.get(job) && jobs.get(job).annule ? 'Annulé.' : 'Installation des outils impossible : ' + (err && err.message ? err.message : 'erreur inconnue') + '. Vérifiez votre connexion Internet.' });
  } finally { jobs.delete(job); }
}

function httpGet(url, essais = 4) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8', 'Accept-Encoding': 'identity', Cookie: 'CONSENT=YES+cb.20210328-17-p0.fr+FX+000; SOCS=CAI' }, timeout: 15000
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && essais > 0) { res.resume(); return resolve(httpGet(new URL(res.headers.location, url).toString(), essais - 1)); }
      let d = ''; res.setEncoding('utf8');
      res.on('data', (c) => { d += c; if (d.length > 8e6) res.destroy(); });
      res.on('end', () => resolve(d)); res.on('close', () => resolve(d)); res.on('error', reject);
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('délai dépassé')));
  });
}
async function ytDirect({ q, channelRe }) {
  const html = await httpGet('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&sp=EgJAAQ%253D%253D');
  let re = null; try { re = channelRe ? new RegExp(channelRe, 'i') : null; } catch (e) {}
  const parts = html.split('"videoRenderer":{"videoId":"').slice(1);
  for (const part of parts) {
    const id = part.slice(0, 11);
    if (!/^[\w-]{11}$/.test(id)) continue;
    const bloc = part.slice(0, 6000);
    const chaine = (bloc.match(/"ownerText":\{"runs":\[\{"text":"([^"]*)"/) || bloc.match(/"longBylineText":\{"runs":\[\{"text":"([^"]*)"/) || [])[1] || '';
    const titre = (bloc.match(/"title":\{"runs":\[\{"text":"([^"]*)"/) || [])[1] || '';
    if (re && !re.test(chaine) && !re.test(titre)) continue;
    return { id, chaine };
  }
  return null;
}

function configurerPermissions() {
  const ses = session.defaultSession;
  const AUTORISEES = new Set(['fullscreen', 'media', 'clipboard-sanitized-write', 'pointerLock']);
  ses.setPermissionRequestHandler((wc, permission, rappel) => rappel(AUTORISEES.has(permission) && estNotrePage(wc.getURL())));
  ses.setPermissionCheckHandler((wc, permission, origine) => AUTORISEES.has(permission) && (!wc ? estNotrePage(origine) : estNotrePage(wc.getURL())));
  // YouTube refuse parfois les navigateurs qui se déclarent « Electron » : on se présente comme Chrome
  UA = ses.getUserAgent().replace(/\s*Electron\/\S+/i, '').replace(/\s*lecteur-pro\/\S+/i, '');
  ses.setUserAgent(UA);
  // Matchs en direct : le lecteur vidéo (shootinggames1.com) refuse les pages qui l'affichent depuis une autre adresse
  // (« Access Denied »). Dans l'application, on envoie la même provenance que sur le site d'origine du match.
  // Publicités : les régies connues sont bloquées partout (fenêtres surgissantes, redirections, bannières des lecteurs de matchs)
  const PUBS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.[a-z.]+|popads\.net|popcash\.net|propellerads\.com|propu\.sh|exoclick\.com|exosrv\.com|juicyads\.com|trafficjunky\.net|clickadu\.com|hilltopads\.net|adcash\.com|adsterra\.com|highperformanceformat\.com|profitablecpmrate\.com|profitablegatecpm\.com|effectivegatecpm\.com|onclickads\.net|onclkds\.com|monetag\.com|a-ads\.com|adnxs\.com|taboola\.com|outbrain\.com|mgid\.com|revcontent\.com|pushnami\.com|pushwhy\.com|richpush\.co|clickaine\.com|tsyndicate\.com|syndication\.exoclick\.com|ad-maven\.com|admaven\.com|bidvertiser\.com|zeroredirect\d*\.com|acscdn\.com|go\.oclasrv\.com|oclaserver\.com|realsrv\.com|rtmark\.net|yllix\.com|ylx-\d+\.com|adskeeper\.com|adspyglass\.com|dolohen\.com|cdn4ads\.com|2mdn\.net|serving-sys\.com|smartadserver\.com|criteo\.com|rubiconproject\.com|pubmatic\.com|openx\.net|casalemedia\.com|amazon-adsystem\.com)$/i;
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, rappel) => {
    let h = ''; try { h = new URL(details.url).hostname; } catch (e) {}
    rappel({ cancel: PUBS.test(h) });
  });
  const HOTES_LECTEUR = ['*://*.shootinggames1.com/*', '*://*.pinkshooters.com/*'];
  ses.webRequest.onBeforeSendHeaders({ urls: HOTES_LECTEUR }, (details, rappel) => {
    const h = { ...details.requestHeaders };
    for (const k of Object.keys(h)) if (/^(referer|origin)$/i.test(k)) delete h[k];
    h['Referer'] = 'https://22.pinkshooters.com/';
    rappel({ requestHeaders: h });
  });
}


// Certaines chaînes (Kooralive et autres lecteurs intégrés) démarrent sans le son et affichent un bouton
// « تفعيل الصوت / Activer le son ». On le déclenche à la place de l'utilisateur dans les cadres du lecteur.
const SCRIPT_SON = `(() => {
  if (window.__lpSon) return; window.__lpSon = true;
  const TXT = /(تفعيل\\s*الصوت|تشغيل\\s*الصوت|إلغاء\\s*كتم|الغاء\\s*كتم|activer\\s*le\\s*son|activez\\s*le\\s*son|r[ée]activer\\s*le\\s*son|unmute|enable\\s*sound|turn\\s*on\\s*sound|tap\\s*to\\s*unmute|click\\s*to\\s*unmute|click\\s*for\\s*sound)/i;
  const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const dejaClique = new WeakSet();
  const passe = () => {
    document.querySelectorAll('video').forEach((v) => { try { if (v.muted || v.volume === 0) { v.muted = false; if (v.volume === 0) v.volume = 1; } if (v.paused && v.readyState > 1) v.play().catch(() => {}); } catch (e) {} });
    const cand = document.querySelectorAll('button,[role=button],a,div,span');
    for (const e of cand) {
      if (dejaClique.has(e) || e.children.length > 4) continue;
      const t = (e.innerText || e.getAttribute('aria-label') || e.title || '').trim();
      if (!t || t.length > 40 || !TXT.test(t) || !visible(e)) continue;
      dejaClique.add(e); try { e.click(); } catch (x) {}
    }
  };
  passe();
  const iv = setInterval(passe, 700);
  setTimeout(() => clearInterval(iv), 45000);
  new MutationObserver(() => passe()).observe(document.documentElement, { childList: true, subtree: true });
})();`;
function activerSonAuto(contenus) {
  contenus.on('did-frame-finish-load', (ev, principal, processId, routingId) => {
    if (principal) return;
    try { const f = webFrameMain.fromId(processId, routingId); if (f) f.executeJavaScript(SCRIPT_SON).catch(() => {}); } catch (e) {}
  });
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1280, height: 800, minWidth: 720, minHeight: 480,
    backgroundColor: '#14141a', title: 'Lecteur Pro', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  Menu.setApplicationMenu(null);
  fenetre.webContents.setUserAgent(UA);
  activerSonAuto(fenetre.webContents);

  // Aucun lien ne sort vers le navigateur habituel : les pages du lecteur s'ouvrent dans la fenêtre, tout le reste est bloqué
  fenetre.webContents.setWindowOpenHandler(({ url }) => {
    if (estNotrePage(url)) { setTimeout(() => { try { fenetre.loadURL(url); } catch (e) {} }, 0); return { action: 'deny' }; }
    // Site extérieur (publicité, lien externe) : bloqué, avec un petit message dans le lecteur
    try {
      fenetre.webContents.executeJavaScript("(function(){var d=document.createElement('div');d.textContent='Ouverture d’un site externe bloquée.';d.style.cssText='position:fixed;left:50%;bottom:70px;transform:translateX(-50%);z-index:2147483647;background:rgba(20,24,34,.95);color:#fff;padding:9px 16px;border-radius:999px;font:600 13px system-ui;border:1px solid #3a4157';document.body.appendChild(d);setTimeout(function(){d.remove()},2500);})()").catch(() => {});
    } catch (e) {}
    return { action: 'deny' };
  });
  // Un fichier lâché sur la fenêtre ne doit jamais faire quitter le lecteur
  fenetre.webContents.on('will-navigate', (ev, url) => { if (!estNotrePage(url)) ev.preventDefault(); });

  // Hors ligne : on ouvre la copie intégrée à l'application
  let repli = false;
  fenetre.webContents.on('did-fail-load', (e, code, desc, url, principal) => {
    if (principal && !repli && /^https?:/i.test(url) && code !== -3) { repli = true; fenetre.loadFile(COPIE_LOCALE); }
  });

  // Connexion très lente ou coupée sans erreur franche : au bout de 20 s sans page, on ouvre la copie intégrée (le stockage est partagé, rien ne manque)
  let pret = false;
  fenetre.webContents.once('dom-ready', () => { pret = true; });
  setTimeout(() => { if (!pret && !repli && fenetre && !fenetre.isDestroyed()) { repli = true; fenetre.loadFile(COPIE_LOCALE); } }, 20000);

  // À chaque lancement, vider le cache Chromium puis charger la version web actuelle.
  // Le paramètre de version évite de réutiliser une ancienne page conservée par Windows.
  const urlActualisee = URL_EN_LIGNE + '?desktop=' + encodeURIComponent(app.getVersion());
  fenetre.webContents.session.clearCache()
    .then(() => { if (fenetre && !fenetre.isDestroyed()) fenetre.loadURL(urlActualisee, { extraHeaders: 'Cache-Control: no-cache\\r\\nPragma: no-cache\\r\\n' }); })
    .catch(() => { if (fenetre && !fenetre.isDestroyed()) fenetre.loadURL(urlActualisee); });
  fenetre.on('closed', () => { fenetre = null; });
}

app.on('second-instance', () => { if (fenetre) { if (fenetre.isMinimized()) fenetre.restore(); fenetre.focus(); } });
app.whenReady().then(() => {
  chargerRacines();
  protocol.registerStreamProtocol('lecteurfile', servirFichier);
  configurerPermissions(); configurerPont(); creerFenetre();
});
app.on('before-quit', () => { for (const j of [...jobs.keys()]) arreter(j); for (const c of [...conversions.keys()]) arreterConversion(c); });
app.on('window-all-closed', () => app.quit());
