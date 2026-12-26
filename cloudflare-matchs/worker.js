// Matchs en direct pour Lecteur Pro : lit la liste publique de Kooralive et trouve l'adresse du lecteur vidéo seul,
// afin d'afficher uniquement la vidéo en plein écran (sans les menus et bandeaux du site).
// Aucune donnée personnelle, aucun secret. Seules les adresses de la liste Kooralive sont acceptées.
// Sources de matchs : la première (Kooralive) est prioritaire ; les suivantes ajoutent les matchs qu'elle n'a pas.
// Pour ajouter un site de la même famille : une ligne ici + son nom d'hôte dans PAGE_HOSTS.
const SOURCES = [
  // Sources historiques
  { id: "kooralive", site: "https://kooralive.la/", tz: "Asia/Riyadh" },
  { id: "live-sport-tv", site: "https://live-sport-tv.net/", tz: "Asia/Riyadh" },
  { id: "live24sport", site: "https://live24sport.net/", tz: "Africa/Cairo" },
  // Sources ajoutées pour enrichir automatiquement la liste des matchs
  { id: "koooraarabia", site: "https://koooraarabia.com/", tz: "Asia/Riyadh" },
  { id: "koora-click", site: "https://koora.click/", tz: "Africa/Cairo" },
  { id: "footballmatch", site: "https://footballmatch.net/", tz: "Asia/Riyadh" },
  { id: "kooralive-win", site: "https://kooralive.win/", tz: "Asia/Riyadh" },
  { id: "alwadkoora", site: "https://alwadkoora.com/", tz: "Africa/Cairo" },
  { id: "kooranet", site: "https://kooranet.net/", tz: "Africa/Cairo" },
  { id: "go2kora", site: "https://go2kora.com/", tz: "Africa/Cairo" },
  { id: "koram", site: "https://koram.homes/", tz: "Asia/Riyadh" },
  { id: "benacer-tv-kora", site: "https://benacer-tv-kora.live/", tz: "Asia/Riyadh" },
  { id: "koraylive", site: "https://koraylive.co/", tz: "Asia/Riyadh" },
  { id: "match-today", site: "https://match-today.com/", tz: "Asia/Riyadh" }
];
const DAYS = { yesterday: "matches-yesterday", today: "matches-today", tomorrow: "matches-tomorrow" };
const PAGE_HOSTS = /(^|\.)(pinkshooters\.com|kooralive\.la|live-sport-tv\.net|mkooraa\.com|kooooraah1\.com|tvkoraa\.com|shootinggames1\.com|pandab-hd\.com|koooraarabia\.com|koora\.click|footballmatch\.net|kooralive\.win|alwadkoora\.com|kooranet\.net|go2kora\.com|koram\.homes|benacer-tv-kora\.live|koraylive\.co|match-today\.com)$/i;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml", "Accept-Language": "ar,fr;q=0.8,en;q=0.6"
};
const reply = (data, status = 200, ttl = 0) => new Response(JSON.stringify(data), { status, headers: {
  "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*",
  "Cache-Control": ttl ? "public, max-age=" + ttl : "no-store" } });

const decode = (s) => String(s || "").replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;|&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const firstMatch = (re, s) => { const m = re.exec(s); return m ? m[1] : ""; };
const safeUrl = (u, hostRe) => { try { const x = new URL(u); return x.protocol === "https:" && (!hostRe || hostRe.test(x.hostname)) ? x.href : ""; } catch (e) { return ""; } };
const beinSlug = (name) => {
  const n = String(name || "").toLowerCase();
  if (!/bein/.test(n)) return "";
  const num = (n.match(/(\d+)/) || [])[1];
  return num ? "bein-sports-" + (/xtra/.test(n) ? "xtra" : "hd") + "-" + num : "";
};
const slugOf = (u) => { try { return new URL(u).pathname.split("/").filter(Boolean).pop() || ""; } catch (e) { return ""; } };

// Statut du match : priorité aux classes explicites de Kooralive, puis au libellé du match.
function classifyStatus(classes, state) {
  const c = String(classes || "").toLowerCase();
  const s = String(state || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const all = c + " " + s;
  if (/not-started|not started|upcoming|scheduled|pas commence|a venir|لم تبدأ|لم يبدا|لم تبدأ بعد|لم يبدأ بعد/.test(all)) return "upcoming";
  if (/finish|ended|full[ -]?time|\bft\b|termine|fin du match|انتهت|نهاية المباراة/.test(all)) return "finished";
  if ((/live|started(?!\w)|playing|in[ -]?play/.test(c) && !/not-started/.test(c)) ||
      /en direct|live|in[ -]?play|playing|1st half|2nd half|first half|second half|half[ -]?time|mi-temps|premiere mi-temps|deuxieme mi-temps|مباشر|الشوط|استراحة|جارية|بدأت|انطلقت/.test(s)) return "live";
  return "upcoming";
}


// Basket : tableau de scores de VelKoora (NBA, NCAA…). Pas de vidéo, seulement scores, logos et quart-temps.
const BASKET_URL = "https://velkoora.com/basketball.php";
export function parseBasket(html) {
  const out = [], T = (x) => String(x || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
  html = String(html).replace(/(class|href|src)=([^\s"'>]+)/g, '$1="$2"');
  for (const grp of String(html).split('class="league-group"').slice(1)) {
    const league = T((grp.match(/class="league-hd"[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
    for (const card of grp.split('class="game-card').slice(1)) {
      const side = (k) => { const b = (card.match(new RegExp('class="gteam ' + k + '"[^>]*>([\\s\\S]*?)</div>')) || [])[1] || ""; return { name: T(b), logo: (b.match(/<img[^>]+src="([^"]+)"/) || [])[1] || "" }; };
      const h = side("home"), a = side("away"); if (!h.name || !a.name) continue;
      const sc = T((card.match(/class="sc"[^>]*>([\s\S]*?)<\/div>/) || [])[1]).match(/(\d+)\s*-\s*(\d+)/);
      const st = (card.match(/class="status ([a-z]+)"[^>]*>([\s\S]*?)<\/span>/) || []);
      const status = st[1] === "live" ? "live" : st[1] === "ft" ? "finished" : "upcoming";
      const quarters = [...card.matchAll(/class="qcol">([^<]*)<br>\s*<span class="qval">([^<]*)</g)].map(q => ({ q: T(q[1]), v: T(q[2]) })).filter(q => q.v && q.v !== "-");
      out.push({ league, home: h.name, homeLogo: h.logo, away: a.name, awayLogo: a.logo, homePts: sc ? sc[1] : "", awayPts: sc ? sc[2] : "", status, state: T(st[2]).replace(/🔴/g, "").trim(), date: T((card.match(/vk-match-date-text"[^>]*>([^<]*)</) || [])[1]), quarters });
    }
  }
  return out;
}


// Football : scores réels, minute et buteurs depuis VelKoora (les scores de Kooralive restent souvent à 0-0).
const VEL_URL = "https://velkoora.com/";
const velT = (x) => String(x || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const velLogo = (u) => String(u || "").replace(/&amp;/g, "&").replace(/([?&])w=\d+/, "$1w=64");
const velId = (u) => (String(u || "").match(/teams(?:%2F|\/)(\d+)/) || [])[1] || "";
function velRiyad(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ""); if (!m) return ""; let h = (+m[1] + 3) % 24; const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return String(h).padStart(2, "0") + ":" + m[2] + " " + ap; }
export function parseVelFoot(html) {
  html = String(html).replace(/(class|href|src)=([^\s"'>]+)/g, '$1="$2"');
  const out = [];
  for (const sec of html.split('class="section-wrap"').slice(1)) {
    const league = velT((sec.match(/class="section-title"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    for (const card of sec.split('<div class="match-card').slice(1)) {
      const cls = (card.match(/^([^"]*)"/) || [])[1] || "";
      const href = (card.match(/class="card-link"[^>]*href="([^"]+)"/) || card.match(/href="([^"]+\/match\/[^"]+)"/) || [])[1] || "";
      const names = [...card.matchAll(/class="t-name"[^>]*>([\s\S]*?)<\/span>/g)].map(m => velT(m[1]));
      const logos = [...card.matchAll(/class="t-logo"[^>]*src="([^"]+)"/g)].map(m => m[1]);
      if (names.length < 2) continue;
      const sc = velT((card.match(/class="score-d[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1]).match(/(\d+)\s*-\s*(\d+)/);
      const live = /\blv\b/.test(cls), fin = /\bft\b/.test(cls);
      const st = (card.match(/data-status="([^"]*)"/) || [])[1] || "";
      const el = (card.match(/data-elapsed="(\d+)"/) || [])[1] || "";
      const time = velT((card.match(/class="score-time"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
      if (!live && !fin && !time) continue;
      out.push({ id: (href.match(/\/match\/([^/?#]+)/) || [])[1] || "", home: names[0], away: names[1], homeLogo: velLogo(logos[0]), awayLogo: velLogo(logos[1]), homeId: velId(logos[0]), awayId: velId(logos[1]),
        homeGoals: sc ? sc[1] : "", awayGoals: sc ? sc[2] : "", status: live ? "live" : fin ? "finished" : "upcoming",
        minute: live ? (st === "HT" ? "MT" : el ? el + "'" : "") : "", time: velRiyad(time), league, source: "velkoora" });
    }
  }
  return out;
}
export function parseVelEvents(html) {
  html = String(html).replace(/(class|href|src)=([^\s"'>]+)/g, '$1="$2"');
  const out = [];
  for (const row of html.split('class="event-row').slice(1)) {
    const icon = velT((row.match(/class="event-icon"[^>]*>([\s\S]*?)<\/span>/) || [])[1]);
    if (!icon.startsWith("⚽")) continue;
    const note = velT((row.match(/class="event-assist"[^>]*style=[^>]*>([\s\S]*?)<\/div>/) || [])[1]);
    out.push({ minute: velT((row.match(/class="event-min"[^>]*>([\s\S]*?)<\/span>/) || [])[1]), player: velT((row.match(/class="event-player"[^>]*>([\s\S]*?)<\/div>/) || [])[1]),
      assist: velT((row.match(/class="event-assist"(?![^>]*style)[^>]*>([\s\S]*?)<\/div>/) || [])[1]).replace(/^🅰\s*/, ""), type: /own/i.test(note) ? "csc" : /pen/i.test(note) ? "pen" : "but", teamId: velId((row.match(/class="event-team-logo"[^>]*src="([^"]+)"/) || [])[1]) });
  }
  return out;
}


// Historique : tous les matchs d'une date (JSON de VelKoora) avec score, tirs au but et statut.
const VEL_LIVE = new Set(["1H", "2H", "HT", "ET", "BT", "P", "LIVE", "INT"]);
const VEL_FIN = new Set(["FT", "AET", "PEN", "AWD", "WO"]);
export function parseVelJour(json) {
  const arr = Array.isArray(json && json.matches) ? json.matches : [];
  return arr.map((m) => {
    const st = String(m.status || "").toUpperCase(), hhmm = String(m.match_date || "").slice(11, 16);
    const status = VEL_FIN.has(st) ? "finished" : VEL_LIVE.has(st) ? "live" : st === "NS" || st === "TBD" ? "upcoming" : "postponed";
    return { id: String(m.slug || ""), home: String(m.home_name || ""), away: String(m.away_name || ""), homeLogo: String(m.home_logo || ""), awayLogo: String(m.away_logo || ""), homeId: String(m.home_id || ""), awayId: String(m.away_id || ""),
      homeGoals: m.score_home == null ? "" : String(m.score_home), awayGoals: m.score_away == null ? "" : String(m.score_away), penHome: m.pen_home == null ? "" : String(m.pen_home), penAway: m.pen_away == null ? "" : String(m.pen_away),
      status, rawStatus: st, time: velRiyad(hhmm), league: String(m.league_name || ""), leagueId: String(m.league_id || ""), leagueLogo: String(m.league_logo || ""), round: String(m.league_round || ""), venue: String(m.venue || ""), priority: Number(m.priority) || 0, date: String(m.match_date || "").slice(0, 10) };
  }).filter((m) => m.home && m.away);
}

// La page peut arriver « compressée » (guillemets retirés : class=TM_Name) : on accepte les deux écritures.
const CL = (n) => 'class=["\']?' + n + '["\']?(?:\\s[^>]*)?>';
const textOf = (re, s) => decode(firstMatch(re, s));

export function parseMatches(html, source = "kooralive") {
  const out = [];
  for (const part of html.split(/<div class=["']?AY_Match/).slice(1)) {
    const cls = firstMatch(/^([^"'>]*)/, part);
    const team = (n) => {
      const st = new RegExp(CL("MT_Team TM" + n)).exec(part);
      if (!st) return { name: "", logo: "" };
      const rest = part.slice(st.index + st[0].length);
      const end = rest.search(/class=["']?(?:MT_Data|MT_Team)/);
      const blk = end < 0 ? rest : rest.slice(0, end);
      const img = firstMatch(/\bsrc=["']?(https?:[^"'\s>]+)/, blk) || firstMatch(/data-src=["']?(https?:[^"'\s>]+)/, blk);
      return { name: textOf(new RegExp(CL("TM_Name") + "([\\s\\S]*?)</div>"), blk), logo: safeUrl(img) };
    };
    const info = [...part.matchAll(/<li><span>([\s\S]*?)<\/span><\/li>/g)].map(m => decode(m[1]));
    const a = /<a href=["']?([^"'\s>]+)["']?[^>]*>\s*<div class=["']?MT_Mask/.exec(part);
    let link = a ? safeUrl(decode(a[1]), PAGE_HOSTS) : "";
    if (link) { try { if (new URL(link).pathname === "/") link = ""; } catch (e) { link = ""; } } // adresse d'accueil = pas de diffusion
    const t1 = team(1), t2 = team(2);
    if (!t1.name || !t2.name) continue;
    if (!slugOf(link) && source === "kooralive") { // pas de lien précis : on déduit la chaîne beIN à partir de son nom
      const slug = beinSlug(info[0]);
      link = slug ? "https://22.pinkshooters.com/" + slug : "";
    }
    const goals = [...part.matchAll(new RegExp(CL("RS-goals") + "(\\d*)<", "g"))].map(m => m[1]);
    out.push({
      home: t1.name, homeLogo: t1.logo, away: t2.name, awayLogo: t2.logo,
      time: textOf(new RegExp(CL("MT_Time") + "([\\s\\S]*?)</span>"), part),
      homeGoals: goals[0] || "", awayGoals: goals[1] || "",
      state: textOf(new RegExp(CL("MT_Stat") + "([\\s\\S]*?)</div>"), part),
      status: /live|started|playing/i.test(cls) && !/not-started|soon/i.test(cls) ? "live" : /finish|ended/i.test(cls) ? "finished" : "upcoming",
      channel: info[0] || "", commentator: info[1] || "", league: info[2] || textOf(new RegExp(CL("TourName") + "([\\s\\S]*?)</div>"), part), link, slug: slugOf(link), source
    });
  }
  return out;
}

export function parsePlayer(html, pageUrl) {
  const m = html.match(/(?:src|href)=["'](https:\/\/[^"']+\/albaplayer\/[^"']+)["']/i);
  let base = m ? m[1] : "";
  if (!base) { // repli : même numéro de serveur, domaine du lecteur
    const slug = slugOf(pageUrl), host = new URL(pageUrl).hostname.replace(/pinkshooters\.com$/, "shootinggames1.com");
    if (slug) base = "https://" + host + "/albaplayer/" + slug + "/";
  }
  const player = safeUrl(base.replace(/\?.*$/, ""));
  if (!player) return null;
  const servers = [...html.matchAll(/albaplayer\/[^"'?]+\/\?serv=(\d+)[^>]*>([^<]*)</g)].map(x => ({ n: +x[1], label: decode(x[2]) }));
  const seen = new Set(), list = [];
  for (const s of servers) if (!seen.has(s.n)) { seen.add(s.n); list.push(s); }
  return { playerUrl: player, servers: list.length ? list : Array.from({ length: 5 }, (_, i) => ({ n: i + 1, label: String(i + 1) })) };
}

// Chaque site affiche l'heure dans son fuseau (Riyad ou Le Caire) : on ramène tout à l'heure de Riyad (UTC+3),
// que le lecteur convertit ensuite à l'heure de l'appareil.
function decalageMin(tz) {
  try {
    const d = new Date(), p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map(x => [x.type, x.value]));
    return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(d.getTime() / 60000) * 60000) / 60000);
  } catch (e) { return 180; }
}
export function heureRiyad(txt, tz) {
  const m = String(txt || "").trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?$/); if (!m) return txt || "";
  let h = +m[1]; const mi = +m[2], ap = (m[3] || "").toLowerCase();
  if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
  const delta = 180 - decalageMin(tz); if (!delta) return txt;
  const t = (((h * 60 + mi + delta) % 1440) + 1440) % 1440, hh = Math.floor(t / 60), mm = t % 60;
  return String(hh % 12 || 12).padStart(2, "0") + ":" + String(mm).padStart(2, "0") + " " + (hh >= 12 ? "PM" : "AM");
}
const INCONNU = /^(غير معروف|غير مدرج|unknown)$/i;

// Même match sur deux sites : on compare les noms des équipes sans accents ni variantes de lettres arabes.
const normNom = (n) => String(n || "").normalize("NFKD").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/[ىئ]/g, "ي").replace(/ؤ/g, "و")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const cleCouple = (m) => normNom(m.home) + "|" + normNom(m.away);
const beinNumero = (channel) => {
  const s = String(channel || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9\\s]/g, " ");
  if (!/bein\\s*(?:sports?)?/.test(s)) return 99;
  const m = s.match(/bein\\s*(?:sports?)?\\s*(?:hd\\s*)?(?:xtra\\s*)?(?:channel\\s*)?(\\d{1,2})/);
  const n = m ? Number(m[1]) : 99;
  return n >= 1 && n <= 9 ? n : 99;
};
const minuteMatch = (time) => {
  const m = String(time || "").trim().match(/^(\\d{1,2}):(\\d{2})\\s*(AM|PM)?$/i);
  if (!m) return 9999;
  let h = Number(m[1]) % 12;
  if ((m[3] || "").toUpperCase() === "PM") h += 12;
  return h * 60 + Number(m[2]);
};

export function fusionner(listes) { // listes[0] = source prioritaire
  const out = [], index = new Map();
  for (const liste of listes) for (const m of liste) {
    const k = cleCouple(m); let deja = index.get(k);
    if (!deja) { // noms plus courts d'un site à l'autre (« إسبانيا » / « إسبانيا تحت 17 ») : l'un contient l'autre, pour les deux équipes
      const h = normNom(m.home), a = normNom(m.away), proche = (x, y) => x && y && (x.includes(y) || y.includes(x));
      deja = out.find(o => proche(normNom(o.home), h) && proche(normNom(o.away), a));
    }
    if (!deja) { index.set(k, m); out.push(m); continue; }
    // doublon : la source prioritaire garde la main ; on complète seulement ce qui lui manque
    if (!deja.link && m.link) { deja.link = m.link; deja.slug = m.slug; deja.source = m.source; }
    else if (m.link && m.link !== deja.link) deja.alt = m.link; // lien de secours
    // Si un autre site fournit une chaîne beIN SPORTS 1 à 9, on privilégie ce flux.
    const prioriteActuelle = beinNumero(deja.channel), prioriteNouvelle = beinNumero(m.channel);
    if (prioriteNouvelle < prioriteActuelle) {
      deja.channel = m.channel;
      if (m.link) { deja.link = m.link; deja.slug = m.slug; deja.source = m.source; }
    } else if (!deja.channel && m.channel) deja.channel = m.channel;
    if (!deja.link && m.link) { deja.link = m.link; deja.slug = m.slug; deja.source = m.source; }
    if (!deja.league && m.league) deja.league = m.league;
    if (!deja.homeLogo && m.homeLogo) deja.homeLogo = m.homeLogo;
    if (!deja.awayLogo && m.awayLogo) deja.awayLogo = m.awayLogo;
  }
  // Ordre principal : heure du coup d'envoi ; à heure égale, beIN SPORTS 1 à 9 d'abord.
  out.sort((a, b) => minuteMatch(a.time) - minuteMatch(b.time) || beinNumero(a.channel) - beinNumero(b.channel));
  return out;
}

// Le cache n'est qu'un confort : s'il échoue, la réponse est envoyée quand même.
async function cached(request, ttl, produce) {
  const key = new Request(request.url, { method: "GET" });
  try { const hit = await caches.default.match(key); if (hit) return hit; } catch (e) { console.error("cache.match", e); }
  const res = await produce();
  if (res.status !== 200) return res;
  const copy = new Response(res.body, res); copy.headers.set("Cache-Control", "public, max-age=" + ttl);
  try { await caches.default.put(key, copy.clone()); } catch (e) { console.error("cache.put", e); }
  return copy;
}

// Cloudflare limite le nombre d'appels par demande (50 en plan gratuit), redirections comprises.
// Les redirections sont donc suivies à la main, sur un budget commun à toutes les sources,
// et un site trop lent est abandonné au bout de 8 secondes.
export async function lireSource(url, budget) {
  const signal = AbortSignal.timeout(8000);
  for (let saut = 0; saut <= 2; saut++) {
    if (budget.reste <= 0) throw new Error("budget d'appels épuisé");
    budget.reste--;
    const r = await fetch(url, { headers: HEADERS, redirect: "manual", signal });
    const suite = r.status >= 300 && r.status < 400 && r.headers.get("Location");
    if (!suite) return r;
    url = new URL(suite, url).href;
  }
  throw new Error("trop de redirections");
}

// Les matchs en direct sont réservés aux abonnés Premium (identifiant + mot de passe).
// Le jeton est vérifié auprès du Worker des licences par liaison de service.
async function premiumOuErreur(request, env) {
  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer \S{20,}$/.test(auth)) return reply({ error: "Connexion requise : entrez votre identifiant d'abonné.", code: "login" }, 401);
  if (!env.LICENCES) return reply({ error: "Service d'abonnement indisponible.", code: "config" }, 503);
  let r;
  try {
    r = await env.LICENCES.fetch("https://licences/lecteurProGetEntitlement", { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
  } catch (e) { return reply({ error: "Vérification de l'abonnement impossible. Réessayez." }, 503); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) return reply({ error: j.error || "Session expirée. Reconnectez-vous.", code: "login" }, 401);
  if (!r.ok) return reply({ error: "Vérification de l'abonnement impossible. Réessayez." }, 503);
  if (!j.active) return reply({ error: "Abonnement Premium expiré ou inactif. Contactez l'administrateur pour renouveler.", code: "premium" }, 403);
  return null;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" } });
    if (request.method !== "GET") return reply({ error: "Méthode non autorisée." }, 405);
    const url = new URL(request.url), route = url.pathname.replace(/^\/+|\/+$/g, "");
    try {
      if (route === "matches" || route === "player" || route === "basket" || route === "football" || route === "events" || route === "history") {
        const refus = await premiumOuErreur(request, env);
        if (refus) return refus;
      }
      if (route === "matches") {
        const day = DAYS[url.searchParams.get("day") || "today"];
        if (!day) return reply({ error: "Jour invalide." }, 400);
        return await cached(request, 15, async () => {
          const budget = { reste: 40 };
          const res = await Promise.allSettled(SOURCES.map(async (src) => {
            const r = await lireSource(src.site + day + "/", budget);
            if (!r.ok) throw new Error(src.id + " " + r.status);
            return parseMatches(await r.text(), src.id).map(m => ({ ...m, time: heureRiyad(m.time, src.tz), channel: INCONNU.test(m.channel) ? "" : m.channel, commentator: INCONNU.test(m.commentator) ? "" : m.commentator }));
          }));
          if (res[0].status !== "fulfilled" && !res.some(x => x.status === "fulfilled")) return reply({ error: "Sites de matchs indisponibles." }, 502);
          const matches = fusionner(res.map(x => x.status === "fulfilled" ? x.value : []));
          return reply({ day: url.searchParams.get("day") || "today", matches, updatedAt: new Date().toISOString() }, 200, 15);
        });
      }
      if (route === "basket") {
        return await cached(request, 15, async () => {
          const r = await fetch(BASKET_URL, { headers: HEADERS });
          if (!r.ok) return reply({ error: "Scores de basket indisponibles (" + r.status + ")." }, 502);
          return reply({ games: parseBasket(await r.text()), updatedAt: new Date().toISOString() }, 200, 15);
        });
      }
      if (route === "football") {
        return await cached(request, 10, async () => {
          const r = await fetch(VEL_URL, { headers: HEADERS });
          if (!r.ok) return reply({ error: "Scores de football indisponibles (" + r.status + ")." }, 502);
          return reply({ matches: parseVelFoot(await r.text()), updatedAt: new Date().toISOString() }, 200, 10);
        });
      }
      if (route === "history") {
        const d = url.searchParams.get("date") || "";
        const t = Date.parse(d + "T00:00:00Z");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !(t >= Date.parse("2020-01-01T00:00:00Z")) || t > Date.now() + 8 * 864e5) return reply({ error: "Date invalide." }, 400);
        const passe = t < Date.now() - 2 * 864e5, ttl = passe ? 3600 : 15;
        return await cached(request, ttl, async () => {
          const r = await fetch(VEL_URL + "?date=" + d + "&ajax=1", { headers: { ...HEADERS, "X-Requested-With": "XMLHttpRequest", Accept: "application/json,text/plain,*/*" } });
          if (!r.ok) return reply({ error: "Historique indisponible (" + r.status + ")." }, 502);
          let j; try { j = JSON.parse(await r.text()); } catch (e) { return reply({ error: "Réponse d'historique illisible." }, 502); }
          return reply({ date: d, matches: parseVelJour(j) }, 200, ttl);
        });
      }
      if (route === "events") {
        const id = (url.searchParams.get("m") || "").replace(/[^a-z0-9-]/gi, "").slice(0, 120);
        if (!id) return reply({ error: "Match inconnu." }, 400);
        return await cached(request, 15, async () => {
          const r = await fetch(VEL_URL + "match/" + id, { headers: HEADERS });
          if (!r.ok) return reply({ error: "Détails du match indisponibles (" + r.status + ")." }, 502);
          return reply({ goals: parseVelEvents(await r.text()) }, 200, 15);
        });
      }
      if (route === "player") {
        const page = safeUrl(url.searchParams.get("u") || "", PAGE_HOSTS);
        if (!page) return reply({ error: "Adresse de match invalide." }, 400);
        return await cached(request, 300, async () => {
          const r = await fetch(page, { headers: HEADERS });
          if (!r.ok) return reply({ error: "Page du match indisponible (" + r.status + ")." }, 502);
          const p = parsePlayer(await r.text(), page);
          return p ? reply({ ...p, page }, 200, 300) : reply({ error: "Lecteur introuvable sur cette page." }, 404);
        });
      }
      return reply({ error: "Route inconnue." }, 404);
    } catch (e) {
      console.error(route, e);
      return reply({ error: "Erreur serveur : " + String((e && e.message) || e).slice(0, 120) }, 500);
    }
  }
};
